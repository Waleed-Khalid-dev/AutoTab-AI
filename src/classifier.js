import { DEFAULT_CATEGORIES, TAB_GROUP_COLORS } from './categories.js';

/**
 * Safely parse a tab URL into protocol, hostname, pathname, and searchable lowercase strings.
 * @param {string} rawUrl
 */
export function parseTabUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { protocol: '', hostname: '', pathname: '', search: '', hash: '', hrefLower: '', hostAndPath: '' };
  }
  const trimmed = rawUrl.trim();
  const target = trimmed.startsWith('view-source:') ? trimmed.slice('view-source:'.length) : trimmed;
  try {
    const parsed = new URL(target);
    const hostname = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    return {
      protocol: parsed.protocol.toLowerCase(),
      hostname,
      pathname,
      search: parsed.search,
      hash: parsed.hash,
      hrefLower: target.toLowerCase(),
      hostAndPath: `${hostname}${pathname}`,
    };
  } catch {
    return {
      protocol: '',
      hostname: '',
      pathname: '',
      search: '',
      hash: '',
      hrefLower: trimmed.toLowerCase(),
      hostAndPath: trimmed.toLowerCase(),
    };
  }
}

/**
 * Resolve effective category definitions by merging DEFAULT_CATEGORIES with user preferences.
 * @param {object} settings
 */
