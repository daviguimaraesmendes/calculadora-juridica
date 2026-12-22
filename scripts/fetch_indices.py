#!/usr/bin/env python3
"""
Atualizador automático de índices oficiais (BCB SGS e IBGE) para a Calculadora Jurídica.

Coleta cada série desde a primeira competência disponível na fonte oficial (série histórica
integral, inclusive períodos anteriores ao Plano Real) e grava public/data/indices.json.
Usa apenas a biblioteca padrão do Python 3.

Regras de tratamento:
  * SELIC (4390) e CDI (4391) são acumulados do mês: a competência corrente só é gravada
    depois de encerrada (evita gravar mês parcial como se fosse cheio).
  * POUPANCA = apenas o componente de juros da caderneta (art. 1º-F da Lei nº 9.494/1997,
    Tema 810 STF), sem a TR: (1 + rentabilidade) / (1 + TR) - 1 a partir de 06/2012;
    0,5% a.m. nas competências anteriores (regra antiga da poupança, desde 02/1991).
  * POUPANCA_RENT = rentabilidade total da caderneta (TR + juros), para contratos que a
    adotem como indexador.
"""

from __future__ import annotations

import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

EARLIEST_YEAR = 1940
WINDOW_YEARS = 10  # o SGS limita consultas a janelas de até 10 anos

# kind: correction (índice de preços / indexador), interest (taxa de juros), selic (englobada)
# group: agrupamento na interface
SERIES: dict[str, dict] = {
    "IPCA": {"code": 433, "name": "IPCA (IBGE)", "group": "Preços ao consumidor – IBGE",
             "description": "Índice Nacional de Preços ao Consumidor Amplo – variação mensal (%)",
             "source": "IBGE / BCB SGS 433", "kind": "correction", "ibge": (1737, 63)},
    "IPCA_E": {"code": 10764, "name": "IPCA-E (IBGE)", "group": "Preços ao consumidor – IBGE",
               "description": "IPCA Especial – variação mensal (%)",
               "source": "IBGE / BCB SGS 10764", "kind": "correction"},
    "IPCA_15": {"code": 7478, "name": "IPCA-15 (IBGE)", "group": "Preços ao consumidor – IBGE",
                "description": "IPCA-15 – variação mensal (%)",
                "source": "IBGE / BCB SGS 7478", "kind": "correction"},
    "INPC": {"code": 188, "name": "INPC (IBGE)", "group": "Preços ao consumidor – IBGE",
             "description": "Índice Nacional de Preços ao Consumidor – variação mensal (%)",
             "source": "IBGE / BCB SGS 188", "kind": "correction", "ibge": (1736, 44)},
    "IGPM": {"code": 189, "name": "IGP-M (FGV)", "group": "Índices gerais – FGV",
             "description": "Índice Geral de Preços do Mercado – variação mensal (%)",
             "source": "FGV / BCB SGS 189", "kind": "correction"},
    "IGPDI": {"code": 190, "name": "IGP-DI (FGV)", "group": "Índices gerais – FGV",
              "description": "Índice Geral de Preços – Disponibilidade Interna – variação mensal (%)",
              "source": "FGV / BCB SGS 190", "kind": "correction"},
    "IGP10": {"code": 7447, "name": "IGP-10 (FGV)", "group": "Índices gerais – FGV",
              "description": "Índice Geral de Preços – 10 – variação mensal (%)",
              "source": "FGV / BCB SGS 7447", "kind": "correction"},
    "IPC_BR": {"code": 191, "name": "IPC-Br (FGV)", "group": "Preços ao consumidor – outros",
               "description": "Índice de Preços ao Consumidor – Brasil (FGV) – variação mensal (%)",
               "source": "FGV / BCB SGS 191", "kind": "correction"},
    "IPC_FIPE": {"code": 193, "name": "IPC-Fipe", "group": "Preços ao consumidor – outros",
                 "description": "Índice de Preços ao Consumidor – Fipe (São Paulo) – variação mensal (%)",
                 "source": "Fipe / BCB SGS 193", "kind": "correction"},
    "INCC": {"code": 192, "name": "INCC-DI (FGV)", "group": "Construção civil",
             "description": "Índice Nacional de Custo da Construção – DI – variação mensal (%)",
             "source": "FGV / BCB SGS 192", "kind": "correction"},
    "INCC_M": {"code": 7456, "name": "INCC-M (FGV)", "group": "Construção civil",
               "description": "Índice Nacional de Custo da Construção – Mercado – variação mensal (%)",
               "source": "FGV / BCB SGS 7456", "kind": "correction"},
    "TR": {"code": 7811, "name": "TR (BCB)", "group": "Taxas do BCB",
           "description": "Taxa Referencial – mensal, período iniciado no dia 1º (%)",
           "source": "BCB SGS 7811", "kind": "correction"},
    "SELIC": {"code": 4390, "name": "SELIC (BCB)", "group": "Taxas do BCB",
              "description": "Taxa Selic acumulada no mês (%) – engloba correção e juros",
              "source": "BCB SGS 4390", "kind": "selic", "drop_current": True},
    "CDI": {"code": 4391, "name": "CDI (BCB)", "group": "Taxas do BCB",
            "description": "Taxa CDI acumulada no mês (%)",
            "source": "BCB SGS 4391", "kind": "interest", "drop_current": True},
    "TAXA_LEGAL": {"code": 29543, "name": "Taxa Legal (Lei 14.905/2024)", "group": "Taxas do BCB",
                   "description": "Taxa legal de juros – art. 406, § 1º, do Código Civil (%)",
                   "source": "BCB SGS 29543", "kind": "interest", "start_year": 2024},
    "POUPANCA_RENT": {"code": 196, "name": "Poupança – rentabilidade total (BCB)",
                      "group": "Poupança",
                      "description": "Rentabilidade mensal da poupança (TR + juros), período iniciado no dia 1º (%)",
                      "source": "BCB SGS 196 (desde 06/2012) e SGS 25 (antes)", "kind": "correction",
                      "start_year": 2012, "legacy_daily_code": 25},
}

