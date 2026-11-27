import { DEFAULT_CATEGORIES, TAB_GROUP_COLORS, TAB_GROUP_COLOR_HEX } from '../categories.js';
import { classifyTabLocal } from '../classifier.js';
import {
  DEFAULT_MODEL_BY_PROVIDER,
  PRESET_MODELS_BY_PROVIDER,
  getRequiredOriginForAi,
} from '../ai_classifier.js';
import { DEFAULT_SETTINGS, mergeWithDefaultSettings } from '../storage.js';

let settings = mergeWithDefaultSettings({});

const saveStatus = document.getElementById('saveStatus');
const modelSelect = document.getElementById('aiModelSelect');
const modelCustomInput = document.getElementById('aiModelCustom');
const modelCountPill = document.getElementById('modelCountPill');

function sendMsg(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (res) => {
      resolve(res || { ok: false, error: chrome.runtime.lastError?.message || 'Error' });
    });
  });
}

async function persistSettings(label = 'Saved') {
  saveStatus.textContent = 'Saving…';
  const res = await sendMsg({ type: 'SAVE_SETTINGS', settings });
  if (res.ok) {
    settings = res.settings;
    saveStatus.textContent = label;
  } else {
    saveStatus.textContent = 'Save error';
  }
}

function bindField(id, getter, setter) {
  const node = document.getElementById(id);
  if (!node) return;
  if (node.type === 'checkbox') {
    node.checked = Boolean(getter());
    node.addEventListener('change', () => {
      setter(node.checked);
      persistSettings();
    });
  } else {
    node.value = getter() ?? '';
    const eventName = node.tagName === 'SELECT' ? 'change' : 'input';
    node.addEventListener(eventName, () => {
      setter(node.type === 'number' ? Number(node.value) : node.value);
      persistSettings();
    });
  }
}

function setAiStatus(text, isError = false) {
  const pill = document.getElementById('aiTestResult');
  pill.textContent = text;
  pill.classList.toggle('error', isError);
  pill.classList.remove('hidden');
}

function renderAiModeCards() {
  const mode = settings.ai.mode || (settings.ai.enabled ? 'hybrid' : 'off');
  document.querySelectorAll('#aiModeCards .mode-card').forEach((card) => {
    card.classList.toggle('active', card.dataset.aiMode === mode);
  });
}

function renderAiTelemetry(t) {
  const el = document.getElementById('aiTelemetrySummary');
  if (!t) {
    el.textContent = 'No AI classification run recorded yet. Run Tidy Tabs with Hybrid Fallback or AI Deep Semantic mode to inspect live API usage.';
    return;
  }
  const timeStr = new Date(t.timestamp).toLocaleTimeString();
  const errTxt = t.error ? ` · Error: ${t.error}` : '';
  el.textContent =
    `Mode: ${t.mode} · Provider: ${t.provider} (${t.model}) · ` +
    `AI classified ${t.aiAssignedCount}/${t.aiSentCount} sent tabs (${t.localCount} local, ${t.customCount} rules) · ` +
    `${t.latencyMs}ms at ${timeStr}${errTxt}`;
}

function getModelListForProvider(provider) {
  const cached = settings.ai.cachedModels?.[provider];
  if (Array.isArray(cached) && cached.length > 0) {
    return { list: cached, source: 'live' };
  }
  return { list: PRESET_MODELS_BY_PROVIDER[provider] || [], source: 'presets' };
}

function renderModelDropdown() {
  const provider = settings.ai.provider;
  const { list, source } = getModelListForProvider(provider);
  const activeModel =
    settings.ai.modelByProvider?.[provider] ||
    settings.ai.model ||
    DEFAULT_MODEL_BY_PROVIDER[provider] ||
    '';

  modelSelect.replaceChildren();
  let matchedInList = false;

  for (const item of list) {
    const opt = document.createElement('option');
    opt.value = item.id;
    opt.textContent = item.label || item.id;
    if (item.id === activeModel) matchedInList = true;
    modelSelect.appendChild(opt);
  }

  if (activeModel && !matchedInList) {
    const curOpt = document.createElement('option');
    curOpt.value = activeModel;
    curOpt.textContent = `${activeModel} (Saved)`;
    modelSelect.prepend(curOpt);
    matchedInList = true;
  }

  const customOpt = document.createElement('option');
  customOpt.value = '__custom__';
  customOpt.textContent = 'Custom model ID…';
  modelSelect.appendChild(customOpt);

  modelSelect.value = matchedInList ? activeModel : '__custom__';
  modelCustomInput.classList.toggle('hidden', modelSelect.value !== '__custom__');
  if (modelSelect.value === '__custom__') modelCustomInput.value = activeModel;

  modelCountPill.textContent =
    source === 'live' ? `${list.length} live models` : `${list.length} presets`;
}

