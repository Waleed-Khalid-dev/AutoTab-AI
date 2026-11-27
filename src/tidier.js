import { getEffectiveCategories, parseTabUrl } from './classifier.js';

const SYSTEM_PROTOCOLS = new Set(['chrome:', 'brave:', 'edge:', 'chrome-extension:', 'about:', 'devtools:']);

function isSystemTab(tab) {
  const url = tab?.url || tab?.pendingUrl || '';
  const { protocol } = parseTabUrl(url);
  return SYSTEM_PROTOCOLS.has(protocol);
}

function sortTabsList(tabs, sortMode) {
  if (sortMode === 'domain') {
    return [...tabs].sort((a, b) => {
      const hostA = parseTabUrl(a.url || a.pendingUrl || '').hostname;
      const hostB = parseTabUrl(b.url || b.pendingUrl || '').hostname;
      if (hostA !== hostB) return hostA.localeCompare(hostB);
      return (a.title || '').localeCompare(b.title || '');
    });
  }
  if (sortMode === 'title') {
    return [...tabs].sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  }
  return [...tabs].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

/**
 * Build a pure execution plan for grouping tabs into named, color-coded groups.
 * Returns per-window plans so multi-window and single-window modes use the exact same pipeline.
 *
 * @param {Array} tabs
 * @param {Array} existingGroups
 * @param {Map<number, { categoryId: string, categoryName: string, color: string, confidence: number, matchedBy: string }>} classifications
 * @param {object} settings
 */
export function planTidy(tabs = [], existingGroups = [], classifications = new Map(), settings = {}) {
  const minGroupSize = settings.groupSingleTabs ? 1 : Math.max(1, Number(settings.minGroupSize || 2));
  const skipSystemTabs = settings.skipSystemTabs !== false;
  const preserveCustomGroups = settings.preserveCustomGroups !== false;
  const regroupAll = Boolean(settings.regroupAll);
  const leftoverMode = settings.leftoverMode || 'ungrouped'; // 'ungrouped' | 'groupOther'
  const sortMode = settings.sortTabsInGroup || 'none';
  const collapseOnTidy = Boolean(settings.collapseAfterTidy);

  const effectiveCategories = getEffectiveCategories(settings);
  const knownCategoryNames = new Set(effectiveCategories.map((c) => c.name.toLowerCase()));
  if (Array.isArray(settings.customRules)) {
    for (const r of settings.customRules) {
      if (r.customGroupName) knownCategoryNames.add(r.customGroupName.trim().toLowerCase());
    }
  }

  // Partition tabs & groups by windowId
  const tabsByWindow = new Map();
  for (const tab of tabs) {
    const winId = tab.windowId ?? 0;
    if (!tabsByWindow.has(winId)) tabsByWindow.set(winId, []);
    tabsByWindow.get(winId).push(tab);
  }

  const groupsByWindow = new Map();
  for (const grp of existingGroups) {
    const winId = grp.windowId ?? 0;
    if (!groupsByWindow.has(winId)) groupsByWindow.set(winId, []);
    groupsByWindow.get(winId).push(grp);
  }

  const windowPlans = [];
  let totalGroupedTabs = 0;
  let totalGroupsCount = 0;

  for (const [windowId, winTabs] of tabsByWindow.entries()) {
    const winGroups = groupsByWindow.get(windowId) || [];
    const groupById = new Map(winGroups.map((g) => [g.id, g]));
    const groupByTitleLower = new Map();
    for (const g of winGroups) {
      const titleLower = (g.title || '').trim().toLowerCase();
      if (titleLower && !groupByTitleLower.has(titleLower)) {
        groupByTitleLower.set(titleLower, g);
      }
    }

    const buckets = new Map();
    const skippedTabs = [];

    for (const tab of winTabs) {
      if (tab.pinned) {
        skippedTabs.push({ tab, reason: 'pinned' });
        continue;
      }
      if (skipSystemTabs && isSystemTab(tab)) {
        skippedTabs.push({ tab, reason: 'system' });
        continue;
      }

      // Respect manually created non-category groups unless regroupAll is active
      if (!regroupAll && preserveCustomGroups && tab.groupId != null && tab.groupId !== -1) {
        const currentGroup = groupById.get(tab.groupId);
        const currentTitle = (currentGroup?.title || '').trim().toLowerCase();
        if (currentGroup && currentTitle && !knownCategoryNames.has(currentTitle)) {
          skippedTabs.push({ tab, reason: 'customGroup' });
          continue;
        }
      }

      const cls = classifications.get(tab.id) || {
        categoryId: 'other',
        categoryName: 'Other',
        color: 'grey',
        confidence: 0,
        matchedBy: 'fallback:other',
      };

      const source = cls.matchedBy?.startsWith('ai:')
        ? 'ai'
        : cls.matchedBy?.startsWith('custom:')
          ? 'custom'
          : 'local';

      const bucketKey = cls.categoryName.toLowerCase();
      if (!buckets.has(bucketKey)) {
        buckets.set(bucketKey, {
          categoryId: cls.categoryId,
          title: cls.categoryName,
          color: cls.color,
          existingGroup: groupByTitleLower.get(bucketKey) || null,
          sourceCounts: { ai: 0, custom: 0, local: 0 },
          tabs: [],
        });
      }
      const bucketRef = buckets.get(bucketKey);
      bucketRef.sourceCounts[source] = (bucketRef.sourceCounts[source] || 0) + 1;
      bucketRef.tabs.push({ ...tab, _clsSource: source, _matchedBy: cls.matchedBy });
    }

    const groupsToApply = [];
    const leftoverTabs = [];
    const otherKey = (effectiveCategories.find((c) => c.id === 'other')?.name || 'Other').toLowerCase();

    for (const [key, bucket] of buckets.entries()) {
      if (key === otherKey) {
        leftoverTabs.push(...bucket.tabs);
        continue;
      }
      const effectiveSize = bucket.tabs.length;
      // If a matching Chrome group already exists, keep merging even a single tab into it
      if (effectiveSize >= minGroupSize || bucket.existingGroup) {
        groupsToApply.push({
          ...bucket,
          tabs: sortTabsList(bucket.tabs, sortMode),
          collapsed: collapseOnTidy,
        });
      } else {
        leftoverTabs.push(...bucket.tabs);
      }
    }

    const ungroupTabIds = [];
    if (leftoverTabs.length > 0) {
      const existingOther = groupByTitleLower.get(otherKey) || null;
      const shouldGroupOther =
        leftoverMode === 'groupOther' && (leftoverTabs.length >= minGroupSize || existingOther || settings.groupSingleTabs);
      if (shouldGroupOther) {
        const otherCat = effectiveCategories.find((c) => c.id === 'other');
        groupsToApply.push({
          categoryId: 'other',
          title: otherCat?.name || 'Other',
          color: otherCat?.color || 'grey',
          existingGroup: existingOther,
          tabs: sortTabsList(leftoverTabs, sortMode),
          collapsed: collapseOnTidy,
        });
      } else if (regroupAll) {
        for (const t of leftoverTabs) {
          if (t.groupId != null && t.groupId !== -1) ungroupTabIds.push(t.id);
        }
      }
    }

    // Sort groups cleanly: existing/named order by tab count descending then alphabetical
    groupsToApply.sort((a, b) => {
      if (a.categoryId === 'other') return 1;
      if (b.categoryId === 'other') return -1;
      if (b.tabs.length !== a.tabs.length) return b.tabs.length - a.tabs.length;
      return a.title.localeCompare(b.title);
    });

    totalGroupsCount += groupsToApply.length;
    for (const g of groupsToApply) totalGroupedTabs += g.tabs.length;

    windowPlans.push({
      windowId,
      groups: groupsToApply,
      ungroupTabIds,
      leftoverTabs,
      skippedTabs,
    });
  }

  return {
    windowPlans,
    totalGroupsCount,
    totalGroupedTabs,
  };
}

/**
 * Capture a serializable snapshot of tabs & tab groups across the given windows
 * so Undo or Session Snapshots can restore exact tab layout, group metadata, or closed tabs.
 */
export function buildSnapshotPayload(tabs = [], groups = [], actionType = 'manual', summary = '') {
  const groupMap = new Map();
  for (const g of groups) {
    groupMap.set(g.id, {
      id: g.id,
      windowId: g.windowId,
      title: g.title || '',
      color: g.color || 'grey',
      collapsed: Boolean(g.collapsed),
    });
  }

  const serializedTabs = [...tabs]
    .sort((a, b) => (a.windowId - b.windowId) || (a.index - b.index))
    .map((t) => ({
      id: t.id,
      windowId: t.windowId,
      index: t.index,
      url: t.url || t.pendingUrl || '',
      title: t.title || '',
      pinned: Boolean(t.pinned),
      active: Boolean(t.active),
      groupId: t.groupId ?? -1,
    }));

  return {
    id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    actionType,
    summary,
    groups: [...groupMap.values()],
    tabs: serializedTabs,
  };
}
