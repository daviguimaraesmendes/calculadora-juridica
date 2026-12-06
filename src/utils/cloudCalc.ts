import type { CalculationState } from '../types/calculator';

/**
 * Identificador de cálculo (à moda do PROJEF) com armazenamento na nuvem do GitHub.
 *
 * O identificador tem 16 caracteres (Crockford base32, 80 bits aleatórios) e cumpre duas funções:
 *  - localiza o arquivo: c/<SHA-256("cj-loc:" + ID)[0..24]>.json no ramo `calculos` do repositório;
 *  - é a chave: AES-GCM 256 com chave SHA-256("cj-key:" + ID).
 * O repositório é público, mas só guarda texto cifrado: sem o identificador, o arquivo é ilegível
 * e não há como saber a que processo se refere. Quem tem o identificador (ou o link) reabre o cálculo
 * sem login; gravar exige token do GitHub com permissão de escrita no repositório.
 */
export const CLOUD_REPO = {
  owner: 'daviguimaraesmendes',
  repo: 'calculadora-juridica',
  branch: 'calculos',
  dir: 'c',
};

export const APP_URL = 'https://daviguimaraesmendes.github.io/calculadora-juridica/';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ID_LEN = 16;

export function generateCalcId(): string {
  const bytes = new Uint8Array(ID_LEN);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b & 31];
  return formatCalcId(out);
}

export function formatCalcId(raw: string): string {
  return (raw.match(/.{1,4}/g) || []).join('-');
}

/** Aceita minúsculas, espaços, hífens e as trocas usuais (O→0, I/L→1, U→V). Retorna null se inválido. */
export function normalizeCalcId(input: string): string | null {
  const clean = (input || '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/U/g, 'V');
  if (clean.length !== ID_LEN) return null;
  for (const ch of clean) if (!ALPHABET.includes(ch)) return null;
  return formatCalcId(clean);
}

/** Extrai o identificador de um link (…#c=XXXX-…) ou do próprio texto colado. */
export function calcIdFromText(text: string): string | null {
  const m = /[#&?]c=([0-9A-Za-z-]{16,24})/.exec(text || '');
  return normalizeCalcId(m ? m[1] : text);
}

export function calcLink(id: string): string {
  return `${APP_URL}#c=${id}`;
}

async function sha256(text: string): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return new Uint8Array(buf);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64.replace(/\s/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function cloudPath(id: string): Promise<string> {
  const loc = toHex(await sha256(`cj-loc:${id}`)).slice(0, 24);
  return `${CLOUD_REPO.dir}/${loc}.json`;
}

async function cryptoKey(id: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', await sha256(`cj-key:${id}`), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

interface Envelope {
  v: 1;
  alg: 'AES-GCM-256';
  iv: string;
  ct: string;
}

export async function encryptState(id: string, state: CalculationState): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(state));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(id), data));
  return { v: 1, alg: 'AES-GCM-256', iv: toB64(iv), ct: toB64(ct) };
}

export async function decryptState(id: string, env: Envelope): Promise<unknown> {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64(env.iv) },
      await cryptoKey(id),
      fromB64(env.ct)
    );
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error('Não foi possível abrir: o identificador não corresponde a este arquivo.');
  }
}