async function ensureOriginPermission(origin) {
  if (!origin) return true;
  const already = await chrome.permissions.contains({ origins: [origin] });
  if (already) return true;
  return chrome.permissions.request({ origins: [origin] });
}

async function fetchLiveModels({ requestPermission = true, silent = false } = {}) {
  const provider = settings.ai.provider;
  const origin = getRequiredOriginForAi(settings.ai);
  if (origin) {
    try {
      const hasPerm = requestPermission
        ? await ensureOriginPermission(origin)
        : await chrome.permissions.contains({ origins: [origin] });
      if (!hasPerm) {
        if (!silent) setAiStatus(`Permission declined for ${origin}.`, true);
        return false;
      }
    } catch (err) {
      if (!silent) setAiStatus(`Permission error: ${err.message}`, true);
      return false;
    }
  }

  if (!silent) setAiStatus(`Fetching all ${provider} models…`);
  const res = await sendMsg({ type: 'LIST_AI_MODELS', aiConfig: settings.ai });
  if (!res.ok) {
    if (!silent) setAiStatus(res.error || 'Could not list models.', true);
    return false;
  }

  const models = res.models || [];
  settings.ai.cachedModels[provider] = models;

  const current = settings.ai.modelByProvider?.[provider] || settings.ai.model;
  if (models.length > 0 && !models.some((m) => m.id === current)) {
    const preferred =
      models.find((m) => m.id === DEFAULT_MODEL_BY_PROVIDER[provider])?.id || models[0].id;
    settings.ai.model = preferred;
    settings.ai.modelByProvider[provider] = preferred;
  }

  renderModelDropdown();
  await persistSettings('Models updated');
  if (!silent) setAiStatus(`Loaded ${models.length} models from ${provider}.`);
  return true;
}

function populateRuleSelectors() {
  const catSelect = document.getElementById('ruleCategoryId');
  const colorSelect = document.getElementById('ruleColor');
  catSelect.replaceChildren();
  const customOpt = document.createElement('option');
  customOpt.value = '';
  customOpt.textContent = 'Custom group →';
  catSelect.appendChild(customOpt);

  for (const c of DEFAULT_CATEGORIES) {
    if (c.id === 'other') continue;
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = settings.categoryPrefs?.[c.id]?.name || c.name;
    catSelect.appendChild(opt);
  }

  colorSelect.replaceChildren();
  for (const col of TAB_GROUP_COLORS) {
    const opt = document.createElement('option');
    opt.value = col;
    opt.textContent = col;
    colorSelect.appendChild(opt);
  }
  colorSelect.value = 'blue';
}

function renderCustomRules() {
  const list = document.getElementById('customRulesList');
  list.replaceChildren();
  if (!settings.customRules.length) {
    return;
  }

  settings.customRules.forEach((rule, index) => {
    const row = document.createElement('div');
    row.className = 'rule-row';

    const left = document.createElement('div');
    left.style.display = 'flex';
    left.style.alignItems = 'center';
    left.style.gap = '8px';

    const dot = document.createElement('span');
    dot.className = 'color-dot';
    dot.style.backgroundColor = TAB_GROUP_COLOR_HEX[rule.color] || '#9aa0a6';

    const label = document.createElement('span');
    const targetName =
      rule.customGroupName || settings.categoryPrefs?.[rule.categoryId]?.name || rule.categoryId || 'Custom';
    label.textContent = `[${rule.matchType}] "${rule.pattern}" → ${targetName}`;

    left.append(dot, label);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-danger-outline';
    delBtn.textContent = 'Remove';
    delBtn.addEventListener('click', () => {
      settings.customRules.splice(index, 1);
      renderCustomRules();
      runRuleTester();
      persistSettings();
    });

    row.append(left, delBtn);
    list.appendChild(row);
  });
}

