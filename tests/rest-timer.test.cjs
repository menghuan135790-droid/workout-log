const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const KEY = 'dsh-workout-v2';
const DRAFT_KEY = KEY + '-draft';
const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x => x[1]);
scripts.forEach(source => new vm.Script(source));
const boot = '  load();\n  restoreDraft();\n  render();';
assert.ok(scripts[0].includes(boot), 'App bootstrap must be available to the test harness');
const source = scripts[0].replace(boot, `
  globalThis.app = {
    load, restoreDraft, persistDraft, startSession, startRest, stopRest,
    restSeconds, formatElapsed, updateRestTimer, saveSession, renderDetail,
    get: function () { return { state, current, rest, view }; }
  };
  render = function () { persistDraft(); updateRestTimer(); };
  load();
  restoreDraft();
`);

function fixture() {
  return {
    exercises: [
      { id: 'e1', name: '深蹲', sets: 2, reps: '8-12', unit: 'kg', side: false },
      { id: 'e2', name: '腿弯举', sets: 2, reps: '8-12', unit: 'kg', side: false },
      { id: 'e3', name: '快走', sets: 1, reps: '20', unit: 'min', side: false }
    ],
    routines: { legs: ['e1', 'e2'], cardio: ['e3'] },
    sessions: [{ id: 'existing', date: '2026-12-01', type: 'legs', items: [
      { exId: 'e1', name: '深蹲', unit: 'kg', sets: [{ w: '40', r: '8', done: true }] }
    ] }]
  };
}

function setup(storage = new Map([[KEY, JSON.stringify(fixture())]])) {
  let now = 1800000000000;
  let timerId = 0;
  let failSave = false;
  const intervals = new Map();
  const events = {};
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      textContent: '', hidden: false,
      classList: { add() {}, remove() {} }, addEventListener() {}
    });
    return nodes.get(selector);
  };
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const document = {
    hidden: false,
    querySelector: node,
    getElementById: id => node('#' + id),
    addEventListener: (name, handler) => { events[name] = handler; }
  };
  const context = vm.createContext({
    Date: Clock, document, confirm: () => true,
    window: { scrollTo() {}, addEventListener() {} },
    localStorage: {
      getItem: key => storage.get(key) || null,
      setItem: (key, value) => {
        if (failSave && key === KEY) throw new Error('Storage full');
        storage.set(key, value);
      },
      removeItem: key => storage.delete(key)
    },
    setInterval: fn => { intervals.set(++timerId, fn); return timerId; },
    clearInterval: id => intervals.delete(id),
    setTimeout: () => ++timerId, clearTimeout() {}
  });
  vm.runInContext(source, context);
  const click = attrs => events.click({ target: { closest: () => ({
    hasAttribute: key => Object.hasOwn(attrs, key), getAttribute: key => String(attrs[key])
  }) } });
  return {
    app: context.app, storage, intervals, node,
    advance: ms => { now += ms; },
    failSave: () => { failSave = true; },
    click,
    mark: (item = 0, set = 0) => click({ 'data-done': 1, 'data-ex': item, 'data-set': set }),
    visibility: hidden => { document.hidden = hidden; events.visibilitychange(); }
  };
}

test('completing a strength set starts a count-up; the next completed set resets it', () => {
  const t = setup();
  t.app.startSession('legs');
  t.mark();
  t.advance(65000);
  t.app.updateRestTimer();
  assert.equal(t.node('#resttime').textContent, '01:05');
  assert.equal(t.node('#resttoggle').textContent, '开始下一组');
  t.mark(0, 1);
  assert.equal(t.node('#resttime').textContent, '00:00');
  assert.equal(t.app.get().current.items[0].sets[0].restSeconds, undefined);
});

test('starting the next set freezes and records only the explicitly ended rest', () => {
  const t = setup();
  t.app.startSession('legs');
  t.mark();
  t.advance(90000);
  t.click({ 'data-rest-toggle': 1 });
  t.advance(30000);
  assert.equal(t.app.restSeconds(), 90);
  assert.equal(t.app.get().current.items[0].sets[0].restSeconds, 90);
  assert.equal(t.node('#restlabel').textContent, '本次休息');
  assert.equal(t.intervals.size, 0);
  t.click({ 'data-rest-toggle': 1 });
  assert.equal(t.app.restSeconds(), 0);
  assert.equal(t.app.get().current.items[0].sets[0].restSeconds, undefined);
});

test('background suspension does not lose elapsed wall-clock time', () => {
  const t = setup();
  t.app.startSession('legs');
  t.mark();
  assert.equal(t.intervals.size, 1);
  t.visibility(true);
  assert.equal(t.intervals.size, 0);
  t.advance(123000);
  t.visibility(false);
  assert.equal(t.node('#resttime').textContent, '02:03');
  assert.equal(t.intervals.size, 1);
});

