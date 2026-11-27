import { TAB_GROUP_COLORS } from './categories.js';
import { getEffectiveCategories, redactTabForAI } from './classifier.js';

const NON_GREY_COLORS = TAB_GROUP_COLORS.filter((c) => c !== 'grey');

function pickColorForName(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return NON_GREY_COLORS[hash % NON_GREY_COLORS.length];
}

/**
 * Extract JSON object or array from a model response that may include markdown code fences.
 */
export function extractJsonPayload(text) {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const objStart = candidate.indexOf('{');
    const objEnd = candidate.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      try {
        return JSON.parse(candidate.slice(objStart, objEnd + 1));
      } catch {
        return null;
      }
    }
    const arrStart = candidate.indexOf('[');
    const arrEnd = candidate.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart) {
      try {
        return JSON.parse(candidate.slice(arrStart, arrEnd + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function buildAiPrompt(tabsPayload, categories, allowNewCategories = false, deepMode = false) {
  const categoryList = categories
    .filter((c) => c.enabled && c.id !== 'system' && c.id !== 'other')
    .map((c) => `${c.id} (${c.name})`)
    .join(', ');

  let ruleText;
  if (deepMode) {
    ruleText =
      `Organize all these tabs into clean, cohesive topic groups based on what each page is actually about (read both the title and URL hint—for example, split videos/articles by their real subject like "Tech & Coding", "AI & LLMs", "Music", "Gaming", or use matching categories from [${categoryList}]). ` +
      'Prefer 2–6 clear, concise 1–3 word title-case group names. Use categoryId "new" with your concise categoryName for semantic groups, or an exact categoryId from the list.';
  } else if (allowNewCategories) {
    ruleText = `Prefer assigning an existing categoryId from this list: [${categoryList}]. If a tab clearly belongs to another distinct topic, provide a concise 1-2 word categoryName (title case) and categoryId "new".`;
  } else {
    ruleText = `Assign every tab to the best matching categoryId from this exact list: [${categoryList}, other].`;
  }

  return [
    'Classify these browser tabs by topic.',
    ruleText,
    'Return ONLY valid JSON in the shape: {"assignments":[{"id":123,"categoryId":"dev","categoryName":"Dev & Code"}]}',
    'Tabs:',
    JSON.stringify(tabsPayload),
  ].join('\n');
}

export const DEFAULT_MODEL_BY_PROVIDER = Object.freeze({
  ollama: 'llama3.2',
  gemini: 'gemini-3.1-flash-lite',
  openai: 'gpt-4o-mini',
  'chrome-prompt': 'gemini-nano',
});

export const PRESET_MODELS_BY_PROVIDER = Object.freeze({
  gemini: [
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite (Fastest)' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
    { id: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite Latest' },
    { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  ],
  openai: [
    { id: 'gpt-4o-mini', label: 'gpt-4o-mini (Recommended)' },
    { id: 'gpt-4.1-mini', label: 'gpt-4.1-mini' },
    { id: 'gpt-4.1-nano', label: 'gpt-4.1-nano' },
    { id: 'gpt-4o', label: 'gpt-4o' },
  ],
  ollama: [
    { id: 'llama3.2', label: 'llama3.2' },
    { id: 'llama3.1', label: 'llama3.1' },
    { id: 'qwen2.5:7b', label: 'qwen2.5:7b' },
    { id: 'mistral', label: 'mistral' },
  ],
  'chrome-prompt': [
    { id: 'gemini-nano', label: 'Chrome Built-in Gemini Nano' },
  ],
});

async function readApiError(res, label) {
  let detail = '';
  try {
    const body = await res.json();
    detail = body?.error?.message || body?.error || body?.message || '';
  } catch {
    try {
      detail = (await res.text()).slice(0, 180);
    } catch {
      detail = '';
    }
  }
  return detail ? `${label} (${res.status}): ${detail}` : `${label} (${res.status})`;
}

async function callOpenAICompatible(prompt, aiConfig, fetchFn) {
  const baseUrl = (aiConfig.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = aiConfig.model || DEFAULT_MODEL_BY_PROVIDER.openai;
  const res = await fetchFn(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(aiConfig.apiKey ? { Authorization: `Bearer ${aiConfig.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You classify browser tabs into concise topic categories and return strict JSON only.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(await readApiError(res, 'OpenAI-compatible API error'));
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content || '';
}

async function callGemini(prompt, aiConfig, fetchFn) {
  const rawModel = aiConfig.model || DEFAULT_MODEL_BY_PROVIDER.gemini;
  const model = rawModel.replace(/^models\//i, '');
  const apiKey = encodeURIComponent(aiConfig.apiKey || '');
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`;

  const postGemini = async (includeThinkingZero) => {
    const generationConfig = {
      temperature: 0,
      responseMimeType: 'application/json',
      ...(includeThinkingZero ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    };
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 25000) : null;
    try {
      return await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig,
        }),
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  let res;
  let useThinkingZero = /flash/i.test(model) && !/lite/i.test(model);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      res = await postGemini(useThinkingZero);
      if (res.status === 400 && useThinkingZero) {
        useThinkingZero = false;
        res = await postGemini(false);
      }
      if (res.ok || (res.status !== 503 && res.status !== 429) || attempt === 1) break;
      await new Promise((r) => setTimeout(r, 700));
    }
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error('Gemini request timed out after 25s');
    }
    throw err;
  }
  if (!res.ok) {
    throw new Error(await readApiError(res, 'Gemini API error'));
  }
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

async function callOllama(prompt, aiConfig, fetchFn) {
  const baseUrl = (aiConfig.baseUrl || 'http://localhost:11434').replace(/\/+$/, '');
  const model = aiConfig.model || DEFAULT_MODEL_BY_PROVIDER.ollama;
  const res = await fetchFn(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      format: 'json',
      options: { temperature: 0 },
      messages: [
        { role: 'system', content: 'Classify browser tabs and respond with strict JSON only.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(await readApiError(res, 'Ollama API error'));
  }
  const data = await res.json();
  return data?.message?.content || '';
}

async function callChromePromptApi(prompt) {
  const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
  if (!lm || typeof lm.create !== 'function') {
    throw new Error('Chrome built-in Prompt API (LanguageModel) is unavailable in this browser.');
  }
  const session = await lm.create({
    initialPrompts: [
      { role: 'system', content: 'Classify browser tabs into topic categories and output strict JSON only.' },
    ],
  });
  try {
    return await session.prompt(prompt);
  } finally {
    if (typeof session.destroy === 'function') session.destroy();
  }
}

/**
 * Invoke the configured AI backend with a prompt and return raw text output.
 */
export async function invokeAiProvider(prompt, aiConfig = {}, fetchFn = globalThis.fetch) {
  switch (aiConfig.provider) {
    case 'chrome-prompt':
      return callChromePromptApi(prompt);
    case 'ollama':
      return callOllama(prompt, aiConfig, fetchFn);
    case 'gemini':
      return callGemini(prompt, aiConfig, fetchFn);
    case 'openai':
      return callOpenAICompatible(prompt, aiConfig, fetchFn);
    default:
      throw new Error(`Unsupported AI provider: ${aiConfig.provider || 'none'}`);
  }
}

/**
 * Normalize parsed AI assignments into validated classification map keyed by tabId.
 */
export function parseAiAssignments(rawText, categories, allowNewCategories = false) {
  const parsed = extractJsonPayload(rawText);
  const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.assignments) ? parsed.assignments : [];
  const catMap = new Map(categories.map((c) => [c.id.toLowerCase(), c]));
  const nameMap = new Map(categories.map((c) => [c.name.toLowerCase(), c]));

  const results = new Map();
  for (const row of rows) {
    if (row?.id == null) continue;
    const rawId = String(row.categoryId || '').trim().toLowerCase();
    const rawName = String(row.categoryName || '').trim();

    const matchedCat = catMap.get(rawId) || (rawName ? nameMap.get(rawName.toLowerCase()) : null);
    if (matchedCat && matchedCat.id !== 'other') {
      results.set(row.id, {
        categoryId: matchedCat.id,
        categoryName: matchedCat.name,
        color: matchedCat.color,
        confidence: 0.72,
        matchedBy: 'ai:category',
      });
    } else if (allowNewCategories && rawName && rawName.toLowerCase() !== 'other') {
      const cleanName = rawName.slice(0, 28);
      results.set(row.id, {
        categoryId: `ai:${cleanName.toLowerCase()}`,
        categoryName: cleanName,
        color: pickColorForName(cleanName),
        confidence: 0.65,
        matchedBy: 'ai:custom',
      });
    }
  }
  return results;
}

/**
 * Classify unknown tabs in batches using the user's configured AI provider.
 * Returns a Map<tabId, ClassificationResult> plus any non-fatal error string.
 */
export async function classifyUnknownTabsWithAI(tabs, settings = {}, fetchFn = globalThis.fetch) {
  const aiConfig = settings.ai || {};
  const aiActive = aiConfig.mode ? aiConfig.mode !== 'off' : Boolean(aiConfig.enabled);
  if (!aiActive || !tabs?.length) {
    return { results: new Map(), error: null, latencyMs: 0 };
  }

  const categories = getEffectiveCategories(settings);
  const stripQuery = aiConfig.redactQueryParams !== false;
  const deepMode = aiConfig.mode === 'deep';
  const allowNew = deepMode || Boolean(aiConfig.allowNewCategories);
  const batchSize = 35;
  const combined = new Map();
  const startedAt = Date.now();

  try {
    for (let i = 0; i < tabs.length; i += batchSize) {
      const batch = tabs.slice(i, i + batchSize).map((t) => redactTabForAI(t, stripQuery));
      const prompt = buildAiPrompt(batch, categories, allowNew, deepMode);
      const rawText = await invokeAiProvider(prompt, aiConfig, fetchFn);
      const batchMap = parseAiAssignments(rawText, categories, allowNew);
      for (const [tabId, cls] of batchMap.entries()) {
        combined.set(tabId, cls);
      }
    }
    return { results: combined, error: null, latencyMs: Date.now() - startedAt };
  } catch (err) {
    return { results: combined, error: err?.message || 'AI classification failed', latencyMs: Date.now() - startedAt };
  }
}

/**
 * Derive required host origin pattern for chrome.permissions.request() when enabling AI.
 */
export function getRequiredOriginForAi(aiConfig = {}) {
  switch (aiConfig.provider) {
    case 'gemini':
      return 'https://generativelanguage.googleapis.com/*';
    case 'ollama': {
      const base = aiConfig.baseUrl || 'http://localhost:11434';
      try {
        const u = new URL(base);
        return `${u.protocol}//${u.hostname}/*`;
      } catch {
        return 'http://localhost/*';
      }
    }
    case 'openai': {
      const base = aiConfig.baseUrl || 'https://api.openai.com/v1';
      try {
        const u = new URL(base);
        return `${u.protocol}//${u.hostname}/*`;
      } catch {
        return 'https://api.openai.com/*';
      }
    }
    default:
      return null;
  }
}

/**
 * Fetch all available models from the selected AI provider API.
 * Returns normalized list: Array<{ id: string, label: string }>.
 */
export async function fetchAvailableModels(aiConfig = {}, fetchFn = globalThis.fetch) {
  const provider = aiConfig.provider;

  if (provider === 'chrome-prompt') {
    const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
    if (!lm) {
      throw new Error('Chrome built-in Prompt API (LanguageModel) is not enabled in this browser.');
    }
    return PRESET_MODELS_BY_PROVIDER['chrome-prompt'];
  }

  if (provider === 'gemini') {
    if (!aiConfig.apiKey?.trim()) {
      throw new Error('Enter your Gemini API key first to fetch live models.');
    }
    const allModels = [];
    let pageToken = '';
    for (let page = 0; page < 5; page++) {
      const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const url = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(aiConfig.apiKey.trim())}${tokenParam}`;
      const res = await fetchFn(url);
      if (!res.ok) {
        throw new Error(await readApiError(res, 'Failed to list Gemini models'));
      }
      const data = await res.json();
      for (const m of data.models || []) {
        const id = String(m.name || '').replace(/^models\//, '');
        if (!id) continue;
        const methods = m.supportedGenerationMethods || [];
        const supportsGenerate = methods.includes('generateContent');
        const isSpecialized = /(-tts|-image|lyria-|nano-banana|transcribe|robotics|computer-use|deep-research|embedding)/i.test(id);
        const label = m.displayName ? `${m.displayName} (${id})` : id;
        allModels.push({
          id,
          label: supportsGenerate ? label : `${label} [other]`,
          rank: supportsGenerate && !isSpecialized ? 0 : supportsGenerate ? 1 : 2,
        });
      }
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    allModels.sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id));
    return allModels.map(({ id, label }) => ({ id, label }));
  }

  if (provider === 'ollama') {
    const baseUrl = (aiConfig.baseUrl || 'http://localhost:11434').replace(/\/+$/, '');
    const res = await fetchFn(`${baseUrl}/api/tags`);
    if (!res.ok) {
      throw new Error(await readApiError(res, 'Failed to list Ollama models'));
    }
    const data = await res.json();
    return (data.models || []).map((m) => ({
      id: m.name,
      label: m.details?.parameter_size ? `${m.name} (${m.details.parameter_size})` : m.name,
    }));
  }

  if (provider === 'openai') {
    const baseUrl = (aiConfig.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const res = await fetchFn(`${baseUrl}/models`, {
      headers: {
        ...(aiConfig.apiKey ? { Authorization: `Bearer ${aiConfig.apiKey.trim()}` } : {}),
      },
    });
    if (!res.ok) {
      throw new Error(await readApiError(res, 'Failed to list OpenAI-compatible models'));
    }
    const data = await res.json();
    return (data.data || [])
      .map((m) => ({ id: m.id, label: m.id }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  throw new Error(`Unsupported AI provider: ${provider || 'none'}`);
}

const STOP_WORDS = new Set([
  'the', 'all', 'tabs', 'tab', 'close', 'delete', 'remove', 'find', 'show', 'open', 'my',
  'from', 'that', 'with', 'related', 'about', 'where', 'have', 'for', 'and', 'any', 'into',
  'like', 'this', 'those', 'them', 'site', 'sites', 'page', 'pages', 'which', 'are', 'were',
]);

export function buildCleanupPrompt(enrichedTabsPayload, instruction) {
  return [
    'You are helping a user identify browser tabs matching their cleanup instruction.',
    `User instruction: ${JSON.stringify(String(instruction || '').trim())}`,
    'Inspect each tab title, domain, urlHint, group, and idleMinutes carefully.',
    'For example, if the user asks to close emulator or game tabs, include BOTH game/emulator websites AND YouTube gameplay/emulator tutorials whose titles or URLs relate to that topic.',
    'Return ONLY valid JSON matching: {"matches":[{"id":123,"reason":"Short 3-7 word explanation"}]}',
    'Include ONLY tabs that truly match the instruction. If none match, return {"matches":[]}.',
    'Tabs:',
    JSON.stringify(enrichedTabsPayload),
  ].join('\n');
}

export function parseCleanupMatches(rawText, validTabIds = new Set()) {
  const parsed = extractJsonPayload(rawText);
  const rows = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.matches)
      ? parsed.matches
      : Array.isArray(parsed?.tabs)
        ? parsed.tabs
        : [];
  const seen = new Set();
  const matches = [];
  for (const row of rows) {
    const id = Number(row?.id);
    if (!Number.isFinite(id) || seen.has(id)) continue;
    if (validTabIds.size > 0 && !validTabIds.has(id)) continue;
    seen.add(id);
    matches.push({
      id,
      reason: String(row?.reason || 'Matched instruction').trim().slice(0, 72),
    });
  }
  return matches;
}

export function localInstructionMatch(enrichedTabs, instruction) {
  const normalized = String(instruction || '').toLowerCase();
  const rawTokens = normalized
    .split(/[^a-z0-9+]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  const tokens = [...new Set(rawTokens.flatMap((t) => (t.endsWith('s') && t.length > 3 ? [t, t.slice(0, -1)] : [t])))];
  if (!tokens.length) return [];

  const matches = [];
  for (const tab of enrichedTabs) {
    const hay = `${tab.title || ''} ${tab.domain || ''} ${tab.urlHint || ''} ${tab.group || ''}`.toLowerCase();
    const hit = tokens.find((tok) => hay.includes(tok));
    if (hit) {
      matches.push({
        id: tab.id,
        reason: `Matched keyword "${hit}"`,
      });
    }
  }
  return matches;
}

/**
 * Evaluate a natural-language cleanup instruction against open tabs.
 * Uses configured AI backend when available, with automatic local keyword fallback.
 */
export async function findTabsByInstruction(
  tabs = [],
  groups = [],
  instruction = '',
  settings = {},
  fetchFn = globalThis.fetch,
  now = Date.now(),
) {
  const promptText = String(instruction || '').trim();
  if (!promptText) {
    return { ok: false, error: 'Enter an instruction describing which tabs to find.', matches: [], source: 'none' };
  }

  const groupNameById = new Map((groups || []).map((g) => [g.id, g.title || '']));
  const stripQuery = settings.ai?.redactQueryParams !== false;
  const allowPinned = /\bpinned\b/i.test(promptText);
  const candidateTabs = tabs.filter((t) => {
    if (!t || t.id == null) return false;
    const url = t.url || t.pendingUrl || '';
    if (!url || /^(chrome|brave|edge|about|devtools|view-source|chrome-extension):/i.test(url)) return false;
    if (t.pinned && !allowPinned) return false;
    return true;
  });

  if (!candidateTabs.length) {
    return { ok: true, matches: [], source: 'none', latencyMs: 0 };
  }

  const payload = candidateTabs.map((t) => {
    const redacted = redactTabForAI(t, stripQuery);
    const idleMs = t.lastAccessed ? Math.max(0, now - t.lastAccessed) : 0;
    return {
      ...redacted,
      group: groupNameById.get(t.groupId) || '',
      idleMinutes: Math.round(idleMs / 60000),
      discarded: Boolean(t.discarded),
      audible: Boolean(t.audible),
    };
  });

  const aiConfig = settings.ai || {};
  const hasCloudKey =
    (aiConfig.provider === 'gemini' || aiConfig.provider === 'openai') ? Boolean(aiConfig.apiKey?.trim()) : true;
  const useAi = (aiConfig.mode ? aiConfig.mode !== 'off' : Boolean(aiConfig.enabled)) && hasCloudKey;

  if (!useAi) {
    return {
      ok: true,
      matches: localInstructionMatch(payload, promptText),
      source: 'local',
      latencyMs: 0,
    };
  }

  const startedAt = Date.now();
  const validIds = new Set(candidateTabs.map((t) => t.id));
  const batchSize = 45;
  const combined = [];
  const seen = new Set();

  try {
    for (let i = 0; i < payload.length; i += batchSize) {
      const batch = payload.slice(i, i + batchSize);
      const aiPrompt = buildCleanupPrompt(batch, promptText);
      const raw = await invokeAiProvider(aiPrompt, aiConfig, fetchFn);
      for (const m of parseCleanupMatches(raw, validIds)) {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          combined.push(m);
        }
      }
    }
    return {
      ok: true,
      matches: combined,
      source: 'ai',
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    // Graceful degrade to local matcher while bubbling AI warning
    return {
      ok: true,
      matches: localInstructionMatch(payload, promptText),
      source: 'local',
      aiError: err?.message || 'AI cleanup lookup failed',
      latencyMs: Date.now() - startedAt,
    };
  }
}

export function buildCleanupSuggestionsPrompt(enrichedTabsPayload) {
  return [
    'Look at the user open browser tabs below and suggest 3 to 4 smart cleanup shortcuts the user might want right now.',
    'Identify specific clusters actually present in these tabs (for example: "PSP & Emulator Videos", "YouTube Tutorials", "AI Chat Tabs", "Old GitHub PRs", "Shopping Carts").',
    'Keep each label short (2-3 words, max 24 chars) and each prompt clear and natural (starting with "close ...").',
    'Return ONLY valid JSON: {"suggestions":[{"label":"AI Chat Tabs","prompt":"close all AI chat and LLM tabs"}]}',
    'Tabs:',
    JSON.stringify(enrichedTabsPayload),
  ].join('\n');
}

export function parseCleanupSuggestions(rawText) {
  const parsed = extractJsonPayload(rawText);
  const rows = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.suggestions)
      ? parsed.suggestions
      : [];
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const label = String(row?.label || '').trim().slice(0, 26);
    const prompt = String(row?.prompt || '').trim().slice(0, 140);
    if (!label || !prompt) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, prompt });
    if (out.length >= 4) break;
  }
  return out;
}

export function buildLocalCleanupSuggestions(enrichedTabs = []) {
  const hostCounts = new Map();
  const groupCounts = new Map();
  let oldCount = 0;

  for (const t of enrichedTabs) {
    if (t.domain && t.domain !== 'unknown') {
      hostCounts.set(t.domain, (hostCounts.get(t.domain) || 0) + 1);
    }
    if (t.group) {
      groupCounts.set(t.group, (groupCounts.get(t.group) || 0) + 1);
    }
    if ((t.idleMinutes || 0) >= 60) oldCount += 1;
  }

  const out = [];
  const topGroups = [...groupCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2);
  for (const [grp, cnt] of topGroups) {
    if (cnt >= 2) {
      out.push({ label: `${grp} (${cnt})`.slice(0, 24), prompt: `close all tabs in "${grp}"` });
    }
  }

  const topHosts = [...hostCounts.entries()].sort((a, b) => b[1] - a[1]);
  for (const [dom, cnt] of topHosts) {
    if (out.length >= 3) break;
    if (cnt < 2) continue;
    const shortName = dom.split('.')[0];
    const titleDom = shortName.charAt(0).toUpperCase() + shortName.slice(1);
    const alreadyCovered = out.some((s) => s.label.toLowerCase().includes(shortName));
    if (!alreadyCovered) {
      out.push({ label: `${titleDom} (${cnt})`.slice(0, 24), prompt: `close ${dom} tabs` });
    }
  }

  if (oldCount >= 2 && out.length < 4) {
    out.push({ label: `Idle 1h+ (${oldCount})`, prompt: 'close all tabs idle for more than 1 hour' });
  }
  if (!out.length) {
    return [
      { label: 'Games & Emulators', prompt: 'close all tabs related to emulators or games' },
      { label: 'YouTube', prompt: 'close YouTube video tabs' },
      { label: 'Search & Docs', prompt: 'close old search and docs tabs' },
    ];
  }
  return out.slice(0, 4);
}

/**
 * Generate real-time contextual cleanup suggestion chips for the user's open tabs.
 * Uses configured AI backend when available, with instant local cluster fallback.
 */
export async function generateCleanupSuggestions(
  tabs = [],
  groups = [],
  settings = {},
  fetchFn = globalThis.fetch,
  now = Date.now(),
) {
  const groupNameById = new Map((groups || []).map((g) => [g.id, g.title || '']));
  const stripQuery = settings.ai?.redactQueryParams !== false;
  const candidates = tabs.filter((t) => {
    if (!t || t.id == null || t.pinned) return false;
    const url = t.url || t.pendingUrl || '';
    return Boolean(url) && !/^(chrome|brave|edge|about|devtools|view-source|chrome-extension):/i.test(url);
  });

  const payload = candidates.slice(0, 60).map((t) => {
    const redacted = redactTabForAI(t, stripQuery);
    const idleMs = t.lastAccessed ? Math.max(0, now - t.lastAccessed) : 0;
    return {
      ...redacted,
      group: groupNameById.get(t.groupId) || '',
      idleMinutes: Math.round(idleMs / 60000),
    };
  });

  const localSuggestions = buildLocalCleanupSuggestions(payload);
  const aiConfig = settings.ai || {};
  const hasCloudKey =
    (aiConfig.provider === 'gemini' || aiConfig.provider === 'openai') ? Boolean(aiConfig.apiKey?.trim()) : true;
  const useAi = (aiConfig.mode ? aiConfig.mode !== 'off' : Boolean(aiConfig.enabled)) && hasCloudKey && payload.length > 0;

  if (!useAi) {
    return { ok: true, suggestions: localSuggestions, source: 'local' };
  }

  try {
    const aiPrompt = buildCleanupSuggestionsPrompt(payload);
    const raw = await invokeAiProvider(aiPrompt, aiConfig, fetchFn);
    const suggestions = parseCleanupSuggestions(raw);
    if (suggestions.length > 0) {
      return { ok: true, suggestions, source: 'ai' };
    }
    return { ok: true, suggestions: localSuggestions, source: 'local' };
  } catch {
    return { ok: true, suggestions: localSuggestions, source: 'local' };
  }
}

