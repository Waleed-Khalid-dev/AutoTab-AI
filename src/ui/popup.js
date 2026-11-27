import { TAB_GROUP_COLORS, TAB_GROUP_COLOR_HEX } from '../categories.js';
import { buildLocalCleanupSuggestions, findTabsByInstruction, generateCleanupSuggestions } from '../ai_classifier.js';
import { getTabsOlderThan, planMemorySleep } from '../memory_manager.js';

const el = {
  statsLine: document.getElementById('statsLine'),
  modeInstantBtn: document.getElementById('modeInstantBtn'),
  modePreviewBtn: document.getElementById('modePreviewBtn'),
  openOptionsBtn: document.getElementById('openOptionsBtn'),
  tidyBtn: document.getElementById('tidyBtn'),
  tidyBtnLabel: document.getElementById('tidyBtnLabel'),
  aiActiveChip: document.getElementById('aiActiveChip'),
  tidyBtnSub: document.getElementById('tidyBtnSub'),
  dedupeBtn: document.getElementById('dedupeBtn'),
  dedupeBtnSub: document.getElementById('dedupeBtnSub'),
  heroCleanBtn: document.getElementById('heroCleanBtn'),
  heroCleanSub: document.getElementById('heroCleanSub'),
  statusBanner: document.getElementById('statusBanner'),
  statusText: document.getElementById('statusText'),
  undoInlineBtn: document.getElementById('undoInlineBtn'),
  reloadExtBtn: document.getElementById('reloadExtBtn'),
  undoBar: document.getElementById('undoBar'),
  undoSummary: document.getElementById('undoSummary'),
  undoBtn: document.getElementById('undoBtn'),
  tabFilterInput: document.getElementById('tabFilterInput'),
  groupsCountBadge: document.getElementById('groupsCountBadge'),
  dupesCountBadge: document.getElementById('dupesCountBadge'),
  staleCountBadge: document.getElementById('staleCountBadge'),
  historyCountBadge: document.getElementById('historyCountBadge'),
  previewApplyRow: document.getElementById('previewApplyRow'),
  applyTidyBtn: document.getElementById('applyTidyBtn'),
  groupsList: document.getElementById('groupsList'),
  dupesApplyRow: document.getElementById('dupesApplyRow'),
  dupesSelectedHint: document.getElementById('dupesSelectedHint'),
  applyDedupeBtn: document.getElementById('applyDedupeBtn'),
  dupesList: document.getElementById('dupesList'),
  staleActionsRow: document.getElementById('staleActionsRow'),
  staleSelectedHint: document.getElementById('staleSelectedHint'),
  sleepStaleBtn: document.getElementById('sleepStaleBtn'),
  archiveStaleBtn: document.getElementById('archiveStaleBtn'),
  closeStaleBtn: document.getElementById('closeStaleBtn'),
  staleList: document.getElementById('staleList'),
  memorySummaryText: document.getElementById('memorySummaryText'),
  sleepIdleBtn: document.getElementById('sleepIdleBtn'),
  sleepAllBtn: document.getElementById('sleepAllBtn'),
  aiCleanForm: document.getElementById('aiCleanForm'),
  aiCleanInput: document.getElementById('aiCleanInput'),
  aiCleanFindBtn: document.getElementById('aiCleanFindBtn'),
  aiCleanChips: document.getElementById('aiCleanChips'),
  aiCleanResultRow: document.getElementById('aiCleanResultRow'),
  aiCleanHint: document.getElementById('aiCleanHint'),
  aiCleanClearBtn: document.getElementById('aiCleanClearBtn'),
  aiCleanSleepBtn: document.getElementById('aiCleanSleepBtn'),
  aiCleanCloseBtn: document.getElementById('aiCleanCloseBtn'),
  aiCleanList: document.getElementById('aiCleanList'),
  cleanAgePills: document.getElementById('cleanAgePills'),
  historyActionsRow: document.getElementById('historyActionsRow'),
  clearHistoryBtn: document.getElementById('clearHistoryBtn'),
  historyList: document.getElementById('historyList'),
  saveSessionForm: document.getElementById('saveSessionForm'),
  sessionNameInput: document.getElementById('sessionNameInput'),
  sessionsList: document.getElementById('sessionsList'),
  telemetryStrip: document.getElementById('telemetryStrip'),
  telemetryText: document.getElementById('telemetryText'),
  ungroupBtn: document.getElementById('ungroupBtn'),
  collapseBtn: document.getElementById('collapseBtn'),
  expandBtn: document.getElementById('expandBtn'),
  sortBtn: document.getElementById('sortBtn'),
  sleepQuickBtn: document.getElementById('sleepQuickBtn'),
};

let currentState = null;
let excludedDupeIds = new Set();
let excludedStaleIds = new Set();
let excludedAiCleanIds = new Set();
let lastAiMatches = null;
let selectedCleanMinutes = null;
let filterText = '';
let activeWindowId = null;

async function resolveCurrentWindowId() {
  if (activeWindowId != null) return activeWindowId;
  try {
    if (chrome.windows?.getCurrent) {
      const win = await chrome.windows.getCurrent({ populate: false });
      if (win?.id != null) activeWindowId = win.id;
    }
  } catch {
    // Fallback to service-worker detection
  }
  return activeWindowId;
}

