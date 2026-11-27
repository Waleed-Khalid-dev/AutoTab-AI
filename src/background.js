import { classifyTabLocal, getEffectiveCategories } from './classifier.js';
import {
  buildAiPrompt,
  classifyUnknownTabsWithAI,
  fetchAvailableModels,
  invokeAiProvider,
} from './ai_classifier.js';
import { planDuplicates } from './deduplicator.js';
import { buildSnapshotPayload, planTidy } from './tidier.js';
import {
  clearGroupHistory,
  deleteGroupHistoryEntry,
  deleteSessionSnapshot,
  getAiTelemetry,
  getGroupHistory,
  getLiveGroupCache,
  getSavedSessions,
  getSettings,
  getUndoStack,
  popUndoSnapshot,
  pushUndoSnapshot,
  recordGroupHistoryEntry,
  saveAiTelemetry,
  saveLiveGroupCache,
  saveSessionSnapshot,
  saveSettings,
} from './storage.js';

const AUTO_TIDY_ALARM = 'tabtidy_auto_tidy';
let settledTimer = null;
let cacheSyncTimer = null;
const aiResultCache = new Map(); // cacheKey -> { cls, expiresAt }
const suppressAutoHistoryGroupIds = new Set();

function suppressGroupHistory(groupIds = []) {
  for (const id of groupIds) {
    if (id != null && id !== -1) suppressAutoHistoryGroupIds.add(id);
  }
  setTimeout(() => {
    for (const id of groupIds) suppressAutoHistoryGroupIds.delete(id);
  }, 2000);
}

async function syncLiveGroupCacheNow() {
  try {
    const [tabs, groups] = await Promise.all([
      chrome.tabs.query({}),
      chrome.tabGroups.query({}),
    ]);
    const cache = {};
    for (const g of groups) {
      const members = tabs
        .filter((t) => t.groupId === g.id)
        .sort((a, b) => a.index - b.index)
        .map((t) => ({
          id: t.id,
          url: t.url || t.pendingUrl || '',
          title: t.title || '',
          favIconUrl: t.favIconUrl || '',
          pinned: Boolean(t.pinned),
        }))
        .filter((t) => t.url);
      cache[g.id] = {
        id: g.id,
        windowId: g.windowId,
        title: g.title || 'Untitled Group',
        color: g.color || 'grey',
        tabs: members,
        updatedAt: Date.now(),
      };
    }
    await saveLiveGroupCache(cache);
  } catch {
    // Non-fatal if browser window is closing
  }
}

function scheduleLiveGroupCacheSync() {
  if (cacheSyncTimer) clearTimeout(cacheSyncTimer);
  cacheSyncTimer = setTimeout(() => {
    syncLiveGroupCacheNow().catch(() => {});
  }, 250);
}

function getAiCacheKey(tab, aiCfg) {
  return `${aiCfg.mode || 'hybrid'}:${aiCfg.provider}:${aiCfg.model}:${aiCfg.allowNewCategories ? 1 : 0}:${tab.id}:${tab.url || ''}`;
}

async function getScopedTabsAndGroups(settings, windowIdOverride = null) {
  const useAllWindows = settings.scope === 'allWindows';
  let targetWindowId = windowIdOverride;
  if (!useAllWindows && targetWindowId == null) {
    try {
      const win = await chrome.windows.getLastFocused({ populate: false, windowTypes: ['normal'] });
      targetWindowId = win?.id;
    } catch {
      // Fallback for environments where windowTypes filter isn't supported
      const win = await chrome.windows.getLastFocused({ populate: false });
      targetWindowId = win?.id;
    }
    if (targetWindowId == null && chrome.windows.getAll) {
      const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
      targetWindowId = wins?.[0]?.id;
    }
  }

  const tabQuery = useAllWindows || targetWindowId == null ? {} : { windowId: targetWindowId };
  const groupQuery = useAllWindows || targetWindowId == null ? {} : { windowId: targetWindowId };

  const [tabs, groups] = await Promise.all([
    chrome.tabs.query(tabQuery),
    chrome.tabGroups.query(groupQuery),
  ]);

  return { tabs, groups, targetWindowId };
}

