/**
 * Chamada direta do navegador aos provedores de IA, com a chave do próprio usuário (BYOK).
 * A chave nunca passa por servidor deste projeto: fica no navegador e vai só ao provedor.
 */
import { geminiResponseSchema } from '../engine/aiExtraction';

export type AiProviderId = 'gemini' | 'openrouter' | 'openai';

export interface AiProviderMeta {
  id: AiProviderId;
  label: string;
  short: string;
  defaultModel: string;
  keyPlaceholder: string;
  keyUrl: string;
  /** Passo a passo para obter a chave */
  steps: string[];
  privacy: string;
  keyOptional?: boolean;
}

export const AI_PROVIDERS: Record<AiProviderId, AiProviderMeta> = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini (recomendado – plano gratuito)',
    short: 'Gemini',
    defaultModel: 'gemini-flash-latest',
    keyPlaceholder: 'AIza…',
    keyUrl: 'https://aistudio.google.com/apikey',
    steps: [
      'Acesse aistudio.google.com/apikey e entre com uma conta Google.',
      'Clique em "Create API key" (Criar chave de API). Se pedir, aceite os termos e deixe o Google criar um projeto.',
      'Copie a chave (em geral, começa com "AIza") e cole no campo ao lado. Não é preciso cadastrar cartão.',
    ],
    privacy:
      'No plano gratuito, os termos do Google permitem usar o conteúdo enviado para melhorar os produtos. Para processos sigilosos, ative o faturamento no projeto (plano pago, de custo baixo nesse volume), marque "ocultar CPF/CNPJ" ou use a opção sem chave com uma conta institucional.',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter (vários modelos gratuitos)',
    short: 'OpenRouter',
    defaultModel: 'openrouter/free',
    keyPlaceholder: 'sk-or-…',
    keyUrl: 'https://openrouter.ai/keys',
    steps: [
      'Crie uma conta em openrouter.ai.',
      'Em openrouter.ai/keys, clique em "Create Key" e copie a chave, que começa com "sk-or-".',
      'Modelos terminados em ":free" não custam nada (com limite diário). "openrouter/free" escolhe um gratuito automaticamente.',
    ],
    privacy:
      'Os modelos gratuitos podem registrar o conteúdo enviado, conforme o provedor de cada um. Veja as opções em openrouter.ai/settings/privacy.',
  },
  openai: {
    id: 'openai',
    label: 'Outro compatível com OpenAI (Groq, DeepSeek, Ollama local…)',
    short: 'Compatível OpenAI',
    defaultModel: '',
    keyPlaceholder: 'chave do provedor',
    keyUrl: '',
    steps: [
      'Informe o endereço da API (veja os exemplos) e o nome do modelo.',
      'Groq: console.groq.com/keys. DeepSeek: platform.deepseek.com. OpenAI: platform.openai.com/api-keys.',
      'Ollama no próprio computador dispensa chave: rode o Ollama com OLLAMA_ORIGINS="*" para aceitar chamadas desta página. Nada sai da máquina.',
    ],
    privacy: 'As condições de uso dos dados são as do provedor escolhido. Com Ollama local, nada sai do computador.',
    keyOptional: true,
  },
};

export const OPENAI_COMPATIBLE_PRESETS: Array<{ label: string; baseUrl: string; model: string }> = [
  { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1' },
];

// ---------------------------------------------------------------------------
// Configuração salva no navegador
// ---------------------------------------------------------------------------

const CONFIG_KEY = 'calc_jur_ai_config';
const KEY_PREFIX = 'calc_jur_ai_key_';

export interface AiConfig {
  provider: AiProviderId;
  models: Record<AiProviderId, string>;
  baseUrl: string;
  /** Guarda a chave no navegador (localStorage) ou só nesta aba (sessionStorage) */
  rememberKey: boolean;
}

export function loadAiConfig(): AiConfig {
  const base: AiConfig = {
    provider: 'gemini',
    models: { gemini: AI_PROVIDERS.gemini.defaultModel, openrouter: AI_PROVIDERS.openrouter.defaultModel, openai: '' },
    baseUrl: '',
    rememberKey: true,
  };
  try {
    const raw = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        provider: raw.provider in AI_PROVIDERS ? raw.provider : base.provider,
        models: { ...base.models, ...(raw.models || {}) },
        baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : '',
        rememberKey: raw.rememberKey !== false,
      };
    }
  } catch {
    // configuração corrompida
  }
  return base;
}