async function runPopupFallback(message, settings = {}, windowId = null) {
  const scopeQuery = settings?.scope === 'allWindows' || windowId == null ? {} : { windowId };

  if (message.type === 'SUGGEST_CLEANUP_PROMPTS') {
    const [tabs, groups] = await Promise.all([
      chrome.tabs.query(scopeQuery),
      chrome.tabGroups.query(scopeQuery),
    ]);
    return generateCleanupSuggestions(tabs, groups, settings);
  }

  if (message.type === 'FIND_TABS_BY_INSTRUCTION') {
    const [tabs, groups] = await Promise.all([
      chrome.tabs.query(scopeQuery),
      chrome.tabGroups.query(scopeQuery),
    ]);
    const res = await findTabsByInstruction(tabs, groups, message.instruction, settings);
    const tabMap = new Map(tabs.map((t) => [t.id, t]));
    const enrichedMatches = (res.matches || [])
      .map((m) => {
        const t = tabMap.get(m.id);
        if (!t) return null;
        return {
          id: t.id,
          title: t.title || t.url || 'Untitled',
          url: t.url || t.pendingUrl || '',
          favIconUrl: t.favIconUrl || '',
          lastAccessed: t.lastAccessed || 0,
          discarded: Boolean(t.discarded),
          reason: m.reason,
        };
      })
      .filter(Boolean);
    return { ...res, matches: enrichedMatches };
  }

  if (message.type === 'SLEEP_TABS') {
    const tabs = await chrome.tabs.query(scopeQuery);
    const plan = planMemorySleep(tabs, Date.now(), settings, {}, {
      idleMinutes: message.idleMinutes,
      forceAllInactive: message.mode === 'allInactive',
      groupId: message.groupId ?? null,
      tabIds: message.tabIds ?? null,
    });
    let discardedCount = 0;
    for (const id of plan.sleepTabIds) {
      try {
        await chrome.tabs.discard(id);
        discardedCount += 1;
      } catch {}
    }
    return { ok: true, discardedCount, attemptedCount: plan.sleepTabIds.length };
  }

  if (message.type === 'CLOSE_MATCHED_TABS') {
    const ids = Array.isArray(message.tabIds) ? message.tabIds.filter((id) => id != null) : [];
    const tabs = await chrome.tabs.query(scopeQuery);
    const idSet = new Set(ids);
    const removable = tabs.filter((t) => idSet.has(t.id) && !t.pinned);
    if (removable.length) await chrome.tabs.remove(removable.map((t) => t.id));
    return { ok: true, closedCount: removable.length };
  }

  if (message.type === 'SWEEP_STALE') {
    const tabs = await chrome.tabs.query(scopeQuery);
    const mins = Math.max(1, Number(message.idleMinutes || settings?.cleanIdleMinutes || 1440));
    const stale = getTabsOlderThan(tabs, Date.now(), mins, {}, settings);
    const targetSet = message.tabIds ? new Set(message.tabIds) : new Set(stale.map((t) => t.id));
    const targets = stale.filter((t) => targetSet.has(t.id));
    if (!targets.length) return { ok: true, affected: 0 };
    if (message.action === 'sleep') {
      let count = 0;
      for (const t of targets) {
        try {
          await chrome.tabs.discard(t.id);
          count += 1;
        } catch {}
      }
      return { ok: true, affected: count };
    }
    if (message.action === 'close') {
      await chrome.tabs.remove(targets.map((t) => t.id));
      return { ok: true, affected: targets.length };
    }
  }

  return null;
}

async function sendMsg(message) {
  const windowId = message?.windowId ?? (await resolveCurrentWindowId());
  const payload = windowId != null ? { ...message, windowId } : message;
  const raw = await new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(res || { ok: false, error: 'No response' });
      }
    });
  });

  if (raw?.error === 'Unsupported message type') {
    try {
      const fb = await runPopupFallback(payload, currentState?.settings || {}, windowId);
      if (fb) return fb;
    } catch (err) {
      return { ok: false, needsReload: true, error: err?.message || 'Fallback execution failed.' };
    }
    return {
      ok: false,
      needsReload: true,
      error: 'Background worker needs reload to run this action.',
    };
  }
  return raw;
}

function showStatus(text, { isError = false, canUndo = false, needsReload = false } = {}) {
  el.statusText.textContent = text;
  el.statusBanner.classList.toggle('error', isError);
  el.statusBanner.classList.remove('hidden');
  el.undoInlineBtn.classList.toggle('hidden', !canUndo);
  el.reloadExtBtn?.classList.toggle('hidden', !needsReload);
  el.undoBar.classList.add('hidden');
}

async function fetchDirectActiveGroups(settings, windowId) {
  try {
    const query = settings?.scope === 'allWindows' || windowId == null ? {} : { windowId };
    const [tabs, groups] = await Promise.all([
      chrome.tabs.query(query),
      chrome.tabGroups.query(query),
    ]);
    return groups
      .map((g) => ({
        id: g.id,
        title: g.title || 'Untitled Group',
        color: g.color || 'grey',
        existingGroup: g,
        sourceCounts: { ai: 0, custom: 0, local: 0 },
        tabs: tabs.filter((t) => t.groupId === g.id && !t.pinned).sort((a, b) => (a.index || 0) - (b.index || 0)),
      }))
      .filter((g) => g.tabs.length > 0);
  } catch {
    return [];
  }
}

function safeHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function matchesFilter(tab, extraText = '') {
  if (!filterText) return true;
  const hay = `${tab?.title || ''} ${tab?.url || ''} ${extraText}`.toLowerCase();
  return hay.includes(filterText);
}

function createFaviconEl(tab) {
  if (tab.favIconUrl && !tab.favIconUrl.startsWith('chrome://')) {
    const img = document.createElement('img');
    img.className = 'tab-favicon';
    img.src = tab.favIconUrl;
    img.alt = '';
    img.addEventListener('error', () => img.classList.add('hidden'));
    return img;
  }
  const dot = document.createElement('span');
  dot.className = 'color-dot';
  dot.style.backgroundColor = '#3f424a';
  return dot;
}

function createChevronSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'chevron');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const poly = document.createElementNS(ns, 'polyline');
  poly.setAttribute('points', '9 18 15 12 9 6');
  svg.appendChild(poly);
  return svg;
}

function renderCleanupSuggestionChips(suggestions = [], source = 'local', isLoading = false) {
  if (!el.aiCleanChips) return;
  el.aiCleanChips.replaceChildren();
  for (const s of suggestions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `hint-chip${source === 'ai' ? ' ai-chip' : ''}`;
    btn.dataset.prompt = s.prompt;
    btn.title = s.prompt;
    btn.textContent = s.label;
    btn.addEventListener('click', () => {
      el.aiCleanInput.value = s.prompt;
      runAiCleanupFind(s.prompt);
    });
    el.aiCleanChips.appendChild(btn);
  }
  if (isLoading) {
    const loader = document.createElement('span');
    loader.className = 'chip-loading';
    loader.textContent = '✨ AI scanning tabs…';
    el.aiCleanChips.appendChild(loader);
  }
}

let suggestionFetchInFlight = false;
let lastSuggestedSig = '';

async function refreshCleanupSuggestions(force = false) {
  if (!currentState?.settings) return;
  const sig = `${currentState.stats?.totalTabs}:${currentState.stats?.totalGroups}:${currentState.settings.ai?.mode}`;
  if (!force && sig === lastSuggestedSig && el.aiCleanChips?.children?.length > 0) return;

  // Render instant local smart chips immediately while live AI generates contextual suggestions
  const existingLocal = buildLocalCleanupSuggestions(
    (currentState.activeGroups || []).flatMap((g) => g.tabs.map((t) => ({ domain: safeHostname(t.url), group: g.title, idleMinutes: 0 }))),
  );
  const aiActive = currentState.settings.ai?.mode !== 'off';
  renderCleanupSuggestionChips(existingLocal, 'local', aiActive);

  if (suggestionFetchInFlight) return;
  suggestionFetchInFlight = true;
  try {
    const res = await sendMsg({ type: 'SUGGEST_CLEANUP_PROMPTS', force });
    if (res?.ok && Array.isArray(res.suggestions) && res.suggestions.length > 0) {
      lastSuggestedSig = sig;
      renderCleanupSuggestionChips(res.suggestions, res.source || 'local', false);
    } else {
      renderCleanupSuggestionChips(existingLocal, 'local', false);
    }
  } finally {
    suggestionFetchInFlight = false;
  }
}