async function classifyTabsHybrid(tabs, settings, allowAi = true) {
  const classifications = new Map();
  const aiTargets = [];
  const aiCfg = settings.ai || {};
  const aiMode = aiCfg.mode || (aiCfg.enabled ? 'hybrid' : 'off');
  const aiActive = allowAi && aiMode !== 'off';

  let customCount = 0;
  let localCount = 0;

  for (const tab of tabs) {
    const cls = classifyTabLocal(tab, settings);
    classifications.set(tab.id, cls);
    const isCustom = cls.matchedBy?.startsWith('custom:');
    const isSystem = cls.categoryId === 'system' || cls.matchedBy?.startsWith('protocol:');

    if (isCustom) {
      customCount += 1;
      continue;
    }

    if (aiMode !== 'off' && !tab.pinned && !isSystem) {
      if (aiMode === 'deep' || cls.confidence === 0) {
        aiTargets.push(tab);
        continue;
      }
    }
    if (cls.confidence > 0) localCount += 1;
  }

  const now = Date.now();
  let aiError = null;
  let aiClassifiedCount = 0;
  let latencyMs = 0;

  if (aiMode !== 'off' && aiTargets.length > 0) {
    const uncachedTabs = [];
    for (const tab of aiTargets) {
      const key = getAiCacheKey(tab, aiCfg);
      const cached = aiResultCache.get(key);
      if (cached && cached.expiresAt > now) {
        classifications.set(tab.id, cached.cls);
        aiClassifiedCount += 1;
      } else {
        uncachedTabs.push(tab);
      }
    }

    if (aiActive && uncachedTabs.length > 0) {
      const res = await classifyUnknownTabsWithAI(uncachedTabs, settings);
      aiError = res.error;
      latencyMs = res.latencyMs || 0;
      for (const tab of uncachedTabs) {
        const aiCls = res.results.get(tab.id);
        if (aiCls) {
          classifications.set(tab.id, aiCls);
          aiClassifiedCount += 1;
          aiResultCache.set(getAiCacheKey(tab, aiCfg), { cls: aiCls, expiresAt: now + 120_000 });
        } else {
          const fallbackLocal = classifications.get(tab.id);
          if (fallbackLocal && fallbackLocal.confidence > 0) localCount += 1;
        }
      }

      await saveAiTelemetry({
        mode: aiMode,
        provider: aiCfg.provider,
        model: aiCfg.model,
        totalTabs: tabs.filter((t) => !t.pinned).length,
        aiSentCount: aiTargets.length,
        aiAssignedCount: aiClassifiedCount,
        localCount,
        customCount,
        latencyMs,
        error: aiError,
        timestamp: Date.now(),
      });
    }
  }

  return { classifications, aiError, aiClassifiedCount, aiSentCount: aiTargets.length, latencyMs };
}

async function applyTidyPlan(plan, tabs, groups, settings) {
  const snapshot = buildSnapshotPayload(
    tabs,
    groups,
    'tidy',
    `Grouped ${plan.totalGroupedTabs} tabs into ${plan.totalGroupsCount} groups`,
  );
  await pushUndoSnapshot(snapshot);
  suppressGroupHistory(groups.map((g) => g.id));

  for (const winPlan of plan.windowPlans) {
    if (winPlan.ungroupTabIds.length > 0) {
      try {
        await chrome.tabs.ungroup(winPlan.ungroupTabIds);
      } catch {
        // Ignore tabs already closed/ungrouped
      }
    }

    for (const groupPlan of winPlan.groups) {
      const validFresh = [];
      for (const tab of groupPlan.tabs) {
        try {
          const fresh = await chrome.tabs.get(tab.id);
          if (fresh && !fresh.pinned) validFresh.push(fresh);
        } catch {
          // Tab closed concurrently
        }
      }
      if (!validFresh.length) continue;

      const validIds = validFresh.map((t) => t.id);
      let groupId = groupPlan.existingGroup?.id ?? null;
      if (groupId != null) {
        try {
          await chrome.tabGroups.get(groupId);
        } catch {
          groupId = null;
        }
      }

      if (groupId != null) {
        // Ungroup any incoming tabs currently stuck in another group before adding to target group
        const wrongGroupIds = validFresh
          .filter((t) => t.groupId !== -1 && t.groupId !== groupId)
          .map((t) => t.id);
        if (wrongGroupIds.length) {
          try {
            await chrome.tabs.ungroup(wrongGroupIds);
          } catch {
            // Ignore
          }
        }
        const toAddIds = validFresh.filter((t) => t.groupId !== groupId).map((t) => t.id);
        if (toAddIds.length) {
          await chrome.tabs.group({ groupId, tabIds: toAddIds });
        }
        if (settings.sortTabsInGroup && settings.sortTabsInGroup !== 'none' && validIds.length > 1) {
          try {
            const members = await chrome.tabs.query({ windowId: winPlan.windowId, groupId });
            if (members.length > 1) {
              const minIdx = Math.min(...members.map((m) => m.index));
              for (let i = 0; i < validIds.length; i++) {
                await chrome.tabs.move(validIds[i], { index: minIdx + i });
              }
            }
          } catch {
            // Non-fatal during tab drag
          }
        }
      } else {
        // Creating a brand-new group: ungroup any grouped tabs first and move to tail (-1)
        // so tabs never collide with another group's index span.
        const currentlyGrouped = validFresh.filter((t) => t.groupId !== -1).map((t) => t.id);
        if (currentlyGrouped.length) {
          try {
            await chrome.tabs.ungroup(currentlyGrouped);
          } catch {
            // Ignore
          }
        }
        for (const id of validIds) {
          try {
            await chrome.tabs.move(id, { index: -1 });
          } catch {
            // Ignore
          }
        }
        groupId = await chrome.tabs.group({
          createProperties: { windowId: winPlan.windowId },
          tabIds: validIds,
        });
      }

      await chrome.tabGroups.update(groupId, {
        title: groupPlan.title,
        color: groupPlan.color,
        collapsed: Boolean(groupPlan.collapsed),
      });

      await recordGroupHistoryEntry({
        title: groupPlan.title,
        color: groupPlan.color,
        action: 'created',
        tabs: validFresh.map((t) => ({
          url: t.url || t.pendingUrl || '',
          title: t.title || '',
          favIconUrl: t.favIconUrl || '',
          pinned: Boolean(t.pinned),
        })),
      });
    }
  }

  await syncLiveGroupCacheNow();
  await refreshBadge();
  return snapshot;
}