DERIVED_POUPANCA = {
    "name": "Poupança – somente juros (BCB)",
    "group": "Poupança",
    "description": "Componente de juros da poupança, sem TR (art. 1º-F da Lei 9.494/1997 – Tema 810 STF) (%)",
    "source": "Derivado de BCB SGS 196 e 7811; 0,5% a.m. antes de 06/2012",
    "kind": "interest",
}


def fetch_json(url: str, retries: int = 4, timeout: int = 40):
    headers = {"User-Agent": "CalculadoraJuridica/2.0", "Accept": "application/json"}
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                if isinstance(data, dict) and "erro" in data:
                    return []
                return data
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return []
            last_err = e
        except Exception as e:  # noqa: BLE001
            last_err = e
        time.sleep(1.5 * attempt)
    raise RuntimeError(f"Falha ao consultar {url}: {last_err}")


def fetch_bcb(code: int, start_year: int, first_day_only: bool = False) -> dict[str, float]:
    today = dt.date.today()
    out: dict[str, float] = {}
    y = start_year
    while y <= today.year:
        y_end = min(y + WINDOW_YEARS - 1, today.year)
        d_ini = f"01/01/{y}"
        d_fim = today.strftime("%d/%m/%Y") if y_end == today.year else f"31/12/{y_end}"
        url = (
            f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados"
            f"?formato=json&dataInicial={d_ini}&dataFinal={d_fim}"
        )
        for row in fetch_json(url) or []:
            date_str = row.get("data", "")
            val = row.get("valor", "")
            parts = date_str.split("/")
            if len(parts) != 3 or val in ("", None):
                continue
            day, month, year = parts
            if first_day_only and day != "01":
                continue
            try:
                out[f"{year}-{month}"] = round(float(val), 6)
            except ValueError:
                continue
        y = y_end + 1
    return dict(sorted(out.items()))