function switchPanel(name) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.panel === name);
  });
  document.querySelectorAll('.panel').forEach((p) => {
    p.classList.toggle('active', p.id === `panel-${name}`);
  });
  el.heroCleanBtn?.classList.toggle('active-card', name === 'stale');
  if (name === 'stale') {
    refreshCleanupSuggestions();
  }
}

function renderEmpty(container, message) {
  const empty = document.createElement('div');
  empty.className = 'empty-state';
  empty.textContent = message;
  container.appendChild(empty);
}

function renderGroups(groupsOrPlan, isPreview, state = currentState) {
  const allGroups = Array.isArray(groupsOrPlan)
    ? groupsOrPlan
    : (groupsOrPlan?.windowPlans || []).flatMap((wp) => wp.groups || []);
  el.groupsCountBadge.textContent = String(allGroups.length);
  el.previewApplyRow.classList.toggle('hidden', !isPreview || allGroups.length === 0);
  el.groupsList.replaceChildren();

  const filteredGroups = allGroups
    .map((g) => ({
      ...g,
      visibleTabs: g.tabs.filter((t) => matchesFilter(t, g.title)),
    }))
    .filter((g) => !filterText || g.visibleTabs.length > 0 || g.title.toLowerCase().includes(filterText));

  if (!filteredGroups.length) {
    const plannedCount = state?.tidyPreview?.totalGroupsCount || 0;
    const plannedTabs = state?.tidyPreview?.totalGroupedTabs || 0;
    const emptyMsg = filterText
      ? 'No groups or tabs match your filter.'
      : isPreview
        ? 'No multi-tab topic groups to preview yet (or enable "Group single tabs" in Settings).'
        : plannedCount > 0
          ? `No active groups open. Click Tidy Tabs above to group ${plannedTabs} tabs into ${plannedCount} groups.`
          : 'No active tab groups open.';
    renderEmpty(el.groupsList, emptyMsg);
    return;
  }

  for (const grp of filteredGroups) {
    const node = document.createElement('div');
    node.className = filterText ? 'group-node expanded' : 'group-node';

    const row = document.createElement('div');
    row.className = 'group-row';
    row.addEventListener('click', () => node.classList.toggle('expanded'));

    const left = document.createElement('div');
    left.className = 'group-left';

    const dot = document.createElement('span');
    dot.className = grp.existingGroup ? 'color-dot clickable' : 'color-dot';
    dot.style.backgroundColor = TAB_GROUP_COLOR_HEX[grp.color] || '#9aa0a6';
    if (grp.existingGroup) {
      dot.title = 'Click to cycle group color';
      dot.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const nextCol = TAB_GROUP_COLORS[(TAB_GROUP_COLORS.indexOf(grp.color) + 1) % TAB_GROUP_COLORS.length];
        await sendMsg({ type: 'UPDATE_GROUP', groupId: grp.existingGroup.id, color: nextCol });
        grp.color = nextCol;
        dot.style.backgroundColor = TAB_GROUP_COLOR_HEX[nextCol];
      });
    }

    const title = document.createElement('span');
    title.className = 'group-name';
    title.textContent = grp.title;

    left.append(createChevronSvg(), dot, title);

    const right = document.createElement('div');
    right.className = 'group-right';

    if (grp.sourceCounts?.ai > 0) {
      const aiTag = document.createElement('span');
      aiTag.className = 'source-tag ai';
      aiTag.textContent = grp.sourceCounts.ai === grp.tabs.length ? 'AI' : `${grp.sourceCounts.ai} AI`;
      right.appendChild(aiTag);
    } else if (grp.sourceCounts?.custom > 0) {
      const ruleTag = document.createElement('span');
      ruleTag.className = 'source-tag';
      ruleTag.textContent = 'Rule';
      right.appendChild(ruleTag);
    }

    const tabsToShow = filterText ? grp.visibleTabs : grp.tabs;
    const count = document.createElement('span');
    count.className = 'count-text';
    count.textContent = grp.sleepingCount > 0 ? `${tabsToShow.length} · ${grp.sleepingCount}z` : String(tabsToShow.length);
    right.appendChild(count);

    if (grp.existingGroup) {
      const sleepGrpBtn = document.createElement('button');
      sleepGrpBtn.type = 'button';
      sleepGrpBtn.className = 'group-action-btn';
      sleepGrpBtn.title = `Sleep inactive tabs in "${grp.title}" to free RAM`;
      sleepGrpBtn.innerHTML =
        '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
      sleepGrpBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        sleepGrpBtn.disabled = true;
        const res = await sendMsg({ type: 'SLEEP_TABS', groupId: grp.existingGroup.id });
        sleepGrpBtn.disabled = false;
        if (res.ok) {
          showStatus(res.discardedCount > 0 ? `Put ${res.discardedCount} tab${res.discardedCount === 1 ? '' : 's'} in "${grp.title}" to sleep` : `All eligible tabs in "${grp.title}" already sleeping`);
          await loadState();
        }
      });
      right.appendChild(sleepGrpBtn);

      const foldBtn = document.createElement('button');
      foldBtn.type = 'button';
      foldBtn.className = 'group-action-btn';
      foldBtn.title = grp.existingGroup.collapsed ? 'Expand group in tab bar' : 'Collapse group in tab bar';
      foldBtn.innerHTML = grp.existingGroup.collapsed
        ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>'
        : '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
      foldBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const nextCollapsed = !grp.existingGroup.collapsed;
        await sendMsg({ type: 'UPDATE_GROUP', groupId: grp.existingGroup.id, collapsed: nextCollapsed });
        grp.existingGroup.collapsed = nextCollapsed;
        await loadState();
      });
      right.appendChild(foldBtn);

      const closeGrpBtn = document.createElement('button');
      closeGrpBtn.type = 'button';
      closeGrpBtn.className = 'group-action-btn close';
      closeGrpBtn.title = `Close all ${tabsToShow.length} tabs in "${grp.title}"`;
      closeGrpBtn.innerHTML =
        '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      closeGrpBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        closeGrpBtn.disabled = true;
        const res = await sendMsg({
          type: 'CLOSE_GROUP_TABS',
          title: grp.title,
          groupId: grp.existingGroup.id,
          tabIds: tabsToShow.map((t) => t.id),
        });
        closeGrpBtn.disabled = false;
        if (!res.ok) {
          if (res.needsReload && chrome.tabs?.remove) {
            const closableIds = tabsToShow.filter((t) => !t.pinned).map((t) => t.id);
            if (closableIds.length) {
              await chrome.tabs.remove(closableIds);
              showStatus(`Closed ${closableIds.length} tabs in "${grp.title}" · click Reload to sync History/Undo.`, {
                needsReload: true,
              });
              await loadState();
              return;
            }
          }
          showStatus(res.error || `Could not close "${grp.title}"`, { isError: true, needsReload: Boolean(res.needsReload) });
          return;
        }
        if (res.closedCount > 0) {
          showStatus(`Closed ${res.closedCount} tabs in "${grp.title}"`, { canUndo: true });
          await loadState();
        } else {
          showStatus(`No closable unpinned tabs found in "${grp.title}"`, { isError: true });
        }
      });
      right.appendChild(closeGrpBtn);
    }

    row.append(left, right);

    const children = document.createElement('div');
    children.className = 'group-children';
    for (const tab of tabsToShow) {
      const tRow = document.createElement('div');
      tRow.className = 'tab-row';
      tRow.title = `Switch to: ${tab.title || tab.url}`;
      tRow.addEventListener('click', () => sendMsg({ type: 'FOCUS_TAB', tabId: tab.id }));
      const t = document.createElement('span');
      t.className = 'tab-title';
      t.textContent = tab.title || tab.url || 'Untitled';
      const h = document.createElement('span');
      h.className = 'tab-host';
      h.textContent = safeHostname(tab.url || '');
      const src = document.createElement('span');
      src.className = `tab-src-mini ${tab._clsSource === 'ai' ? 'ai' : ''}`;
      src.textContent = tab._clsSource === 'ai' ? 'AI' : tab._clsSource === 'custom' ? 'Rule' : '';
      tRow.append(createFaviconEl(tab), t, h);
      if (src.textContent) tRow.appendChild(src);
      children.appendChild(tRow);
    }

    node.append(row, children);
    el.groupsList.appendChild(node);
  }
}

