import assert from 'node:assert/strict';
import test from 'node:test';

import { generateWithFallbackProviders, getConfiguredProviders, resetProviderCooldowns } from './aiProviders';

test('only providers with a key are used, model can be overridden', () => {
  const list = getConfiguredProviders({ GROQ_API_KEY: 'k', MISTRAL_API_KEY: 'm', MISTRAL_MODEL: 'mistral-large-latest' } as any);
  assert.deepEqual(list.map(p => `${p.id}:${p.model}`), ['groq:llama-3.3-70b-versatile', 'mistral:mistral-large-latest']);
});

test('falls through to the next provider when one is rate limited', async () => {
  resetProviderCooldowns();
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = 'g';
  process.env.CEREBRAS_API_KEY = 'c';
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(url);
    if (url.includes('groq')) return new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Прием, сталкер!' } }] }), { status: 200 });
  }) as any;
  try {
    const failures: string[] = [];
    const result = await generateWithFallbackProviders(
      { source: 'Test', systemInstruction: 's', prompt: 'p', timeoutMs: 5000 },
      Date.now() + 10000,
      failures
    );
    assert.equal(result?.text, 'Прием, сталкер!');
    assert.equal(result?.model, 'cerebras:llama-3.3-70b');
    assert.equal(calls.length, 2);
    assert.match(failures[0], /Groq .*429/);
  } finally {
    globalThis.fetch = realFetch;
    process.env = saved;
  }
});