async function runTidy(options = {}) {
  const settings = await getSettings();
  const { tabs, groups } = await getScopedTabsAndGroups(settings, options.windowId);
  const { classifications, aiError, aiClassifiedCount, aiSentCount, latencyMs } = await classifyTabsHybrid(
    tabs,
    settings,
    options.useAi !== false,
  );
  const plan = planTidy(tabs, groups, classifications, settings);

  if (options.dryRun) {
    return {
      ok: true,
      dryRun: true,
      aiError,
      aiClassifiedCount,
      aiSentCount,
      latencyMs,
      plan,
    };
  }

  const snapshot = await applyTidyPlan(plan, tabs, groups, settings);
  const aiTelemetry = await getAiTelemetry();
  return {
    ok: true,
    dryRun: false,
    aiError,
    aiClassifiedCount,
    aiSentCount,
    latencyMs,
    aiTelemetry,
    totalGroupsCount: plan.totalGroupsCount,
    totalGroupedTabs: plan.totalGroupedTabs,
    snapshot,
  };
}

async function runDeduplicate(options = {}) {
  const settings = await getSettings();
  const { tabs, groups } = await getScopedTabsAndGroups(settings, options.windowId);
  const plan = planDuplicates(tabs, settings);

  if (options.dryRun) {
    return { ok: true, dryRun: true, plan };
  }

  const excludedSet = new Set(options.excludeTabIds || []);
  const idsToClose = plan.closeTabIds.filter((id) => !excludedSet.has(id));
  if (!idsToClose.length) {
    return { ok: true, closedCount: 0, snapshot: null };
  }

  const snapshot = buildSnapshotPayload(
    tabs,
    groups,
    'dedupe',
    `Closed ${idsToClose.length} duplicate tab${idsToClose.length === 1 ? '' : 's'}`,
  );
  snapshot.closedTabIds = idsToClose;
  await pushUndoSnapshot(snapshot);
  suppressGroupHistory(groups.map((g) => g.id));

  await chrome.tabs.remove(idsToClose);
  await refreshBadge();
  return {
    ok: true,
    closedCount: idsToClose.length,
    snapshot,
  };
}

/**
 * Restore a saved snapshot (either Undo stack entry or Session Snapshot).
 * Recreates missing/closed tabs and restores group memberships, names, colors, and collapsed states.
 */