function updateSelectedDupesHint(dedupePlan) {
  const closable = (dedupePlan?.closeTabIds || []).filter((id) => !excludedDupeIds.has(id));
  el.dupesSelectedHint.textContent = `${closable.length} selected to close`;
  el.applyDedupeBtn.disabled = closable.length === 0;
}

function renderDuplicates(dedupePlan) {
  const groups = (dedupePlan?.duplicateGroups || []).filter(
    (dg) => !filterText || matchesFilter(dg.keeper, dg.canonicalUrl),
  );
  el.dupesCountBadge.textContent = String(dedupePlan?.totalClosable || 0);
  el.dupesApplyRow.classList.toggle('hidden', groups.length === 0);
  el.dupesList.replaceChildren();

  if (!groups.length) {
    renderEmpty(el.dupesList, filterText ? 'No matching duplicate tabs.' : 'No duplicate tabs open.');
    return;
  }

  updateSelectedDupesHint(dedupePlan);

  for (const dg of groups) {
    const node = document.createElement('div');
    node.className = 'group-node expanded';

    const row = document.createElement('div');
    row.className = 'group-row';
    const left = document.createElement('div');
    left.className = 'group-left';
    const title = document.createElement('span');
    title.className = 'group-name';
    title.textContent = dg.keeper.title || dg.canonicalUrl;
    left.append(createFaviconEl(dg.keeper), title);

    const right = document.createElement('div');
    right.className = 'group-right';
    const count = document.createElement('span');
    count.className = 'count-text';
    count.textContent = `${dg.duplicates.length} dup`;
    right.appendChild(count);
    row.append(left, right);

    const children = document.createElement('div');
    children.className = 'group-children';

    const keeperRow = document.createElement('div');
    keeperRow.className = 'dupe-item';
    const kTag = document.createElement('span');
    kTag.className = 'dupe-keep';
    kTag.textContent = 'KEEP';
    const kText = document.createElement('span');
    kText.className = 'tab-title';
    kText.textContent = `${safeHostname(dg.keeper.url)} — ${dg.keeper.title || dg.canonicalUrl}`;
    keeperRow.append(kTag, kText);
    children.appendChild(keeperRow);

    for (const dup of dg.duplicates) {
      const label = document.createElement('label');
      label.className = 'dupe-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !excludedDupeIds.has(dup.id);
      cb.addEventListener('change', () => {
        if (cb.checked) excludedDupeIds.delete(dup.id);
        else excludedDupeIds.add(dup.id);
        updateSelectedDupesHint(dedupePlan);
      });
      const txt = document.createElement('span');
      txt.className = 'tab-title';
      txt.textContent = `Tab #${dup.index + 1} · ${dup.title || dup.url}`;
      label.append(cb, txt);
      children.appendChild(label);
    }

    node.append(row, children);
    el.dupesList.appendChild(node);
  }
}

function formatAge(ms) {
  if (!ms) return '0m';
  const mins = Math.max(1, Math.floor((Date.now() - ms) / 60000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function formatAgeMinutesLabel(minutes) {
  const m = Number(minutes || 1440);
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
}

function updateSelectedStaleHint(staleTabs = []) {
  const selectedIds = staleTabs.map((t) => t.id).filter((id) => !excludedStaleIds.has(id));
  el.staleSelectedHint.textContent = `${selectedIds.length} selected`;
  el.closeStaleBtn.textContent = `Close ${selectedIds.length}`;
  el.closeStaleBtn.disabled = selectedIds.length === 0;
  el.sleepStaleBtn.disabled = selectedIds.length === 0;
  el.archiveStaleBtn.disabled = selectedIds.length === 0;
}

function renderStale(staleTabs = [], idleMinutes = 1440, memoryStats = null) {
  const filtered = staleTabs.filter((t) => matchesFilter(t));
  el.staleCountBadge.textContent = String(staleTabs.length);

  if (memoryStats) {
    const gb = (memoryStats.estimatedSavedMb / 1024).toFixed(1);
    const savedLabel = memoryStats.sleepingCount > 0 ? ` · ~${gb} GB saved` : '';
    el.memorySummaryText.textContent = `${memoryStats.awakeCount} awake · ${memoryStats.sleepingCount} sleeping${savedLabel}`;
    el.sleepIdleBtn.disabled = memoryStats.eligibleIdleCount === 0;
  }

  el.cleanAgePills.querySelectorAll('.age-pill').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.minutes) === Number(idleMinutes));
  });

  el.staleActionsRow.classList.toggle('hidden', staleTabs.length === 0);
  updateSelectedStaleHint(staleTabs);
  el.staleList.replaceChildren();

  if (!filtered.length) {
    renderEmpty(
      el.staleList,
      filterText ? 'No matching idle tabs.' : `No tabs idle longer than ${formatAgeMinutesLabel(idleMinutes)}.`,
    );
    return;
  }

  for (const tab of filtered) {
    const label = document.createElement('label');
    label.className = 'clean-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !excludedStaleIds.has(tab.id);
    cb.addEventListener('change', () => {
      if (cb.checked) excludedStaleIds.delete(tab.id);
      else excludedStaleIds.add(tab.id);
      updateSelectedStaleHint(staleTabs);
    });

    const copy = document.createElement('div');
    copy.className = 'clean-item-copy';
    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = tab.title || tab.url;
    const host = document.createElement('span');
    host.className = 'clean-reason-tag';
    host.style.color = 'var(--dim)';
    host.textContent = safeHostname(tab.url);
    copy.append(title, host);

    if (tab.discarded) {
      const zBadge = document.createElement('span');
      zBadge.className = 'sleep-pill';
      zBadge.textContent = 'Zzz';
      label.append(cb, createFaviconEl(tab), copy, zBadge);
    } else {
      label.append(cb, createFaviconEl(tab), copy);
    }

    const age = document.createElement('span');
    age.className = 'count-text';
    age.textContent = formatAge(tab._lastAccessedResolved || tab.lastAccessed);
    label.appendChild(age);
    el.staleList.appendChild(label);
  }
}

