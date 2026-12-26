import { describe, expect, it } from 'vitest';
import { lerCopia } from './estado';
import { aplicarLeitura, lerResposta, montarPrompt } from './ia';
import { calculoExemplo, calculoVazio } from './padrao';

const resposta = JSON.stringify({
  contrato: {
    reclamante: 'Fulano', municipio: 'Fortaleza', uf: 'CE', admissao: '2021-03-01', demissao: '2024-02-10', motivo: 'SEM_JUSTA_CAUSA',
    salarios: [{ desde: '2021-03', valor: 2000 }, { desde: '2023-03', valor: 2300 }],
  },
  rescisorias: { parcelas: ['aviso', 'feriasVencidas', 'inexistente'], periodosVencidos: null, pagas: [{ parcela: 'aviso', valor: 1500 }, { parcela: 'saldo', valor: 900 }] },
  pedidos: [
    { tipo: 'HORAS_EXTRAS', nome: 'Horas extras 50%', horas: 7, unidade: 'SEMANA', percentual: 50, pagina: 3, trecho: 'defiro 7 horas' },
    { tipo: 'HORAS_EXTRAS', nome: 'Domingos', horas: null, percentual: 100 },
    { tipo: 'DANO_MORAL', nome: 'Dano moral' },
  ],
  fontes: { admissao: { pagina: 2, trecho: 'admitido em 01/03/2021' } },
  alertas: ['Confira a jornada.'],
});

describe('leitura por IA', () => {
  const l = lerResposta('Segue:\n```json\n' + resposta + '\n```');

  it('converte horas semanais e guarda a fonte', () => {
    const novo = aplicarLeitura(calculoVazio(), l, new Set(l.itens.map((i) => i.chave)));
    expect(novo.pedidos.map((p) => p.horas)).toEqual([30, 0]);
    expect(novo.contrato.salarios).toHaveLength(2);
    // Parcela que não foi pedida não entra como paga
    expect(novo.rescisorias.pago).toEqual({ aviso: 1500 });
    expect(novo.rescisorias.incluir).toMatchObject({ aviso: true, feriasVencidas: true, decimo: false });
    expect(l.itens.find((i) => i.chave === 'admissao')?.fonte).toEqual({ pagina: 2, trecho: 'admitido em 01/03/2021' });
  });

  it('avisa o que faltou em vez de supor', () => {
    const t = l.alertas.join('\n');
    expect(t).toContain('Domingos: a quantidade de horas não consta');
    expect(t).toContain('Pedido não reconhecido: Dano moral');
    expect(t).toContain('quantos períodos');
  });

  it('só aplica o que ficou marcado e não altera o original', () => {
    const original = calculoExemplo();
    const novo = aplicarLeitura(original, l, new Set(['reclamante']));
    expect(novo.contrato.reclamante).toBe('Fulano');
    expect(novo.contrato.admissao).toBe(original.contrato.admissao);
    expect(novo.pedidos).toEqual(original.pedidos);
    expect(original.contrato.reclamante).not.toBe('Fulano');
  });

  it('recusa resposta sem dados e delimita o documento no pedido', () => {
    expect(() => lerResposta('{}')).toThrow();
    expect(montarPrompt('TEXTO DA PEÇA', false)).toContain('<documento>\nTEXTO DA PEÇA');
  });
});

describe('cópia do cálculo', () => {
  it('volta igual e recusa arquivo estranho', () => {
    const c = calculoExemplo();
    expect(lerCopia(JSON.stringify(c))).toEqual(c);
    expect(() => lerCopia('{"versao":1}')).toThrow(/não é uma cópia/);
  });
});