async function restoreSnapshot(snapshot, { openInNewWindow = false } = {}) {
  if (!snapshot || !Array.isArray(snapshot.tabs)) {
    return { ok: false, error: 'No snapshot available to restore.' };
  }

  // Guard legacy 0-group sort snapshots so they never create duplicate tabs
  if (!openInNewWindow && snapshot.actionType === 'sort' && (!snapshot.groups || !snapshot.groups.length)) {
    return { ok: true, restoredTabsCount: 0 };
  }

  const LAYOUT_ONLY_ACTIONS = new Set(['tidy', 'ungroup', 'sort', 'archiveStale']);
  const STRICT_CLOSED_ID_ACTIONS = new Set(['dedupe', 'closeGroup', 'closeStale']);
  const closedIdSet = Array.isArray(snapshot.closedTabIds) ? new Set(snapshot.closedTabIds) : null;
  const allowLayoutOnly = !openInNewWindow && LAYOUT_ONLY_ACTIONS.has(snapshot.actionType);
  const strictClosedOnly = !openInNewWindow && STRICT_CLOSED_ID_ACTIONS.has(snapshot.actionType) && closedIdSet !== null;

  let targetNewWindowId = null;
  if (openInNewWindow) {
    const createdWin = await chrome.windows.create({ focused: true });
    targetNewWindowId = createdWin.id;
  }

  const tabsByWindow = new Map();
  for (const t of snapshot.tabs) {
    const winKey = targetNewWindowId ?? t.windowId;
    if (!tabsByWindow.has(winKey)) tabsByWindow.set(winKey, []);
    tabsByWindow.get(winKey).push(t);
  }

  const groupsById = new Map((snapshot.groups || []).map((g) => [g.id, g]));
  let restoredTabsCount = 0;

  for (const [winId, snapTabs] of tabsByWindow.entries()) {
    try {
      await chrome.windows.get(winId);
    } catch {
      continue;
    }

    const existingTabs = await chrome.tabs.query({ windowId: winId });
    const existingById = new Map(existingTabs.map((t) => [t.id, t]));
    const mappedNewTabIds = new Map(); // oldTabId -> liveTabId
    const claimedLiveIds = new Set();

    // First match all snapshot tabs that still exist with the exact same Chrome tab ID
    for (const st of snapTabs) {
      if (!openInNewWindow && existingById.has(st.id)) {
        mappedNewTabIds.set(st.id, st.id);
        claimedLiveIds.add(st.id);
        restoredTabsCount += 1;
      }
    }

    // Match remaining unmapped non-closed tabs against currently open unclaimed tabs by URL
    // so ID shifts across browser restarts never cause existing tabs to be duplicated.
    const unclaimedLiveByUrl = new Map();
    if (!openInNewWindow) {
      for (const liveTab of existingTabs) {
        if (claimedLiveIds.has(liveTab.id)) continue;
        const u = liveTab.url || liveTab.pendingUrl || '';
        if (!u) continue;
        if (!unclaimedLiveByUrl.has(u)) unclaimedLiveByUrl.set(u, []);
        unclaimedLiveByUrl.get(u).push(liveTab.id);
      }
    }

    // Recreate ONLY genuinely closed tabs (for close actions) or session tabs
    for (const st of [...snapTabs].sort((a, b) => a.index - b.index)) {
      if (mappedNewTabIds.has(st.id)) continue;

      const wasExplicitlyClosed = closedIdSet ? closedIdSet.has(st.id) : false;

      if (!openInNewWindow && !wasExplicitlyClosed && st.url) {
        const pool = unclaimedLiveByUrl.get(st.url);
        if (pool && pool.length > 0) {
          const matchedLiveId = pool.shift();
          mappedNewTabIds.set(st.id, matchedLiveId);
          claimedLiveIds.add(matchedLiveId);
          continue;
        }
      }

      if (allowLayoutOnly) continue;
      if (strictClosedOnly && !wasExplicitlyClosed) continue;
      if (!openInNewWindow && !closedIdSet && snapshot.actionType !== 'session') {
        // Legacy snapshot without closedTabIds: do not spawn new tabs if uncertain
        if (snapshot.actionType !== 'stale') continue;
      }

      if (st.url) {
        try {
          const created = await chrome.tabs.create({
            windowId: winId,
            url: st.url,
            index: st.index,
            pinned: Boolean(st.pinned),
            active: false,
          });
          mappedNewTabIds.set(st.id, created.id);
          claimedLiveIds.add(created.id);
          restoredTabsCount += 1;
        } catch {
          // Skip restricted URLs that browser blocks creating
        }
      }
    }

    // Remove the blank initial tab created by windows.create when opening a session
    if (openInNewWindow) {
      const initialBlank = existingTabs.filter((t) => !mappedNewTabIds.has(t.id));
      for (const b of initialBlank) {
        try {
          if (restoredTabsCount > 0) await chrome.tabs.remove(b.id);
        } catch {
          // Ignore
        }
      }
    }

    // Second pass: ungroup live unpinned tabs in window before re-applying exact snapshot groups
    if (!openInNewWindow) {
      const liveNow = await chrome.tabs.query({ windowId: winId });
      suppressGroupHistory([...new Set(liveNow.map((t) => t.groupId).filter((id) => id != null && id !== -1))]);
      const toUngroup = liveNow.filter((t) => !t.pinned && t.groupId !== -1).map((t) => t.id);
      if (toUngroup.length) {
        try {
          await chrome.tabs.ungroup(toUngroup);
        } catch {
          // Ignore
        }
      }
    }

    // Reorder tabs & recreate groups
    const groupTabBuckets = new Map();
    for (const st of [...snapTabs].sort((a, b) => a.index - b.index)) {
      const liveId = mappedNewTabIds.get(st.id);
      if (!liveId) continue;
      try {
        await chrome.tabs.move(liveId, { windowId: winId, index: st.index });
      } catch {
        // Ignore index move errors
      }
      if (!st.pinned && st.groupId != null && st.groupId !== -1) {
        if (!groupTabBuckets.has(st.groupId)) groupTabBuckets.set(st.groupId, []);
        groupTabBuckets.get(st.groupId).push(liveId);
      }
    }

    for (const [oldGroupId, tabIds] of groupTabBuckets.entries()) {
      if (!tabIds.length) continue;
      const groupMeta = groupsById.get(oldGroupId);
      try {
        const newGroupId = await chrome.tabs.group({
          createProperties: { windowId: winId },
          tabIds,
        });
        if (groupMeta) {
          await chrome.tabGroups.update(newGroupId, {
            title: groupMeta.title || '',
            color: groupMeta.color || 'grey',
            collapsed: Boolean(groupMeta.collapsed),
          });
        }
      } catch {
        // Ignore group errors
      }
    }
  }

  await syncLiveGroupCacheNow();
  await refreshBadge();
  return { ok: true, restoredTabsCount };
}