function updateSelectedAiHint() {
  const matches = lastAiMatches?.matches || [];
  const selectedIds = matches.map((m) => m.id).filter((id) => !excludedAiCleanIds.has(id));
  const srcTag = lastAiMatches?.source === 'ai' ? 'AI matched' : 'Matched';
  el.aiCleanHint.textContent = `${srcTag} ${selectedIds.length} of ${matches.length}`;
  el.aiCleanCloseBtn.textContent = `Close ${selectedIds.length}`;
  el.aiCleanCloseBtn.disabled = selectedIds.length === 0;
  el.aiCleanSleepBtn.disabled = selectedIds.length === 0;
}

function renderAiCleanPreview() {
  el.aiCleanList.replaceChildren();
  if (!lastAiMatches) {
    el.aiCleanResultRow.classList.add('hidden');
    return;
  }
  const matches = lastAiMatches.matches || [];
  el.aiCleanResultRow.classList.remove('hidden');
  updateSelectedAiHint();

  if (!matches.length) {
    renderEmpty(el.aiCleanList, 'No open tabs matched that instruction.');
    return;
  }

  for (const m of matches) {
    const label = document.createElement('label');
    label.className = 'clean-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !excludedAiCleanIds.has(m.id);
    cb.addEventListener('change', () => {
      if (cb.checked) excludedAiCleanIds.delete(m.id);
      else excludedAiCleanIds.add(m.id);
      updateSelectedAiHint();
    });

    const copy = document.createElement('div');
    copy.className = 'clean-item-copy';
    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = m.title || m.url;
    const reason = document.createElement('span');
    reason.className = 'clean-reason-tag';
    reason.textContent = `${m.reason || 'Matched'}${m.url ? ` · ${safeHostname(m.url)}` : ''}`;
    copy.append(title, reason);

    label.append(cb, createFaviconEl(m), copy);
    if (m.lastAccessed) {
      const age = document.createElement('span');
      age.className = 'count-text';
      age.textContent = formatAge(m.lastAccessed);
      label.appendChild(age);
    }
    el.aiCleanList.appendChild(label);
  }
}

function renderSessions(sessions = []) {
  const filtered = sessions.filter((s) => !filterText || (s.summary || '').toLowerCase().includes(filterText));
  el.sessionsList.replaceChildren();
  if (!filtered.length) {
    renderEmpty(el.sessionsList, 'Save your open tabs & groups as a snapshot.');
    return;
  }

  for (const s of filtered) {
    const row = document.createElement('div');
    row.className = 'session-row';

    const info = document.createElement('div');
    info.style.minWidth = '0';
    const title = document.createElement('div');
    title.className = 'group-name';
    title.textContent = s.summary || 'Saved Session';
    const meta = document.createElement('div');
    meta.className = 'muted-hint';
    meta.textContent = `${s.tabs.length} tabs · ${s.groups.length} groups`;
    info.append(title, meta);

    const actions = document.createElement('div');
    actions.className = 'session-actions';

    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'btn-apply';
    restoreBtn.textContent = 'Open';
    restoreBtn.addEventListener('click', async () => {
      const res = await sendMsg({ type: 'RESTORE_SESSION', sessionId: s.id, openInNewWindow: true });
      if (res.ok) showStatus(`Opened "${s.summary}" (${res.restoredTabsCount} tabs)`);
      else showStatus(res.error || 'Restore failed', { isError: true });
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-ghost-sm';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      const res = await sendMsg({ type: 'DELETE_SESSION', sessionId: s.id });
      if (res.ok) renderSessions(res.sessions);
    });

    actions.append(restoreBtn, delBtn);
    row.append(info, actions);
    el.sessionsList.appendChild(row);
  }
}

function renderTelemetry(aiTelemetry, aiCfg) {
  const mode = aiCfg?.mode || (aiCfg?.enabled ? 'hybrid' : 'off');
  if (mode === 'off') {
    el.telemetryStrip.classList.add('hidden');
    return;
  }
  el.telemetryStrip.classList.remove('hidden');
  if (aiTelemetry) {
    const sec = aiTelemetry.latencyMs ? ` · ${(aiTelemetry.latencyMs / 1000).toFixed(1)}s` : '';
    const errNote = aiTelemetry.error ? ` · Err: ${aiTelemetry.error}` : '';
    el.telemetryText.textContent = `${aiTelemetry.model} · ${aiTelemetry.aiAssignedCount}/${aiTelemetry.aiSentCount} AI tabs (${aiTelemetry.mode})${sec}${errNote}`;
  } else {
    el.telemetryText.textContent = `${aiCfg.model || aiCfg.provider} · ${mode === 'deep' ? 'Deep semantic ready' : 'Hybrid fallback ready'}`;
  }
}

