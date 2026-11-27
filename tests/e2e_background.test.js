import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Full in-memory Chrome MV3 extension API simulator to test background.js end-to-end.
 */
function createChromeMock() {
  const storageData = {};
  let nextTabId = 100;
  let nextGroupId = 1;
  let nextWindowId = 1;

  const now = Date.now();
  const state = {
    windows: [{ id: 1, focused: true }],
    groups: [],
    tabs: [
      { id: 1, windowId: 1, index: 0, pinned: true, active: false, groupId: -1, url: 'https://mail.google.com/mail', title: 'Pinned Mail', lastAccessed: now },
      { id: 2, windowId: 1, index: 1, pinned: false, active: true, groupId: -1, url: 'https://github.com/org/repo', title: 'Repo A', lastAccessed: now },
      { id: 3, windowId: 1, index: 2, pinned: false, active: false, groupId: -1, url: 'https://stackoverflow.com/questions/1', title: 'SO Q1', lastAccessed: now },
      { id: 4, windowId: 1, index: 3, pinned: false, active: false, groupId: -1, url: 'https://github.com/org/repo#readme', title: 'Repo A Dup', lastAccessed: now - 5000 },
      { id: 5, windowId: 1, index: 4, pinned: false, active: false, groupId: -1, url: 'https://www.youtube.com/watch?v=1', title: 'Video 1', lastAccessed: now },
      { id: 6, windowId: 1, index: 5, pinned: false, active: false, groupId: -1, url: 'https://www.twitch.tv/stream', title: 'Stream', lastAccessed: now },
      { id: 7, windowId: 1, index: 6, pinned: false, active: false, groupId: -1, url: 'https://en.wikipedia.org/wiki/Rust', title: 'Rust Wiki', lastAccessed: now - 100 * 3600 * 1000 },
    ],
    messageHandler: null,
    commandHandler: null,
    alarms: new Map(),
    badgeText: '',
  };

  const reindex = (winId) => {
    state.tabs
      .filter((t) => t.windowId === winId)
      .sort((a, b) => a.index - b.index)
      .forEach((t, i) => {
        t.index = i;
      });
  };

  globalThis.chrome = {
    storage: {
      local: {
        get: async (key) => ({ [key]: storageData[key] }),
        set: async (obj) => Object.assign(storageData, obj),
      },
    },
    windows: {
      getLastFocused: async () => state.windows[0],
      get: async (id) => {
        const w = state.windows.find((x) => x.id === id);
        if (!w) throw new Error('Window not found');
        return w;
      },
      create: async () => {
        nextWindowId += 1;
        const win = { id: nextWindowId, focused: true };
        state.windows.push(win);
        state.tabs.push({
          id: nextTabId++,
          windowId: win.id,
          index: 0,
          pinned: false,
          active: true,
          groupId: -1,
          url: 'chrome://newtab/',
          title: 'New Tab',
        });
        return win;
      },
      update: async () => ({}),
    },
    tabs: {
      query: async (q = {}) =>
        state.tabs
          .filter((t) => (q.windowId == null ? true : t.windowId === q.windowId))
          .sort((a, b) => a.index - b.index),
      get: async (id) => {
        const t = state.tabs.find((x) => x.id === id);
        if (!t) throw new Error('Tab missing');
        return t;
      },
      create: async (opts) => {
        const t = {
          id: nextTabId++,
          windowId: opts.windowId ?? 1,
          index: opts.index ?? state.tabs.length,
          pinned: Boolean(opts.pinned),
          active: Boolean(opts.active),
          groupId: -1,
          url: opts.url,
          title: opts.url,
          lastAccessed: Date.now(),
        };
        state.tabs.push(t);
        reindex(t.windowId);
        return t;
      },
      update: async (id, patch) => {
        const t = state.tabs.find((x) => x.id === id);
        Object.assign(t, patch);
        return t;
      },
      move: async (ids, { index, windowId }) => {
        const arr = Array.isArray(ids) ? ids : [ids];
        arr.forEach((id, offset) => {
          const t = state.tabs.find((x) => x.id === id);
          if (t) {
            if (windowId != null) t.windowId = windowId;
            t.index = index + offset;
          }
        });
        if (arr[0] != null) {
          const first = state.tabs.find((x) => x.id === arr[0]);
          if (first) reindex(first.windowId);
        }
      },
      remove: async (ids) => {
        const set = new Set(Array.isArray(ids) ? ids : [ids]);
        state.tabs = state.tabs.filter((t) => !set.has(t.id));
      },
      group: async ({ groupId, createProperties, tabIds }) => {
        let gid = groupId;
        if (gid == null) {
          gid = nextGroupId++;
          state.groups.push({
            id: gid,
            windowId: createProperties?.windowId ?? 1,
            title: '',
            color: 'grey',
            collapsed: false,
          });
        }
        for (const tid of tabIds) {
          const t = state.tabs.find((x) => x.id === tid);
          if (t) t.groupId = gid;
        }
        return gid;
      },
      ungroup: async (tabIds) => {
        const arr = Array.isArray(tabIds) ? tabIds : [tabIds];
        for (const tid of arr) {
          const t = state.tabs.find((x) => x.id === tid);
          if (t) t.groupId = -1;
        }
        state.groups = state.groups.filter((g) => state.tabs.some((t) => t.groupId === g.id));
      },
      discard: async (tabId) => {
        const t = state.tabs.find((x) => x.id === tabId);
        if (!t) throw new Error('Tab missing');
        t.discarded = true;
        return t;
      },
      onActivated: { addListener: () => {} },
      onCreated: { addListener: () => {} },
      onRemoved: { addListener: () => {} },
      onUpdated: { addListener: () => {} },
    },
    tabGroups: {
      query: async (q = {}) => state.groups.filter((g) => (q.windowId == null ? true : g.windowId === q.windowId)),
      get: async (id) => {
        const g = state.groups.find((x) => x.id === id);
        if (!g) throw new Error('Group missing');
        return g;
      },
      update: async (id, patch) => {
        const g = state.groups.find((x) => x.id === id);
        if (g) Object.assign(g, patch);
        return g;
      },
      onCreated: { addListener: () => {} },
      onUpdated: { addListener: () => {} },
      onRemoved: {
        addListener: (fn) => {
          state.tabGroupRemovedHandler = fn;
        },
      },
    },
    alarms: {
      clear: async (name) => state.alarms.delete(name),
      create: async (name, info) => state.alarms.set(name, info),
      onAlarm: { addListener: () => {} },
    },
    action: {
      setBadgeText: async ({ text }) => {
        state.badgeText = text;
      },
      setBadgeBackgroundColor: async () => {},
    },
    commands: {
      onCommand: {
        addListener: (fn) => {
          state.commandHandler = fn;
        },
      },
    },
    runtime: {
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: {
        addListener: (fn) => {
          state.messageHandler = fn;
        },
      },
    },
  };

  return state;
}

