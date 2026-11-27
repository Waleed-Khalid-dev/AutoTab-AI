import { createDefaultCategoryPrefs } from './categories.js';

export const DEFAULT_SETTINGS = Object.freeze({
  scope: 'currentWindow', // 'currentWindow' | 'allWindows'
  actionMode: 'instant', // 'instant' | 'preview'
  preserveCustomGroups: true,
  regroupAll: false,
  groupSingleTabs: false,
  minGroupSize: 2,
  leftoverMode: 'ungrouped', // 'ungrouped' | 'groupOther'
  skipSystemTabs: true,
  sortTabsInGroup: 'domain', // 'none' | 'domain' | 'title'
  collapseAfterTidy: false,
  duplicateMatchMode: 'ignoreHash', // 'ignoreHash' | 'strict' | 'stripTracking'
  duplicateKeepRule: 'activeOrRecentOrLeftmost', // 'activeOrRecentOrLeftmost' | 'leftmost' | 'mostRecent'
  protectPinnedDuplicates: true,
  protectAudibleDuplicates: true,
  dedupeNewTabs: false,
  showBadge: 'duplicates', // 'duplicates' | 'ungrouped' | 'none'
  autoTidyMode: 'off', // 'off' | 'interval' | 'onSettled'
  autoTidyIntervalMinutes: 15,
  staleThresholdHours: 72,
  cleanIdleMinutes: 1440,
  memorySaver: {
    enabled: true,
    idleMinutes: 30,
    sleepOnGroupCollapse: true,
    protectPinned: true,
    protectAudible: true,
    whitelistDomains: ['web.whatsapp.com', 'mail.google.com', 'meet.google.com'],
  },
  categoryPrefs: createDefaultCategoryPrefs(),
  customRules: [],
  ai: {
    enabled: false,
    mode: 'hybrid', // 'off' | 'hybrid' | 'deep'
    provider: 'gemini', // 'ollama' | 'chrome-prompt' | 'gemini' | 'openai'
    apiKey: '',
    baseUrl: 'http://localhost:11434',
    model: 'gemini-3.1-flash-lite',
    modelByProvider: {
      ollama: 'llama3.2',
      gemini: 'gemini-3.1-flash-lite',
      openai: 'gpt-4o-mini',
      'chrome-prompt': 'gemini-nano',
    },
    cachedModels: {},
    redactQueryParams: true,
    allowNewCategories: true,
  },
});

const KEYS = {
  SETTINGS: 'tabtidy_settings_v1',
  UNDO_STACK: 'tabtidy_undo_stack_v1',
  SESSIONS: 'tabtidy_sessions_v1',
  AI_TELEMETRY: 'tabtidy_ai_telemetry_v1',
  GROUP_HISTORY: 'tabtidy_group_history_v1',
  LIVE_GROUP_CACHE: 'tabtidy_live_group_cache_v1',
  LAST_ACCESSED: 'autotab_last_accessed_v1',
};

const MAX_UNDO_ITEMS = 12;
const MAX_HISTORY_ITEMS = 60;

export function mergeWithDefaultSettings(raw = {}) {
  const defaults = structuredClone(DEFAULT_SETTINGS);
  const rawAi = raw?.ai || {};
  const mode = rawAi.mode || (rawAi.enabled === true ? 'hybrid' : rawAi.enabled === false ? 'off' : defaults.ai.mode);
  const merged = {
    ...defaults,
    ...(raw || {}),
    categoryPrefs: {
      ...defaults.categoryPrefs,
      ...(raw?.categoryPrefs || {}),
    },
    ai: {
      ...defaults.ai,
      ...rawAi,
      mode,
      enabled: mode !== 'off',
      modelByProvider: {
        ...defaults.ai.modelByProvider,
        ...(rawAi.modelByProvider || {}),
      },
      cachedModels: {
        ...defaults.ai.cachedModels,
        ...(rawAi.cachedModels || {}),
      },
    },
    memorySaver: {
      ...defaults.memorySaver,
      ...(raw?.memorySaver || {}),
      whitelistDomains: Array.isArray(raw?.memorySaver?.whitelistDomains)
        ? raw.memorySaver.whitelistDomains
        : defaults.memorySaver.whitelistDomains,
    },
    customRules: Array.isArray(raw?.customRules) ? raw.customRules : [],
  };
  return merged;
}

export async function getSettings() {
  const stored = await chrome.storage.local.get(KEYS.SETTINGS);
  return mergeWithDefaultSettings(stored[KEYS.SETTINGS]);
}

export async function saveSettings(nextSettings) {
  const merged = mergeWithDefaultSettings(nextSettings);
  await chrome.storage.local.set({ [KEYS.SETTINGS]: merged });
  return merged;
}

export async function getUndoStack() {
  const stored = await chrome.storage.local.get(KEYS.UNDO_STACK);
  return Array.isArray(stored[KEYS.UNDO_STACK]) ? stored[KEYS.UNDO_STACK] : [];
}

export async function pushUndoSnapshot(snapshot) {
  const stack = await getUndoStack();
  stack.unshift(snapshot);
  if (stack.length > MAX_UNDO_ITEMS) stack.length = MAX_UNDO_ITEMS;
  await chrome.storage.local.set({ [KEYS.UNDO_STACK]: stack });
  return stack[0];
}