function formatRelativeTime(ts) {
  const diffMin = Math.max(0, Math.floor((Date.now() - Number(ts || 0)) / 60000));
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

function getHistoryActionMeta(action) {
  switch (action) {
    case 'closed_in_browser':
      return { label: 'Deleted', cls: 'closed' };
    case 'closed':
      return { label: 'Closed', cls: 'closed' };
    case 'ungrouped':
      return { label: 'Ungrouped', cls: '' };
    default:
      return { label: 'Created', cls: '' };
  }
}

function renderHistory(history = []) {
  const filtered = history.filter((entry) => {
    if (!filterText) return true;
    if ((entry.title || '').toLowerCase().includes(filterText)) return true;
    return (entry.tabs || []).some((t) => matchesFilter(t));
  });

  el.historyCountBadge.textContent = String(history.length);
  el.historyActionsRow.classList.toggle('hidden', history.length === 0);
  el.historyList.replaceChildren();

  if (!filtered.length) {
    renderEmpty(
      el.historyList,
      filterText
        ? 'No matching historical groups.'
        : 'Groups you create, close, ungroup, or delete appear here automatically.',
    );
    return;
  }

  for (const entry of filtered) {
    const node = document.createElement('div');
    node.className = 'group-node';

    const row = document.createElement('div');
    row.className = 'group-row';
    row.addEventListener('click', () => node.classList.toggle('expanded'));

    const left = document.createElement('div');
    left.className = 'group-left';

    const dot = document.createElement('span');
    dot.className = 'color-dot';
    dot.style.backgroundColor = TAB_GROUP_COLOR_HEX[entry.color] || '#9aa0a6';

    const title = document.createElement('span');
    title.className = 'group-name';
    title.textContent = entry.title;

    left.append(createChevronSvg(), dot, title);

    const right = document.createElement('div');
    right.className = 'group-right';

    const metaInfo = getHistoryActionMeta(entry.action);
    const badge = document.createElement('span');
    badge.className = `history-badge ${metaInfo.cls}`;
    badge.textContent = metaInfo.label;

    const meta = document.createElement('span');
    meta.className = 'history-meta';
    meta.textContent = `${entry.tabs.length} · ${formatRelativeTime(entry.timestamp)}`;

    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'btn-restore-xs';
    restoreBtn.textContent = 'Restore';
    restoreBtn.title = `Reopen all ${entry.tabs.length} tabs in "${entry.title}"`;
    restoreBtn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      restoreBtn.disabled = true;
      const res = await sendMsg({ type: 'RESTORE_HISTORY_GROUP', entryId: entry.id });
      restoreBtn.disabled = false;
      if (res.ok) {
        showStatus(`Restored "${res.title}" (${res.restoredCount} tabs)`);
        await loadState();
      } else {
        showStatus(res.error || 'Restore failed', { isError: true });
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'group-action-btn close';
    delBtn.title = 'Remove from history';
    delBtn.innerHTML =
      '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    delBtn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const res = await sendMsg({ type: 'DELETE_HISTORY_ENTRY', entryId: entry.id });
      if (res.ok) renderHistory(res.groupHistory);
    });

    right.append(badge, meta, restoreBtn, delBtn);
    row.append(left, right);

    const children = document.createElement('div');
    children.className = 'group-children';
    for (const tab of entry.tabs) {
      const tRow = document.createElement('div');
      tRow.className = 'tab-row';
      tRow.title = `Open tab: ${tab.url}`;
      tRow.addEventListener('click', () => sendMsg({ type: 'OPEN_SINGLE_HISTORY_TAB', url: tab.url }));
      const t = document.createElement('span');
      t.className = 'tab-title';
      t.textContent = tab.title || tab.url;
      const h = document.createElement('span');
      h.className = 'tab-host';
      h.textContent = safeHostname(tab.url);
      tRow.append(createFaviconEl(tab), t, h);
      children.appendChild(tRow);
    }

    node.append(row, children);
    el.historyList.appendChild(node);
  }
}

function renderState(state) {
  currentState = state;
  const {
    stats,
    settings,
    activeGroups,
    tidyPreview,
    dedupePreview,
    staleTabs,
    cleanIdleMinutes,
    memoryStats,
    lastUndo,
    sessions,
    aiTelemetry,
    groupHistory,
  } = state;
  const isPreview = settings.actionMode === 'preview';
  const aiMode = settings.ai?.mode || (settings.ai?.enabled ? 'hybrid' : 'off');
  const sleepPart = stats.sleepingCount > 0 ? ` · ${stats.sleepingCount} zzz` : '';

  el.statsLine.textContent = `${stats.totalTabs} tabs${sleepPart} · ${stats.totalGroups} groups · ${stats.duplicateCount} dupes`;
  el.modeInstantBtn.classList.toggle('active', !isPreview);
  el.modePreviewBtn.classList.toggle('active', isPreview);

  el.tidyBtnLabel.textContent = isPreview ? 'Preview' : 'Tidy Tabs';
  el.aiActiveChip.classList.toggle('hidden', aiMode === 'off');
  el.aiActiveChip.textContent = aiMode === 'deep' ? 'AI Deep' : 'AI';
  el.tidyBtnSub.textContent = `${tidyPreview.totalGroupsCount} groups (${tidyPreview.totalGroupedTabs}t)`;

  el.dedupeBtn.disabled = stats.duplicateCount === 0 && !isPreview;
  el.dedupeBtn.classList.toggle('has-dupes', stats.duplicateCount > 0);
  el.dedupeBtnSub.textContent =
    stats.duplicateCount > 0
      ? `${stats.duplicateCount} found`
      : 'None found';

  const oldCount = staleTabs?.length || 0;
  const sleepCount = stats.sleepingCount || 0;
  el.heroCleanSub.textContent =
    oldCount > 0 && sleepCount > 0
      ? `${oldCount} old · ${sleepCount} zzz`
      : oldCount > 0
        ? `${oldCount} old · Sleep`
        : sleepCount > 0
          ? `${sleepCount} zzz · AI clean`
          : 'Sleep & AI clean';

  const showingStatus = !el.statusBanner.classList.contains('hidden');
  if (lastUndo && !showingStatus) {
    el.undoBar.classList.remove('hidden');
    el.undoSummary.textContent = `Last: ${lastUndo.summary}`;
  } else {
    el.undoBar.classList.add('hidden');
  }

  renderGroups(isPreview ? tidyPreview : activeGroups || [], isPreview, state);
  renderDuplicates(dedupePreview);
  renderStale(staleTabs, cleanIdleMinutes ?? selectedCleanMinutes ?? 1440, memoryStats);
  renderAiCleanPreview();
  renderHistory(groupHistory || []);
  renderSessions(sessions);
  renderTelemetry(aiTelemetry, settings.ai);
  if (document.getElementById('panel-stale')?.classList.contains('active')) {
    refreshCleanupSuggestions();
  }
}

async function fetchDirectCleanFallback(settings, windowId, cleanMinutes) {
  try {
    const query = settings?.scope === 'allWindows' || windowId == null ? {} : { windowId };
    const tabs = await chrome.tabs.query(query);
    const now = Date.now();
    const staleTabs = getTabsOlderThan(tabs, now, cleanMinutes, {}, settings);
    const mem = planMemorySleep(tabs, now, settings, {});
    return {
      staleTabs,
      memoryStats: {
        awakeCount: mem.awakeCount,
        sleepingCount: mem.sleepingCount,
        eligibleIdleCount: mem.sleepTabIds.length,
        estimatedSavedMb: mem.estimatedSavedMb,
        idleMinutes: settings?.memorySaver?.idleMinutes ?? 30,
      },
    };
  } catch {
    return null;
  }
}