function renderCategoriesGrid(filter = '') {
  const grid = document.getElementById('categoriesGrid');
  grid.replaceChildren();
  const q = filter.trim().toLowerCase();

  for (const cat of DEFAULT_CATEGORIES) {
    const pref = settings.categoryPrefs[cat.id] || { name: cat.name, color: cat.color, enabled: true };
    if (q && !pref.name.toLowerCase().includes(q) && !cat.id.includes(q) && !cat.domains.some((d) => d.includes(q))) {
      continue;
    }

    const card = document.createElement('div');
    card.className = 'cat-card';

    const top = document.createElement('div');
    top.className = 'cat-top';

    const left = document.createElement('div');
    left.className = 'cat-top-left';

    const dot = document.createElement('span');
    dot.className = 'color-dot';
    dot.style.backgroundColor = TAB_GROUP_COLOR_HEX[pref.color] || '#9aa0a6';

    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = `${cat.domains.length} domains`;

    left.append(dot, hint);

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'switch-input';
    cb.checked = pref.enabled !== false;
    cb.disabled = cat.id === 'other';

    top.append(left, cb);

    const bottom = document.createElement('div');
    bottom.className = 'cat-bottom';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = pref.name;
    nameInput.maxLength = 30;

    const colorSel = document.createElement('select');
    for (const col of TAB_GROUP_COLORS) {
      const opt = document.createElement('option');
      opt.value = col;
      opt.textContent = col;
      colorSel.appendChild(opt);
    }
    colorSel.value = pref.color;

    cb.addEventListener('change', () => {
      settings.categoryPrefs[cat.id].enabled = cb.checked;
      runRuleTester();
      persistSettings();
    });

    nameInput.addEventListener('input', () => {
      settings.categoryPrefs[cat.id].name = nameInput.value;
      runRuleTester();
      persistSettings();
    });

    colorSel.addEventListener('change', () => {
      settings.categoryPrefs[cat.id].color = colorSel.value;
      dot.style.backgroundColor = TAB_GROUP_COLOR_HEX[colorSel.value] || '#9aa0a6';
      runRuleTester();
      persistSettings();
    });

    bottom.append(nameInput, colorSel);
    card.append(top, bottom);
    grid.appendChild(card);
  }
}

function runRuleTester() {
  const url = document.getElementById('testUrlInput').value;
  const title = document.getElementById('testTitleInput').value;
  const resultEl = document.getElementById('testerResult');

  if (!url.trim() && !title.trim()) {
    resultEl.textContent = 'Enter a URL or title to inspect classification.';
    return;
  }

  const res = classifyTabLocal({ url, title }, settings);
  resultEl.replaceChildren();
  const dot = document.createElement('span');
  dot.className = 'color-dot';
  dot.style.backgroundColor = TAB_GROUP_COLOR_HEX[res.color] || '#9aa0a6';
  const txt = document.createElement('span');
  txt.textContent = `Group: "${res.categoryName}" (${res.color}) · Confidence: ${Math.round(res.confidence * 100)}% · Matched: ${res.matchedBy}`;
  resultEl.append(dot, txt);
}

function updateAiFieldVisibility() {
  const provider = settings.ai.provider;
  document.getElementById('aiModelField').classList.toggle('hidden', provider === 'chrome-prompt');
  document.getElementById('aiBaseUrlField').classList.toggle('hidden', provider !== 'ollama' && provider !== 'openai');
  document.getElementById('aiApiKeyField').classList.toggle('hidden', provider !== 'gemini' && provider !== 'openai');
}