export function saveAiConfig(cfg: AiConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // sem armazenamento
  }
}

export function getAiKey(provider: AiProviderId): string {
  try {
    return sessionStorage.getItem(KEY_PREFIX + provider) || localStorage.getItem(KEY_PREFIX + provider) || '';
  } catch {
    return '';
  }
}

export function setAiKey(provider: AiProviderId, key: string, remember: boolean): void {
  try {
    localStorage.removeItem(KEY_PREFIX + provider);
    sessionStorage.removeItem(KEY_PREFIX + provider);
    if (!key.trim()) return;
    (remember ? localStorage : sessionStorage).setItem(KEY_PREFIX + provider, key.trim());
  } catch {
    // sem armazenamento
  }
}

// ---------------------------------------------------------------------------
// Chamadas
// ---------------------------------------------------------------------------

export interface AiCallParams {
  provider: AiProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string;
  prompt: string;
  signal?: AbortSignal;
  /** Esquema da resposta no Gemini; sem ele, usa o da calculadora cível */
  schema?: Record<string, unknown>;
}

function friendlyError(status: number, body: string, provider: string): Error {
  let detail = body;
  try {
    const j = JSON.parse(body);
    detail = j?.error?.message || j?.message || body;
  } catch {
    // corpo não é JSON
  }
  detail = String(detail).slice(0, 300);
  if (status === 401 || status === 403) return new Error(`${provider}: chave recusada (${status}). Confira a chave colada. ${detail}`);
  if (status === 429)
    return new Error(`${provider}: limite de uso atingido (429). Aguarde um pouco, troque de modelo ou reduza as páginas. ${detail}`);
  if (status === 404) return new Error(`${provider}: modelo ou endereço não encontrado (404). Use "Carregar modelos" e escolha outro. ${detail}`);
  if (status === 413 || /context|too long|token/i.test(detail))
    return new Error(`${provider}: texto grande demais para o modelo. Desmarque páginas ou escolha um modelo de contexto maior. ${detail}`);
  return new Error(`${provider} (${status}): ${detail}`);
}

async function callGemini(p: AiCallParams, withSchema = true): Promise<string> {
  const model = p.model.replace(/^models\//, '').trim() || AI_PROVIDERS.gemini.defaultModel;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const generationConfig: Record<string, unknown> = { temperature: 0, responseMimeType: 'application/json' };
  if (withSchema) generationConfig.responseSchema = p.schema ?? geminiResponseSchema();
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': p.apiKey },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: p.prompt }] }], generationConfig }),
    signal: p.signal,
  });
  const body = await resp.text();
  if (!resp.ok) {
    // Alguns modelos não aceitam o esquema: tenta de novo só com JSON
    if (resp.status === 400 && withSchema && /schema|response_?schema|mime/i.test(body)) return callGemini(p, false);
    throw friendlyError(resp.status, body, 'Gemini');
  }
  const j = JSON.parse(body);
  const block = j?.promptFeedback?.blockReason;
  if (block) throw new Error(`Gemini recusou o conteúdo (${block}).`);
  const cand = j?.candidates?.[0];
  const text = (cand?.content?.parts || []).map((x: any) => x?.text || '').join('');
  if (!text) throw new Error(`Gemini não devolveu texto (motivo: ${cand?.finishReason || 'desconhecido'}).`);
  if (cand?.finishReason === 'MAX_TOKENS') throw new Error('A resposta do Gemini foi cortada (limite de saída). Reduza as páginas e tente de novo.');
  return text;
}