async function loadState() {
  const windowId = await resolveCurrentWindowId();
  const res = await sendMsg({
    type: 'GET_POPUP_STATE',
    windowId,
    ...(selectedCleanMinutes != null ? { idleMinutes: selectedCleanMinutes } : {}),
  });
  if (!res.ok) {
    showStatus(res.error || 'Failed to read browser tabs', { isError: true, needsReload: Boolean(res.needsReload) });
    return;
  }
  if (selectedCleanMinutes == null) {
    selectedCleanMinutes = res.cleanIdleMinutes ?? res.settings?.cleanIdleMinutes ?? 1440;
  }
  const workerStale = !Array.isArray(res.activeGroups) || !res.memoryStats || res.cleanIdleMinutes == null;
  if (workerStale) {
    if (!Array.isArray(res.activeGroups)) {
      res.activeGroups = await fetchDirectActiveGroups(res.settings, windowId);
    }
    const cleanFallback = await fetchDirectCleanFallback(res.settings, windowId, selectedCleanMinutes);
    if (cleanFallback) {
      res.staleTabs = cleanFallback.staleTabs;
      res.memoryStats = cleanFallback.memoryStats;
      res.stats.sleepingCount = cleanFallback.memoryStats.sleepingCount;
      res.cleanIdleMinutes = selectedCleanMinutes;
    }
    showStatus('Updated on disk — click Reload once to sync background worker.', { needsReload: true });
  }
  renderState(res);
}

async function setActionMode(nextMode) {
  if (!currentState?.settings || currentState.settings.actionMode === nextMode) return;
  const nextSettings = { ...currentState.settings, actionMode: nextMode };
  await sendMsg({ type: 'SAVE_SETTINGS', settings: nextSettings });
  await loadState();
}

async function handleExecuteTidy() {
  el.tidyBtn.disabled = true;
  el.applyTidyBtn.disabled = true;
  const isPreview = currentState?.settings?.actionMode === 'preview';
  const aiMode = currentState?.settings?.ai?.mode || (currentState?.settings?.ai?.enabled ? 'hybrid' : 'off');
  el.tidyBtnSub.textContent = aiMode !== 'off' ? 'Classifying…' : 'Tidying…';
  const res = await sendMsg({ type: 'RUN_TIDY', dryRun: isPreview, useAi: true });
  el.tidyBtn.disabled = false;
  el.applyTidyBtn.disabled = false;

  if (!res.ok) {
    showStatus(res.error || 'Tidy failed', { isError: true });
    await loadState();
    return;
  }

  if (isPreview) {
    renderGroups(res.plan, true);
    switchPanel('groups');
    if (res.aiError) showStatus(`AI skipped: ${res.aiError}`, { isError: true });
    else showStatus(`Previewed ${res.plan.totalGroupsCount} groups (${res.aiClassifiedCount || 0} via AI)`);
    el.tidyBtnSub.textContent = `${res.plan.totalGroupsCount} groups (${res.plan.totalGroupedTabs} tabs)`;
    return;
  }

  const aiNote = res.aiClassifiedCount ? ` · ${res.aiClassifiedCount} via AI` : '';
  const msg = `Grouped ${res.totalGroupedTabs} tabs into ${res.totalGroupsCount} groups${aiNote}`;
  if (res.aiTelemetry) renderTelemetry(res.aiTelemetry, currentState?.settings?.ai);
  showStatus(res.aiError ? `${msg} · AI error: ${res.aiError}` : msg, { canUndo: true });
  await loadState();
}

async function handleExecuteDedupe(useSelections = false) {
  const isPreview = !useSelections && currentState?.settings?.actionMode === 'preview';
  if (isPreview) {
    switchPanel('dupes');
    return;
  }
  const excludeTabIds = useSelections ? [...excludedDupeIds] : [];
  const res = await sendMsg({ type: 'RUN_DEDUPE', dryRun: false, excludeTabIds });
  if (!res.ok) {
    showStatus(res.error || 'Duplicate cleanup failed', { isError: true });
    return;
  }
  excludedDupeIds.clear();
  showStatus(
    res.closedCount > 0 ? `Closed ${res.closedCount} duplicate tab${res.closedCount === 1 ? '' : 's'}` : 'No duplicates closed',
    { canUndo: res.closedCount > 0 },
  );
  await loadState();
}

async function handleUndo() {
  const res = await sendMsg({ type: 'UNDO_LAST' });
  if (!res.ok) {
    showStatus(res.error || 'Undo failed', { isError: true });
    return;
  }
  showStatus(`Restored: ${res.undoneSummary || 'previous layout'}`);
  await loadState();
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchPanel(btn.dataset.panel));
});

el.tabFilterInput.addEventListener('input', (e) => {
  filterText = e.target.value.trim().toLowerCase();
  if (currentState) renderState(currentState);
});

el.modeInstantBtn.addEventListener('click', () => setActionMode('instant'));
el.modePreviewBtn.addEventListener('click', () => setActionMode('preview'));

el.openOptionsBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

el.tidyBtn.addEventListener('click', handleExecuteTidy);
el.applyTidyBtn.addEventListener('click', async () => {
  el.applyTidyBtn.disabled = true;
  const res = await sendMsg({ type: 'RUN_TIDY', dryRun: false, useAi: true });
  el.applyTidyBtn.disabled = false;
  if (res.ok) {
    showStatus(`Grouped ${res.totalGroupedTabs} tabs into ${res.totalGroupsCount} groups`, { canUndo: true });
    await loadState();
  } else {
    showStatus(res.error || 'Apply failed', { isError: true });
  }
});

el.dedupeBtn.addEventListener('click', () => handleExecuteDedupe(false));
el.heroCleanBtn?.addEventListener('click', () => {
  switchPanel('stale');
  el.heroCleanBtn.classList.add('active-card');
  el.aiCleanInput?.focus();
});
el.applyDedupeBtn.addEventListener('click', () => handleExecuteDedupe(true));
el.undoBtn.addEventListener('click', handleUndo);
el.undoInlineBtn.addEventListener('click', handleUndo);
el.reloadExtBtn?.addEventListener('click', () => {
  chrome.runtime.reload();
});

function getSelectedStaleTabIds() {
  return (currentState?.staleTabs || []).map((t) => t.id).filter((id) => !excludedStaleIds.has(id));
}

function getSelectedAiTabIds() {
  return (lastAiMatches?.matches || []).map((m) => m.id).filter((id) => !excludedAiCleanIds.has(id));
}

el.sleepIdleBtn?.addEventListener('click', async () => {
  const res = await sendMsg({ type: 'SLEEP_TABS', mode: 'idle' });
  if (res.ok) {
    showStatus(res.discardedCount > 0 ? `Put ${res.discardedCount} idle tab${res.discardedCount === 1 ? '' : 's'} to sleep` : 'No eligible idle tabs to sleep');
    await loadState();
  }
});

const handleSleepAllInactive = async () => {
  const res = await sendMsg({ type: 'SLEEP_TABS', mode: 'allInactive' });
  if (res.ok) {
    showStatus(res.discardedCount > 0 ? `Put ${res.discardedCount} inactive tab${res.discardedCount === 1 ? '' : 's'} to sleep (freed RAM)` : 'All eligible inactive tabs already sleeping');
    await loadState();
  }
};

el.sleepAllBtn?.addEventListener('click', handleSleepAllInactive);
el.sleepQuickBtn?.addEventListener('click', handleSleepAllInactive);

