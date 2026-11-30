// A quit or a reset stops the always on beats before the database closes and
// the terminals die. Seen 2026-11-28 on a dev office quit: a breaker beat wrote
// to the cost ledger after persist.close() ("harness.db is not open"), and the
// safe clear beat typed into a terminal killAll had just removed.
// Source pins: these paths need Electron's app and powerMonitor to run.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const main = fs.readFileSync(path.resolve(__dirname, '../src/main/index.ts'), 'utf8');
const body = (start, end) => {
  const at = main.indexOf(start);
  assert.ok(at >= 0, `${start} exists`);
  return main.slice(at, main.indexOf(end, at));
};

test('stopAlwaysOnBeats clears every timer armAlwaysOnBeats sets', () => {
  const arm = body('function armAlwaysOnBeats', '\n}\n');
  const stop = body('function stopAlwaysOnBeats', '\n}\n');
  const timers = [...arm.matchAll(/(\w+Timer) = setInterval\(/g)].map((m) => m[1]);
  assert.ok(timers.length >= 7, `found the beats: ${timers.join(', ')}`);
  for (const t of timers) assert.ok(stop.includes(t), `stops ${t}`);
  assert.ok(arm.includes('armOfficeBreak()'), 'arm also starts the break timer');
  assert.match(stop, /clearTimeout\(officeBreakTimer\)/, 'and stop clears it');
});

test('a quit stops the beats before the database closes and the terminals die', () => {
  const quit = body('function teardownAndQuit', '\n}\n');
  const at = quit.indexOf('stopAlwaysOnBeats()');
  assert.ok(at >= 0, 'quit stops the beats');
  assert.ok(at < quit.indexOf('persist.close()'), 'before persist.close');
  assert.ok(at < quit.indexOf('ptyManager.killAll()'), 'before killAll');
});

test('every reset stops the beats before the database closes and the terminals die', () => {
  const reset = body('function stopForReset', '\n}\n');
  const at = reset.indexOf('stopAlwaysOnBeats()');
  assert.ok(at >= 0, 'the shared reset stops include the beats');
  assert.ok(at < reset.indexOf('persist.close()'), 'before persist.close');
  assert.ok(at < reset.indexOf('ptyManager.killAll()'), 'before killAll');
});