function bindAllControls() {
  bindField('scope', () => settings.scope, (v) => (settings.scope = v));
  bindField('actionMode', () => settings.actionMode, (v) => (settings.actionMode = v));
  bindField('leftoverMode', () => settings.leftoverMode, (v) => (settings.leftoverMode = v));
  bindField('sortTabsInGroup', () => settings.sortTabsInGroup, (v) => (settings.sortTabsInGroup = v));
  bindField('showBadge', () => settings.showBadge, (v) => (settings.showBadge = v));

  bindField('preserveCustomGroups', () => settings.preserveCustomGroups, (v) => (settings.preserveCustomGroups = v));
  bindField('regroupAll', () => settings.regroupAll, (v) => (settings.regroupAll = v));
  bindField('groupSingleTabs', () => settings.groupSingleTabs, (v) => (settings.groupSingleTabs = v));
  bindField('skipSystemTabs', () => settings.skipSystemTabs, (v) => (settings.skipSystemTabs = v));
  bindField('collapseAfterTidy', () => settings.collapseAfterTidy, (v) => (settings.collapseAfterTidy = v));

  bindField('duplicateMatchMode', () => settings.duplicateMatchMode, (v) => (settings.duplicateMatchMode = v));
  bindField('duplicateKeepRule', () => settings.duplicateKeepRule, (v) => (settings.duplicateKeepRule = v));
  bindField('protectPinnedDuplicates', () => settings.protectPinnedDuplicates, (v) => (settings.protectPinnedDuplicates = v));
  bindField('protectAudibleDuplicates', () => settings.protectAudibleDuplicates, (v) => (settings.protectAudibleDuplicates = v));
  bindField('dedupeNewTabs', () => settings.dedupeNewTabs, (v) => (settings.dedupeNewTabs = v));

  document.querySelectorAll('#aiModeCards .mode-card').forEach((card) => {
    card.addEventListener('click', () => {
      const nextMode = card.dataset.aiMode;
      settings.ai.mode = nextMode;
      settings.ai.enabled = nextMode !== 'off';
      renderAiModeCards();
      persistSettings();
    });
  });

  bindField('aiRedactQueryParams', () => settings.ai.redactQueryParams, (v) => (settings.ai.redactQueryParams = v));
  bindField('aiAllowNewCategories', () => settings.ai.allowNewCategories, (v) => (settings.ai.allowNewCategories = v));
  bindField('aiProvider', () => settings.ai.provider, (v) => {
    settings.ai.provider = v;
    if (v === 'ollama' && (!settings.ai.baseUrl || !settings.ai.baseUrl.includes('localhost'))) {
      settings.ai.baseUrl = 'http://localhost:11434';
    }
    if (v === 'openai' && (!settings.ai.baseUrl || settings.ai.baseUrl.includes('11434'))) {
      settings.ai.baseUrl = 'https://api.openai.com/v1';
    }
    settings.ai.model =
      settings.ai.modelByProvider?.[v] || DEFAULT_MODEL_BY_PROVIDER[v] || '';
    document.getElementById('aiBaseUrl').value = settings.ai.baseUrl || '';
    updateAiFieldVisibility();
    renderModelDropdown();
  });

  bindField('aiBaseUrl', () => settings.ai.baseUrl, (v) => (settings.ai.baseUrl = v));
  bindField('aiApiKey', () => settings.ai.apiKey, (v) => (settings.ai.apiKey = v));

  let autoFetchTimer = null;
  const scheduleAutoFetch = () => {
    clearTimeout(autoFetchTimer);
    autoFetchTimer = setTimeout(() => {
      if ((settings.ai.provider === 'gemini' || settings.ai.provider === 'openai') && settings.ai.apiKey?.trim().length > 10) {
        fetchLiveModels({ requestPermission: false, silent: false });
      } else if (settings.ai.provider === 'ollama') {
        fetchLiveModels({ requestPermission: false, silent: true });
      }
    }, 600);
  };
  document.getElementById('aiApiKey').addEventListener('input', scheduleAutoFetch);
  document.getElementById('aiProvider').addEventListener('change', scheduleAutoFetch);

  modelSelect.addEventListener('change', () => {
    const val = modelSelect.value;
    if (val === '__custom__') {
      modelCustomInput.classList.remove('hidden');
      modelCustomInput.focus();
      return;
    }
    modelCustomInput.classList.add('hidden');
    settings.ai.model = val;
    settings.ai.modelByProvider[settings.ai.provider] = val;
    persistSettings();
  });

  modelCustomInput.addEventListener('input', () => {
    const val = modelCustomInput.value.trim();
    settings.ai.model = val;
    settings.ai.modelByProvider[settings.ai.provider] = val;
    persistSettings();
  });

  bindField('autoTidyMode', () => settings.autoTidyMode, (v) => (settings.autoTidyMode = v));
  bindField('autoTidyIntervalMinutes', () => settings.autoTidyIntervalMinutes, (v) => (settings.autoTidyIntervalMinutes = v));
  bindField('staleThresholdHours', () => settings.staleThresholdHours, (v) => (settings.staleThresholdHours = Number(v)));

  bindField('memorySaverEnabled', () => settings.memorySaver.enabled, (v) => (settings.memorySaver.enabled = v));
  bindField('memoryIdleMinutes', () => String(settings.memorySaver.idleMinutes), (v) => (settings.memorySaver.idleMinutes = Number(v)));
  bindField('sleepOnGroupCollapse', () => settings.memorySaver.sleepOnGroupCollapse, (v) => (settings.memorySaver.sleepOnGroupCollapse = v));
  bindField('memoryProtectPinned', () => settings.memorySaver.protectPinned, (v) => (settings.memorySaver.protectPinned = v));
  bindField('memoryProtectAudible', () => settings.memorySaver.protectAudible, (v) => (settings.memorySaver.protectAudible = v));

  const wlEl = document.getElementById('memoryWhitelistDomains');
  if (wlEl) {
    wlEl.value = (settings.memorySaver.whitelistDomains || []).join('\n');
    wlEl.addEventListener('input', () => {
      settings.memorySaver.whitelistDomains = wlEl.value
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      persistSettings();
    });
  }

  renderAiModeCards();
  updateAiFieldVisibility();
  renderModelDropdown();
}

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.section').forEach((s) => s.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`sec-${btn.dataset.section}`).classList.add('active');
  });
});

