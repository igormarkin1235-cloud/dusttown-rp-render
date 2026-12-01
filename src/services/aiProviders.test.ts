import assert from 'node:assert/strict';
import test from 'node:test';

import { generateWithFallbackProviders, getConfiguredProviders, resetProviderCooldowns } from './aiProviders';

test('only providers with a key are used, model can be overridden', () => {
  const list = getConfiguredProviders({ GROQ_API_KEY: 'gsk_fake', MISTRAL_API_KEY: 'm', MISTRAL_MODEL: 'mistral-large-latest' } as any);
  assert.deepEqual(list.map(p => `${p.id}:${p.model}`), ['groq:llama-3.3-70b-versatile', 'mistral:mistral-large-latest']);
});

test('falls through to the next provider when one is rate limited', async () => {
  resetProviderCooldowns();
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = 'gsk_fake';
  process.env.CEREBRAS_API_KEY = 'csk-fake';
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

test('keys are routed by format, not by the variable they were pasted into', async () => {
  const { collectAiKeys } = await import('./aiKeys');
  const keys = collectAiKeys({
    GEMINI_API_KEY: 'AQ.Ab8FakeFakeFakeFakeFakeFake1',
    GOOGLE_API_KEY: 'AIzaFakeFakeFakeFakeFakeFakeFakeFake12',
    GROQ_API_KEY: 'AQ.Ab8FakeFakeFakeFakeFakeFake2',
    OPENROUTER_API_KEY: 'sk-0123456789abcdef0123456789abcdef'
  } as any);
  assert.equal(keys.gemini.length, 3);
  assert.deepEqual(keys.deepseek, ['sk-0123456789abcdef0123456789abcdef']);
  assert.equal(keys.groq.length, 0);
  const providers = getConfiguredProviders({ OPENROUTER_API_KEY: 'sk-0123456789abcdef0123456789abcdef' } as any);
  assert.deepEqual(providers.map(p => `${p.name}:${p.model}`), ['DeepSeek:deepseek-chat']);
});
