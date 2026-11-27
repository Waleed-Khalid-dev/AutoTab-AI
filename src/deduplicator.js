const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'igsh',
  '_hsenc',
  '_hsmi',
  'mkt_tok',
  'yclid',
  'si',
  'spm',
  'ref_src',
]);

/**
 * Canonicalize a URL according to duplicate matching mode.
 * @param {string} rawUrl
 * @param {'ignoreHash'|'strict'|'stripTracking'} mode
 */
export function canonicalizeUrl(rawUrl, mode = 'ignoreHash') {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (mode === 'strict') return trimmed;

  try {
    const u = new URL(trimmed);
    u.hash = '';
    if (mode === 'stripTracking') {
      const kept = [];
      for (const [k, v] of u.searchParams.entries()) {
        const lower = k.toLowerCase();
        if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) continue;
        kept.push([k, v]);
      }
      kept.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
      u.search = '';
      for (const [k, v] of kept) {
        u.searchParams.append(k, v);
      }
      if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
        u.pathname = u.pathname.slice(0, -1);
      }
    }
    return u.toString();
  } catch {
    if (mode === 'ignoreHash' || mode === 'stripTracking') {
      const hashIdx = trimmed.indexOf('#');
      return hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
    }
    return trimmed;
  }
}

function compareKeeper(a, b, keepRule = 'activeOrRecentOrLeftmost') {
  // Pinned and active tabs always outrank plain background tabs
  if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
  if (keepRule !== 'leftmost') {
    if (Boolean(a.active) !== Boolean(b.active)) return a.active ? -1 : 1;
    const aRecent = Number(a.lastAccessed || 0);
    const bRecent = Number(b.lastAccessed || 0);
    if (aRecent !== bRecent) return bRecent - aRecent;
  }
  const aGrouped = a.groupId != null && a.groupId !== -1;
  const bGrouped = b.groupId != null && b.groupId !== -1;
  if (aGrouped !== bGrouped) return aGrouped ? -1 : 1;
  return Number(a.index || 0) - Number(b.index || 0);
}

/**
 * Plan which duplicate tabs to keep and which to close without mutating browser state.
 * @param {Array} tabs
 * @param {object} settings
 */
export function planDuplicates(tabs = [], settings = {}) {
  const mode = settings.duplicateMatchMode || 'ignoreHash';
  const keepRule = settings.duplicateKeepRule || 'activeOrRecentOrLeftmost';
  const protectPinned = settings.protectPinnedDuplicates !== false;
  const protectAudible = settings.protectAudibleDuplicates !== false;
  const acrossAllWindows = settings.scope === 'allWindows';

  const buckets = new Map();
  for (const tab of tabs) {
    const rawUrl = tab.url || tab.pendingUrl || '';
    const keyUrl = canonicalizeUrl(rawUrl, mode);
    if (!keyUrl) continue;
    // Skip empty blank/newtab pages unless exact duplicates? Actually keeping New Tabs or ignoring chrome://newtab is safer:
    if (!settings.dedupeNewTabs && (keyUrl === 'chrome://newtab/' || keyUrl === 'brave://newtab/' || keyUrl === 'about:blank')) {
      continue;
    }
    const bucketKey = acrossAllWindows ? keyUrl : `${tab.windowId ?? 0}::${keyUrl}`;
    if (!buckets.has(bucketKey)) buckets.set(bucketKey, []);
    buckets.get(bucketKey).push(tab);
  }

  const duplicateGroups = [];
  const closeTabs = [];
  const keepTabs = [];

  for (const [key, group] of buckets.entries()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => compareKeeper(a, b, keepRule));
    const keeper = sorted[0];
    const closable = [];
    const protectedKeepers = [keeper];

    for (let i = 1; i < sorted.length; i++) {
      const candidate = sorted[i];
      if ((protectPinned && candidate.pinned) || (protectAudible && candidate.audible)) {
        protectedKeepers.push(candidate);
      } else {
        closable.push(candidate);
      }
    }

    if (closable.length === 0) continue;

    keepTabs.push(...protectedKeepers);
    closeTabs.push(...closable);
    duplicateGroups.push({
      canonicalUrl: key.includes('::') ? key.split('::').slice(1).join('::') : key,
      keeper,
      protectedKeepers,
      duplicates: closable,
    });
  }

  return {
    duplicateGroups,
    closeTabIds: closeTabs.map((t) => t.id),
    closeTabs,
    keepTabs,
    totalClosable: closeTabs.length,
  };
}
