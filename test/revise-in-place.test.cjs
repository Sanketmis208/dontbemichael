'use strict';

/**
 * A file the owner looks at shows the version to look at first (owner,
 * 2026-11-28): a drafts file revised four times kept each version below the
 * last, so the Ask me card's Open showed the oldest drafts. A member changes
 * such a file in place and keeps the earlier wording at the end.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const electron = require.resolve('electron');
require.cache[electron] = {
  id: electron, filename: electron, loaded: true,
  exports: { Notification: class { show() {} static isSupported() { return false; } } }
};

const { teamMemberInstructions, michaelInstructions } = loadTs('src/main/hive.ts');

const paths = { inbox: '/office/hive/agents/me/inbox', inboxDone: '/office/hive/agents/me/inbox/.done', outbox: '/office/hive/agents/me/outbox', protocol: '/office/hive/PROTOCOL.md', hiveRoot: '/office/hive' };
const business = { name: 'Harbor Consulting', city: 'Portland' };

test('a member changes a file the owner looks at in place, with the earlier wording at the end', () => {
  // Value: protects=a revised file opens on the version to look at, with earlier wording kept below; fails_when=the member prompt loses the rule, or tells members to add the new version below the old; why_new=owner 2026-11-28, lead follow up drafts with four versions stacked oldest first; seam=the built prompt; no_claim=the model following it (office-rules-eval covers outbox behavior only)
  const member = teamMemberInstructions('Sam', 'Marketing Lead', 'Michael', business, paths);
  assert.match(member, /When the owner asks for changes to a file you made for them to look at \(drafts, a plan, a list you drafted, but not a record you keep, which has its own history file\), change that file in place, so it opens on the version to look at/);
  assert.match(member, /keep it as a file in your own folder, one row per item with where it came from and the date, and a history file beside it for each row you change/, 'a record keeps its own history, not an Earlier versions section');
  assert.match(member, /move the old wording to a section at the end headed "Earlier versions, do not send", newest first\. Never add the new version below the old one\./);
  assert.match(member, /say what changed, not where to scroll\./);
  assert.doesNotMatch(member, /[–—]/, 'no dashes in what the owner may read back');
  assert.doesNotMatch(michaelInstructions('Michael', business, paths), /Earlier versions, do not send/, 'Michael hands documents to members; the rule is theirs');
});
