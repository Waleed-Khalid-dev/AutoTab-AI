import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyUnknownTabsWithAI,
  extractJsonPayload,
  fetchAvailableModels,
  parseAiAssignments,
} from '../src/ai_classifier.js';
import { DEFAULT_CATEGORIES } from '../src/categories.js';

test('extractJsonPayload handles markdown code fences cleanly', () => {
  const payload = extractJsonPayload('```json\n{"assignments":[{"id":1,"categoryId":"dev"}]}\n```');
  assert.deepEqual(payload, { assignments: [{ id: 1, categoryId: 'dev' }] });
});

test('parseAiAssignments maps valid category IDs and optional new categories', () => {
  const raw = JSON.stringify({
    assignments: [
      { id: 10, categoryId: 'finance', categoryName: 'Finance & Crypto' },
      { id: 11, categoryId: 'new', categoryName: '3D Printing' },
    ],
  });
  const strictMap = parseAiAssignments(raw, DEFAULT_CATEGORIES, false);
  assert.equal(strictMap.get(10).categoryId, 'finance');
  assert.equal(strictMap.has(11), false);

  const openMap = parseAiAssignments(raw, DEFAULT_CATEGORIES, true);
  assert.equal(openMap.get(11).categoryName, '3D Printing');
});

test('classifyUnknownTabsWithAI handles mocked fetch response and degrades gracefully on error', async () => {
  const mockFetchOk = async () => ({
    ok: true,
    json: async () => ({
      message: {
        content: JSON.stringify({ assignments: [{ id: 5, categoryId: 'research', categoryName: 'Research & Reference' }] }),
      },
    }),
  });

  const okRes = await classifyUnknownTabsWithAI(
    [{ id: 5, url: 'https://obscure-site.invalid/paper', title: 'Whitepaper' }],
    { ai: { enabled: true, provider: 'ollama', model: 'llama3.2' } },
    mockFetchOk,
  );
  assert.equal(okRes.error, null);
  assert.equal(okRes.results.get(5).categoryId, 'research');

  const mockFetchFail = async () => ({ ok: false, status: 500 });
  const failRes = await classifyUnknownTabsWithAI(
    [{ id: 5, url: 'https://obscure-site.invalid/paper', title: 'Whitepaper' }],
    { ai: { enabled: true, provider: 'ollama', model: 'llama3.2' } },
    mockFetchFail,
  );
  assert.ok(failRes.error.includes('500'));
  assert.equal(failRes.results.size, 0);
});

test('fetchAvailableModels fetches paginated Gemini models supporting generateContent and Ollama tags', async () => {
  let pageCalls = 0;
  const mockGeminiFetch = async (url) => {
    pageCalls += 1;
    assert.ok(url.includes('generativelanguage.googleapis.com/v1beta/models'));
    if (pageCalls === 1) {
      return {
        ok: true,
        json: async () => ({
          models: [
            { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/embedding-001', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
          ],
          nextPageToken: 'p2',
        }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        models: [
          { name: 'models/gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', supportedGenerationMethods: ['generateContent'] },
        ],
      }),
    };
  };

  const gemModels = await fetchAvailableModels({ provider: 'gemini', apiKey: 'test-key' }, mockGeminiFetch);
  assert.deepEqual(
    gemModels.map((m) => m.id),
    ['gemini-2.5-flash', 'gemini-2.5-pro', 'embedding-001'],
  );

  const ollamaModels = await fetchAvailableModels(
    { provider: 'ollama', baseUrl: 'http://localhost:11434' },
    async () => ({
      ok: true,
      json: async () => ({ models: [{ name: 'llama3.2:latest', details: { parameter_size: '3B' } }] }),
    }),
  );
  assert.equal(ollamaModels[0].id, 'llama3.2:latest');
  assert.equal(ollamaModels[0].label, 'llama3.2:latest (3B)');
});