def fetch_ibge_recent(table: int, variable: int, months: int = 12) -> dict[str, float]:
    url = (
        f"https://servicodados.ibge.gov.br/api/v3/agregados/{table}"
        f"/periodos/-{months}/variaveis/{variable}?localidades=N1[all]"
    )
    out: dict[str, float] = {}
    try:
        serie = fetch_json(url)[0]["resultados"][0]["series"][0]["serie"]
        for period, val in serie.items():
            if len(period) == 6 and val not in ("", None, "...", "-", "X"):
                out[f"{period[:4]}-{period[4:]}"] = round(float(val), 6)
    except Exception:  # noqa: BLE001
        pass
    return out


def month_iter(first: str, last: str):
    y, m = map(int, first.split("-"))
    ly, lm = map(int, last.split("-"))
    while (y, m) <= (ly, lm):
        yield f"{y:04d}-{m:02d}"
        m += 1
        if m > 12:
            m, y = 1, y + 1


def build_meta(cfg: dict, values: dict[str, float]) -> dict:
    keys = list(values.keys())
    return {
        "name": cfg["name"],
        "group": cfg["group"],
        "description": cfg["description"],
        "source": cfg["source"],
        "kind": cfg["kind"],
        "firstMonth": keys[0] if keys else None,
        "lastMonth": keys[-1] if keys else None,
        "count": len(keys),
    }


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    out_path = root / "public" / "data" / "indices.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    existing: dict = {}
    if out_path.exists():
        try:
            existing = json.loads(out_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            existing = {}

    current_ym = dt.date.today().strftime("%Y-%m")
    series_out: dict[str, dict[str, float]] = {}
    meta_out: dict[str, dict] = {}
    errors: list[str] = []

    for key, cfg in SERIES.items():
        print(f"Buscando {key} (BCB SGS {cfg['code']})...", flush=True)
        try:
            values = fetch_bcb(cfg["code"], cfg.get("start_year", EARLIEST_YEAR))
            if "legacy_daily_code" in cfg:
                legacy = fetch_bcb(cfg["legacy_daily_code"], 1991, first_day_only=True)
                first_new = next(iter(values), "9999-99")
                for ym, v in legacy.items():
                    if ym < first_new:
                        values[ym] = v
            if "ibge" in cfg:
                values.update(fetch_ibge_recent(*cfg["ibge"]))
            if cfg.get("drop_current"):
                values.pop(current_ym, None)
                values = {k: v for k, v in values.items() if k < current_ym}
            if not values:
                raise RuntimeError("série vazia")
            # A fonte às vezes devolve uma janela vazia: mês já publicado nunca some da base
            previous = existing.get("series", {}).get(key, {})
            lost = [ym for ym in previous if ym not in values]
            if lost:
                print(f"::warning::{key}: {len(lost)} mês(es) ausente(s) na fonte, mantidos da versão anterior")
                values = {**{ym: previous[ym] for ym in lost}, **values}
        except Exception as exc:  # noqa: BLE001
            print(f"::warning::erro em {key}: {exc} (mantida a versão anterior)")
            errors.append(key)
            values = existing.get("series", {}).get(key, {})

        values = dict(sorted(values.items()))
        series_out[key] = values
        meta_out[key] = build_meta(cfg, values)
        print(f"  OK: {meta_out[key]['count']} meses ({meta_out[key]['firstMonth']} a {meta_out[key]['lastMonth']})", flush=True)

    # Poupança – somente juros (sem TR)
    rent = series_out.get("POUPANCA_RENT", {})
    tr = series_out.get("TR", {})
    pou: dict[str, float] = {}
    last_rent = max(rent) if rent else current_ym
    for ym in month_iter("1991-02", last_rent):
        if ym >= "2012-06" and ym in rent and ym in tr:
            pou[ym] = round(((1 + rent[ym] / 100) / (1 + tr[ym] / 100) - 1) * 100, 4)
        elif ym < "2012-06":
            pou[ym] = 0.5
    series_out["POUPANCA"] = pou
    meta_out["POUPANCA"] = build_meta(DERIVED_POUPANCA, pou)
    print(f"POUPANCA (juros): {meta_out['POUPANCA']['count']} meses", flush=True)

    payload = {
        "updatedAt": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "meta": meta_out,
        "series": series_out,
    }
    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Arquivo gravado em {out_path} ({out_path.stat().st_size:,} bytes)")
    if len(errors) == len(SERIES):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
