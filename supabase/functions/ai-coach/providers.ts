import type { ProviderMessage } from './prompt.ts';
import { parseModelOutput, type CoachModelOutput } from './schemas.ts';

export type ProviderName = 'groq' | 'nvidia_nim';

export interface ProviderConfig {
  name: ProviderName;
  endpoint: string;
  apiKey: string;
  model: string;
  /** Mode JSON natif de l'API OpenAI-compatible (Groq) ; sinon parse tolérant. */
  jsonMode: boolean;
}

export interface ProviderEnvironment {
  groqApiKey?: string;
  nvidiaApiKey?: string;
  groqModel?: string;
  nvidiaModel?: string;
}

export const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
export const NVIDIA_NIM_ENDPOINT = 'https://integrate.api.nvidia.com/v1/chat/completions';
export const DEFAULT_GROQ_MODEL = 'llama-3.1-8b-instant';
export const DEFAULT_NVIDIA_MODEL = 'meta/llama-3.1-8b-instruct';
export const DEFAULT_PROVIDER_TIMEOUT_MS = 15_000;
export const PROVIDER_MAX_OUTPUT_TOKENS = 900;

export type ProviderFailureReason = 'missing_key' | 'http' | 'timeout' | 'network' | 'invalid_output';

export interface ProviderAttempt {
  provider: ProviderName;
  reason: ProviderFailureReason;
  status?: number;
}

export interface ProviderSuccess {
  ok: true;
  provider: ProviderName;
  output: CoachModelOutput;
  attempts: ProviderAttempt[];
}

export interface ProviderFailure {
  ok: false;
  attempts: ProviderAttempt[];
}

export type ProviderResult = ProviderSuccess | ProviderFailure;

interface RawCompletion {
  choices?: Array<{ message?: { content?: unknown } }>;
}

function cleanKey(value: string | undefined): string {
  return (value ?? '').trim();
}

/**
 * Ordre de bascule : Groq en premier, NVIDIA NIM en second. Un fournisseur sans
 * clé secrète est ignoré (aucun appel réseau). Les clés ne sortent jamais d'ici.
 */
export function loadProviders(env: ProviderEnvironment): ProviderConfig[] {
  const providers: ProviderConfig[] = [];
  const groqKey = cleanKey(env.groqApiKey);
  if (groqKey.length > 0) {
    providers.push({
      name: 'groq',
      endpoint: GROQ_ENDPOINT,
      apiKey: groqKey,
      model: cleanKey(env.groqModel) || DEFAULT_GROQ_MODEL,
      jsonMode: true,
    });
  }
  const nvidiaKey = cleanKey(env.nvidiaApiKey);
  if (nvidiaKey.length > 0) {
    providers.push({
      name: 'nvidia_nim',
      endpoint: NVIDIA_NIM_ENDPOINT,
      apiKey: nvidiaKey,
      model: cleanKey(env.nvidiaModel) || DEFAULT_NVIDIA_MODEL,
      // Certains modèles NIM refusent `response_format` : le prompt impose déjà
      // le JSON strict et `parseModelOutput` tolère les fences Markdown.
      jsonMode: false,
    });
  }
  return providers;
}

function extractContent(data: unknown): string | null {
  if (data === null || typeof data !== 'object') return null;
  const completion = data as RawCompletion;
  const content = completion.choices?.[0]?.message?.content;
  return typeof content === 'string' && content.trim().length > 0 ? content : null;
}

async function callProvider(
  provider: ProviderConfig,
  messages: ProviderMessage[],
  timeoutMs: number
): Promise<
  | { ok: true; content: string }
  | { ok: false; reason: ProviderFailureReason; status?: number }
> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(provider.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: provider.model,
        messages,
        temperature: 0.4,
        max_tokens: PROVIDER_MAX_OUTPUT_TOKENS,
        ...(provider.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      // Le corps d'erreur fournisseur n'est pas journalisé (risque de fuite).
      return { ok: false, reason: 'http', status: response.status };
    }
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      return { ok: false, reason: 'invalid_output' };
    }
    const content = extractContent(data);
    if (!content) return { ok: false, reason: 'invalid_output' };
    return { ok: true, content };
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'AbortError') return { ok: false, reason: 'timeout' };
    return { ok: false, reason: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tente chaque fournisseur dans l'ordre (Groq puis NVIDIA NIM) et bascule au
 * suivant en cas d'erreur HTTP (dont 429), de timeout, de réseau ou de sortie
 * inexploitable. Ne lève jamais : retourne `{ok:false, attempts}` si tout échoue.
 */
export async function generateCoachReply(
  providers: ReadonlyArray<ProviderConfig>,
  messages: ProviderMessage[],
  catalogIds: ReadonlyArray<string>,
  timeoutMs: number = DEFAULT_PROVIDER_TIMEOUT_MS
): Promise<ProviderResult> {
  const attempts: ProviderAttempt[] = [];
  for (const provider of providers) {
    const response = await callProvider(provider, messages, timeoutMs);
    if (!response.ok) {
      attempts.push({
        provider: provider.name,
        reason: response.reason,
        ...(response.status !== undefined ? { status: response.status } : {}),
      });
      continue;
    }
    const output = parseModelOutput(response.content, catalogIds);
    if (!output) {
      attempts.push({ provider: provider.name, reason: 'invalid_output' });
      continue;
    }
    return { ok: true, provider: provider.name, output, attempts };
  }
  return { ok: false, attempts };
}