el.cleanAgePills?.querySelectorAll('.age-pill').forEach((pill) => {
  pill.addEventListener('click', async () => {
    const mins = Number(pill.dataset.minutes);
    selectedCleanMinutes = mins;
    excludedStaleIds.clear();
    if (currentState?.settings) {
      const nextSettings = { ...currentState.settings, cleanIdleMinutes: mins };
      await sendMsg({ type: 'SAVE_SETTINGS', settings: nextSettings });
    }
    await loadState();
  });
});

async function runAiCleanupFind(instruction) {
  const text = String(instruction || '').trim();
  if (!text) return;
  el.aiCleanFindBtn.disabled = true;
  el.aiCleanFindBtn.textContent = 'Scanning…';
  const res = await sendMsg({ type: 'FIND_TABS_BY_INSTRUCTION', instruction: text });
  el.aiCleanFindBtn.disabled = false;
  el.aiCleanFindBtn.textContent = 'Ask AI';

  if (!res.ok) {
    showStatus(res.error || 'Could not inspect tabs', { isError: true, needsReload: Boolean(res.needsReload) });
    return;
  }
  excludedAiCleanIds.clear();
  lastAiMatches = res;
  renderAiCleanPreview();
  if (res.aiError) {
    showStatus(`Used local fallback (${res.aiError})`, { isError: true });
  }
}

el.aiCleanForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  runAiCleanupFind(el.aiCleanInput.value);
});

el.aiCleanClearBtn?.addEventListener('click', () => {
  lastAiMatches = null;
  excludedAiCleanIds.clear();
  el.aiCleanInput.value = '';
  renderAiCleanPreview();
});

el.aiCleanSleepBtn?.addEventListener('click', async () => {
  const tabIds = getSelectedAiTabIds();
  if (!tabIds.length) return;
  const res = await sendMsg({ type: 'SLEEP_TABS', mode: 'explicit', tabIds });
  if (res.ok) {
    showStatus(`Put ${res.discardedCount} matched tab${res.discardedCount === 1 ? '' : 's'} to sleep`);
    await loadState();
  }
});

el.aiCleanCloseBtn?.addEventListener('click', async () => {
  const tabIds = getSelectedAiTabIds();
  if (!tabIds.length) return;
  el.aiCleanCloseBtn.disabled = true;
  const res = await sendMsg({
    type: 'CLOSE_MATCHED_TABS',
    tabIds,
    summary: `Closed ${tabIds.length} AI-matched tab${tabIds.length === 1 ? '' : 's'}`,
  });
  el.aiCleanCloseBtn.disabled = false;
  if (res.ok) {
    lastAiMatches = null;
    excludedAiCleanIds.clear();
    renderAiCleanPreview();
    showStatus(`Closed ${res.closedCount} matched tab${res.closedCount === 1 ? '' : 's'}`, { canUndo: res.closedCount > 0 });
    await loadState();
  } else {
    showStatus(res.error || 'Close failed', { isError: true, needsReload: Boolean(res.needsReload) });
  }
});

el.sleepStaleBtn?.addEventListener('click', async () => {
  const tabIds = getSelectedStaleTabIds();
  const res = await sendMsg({
    type: 'SWEEP_STALE',
    action: 'sleep',
    tabIds,
    idleMinutes: selectedCleanMinutes,
  });
  if (res.ok) {
    showStatus(`Put ${res.affected} idle tab${res.affected === 1 ? '' : 's'} to sleep`);
    await loadState();
  }
});

el.archiveStaleBtn.addEventListener('click', async () => {
  const tabIds = getSelectedStaleTabIds();
  const res = await sendMsg({
    type: 'SWEEP_STALE',
    action: 'archive',
    tabIds,
    idleMinutes: selectedCleanMinutes,
  });
  if (res.ok) {
    excludedStaleIds.clear();
    showStatus(`Archived ${res.affected} idle tab${res.affected === 1 ? '' : 's'}`, { canUndo: res.affected > 0 });
    await loadState();
  }
});

el.closeStaleBtn.addEventListener('click', async () => {
  const tabIds = getSelectedStaleTabIds();
  const res = await sendMsg({
    type: 'SWEEP_STALE',
    action: 'close',
    tabIds,
    idleMinutes: selectedCleanMinutes,
  });
  if (res.ok) {
    excludedStaleIds.clear();
    showStatus(`Closed ${res.affected} idle tab${res.affected === 1 ? '' : 's'}`, { canUndo: res.affected > 0 });
    await loadState();
  }
});

el.clearHistoryBtn.addEventListener('click', async () => {
  const res = await sendMsg({ type: 'CLEAR_GROUP_HISTORY' });
  if (res.ok) {
    renderHistory(res.groupHistory);
    showStatus('Cleared group history');
  }
});

el.saveSessionForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = el.sessionNameInput.value.trim();
  const res = await sendMsg({ type: 'SAVE_SESSION', name });
  if (res.ok) {
    el.sessionNameInput.value = '';
    renderSessions(res.sessions);
    showStatus(`Saved "${res.session.summary}"`);
  }
});

el.ungroupBtn.addEventListener('click', async () => {
  const res = await sendMsg({ type: 'GROUP_OP', op: 'ungroup' });
  if (!res.ok) {
    showStatus(res.error || 'Ungroup failed', { isError: true });
    return;
  }
  showStatus(res.affected > 0 ? `Ungrouped ${res.affected} tab${res.affected === 1 ? '' : 's'}` : 'No grouped tabs to ungroup', {
    canUndo: res.affected > 0,
  });
  await loadState();
});

el.collapseBtn.addEventListener('click', async () => {
  const res = await sendMsg({ type: 'GROUP_OP', op: 'collapse' });
  if (!res.ok) {
    showStatus(res.error || 'Collapse failed', { isError: true });
    return;
  }
  const sleepSuffix = res.sleptCount > 0 ? ` · ${res.sleptCount} slept` : '';
  showStatus(res.affected > 0 ? `Collapsed ${res.affected} groups${sleepSuffix}` : 'No active groups to collapse');
  await loadState();
});

el.expandBtn.addEventListener('click', async () => {
  const res = await sendMsg({ type: 'GROUP_OP', op: 'expand' });
  if (!res.ok) {
    showStatus(res.error || 'Expand failed', { isError: true });
    return;
  }
  showStatus(res.affected > 0 ? `Expanded ${res.affected} groups` : 'No active groups to expand');
  await loadState();
});

el.sortBtn.addEventListener('click', async () => {
  const res = await sendMsg({ type: 'GROUP_OP', op: 'sort' });
  if (!res.ok) {
    showStatus(res.error || 'Sort failed', { isError: true });
    return;
  }
  showStatus(res.affected > 0 ? `Sorted tabs inside ${res.affected} groups` : 'No active groups to sort', {
    canUndo: res.affected > 0,
  });
  await loadState();
});

loadState();
