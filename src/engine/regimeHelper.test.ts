import { describe, expect, it } from 'vitest';
import { missingInterestStartWarnings } from './calculator';
import { PRESET_REGIMES } from './presets';
import { sugerirRegime, type CriterioTitulo } from './regimeHelper';
import { createInitialState } from './state';
import type { Parcel } from '../types/calculator';

const criterios: CriterioTitulo[] = ['NAO_FIXOU', 'INPC_1', 'IPCAE_1', 'IGPM_1', 'SO_SELIC', 'SO_CORRECAO'];

describe('ajuda para escolher o regime', () => {
  it('todo critério leva a um modelo existente, sem alterar as faixas', () => {
    for (const criterio of criterios) {
      const { regime, motivos } = sugerirRegime({ criterio, origem: 'CONTRATO', marcoTitulo: 'CITACAO' });
      const modelo = PRESET_REGIMES.find((p) => p.id === regime.id)!;
      expect(regime.periods).toEqual(modelo.periods);
      expect(motivos.length).toBeGreaterThan(0);
    }
  });

  it('define o termo inicial dos juros pela origem do crédito', () => {
    const marco = (origem: 'CONTRATO' | 'VENCIMENTO' | 'ATO_ILICITO' | 'TITULO') =>
      sugerirRegime({ criterio: 'NAO_FIXOU', origem, marcoTitulo: 'AJUIZAMENTO' }).regime.defaultInterestStart;
    expect(marco('CONTRATO')).toBe('CITACAO');
    expect(marco('VENCIMENTO')).toBe('PARCEL_DATE');
    expect(marco('ATO_ILICITO')).toBe('PARCEL_DATE');
    expect(marco('TITULO')).toBe('AJUIZAMENTO');
  });
});

describe('aviso de marco dos juros sem data', () => {
  const comParcela = (extra: Partial<Parcel> = {}) => {
    const s = createInitialState();
    const parcel = { id: 'p', date: '2023-01-10', amount: 1000, regimeId: s.defaultRegimeId, ...extra } as Parcel;
    return { ...s, parcels: [parcel] };
  };

  it('avisa quando o regime usa a citação e ela não foi informada', () => {
    const s = comParcela();
    expect(missingInterestStartWarnings(s)[0]).toContain('data da citação');
    expect(
      missingInterestStartWarnings({ ...s, caseInfo: { ...s.caseInfo, citationDate: '2023-05-02' } })
    ).toEqual([]);
  });

  it('não avisa em regime só de correção nem com marco próprio na parcela', () => {
    const s = comParcela({ interestStartOverride: 'PARCEL_DATE' });
    expect(missingInterestStartWarnings(s)).toEqual([]);
    const correcao = s.regimes.find((r) => r.periods.every((p) => p.interestType === 'NONE'))!;
    expect(missingInterestStartWarnings(comParcela({ regimeId: correcao.id }))).toEqual([]);
  });
});