async function runGroupOperation(op, windowId = null) {
  const settings = await getSettings();
  const { tabs, groups } = await getScopedTabsAndGroups(settings, windowId);

  if (op === 'ungroup') {
    const groupedTabIds = tabs.filter((t) => !t.pinned && t.groupId !== -1).map((t) => t.id);
    if (!groupedTabIds.length) return { ok: true, affected: 0 };
    const snapshot = buildSnapshotPayload(tabs, groups, 'ungroup', `Ungrouped ${groupedTabIds.length} tabs`);
    await pushUndoSnapshot(snapshot);
    suppressGroupHistory(groups.map((g) => g.id));
    for (const g of groups) {
      const members = tabs.filter((t) => t.groupId === g.id && !t.pinned);
      if (members.length) {
        await recordGroupHistoryEntry({
          title: g.title || 'Untitled Group',
          color: g.color || 'grey',
          action: 'ungrouped',
          tabs: members,
        });
      }
    }
    await chrome.tabs.ungroup(groupedTabIds);
    await syncLiveGroupCacheNow();
    await refreshBadge();
    return { ok: true, affected: groupedTabIds.length, snapshot };
  }

  if (op === 'collapse' || op === 'expand') {
    if (!groups.length) return { ok: true, affected: 0 };
    const collapsed = op === 'collapse';
    for (const g of groups) {
      await chrome.tabGroups.update(g.id, { collapsed });
    }
    return { ok: true, affected: groups.length };
  }

  if (op === 'sort') {
    if (!groups.length) return { ok: true, affected: 0 };
    const snapshot = buildSnapshotPayload(tabs, groups, 'sort', `Sorted tabs inside ${groups.length} groups`);
    await pushUndoSnapshot(snapshot);
    suppressGroupHistory(groups.map((g) => g.id));
    for (const g of groups) {
      const memberTabs = tabs.filter((t) => t.groupId === g.id && !t.pinned);
      if (memberTabs.length < 2) continue;
      const minIndex = Math.min(...memberTabs.map((t) => t.index));
      const sorted = [...memberTabs].sort((a, b) => (a.title || '').localeCompare(b.title || ''));
      const ids = sorted.map((t) => t.id);
      await chrome.tabs.move(ids, { index: minIndex });
      await chrome.tabs.group({ groupId: g.id, tabIds: ids });
    }
    return { ok: true, affected: groups.length, snapshot };
  }

  return { ok: false, error: 'Unknown group operation' };
}

async function getStaleTabs(settings, windowId = null) {
  const { tabs } = await getScopedTabsAndGroups(settings, windowId);
  const thresholdMs = Math.max(1, Number(settings.staleThresholdHours || 72)) * 3600 * 1000;
  const now = Date.now();
  return tabs.filter((t) => {
    if (t.pinned || t.active || t.audible) return false;
    if (!t.lastAccessed) return false;
    return now - t.lastAccessed >= thresholdMs;
  });
}

async function sweepStaleTabs(action = 'archive', tabIds = null, windowId = null) {
  const settings = await getSettings();
  const { tabs, groups } = await getScopedTabsAndGroups(settings, windowId);
  const stale = await getStaleTabs(settings, windowId);
  const targetSet = tabIds ? new Set(tabIds) : new Set(stale.map((t) => t.id));
  const targets = stale.filter((t) => targetSet.has(t.id));
  if (!targets.length) return { ok: true, affected: 0 };

  const isClose = action === 'close';
  const snapshot = buildSnapshotPayload(
    tabs,
    groups,
    isClose ? 'closeStale' : 'archiveStale',
    `${isClose ? 'Closed' : 'Archived'} ${targets.length} stale tab${targets.length === 1 ? '' : 's'}`,
  );
  if (isClose) {
    snapshot.closedTabIds = targets.map((t) => t.id);
  }
  await pushUndoSnapshot(snapshot);
  suppressGroupHistory(groups.map((g) => g.id));

  if (action === 'close') {
    await chrome.tabs.remove(targets.map((t) => t.id));
  } else {
    const byWin = new Map();
    for (const t of targets) {
      if (!byWin.has(t.windowId)) byWin.set(t.windowId, []);
      byWin.get(t.windowId).push(t.id);
    }
    for (const [winId, ids] of byWin.entries()) {
      const existingArchive = groups.find((g) => g.windowId === winId && (g.title || '').toLowerCase() === 'stale');
      let groupId = existingArchive?.id;
      if (groupId != null) {
        await chrome.tabs.group({ groupId, tabIds: ids });
      } else {
        groupId = await chrome.tabs.group({ createProperties: { windowId: winId }, tabIds: ids });
      }
      await chrome.tabGroups.update(groupId, { title: 'Stale', color: 'grey', collapsed: true });
    }
  }

  await refreshBadge();
  return { ok: true, affected: targets.length, snapshot };
}

