import React from 'react';
import { NumberField } from '../components/NumberField';
import { formatBRL } from '../utils/format';
import { Campo } from './Campo';
import { RESCISORIAS } from './ia';
import type { CalculoTrabalhista, Rescisorias } from './types';
import { apurarRescisorias, percentualMultaFgts, rescisoriasCabiveis, validar } from './verbas';

interface Props {
  calc: CalculoTrabalhista;
  onChange: (d: Partial<Rescisorias>) => void;
}

export const RescisaoCard: React.FC<Props> = ({ calc, onChange }) => {
  const { contrato: c, rescisorias: r } = calc;
  if (c.motivo === 'ATIVO') return null;
  const pronto = validar({ ...calc, pedidos: [] }).length === 0;
  const valores = new Map(r.ativo && pronto ? apurarRescisorias(calc).map((v) => [v.chave, v]) : []);
  const cabiveis = rescisoriasCabiveis(c.motivo).filter((id) => id !== 'aviso' || c.avisoIndenizado);
  const pct = percentualMultaFgts(c);
  return (
    <section className="card" aria-label="Verbas rescisórias">
      <h2 className="card-title">
        3. Verbas rescisórias
        <label className="checkbox-row">
          <input type="checkbox" checked={r.ativo} onChange={(e) => onChange({ ativo: e.target.checked })} />
          Cobrar
        </label>
      </h2>
      {!r.ativo ? (
        <p className="field-hint">Marque "Cobrar" se o acerto não foi pago ou foi pago a menor.</p>
      ) : (
        <>
          <div className="grid-3">
            <Campo rotulo="Férias vencidas sem pagamento" dica="Períodos completos">
              {(id) => <NumberField id={id} kind="integer" value={r.periodosVencidos} onChange={(periodosVencidos) => onChange({ periodosVencidos })} />}
            </Campo>
            <Campo rotulo="Desses, devidos em dobro" dica="Fora do período concessivo (art. 137 da CLT)">
              {(id) => <NumberField id={id} kind="integer" value={r.periodosEmDobro} onChange={(periodosEmDobro) => onChange({ periodosEmDobro })} />}
            </Campo>
            {pct > 0 && (
              <Campo rotulo="Saldo do FGTS (R$)" dica={`Saldo para fins rescisórios, base da multa de ${pct}%`}>
                {(id) => <NumberField id={id} blankZero placeholder="0,00" value={r.saldoFgts} onChange={(saldoFgts) => onChange({ saldoFgts })} />}
              </Campo>
            )}
          </div>
          <div className="table-wrap trab-tabela">
            <table className="dm-table">
              <thead>
                <tr><th>Parcela</th><th className="num">Devido</th><th className="num">Já pago (R$)</th></tr>
              </thead>
              <tbody>
                {cabiveis.map((id) => (
                  <tr key={id}>
                    <td>
                      <label className="checkbox-row">
                        <input type="checkbox" checked={r.incluir[id]} onChange={(e) => onChange({ incluir: { ...r.incluir, [id]: e.target.checked } })} />
                        {RESCISORIAS[id]}
                      </label>
                      {valores.get(id) && <div className="field-hint">{valores.get(id)!.memoria}</div>}
                    </td>
                    <td className="num">{valores.get(id) ? formatBRL(valores.get(id)!.valor) : '–'}</td>
                    <td className="num">
                      <NumberField className="trab-pago" aria-label={`Já pago: ${RESCISORIAS[id]}`} blankZero placeholder="0,00" disabled={!r.incluir[id]}
                        value={r.pago[id] ?? 0} onChange={(v) => onChange({ pago: { ...r.pago, [id]: v } })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
};
