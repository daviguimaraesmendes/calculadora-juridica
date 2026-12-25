import { describe, expect, it } from 'vitest';
import { calculoExemplo } from './padrao';
import { gerarPjc, gerarXml, processoValido } from './pjc';
import { apurarVerbas } from './verbas';

describe('exportação .PJC', () => {
  const c = calculoExemplo();
  c.contrato.liquidacao = '2026-11-30';
  const { verbas } = apurarVerbas(c);

  it('leva todas as verbas, sem se passar por cálculo liquidado', () => {
    const xml = gerarXml(c, verbas, '2026-12-25');
    expect(xml).toContain('ISO-8859-1');
    expect(xml).toMatch(/hashCalculoCorreto>\s*false/);
    expect(xml).toContain('Reclamante de exemplo');
    expect(new Marcas(xml).equilibrado()).toBe(true);
  });

  it('escapa marcação nos nomes', () => {
    const x = structuredClone(c);
    x.contrato.reclamada = 'A & B <Ltda>';
    const xml = gerarXml(x, verbas, '2026-12-25');
    expect(xml).toContain('A &amp; B &lt;Ltda&gt;');
  });

  it('entrega um ZIP que abre', () => {
    const { nome, dados } = gerarPjc(c, verbas, '2026-12-25');
    expect(nome).toMatch(/\.PJC$/i);
    const v = new DataView(dados.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    const ini = 30 + v.getUint16(26, true) + v.getUint16(28, true);
    expect(v.getUint16(8, true)).toBe(0); // sem compressão
    const texto = new TextDecoder('latin1').decode(dados.slice(ini, ini + v.getUint32(18, true)));
    expect(texto).toContain('<Calculo');
  });

  it('confere o dígito do processo e exige o município', () => {
    expect(processoValido('')).toBe(true);
    expect(processoValido('0000001-00.2024.5.07.0001')).toBe(false);
    const x = structuredClone(c);
    x.contrato.municipio = null;
    expect(() => gerarXml(x, verbas, '2026-12-25')).toThrow(/município/i);
  });
});

/** Confere só o aninhamento das marcas; a importação foi testada no próprio PJe-Calc. */
class Marcas {
  constructor(private xml: string) {}
  equilibrado(): boolean {
    const pilha: string[] = [];
    for (const [, fecha, nome, vazia] of this.xml.matchAll(/<(\/?)([A-Za-z_][\w.-]*)[^<>]*?(\/?)>/g)) {
      if (fecha) {
        if (pilha.pop() !== nome) return false;
      } else if (!vazia) pilha.push(nome);
    }
    return pilha.length === 0;
  }
}