async function refreshBadge() {
  try {
    const settings = await getSettings();
    if (settings.showBadge === 'none') {
      await chrome.action.setBadgeText({ text: '' });
      return;
    }
    const { tabs } = await getScopedTabsAndGroups(settings);
    let count = 0;
    if (settings.showBadge === 'ungrouped') {
      count = tabs.filter((t) => !t.pinned && (t.groupId == null || t.groupId === -1)).length;
    } else {
      count = planDuplicates(tabs, settings).totalClosable;
    }
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
    await chrome.action.setBadgeBackgroundColor({ color: settings.showBadge === 'ungrouped' ? '#4c6ef5' : '#e03131' });
  } catch {
    // Badge updates can fail quietly if no focused window exists
  }
}

async function syncAutoTidyAlarm() {
  const settings = await getSettings();
  await chrome.alarms.clear(AUTO_TIDY_ALARM);
  if (settings.autoTidyMode === 'interval') {
    const period = Math.max(5, Number(settings.autoTidyIntervalMinutes || 15));
    await chrome.alarms.create(AUTO_TIDY_ALARM, { periodInMinutes: period });
  }
}

function buildActiveGroups(tabs, groups, classifications) {
  return groups
    .map((g) => {
      const sourceCounts = { ai: 0, custom: 0, local: 0 };
      const memberTabs = tabs
        .filter((t) => t.groupId === g.id && !t.pinned)
        .sort((a, b) => (a.index || 0) - (b.index || 0))
        .map((t) => {
          const cls = classifications.get(t.id);
          const source = cls?.source === 'ai' ? 'ai' : cls?.source === 'custom' ? 'custom' : 'local';
          sourceCounts[source] = (sourceCounts[source] || 0) + 1;
          return { ...t, _clsSource: source };
        });

      return {
        id: g.id,
        title: g.title || 'Untitled Group',
        color: g.color || 'grey',
        existingGroup: g,
        sourceCounts,
        tabs: memberTabs,
      };
    })
    .filter((g) => g.tabs.length > 0);
}

async function getPopupState(windowId = null) {
  const settings = await getSettings();
  const { tabs, groups } = await getScopedTabsAndGroups(settings, windowId);
  const { classifications } = await classifyTabsHybrid(tabs, settings, false);
  const tidyPlan = planTidy(tabs, groups, classifications, settings);
  const activeGroups = buildActiveGroups(tabs, groups, classifications);
  const dedupePlan = planDuplicates(tabs, settings);
  const staleTabs = await getStaleTabs(settings, windowId);
  const undoStack = await getUndoStack();
  const sessions = await getSavedSessions();
  const aiTelemetry = await getAiTelemetry();
  const groupHistory = await getGroupHistory();

  return {
    ok: true,
    settings,
    stats: {
      totalTabs: tabs.length,
      totalGroups: groups.length,
      ungroupedTabs: tabs.filter((t) => !t.pinned && t.groupId === -1).length,
      duplicateCount: dedupePlan.totalClosable,
      staleCount: staleTabs.length,
    },
    activeGroups,
    tidyPreview: tidyPlan,
    dedupePreview: dedupePlan,
    staleTabs,
    lastUndo: undoStack[0] || null,
    sessions,
    aiTelemetry,
    groupHistory,
  };
}

async function restoreHistoryGroup(entryId) {
  const history = await getGroupHistory();
  const entry = history.find((h) => h.id === entryId);
  if (!entry || !entry.tabs?.length) {
    return { ok: false, error: 'History group not found.' };
  }

  const win = await chrome.windows.getLastFocused({ populate: false });
  const windowId = win?.id;
  const createdIds = [];

  for (const t of entry.tabs) {
    if (!t.url) continue;
    try {
      const created = await chrome.tabs.create({
        ...(windowId != null ? { windowId } : {}),
        url: t.url,
        active: false,
      });
      createdIds.push(created.id);
    } catch {
      // Skip browser-blocked internal URLs
    }
  }

  if (!createdIds.length) {
    return { ok: false, error: 'No restorable URLs in this group.' };
  }

  const groupId = await chrome.tabs.group({
    ...(windowId != null ? { createProperties: { windowId } } : {}),
    tabIds: createdIds,
  });
  await chrome.tabGroups.update(groupId, {
    title: entry.title || '',
    color: entry.color || 'grey',
    collapsed: false,
  });
  await syncLiveGroupCacheNow();
  await refreshBadge();
  return { ok: true, restoredCount: createdIds.length, title: entry.title };
}

