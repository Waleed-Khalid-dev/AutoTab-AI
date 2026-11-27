import test from 'node:test';
import assert from 'node:assert/strict';
import { getTabsOlderThan, isProtectedDomain, isTabDiscardEligible, planMemorySleep } from '../src/memory_manager.js';

test('isProtectedDomain matches exact domains and subdomains', () => {
  const wl = ['web.whatsapp.com', 'mail.google.com', 'slack.com'];
  assert.equal(isProtectedDomain('https://web.whatsapp.com/', wl), true);
  assert.equal(isProtectedDomain('https://app.slack.com/client/123', wl), true);
  assert.equal(isProtectedDomain('https://www.youtube.com/watch?v=1', wl), false);
});

test('isTabDiscardEligible skips active, pinned, audible, system, discarded, and whitelisted tabs', () => {
  const cfg = {
    protectPinned: true,
    protectAudible: true,
    whitelistDomains: ['mail.google.com'],
  };
  assert.equal(isTabDiscardEligible({ id: 1, active: true, url: 'https://a.com' }, cfg), false);
  assert.equal(isTabDiscardEligible({ id: 2, pinned: true, url: 'https://a.com' }, cfg), false);
  assert.equal(isTabDiscardEligible({ id: 3, audible: true, url: 'https://a.com' }, cfg), false);
  assert.equal(isTabDiscardEligible({ id: 4, discarded: true, url: 'https://a.com' }, cfg), false);
  assert.equal(isTabDiscardEligible({ id: 5, url: 'brave://settings' }, cfg), false);
  assert.equal(isTabDiscardEligible({ id: 6, url: 'https://mail.google.com/mail/u/0' }, cfg), false);
  assert.equal(isTabDiscardEligible({ id: 7, url: 'https://github.com/Waleed-Khalid-dev/AutoTab-AI' }, cfg), true);
});

test('planMemorySleep identifies idle tabs using lastAccessed or fallback map and calculates RAM stats', () => {
  const now = 1_700_000_000_000;
  const settings = {
    memorySaver: {
      enabled: true,
      idleMinutes: 30,
      protectPinned: true,
      protectAudible: true,
      whitelistDomains: ['mail.google.com'],
    },
  };
  const tabs = [
    { id: 1, active: true, url: 'https://github.com', lastAccessed: now },
    { id: 2, discarded: true, url: 'https://reddit.com', lastAccessed: now - 90 * 60_000 },
    { id: 3, url: 'https://youtube.com/watch?v=1', lastAccessed: now - 45 * 60_000 },
    { id: 4, url: 'https://mail.google.com', lastAccessed: now - 120 * 60_000 },
    { id: 5, url: 'https://fitgirl-repacks.site', lastAccessed: now - 5 * 60_000 },
    { id: 6, url: 'https://rpcs3.net/quickstart', lastAccessed: 0 },
  ];
  const fallbackMap = { 6: now - 60 * 60_000 };

  const idlePlan = planMemorySleep(tabs, now, settings, fallbackMap);
  assert.deepEqual(idlePlan.sleepTabIds, [3, 6]);
  assert.equal(idlePlan.sleepingCount, 1);
  assert.equal(idlePlan.awakeCount, 5);
  assert.ok(idlePlan.estimatedSavedMb > 0);

  const forcePlan = planMemorySleep(tabs, now, settings, fallbackMap, { forceAllInactive: true });
  assert.deepEqual(forcePlan.sleepTabIds, [3, 5, 6]);
});

test('getTabsOlderThan returns tabs sorted oldest-first past configurable idle threshold', () => {
  const now = 1_700_000_000_000;
  const tabs = [
    { id: 10, url: 'https://recent.com', lastAccessed: now - 10 * 60_000 },
    { id: 11, url: 'https://old1.com', lastAccessed: now - 90 * 60_000 },
    { id: 12, url: 'https://old2.com', lastAccessed: now - 300 * 60_000 },
    { id: 13, pinned: true, url: 'https://pinned.com', lastAccessed: now - 500 * 60_000 },
  ];

  const oldTabs = getTabsOlderThan(tabs, now, 60);
  assert.deepEqual(oldTabs.map((t) => t.id), [12, 11]);
});
