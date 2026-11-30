'use strict';

/**
 * The handled mail record in harness.db (docs/designs/keep-mail-in-inbox.md):
 * rows per office, mailbox and UIDVALIDITY; a new UIDVALIDITY drops the old
 * rows; a reset of one business erases its rows only. better-sqlite3 is built
 * for Electron, so this file reruns itself under Electron's own Node
 * (ELECTRON_RUN_AS_NODE) and skips where no Electron binary is installed.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

if (!process.env.MAIL_HANDLED_UNDER_ELECTRON) {
  let bin = null;
  try { bin = require('electron'); } catch { bin = null; }
  const ok = typeof bin === 'string' && fs.existsSync(bin);
  test('the handled mail record in harness.db (run under Electron\'s Node)', { skip: ok ? false : 'no Electron binary' }, () => {
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', MAIL_HANDLED_UNDER_ELECTRON: '1' };
    // Without this the inner run reports to this one and its failures are hidden.
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(bin, ['--test', __filename], { env, encoding: 'utf8', timeout: 300_000 });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  });
  return;
}

const loadTs = require('./load-ts.cjs');
const electron = require.resolve('electron');
require.cache[electron] = {
  id: electron, filename: electron, loaded: true,
  exports: { app: { getPath: () => os.tmpdir() }, Notification: class { show() {} static isSupported() { return false; } } }
};
const { PersistStore, OFFICE_TABLES } = loadTs('src/main/db.ts');
const { MailHandledStore } = loadTs('src/main/mailHandled.ts');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-handled-'));
  const persist = new PersistStore(path.join(dir, 'harness.db'));
  persist.open();
  t.after(() => { persist.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  let office = 'office-1';
  const store = new MailHandledStore(() => persist.database(), () => office, () => 1000);
  return { persist, store, setOffice: (o) => { office = o; } };
}

test('rows are kept per office and mailbox, and read back by UIDVALIDITY', (t) => {
  // Value: protects=one business's dealt with mail never hides another's; fails_when=rows leak across offices or mailboxes; why_new=new table; seam=none
  const { store, setOffice } = setup(t);
  assert.equal(store.ready(), true);
  store.mark('office', '7', [1, 2], 'Finance');
  store.mark('other', '7', [3], undefined);
  assert.deepEqual([...store.handled('office', '7').uids].sort(), [1, 2]);
  setOffice('office-2');
  assert.deepEqual([...store.handled('office', '7').uids], []);
  setOffice('office-1');
  assert.deepEqual([...store.handled('other', '7').uids], [3]);
});

test('a new UIDVALIDITY drops the old rows and says so once', (t) => {
  // Value: protects=a rebuilt inbox does not hide new mail under recycled uids; fails_when=old rows survive or restarted is wrong; why_new=new; seam=none
  const { store } = setup(t);
  store.mark('office', '7', [1, 2], undefined);
  const first = store.handled('office', '8');
  assert.deepEqual([...first.uids], []);
  assert.equal(first.restarted, true);
  assert.equal(store.handled('office', '8').restarted, false);
  assert.deepEqual([...store.handled('office', '7').uids], [], 'gone for good');
});

test('prune drops mail no longer in the inbox; forget drops the mailbox', (t) => {
  // Value: protects=the record stays as small as the inbox; fails_when=prune keeps stale uids or forget leaves rows; why_new=new; seam=none
  const { store } = setup(t);
  store.mark('office', '7', [1, 2, 3], undefined);
  store.prune('office', '7', new Set([1, 3]));
  assert.deepEqual([...store.handled('office', '7').uids].sort(), [1, 3]);
  store.forget('office');
  assert.deepEqual([...store.handled('office', '7').uids], []);
});

test('a reset of one business erases its rows only', (t) => {
  // Value: protects=start over leaves no record behind and keeps other businesses'; fails_when=mail_handled is not an office table; why_new=new; seam=none
  const { persist, store, setOffice } = setup(t);
  assert.ok(OFFICE_TABLES.includes('mail_handled'));
  store.mark('office', '7', [1], undefined);
  setOffice('office-2');
  store.mark('office', '7', [2], undefined);
  assert.equal(persist.eraseOffice('office-1'), true);
  assert.deepEqual([...store.handled('office', '7').uids], [2]);
  setOffice('office-1');
  assert.deepEqual([...store.handled('office', '7').uids], []);
});

test('closed, it is not ready and mark throws, so nothing is left unrecorded', (t) => {
  // Value: protects=MailService refuses archive instead of leaving mail it cannot record; fails_when=ready says true or mark is silent; why_new=new; seam=none
  const { persist, store } = setup(t);
  persist.close();
  assert.equal(store.ready(), false);
  assert.throws(() => store.mark('office', '7', [1], undefined), /not open/);
});
