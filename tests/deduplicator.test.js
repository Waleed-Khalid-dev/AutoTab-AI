import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeUrl, planDuplicates } from '../src/deduplicator.js';

test('canonicalizeUrl handles ignoreHash, strict, and stripTracking modes', () => {
  const url = 'https://example.com/post/?utm_source=x&id=42&fbclid=abc#section';
  assert.equal(canonicalizeUrl(url, 'strict'), url);
  assert.equal(canonicalizeUrl(url, 'ignoreHash'), 'https://example.com/post/?utm_source=x&id=42&fbclid=abc');
  assert.equal(canonicalizeUrl(url, 'stripTracking'), 'https://example.com/post?id=42');
});

test('planDuplicates keeps active/pinned/audible tabs and closes safe duplicates', () => {
  const tabs = [
    { id: 1, windowId: 1, index: 0, url: 'https://a.com/page', active: false, pinned: false, lastAccessed: 100 },
    { id: 2, windowId: 1, index: 1, url: 'https://a.com/page#top', active: true, pinned: false, lastAccessed: 200 },
    { id: 3, windowId: 1, index: 2, url: 'https://b.com/', active: false, pinned: true, lastAccessed: 50 },
    { id: 4, windowId: 1, index: 3, url: 'https://b.com/', active: false, pinned: false, audible: true, lastAccessed: 90 },
    { id: 5, windowId: 1, index: 4, url: 'https://b.com/', active: false, pinned: false, audible: false, lastAccessed: 95 },
  ];

  const plan = planDuplicates(tabs, {
    duplicateMatchMode: 'ignoreHash',
    protectPinnedDuplicates: true,
    protectAudibleDuplicates: true,
  });

  // Tab 2 is active so Tab 1 closes.
  // For b.com: Tab 3 (pinned) and Tab 4 (audible) are both protected; only Tab 5 closes.
  assert.deepEqual(plan.closeTabIds.sort((a, b) => a - b), [1, 5]);
  assert.equal(plan.totalClosable, 2);
});

test('planDuplicates respects window isolation when scope is currentWindow', () => {
  const tabs = [
    { id: 1, windowId: 1, index: 0, url: 'https://x.com/home' },
    { id: 2, windowId: 2, index: 0, url: 'https://x.com/home' },
  ];
  const sameWin = planDuplicates(tabs, { scope: 'currentWindow' });
  assert.equal(sameWin.totalClosable, 0);

  const allWin = planDuplicates(tabs, { scope: 'allWindows' });
  assert.equal(allWin.totalClosable, 1);
});