export async function popUndoSnapshot() {
  const stack = await getUndoStack();
  if (!stack.length) return null;
  const top = stack.shift();
  await chrome.storage.local.set({ [KEYS.UNDO_STACK]: stack });
  return top;
}

export async function getSavedSessions() {
  const stored = await chrome.storage.local.get(KEYS.SESSIONS);
  return Array.isArray(stored[KEYS.SESSIONS]) ? stored[KEYS.SESSIONS] : [];
}

export async function saveSessionSnapshot(session) {
  const sessions = await getSavedSessions();
  sessions.unshift(session);
  if (sessions.length > 30) sessions.length = 30;
  await chrome.storage.local.set({ [KEYS.SESSIONS]: sessions });
  return sessions;
}

export async function deleteSessionSnapshot(sessionId) {
  const sessions = await getSavedSessions();
  const filtered = sessions.filter((s) => s.id !== sessionId);
  await chrome.storage.local.set({ [KEYS.SESSIONS]: filtered });
  return filtered;
}

export async function getAiTelemetry() {
  const stored = await chrome.storage.local.get(KEYS.AI_TELEMETRY);
  return stored[KEYS.AI_TELEMETRY] || null;
}

export async function saveAiTelemetry(telemetry) {
  await chrome.storage.local.set({ [KEYS.AI_TELEMETRY]: telemetry });
  return telemetry;
}

export async function getGroupHistory() {
  const stored = await chrome.storage.local.get(KEYS.GROUP_HISTORY);
  return Array.isArray(stored[KEYS.GROUP_HISTORY]) ? stored[KEYS.GROUP_HISTORY] : [];
}

function buildGroupSignature(entry) {
  const title = (entry.title || '').trim().toLowerCase();
  const urls = (entry.tabs || []).map((t) => t.url || '').filter(Boolean).sort().join('|');
  return `${title}::${urls}`;
}

export async function recordGroupHistoryEntry(entry) {
  const validTabs = (entry?.tabs || []).filter((t) => t?.url && !t.url.startsWith('chrome://newtab'));
  if (!validTabs.length) return getGroupHistory();

  const item = {
    id: entry.id || `hist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: entry.title?.trim() || 'Untitled Group',
    color: entry.color || 'grey',
    action: entry.action || 'created', // 'created' | 'closed' | 'ungrouped' | 'closed_in_browser'
    timestamp: entry.timestamp || Date.now(),
    tabs: validTabs.map((t) => ({
      url: t.url,
      title: t.title || t.url,
      favIconUrl: t.favIconUrl || '',
      pinned: Boolean(t.pinned),
    })),
  };

  const sig = buildGroupSignature(item);
  const history = await getGroupHistory();
  const now = item.timestamp;

  // Collapse duplicate snapshot of the exact same group + tab set within 5 minutes
  const filtered = history.filter((prev) => {
    if (buildGroupSignature(prev) !== sig) return true;
    return now - Number(prev.timestamp || 0) > 5 * 60 * 1000;
  });

  filtered.unshift(item);
  if (filtered.length > MAX_HISTORY_ITEMS) filtered.length = MAX_HISTORY_ITEMS;
  await chrome.storage.local.set({ [KEYS.GROUP_HISTORY]: filtered });
  return filtered;
}

export async function deleteGroupHistoryEntry(entryId) {
  const history = await getGroupHistory();
  const filtered = history.filter((h) => h.id !== entryId);
  await chrome.storage.local.set({ [KEYS.GROUP_HISTORY]: filtered });
  return filtered;
}

export async function clearGroupHistory() {
  await chrome.storage.local.set({ [KEYS.GROUP_HISTORY]: [] });
  return [];
}

export async function getLiveGroupCache() {
  const stored = await chrome.storage.local.get(KEYS.LIVE_GROUP_CACHE);
  return stored[KEYS.LIVE_GROUP_CACHE] && typeof stored[KEYS.LIVE_GROUP_CACHE] === 'object'
    ? stored[KEYS.LIVE_GROUP_CACHE]
    : {};
}

export async function saveLiveGroupCache(cacheObj) {
  await chrome.storage.local.set({ [KEYS.LIVE_GROUP_CACHE]: cacheObj || {} });
}

export async function getLastAccessedMap() {
  const stored = await chrome.storage.local.get(KEYS.LAST_ACCESSED);
  return stored[KEYS.LAST_ACCESSED] && typeof stored[KEYS.LAST_ACCESSED] === 'object'
    ? stored[KEYS.LAST_ACCESSED]
    : {};
}

export async function updateLastAccessedEntry(tabId, timestamp = Date.now(), pruneLiveIds = null) {
  if (tabId == null) return;
  const map = await getLastAccessedMap();
  map[String(tabId)] = timestamp;
  if (pruneLiveIds instanceof Set) {
    for (const k of Object.keys(map)) {
      if (!pruneLiveIds.has(Number(k))) delete map[k];
    }
  }
  await chrome.storage.local.set({ [KEYS.LAST_ACCESSED]: map });
}