chrome.runtime.onInstalled.addListener(async () => {
  await syncAutoTidyAlarm();
  await syncLiveGroupCacheNow();
  await refreshBadge();
});

chrome.runtime.onStartup.addListener(async () => {
  await syncAutoTidyAlarm();
  await syncLiveGroupCacheNow();
  await refreshBadge();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === AUTO_TIDY_ALARM) {
    await runTidy({ dryRun: false, useAi: false });
  }
});

chrome.tabs.onCreated.addListener(() => {
  scheduleLiveGroupCacheSync();
  refreshBadge();
});
chrome.tabs.onRemoved.addListener(() => {
  scheduleLiveGroupCacheSync();
  refreshBadge();
});
chrome.tabs.onAttached?.addListener?.(() => scheduleLiveGroupCacheSync());
chrome.tabs.onDetached?.addListener?.(() => scheduleLiveGroupCacheSync());
chrome.tabs.onUpdated.addListener(async (_tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === 'complete' || changeInfo.groupId !== undefined) {
    scheduleLiveGroupCacheSync();
  }
  if (changeInfo.url || changeInfo.status === 'complete') {
    refreshBadge();
    const settings = await getSettings();
    if (settings.autoTidyMode === 'onSettled' && changeInfo.status === 'complete') {
      if (settledTimer) clearTimeout(settledTimer);
      settledTimer = setTimeout(() => {
        runTidy({ dryRun: false, useAi: false }).catch(() => {});
      }, 2500);
    }
  }
});

