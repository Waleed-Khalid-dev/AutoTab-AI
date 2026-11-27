import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyTabLocal } from '../src/classifier.js';
import { buildSnapshotPayload, planTidy } from '../src/tidier.js';

function classifyAll(tabs, settings = {}) {
  const map = new Map();
  for (const t of tabs) map.set(t.id, classifyTabLocal(t, settings));
  return map;
}

test('planTidy groups 2+ tabs per category, skips pinned & system tabs, and preserves custom groups', () => {
  const tabs = [
    { id: 1, windowId: 1, index: 0, pinned: true, groupId: -1, url: 'https://mail.google.com', title: 'Gmail' },
    { id: 2, windowId: 1, index: 1, pinned: false, groupId: -1, url: 'https://mail.google.com/mail', title: 'Inbox' },
    { id: 3, windowId: 1, index: 2, pinned: false, groupId: -1, url: 'https://outlook.live.com', title: 'Outlook' },
    { id: 4, windowId: 1, index: 3, pinned: false, groupId: -1, url: 'https://github.com/a/b', title: 'Repo' },
    { id: 5, windowId: 1, index: 4, pinned: false, groupId: 99, url: 'https://reddit.com', title: 'Reddit' },
    { id: 6, windowId: 1, index: 5, pinned: false, groupId: -1, url: 'chrome://settings', title: 'Settings' },
  ];
  const groups = [{ id: 99, windowId: 1, title: 'My Research', color: 'yellow', collapsed: false }];
  const settings = { preserveCustomGroups: true, minGroupSize: 2, skipSystemTabs: true };

  const plan = planTidy(tabs, groups, classifyAll(tabs, settings), settings);
  const winPlan = plan.windowPlans[0];

  assert.equal(winPlan.groups.length, 1);
  assert.equal(winPlan.groups[0].title, 'Email');
  assert.deepEqual(winPlan.groups[0].tabs.map((t) => t.id), [2, 3]);
  assert.equal(winPlan.skippedTabs.length, 3); // pinned + customGroup + system
  assert.deepEqual(winPlan.leftoverTabs.map((t) => t.id), [4]); // single github tab
});

test('planTidy merges into existing matching category group and handles groupSingleTabs + Other', () => {
  const tabs = [
    { id: 10, windowId: 1, index: 0, pinned: false, groupId: 50, url: 'https://github.com/x', title: 'X' },
    { id: 11, windowId: 1, index: 1, pinned: false, groupId: -1, url: 'https://unknown-site.invalid/page', title: 'Random' },
  ];
  const groups = [{ id: 50, windowId: 1, title: 'Dev & Code', color: 'cyan', collapsed: false }];
  const settings = { groupSingleTabs: true, leftoverMode: 'groupOther' };

  const plan = planTidy(tabs, groups, classifyAll(tabs, settings), settings);
  const winPlan = plan.windowPlans[0];
  assert.equal(winPlan.groups.length, 2);
  assert.equal(winPlan.groups[0].existingGroup.id, 50);
  assert.equal(winPlan.groups[1].title, 'Other');
});

test('buildSnapshotPayload captures full tabs and group metadata', () => {
  const snap = buildSnapshotPayload(
    [{ id: 1, windowId: 2, index: 0, url: 'https://a.com', title: 'A', pinned: false, active: true, groupId: 10 }],
    [{ id: 10, windowId: 2, title: 'Social', color: 'pink', collapsed: true }],
    'tidy',
    'Grouped 1 tab',
  );
  assert.equal(snap.actionType, 'tidy');
  assert.equal(snap.groups[0].title, 'Social');
  assert.equal(snap.tabs[0].groupId, 10);
});
