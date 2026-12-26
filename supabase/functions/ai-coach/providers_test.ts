import { assert, assertEquals } from '@std/assert';

import type { ProviderMessage } from './prompt.ts';
import {
  DEFAULT_GROQ_MODEL,
  DEFAULT_NVIDIA_MODEL,
  generateCoachReply,
  loadProviders,
  type ProviderConfig,
} from './providers.ts';

const MESSAGES: ProviderMessage[] = [
  { role: 'system', content: 'Tu es un coach.' },
  { role: 'user', content: 'Bonjour' },
];
const CATALOG_IDS = ['squat', 'fentes'];
const VALID_CONTENT = JSON.stringify({
  message: 'Fais 3 séries de squat.',
  sessionProposal: null,
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function completion(content: string, status = 200): Response {
  return jsonResponse({ choices: [{ message: { content } }] }, status);
}

function provider(name: ProviderConfig['name']): ProviderConfig {
  return {
    name,
    endpoint:
      name === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://integrate.api.nvidia.com/v1/chat/completions',
    apiKey: `${name}-test-key`,
    model: name === 'groq' ? 'test-groq' : 'test-nvidia',
    jsonMode: name === 'groq',
  };
}

async function withFetch(
  mock: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  run: () => Promise<void>
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mock as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

Deno.test('loadProviders : Groq en premier, NVIDIA NIM en second, clés absentes ignorées', () => {
  const providers = loadProviders({ groqApiKey: 'g-key', nvidiaApiKey: 'n-key' });
  assertEquals(
    providers.map((item) => item.name),
    ['groq', 'nvidia_nim']
  );
  assertEquals(providers[0]?.model, DEFAULT_GROQ_MODEL);
  assertEquals(providers[1]?.model, DEFAULT_NVIDIA_MODEL);
  assertEquals(providers[0]?.jsonMode, true);
  assertEquals(providers[1]?.jsonMode, false);
  assertEquals(loadProviders({}).length, 0);
  assertEquals(loadProviders({ groqApiKey: '   ' }).length, 0);
  assertEquals(
    loadProviders({ nvidiaApiKey: 'n-key', nvidiaModel: 'custom' }).map((item) => item.model),
    ['custom']
  );
});

Deno.test('generateCoachReply : premier fournisseur OK sans bascule', async () => {
  const calls: string[] = [];
  await withFetch(
    (input) => {
      calls.push(String(input));
      return Promise.resolve(completion(VALID_CONTENT));
    },
    async () => {
      const result = await generateCoachReply(
        [provider('groq'), provider('nvidia_nim')],
        MESSAGES,
        CATALOG_IDS
      );
      assert(result.ok);
      assertEquals(result.provider, 'groq');
      assertEquals(result.attempts.length, 0);
      assertEquals(result.output.message, 'Fais 3 séries de squat.');
      assertEquals(result.output.proposal, null);
      assertEquals(calls.length, 1);
      assert(calls[0]?.includes('api.groq.com') === true);
    }
  );
});

Deno.test('generateCoachReply : 429 sur Groq bascule sur NVIDIA NIM', async () => {
  const calls: string[] = [];
  await withFetch(
    (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('api.groq.com')) return Promise.resolve(completion('', 429));
      return Promise.resolve(completion(VALID_CONTENT));
    },
    async () => {
      const result = await generateCoachReply(
        [provider('groq'), provider('nvidia_nim')],
        MESSAGES,
        CATALOG_IDS
      );
      assert(result.ok);
      assertEquals(result.provider, 'nvidia_nim');
      assertEquals(result.attempts, [{ provider: 'groq', reason: 'http', status: 429 }]);
      assertEquals(calls.length, 2);
      assert(calls[1]?.includes('integrate.api.nvidia.com') === true);
    }
  );
});

Deno.test('generateCoachReply : timeout sur Groq bascule sur NVIDIA NIM', async () => {
  const originalFetch = globalThis.fetch;
  let call = 0;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    call += 1;
    if (call === 1) {
      return await new Promise<Response>((_resolve, reject) => {
        const onAbort = () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        };
        if (init?.signal?.aborted) onAbort();
        else init?.signal?.addEventListener('abort', onAbort, { once: true });
      });
    }
    return completion(VALID_CONTENT);
  }) as typeof fetch;
  try {
    const result = await generateCoachReply(
      [provider('groq'), provider('nvidia_nim')],
      MESSAGES,
      CATALOG_IDS,
      20
    );
    assert(result.ok);
    assertEquals(result.provider, 'nvidia_nim');
    assertEquals(result.attempts, [{ provider: 'groq', reason: 'timeout' }]);
    assertEquals(call, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test('generateCoachReply : sortie invalide sur Groq bascule sur NVIDIA NIM', async () => {
  let call = 0;
  await withFetch(
    () => {
      call += 1;
      if (call === 1) return Promise.resolve(completion('{json invalide'));
      return Promise.resolve(completion('```json\n' + VALID_CONTENT + '\n```'));
    },
    async () => {
      const result = await generateCoachReply(
        [provider('groq'), provider('nvidia_nim')],
        MESSAGES,
        CATALOG_IDS
      );
      assert(result.ok);
      assertEquals(result.provider, 'nvidia_nim');
      assertEquals(result.attempts, [{ provider: 'groq', reason: 'invalid_output' }]);
    }
  );
});

Deno.test('generateCoachReply : tous les fournisseurs en échec renvoie { ok: false }', async () => {
  let calls = 0;
  await withFetch(
    () => {
      calls += 1;
      if (calls === 1) return Promise.resolve(completion('', 503));
      return Promise.resolve(completion('', 429));
    },
    async () => {
      const result = await generateCoachReply(
        [provider('groq'), provider('nvidia_nim')],
        MESSAGES,
        CATALOG_IDS
      );
      assert(!result.ok);
      assertEquals(result.attempts, [
        { provider: 'groq', reason: 'http', status: 503 },
        { provider: 'nvidia_nim', reason: 'http', status: 429 },
      ]);
      assertEquals(calls, 2);
    }
  );

  const empty = await generateCoachReply([], MESSAGES, CATALOG_IDS);
  assert(!empty.ok);
  assertEquals(empty.attempts.length, 0);
});

Deno.test('generateCoachReply : erreur réseau puis second fournisseur OK', async () => {
  let call = 0;
  await withFetch(
    () => {
      call += 1;
      if (call === 1) return Promise.reject(new TypeError('network down'));
      return Promise.resolve(completion(VALID_CONTENT));
    },
    async () => {
      const result = await generateCoachReply(
        [provider('groq'), provider('nvidia_nim')],
        MESSAGES,
        CATALOG_IDS
      );
      assert(result.ok);
      assertEquals(result.provider, 'nvidia_nim');
      assertEquals(result.attempts, [{ provider: 'groq', reason: 'network' }]);
    }
  );
});
