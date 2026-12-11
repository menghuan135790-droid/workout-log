const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const KEY = 'dsh-workout-v2', DRAFT_KEY = KEY + '-draft';
const root = path.join(__dirname, '..');
const original = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const boot = '  load();\n  restoreDraft();\n  render();';
assert.ok(original.includes(boot));
const source = original.replace(boot, `
  globalThis.app = { normalize, library, filteredLibrary, buildItem, lastSets, validSet,
    startSession, selectExercise, startWork, completeWork, primaryAction, finishSession,
    applyLoad, undoLast, checkpoint, snapshot, exportState, mergeImport,
    restSeconds, updateClocks, renderFocus, renderOverview, totals, elapsed,
    get: function () { return { state, current, rest, view, sheetMode, requireStart }; },
    filter: function (group, query) { libraryGroup = group; libraryQuery = query || ''; return filteredLibrary(); }
  };
  render = function () { updateClocks(); persistDraft(); };
  load();
  restoreDraft();
`);

function fixture() {
  return {
    exercises: [
      { id: 'old-squat', name: '深蹲', sets: 2, reps: '8-12', unit: 'kg', side: false, custom: true },
      { id: 'old-leg-curl', name: '腿弯举', sets: 3, reps: '8-10', unit: 'kg', side: false },
      { id: 'bulgarian-a', name: '保加利亚深蹲', sets: 3, reps: '8-12', unit: 'kg', custom: true },
      { id: 'bulgarian-b', name: '保加利亚深蹲', sets: 1, reps: '8-12', unit: 'kg', custom: true }
    ],
    routines: { legs: ['old-squat', 'old-leg-curl'] },
    sessions: [{ id: 'existing', date: '2026-12-01', type: 'legs', items: [
      { exId: 'old-squat', name: '深蹲', unit: 'kg', side: false, sets: [
        { w: '40', r: '8', done: true }, { w: '50', r: '10', done: true }
      ] }
    ] }]
  };
}

function makeHarness(options = {}) {
  const storage = options.storage || new Map([[KEY, JSON.stringify(fixture())]]);
  let now = options.now || Date.parse('2026-12-11T10:00:00+08:00');
  let timerId = 0, failMain = false;
  const intervals = new Map(), events = {}, nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      textContent: '', innerHTML: '', hidden: false, value: '', checked: false,
      classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}
    });
    return nodes.get(selector);
  };
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const document = {
    hidden: false, body: { classList: { toggle() {} } },
    querySelector: node, querySelectorAll: () => [],
    addEventListener: (name, fn) => { events[name] = fn; }
  };
  const context = vm.createContext({
    window: { addEventListener() {}, scrollTo() {} }, document, Date: Clock, confirm: () => true,
    localStorage: {
      getItem: key => storage.get(key) || null,
      setItem: (key, value) => { if (failMain && key === KEY) throw new Error('full'); storage.set(key, value); },
      removeItem: key => storage.delete(key)
    },
    setInterval: fn => { intervals.set(++timerId, fn); return timerId; },
    clearInterval: id => intervals.delete(id), setTimeout: () => ++timerId, clearTimeout() {}
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'catalog.js'), 'utf8'), context);
  vm.runInContext(source, context);
  const click = (action, attrs = {}) => {
    const data = { 'data-action': action, ...attrs };
    events.click({ target: { closest: () => ({ getAttribute: key => key in data ? String(data[key]) : null }) } });
  };
  return {
    app: context.app, catalog: context.window.WorkoutCatalog, storage, intervals, node, click,
    advance: ms => { now += ms; }, now: () => now,
    failMain: () => { failMain = true; },
    visibility: hidden => { document.hidden = hidden; events.visibilitychange(); },
    load: (weight, reps, sets, all = true) => {
      node('#load-w').value = String(weight); node('#load-r').value = String(reps);
      node('#load-sets').value = String(sets); node('#load-all').checked = all;
      context.app.applyLoad();
    }
  };
}
module.exports = { makeHarness, fixture, KEY, DRAFT_KEY };
