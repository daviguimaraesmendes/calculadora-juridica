#!/usr/bin/env python3
"""
Atualizador automático de índices oficiais (BCB SGS e IBGE SIDRA) para a Calculadora Jurídica.
Usa apenas biblioteca padrão do Python 3. Gera public/data/indices.json.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

START_YEAR = 1994  # Plano Real (07/1994 em diante)

BCB_SERIES = {
    "IPCA": {
        "code": 433,
        "name": "IPCA (IBGE)",
        "description": "Índice Nacional de Preços ao Consumidor Amplo – variação mensal (%)",
        "source": "IBGE / BCB SGS 433",
        "kind": "correction",
        "daily_first_only": False,
    },
    "IPCA_E": {
        "code": 10764,
        "name": "IPCA-E (IBGE)",
        "description": "Índice Nacional de Preços ao Consumidor Amplo Especial – variação mensal (%)",
        "source": "IBGE / BCB SGS 10764",
        "kind": "correction",
        "daily_first_only": False,
    },
    "INPC": {
        "code": 188,
        "name": "INPC (IBGE)",
        "description": "Índice Nacional de Preços ao Consumidor – variação mensal (%)",
        "source": "IBGE / BCB SGS 188",
        "kind": "correction",
        "daily_first_only": False,
    },
    "IGPM": {
        "code": 189,
        "name": "IGP-M (FGV)",
        "description": "Índice Geral de Preços do Mercado – variação mensal (%)",
        "source": "FGV / BCB SGS 189",
        "kind": "correction",
        "daily_first_only": False,
    },
    "IGPDI": {
        "code": 190,
        "name": "IGP-DI (FGV)",
        "description": "Índice Geral de Preços – Disponibilidade Interna – variação mensal (%)",
        "source": "FGV / BCB SGS 190",
        "kind": "correction",
        "daily_first_only": False,
    },
    "TR": {
        "code": 226,
        "name": "TR (BCB)",
        "description": "Taxa Referencial – referência dia 1º de cada mês (%)",
        "source": "BCB SGS 226",
        "kind": "correction",
        "daily_first_only": True,
    },
    "SELIC": {
        "code": 4390,
        "name": "SELIC (BCB)",
        "description": "Taxa Selic acumulada no mês (%) – engloba correção e juros",
        "source": "BCB SGS 4390",
        "kind": "selic",
        "daily_first_only": False,
    },
    "POUPANCA": {
        "code": 196,
        "name": "Poupança (BCB)",
        "description": "Rendimento mensal da poupança – referência dia 1º (%)",
        "source": "BCB SGS 196",
        "kind": "interest",
        "daily_first_only": True,
    },
    "TAXA_LEGAL": {
        "code": 29543,
        "name": "Taxa Legal (Lei 14.905/2024)",
        "description": "Taxa Legal de juros (art. 406, § 1º, CC – Res. CMN 5.171/2024) (%)",
        "source": "BCB SGS 29543",
        "kind": "interest",
        "daily_first_only": False,
        "start_year": 2024,
    },
}


def fetch_json(url: str, retries: int = 3, timeout: int = 25):
    headers = {
        "User-Agent": "CalculadoraJuridica-DaviMendes/1.0 (+https://github.com/daviguimaraesmendes/calculadora-juridica)",
        "Accept": "application/json",
    }
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return []
            last_err = e
        except Exception as e:
            last_err = e
        time.sleep(1.2 * attempt)
    raise RuntimeError(f"Falha ao consultar {url}: {last_err}")


def fetch_bcb_series(code: int, start_year: int, daily_first_only: bool) -> dict[str, float]:
    today = dt.date.today()
    end_year = today.year
    result: dict[str, float] = {}

    # BCB SGS limita consultas longas em séries diárias (máx. 10 anos por requisição).
    step = 5 if daily_first_only else 10
    cur_start = start_year
    while cur_start <= end_year:
        cur_end = min(cur_start + step - 1, end_year)
        d_ini = f"01/07/{cur_start}" if cur_start == 1994 else f"01/01/{cur_start}"
        d_fim = today.strftime("%d/%m/%Y") if cur_end == end_year else f"31/12/{cur_end}"
        url = (
            f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados"
            f"?formato=json&dataInicial={d_ini}&dataFinal={d_fim}"
        )
        rows = fetch_json(url)
        for row in rows:
            date_str = row.get("data", "")
            val_str = row.get("valor", "")
            if not date_str or val_str in ("", None):
                continue
            parts = date_str.split("/")
            if len(parts) != 3:
                continue
            day, month, year = parts
            if daily_first_only and day != "01":
                continue
            ym = f"{year}-{month}"
            try:
                result[ym] = round(float(val_str), 6)
            except ValueError:
                continue
        cur_start = cur_end + 1
    return dict(sorted(result.items()))


def fetch_ibge_recent(table: int, variable: int, months: int = 12) -> dict[str, float]:
    """Busca os últimos meses diretamente da API de Agregados do IBGE para atualização imediata."""
    url = (
        f"https://servicodados.ibge.gov.br/api/v3/agregados/{table}"
        f"/periodos/-{months}/variaveis/{variable}?localidades=N1[all]"
    )
    data = fetch_json(url)
    out: dict[str, float] = {}
    try:
        serie = data[0]["resultados"][0]["series"][0]["serie"]
        for period, val in serie.items():
            if len(period) == 6 and val not in ("", None, "...", "-"):
                ym = f"{period[:4]}-{period[4:]}"
                out[ym] = round(float(val), 6)
    except Exception:
        pass
    return out


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    out_path = root / "public" / "data" / "indices.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    existing_data: dict = {}
    if out_path.exists():
        try:
            existing_data = json.loads(out_path.read_text(encoding="utf-8"))
        except Exception:
            existing_data = {}

    series_out: dict[str, dict[str, float]] = {}
    meta_out: dict[str, dict] = {}
    errors: list[str] = []

    for key, cfg in BCB_SERIES.items():
        print(f"Buscando {key} (BCB SGS {cfg['code']})...", flush=True)
        try:
            s_year = cfg.get("start_year", START_YEAR)
            values = fetch_bcb_series(cfg["code"], s_year, cfg["daily_first_only"])
        except Exception as exc:
            print(f"  AVISO: erro em {key}: {exc}", file=sys.stderr)
            errors.append(f"{key}: {exc}")
            values = existing_data.get("series", {}).get(key, {})

        # Complementa IPCA e INPC com dados mais recentes direto do IBGE (caso BCB ainda não tenha replicado)
        if key == "IPCA":
            try:
                ibge_vals = fetch_ibge_recent(1737, 63, 12)
                values.update(ibge_vals)
            except Exception as exc:
                print(f"  AVISO IBGE IPCA: {exc}", file=sys.stderr)
        elif key == "INPC":
            try:
                ibge_vals = fetch_ibge_recent(1736, 44, 12)
                values.update(ibge_vals)
            except Exception as exc:
                print(f"  AVISO IBGE INPC: {exc}", file=sys.stderr)

        values = dict(sorted(values.items()))
        series_out[key] = values
        keys_sorted = list(values.keys())
        meta_out[key] = {
            "name": cfg["name"],
            "description": cfg["description"],
            "source": cfg["source"],
            "kind": cfg["kind"],
            "firstMonth": keys_sorted[0] if keys_sorted else None,
            "lastMonth": keys_sorted[-1] if keys_sorted else None,
            "count": len(keys_sorted),
        }
        print(
            f"  OK: {len(keys_sorted)} meses ({meta_out[key]['firstMonth']} a {meta_out[key]['lastMonth']})",
            flush=True,
        )

    payload = {
        "updatedAt": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "meta": meta_out,
        "series": series_out,
    }

    out_path.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"Arquivo gravado em {out_path} ({out_path.stat().st_size:,} bytes)")
    if errors and not any(series_out.values()):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
