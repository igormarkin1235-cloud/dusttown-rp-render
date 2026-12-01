import assert from 'node:assert/strict';
import test from 'node:test';

import { classifyGeminiError, getGeminiApiKeys, getGeminiModels, DEFAULT_GEMINI_MODELS } from './geminiClient';

test('collects all configured Gemini keys without duplicates or quotes', () => {
  const keys = getGeminiApiKeys({ GEMINI_API_KEY: 'k1', GOOGLE_API_KEY: '"k2" ', GEMINI_API_KEYS: 'k1, k3,,' } as any);
  assert.deepEqual(keys, ['k1', 'k2', 'k3']);
});

test('uses default model chain unless GEMINI_MODELS overrides it', () => {
  assert.deepEqual(getGeminiModels({} as any), DEFAULT_GEMINI_MODELS);
  assert.deepEqual(getGeminiModels({ GEMINI_MODELS: 'a, b' } as any), ['a', 'b']);
});

test('classifies quota, overload and timeout errors with cooldowns', () => {
  const quota = classifyGeminiError({ status: 429, message: 'Quota exceeded for metric: x, limit: 20, model: gemini-3.8-flash' });
  assert.equal(quota.code, 429);
  assert.match(quota.short, /limit 20/);
  assert.equal(classifyGeminiError({ status: 503, message: 'high demand' }).code, 503);
  assert.equal(classifyGeminiError(new Error('Littlepip Gemini timeout')).code, 'timeout');
  assert.ok(quota.cooldownMs > classifyGeminiError({ status: 503 }).cooldownMs);
});