export function getEffectiveCategories(settings = {}) {
  const prefs = settings.categoryPrefs || {};
  return DEFAULT_CATEGORIES.map((cat) => {
    const override = prefs[cat.id];
    const color = override && TAB_GROUP_COLORS.includes(override.color) ? override.color : cat.color;
    return {
      ...cat,
      name: override?.name?.trim() || cat.name,
      color,
      enabled: override?.enabled ?? cat.enabled,
    };
  });
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Match a hostname/hostAndPath against a domain pattern.
 * Returns a positive specificity score on match, or 0 if no match.
 */
export function matchDomainPattern(hostname, hostAndPath, patternRaw) {
  if (!hostname || !patternRaw) return 0;
  const pattern = patternRaw.toLowerCase().trim();
  if (!pattern) return 0;

  // Host + path pattern (e.g., "atlassian.net/wiki", "google.com/maps")
  if (pattern.includes('/')) {
    const slashIdx = pattern.indexOf('/');
    const patHost = pattern.slice(0, slashIdx);
    const patPath = pattern.slice(slashIdx);
    const hostMatches = hostname === patHost || hostname.endsWith(`.${patHost}`);
    if (hostMatches && hostAndPath.includes(pattern)) {
      return 120 + pattern.length;
    }
    return 0;
  }

  // Label-prefix pattern ending with dot (e.g., "webmail.", "forum.", "edu.")
  if (pattern.endsWith('.')) {
    const label = pattern.slice(0, -1);
    const segments = hostname.split('.');
    if (segments.includes(label)) {
      return 60 + label.length;
    }
    return 0;
  }

  // Exact hostname or subdomain suffix
  if (hostname === pattern) {
    return 95 + pattern.length;
  }
  if (hostname.endsWith(`.${pattern}`)) {
    return 80 + pattern.length;
  }
  return 0;
}

/**
 * Match a single user-defined custom rule against parsed URL + title.
 */
function matchesCustomRule(rule, parsed, titleLower) {
  if (!rule || rule.enabled === false || !rule.pattern) return false;
  const pattern = String(rule.pattern).trim();
  if (!pattern) return false;
  const patLower = pattern.toLowerCase();

  switch (rule.matchType || 'domain') {
    case 'domain':
      return matchDomainPattern(parsed.hostname, parsed.hostAndPath, patLower) > 0;
    case 'url':
      return parsed.hrefLower.includes(patLower);
    case 'title':
      return titleLower.includes(patLower);
    case 'regex':
      try {
        const re = new RegExp(pattern, 'i');
        return re.test(parsed.hrefLower) || re.test(titleLower);
      } catch {
        return false;
      }
    default:
      return false;
  }
}

function getCategoryMap(categories) {
  const map = new Map();
  for (const cat of categories) {
    map.set(cat.id, cat);
  }
  return map;
}

/**
 * Score a built-in category against parsed tab URL and title.
 */
function scoreBuiltInCategory(cat, parsed, titleLower) {
  if (!cat.enabled || cat.id === 'other') return { score: 0, matchedBy: null };

  // Protocol check (browser internals, local files)
  if (cat.protocols?.length && parsed.protocol && cat.protocols.includes(parsed.protocol)) {
    return { score: 150, matchedBy: `protocol:${parsed.protocol}` };
  }

  // Academic TLD boost for research (.edu, .ac.uk, etc.)
  if (cat.id === 'research' && parsed.hostname) {
    const parts = parsed.hostname.split('.');
    if (parts[parts.length - 1] === 'edu' || (parts.length >= 3 && parts[parts.length - 2] === 'ac')) {
      return { score: 86, matchedBy: 'tld:academic' };
    }
  }

  // Domain match (highest specificity wins)
  let bestDomainScore = 0;
  let bestDomainPattern = null;
  if (cat.domains?.length && parsed.hostname) {
    for (const dom of cat.domains) {
      const s = matchDomainPattern(parsed.hostname, parsed.hostAndPath, dom);
      if (s > bestDomainScore) {
        bestDomainScore = s;
        bestDomainPattern = dom;
      }
    }
  }
  if (bestDomainScore > 0) {
    return { score: bestDomainScore, matchedBy: `domain:${bestDomainPattern}` };
  }

  // Path & title keyword signals when domain didn't match directly
  let heuristicScore = 0;
  let heuristicReason = null;

  if (cat.pathPatterns?.length && parsed.hrefLower) {
    for (const pat of cat.pathPatterns) {
      try {
        if (new RegExp(pat, 'i').test(parsed.pathname + parsed.search)) {
          heuristicScore += 32;
          heuristicReason = heuristicReason || `path:${pat}`;
          break;
        }
      } catch {
        if (parsed.hrefLower.includes(pat.toLowerCase())) {
          heuristicScore += 30;
          heuristicReason = heuristicReason || `path:${pat}`;
          break;
        }
      }
    }
  }

  if (cat.titleKeywords?.length && titleLower) {
    let kwHits = 0;
    for (const kw of cat.titleKeywords) {
      const kwLower = kw.toLowerCase();
      const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(kwLower)}($|[^a-z0-9])`, 'i');
      if (re.test(titleLower)) {
        kwHits += 1;
        heuristicReason = heuristicReason || `title:${kw}`;
      }
    }
    if (kwHits > 0) {
      heuristicScore += Math.min(kwHits * 22, 48);
    }
  }

  return { score: heuristicScore, matchedBy: heuristicReason };
}

/**
 * Classify a single tab locally using custom rules first, then built-in taxonomy.
 * @param {{ id?: number, url?: string, pendingUrl?: string, title?: string }} tab
 * @param {object} settings
 * @returns {{ categoryId: string, categoryName: string, color: string, confidence: number, matchedBy: string }}
 */
export function classifyTabLocal(tab, settings = {}) {
  const url = tab?.url || tab?.pendingUrl || '';
  const title = tab?.title || '';
  const parsed = parseTabUrl(url);
  const titleLower = title.toLowerCase();
  const categories = getEffectiveCategories(settings);
  const catMap = getCategoryMap(categories);
  const otherCat = catMap.get('other') || { id: 'other', name: 'Other', color: 'grey', enabled: true };

  // 1. User Custom Rules (highest priority)
  const customRules = Array.isArray(settings.customRules) ? settings.customRules : [];
  for (const rule of customRules) {
    if (matchesCustomRule(rule, parsed, titleLower)) {
      const targetCat = rule.categoryId ? catMap.get(rule.categoryId) : null;
      const customName = rule.customGroupName?.trim() || targetCat?.name || 'Custom';
      const customColor = TAB_GROUP_COLORS.includes(rule.color)
        ? rule.color
        : targetCat?.color || 'blue';
      return {
        categoryId: rule.categoryId || `custom:${customName.toLowerCase()}`,
        categoryName: customName,
        color: customColor,
        confidence: 1.0,
        matchedBy: `custom:${rule.pattern}`,
      };
    }
  }

  // 2. Built-in Taxonomy Scoring
  let winner = null;
  let bestScore = 0;
  let bestReason = '';

  for (const cat of categories) {
    const { score, matchedBy } = scoreBuiltInCategory(cat, parsed, titleLower);
    if (score > bestScore) {
      bestScore = score;
      winner = cat;
      bestReason = matchedBy;
    }
  }

  if (winner && bestScore >= 22) {
    const confidence = bestScore >= 80 ? 0.95 : bestScore >= 45 ? 0.78 : 0.55;
    return {
      categoryId: winner.id,
      categoryName: winner.name,
      color: winner.color,
      confidence,
      matchedBy: bestReason,
    };
  }

  return {
    categoryId: otherCat.id,
    categoryName: otherCat.name,
    color: otherCat.color,
    confidence: 0,
    matchedBy: 'fallback:other',
  };
}

/**
 * Redact a tab into minimal privacy-safe metadata before sending to an external or local AI model.
 */
export function redactTabForAI(tab, stripQueryParams = true) {
  const rawUrl = tab?.url || tab?.pendingUrl || '';
  const parsed = parseTabUrl(rawUrl);
  let safeUrl = rawUrl;
  if (stripQueryParams && parsed.hostname) {
    const pathParts = parsed.pathname.split('/').filter(Boolean).slice(0, 3);
    safeUrl = `${parsed.hostname}/${pathParts.join('/')}`;
  } else if (stripQueryParams && parsed.protocol) {
    safeUrl = `${parsed.protocol}//${parsed.hostname}`;
  }
  return {
    id: tab.id,
    domain: parsed.hostname || parsed.protocol || 'unknown',
    urlHint: safeUrl.slice(0, 140),
    title: (tab.title || '').slice(0, 120),
  };
}
