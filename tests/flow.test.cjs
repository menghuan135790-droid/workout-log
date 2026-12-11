const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeHarness, fixture, KEY, DRAFT_KEY } = require('./harness.cjs');

test('migration expands the catalogue without rewriting existing IDs, plans or history', () => {
  const before = fixture(), t = makeHarness();
  assert.equal(t.catalog.exercises.length, 71);
  assert.equal(new Set(t.catalog.exercises.map(e => e.id)).size, 71);
  const migrated = JSON.parse(t.storage.get(KEY));
  assert.deepEqual(migrated.sessions, before.sessions);
  assert.deepEqual(migrated.routines, before.routines);
  assert.equal(migrated.exercises.find(e => e.name === '深蹲').id, 'old-squat');
  assert.equal(migrated.exercises.find(e => e.id === 'old-squat').group, 'legs');
  assert.equal(t.app.library().filter(e => e.name === '保加利亚深蹲').length, 1);
  assert.equal(migrated.exercises.filter(e => e.name === '保加利亚深蹲').length, 2);
});

test('body-part filtering and search work together and retain custom movements', () => {
  const t = makeHarness();
  assert.ok(t.app.filter('chest').some(e => e.name === '俯卧撑'));
  assert.ok(!t.app.filter('chest').some(e => e.name === '深蹲'));
  assert.ok(t.app.filter('glutes').some(e => e.name === '罗马尼亚硬拉'));
  assert.ok(t.app.filter('arms', '三头').every(e => e.equipment.includes('三头')));
  assert.equal(t.app.filter('chest', '腿弯举').length, 0);
});

test('start and rest complete planned sets and record only the intervening rest', () => {
  const t = makeHarness();
  t.app.startSession('legs'); t.app.selectExercise(0);
  assert.equal(t.app.get().current.items[0].sets[1].w, '50');
  t.app.primaryAction();
  assert.ok(t.app.get().current.work);
  assert.equal(t.app.get().state.sessions.length, 1);
  t.advance(20000); t.app.primaryAction();
  assert.equal(t.app.get().current.items[0].sets[0].done, true);
  assert.equal(t.app.get().state.sessions.length, 2);
  t.advance(90000); t.app.primaryAction();
  assert.equal(t.app.get().current.items[0].sets[0].restSeconds, 90);
  t.advance(25000); t.app.primaryAction();
  assert.equal(t.app.get().current.focusIndex, null);
  const saved = JSON.parse(t.storage.get(KEY)).sessions.find(s => s.id !== 'existing');
  assert.equal(saved.items[0].sets.length, 2);
  assert.equal(saved.items[0].sets[0].restSeconds, 90);
  assert.equal(saved.items[0].sets[1].restSeconds, undefined);
  assert.equal(saved.items[0].sets[1].w, '50');
});

test('a quick double tap cannot complete a set immediately after starting it', () => {
  const t = makeHarness(); t.app.startSession('legs'); t.app.selectExercise(0);
  t.app.primaryAction(); t.app.primaryAction();
  assert.equal(t.app.get().current.items[0].sets[0].done, false);
  t.advance(500); t.app.primaryAction();
  assert.equal(t.app.get().current.items[0].sets[0].done, true);
});

test('new weighted exercises request a weight once instead of inventing a result', () => {
  const t = makeHarness(); t.app.get().state.routines.push = ['lib-machine-chest-press'];
  t.app.startSession('push'); t.app.selectExercise(0);
  t.app.startWork();
  assert.equal(t.app.get().sheetMode, 'load');
  assert.equal(t.app.get().current.work, null);
  assert.equal(t.app.get().state.sessions.length, 1);
  t.load(25, 10, 3);
  assert.ok(t.app.get().current.work);
  t.advance(15000); t.app.completeWork();
  assert.equal(t.app.get().current.items[0].sets[0].w, '25');
  assert.equal(t.app.get().current.items[0].sets[0].r, '10');
  assert.equal(t.app.get().current.items[0].sets.length, 3);
});

test('zero external weight is a valid completed bodyweight set', () => {
  const t = makeHarness(); t.app.startSession('legs'); t.app.selectExercise(0);
  t.load(0, 12, 2); t.app.startWork(); t.advance(10000); t.app.completeWork();
  const saved = t.app.snapshot(), totals = t.app.totals(saved);
  assert.equal(saved.items[0].sets[0].w, '0');
  assert.equal(totals.sets, 1); assert.equal(totals.kg, 0);
});

test('changing volume preserves completed sets and applies to future sets', () => {
  const t = makeHarness(); t.app.startSession('legs'); t.app.selectExercise(0);
  t.app.startWork(); t.advance(15000); t.app.completeWork();
  t.load(55, 9, 3);
  const sets = t.app.get().current.items[0].sets;
  assert.equal(sets[0].w, '40'); assert.equal(sets[0].r, '8');
  assert.equal(sets[1].w, '55'); assert.equal(sets[2].w, '55');
  assert.equal(t.app.snapshot().items[0].sets.length, 1);
});

test('a running set cannot be removed by reducing the planned set count', () => {
  const t = makeHarness(); t.app.startSession('legs'); t.app.selectExercise(0);
  t.app.startWork(); t.advance(10000); t.app.completeWork();
  t.app.startWork(); t.load(50, 10, 1);
  assert.equal(t.app.get().current.items[0].sets.length, 2);
  assert.equal(t.app.get().current.work.setIndex, 1);
});

