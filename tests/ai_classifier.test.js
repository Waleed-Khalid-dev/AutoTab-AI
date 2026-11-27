import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyUnknownTabsWithAI,
  extractJsonPayload,
  fetchAvailableModels,
  findTabsByInstruction,
  generateCleanupSuggestions,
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

test('findTabsByInstruction identifies matching emulator/gaming tabs via AI and falls back locally when AI is off', async () => {
  const tabs = [
    { id: 101, url: 'https://www.youtube.com/watch?v=abc', title: 'RPCS3 PS3 Emulator Complete Setup Guide' },
    { id: 102, url: 'https://vimm.net/vault/PS2', title: 'Vimm Vault - PlayStation 2 Games' },
    { id: 103, url: 'https://github.com/Waleed-Khalid-dev/AutoTab-AI', title: 'AutoTab AI GitHub Repo' },
    { id: 104, pinned: true, url: 'https://mail.google.com', title: 'Inbox' },
  ];

  const mockAiFetch = async () => ({
    ok: true,
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  matches: [
                    { id: 101, reason: 'PS3 emulator setup video on YouTube' },
                    { id: 102, reason: 'Retro PlayStation game downloads' },
                  ],
                }),
              },
            ],
          },
        },
      ],
    }),
  });

  const aiRes = await findTabsByInstruction(
    tabs,
    [{ id: 5, title: 'Video & Streaming' }],
    'close all tabs related to emulators or games',
    { ai: { mode: 'hybrid', provider: 'gemini', apiKey: 'test-key', model: 'gemini-3.1-flash-lite' } },
    mockAiFetch,
  );
  assert.equal(aiRes.ok, true);
  assert.equal(aiRes.source, 'ai');
  assert.deepEqual(
    aiRes.matches.map((m) => m.id),
    [101, 102],
  );
  assert.ok(aiRes.matches[0].reason.includes('emulator'));

  // Local keyword fallback when AI is off
  const localRes = await findTabsByInstruction(
    tabs,
    [],
    'close emulator tabs',
    { ai: { mode: 'off' } },
  );
  assert.equal(localRes.ok, true);
  assert.equal(localRes.source, 'local');
  assert.deepEqual(
    localRes.matches.map((m) => m.id),
    [101],
  );
});

test('generateCleanupSuggestions builds real-time AI chips and falls back cleanly offline', async () => {
  const tabs = [
    { id: 1, url: 'https://www.youtube.com/watch?v=1', title: 'PSP RPGs Guide', lastAccessed: Date.now() - 90 * 60_000 },
    { id: 2, url: 'https://www.youtube.com/watch?v=2', title: 'PS2 Emulator Tips', lastAccessed: Date.now() - 90 * 60_000 },
    { id: 3, url: 'https://github.com/org/repo', title: 'PR #12', lastAccessed: Date.now() },
  ];

  const mockAiFetch = async () => ({
    ok: true,
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  suggestions: [
                    { label: 'Emulator Videos', prompt: 'close all emulator and gaming video tabs' },
                    { label: 'Idle 1h+ Tabs', prompt: 'close tabs idle for more than 1 hour' },
                  ],
                }),
              },
            ],
          },
        },
      ],
    }),
  });

  const aiRes = await generateCleanupSuggestions(
    tabs,
    [],
    { ai: { mode: 'hybrid', provider: 'gemini', apiKey: 'test-key' } },
    mockAiFetch,
  );
  assert.equal(aiRes.ok, true);
  assert.equal(aiRes.source, 'ai');
  assert.equal(aiRes.suggestions[0].label, 'Emulator Videos');

  const localRes = await generateCleanupSuggestions(tabs, [], { ai: { mode: 'off' } });
  assert.equal(localRes.ok, true);
  assert.equal(localRes.source, 'local');
  assert.ok(localRes.suggestions.some((s) => s.prompt.includes('youtube.com')));
});
