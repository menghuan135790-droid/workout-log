(function () {
  'use strict';
  var KEY = 'dsh-workout-v2', DRAFT_KEY = KEY + '-draft';
  var catalog = window.WorkoutCatalog;
  var state, current = null, rest = null, ticker = null;
  var view = 'train', detailId = null, showPlans = false;
  var sheetMode = null, pickerTarget = 'train', libraryGroup = 'all', libraryQuery = '';
  var editId = null, planDraft = null, requireStart = false, actionLockUntil = 0;
  var ROUTINES = { push: ['推日', '胸 · 肩 · 三头'], pull: ['拉日', '背 · 后束 · 二头'], legs: ['腿日', '腿 · 臀'], cardio: ['有氧', '按实际时长记录'] };

  function $(s) { return document.querySelector(s); }
  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  function uid(p) { return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(s) { var n = Number(String(s == null ? '' : s).trim()); return isFinite(n) ? n : 0; }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function elapsed(seconds) { seconds = Math.max(0, Math.floor(seconds)); var h = Math.floor(seconds / 3600); return (h ? h + ':' : '') + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60); }
  function groupName(id) { var g = catalog.groups.find(function (x) { return x[0] === id; }); return g ? g[1] : '自定义'; }
  function planName(id) { return (state.planNames || {})[id] || (ROUTINES[id] || [])[0] || (id === 'free' ? '自由训练' : '训练'); }
  function toast(s) { $('#toast').textContent = s; $('#toast').classList.add('on'); clearTimeout(toast.timer); toast.timer = setTimeout(function () { $('#toast').classList.remove('on'); }, 2400); }
  function button(action, label, cls, attrs) { return '<button class="' + (cls || 'btn ghost') + '" data-action="' + action + '" ' + (attrs || '') + '>' + label + '</button>'; }
  function findEx(id) { return state.exercises.find(function (e) { return e.id === id; }); }
  function identity(e) { return e.canonicalId || e.id || e.name; }
  function library() { var seen = {}; return state.exercises.filter(function (e) { var key = identity(e); if (e.hidden || seen[key]) return false; seen[key] = true; return true; }); }
  function nameIds(names) { return names.map(function (name) { var ex = state.exercises.find(function (e) { return e.name === name; }); return ex && ex.id; }).filter(Boolean); }
  function defaultRoutines() { return { push: nameIds(['器械推胸', '坐姿推举', '侧平举', '绳索下压']), pull: nameIds(['高位下拉', '器械单臂划船', '面拉', '绳索弯举']), legs: nameIds(['罗马尼亚硬拉', '器械腿举', '腿弯举', '提踵']), cardio: nameIds(['坡度快走', '椭圆或单车']) }; }
  function defaultState() { return { exercises: copy(catalog.exercises), routines: null, sessions: [], planNames: {} }; }
  function normalize() {
    state.planNames = state.planNames || {};
    state.hiddenCatalog = state.hiddenCatalog || [];
    state.exercises.forEach(function (e) { if (!e.id) e.id = uid('e'); if (!e.group) e.group = 'other'; });
    catalog.exercises.forEach(function (base) {
      var matches = state.exercises.filter(function (e) { return e.canonicalId ? e.canonicalId === base.id : e.name === base.name || e.id === base.id; });
      if (!matches.length && state.hiddenCatalog.indexOf(base.id) < 0) { state.exercises.push(copy(base)); matches = [state.exercises[state.exercises.length - 1]]; }
      matches.forEach(function (e) {
        e.canonicalId = base.id;
        if (e.group === 'other' && !e.groupEdited) e.group = base.group;
        if (!e.groups) e.groups = copy(base.groups);
        if (!e.equipment) e.equipment = base.equipment;
        if (e.bodyweight == null) e.bodyweight = base.bodyweight;
        if (e.sets == null) e.sets = base.sets;
        if (!e.reps) e.reps = base.reps;
        if (!e.unit) e.unit = base.unit;
      });
    });
    if (!state.routines || typeof state.routines !== 'object' || Array.isArray(state.routines)) state.routines = defaultRoutines();
    Object.keys(state.routines).forEach(function (id) { if (!Array.isArray(state.routines[id])) state.routines[id] = []; });
  }
  function migrateV1(old) {
    state = defaultState(); normalize();
    (old.sessions || []).forEach(function (s) {
      var saved = copy(s); saved.id = saved.id || uid('S'); saved.date = saved.date || todayStr(); saved.type = saved.type || 'free';
      saved.items = (saved.items || []).map(function (it) {
        var ex = state.exercises.find(function (e) { return e.name === it.name; });
        if (!ex) { ex = { id: uid('e'), name: it.name, group: 'other', sets: 3, reps: '8-12', unit: 'kg', custom: true, side: !!it.side }; state.exercises.push(ex); }
        it.exId = ex.id; it.unit = it.unit || 'kg'; return it;
      }); state.sessions.push(saved);
    });
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY), old = !raw && localStorage.getItem('dsh-workout-v1');
      if (old) migrateV1(JSON.parse(old));
      else { var parsed = raw && JSON.parse(raw); state = parsed && Array.isArray(parsed.exercises) ? parsed : defaultState(); }
      if (!Array.isArray(state.sessions)) state.sessions = [];
      normalize(); persist();
    } catch (e) { state = defaultState(); normalize(); toast('原数据读取失败，请保留备份后重试'); }
  }
  function persist() { try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { toast('保存失败，当前训练仍保留在页面中'); return false; } }
  function persistDraft() {
    try { if (current) localStorage.setItem(DRAFT_KEY, JSON.stringify({ current: current, rest: rest })); else localStorage.removeItem(DRAFT_KEY); }
    catch (e) { toast('草稿保存失败，请先导出备份'); }
  }
  function validSet(it, st) {
    if (it.unit === 'min' || it.unit === 'sec') return num(st.w) > 0;
    return String(st.w == null ? '' : st.w).trim() !== '' && isFinite(Number(st.w)) && num(st.w) >= 0 && Number.isInteger(num(st.r)) && num(st.r) > 0;
  }
  function lastSets(ex) {
    var sessions = state.sessions.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : state.sessions.indexOf(b) - state.sessions.indexOf(a); });
    for (var i = 0; i < sessions.length; i++) {
      if (current && sessions[i].id === current.id) continue;
      var items = sessions[i].items || [];
      for (var j = items.length - 1; j >= 0; j--) {
        var it = items[j], oldEx = findEx(it.exId);
        if (it.unit !== ex.unit || !(it.exId === ex.id || (oldEx && identity(oldEx) === identity(ex)) || it.name === ex.name)) continue;
        var sets = (it.sets || []).filter(function (st) { return st.done !== false && validSet(it, st); });
        if (sets.length) return { date: sessions[i].date, sets: sets };
      }
    } return null;
  }
  function buildItem(ex) {
    var last = lastSets(ex), sets = [], count = Math.max(1, Math.min(20, Number(ex.sets) || 3));
    for (var i = 0; i < count; i++) {
      var prior = last && (last.sets[i] || last.sets[last.sets.length - 1]);
      var w = prior ? prior.w : ex.targetWeight != null ? ex.targetWeight : ex.bodyweight ? '0' : '';
      if (ex.unit !== 'kg' && num(w) <= 0) w = String(parseFloat(ex.reps) || (ex.unit === 'sec' ? 30 : 20));
      sets.push({ w: String(w), r: ex.unit === 'kg' ? String(prior ? prior.r : ex.targetReps || parseInt(ex.reps, 10) || 8) : '', done: false });
    }
    return { exId: ex.id, name: ex.name, unit: ex.unit || 'kg', side: !!ex.side, bodyweight: !!ex.bodyweight, group: ex.group, sets: sets };
  }
  function snapshot() {
    if (!current) return null;
    var items = current.items.map(function (it) { var saved = copy(it); saved.sets = saved.sets.filter(function (st) { return st.done && validSet(it, st); }); return saved; }).filter(function (it) { return it.sets.length; });
    return { id: current.id, date: current.date, type: current.type, planName: current.planName || planName(current.type), items: items };
  }
  function checkpoint() {
    if (!current) return true;
    var saved = snapshot(), previous = state.sessions;
    state.sessions = previous.filter(function (s) { return s.id !== current.id; });
    if (saved.items.length) state.sessions.push(saved);
    state.sessions.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    if (!persist()) { state.sessions = previous; persistDraft(); return false; }
    persistDraft(); return true;
  }
  function restoreDraft() {
    try {
      var draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
      if (!draft || !draft.current || !draft.current.id || !Array.isArray(draft.current.items)) return;
      if (!draft.current.items.every(function (it) { return it && Array.isArray(it.sets); })) return;
      current = draft.current; current.focusIndex = null;
      current.items.forEach(function (it) {
        var ex = findEx(it.exId) || { id: it.exId, name: it.name, unit: it.unit, sets: it.sets.length || 3, reps: '8-12', bodyweight: it.bodyweight };
        var defaults = buildItem(ex).sets;
        it.sets.forEach(function (st, i) { if (st.done) return; var d = defaults[i] || defaults[0]; if (!String(st.w == null ? '' : st.w).trim()) st.w = d.w; if (it.unit === 'kg' && !num(st.r)) st.r = d.r; });
      });
      var r = draft.rest;
      if (r && typeof r.startedAt === 'number' && isFinite(r.startedAt) && (r.stoppedAt === null || (typeof r.stoppedAt === 'number' && isFinite(r.stoppedAt)))) rest = r;
      var work = current.work;
      if (work && (!current.items[work.itemIndex] || !current.items[work.itemIndex].sets[work.setIndex] || current.items[work.itemIndex].sets[work.setIndex].done || !isFinite(work.startedAt))) current.work = null;
      if (current.date < todayStr() && checkpoint()) { current = null; rest = null; persistDraft(); }
    } catch (e) { current = null; rest = null; }
  }
  function restSeconds() { return rest ? Math.max(0, Math.floor(((rest.stoppedAt == null ? Date.now() : rest.stoppedAt) - rest.startedAt) / 1000)) : 0; }
  function restSet() { var it = current && rest && rest.itemIndex != null && current.items[rest.itemIndex]; return it && it.sets[rest.setIndex]; }
  function startRest(i, s) { rest = { startedAt: Date.now(), stoppedAt: null, itemIndex: i, setIndex: s }; }
  function stopRest() { if (!rest || rest.stoppedAt != null) return; rest.stoppedAt = Date.now(); var st = restSet(); if (st && st.done) st.restSeconds = restSeconds(); }
  function nextSet(it) { return it.sets.findIndex(function (st) { return !st.done; }); }
  function doneCount(it) { return (it.sets || []).filter(function (st) { return st.done !== false && validSet(it, st); }).length; }
  function currentDone() { return current ? current.items.reduce(function (n, it) { return n + it.sets.filter(function (st) { return st.done; }).length; }, 0) : 0; }
  function startSession(type) {
    if (current && !checkpoint()) return;
    current = null;
    current = { id: uid('S'), date: todayStr(), type: type, planName: planName(type), focusIndex: null, work: null,
      items: (state.routines[type] || []).map(findEx).filter(Boolean).map(buildItem) };
    rest = null; showPlans = false; view = 'train'; render(); window.scrollTo(0, 0);
  }
  function selectExercise(index) { if (!current || !current.items[index]) return; current.focusIndex = index; view = 'train'; render(); window.scrollTo(0, 0); }
  function startWork() {
    if (!current || current.focusIndex == null) return;
    var i = current.focusIndex, it = current.items[i], s = nextSet(it);
    if (s < 0) { current.focusIndex = null; render(); return; }
    if (!validSet(it, it.sets[s])) { requireStart = true; openSheet('load'); return; }
    stopRest();
    current.work = { itemIndex: i, setIndex: s, startedAt: Date.now() };
    checkpoint(); render();
  }
  function completeWork() {
    var work = current && current.work;
    if (!work || work.itemIndex !== current.focusIndex) return;
    var it = current.items[work.itemIndex], st = it.sets[work.setIndex];
    if (it.unit !== 'kg') { var seconds = Math.max(1, Math.round((Date.now() - work.startedAt) / 1000)); st.w = String(it.unit === 'min' ? Math.round(seconds / 60 * 100) / 100 : seconds); }
    st.done = true; st.startedAt = work.startedAt; st.completedAt = Date.now();
    current.work = null; startRest(work.itemIndex, work.setIndex);
    if (nextSet(it) < 0) current.focusIndex = null;
    checkpoint(); render();
  }
  function primaryAction() {
    if (Date.now() < actionLockUntil) return;
    actionLockUntil = Date.now() + 350;
    if (current && current.work && current.work.itemIndex === current.focusIndex) completeWork(); else startWork();
  }
  function finishSession() { if (!current || !checkpoint()) return; current = null; rest = null; showPlans = false; view = 'train'; render(); }
  function undoLast() {
    if (!current || current.focusIndex == null || current.work) return;
    var i = current.focusIndex, it = current.items[i], s = -1;
    it.sets.forEach(function (st, index) { if (st.done) s = index; });
    if (s < 0) return;
    it.sets[s].done = false; delete it.sets[s].restSeconds; delete it.sets[s].startedAt; delete it.sets[s].completedAt;
    if (rest && rest.itemIndex === i && rest.setIndex === s) rest = null;
    checkpoint(); closeSheet(); render();
  }
  function loadText(it, st) {
    if (!st) return '已完成';
    if (it.unit === 'min' || it.unit === 'sec') return esc(st.w) + ' <small>' + (it.unit === 'sec' ? '秒' : '分钟') + '</small>';
    var w = String(st.w == null ? '' : st.w).trim();
    return (!w ? '<small>重量待设置</small>' : num(w) === 0 ? '自重' : esc(w) + ' <small>kg</small>') + ' <small>×</small> ' + esc(st.r) + ' <small>次' + (it.side ? ' / 每边' : '') + '</small>';
  }
  function totals(s) { var kg = 0, sets = 0, seconds = 0; (s.items || []).forEach(function (it) { (it.sets || []).forEach(function (st) { if (st.done === false || !validSet(it, st)) return; sets++; if (it.unit === 'kg') kg += num(st.w) * num(st.r); else seconds += num(st.w) * (it.unit === 'min' ? 60 : 1); }); }); return { kg: kg, sets: sets, seconds: seconds }; }
  function totalText(t) { var a = []; if (t.kg) a.push(Math.round(t.kg).toLocaleString() + ' kg'); if (t.seconds) a.push(Math.round(t.seconds / 60 * 10) / 10 + ' 分钟'); return a.join(' · ') || t.sets + ' 组'; }

  function renderPlans() {
    var h = '';
    if (current) h += '<div class="card row"><div><div class="strong">' + esc(current.planName || planName(current.type)) + '</div><div class="sub">已完成 ' + currentDone() + ' 组</div></div>' + button('resume', '继续训练', 'btn small') + '</div>';
    h += '<div class="eyebrow">选择训练计划</div><div class="grid">';
    Object.keys(state.routines).forEach(function (id) { h += button('plan', '<span class="strong">' + esc(planName(id)) + '</span><span class="sub">' + esc((ROUTINES[id] || [])[1] || '自定义计划') + ' · ' + state.routines[id].length + ' 个动作</span>', 'plan', 'data-id="' + esc(id) + '"'); });
    h += button('plan', '<span class="strong">自由训练</span><span class="sub">按部位挑动作</span>', 'plan free', 'data-id="free"') + '</div>';
    return h;
  }
  function renderOverview() {
    var planned = current.items.reduce(function (n, it) { return n + it.sets.length; }, 0), completed = currentDone();
    var h = '<div class="card"><div class="row"><div><div class="strong">' + esc(current.planName || planName(current.type)) + '</div><div class="sub">' + current.date + ' · 已完成 ' + completed + ' / ' + planned + ' 组</div></div>' + button('pick-plan', '更换计划', 'textbtn') + '</div><div class="progress-track"><div class="progress-fill" style="width:' + (planned ? Math.round(completed / planned * 100) : 0) + '%"></div></div></div>';
    if (rest && rest.stoppedAt == null) h += '<div class="rest-strip"><span class="sub">休息中 · 选好动作后点开始</span><span class="clock" data-clock="rest">' + elapsed(restSeconds()) + '</span></div>';
    h += '<div class="eyebrow">选择动作</div>';
    current.items.forEach(function (it, i) {
      var done = it.sets.filter(function (st) { return st.done; }).length, ex = findEx(it.exId), working = current.work && current.work.itemIndex === i;
      h += button('select', '<div class="grow"><div class="strong">' + esc(it.name) + '</div><div class="sub">' + esc(groupName((ex || it).group)) + (it.side ? ' · 每边记录' : '') + '</div><div class="progress">' + (working ? '本组进行中' : done === it.sets.length ? '✓ 已完成 ' + done + ' 组' : done + ' / ' + it.sets.length + ' 组') + '</div></div><span class="arrow">›</span>', 'exercise' + (done === it.sets.length ? ' done' : ''), 'data-index="' + i + '"');
    });
    if (!current.items.length) h += '<div class="empty">按训练部位添加动作，就可以开始。</div>';
    h += '<div class="section-actions">' + button('add-ex', '＋ 添加动作', 'btn ghost full') + '</div>';
    h += '<div class="row"><span class="sub">每组完成后自动保存</span>' + button('finish', '结束本次训练', 'textbtn') + '</div>';
    return h;
  }
  function renderFocus() {
    var i = current.focusIndex, it = current.items[i], ex = findEx(it.exId) || it, n = nextSet(it), work = current.work && current.work.itemIndex === i;
    var last = lastSets(ex), st = n >= 0 ? it.sets[n] : null;
    var h = '<div class="card focus-hero"><span class="badge">' + esc(groupName(ex.group)) + '</span><h2>' + esc(it.name) + '</h2><div class="meta">' + esc(ex.equipment || '') + (it.side ? ' · 重量与次数按每边填写' : '') + '</div><div class="set-label">' + (n < 0 ? '这个动作已完成' : '第 ' + (n + 1) + ' / ' + it.sets.length + ' 组' + (work ? ' · 训练中' : ' · 本组计划')) + '</div><div class="load">' + loadText(it, st) + '</div>';
    if (last) h += '<div class="last">沿用上次记录 · ' + last.date + '</div>';
    h += '<div class="setdots">' + it.sets.map(function (s, index) { return '<span class="setdot' + (s.done ? ' done' : index === n ? ' active' : '') + '">' + (s.done ? '✓' : index + 1) + '</span>'; }).join('') + '</div></div>';
    var done = it.sets.filter(function (s) { return s.done; });
    if (done.length) h += '<div class="card"><details><summary>已完成 ' + done.length + ' 组</summary>' + setRows(it, true) + '</details></div>';
    return h;
  }
  function setRows(it, completedOnly) { var h = ''; (it.sets || []).forEach(function (st, i) { if (completedOnly && !st.done) return; var v = it.unit === 'kg' ? (num(st.w) === 0 ? '自重' : esc(st.w) + ' kg') + ' × ' + esc(st.r) + ' 次' : esc(st.w) + (it.unit === 'sec' ? ' 秒' : ' 分钟'); if (st.restSeconds != null) v += ' · 休息 ' + elapsed(num(st.restSeconds)); h += '<div class="record-row"><span>第 ' + (i + 1) + ' 组</span><span>' + v + '</span></div>'; }); return h; }
  function renderHistory() {
    if (!state.sessions.length) return '<div class="empty">完成一组后，记录就会自动出现在这里。</div>';
    return state.sessions.slice().reverse().map(function (s) { var t = totals(s); return button('detail', '<div class="row"><div><div class="strong">' + esc(s.planName || planName(s.type)) + '</div><div class="sub">' + esc(s.date) + ' · ' + t.sets + ' 组' + (current && s.id === current.id ? ' · 进行中' : '') + '</div></div><span class="value">' + totalText(t) + '</span></div>', 'history', 'data-id="' + esc(s.id) + '"'); }).join('');
  }
  function renderDetail(s) {
    var t = totals(s), h = button('history-back', '‹ 返回记录', 'back') + '<div class="card"><h2>' + esc(s.planName || planName(s.type)) + '</h2><div class="sub">' + esc(s.date) + ' · ' + t.sets + ' 组 · ' + totalText(t) + '</div></div>';
    (s.items || []).forEach(function (it) { h += '<div class="card"><div class="strong">' + esc(it.name) + (it.side ? '（每边）' : '') + '</div>' + setRows(it, false) + '</div>'; });
    if (current && current.id === s.id) h += button('resume', '继续这次训练', 'btn full');
    h += '<div class="section-actions">' + button('delete-session', '删除这条记录', 'btn danger', 'data-id="' + esc(s.id) + '"') + '</div>'; return h;
  }
  function renderSettings() { return '<div class="card"><h2>训练设置</h2>' + button('library', '<span>动作库</span><span class="sub">' + library().length + ' 个动作 ›</span>', 'settings-row') + button('plans', '<span>管理训练计划</span><span class="sub">›</span>', 'settings-row') + '</div><div class="card"><h2>数据备份</h2>' + button('backup', '<span>导出备份文件</span><span class="sub">›</span>', 'settings-row') + button('import', '<span>导入备份文件</span><span class="sub">›</span>', 'settings-row') + '<div class="sub" style="padding-top:12px">记录保存在这台设备上，备份文件可存到“文件”或 iCloud 云盘。</div></div>'; }
  function renderDock() {
    var dock = $('#dock'), focused = view === 'train' && current && current.focusIndex != null && !showPlans;
    dock.hidden = !focused; if (!focused) { dock.innerHTML = ''; return; }
    var it = current.items[current.focusIndex], n = nextSet(it), work = current.work && current.work.itemIndex === current.focusIndex;
    var label = work ? '本组训练中' : rest && rest.stoppedAt == null ? '已休息' : n < 0 ? '动作已完成' : '准备开始';
    dock.innerHTML = '<div class="inner"><div class="dock-clock"><div><div class="clock-label" id="clocklabel">' + label + '</div><div class="clock" id="focusclock" role="timer" aria-live="off">00:00</div></div>' + button('adjust', '调整训练量', 'btn ghost small') + '</div>' + button(n < 0 ? 'back-exercise' : 'primary', n < 0 ? '选择其他动作' : work ? '休息' : '开始', 'btn' + (work ? ' resting' : ''), 'id="primary"') + '</div>';
  }
  function updateClocks() {
    var active = !document.hidden && current && (current.work || (rest && rest.stoppedAt == null));
    if (active && !ticker) ticker = setInterval(updateClocks, 1000);
    else if (!active && ticker) { clearInterval(ticker); ticker = null; }
    var node = $('#focusclock');
    if (node && current) { var work = current.work && current.work.itemIndex === current.focusIndex; node.textContent = elapsed(work ? (Date.now() - current.work.startedAt) / 1000 : rest && rest.stoppedAt == null ? restSeconds() : 0); }
    document.querySelectorAll('[data-clock="rest"]').forEach(function (e) { e.textContent = elapsed(restSeconds()); });
  }
  function render() {
    var focus = view === 'train' && current && current.focusIndex != null && !showPlans;
    document.body.classList.toggle('focused', !!focus);
    $('#header').innerHTML = focus ? '<div class="focus-header">' + button('back-exercise', '‹ 动作', 'back') + '<h1>' + esc(current.planName || planName(current.type)) + '</h1></div>' : '<h1>' + (view === 'train' ? '训练记录' : view === 'history' ? '记录' : view === 'detail' ? '训练详情' : '设置') + '</h1><span class="date">' + todayStr() + '</span>';
    if (view === 'train') $('#view').innerHTML = !current || showPlans ? renderPlans() : focus ? renderFocus() : renderOverview();
    else if (view === 'history') $('#view').innerHTML = renderHistory();
    else if (view === 'detail') { var s = state.sessions.find(function (x) { return x.id === detailId; }); if (!s) { view = 'history'; return render(); } $('#view').innerHTML = renderDetail(s); }
    else $('#view').innerHTML = renderSettings();
    document.querySelectorAll('[data-tab]').forEach(function (e) { e.classList.toggle('on', e.getAttribute('data-tab') === (view === 'detail' ? 'history' : view)); });
    renderDock(); updateClocks(); persistDraft();
  }

  function openSheet(mode) { sheetMode = mode; renderSheet(); $('#sheetwrap').hidden = false; }
  function closeSheet() { sheetMode = null; $('#sheetwrap').hidden = true; requireStart = false; }
  function sheetHead(title, back) { return '<div class="row sheet-head"><h2>' + title + '</h2>' + button(back ? 'sheet-back' : 'close-sheet', back ? '返回' : '关闭', 'textbtn') + '</div>'; }
  function openPicker(target) { pickerTarget = target; libraryGroup = 'all'; libraryQuery = ''; openSheet('picker'); }
  function filteredLibrary() { var q = libraryQuery.trim().toLowerCase(); return library().filter(function (e) { return (libraryGroup === 'all' || e.group === libraryGroup || (!e.groupEdited && (e.groups || []).indexOf(libraryGroup) >= 0)) && (!q || (e.name + ' ' + (e.equipment || '') + ' ' + groupName(e.group)).toLowerCase().indexOf(q) >= 0); }); }
  function renderLibraryList() {
    var list = filteredLibrary();
    if (!list.length) return '<div class="empty">没有找到动作，可以新建一个。</div>';
    return list.map(function (e) { var selected = pickerTarget === 'plan' && planDraft.ids.some(function (id) { var p = findEx(id); return p && identity(p) === identity(e); }); return button('pick', '<div class="grow"><div>' + esc(e.name) + '</div><div class="sub">' + esc(groupName(e.group)) + ' · ' + esc(e.equipment || (e.custom ? '自建动作' : '')) + '</div></div><span class="add">' + (pickerTarget === 'library' ? '›' : selected ? '✓' : '＋') + '</span>', 'library-row', 'data-id="' + esc(e.id) + '"'); }).join('');
  }
  function groupOptions(value) { return catalog.groups.map(function (g) { return '<option value="' + g[0] + '"' + (value === g[0] ? ' selected' : '') + '>' + g[1] + '</option>'; }).join(''); }
  function field(label, id, value, inputmode, hint) { return '<div class="field"><label for="' + id + '">' + label + '</label><input id="' + id + '" type="text" inputmode="' + (inputmode || 'text') + '" value="' + esc(value) + '">' + (hint ? '<div class="hint">' + hint + '</div>' : '') + '</div>'; }
  function renderSheet() {
    var h = '';
    if (sheetMode === 'picker') {
      h = sheetHead(pickerTarget === 'library' ? '动作库' : '选择动作', pickerTarget === 'plan');
      h += '<input class="search" id="library-search" aria-label="搜索动作" placeholder="搜索动作或器械" value="' + esc(libraryQuery) + '"><div class="chips">' + button('group', '全部', 'chip' + (libraryGroup === 'all' ? ' on' : ''), 'data-id="all"');
      catalog.groups.forEach(function (g) { h += button('group', g[1], 'chip' + (libraryGroup === g[0] ? ' on' : ''), 'data-id="' + g[0] + '"'); });
      h += '</div><div id="library-list">' + renderLibraryList() + '</div><div class="section-actions">' + button('new-ex', '＋ 新建动作', 'btn ghost full') + '</div>';
    } else if (sheetMode === 'load' && current && current.focusIndex != null) {
      var it = current.items[current.focusIndex], n = nextSet(it), st = it.sets[Math.max(0, n)], min = it.sets.filter(function (s) { return s.done; }).length;
      h = sheetHead('调整训练量') + '<div class="sub">' + esc(it.name) + ' · 已完成的组保持原记录</div>';
      if (it.unit === 'kg') h += '<div class="fields">' + field('本组重量（kg）', 'load-w', st.w, 'decimal', '自重或无额外负重填 0') + field('本组次数' + (it.side ? '（每边）' : ''), 'load-r', st.r, 'numeric') + '</div>';
      else h += field('目标时长（' + (it.unit === 'sec' ? '秒' : '分钟') + '）', 'load-w', st.w, 'decimal', '休息时按实际训练时长记录');
      h += field('这个动作共几组', 'load-sets', it.sets.length, 'numeric');
      h += '<label class="checkline"><input type="checkbox" id="load-all" checked>同样用于后续未完成组</label>';
      h += '<div class="sheet-footer">' + button('close-sheet', '取消', 'btn ghost') + button('save-load', requireStart ? '保存并开始' : '保存', 'btn') + '</div>';
      if (min) h += button('undo', '撤销上一组完成记录', 'textbtn', current.work ? 'disabled' : '');
    } else if (sheetMode === 'editor') {
      var ex = editId && findEx(editId) || { name: '', group: libraryGroup === 'all' ? 'other' : libraryGroup, sets: 3, reps: '8-12', unit: 'kg', side: false, bodyweight: false };
      h = sheetHead(editId ? '编辑动作' : '新建动作', true) + field('动作名称', 'ex-name', ex.name);
      h += '<div class="field"><label for="ex-group">训练部位</label><select id="ex-group">' + groupOptions(ex.group) + '</select></div>';
      h += '<div class="field"><label for="ex-unit">记录方式</label><select id="ex-unit"><option value="kg"' + (ex.unit === 'kg' ? ' selected' : '') + '>重量 × 次数</option><option value="sec"' + (ex.unit === 'sec' ? ' selected' : '') + '>秒数计时</option><option value="min"' + (ex.unit === 'min' ? ' selected' : '') + '>分钟计时</option></select></div>';
      h += '<div class="fields">' + field('默认组数', 'ex-sets', ex.sets, 'numeric') + field('默认次数 / 时长', 'ex-reps', ex.reps, 'text') + '</div><label class="checkline"><input id="ex-side" type="checkbox"' + (ex.side ? ' checked' : '') + '>按每边记录</label><label class="checkline"><input id="ex-body" type="checkbox"' + (ex.bodyweight ? ' checked' : '') + '>自重动作（默认 0 kg 额外负重）</label>';
      h += button('save-ex', '保存动作', 'btn full');
      if (editId) h += button('hide-ex', '从动作库移除', 'textbtn');
    } else if (sheetMode === 'plans') {
      h = sheetHead('管理训练计划');
      Object.keys(state.routines).forEach(function (id) { h += button('edit-plan', '<span>' + esc(planName(id)) + '</span><span class="sub">' + state.routines[id].length + ' 个动作 ›</span>', 'settings-row', 'data-id="' + esc(id) + '"'); });
      h += '<div class="section-actions">' + button('new-plan', '＋ 新建计划', 'btn ghost full') + '</div>';
    } else if (sheetMode === 'plan' && planDraft) {
      h = sheetHead('编辑训练计划', true) + field('计划名称', 'plan-name', planDraft.name);
      planDraft.ids.forEach(function (id, i) { var e = findEx(id); if (!e) return; h += '<div class="plan-row"><span class="grow">' + esc(e.name) + '</span>' + button('plan-up', '↑', 'textbtn', 'data-index="' + i + '" aria-label="上移' + esc(e.name) + '"') + button('plan-remove', '×', 'textbtn', 'data-index="' + i + '" aria-label="移除' + esc(e.name) + '"') + '</div>'; });
      h += '<div class="section-actions">' + button('plan-add', '＋ 选择动作', 'btn ghost full') + '</div>' + button('save-plan', '保存计划', 'btn full');
    }
    $('#sheet').innerHTML = h;
  }
  function applyLoad() {
    var it = current.items[current.focusIndex], index = nextSet(it), count = Math.max(1, Math.min(20, parseInt($('#load-sets').value, 10) || 0));
    var w = $('#load-w').value.trim(), r = it.unit === 'kg' ? $('#load-r').value.trim() : '';
    if (!validSet(it, { w: w, r: r })) { toast(it.unit === 'kg' ? '请填写有效重量和次数，自重填 0' : '请填写有效的目标时长'); return; }
    var minimum = it.sets.reduce(function (n, s, i) { return s.done ? Math.max(n, i + 1) : n; }, 1);
    if (current.work && current.work.itemIndex === current.focusIndex) minimum = Math.max(minimum, current.work.setIndex + 1);
    if (count < minimum) { toast('组数不能少于已经完成或正在训练的组'); return; }
    var applyAll = $('#load-all').checked, wasRequired = requireStart;
    while (it.sets.length < count) it.sets.push({ w: w, r: r, done: false });
    it.sets.length = count;
    if (index < 0) index = nextSet(it);
    it.sets.forEach(function (st, i) { if (!st.done && (applyAll || i === index)) { st.w = w; st.r = r; } });
    var ex = findEx(it.exId); if (ex) { ex.sets = count; ex.targetWeight = w; ex.targetReps = r; }
    closeSheet(); checkpoint(); if (wasRequired) startWork(); else render();
  }
  function pickExercise(id) {
    var ex = findEx(id); if (!ex) return;
    if (pickerTarget === 'library') { editId = id; openSheet('editor'); return; }
    if (pickerTarget === 'plan') {
      var selected = planDraft.ids.some(function (existing) { var e = findEx(existing); return e && identity(e) === identity(ex); });
      if (!selected) planDraft.ids.push(id);
      else planDraft.ids = planDraft.ids.filter(function (existing) { var e = findEx(existing); return !e || identity(e) !== identity(ex); });
      $('#library-list').innerHTML = renderLibraryList(); return;
    }
    if (!current) return;
    var index = current.items.findIndex(function (it) { var existing = findEx(it.exId) || it; return identity(existing) === identity(ex); });
    if (index < 0) { current.items.push(buildItem(ex)); index = current.items.length - 1; }
    closeSheet(); selectExercise(index);
  }
  function saveExercise() {
    var name = $('#ex-name').value.trim(); if (!name) { toast('请填写动作名称'); return; }
    var ex = editId ? findEx(editId) : { id: uid('e'), custom: true };
    var group = $('#ex-group').value;
    ex.name = name; ex.group = group; ex.groupEdited = true; ex.groups = [group]; ex.unit = $('#ex-unit').value;
    ex.sets = Math.max(1, Math.min(20, parseInt($('#ex-sets').value, 10) || 3)); ex.reps = $('#ex-reps').value.trim() || '8-12'; ex.side = $('#ex-side').checked; ex.bodyweight = $('#ex-body').checked;
    if (!editId) state.exercises.push(ex);
    persist(); editId = null;
    if (pickerTarget === 'train' && current) pickExercise(ex.id);
    else if (pickerTarget === 'plan' && planDraft) { if (planDraft.ids.indexOf(ex.id) < 0) planDraft.ids.push(ex.id); openSheet('plan'); }
    else openSheet('picker');
  }
  function exportState() {
    var data = copy(state), saved = snapshot();
    if (saved) { data.sessions = data.sessions.filter(function (s) { return s.id !== saved.id; }); if (saved.items.length) data.sessions.push(saved); }
    return data;
  }
  async function backup() {
    var blob = new Blob([JSON.stringify(exportState(), null, 2)], { type: 'application/json' }), filename = '训练记录-' + todayStr() + '.json';
    var file = new File([blob], filename, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: '训练记录备份' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    var link = document.createElement('a'), url = URL.createObjectURL(blob); link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  }
  function mergeImport(incoming) {
    if (!incoming || !Array.isArray(incoming.exercises) || !Array.isArray(incoming.sessions) || !incoming.sessions.every(function (s) { return s && s.id && Array.isArray(s.items) && s.items.every(function (it) { return it && Array.isArray(it.sets); }); })) throw new Error('文件格式不正确');
    var before = state, next = copy(state), added = 0;
    incoming.exercises.forEach(function (ex) { if (ex && ex.id && !next.exercises.some(function (e) { return e.id === ex.id; })) next.exercises.push(copy(ex)); });
    incoming.sessions.forEach(function (s) { if (!next.sessions.some(function (existing) { return existing.id === s.id; })) { next.sessions.push(copy(s)); added++; } });
    Object.keys(incoming.routines || {}).forEach(function (id) { if (!next.routines[id] && Array.isArray(incoming.routines[id])) next.routines[id] = copy(incoming.routines[id]); });
    Object.keys(incoming.planNames || {}).forEach(function (id) { if (!next.planNames[id]) next.planNames[id] = incoming.planNames[id]; });
    state = next; normalize(); state.sessions.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    if (!persist()) { state = before; throw new Error('导入保存失败，原记录仍保留'); }
    return added;
  }

  document.addEventListener('click', function (event) {
    var el = event.target.closest('button'); if (!el) return;
    var tab = el.getAttribute('data-tab'), action = el.getAttribute('data-action'), id = el.getAttribute('data-id'), index = Number(el.getAttribute('data-index'));
    if (tab) { view = tab; if (current) current.focusIndex = null; showPlans = false; render(); return; }
    if (action === 'plan') startSession(id);
    else if (action === 'resume') { showPlans = false; view = 'train'; render(); }
    else if (action === 'pick-plan') { showPlans = true; render(); }
    else if (action === 'select') selectExercise(index);
    else if (action === 'back-exercise') { current.focusIndex = null; render(); }
    else if (action === 'primary') primaryAction();
    else if (action === 'finish') finishSession();
    else if (action === 'adjust') { requireStart = false; openSheet('load'); }
    else if (action === 'save-load') applyLoad();
    else if (action === 'undo') undoLast();
    else if (action === 'add-ex') openPicker('train');
    else if (action === 'library') openPicker('library');
    else if (action === 'pick') pickExercise(id);
    else if (action === 'group') { libraryGroup = id; renderSheet(); }
    else if (action === 'new-ex') { editId = null; openSheet('editor'); }
    else if (action === 'save-ex') saveExercise();
    else if (action === 'hide-ex') {
      var ex = findEx(editId);
      if (ex && confirm('从动作库移除「' + ex.name + '」？已有记录保留。')) {
        var key = identity(ex); state.exercises.forEach(function (e) { if (identity(e) === key) e.hidden = true; });
        if (state.hiddenCatalog.indexOf(key) < 0) state.hiddenCatalog.push(key);
        Object.keys(state.routines).forEach(function (p) { state.routines[p] = state.routines[p].filter(function (eid) { var e = findEx(eid); return e && identity(e) !== key; }); });
        persist(); openSheet('picker'); render();
      }
    } else if (action === 'plans') openSheet('plans');
    else if (action === 'new-plan' || action === 'edit-plan') { planDraft = { id: action === 'new-plan' ? uid('plan-') : id, name: action === 'new-plan' ? '' : planName(id), ids: action === 'new-plan' ? [] : state.routines[id].slice() }; openSheet('plan'); }
    else if (action === 'plan-add') { planDraft.name = $('#plan-name').value; openPicker('plan'); }
    else if (action === 'plan-up' || action === 'plan-remove') { planDraft.name = $('#plan-name').value; if (action === 'plan-remove') planDraft.ids.splice(index, 1); else if (index > 0) { var move = planDraft.ids.splice(index, 1)[0]; planDraft.ids.splice(index - 1, 0, move); } renderSheet(); }
    else if (action === 'save-plan') { var name = $('#plan-name').value.trim(); if (!name) { toast('请填写计划名称'); return; } state.routines[planDraft.id] = planDraft.ids.slice(); state.planNames[planDraft.id] = name; if (persist()) { closeSheet(); render(); toast('计划已保存'); } }
    else if (action === 'sheet-back') { if (sheetMode === 'editor') openSheet('picker'); else if (sheetMode === 'picker' && pickerTarget === 'plan') openSheet('plan'); else if (sheetMode === 'plan') openSheet('plans'); else closeSheet(); }
    else if (action === 'close-sheet') closeSheet();
    else if (action === 'detail') { detailId = id; view = 'detail'; render(); }
    else if (action === 'history-back') { view = 'history'; render(); }
    else if (action === 'delete-session' && confirm('删除这条训练记录？')) { var previous = state.sessions; state.sessions = previous.filter(function (s) { return s.id !== id; }); if (!persist()) { state.sessions = previous; return; } if (current && current.id === id) { current = null; rest = null; } view = 'history'; render(); }
    else if (action === 'backup') backup();
    else if (action === 'import') $('#importfile').click();
  });
  document.addEventListener('input', function (event) { if (event.target.id === 'library-search') { libraryQuery = event.target.value; $('#library-list').innerHTML = renderLibraryList(); } });
  $('#importfile').addEventListener('change', async function (event) {
    var file = event.target.files[0]; if (!file) return;
    try { var incoming = JSON.parse(await file.text()); var count = mergeImport(incoming); render(); toast('已导入 ' + count + ' 条新记录'); } catch (e) { toast(e.message || '无法读取这个备份文件'); }
    event.target.value = '';
  });
  $('#sheetwrap').addEventListener('click', function (event) { if (event.target === $('#sheetwrap')) closeSheet(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) persistDraft(); updateClocks(); });
  window.addEventListener('pagehide', persistDraft);
  load();
  restoreDraft();
  render();
})();