test('background and reload preserve training, rest time and already autosaved sets', () => {
  const t = makeHarness(); t.app.startSession('legs'); t.app.selectExercise(0);
  t.app.startWork(); t.advance(15000); t.app.completeWork();
  t.visibility(true); assert.equal(t.intervals.size, 0); t.advance(123000);
  const next = makeHarness({ storage: t.storage, now: t.now() });
  assert.equal(next.app.get().current.items[0].sets[0].done, true);
  assert.equal(next.app.restSeconds(), 123);
  next.app.selectExercise(0); next.app.startWork();
  assert.equal(next.app.get().current.items[0].sets[0].restSeconds, 123);
  const again = makeHarness({ storage: next.storage, now: next.now() + 20000 });
  assert.ok(again.app.get().current.work);
  again.app.selectExercise(0); again.app.completeWork();
  assert.equal(again.app.snapshot().items[0].sets.length, 2);
});

test('switching plans reuses the most recent just-completed session', () => {
  const t = makeHarness(); t.app.startSession('legs'); t.app.selectExercise(0);
  t.load(65, 8, 2); t.app.startWork(); t.advance(15000); t.app.completeWork();
  t.app.startSession('legs');
  assert.equal(t.app.get().current.items[0].sets[0].w, '65');
  assert.equal(t.app.get().state.sessions.length, 2);
});

test('undo removes only the mistaken current set and preserves older sessions', () => {
  const t = makeHarness(); t.app.startSession('legs'); t.app.selectExercise(0);
  t.app.startWork(); t.advance(10000); t.app.completeWork(); t.app.undoLast();
  assert.equal(t.app.get().current.items[0].sets[0].done, false);
  assert.equal(t.app.get().rest, null);
  assert.equal(t.app.get().state.sessions.length, 1);
  assert.equal(t.app.get().state.sessions[0].id, 'existing');
});

test('storage failure keeps the draft and prevents finishing or switching away', () => {
  const t = makeHarness(); t.app.startSession('legs'); t.app.selectExercise(0);
  t.app.startWork(); const before = t.storage.get(KEY); t.failMain();
  t.advance(20000); t.app.completeWork();
  const id = t.app.get().current.id;
  t.app.finishSession(); assert.equal(t.app.get().current.id, id);
  t.app.startSession('push'); assert.equal(t.app.get().current.id, id);
  assert.equal(t.storage.get(KEY), before); assert.ok(t.storage.has(DRAFT_KEY));
  assert.equal(t.app.exportState().sessions.find(s => s.id === id).items[0].sets.length, 1);
});

test('finishing clears transient timing but keeps the already saved workout', () => {
  const t = makeHarness(); t.app.startSession('legs'); t.app.selectExercise(0);
  t.app.startWork(); t.advance(10000); t.app.completeWork(); t.app.finishSession();
  assert.equal(t.app.get().current, null); assert.equal(t.storage.has(DRAFT_KEY), false);
  assert.equal(t.app.get().state.sessions.length, 2); assert.equal(t.intervals.size, 0);
});

test('renaming a movement keeps its identity and history through later migrations', () => {
  const t = makeHarness(), ex = t.app.get().state.exercises.find(e => e.id === 'old-squat');
  const identity = ex.canonicalId; ex.name = '我的深蹲'; t.app.normalize();
  assert.equal(ex.canonicalId, identity); assert.equal(t.app.lastSets(ex).sets[0].w, '40');
});

test('duration exercises record elapsed seconds or minutes when rest is pressed', () => {
  const t = makeHarness();
  t.app.get().state.routines.timed = ['lib-plank', 'lib-incline-walk'];
  t.app.startSession('timed'); t.app.selectExercise(0); t.app.startWork();
  t.advance(45000); t.app.completeWork(); assert.equal(t.app.snapshot().items[0].sets[0].w, '45');
  t.app.selectExercise(1); t.app.startWork(); t.advance(90000); t.app.completeWork();
  assert.equal(t.app.snapshot().items[1].sets[0].w, '1.5');
});

test('old timer drafts remain resumable without rewriting their completed rows', () => {
  const original = fixture(), done = { w: '0', r: '10', done: true };
  const storage = new Map([[KEY, JSON.stringify(original)], [DRAFT_KEY, JSON.stringify({
    current: { id: 'old-draft', date: '2026-12-11', type: 'legs', items: [{ exId: 'old-squat', name: '深蹲', unit: 'kg', sets: [done, { w: '', r: '', done: false }] }] },
    rest: { startedAt: Date.parse('2026-12-11T09:59:00+08:00'), stoppedAt: null, itemIndex: 0, setIndex: 0 }
  })]]);
  const t = makeHarness({ storage });
  assert.equal(t.app.restSeconds(), 60); assert.equal(t.app.get().current.items[0].sets[0].w, '0');
  assert.equal(t.app.get().current.items[0].sets[1].w, '50');
  assert.equal(t.app.get().state.sessions.length, 1);
});

test('import merges new records, skips duplicates, and never overwrites existing rows', () => {
  const t = makeHarness(), incoming = fixture(); incoming.sessions[0].items[0].sets[0].w = '999';
  incoming.sessions.push({ id: 'new-record', date: '2026-12-02', type: 'free', items: [] });
  assert.equal(t.app.mergeImport(incoming), 1);
  assert.equal(t.app.get().state.sessions[0].items[0].sets[0].w, '40');
  assert.equal(t.app.mergeImport(incoming), 0);
  assert.throws(() => t.app.mergeImport({ exercises: [], sessions: [null] }));
});