document.getElementById('toggleApiKeyBtn').addEventListener('click', (e) => {
  const input = document.getElementById('aiApiKey');
  const nextType = input.type === 'password' ? 'text' : 'password';
  input.type = nextType;
  e.target.textContent = nextType === 'password' ? 'Show' : 'Hide';
});

document.getElementById('fetchModelsBtn').addEventListener('click', () => {
  fetchLiveModels({ requestPermission: true, silent: false });
});

document.getElementById('testUrlInput').addEventListener('input', runRuleTester);
document.getElementById('testTitleInput').addEventListener('input', runRuleTester);
document.getElementById('categorySearchInput').addEventListener('input', (e) => {
  renderCategoriesGrid(e.target.value);
});

document.getElementById('addRuleForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const matchType = document.getElementById('ruleMatchType').value;
  const pattern = document.getElementById('rulePattern').value.trim();
  const categoryId = document.getElementById('ruleCategoryId').value;
  const customGroupName = document.getElementById('ruleCustomGroupName').value.trim();
  const color = document.getElementById('ruleColor').value;

  if (!pattern) return;
  settings.customRules.unshift({
    id: `rule_${Date.now()}`,
    matchType,
    pattern,
    categoryId: categoryId || null,
    customGroupName: customGroupName || (!categoryId ? 'Custom' : ''),
    color,
    enabled: true,
  });

  document.getElementById('rulePattern').value = '';
  document.getElementById('ruleCustomGroupName').value = '';
  renderCustomRules();
  runRuleTester();
  persistSettings();
});

document.getElementById('testAiBtn').addEventListener('click', async () => {
  setAiStatus('Checking permission & fetching models…');
  const origin = getRequiredOriginForAi(settings.ai);
  if (origin) {
    try {
      const granted = await ensureOriginPermission(origin);
      if (!granted) {
        setAiStatus(`Permission declined for ${origin}.`, true);
        return;
      }
    } catch (err) {
      setAiStatus(`Permission error: ${err.message}`, true);
      return;
    }
  }

  await fetchLiveModels({ requestPermission: false, silent: true });

  setAiStatus(`Testing ${settings.ai.model || settings.ai.provider}…`);
  const res = await sendMsg({ type: 'TEST_AI_CONNECTION', aiConfig: settings.ai });
  if (res.ok) {
    setAiStatus(`Connected (${settings.ai.model}) · Response: ${String(res.raw).slice(0, 90)}`);
  } else {
    setAiStatus(`Failed: ${res.error}`, true);
  }
});

document.getElementById('exportBtn').addEventListener('click', () => {
  const payload = { ...settings, ai: { ...settings.ai, apiKey: '' } };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'tabtidy-settings.json';
  a.click();
  URL.revokeObjectURL(url);
  document.getElementById('backupStatus').textContent = 'Exported settings (API key omitted).';
});

document.getElementById('importInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    settings = mergeWithDefaultSettings(parsed);
    await persistSettings('Imported');
    window.location.reload();
  } catch {
    document.getElementById('backupStatus').textContent = 'Invalid JSON file.';
  }
});

document.getElementById('resetBtn').addEventListener('click', async () => {
  settings = mergeWithDefaultSettings(DEFAULT_SETTINGS);
  await persistSettings('Reset');
  window.location.reload();
});

(async () => {
  const res = await sendMsg({ type: 'GET_SETTINGS' });
  if (res.ok && res.settings) {
    settings = mergeWithDefaultSettings(res.settings);
    const provider = settings.ai.provider;
    if (provider === 'gemini' && (settings.ai.model === 'llama3.2' || settings.ai.model === 'gemini-2.5-flash')) {
      settings.ai.model = DEFAULT_MODEL_BY_PROVIDER.gemini;
      settings.ai.modelByProvider.gemini = DEFAULT_MODEL_BY_PROVIDER.gemini;
    }
    renderAiTelemetry(res.aiTelemetry);
  }
  populateRuleSelectors();
  bindAllControls();
  renderCustomRules();
  renderCategoriesGrid();
  if ((settings.ai.provider === 'gemini' || settings.ai.provider === 'openai') && settings.ai.apiKey?.trim().length > 10) {
    fetchLiveModels({ requestPermission: false, silent: true });
  }
})();
