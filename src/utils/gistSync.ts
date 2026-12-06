import type { CalculationState } from '../types/calculator';

const TOKEN_STORAGE_KEY = 'calc_jur_gh_token';
const GIST_PREFIX = '[Calculadora Jurídica] ';
const GIST_FILENAME = 'calculo-juridico.json';

export interface SavedGistItem {
  id: string;
  description: string;
  updatedAt: string;
  htmlUrl: string;
}

export function getSavedGitHubToken(): string {
  return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
}

export function setSavedGitHubToken(token: string): void {
  if (token.trim()) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function ghFetch(path: string, token: string, init?: RequestInit) {
  const resp = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`GitHub API (${resp.status}): ${text.slice(0, 180)}`);
  }
  return resp.json();
}

export async function listSavedGists(token: string): Promise<SavedGistItem[]> {
  const data = await ghFetch('/gists?per_page=50', token);
  return (data as Array<any>)
    .filter((g) => g.files && g.files[GIST_FILENAME])
    .map((g) => ({
      id: g.id,
      description: (g.description || 'Sem título').replace(GIST_PREFIX, ''),
      updatedAt: g.updated_at,
      htmlUrl: g.html_url,
    }));
}

export async function saveCalculationToGist(
  token: string,
  state: CalculationState,
  existingGistId?: string
): Promise<SavedGistItem> {
  const label =
    state.title ||
    state.caseInfo.processNumber ||
    `Cálculo ${new Date().toLocaleDateString('pt-BR')}`;
  const body = {
    description: `${GIST_PREFIX}${label}`,
    public: false,
    files: {
      [GIST_FILENAME]: {
        content: JSON.stringify(state, null, 2),
      },
    },
  };

  const data = existingGistId
    ? await ghFetch(`/gists/${existingGistId}`, token, {
        method: 'PATCH',
        body: JSON.stringify(body),
      })
    : await ghFetch('/gists', token, {
        method: 'POST',
        body: JSON.stringify(body),
      });

  return {
    id: data.id,
    description: label,
    updatedAt: data.updated_at,
    htmlUrl: data.html_url,
  };
}

export async function loadCalculationFromGist(
  token: string,
  gistId: string
): Promise<CalculationState> {
  const data = await ghFetch(`/gists/${gistId}`, token);
  const file = data.files?.[GIST_FILENAME];
  if (!file) {
    throw new Error('Arquivo de cálculo não encontrado neste Gist.');
  }
  const content =
    file.truncated || file.content == null ? await (await fetch(file.raw_url)).text() : file.content;
  return JSON.parse(content) as CalculationState;
}