function dispatch(state, message) {
  return new Promise((resolve) => {
    state.messageHandler(message, {}, resolve);
  });
}

test('full A-to-Z background service worker lifecycle: tidy, dedupe, undo, stale, sessions, group ops', async () => {
  const state = createChromeMock();
  await import(`../src/background.js?t=${Date.now()}`);

  // 1. Initial popup state
  const initState = await dispatch(state, { type: 'GET_POPUP_STATE' });
  assert.equal(initState.ok, true);
  assert.equal(initState.stats.totalTabs, 7);
  assert.equal(initState.stats.duplicateCount, 1);
  assert.equal(initState.stats.staleCount, 1);
  assert.equal(initState.activeGroups.length, 0);
  assert.equal(initState.tidyPreview.totalGroupsCount, 2);

  // 1b. Collapse/Expand/Sort with 0 groups should no-op without pushing an Undo entry
  const zeroSort = await dispatch(state, { type: 'GROUP_OP', op: 'sort' });
  assert.equal(zeroSort.ok, true);
  assert.equal(zeroSort.affected, 0);
  const afterZeroSort = await dispatch(state, { type: 'GET_POPUP_STATE' });
  assert.equal(afterZeroSort.lastUndo, null);

  // 2. Preview Tidy (dry run) leaves groups untouched
  const previewTidy = await dispatch(state, { type: 'RUN_TIDY', dryRun: true });
  assert.equal(previewTidy.ok, true);
  assert.equal(previewTidy.plan.totalGroupsCount, 2); // Dev & Code + Video & Streaming
  assert.equal(state.groups.length, 0);

  // 3. Instant Tidy creates colored named groups and leaves pinned tab ungrouped
  const runTidy = await dispatch(state, { type: 'RUN_TIDY', dryRun: false });
  assert.equal(runTidy.ok, true);
  assert.equal(state.groups.length, 2);
  assert.deepEqual(
    state.groups.map((g) => `${g.title}:${g.color}`).sort(),
    ['Dev & Code:cyan', 'Video & Streaming:red'],
  );
  assert.equal(state.tabs.find((t) => t.id === 1).groupId, -1); // pinned untouched
  const afterTidyState = await dispatch(state, { type: 'GET_POPUP_STATE' });
  assert.equal(afterTidyState.activeGroups.length, 2);

  // 4. Collapse, Expand, Sort, Update single group
  await dispatch(state, { type: 'GROUP_OP', op: 'collapse' });
  assert.ok(state.groups.every((g) => g.collapsed === true));
  await dispatch(state, { type: 'GROUP_OP', op: 'expand' });
  assert.ok(state.groups.every((g) => g.collapsed === false));
  await dispatch(state, { type: 'UPDATE_GROUP', groupId: state.groups[0].id, color: 'purple' });
  assert.equal(state.groups[0].color, 'purple');

  // 5. Undo Tidy restores ungrouped state
  const undoTidy = await dispatch(state, { type: 'UNDO_LAST' });
  assert.equal(undoTidy.ok, true);
  assert.equal(state.groups.length, 0);

  // 6. Close Duplicates closes tab #4 (#readme duplicate of active tab #2) and Undo reopens it
  const dedupeRes = await dispatch(state, { type: 'RUN_DEDUPE', dryRun: false });
  assert.equal(dedupeRes.ok, true);
  assert.equal(dedupeRes.closedCount, 1);
  assert.equal(state.tabs.some((t) => t.id === 4), false);

  const undoDedupe = await dispatch(state, { type: 'UNDO_LAST' });
  assert.equal(undoDedupe.ok, true);
  assert.equal(state.tabs.length, 7);

  // 7. Stale tab archive creates collapsed "Stale" group
  const staleRes = await dispatch(state, { type: 'SWEEP_STALE', action: 'archive' });
  assert.equal(staleRes.ok, true);
  assert.equal(staleRes.affected, 1);
  const staleGroup = state.groups.find((g) => g.title === 'Stale');
  assert.ok(staleGroup);
  assert.equal(staleGroup.collapsed, true);

  // 8. Save Session & Restore Session in new window
  const saveSess = await dispatch(state, { type: 'SAVE_SESSION', name: 'Test Workspace' });
  assert.equal(saveSess.ok, true);
  assert.equal(saveSess.sessions.length, 1);

  const restoreSess = await dispatch(state, {
    type: 'RESTORE_SESSION',
    sessionId: saveSess.session.id,
    openInNewWindow: true,
  });
  assert.equal(restoreSess.ok, true);
  assert.equal(state.windows.length, 2);

  // 9. Regression: tangled existing group containing both AI & YouTube tabs splits cleanly into 2 groups
  await dispatch(state, { type: 'GROUP_OP', op: 'ungroup' });
  const win1Tabs = state.tabs.filter((t) => t.windowId === 1 && !t.pinned);
  const tangledGroupId = await globalThis.chrome.tabs.group({
    createProperties: { windowId: 1 },
    tabIds: win1Tabs.map((t) => t.id),
  });
  await globalThis.chrome.tabGroups.update(tangledGroupId, { title: 'Dev & Code', color: 'cyan' });

  const splitRes = await dispatch(state, { type: 'RUN_TIDY', dryRun: false });
  assert.equal(splitRes.ok, true);
  const win1Groups = state.groups.filter((g) => g.windowId === 1);
  assert.ok(win1Groups.some((g) => g.title === 'Dev & Code' && g.color === 'cyan'));
  assert.ok(win1Groups.some((g) => g.title === 'Video & Streaming' && g.color === 'red'));

  // 10. Close entire group via CLOSE_GROUP_TABS + Undo restores tabs
  const vidGroup = win1Groups.find((g) => g.title === 'Video & Streaming');
  const vidTabIds = state.tabs.filter((t) => t.groupId === vidGroup.id).map((t) => t.id);
  const beforeCloseCount = state.tabs.length;
  const closeGrp = await dispatch(state, { type: 'CLOSE_GROUP_TABS', title: 'Video & Streaming', tabIds: vidTabIds });
  assert.equal(closeGrp.ok, true);
  assert.equal(closeGrp.closedCount, vidTabIds.length);
  assert.equal(state.tabs.length, beforeCloseCount - vidTabIds.length);

  await dispatch(state, { type: 'UNDO_LAST' });
  assert.equal(state.tabs.length, beforeCloseCount);

  // 11. Group History captures created/closed/browser-removed groups and restores them
  const stateWithHist = await dispatch(state, { type: 'GET_POPUP_STATE' });
  assert.ok(stateWithHist.groupHistory.length >= 2);
  assert.ok(stateWithHist.groupHistory.some((h) => h.title === 'Video & Streaming'));

  // Simulate manual browser group deletion outside TabTidy (tabs already gone, shadow cache catches it)
  const devGrp = state.groups.find((g) => g.title === 'Dev & Code' && g.windowId === 1);
  if (devGrp && state.tabGroupRemovedHandler) {
    state.tabs = state.tabs.filter((t) => t.groupId !== devGrp.id);
    state.groups = state.groups.filter((g) => g.id !== devGrp.id);
    await state.tabGroupRemovedHandler({ id: devGrp.id, title: devGrp.title, color: devGrp.color });
  }

  const afterBrowserDel = await dispatch(state, { type: 'GET_POPUP_STATE' });
  const browserDeletedEntry = afterBrowserDel.groupHistory.find((h) => h.action === 'closed_in_browser');
  assert.ok(browserDeletedEntry, 'Expected closed_in_browser history entry from shadow cache');

  const countBeforeRestore = state.tabs.length;
  const restored = await dispatch(state, { type: 'RESTORE_HISTORY_GROUP', entryId: browserDeletedEntry.id });
  assert.equal(restored.ok, true);
  assert.ok(state.tabs.length > countBeforeRestore);
  assert.ok(state.groups.some((g) => g.title === browserDeletedEntry.title));

  const singleTab = await dispatch(state, { type: 'OPEN_SINGLE_HISTORY_TAB', url: browserDeletedEntry.tabs[0].url });
  assert.equal(singleTab.ok, true);

  const delHist = await dispatch(state, { type: 'DELETE_HISTORY_ENTRY', entryId: browserDeletedEntry.id });
  assert.equal(delHist.groupHistory.some((h) => h.id === browserDeletedEntry.id), false);

  const cleared = await dispatch(state, { type: 'CLEAR_GROUP_HISTORY' });
  assert.equal(cleared.groupHistory.length, 0);

  // 12. Regression: Undo Dedupe after remaining tab IDs shift (restart/sleep) ONLY restores the closed duplicate count
  const dupBefore = state.tabs.length;
  const dedupeAgain = await dispatch(state, { type: 'RUN_DEDUPE', dryRun: false, windowId: 1 });
  assert.equal(dedupeAgain.ok, true);
  if (dedupeAgain.closedCount > 0) {
    const afterCloseCount = state.tabs.length;
    // Remap all surviving tab IDs to simulate browser restart / tab sleep
    for (const t of state.tabs) t.id += 5000;
    await dispatch(state, { type: 'UNDO_LAST' });
    assert.equal(
      state.tabs.length,
      afterCloseCount + dedupeAgain.closedCount,
      'Undo dedupe must only restore closed duplicates, never duplicate surviving tabs',
    );
    assert.equal(state.tabs.length, dupBefore);
  }

  // 13. Memory Saver: Collapse puts inactive grouped tabs to sleep + SLEEP_TABS + FIND_TABS_BY_INSTRUCTION + CLOSE_MATCHED_TABS + Undo
  await dispatch(state, { type: 'RUN_TIDY', dryRun: false, windowId: 1 });
  const collapseRes = await dispatch(state, { type: 'GROUP_OP', op: 'collapse', windowId: 1 });
  assert.equal(collapseRes.ok, true);
  assert.ok(collapseRes.sleptCount > 0, 'Collapse must sleep inactive grouped tabs when sleepOnGroupCollapse is enabled');

  const sleepAllRes = await dispatch(state, { type: 'SLEEP_TABS', mode: 'allInactive', windowId: 1 });
  assert.equal(sleepAllRes.ok, true);

  const findRes = await dispatch(state, {
    type: 'FIND_TABS_BY_INSTRUCTION',
    instruction: 'close rust wiki tab',
    windowId: 1,
  });
  assert.equal(findRes.ok, true);
  assert.ok(findRes.matches.some((m) => (m.url || '').includes('Rust')), 'Expected local instruction match for Rust tab');

  const suggestRes = await dispatch(state, { type: 'SUGGEST_CLEANUP_PROMPTS', windowId: 1 });
  assert.equal(suggestRes.ok, true);
  assert.ok(suggestRes.suggestions.length > 0, 'Expected real-time cleanup suggestion chips');

  const afterAiClose = await dispatch(state, { type: 'GET_POPUP_STATE', windowId: 1 });
  // Verify GET_POPUP_STATE respects different clean idleMinutes thresholds (e.g. 5m vs 10080m)
  state.tabs.push({
    id: 998,
    windowId: 1,
    index: state.tabs.length,
    pinned: false,
    active: false,
    groupId: -1,
    url: 'https://example.org/recent-idle',
    title: 'Recently Idle 20m',
    lastAccessed: Date.now() - 20 * 60_000,
  });
  const idle15Res = await dispatch(state, { type: 'GET_POPUP_STATE', windowId: 1, idleMinutes: 15 });
  const idle1dRes = await dispatch(state, { type: 'GET_POPUP_STATE', windowId: 1, idleMinutes: 1440 });
  assert.ok(idle15Res.staleTabs.some((t) => t.id === 998), '15m filter must include 20m-old tab');
  assert.equal(idle1dRes.staleTabs.some((t) => t.id === 998), false, '1d filter must exclude 20m-old tab');

  const beforeCloseMatched = state.tabs.length;
  const closeIds = findRes.matches.map((m) => m.id);
  const closeMatched = await dispatch(state, { type: 'CLOSE_MATCHED_TABS', tabIds: closeIds, windowId: 1 });
  assert.equal(closeMatched.ok, true);
  assert.equal(closeMatched.closedCount, closeIds.length);
  assert.equal(state.tabs.length, beforeCloseMatched - closeIds.length);

  await dispatch(state, { type: 'UNDO_LAST' });
  assert.equal(state.tabs.length, beforeCloseMatched);
});