/** Impressão digital do conteúdo, para saber se há alterações não salvas na nuvem. */
export function contentHash(state: CalculationState): string {
  const { cloudSavedAt: _a, cloudSavedHash: _b, updatedAt: _c, ...rest } = state;
  const text = JSON.stringify(rest);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

const API = `https://api.github.com/repos/${CLOUD_REPO.owner}/${CLOUD_REPO.repo}`;

function ghError(status: number, body: string): Error {
  if (status === 401) return new Error('Token do GitHub inválido ou expirado.');
  if (status === 403 && /rate limit/i.test(body))
    return new Error('Limite de consultas do GitHub atingido; tente novamente em alguns minutos.');
  if (status === 403 || status === 404)
    return new Error(
      'O token não tem permissão de escrita no repositório (Contents: Read and write) ou o ramo "calculos" não existe.'
    );
  return new Error(`GitHub (${status}): ${body.slice(0, 160)}`);
}

async function currentSha(path: string, token: string): Promise<string | undefined> {
  const r = await fetch(`${API}/contents/${path}?ref=${CLOUD_REPO.branch}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  });
  if (r.status === 404) return undefined;
  if (!r.ok) throw ghError(r.status, await r.text());
  return (await r.json()).sha;
}

/**
 * Grava o cálculo cifrado. Versões salvas são imutáveis: se já houver arquivo com este identificador,
 * a gravação é recusada (alterações posteriores recebem novo identificador).
 */
export async function saveToCloud(token: string, id: string, state: CalculationState): Promise<void> {
  const path = await cloudPath(id);
  const env = await encryptState(id, state);
  if (await currentSha(path, token)) {
    throw new Error(`O cálculo ${id} já está salvo e não pode ser alterado; salve como nova versão.`);
  }
  const r = await fetch(`${API}/contents/${path}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: `Cálculo ${path.slice(CLOUD_REPO.dir.length + 1, CLOUD_REPO.dir.length + 9)}`,
      content: btoa(JSON.stringify(env)),
      branch: CLOUD_REPO.branch,
    }),
  });
  if (!r.ok) throw ghError(r.status, await r.text());
}

/** Abre um cálculo pelo identificador; não exige login. */
export async function loadFromCloud(id: string, token?: string): Promise<unknown> {
  const path = await cloudPath(id);
  let text: string | null = null;
  // 1) API (sempre atual); 2) raw.githubusercontent (sem limite de consultas, cache de ~5 min)
  try {
    const r = await fetch(`${API}/contents/${path}?ref=${CLOUD_REPO.branch}`, {
      headers: {
        Accept: 'application/vnd.github.raw',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: 'no-store',
    });
    if (r.status === 404) throw new Error('Nenhum cálculo salvo na nuvem com este identificador.');
    if (r.ok) text = await r.text();
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Nenhum')) throw e;
  }
  if (text === null) {
    const r = await fetch(
      `https://raw.githubusercontent.com/${CLOUD_REPO.owner}/${CLOUD_REPO.repo}/${CLOUD_REPO.branch}/${path}`,
      { cache: 'no-store' }
    );
    if (r.status === 404) throw new Error('Nenhum cálculo salvo na nuvem com este identificador.');
    if (!r.ok) throw new Error(`Falha ao consultar a nuvem (HTTP ${r.status}).`);
    text = await r.text();
  }
  return decryptState(id, JSON.parse(text) as Envelope);
}

/** Remove o arquivo do ramo atual (o histórico do git mantém apenas o conteúdo cifrado). */
export async function deleteFromCloud(token: string, id: string): Promise<boolean> {
  const path = await cloudPath(id);
  const sha = await currentSha(path, token);
  if (!sha) return false;
  const r = await fetch(`${API}/contents/${path}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ message: 'Remove cálculo', sha, branch: CLOUD_REPO.branch }),
  });
  if (!r.ok) throw ghError(r.status, await r.text());
  return true;
}

/** Cálculos salvos ou abertos neste navegador (só local; a nuvem guarda apenas texto cifrado). */
export interface RecentCalc {
  id: string;
  title: string;
  process: string;
  at: string;
}

const RECENTS_KEY = 'calc_jur_recentes';

export function loadRecents(): RecentCalc[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function rememberRecent(state: CalculationState): void {
  try {
    const item: RecentCalc = {
      id: state.calcId,
      title: state.title || '',
      process: state.caseInfo?.processNumber || '',
      at: new Date().toISOString(),
    };
    const next = [item, ...loadRecents().filter((r) => r.id !== item.id)].slice(0, 30);
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // armazenamento indisponível
  }
}

export function forgetRecent(id: string): void {
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(loadRecents().filter((r) => r.id !== id)));
  } catch {
    // armazenamento indisponível
  }
}
