import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyTabLocal, redactTabForAI } from '../src/classifier.js';
import { DEFAULT_CATEGORIES, TAB_GROUP_COLORS } from '../src/categories.js';

test('all built-in categories use valid Chrome tabGroups colors', () => {
  for (const cat of DEFAULT_CATEGORIES) {
    assert.ok(TAB_GROUP_COLORS.includes(cat.color), `Invalid color ${cat.color} on ${cat.id}`);
  }
});

test('subdomain specificity disambiguates Google Workspace and YouTube Music', () => {
  assert.equal(classifyTabLocal({ url: 'https://mail.google.com/mail/u/0/#inbox', title: 'Inbox' }).categoryId, 'email');
  assert.equal(classifyTabLocal({ url: 'https://docs.google.com/document/d/123', title: 'Spec' }).categoryId, 'docs');
  assert.equal(classifyTabLocal({ url: 'https://drive.google.com/drive/my-drive', title: 'My Drive' }).categoryId, 'storage');
  assert.equal(classifyTabLocal({ url: 'https://music.youtube.com/watch?v=abc', title: 'Lo-fi' }).categoryId, 'music');
  assert.equal(classifyTabLocal({ url: 'https://www.youtube.com/watch?v=abc', title: 'Rust Talk' }).categoryId, 'video');
});

test('covers wide domain spectrum including AI, dev, finance, shopping, research, security', () => {
  assert.equal(classifyTabLocal({ url: 'https://claude.ai/chat/123' }).categoryId, 'ai');
  assert.equal(classifyTabLocal({ url: 'http://localhost:5173/dashboard' }).categoryId, 'dev');
  assert.equal(classifyTabLocal({ url: 'https://www.tradingview.com/chart/' }).categoryId, 'finance');
  assert.equal(classifyTabLocal({ url: 'https://www.amazon.com/dp/B001' }).categoryId, 'shopping');
  assert.equal(classifyTabLocal({ url: 'https://arxiv.org/abs/2401.0001' }).categoryId, 'research');
  assert.equal(classifyTabLocal({ url: 'https://web.stanford.edu/class/cs229/' }).categoryId, 'research');
  assert.equal(classifyTabLocal({ url: 'https://www.virustotal.com/gui/home' }).categoryId, 'security');
  assert.equal(classifyTabLocal({ url: 'https://figma.com/file/xyz' }).categoryId, 'design');
  assert.equal(classifyTabLocal({ url: 'https://store.steampowered.com/app/620/' }).categoryId, 'gaming');
});

test('path and title heuristics classify unknown domains cleanly', () => {
  const pdf = classifyTabLocal({ url: 'https://example-org.invalid/files/quarterly-report.pdf', title: 'Q4 Report' });
  assert.equal(pdf.categoryId, 'docs');

  const webmail = classifyTabLocal({ url: 'https://corp.invalid/owa/', title: 'Inbox - Corp Webmail' });
  assert.equal(webmail.categoryId, 'email');
});

test('custom rules take highest precedence over built-in rules', () => {
  const settings = {
    customRules: [
      {
        id: 'r1',
        matchType: 'domain',
        pattern: 'github.com',
        customGroupName: 'Work Sprint',
        color: 'orange',
        enabled: true,
      },
    ],
  };
  const res = classifyTabLocal({ url: 'https://github.com/org/repo', title: 'PR #12' }, settings);
  assert.equal(res.categoryName, 'Work Sprint');
  assert.equal(res.color, 'orange');
  assert.equal(res.confidence, 1.0);
});

test('redactTabForAI strips sensitive query tokens while preserving host and path hint', () => {
  const redacted = redactTabForAI({
    id: 7,
    url: 'https://portal.example.com/auth/callback?token=secret123&email=a@b.com#frag',
    title: 'Portal Login',
  }, true);
  assert.equal(redacted.domain, 'portal.example.com');
  assert.equal(redacted.urlHint, 'portal.example.com/auth/callback');
  assert.ok(!redacted.urlHint.includes('secret123'));
});
