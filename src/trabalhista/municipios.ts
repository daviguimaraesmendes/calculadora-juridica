/** Códigos de município da tabela interna do PJe-Calc, baixados só quando a página abre. */
export type Municipios = Record<string, Array<[number, string]>>;

let pedido: Promise<Municipios> | null = null;

export function carregarMunicipios(): Promise<Municipios> {
  pedido ??= fetch('../data/municipios-pjecalc.json').then((r) => {
    if (!r.ok) throw new Error('municípios');
    return r.json();
  });
  pedido.catch(() => (pedido = null));
  return pedido;
}

export const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

export function acharMunicipio(m: Municipios, nome: string, uf: string): number | null {
  const alvo = normalizar(nome);
  const achados = Object.entries(m)
    .filter(([sigla]) => !uf || sigla === uf)
    .flatMap(([, l]) => l.filter(([, n]) => normalizar(n) === alvo));
  return achados.length === 1 ? achados[0][0] : null;
}

export function ufDo(m: Municipios, codigo: number | null): string {
  return Object.entries(m).find(([, l]) => l.some(([c]) => c === codigo))?.[0] ?? '';
}
