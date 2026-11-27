const SYSTEM_URL_RE = /^(chrome|brave|edge|about|devtools|view-source|chrome-extension|moz-extension):/i;
const AVG_TAB_RAM_MB = 120;

export function extractTabHostname(url = '') {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

export function isProtectedDomain(url, whitelistDomains = []) {
  const host = extractTabHostname(url);
  if (!host || !Array.isArray(whitelistDomains) || !whitelistDomains.length) return false;
  return whitelistDomains.some((raw) => {
    const pattern = String(raw || '').trim().toLowerCase().replace(/^\*\.|^www\./, '');
    if (!pattern) return false;
    return host === pattern || host.endsWith(`.${pattern}`);
  });
}

export function getEffectiveLastAccessed(tab, fallbackMap = {}) {
  const nativeTs = Number(tab?.lastAccessed || 0);
  const fallbackTs = Number(fallbackMap?.[String(tab?.id)] || 0);
  return Math.max(nativeTs, fallbackTs);
}

export function isTabDiscardEligible(tab, memoryCfg = {}) {
  if (!tab || tab.id == null) return false;
  if (tab.active || tab.discarded) return false;
  if (memoryCfg.protectPinned !== false && tab.pinned) return false;
  if (memoryCfg.protectAudible !== false && tab.audible) return false;
  const url = tab.url || tab.pendingUrl || '';
  if (!url || SYSTEM_URL_RE.test(url)) return false;
  if (isProtectedDomain(url, memoryCfg.whitelistDomains)) return false;
  return true;
}

export function planMemorySleep(tabs = [], now = Date.now(), settings = {}, fallbackMap = {}, options = {}) {
  const memoryCfg = settings.memorySaver || {};
  const thresholdMs = Math.max(1, Number(options.idleMinutes ?? memoryCfg.idleMinutes ?? 30)) * 60 * 1000;
  const forceAllInactive = Boolean(options.forceAllInactive);
  const targetGroupId = options.groupId ?? null;
  const explicitIds = Array.isArray(options.tabIds) ? new Set(options.tabIds) : null;

  let sleepingCount = 0;
  let awakeCount = 0;
  let protectedCount = 0;
  const sleepTabIds = [];

  for (const tab of tabs) {
    if (tab.discarded) {
      sleepingCount += 1;
      continue;
    }
    awakeCount += 1;

    if (explicitIds && !explicitIds.has(tab.id)) continue;
    if (targetGroupId != null && tab.groupId !== targetGroupId) continue;

    if (!isTabDiscardEligible(tab, memoryCfg)) {
      protectedCount += 1;
      continue;
    }

    if (forceAllInactive || explicitIds || targetGroupId != null) {
      sleepTabIds.push(tab.id);
      continue;
    }

    const lastSeen = getEffectiveLastAccessed(tab, fallbackMap);
    if (lastSeen > 0 && now - lastSeen >= thresholdMs) {
      sleepTabIds.push(tab.id);
    }
  }

  return {
    sleepTabIds,
    sleepingCount,
    awakeCount,
    protectedCount,
    estimatedSavedMb: sleepingCount * AVG_TAB_RAM_MB,
  };
}

export function getTabsOlderThan(tabs = [], now = Date.now(), thresholdMinutes = 1440, fallbackMap = {}, settings = {}) {
  const memoryCfg = settings.memorySaver || {};
  const thresholdMs = Math.max(1, Number(thresholdMinutes || 1440)) * 60 * 1000;
  const matched = [];

  for (const tab of tabs) {
    if (tab.active || tab.pinned || tab.audible) continue;
    const url = tab.url || tab.pendingUrl || '';
    if (!url || SYSTEM_URL_RE.test(url)) continue;
    const lastSeen = getEffectiveLastAccessed(tab, fallbackMap);
    if (!lastSeen || now - lastSeen < thresholdMs) continue;
    matched.push({
      ...tab,
      _idleMs: now - lastSeen,
      _lastAccessedResolved: lastSeen,
      _whitelisted: isProtectedDomain(url, memoryCfg.whitelistDomains),
    });
  }

  matched.sort((a, b) => b._idleMs - a._idleMs);
  return matched;
}