chrome.tabGroups.onCreated?.addListener?.(() => scheduleLiveGroupCacheSync());
chrome.tabGroups.onUpdated?.addListener?.(() => scheduleLiveGroupCacheSync());
chrome.tabGroups.onRemoved?.addListener?.(async (removedGroup) => {
  if (!removedGroup || suppressAutoHistoryGroupIds.has(removedGroup.id)) return;
  try {
    const cache = await getLiveGroupCache();
    const cached = cache[removedGroup.id];
    if (cached && cached.tabs?.length) {
      await recordGroupHistoryEntry({
        title: removedGroup.title || cached.title,
        color: removedGroup.color || cached.color,
        action: 'closed_in_browser',
        tabs: cached.tabs,
      });
    }
    delete cache[removedGroup.id];
    await saveLiveGroupCache(cache);
  } catch {
    // Ignore cleanup errors
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'tidy-tabs') await runTidy({ dryRun: false });
  else if (command === 'close-duplicates') await runDeduplicate({ dryRun: false });
  else if (command === 'ungroup-tabs') await runGroupOperation('ungroup');
  else if (command === 'undo-last-action') {
    const snap = await popUndoSnapshot();
    if (snap) await restoreSnapshot(snap);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case 'GET_POPUP_STATE':
        return getPopupState(message.windowId ?? null);
      case 'RUN_TIDY':
        return runTidy({ dryRun: Boolean(message.dryRun), useAi: message.useAi !== false, windowId: message.windowId ?? null });
      case 'RUN_DEDUPE':
        return runDeduplicate({ dryRun: Boolean(message.dryRun), excludeTabIds: message.excludeTabIds, windowId: message.windowId ?? null });
      case 'UNDO_LAST': {
        const snap = await popUndoSnapshot();
        if (!snap) return { ok: false, error: 'Nothing to undo.' };
        const res = await restoreSnapshot(snap);
        return { ...res, undoneSummary: snap.summary };
      }
      case 'GROUP_OP':
        return runGroupOperation(message.op, message.windowId ?? null);
      case 'SWEEP_STALE':
        return sweepStaleTabs(message.action || 'archive', message.tabIds || null, message.windowId ?? null);
      case 'SAVE_SESSION': {
        const settings = await getSettings();
        const { tabs, groups } = await getScopedTabsAndGroups(settings, message.windowId ?? null);
        const snap = buildSnapshotPayload(tabs, groups, 'session', message.name?.trim() || `Session ${new Date().toLocaleTimeString()}`);
        const sessions = await saveSessionSnapshot(snap);
        return { ok: true, session: snap, sessions };
      }
      case 'RESTORE_SESSION': {
        const sessions = await getSavedSessions();
        const target = sessions.find((s) => s.id === message.sessionId);
        if (!target) return { ok: false, error: 'Session not found.' };
        return restoreSnapshot(target, { openInNewWindow: Boolean(message.openInNewWindow) });
      }
      case 'DELETE_SESSION': {
        const sessions = await deleteSessionSnapshot(message.sessionId);
        return { ok: true, sessions };
      }
      case 'SAVE_SETTINGS': {
        aiResultCache.clear();
        const saved = await saveSettings(message.settings);
        await syncAutoTidyAlarm();
        await refreshBadge();
        return { ok: true, settings: saved };
      }
      case 'GET_SETTINGS': {
        const settings = await getSettings();
        const sessions = await getSavedSessions();
        const aiTelemetry = await getAiTelemetry();
        return { ok: true, settings, sessions, aiTelemetry };
      }
      case 'LIST_AI_MODELS': {
        const aiConfig = message.aiConfig || (await getSettings()).ai;
        const models = await fetchAvailableModels(aiConfig);
        return { ok: true, models };
      }
      case 'TEST_AI_CONNECTION': {
        const aiConfig = message.aiConfig || (await getSettings()).ai;
        const categories = getEffectiveCategories(await getSettings());
        const prompt = buildAiPrompt(
          [{ id: 1, domain: 'github.com', urlHint: 'github.com/openai/whisper', title: 'openai/whisper' }],
          categories,
          false,
        );
        const raw = await invokeAiProvider(prompt, aiConfig);
        return { ok: true, raw };
      }
      case 'FOCUS_TAB': {
        if (message.tabId != null) {
          const tab = await chrome.tabs.update(message.tabId, { active: true });
          if (tab?.windowId != null) {
            await chrome.windows.update(tab.windowId, { focused: true });
          }
        }
        return { ok: true };
      }
      case 'UPDATE_GROUP': {
        if (message.groupId != null) {
          const patch = {};
          if (message.title !== undefined) patch.title = String(message.title);
          if (message.color !== undefined) patch.color = String(message.color);
          if (message.collapsed !== undefined) patch.collapsed = Boolean(message.collapsed);
          await chrome.tabGroups.update(message.groupId, patch);
        }
        return { ok: true };
      }
      case 'CLOSE_GROUP_TABS': {
        const ids = Array.isArray(message.tabIds) ? message.tabIds.filter((id) => id != null) : [];
        const [tabs, groups] = await Promise.all([
          chrome.tabs.query({}),
          chrome.tabGroups.query({}),
        ]);
        const targetSet = new Set(ids);
        let removable = tabs.filter((t) => targetSet.has(t.id) && !t.pinned);
        if (!removable.length && message.groupId != null) {
          removable = tabs.filter((t) => t.groupId === message.groupId && !t.pinned);
        }
        if (!removable.length) return { ok: true, closedCount: 0 };

        const affectedGroupIds = [...new Set(removable.map((t) => t.groupId).filter((id) => id != null && id !== -1))];
        suppressGroupHistory(affectedGroupIds);
        const targetGrp = groups.find((g) => g.id === (message.groupId ?? affectedGroupIds[0]));
        await recordGroupHistoryEntry({
          title: message.title || targetGrp?.title || 'Untitled Group',
          color: targetGrp?.color || 'grey',
          action: 'closed',
          tabs: removable,
        });
        const snapshot = buildSnapshotPayload(
          tabs,
          groups,
          'closeGroup',
          `Closed ${removable.length} tabs in "${message.title || 'group'}"`,
        );
        snapshot.closedTabIds = removable.map((t) => t.id);
        await pushUndoSnapshot(snapshot);
        suppressGroupHistory(groups.map((g) => g.id));

        let closedCount = 0;
        try {
          await chrome.tabs.remove(removable.map((t) => t.id));
          closedCount = removable.length;
        } catch {
          for (const t of removable) {
            try {
              await chrome.tabs.remove(t.id);
              closedCount += 1;
            } catch {
              // Skip tab already closed concurrently
            }
          }
        }
        await syncLiveGroupCacheNow();
        await refreshBadge();
        return { ok: true, closedCount, snapshot };
      }
      case 'RESTORE_HISTORY_GROUP':
        return restoreHistoryGroup(message.entryId);
      case 'OPEN_SINGLE_HISTORY_TAB': {
        if (!message.url) return { ok: false, error: 'Missing URL' };
        const tab = await chrome.tabs.create({ url: message.url, active: true });
        return { ok: true, tabId: tab.id };
      }
      case 'DELETE_HISTORY_ENTRY': {
        const groupHistory = await deleteGroupHistoryEntry(message.entryId);
        return { ok: true, groupHistory };
      }
      case 'CLEAR_GROUP_HISTORY': {
        const groupHistory = await clearGroupHistory();
        return { ok: true, groupHistory };
      }
      default:
        return { ok: false, error: 'Unsupported message type' };
    }
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
  return true;
});