async function callOpenAiCompatible(p: AiCallParams, baseUrl: string, label: string, withFormat = true): Promise<string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (p.apiKey) headers.Authorization = `Bearer ${p.apiKey}`;
  if (p.provider === 'openrouter') headers['X-Title'] = 'Calculadora Juridica';
  const payload: Record<string, unknown> = {
    model: p.model,
    temperature: 0,
    messages: [{ role: 'user', content: p.prompt }],
  };
  if (withFormat) payload.response_format = { type: 'json_object' };
  const resp = await fetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: p.signal,
  });
  const body = await resp.text();
  if (!resp.ok) {
    if (resp.status === 400 && withFormat && /response_format|json_object|json mode/i.test(body)) {
      return callOpenAiCompatible(p, baseUrl, label, false);
    }
    throw friendlyError(resp.status, body, label);
  }
  const j = JSON.parse(body);
  if (j?.error) throw new Error(`${label}: ${j.error.message || JSON.stringify(j.error).slice(0, 200)}`);
  const choice = j?.choices?.[0];
  const text = choice?.message?.content;
  if (!text) throw new Error(`${label} não devolveu texto.`);
  if (choice?.finish_reason === 'length') throw new Error(`A resposta de ${label} foi cortada (limite de saída). Reduza as páginas e tente de novo.`);
  return text;
}

/** Envia o prompt e devolve o texto da resposta (que deve ser o JSON). */
export async function callAi(p: AiCallParams): Promise<string> {
  if (!p.apiKey && !AI_PROVIDERS[p.provider].keyOptional) throw new Error('Cole a sua chave de API.');
  if (p.provider === 'gemini') return callGemini(p);
  if (p.provider === 'openrouter') {
    if (!p.model.trim()) throw new Error('Escolha o modelo do OpenRouter.');
    return callOpenAiCompatible(p, 'https://openrouter.ai/api/v1', 'OpenRouter');
  }
  if (!p.baseUrl?.trim()) throw new Error('Informe o endereço da API.');
  if (!p.model.trim()) throw new Error('Informe o nome do modelo.');
  return callOpenAiCompatible(p, p.baseUrl.trim(), 'API');
}

export interface AiModelOption {
  id: string;
  label: string;
}

/** Lista de modelos disponíveis (Gemini exige a chave; OpenRouter é pública e filtra os gratuitos). */
export async function listModels(provider: AiProviderId, apiKey: string, baseUrl = ''): Promise<AiModelOption[]> {
  if (provider === 'gemini') {
    if (!apiKey) throw new Error('Cole a chave antes de carregar os modelos.');
    const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': apiKey },
    });
    const body = await resp.text();
    if (!resp.ok) throw friendlyError(resp.status, body, 'Gemini');
    const j = JSON.parse(body);
    return (j.models || [])
      .filter((m: any) => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/i.test(m.name))
      .map((m: any) => {
        const id = String(m.name).replace(/^models\//, '');
        const ctx = m.inputTokenLimit ? ` · ${Math.round(m.inputTokenLimit / 1000)} mil tokens` : '';
        return { id, label: `${m.displayName || id} (${id})${ctx}` };
      });
  }
  if (provider === 'openrouter') {
    const resp = await fetch('https://openrouter.ai/api/v1/models');
    const body = await resp.text();
    if (!resp.ok) throw friendlyError(resp.status, body, 'OpenRouter');
    const j = JSON.parse(body);
    return (j.data || [])
      .filter((m: any) => String(m?.pricing?.prompt) === '0' && String(m?.pricing?.completion) === '0')
      .filter((m: any) => (m.architecture?.output_modalities || ['text']).includes('text'))
      .sort((a: any, b: any) => (b.context_length || 0) - (a.context_length || 0))
      .map((m: any) => ({
        id: m.id,
        label: `${m.name || m.id} · ${Math.round((m.context_length || 0) / 1000)} mil tokens`,
      }));
  }
  if (!baseUrl.trim()) throw new Error('Informe o endereço da API.');
  const resp = await fetch(`${baseUrl.trim().replace(/\/+$/, '')}/models`, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
  });
  const body = await resp.text();
  if (!resp.ok) throw friendlyError(resp.status, body, 'API');
  const j = JSON.parse(body);
  return (j.data || j.models || []).map((m: any) => ({ id: m.id || m.name, label: m.id || m.name }));
}