test('reloading restores the entered sets and the running stopwatch', () => {
  const t = setup();
  t.app.startSession('legs');
  t.mark();
  const next = setup(t.storage);
  next.advance(195000);
  next.app.updateRestTimer();
  assert.equal(next.app.get().current.items[0].sets[0].w, '40');
  assert.equal(next.app.get().current.items[0].sets[0].done, true);
  assert.equal(next.node('#resttime').textContent, '03:15');
});

test('saving preserves existing records and the stopped rest, then clears the draft', () => {
  const t = setup();
  t.app.startSession('legs');
  t.mark();
  t.advance(76000);
  t.app.stopRest();
  t.app.saveSession();
  const saved = JSON.parse(t.storage.get(KEY));
  assert.equal(saved.sessions.length, 2);
  assert.equal(saved.sessions[0].id, 'existing');
  assert.equal(saved.sessions[1].items[0].sets[0].restSeconds, 76);
  assert.match(t.app.renderDetail(saved.sessions[1]), /休息 01:16/);
  assert.equal(t.storage.has(DRAFT_KEY), false);
  assert.equal(t.app.get().current, null);
  assert.equal(t.app.get().rest, null);
  assert.equal(t.intervals.size, 0);
});

test('failed permanent storage keeps the current workout and recoverable draft', () => {
  const t = setup();
  const before = t.storage.get(KEY);
  t.app.startSession('legs');
  t.mark();
  t.failSave();
  t.app.saveSession();
  assert.equal(t.storage.get(KEY), before);
  assert.equal(t.app.get().state.sessions.length, 1);
  assert.ok(t.app.get().current);
  assert.ok(t.storage.has(DRAFT_KEY));
});

test('an already saved workout is not resurrected from a stale draft', () => {
  const t = setup();
  t.app.startSession('legs');
  t.mark();
  const draft = t.storage.get(DRAFT_KEY);
  t.app.saveSession();
  t.storage.set(DRAFT_KEY, draft);
  const next = setup(t.storage);
  assert.equal(next.app.get().current, null);
  assert.equal(next.storage.has(DRAFT_KEY), false);
  assert.equal(next.app.get().state.sessions.length, 2);
});

test('undoing completion clears the matching timer and rest measurement', () => {
  const t = setup();
  t.app.startSession('legs');
  t.mark();
  t.advance(20000);
  t.app.stopRest();
  t.mark();
  assert.equal(t.app.get().rest, null);
  assert.equal(t.app.get().current.items[0].sets[0].restSeconds, undefined);
  assert.equal(t.intervals.size, 0);
});

test('removing another exercise keeps the source correct; removing the source clears it', () => {
  const t = setup();
  t.app.startSession('legs');
  t.mark(1);
  t.click({ 'data-delitem': 0 });
  assert.equal(t.app.get().rest.itemIndex, 0);
  t.advance(15000);
  t.app.stopRest();
  assert.equal(t.app.get().current.items[0].name, '腿弯举');
  assert.equal(t.app.get().current.items[0].sets[0].restSeconds, 15);
  t.click({ 'data-delitem': 0 });
  assert.equal(t.app.get().rest, null);
});

test('cardio does not start a rest stopwatch, and cancellation clears draft state', () => {
  const t = setup();
  t.app.startSession('cardio');
  t.mark();
  assert.equal(t.app.get().rest, null);
  t.click({ 'data-rest-toggle': 1 });
  t.click({ 'data-cancel': 1 });
  assert.equal(t.storage.has(DRAFT_KEY), false);
  assert.equal(t.intervals.size, 0);
});

test('zero external weight remains zero when completing a bodyweight set', () => {
  const t = setup();
  t.app.startSession('legs');
  t.app.get().current.items[0].sets[0].w = '0';
  t.app.get().current.items[0].sets[0].r = '10';
  t.mark();
  assert.equal(t.app.get().current.items[0].sets[0].w, '0');
  assert.ok(t.app.get().rest);
});

test('long rests format correctly; malformed drafts leave saved data usable', () => {
  const t = setup(new Map([[KEY, JSON.stringify(fixture())], [DRAFT_KEY, '{bad json']]));
  assert.equal(t.app.get().current, null);
  assert.equal(t.app.get().state.sessions.length, 1);
  assert.equal(t.app.formatElapsed(0), '00:00');
  assert.equal(t.app.formatElapsed(59), '00:59');
  assert.equal(t.app.formatElapsed(3600), '1:00:00');
  assert.equal(t.app.formatElapsed(3661), '1:01:01');
});
