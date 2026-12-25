import type { InterestStartMode, UpdateRegime } from '../types/calculator';
import { PRESET_REGIMES } from './presets';

export type CriterioTitulo = 'NAO_FIXOU' | 'INPC_1' | 'IPCAE_1' | 'IGPM_1' | 'SO_SELIC' | 'SO_CORRECAO';
export type OrigemCredito = 'CONTRATO' | 'VENCIMENTO' | 'ATO_ILICITO' | 'TITULO';

export interface RespostasRegime {
  criterio: CriterioTitulo;
  origem: OrigemCredito;
  /** Só usado quando a decisão já fixa o termo inicial dos juros. */
  marcoTitulo: InterestStartMode;
}

const MODELO: Record<CriterioTitulo, { id: string; motivo: string }> = {
  NAO_FIXOU: {
    id: 'preset-civel-tema1368',
    motivo:
      'Sem critério no título, a taxa legal do art. 406 do CC é a SELIC até 29/08/2024 (STJ, Tema 1368) e, desde 30/08/2024, vale IPCA + Taxa Legal (Lei nº 14.905/2024).',
  },
  INPC_1: {
    id: 'preset-civel-lei-14905-inpc',
    motivo:
      'Aplica INPC + 1% ao mês até 29/08/2024 e IPCA + Taxa Legal depois. Se o título manda manter o mesmo critério até o pagamento, apague a data final da primeira faixa e remova a segunda.',
  },
  IPCAE_1: {
    id: 'preset-civel-lei-14905-ipcae',
    motivo:
      'Aplica IPCA-E + 1% ao mês até 29/08/2024 e IPCA + Taxa Legal depois. Se o título manda manter o mesmo critério até o pagamento, apague a data final da primeira faixa e remova a segunda.',
  },
  IGPM_1: {
    id: 'preset-contratual-igpm',
    motivo: 'Mantém o que as partes contrataram. Confira no contrato a taxa de juros e se há multa.',
  },
  SO_SELIC: {
    id: 'preset-selic-pura',
    motivo: 'Aplica a SELIC desde a data de cada parcela. Ela já soma correção e juros: não acrescente outra taxa.',
  },
  SO_CORRECAO: {
    id: 'preset-somente-correcao-inpc',
    motivo: 'Usa o INPC. Se a decisão indicar outro índice, troque-o na faixa do regime.',
  },
};

const MARCO: Record<Exclude<OrigemCredito, 'TITULO'>, { modo: InterestStartMode; motivo: string }> = {
  CONTRATO: {
    modo: 'CITACAO',
    motivo: 'Juros desde a citação (art. 405 do CC). Informe a data da citação na aba 1.',
  },
  VENCIMENTO: {
    modo: 'PARCEL_DATE',
    motivo:
      'Juros desde o vencimento de cada parcela (art. 397 do CC). Lance cada parcela com a data em que venceu.',
  },
  ATO_ILICITO: {
    modo: 'PARCEL_DATE',
    motivo:
      'Juros desde o evento danoso (Súmula 54 do STJ). No dano moral, a correção começa na data da decisão que fixou o valor (Súmula 362 do STJ): lance a parcela com essa data e, em “Marco de juros”, informe a data do evento.',
  },
};

/** Sem juros, ou com a SELIC desde a parcela, o termo inicial dos juros não altera a conta. */
export function perguntaJuros(criterio: CriterioTitulo): boolean {
  return criterio !== 'SO_CORRECAO' && criterio !== 'SO_SELIC';
}

export function sugerirRegime({ criterio, origem, marcoTitulo }: RespostasRegime): {
  regime: UpdateRegime;
  motivos: string[];
} {
  const { id, motivo } = MODELO[criterio];
  const modelo = PRESET_REGIMES.find((p) => p.id === id);
  if (!modelo) throw new Error(`Modelo inexistente: ${id}`);
  if (!perguntaJuros(criterio)) return { regime: modelo, motivos: [motivo] };

  const marco =
    origem !== 'TITULO'
      ? MARCO[origem]
      : {
          modo: marcoTitulo,
          motivo:
            marcoTitulo === 'PARCEL_DATE'
              ? 'Juros desde a data de cada parcela, como a decisão fixou.'
              : 'Juros desde o marco que a decisão fixou. Informe essa data na aba 1.',
        };
  return {
    regime: { ...modelo, defaultInterestStart: marco.modo },
    motivos: [motivo, marco.motivo],
  };
}
