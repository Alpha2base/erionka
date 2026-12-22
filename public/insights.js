// The Reports dashboard. One set of figures (?data=1) drives every chart: click a bar, slice, dot or cell and all the
// others follow. Students get the same dashboard about themselves (D.mine). Everything is worked out in the browser; nothing is sent anywhere, and files are made on the device.

import { init } from './vendor/charts/charts.js';
import { fileBytes, picturesPdf } from './files.js';

const root = document.getElementById('insights');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safe = (s) => ({ s });
// Markup with every value escaped unless it is markup already.
const h = (t, ...v) => safe(t.reduce((o, p, i) => o + p + (i < v.length ? [v[i]].flat(3).map((x) => (x && x.s !== undefined ? x.s : x === false || x === null || x === undefined ? '' : esc(x))).join('') : ''), ''));
const $ = (q, el = root) => el.querySelector(q);
const $$ = (q, el = root) => [...el.querySelectorAll(q)];
const uniq = (xs) => [...new Set(xs)];
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const mean = (xs) => (xs.length ? sum(xs) / xs.length : null);
const quant = (v, p) => { const i = (v.length - 1) * p, a = Math.floor(i); return v[a] + (v[Math.min(a + 1, v.length - 1)] - v[a]) * (i - a); };
const r1 = (n) => (n === null || n === undefined ? null : Math.round(n * 10) / 10);
const rd = (n, dp = 1) => (n === null || n === undefined ? null : Math.round(n * 10 ** dp) / 10 ** dp);
const show = (n, unit = '', dp = 1) => (n === null || n === undefined ? '–' : `${rd(n, dp).toLocaleString('en-GB', { minimumFractionDigits: dp > 1 ? dp : 0 })}${unit}`);

let D;   // the figures
const FACTS = {};

function prepare(data) {
  D = data;
  D.gradeOf = (t) => D.grades.find(([min]) => t >= min)[1];
  FACTS.result = D.results.map(([c, s, t, a]) => {
    const low = a !== null && a < D.limits.attendance, fail = t !== null && t < D.limits.pass;
    return { c, s, t, a, g: t === null ? null : D.gradeOf(t), st: low && fail ? 'both' : fail ? 'fail' : low ? 'low' : t === null && a === null ? 'none' : 'ok' };
  });
  FACTS.class = D.classes;
  FACTS.mark = D.marks;
  FACTS.checkin = D.checkins;
  FACTS.term = D.terms || [];
  if (D.mine) forStudent();
}

// ---------------------------------------------------------------- what can be measured, and by what

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const STANDING = { ok: 'On track', low: 'Low attendance', fail: 'Failing', both: 'Low attendance and failing', none: 'No figures yet' };
const HOW = { scan: 'Scanned the QR', code: 'Typed the code', manual: 'Marked by hand' };
const course = (r) => D.courses[r.c];
const ALL = ['result', 'class', 'mark', 'checkin'];
// on: the kinds of record that have this field.
const DIMS = {
  course: { name: 'Course', on: ALL, get: (r) => r.c, label: (k) => D.courses[k].code, full: (k) => `${D.courses[k].code} · ${D.courses[k].title}`, order: () => D.courses.map((_, i) => i) },
  level: { name: 'Course level', on: ALL, get: (r) => course(r).level, label: (k) => `${k} level`, order: () => uniq(D.courses.map((c) => c.level)).sort((a, b) => a - b) },
  cat: { name: 'Course type', on: ALL, get: (r) => course(r).cat, label: (k) => ({ C: 'Compulsory', E: 'Elective', O: 'Optional' })[k] || k, order: () => ['C', 'E', 'O'] },
  leader: { name: 'Lecturer', on: ALL, get: (r) => course(r).leader || null, label: (k) => k, order: () => uniq(D.courses.map((c) => c.leader)).filter(Boolean).sort() },
  grade: { name: 'Grade', on: ['result'], get: (r) => r.g, label: (k) => k, order: () => D.grades.map((g) => g[1]) },
  standing: { name: 'Standing', on: ['result'], get: (r) => r.st, label: (k) => STANDING[k], order: () => Object.keys(STANDING) },
  week: { name: 'Week', on: ['class'], get: (r) => r.week, label: (k) => `Week ${k}`, order: () => uniq(D.classes.map((m) => m.week)).sort((a, b) => a - b) },
  day: { name: 'Day', on: ['class'], get: (r) => r.day, label: (k) => k, order: () => DAYS },
  hour: { name: 'Start time', on: ['class'], get: (r) => r.hour, label: (k) => `${String(k).padStart(2, '0')}:00`, order: () => uniq(D.classes.map((m) => m.hour)).sort((a, b) => a - b) },
  kind: { name: 'Kind of assessment', on: ['mark'], get: (r) => r.kind, label: (k) => D.kinds[k] || k, order: () => Object.keys(D.kinds) },
  state: { name: 'Status', on: ['mark'], get: (r) => r.state, label: (k) => k, order: () => ['Draft', 'Published', 'Released'] },
  item: { name: 'Assessment', on: ['mark'], get: (r) => r.id, label: (k) => { const a = D.marks.find((x) => x.id === k); return `${course(a).code} ${a.title}`; }, order: () => D.marks.map((a) => a.id) },
  term: { name: 'Semester', on: ['term'], get: (r) => r.label, label: (k) => k, order: () => FACTS.term.map((s) => s.label) },
  how: { name: 'Check-in method', on: ['checkin'], get: (r) => r.how, label: (k) => HOW[k] || k, order: () => Object.keys(HOW) },
};
const vals = (rows, f) => rows.map((r) => r[f]).filter((x) => x !== null);
const share = (rows, ok) => (rows.length ? (rows.filter(ok).length / rows.length) * 100 : null);
const turnout = (rows) => mean(rows.filter((m) => course(m).size).map((m) => Math.min(100, (m.n / course(m).size) * 100)));
// adds: the parts add up to the whole, so they may be stacked or shown as a share.
const MEASURES = {
  results: { name: 'Course results', on: 'result', adds: true, of: (rs) => rs.filter((r) => r.t !== null).length },
  entries: { name: 'Course registrations', on: 'result', adds: true, of: (rs) => rs.length },
  students: { name: 'Students', on: 'result', of: (rs) => new Set(rs.map((r) => r.s)).size },
  average: { name: 'Average total', on: 'result', unit: '%', of: (rs) => mean(vals(rs, 't')) },
  median: { name: 'Median total', on: 'result', unit: '%', of: (rs) => { const v = vals(rs, 't').sort((a, b) => a - b); return v.length ? quant(v, 0.5) : null; } },
  pass: { name: 'Pass rate', on: 'result', unit: '%', of: (rs) => share(rs.filter((r) => r.t !== null), (r) => r.t >= D.limits.pass) },
  attendance: { name: 'Student attendance', on: 'result', unit: '%', of: (rs) => mean(vals(rs, 'a')) },
  risk: { name: 'Students at risk', on: 'result', of: (rs) => new Set(rs.filter((r) => ['low', 'fail', 'both'].includes(r.st)).map((r) => r.s)).size },
  turnout: { name: 'Class turnout', on: 'class', unit: '%', of: turnout },
  held: { name: 'Classes held', on: 'class', adds: true, of: (ms) => ms.length },
  present: { name: 'Check-ins', on: 'class', adds: true, of: (ms) => sum(ms.map((m) => m.n)) },
  ways: { name: 'Check-ins by method', on: 'checkin', adds: true, of: (ks) => sum(ks.map((k) => k.n)) },
  mark: { name: 'Average mark', on: 'mark', unit: '%', of: (as) => { const n = sum(as.map((a) => a.marked)); return n ? sum(as.map((a) => (a.mean || 0) * a.marked)) / n : null; } },
  markpass: { name: 'Marks that passed', on: 'mark', unit: '%', of: (as) => { const n = sum(as.map((a) => a.marked)); return n ? (sum(as.map((a) => a.passed)) / n) * 100 : null; } },
  handed: { name: 'Handed in', on: 'mark', unit: '%', of: (as) => { const n = sum(as.map((a) => course(a).size)); return n ? Math.min(100, (sum(as.map((a) => a.handed)) / n) * 100) : null; } },
  waiting: { name: 'Waiting to be marked', on: 'mark', adds: true, of: (as) => sum(as.map((a) => a.waiting)) },
  set: { name: 'Assessments', on: 'mark', adds: true, of: (as) => as.length },
};
// A student's own dashboard: a class of one, so turnout is their attendance. Other people's figures are never sent.
function forStudent() {
  for (const k of ['students', 'median', 'pass', 'attendance', 'risk', 'markpass', 'handed', 'entries', 'present', 'waiting']) delete MEASURES[k];
  MEASURES.results.name = 'Courses with results';
  MEASURES.turnout.name = 'Attendance';
  const points = (r) => D.grades.find(([min]) => r.t >= min)[2];
  Object.assign(MEASURES, {
    present: { name: 'Classes attended', on: 'class', adds: true, of: (ms) => sum(ms.map((m) => m.n)) },
    missed: { name: 'Classes missed', on: 'class', adds: true, of: (ms) => ms.filter((m) => !m.n).length },
    waiting: { name: 'Handed in, no result yet', on: 'mark', adds: true, of: (as) => sum(as.map((a) => a.waiting)) },
    gpa: { name: 'GPA so far', on: 'result', dp: 2, max: 5, of: (rs) => { const g = rs.filter((r) => r.t !== null), u = sum(g.map((r) => course(r).units)); return u ? sum(g.map((r) => points(r) * course(r).units)) / u : null; } },
    past: { name: 'GPA', on: 'term', dp: 2, max: 5, of: (ts) => mean(ts.map((s) => s.gpa)) },
  });
  DIMS.state.order = () => ['No result yet', 'Handed in', 'Result out'];
  const line = ['column', 'bar', 'line', 'table'];
  Object.assign(TILES, {
    average: { ...TILES.average, title: 'My total in each course', note: 'So far, from released results.' },
    grades: { ...TILES.grades, title: 'My grades' },
    weeks: { title: 'My attendance by week', m: 'turnout', by: 'week', type: 'column', types: ['column', 'line', 'area', 'table'] },
    terms: { title: 'GPA by semester', m: 'past', by: 'term', type: 'column', types: line, note: 'Semesters with final results, out of 5.00.' },
    items: { ...TILES.items, title: 'Every mark so far' },
    kinds: { ...TILES.kinds, title: 'My average by kind of work' },
    kindcourse: { title: 'Kind of work in each course', m: 'mark', by: 'course', split: 'kind', type: 'column', types: ['column', 'bar', 'heat', 'bars3d', 'table'] },
    states: { ...TILES.states, title: 'Where my work stands' },
    attcourse: { title: 'My attendance in each course', m: 'turnout', by: 'course', type: 'bar', types: ['bar', 'column', 'table'] },
    weekcourse: { ...TILES.weekcourse, title: 'My attendance: week by course' },
    days: { ...TILES.days, title: 'My attendance by day' },
    hours: { ...TILES.hours, title: 'My attendance by start time' },
    ways: { ...TILES.ways, title: 'How I checked in' },
    land: { ...TILES.land, title: 'My attendance landscape', note: 'Height is your attendance. Drag to turn, scroll to zoom.' },
    city: { ...TILES.city, title: 'My marks by course and kind', m: 'mark', split: 'kind', wide: true, note: 'Height is your average mark. Drag to turn.' },
  });
  PAGES.splice(0, PAGES.length, ['summary', 'Summary', ['average', 'attcourse', 'items', 'weeks', 'terms']], ['results', 'Results', ['grades', 'kinds', 'kindcourse', 'states']],
    ['attendance', 'Attendance', ['days', 'hours', 'weekcourse', 'ways']], ['3d', '3D view', ['land', 'city']], ['build', 'Build a chart', ['custom']]);
  KPIS.splice(0, KPIS.length, { m: 'gpa', label: 'GPA so far' }, { m: 'cgpa', label: 'CGPA', dp: 2, fixed: () => D.cgpa }, { m: 'average', label: 'Average total' },
    { m: 'turnout', label: 'Attendance', low: () => D.limits.attendance }, { m: 'missed', label: 'Classes missed' }, { m: 'waiting', label: 'Results to come' });
}
const TYPES = { bar: 'Bars', column: 'Columns', line: 'Line', area: 'Area', donut: 'Donut', tree: 'Treemap', heat: 'Heat map', bars3d: '3D bars', dots: 'Scatter', dots3d: '3D scatter', box: 'Box plot', flow: 'Flow', radar: 'Radar', table: 'Table' };

// ---------------------------------------------------------------- the pages and their charts

const TILES = {
  grades: { title: 'Grades', m: 'results', by: 'grade', type: 'column', types: ['column', 'bar', 'donut', 'table'] },
  average: { title: 'Average total by course', m: 'average', by: 'course', type: 'bar', types: ['bar', 'column', 'table'] },
  weeks: { title: 'Turnout by week', m: 'turnout', by: 'week', type: 'area', types: ['area', 'line', 'column', 'table'] },
  dots: { title: 'Attendance and results', kind: 'dots', type: 'dots', types: ['dots', 'dots3d', 'table'], note: 'Each dot is one student in one course. Press a dot to see the student.' },
  standing: { title: 'Who needs help, by course', m: 'entries', by: 'course', split: 'standing', type: 'bar', types: ['bar', 'column', 'table'], wide: true },
  spread: { title: 'Spread of totals', kind: 'box', type: 'box', types: ['box', 'table'], note: 'The box holds the middle half of the class; the line in it is the median.' },
  passes: { title: 'Pass rate by course', m: 'pass', by: 'course', type: 'column', types: ['column', 'bar', 'table'] },
  coursegrades: { title: 'Grades in each course', m: 'results', by: 'course', split: 'grade', type: 'bar', types: ['bar', 'heat', 'bars3d', 'table'], wide: true },
  flow: { title: 'Where the grades come from', kind: 'flow', type: 'flow', types: ['flow', 'table'], note: 'The width of a band is the number of results.' },
  compare: { title: 'Compare courses', kind: 'radar', type: 'radar', types: ['radar', 'table'], note: 'The first three courses you have filtered to, or the first three with results.' },
  weekcourse: { title: 'Turnout: week by course', m: 'turnout', by: 'week', split: 'course', type: 'heat', types: ['heat', 'bars3d', 'table'], wide: true },
  days: { title: 'Turnout by day', m: 'turnout', by: 'day', type: 'column', types: ['column', 'bar', 'table'] },
  hours: { title: 'Turnout by start time', m: 'turnout', by: 'hour', type: 'column', types: ['column', 'line', 'table'] },
  ways: { title: 'How students checked in', m: 'ways', by: 'how', type: 'donut', types: ['donut', 'bar', 'table'] },
  attcourse: { title: 'Attendance by course', m: 'attendance', by: 'course', type: 'bar', types: ['bar', 'column', 'table'] },
  kinds: { title: 'Average mark by kind', m: 'mark', by: 'kind', type: 'column', types: ['column', 'bar', 'table'] },
  items: { title: 'Average mark by assessment', m: 'mark', by: 'item', type: 'bar', types: ['bar', 'table'], wide: true },
  marking: { title: 'Waiting to be marked', m: 'waiting', by: 'course', type: 'bar', types: ['bar', 'column', 'table'] },
  handed: { title: 'Work handed in by course', m: 'handed', by: 'course', type: 'column', types: ['column', 'bar', 'table'] },
  states: { title: 'Assessments by status', m: 'set', by: 'state', split: 'kind', type: 'column', types: ['column', 'bar', 'table'] },
  land: { title: 'Attendance landscape', m: 'turnout', by: 'week', split: 'course', type: 'bars3d', types: ['bars3d', 'heat', 'table'], wide: true, tall: true, note: 'Height is turnout. Drag to turn, scroll to zoom.' },
  city: { title: 'Grades in each course', m: 'results', by: 'course', split: 'grade', type: 'bars3d', types: ['bars3d', 'heat', 'table'], tall: true, note: 'Height is the number of results. Drag to turn.' },
  space: { title: 'Every result', kind: 'dots', type: 'dots3d', types: ['dots3d', 'dots', 'table'], tall: true, note: 'Attendance, total and course. Press a dot to see the student.' },
  custom: { title: '', wide: true, tall: true, types: ['bar', 'column', 'line', 'area', 'donut', 'tree', 'heat', 'bars3d', 'table'] },
};
const PAGES = [
  ['summary', 'Summary', ['grades', 'average', 'weeks', 'dots', 'standing']],
  ['results', 'Results', ['passes', 'spread', 'coursegrades', 'flow', 'compare']],
  ['attendance', 'Attendance', ['attcourse', 'days', 'weekcourse', 'hours', 'ways']],
  ['assessments', 'Assessments', ['kinds', 'marking', 'items', 'handed', 'states']],
  ['3d', '3D view', ['land', 'city', 'space']],
  ['build', 'Build a chart', ['custom']],
];
const SLICERS = ['course', 'level', 'cat', 'grade', 'standing', 'week', 'kind'];

// ---------------------------------------------------------------- state: page, filters, chart types. Kept in the address, so a link shares a view.

const fresh = () => ({ page: 'summary', f: {}, types: {}, build: { m: 'average', by: 'course', split: '', type: 'column' } });
let S = fresh(), picking = false, spin = !still;
const picked = new Set();
const store = `erionka-views-${location.pathname}`;

const pack = () => JSON.stringify([S.page, Object.fromEntries(Object.entries(S.f).filter(([, v]) => v.length).map(([k, v]) => [k, k === 'course' ? v.map((i) => D.courses[i].id) : v])), S.types, S.build]);
function unpack(text) {
  const s = fresh();
  try {
    const [page, f, types, build] = JSON.parse(text);
    if (PAGES.some(([k]) => k === page)) s.page = page;
    for (const [k, v] of Object.entries(f || {})) if (DIMS[k] && Array.isArray(v)) { const known = DIMS[k].order(); s.f[k] = (k === 'course' ? v.map((id) => D.courses.findIndex((c) => c.id === id)) : v).filter((x) => known.includes(x)); }
    for (const [k, v] of Object.entries(types || {})) if (TILES[k]?.types.includes(v)) s.types[k] = v;
    if (MEASURES[build?.m] && fits(build.m, build.by) && (!build.split || fits(build.m, build.split)) && TILES.custom.types.includes(build.type)) s.build = { m: build.m, by: build.by, split: build.split || '', type: build.type };
  } catch { /* an old or damaged link opens the ordinary page */ }
  return s;
}
const fits = (m, by) => Boolean(DIMS[by]?.on.includes(MEASURES[m].on));
const views = () => { try { return JSON.parse(localStorage.getItem(store)) || []; } catch { return []; } };

const active = () => Object.entries(S.f).filter(([, v]) => v.length);
const filtered = (fact, except) => { const fs = active().filter(([k]) => k !== except && DIMS[k].on.includes(fact)); return FACTS[fact].filter((r) => fs.every(([k, v]) => v.includes(DIMS[k].get(r)))); };
function toggle(dim, key, only = false) {
  const v = S.f[dim] || [];
  S.f[dim] = v.includes(key) ? v.filter((x) => x !== key) : only ? [key] : [...v, key];
  refresh();
}

// ---------------------------------------------------------------- working out a chart's figures

const MANY = 7;
const spec = (id) => { const t = TILES[id]; return id === 'custom' ? { ...t, ...S.build, id, title: `${MEASURES[S.build.m].name} by ${DIMS[S.build.by].name.toLowerCase()}${S.build.split ? ` and ${DIMS[S.build.split].name.toLowerCase()}` : ''}` } : { ...t, id, type: S.types[id] || t.type }; };

// { cats: [{ k, label, v }], series: [{ k, label, v: [..] }] }: one number per category, and per split if there is one.
function table(t) {
  const m = MEASURES[t.m], by = DIMS[t.by], split = t.split && DIMS[t.split];
  const rows = filtered(m.on, t.by);     // its own filter is shown by fading, so the rest stays in view
  const group = (list, d) => { const g = new Map(); for (const r of list) { const k = d.get(r); if (k === null) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(r); } return g; };
  const groups = group(rows, by);
  const keys = by.order().filter((k) => groups.has(k));
  const all = groups.size;
  const cats = keys.map((k) => ({ k, label: by.label(k), full: (by.full || by.label)(k), v: m.of(groups.get(k)) })).filter((c) => c.v !== null && (c.v || D.mine || t.by !== 'course' || all < 2));
  if (!split) return { cats, series: [{ k: '', label: m.name, v: cats.map((c) => c.v) }] };
  let parts = split.order().filter((k) => rows.some((r) => split.get(r) === k));
  // More than eight colours cannot be told apart: past that, the rest share one.
  const fold = parts.length > MANY + 1 && !['heat', 'bars3d', 'table'].includes(t.type) ? new Set(parts.slice(MANY)) : null;
  if (fold) parts = parts.slice(0, MANY);
  const inner = cats.map(({ k }) => group(groups.get(k), split));
  const series = parts.map((p) => ({ k: p, label: split.label(p), v: inner.map((g) => (g.has(p) ? m.of(g.get(p)) : m.adds ? 0 : null)) })).filter((s) => s.v.some((v) => v !== null));
  if (fold) series.push({ k: null, label: 'Other', v: inner.map((g) => m.of([...fold].flatMap((p) => g.get(p) || []))) });
  return { cats, series };
}
const five = () => { const rows = filtered('result', 'course').filter((r) => r.t !== null); return DIMS.course.order().map((c) => { const v = rows.filter((r) => r.c === c).map((r) => r.t).sort((a, b) => a - b); return { c, v }; }).filter((x) => x.v.length).map(({ c, v }) => ({ c, n: v.length, q: [v[0], quant(v, 0.25), quant(v, 0.5), quant(v, 0.75), v[v.length - 1]].map(r1) })); };
const dots = () => filtered('result').filter((r) => r.t !== null && r.a !== null);
const trio = () => { const have = DIMS.course.order().filter((c) => FACTS.result.some((r) => r.c === c && r.t !== null)); return (S.f.course?.length ? S.f.course : have.length ? have : DIMS.course.order()).slice(0, 3); };
const AXES = ['average', 'pass', 'attendance', 'turnout', 'handed'];
const profile = (c) => AXES.map((m) => MEASURES[m].of(filtered(MEASURES[m].on, 'course').filter((r) => r.c === c)));
// From the level, or from the course where there is only one level.
const flowFrom = () => (uniq(filtered('result').filter((r) => r.g).map((r) => course(r).level)).length > 1 ? 'level' : 'course');
const bands = () => { const g = new Map(), byLevel = flowFrom() === 'level'; for (const r of filtered('result')) if (r.g) { const k = `${byLevel ? course(r).level : r.c}|${r.g}`; g.set(k, (g.get(k) || 0) + 1); } return [...g].map(([k, n]) => { const [l, gr] = k.split('|'); return { l: Number(l), g: gr, n }; }).sort((a, b) => a.l - b.l || D.grades.findIndex((x) => x[1] === a.g) - D.grades.findIndex((x) => x[1] === b.g)); };

// The same figures as rows, for the table view and for files. names: false leaves out who the students are.
function rowsOf(id, names = true) {
  const t = spec(id);
  if (t.kind === 'dots') return { columns: [...(names ? ['Matric', 'Name'] : []), 'Course', 'Attendance %', 'Total %', 'Grade', 'Standing'], rows: (names ? dots() : dots().sort((a, b) => a.c - b.c || b.t - a.t || b.a - a.a)).map((r) => [...(names ? [D.students[r.s][1], D.students[r.s][0]] : []), course(r).code, r.a, r.t, r.g, STANDING[r.st]]) };
  if (t.kind === 'box') return { columns: ['Course', 'Results', 'Lowest %', 'Lower quarter %', 'Median %', 'Upper quarter %', 'Highest %'], rows: five().map((x) => [D.courses[x.c].code, x.n, ...x.q]) };
  if (t.kind === 'flow') return { columns: [DIMS[flowFrom()].name, 'Grade', 'Results'], rows: bands().map((b) => [DIMS[flowFrom()].label(b.l), b.g, b.n]) };
  if (t.kind === 'radar') return { columns: ['Course', ...AXES.map((m) => `${MEASURES[m].name} %`)], rows: trio().map((c) => [D.courses[c].code, ...profile(c).map(r1)]) };
  const d = table({ ...t, type: 'table' }), unit = MEASURES[t.m].unit ? ' %' : '';
  return { columns: [DIMS[t.by].name, ...d.series.map((s) => s.label + unit)], rows: d.cats.map((c, i) => [c.full, ...d.series.map((s) => rd(s.v[i], MEASURES[t.m].dp))]) };
}

// ---------------------------------------------------------------- drawing

const PAINT = {
  light: { ink: '#1b2438', muted: '#5b6678', line: 'rgba(90,105,140,.2)', surface: '#ffffff', series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
    ramp: ['#e3effd', '#9dc8f7', '#338ced', '#1757ac', '#0e3d7e'], grade: ['#1757ac', '#519ced', '#a9cdf5', '#f6c9ad', '#ee8a4f', '#b83a12'], standing: { ok: '#9db4d3', low: '#f2a600', fail: '#ec4647', both: '#8c1d2c', none: '#dde2ea' } },
  dark: { ink: '#eef1fb', muted: '#a9b2cb', line: 'rgba(170,185,225,.18)', surface: '#161c33', series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
    ramp: ['#1c2c4d', '#1757ac', '#338ced', '#84b9f3', '#cce3fd'], grade: ['#cce3fd', '#6aabf1', '#2b6cb8', '#8a5a3c', '#e08048', '#ffb48a'], standing: { ok: '#5d7396', low: '#d28e05', fail: '#eb6263', both: '#ffb3b3', none: '#39425e' } },
};
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function screenPaint() {
  const ink = css('--ink') || '#1b2438', x = /^#(..)(..)(..)$/.exec(ink), dark = x ? sum(x.slice(1).map((v) => parseInt(v, 16))) > 380 : false;
  return { ...PAINT[dark ? 'dark' : 'light'], ink, muted: css('--muted'), surface: css('--solid'), accent: css('--accent'), accent2: css('--accent2') };
}
const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
const tint = (hex, a) => { const x = /^#(..)(..)(..)$/.exec(hex); return x ? `rgba(${x.slice(1).map((v) => parseInt(v, 16)).join()},${a})` : hex; };

// The ECharts settings for a chart. o: { P: colours, motion, file (being drawn for a file), narrow }
function draw(t, o) {
  const { P } = o, accent = P.accent || P.series[0];
  const text = { color: P.muted, fontFamily: FONT, fontSize: 12 };
  const base = {
    backgroundColor: 'transparent', textStyle: { fontFamily: FONT, color: P.ink }, animation: o.motion, animationDuration: 900, animationEasing: 'cubicOut', animationDurationUpdate: 600, animationDelay: (i) => i * 28,
    tooltip: { confine: true, backgroundColor: P.surface, borderColor: P.line, textStyle: { color: P.ink, fontFamily: FONT, fontSize: 13 }, extraCssText: 'border-radius:12px;box-shadow:0 14px 34px -12px rgba(10,16,40,.45)' },
  };
  const tip = (title, lines) => `<b>${esc(title)}</b>${lines.map(([k, v]) => `<br>${esc(k)}: <b>${esc(v)}</b>`).join('')}`;
  const legend = { type: 'scroll', top: 0, left: 0, itemWidth: 12, itemHeight: 12, itemGap: 14, textStyle: { ...text, color: P.ink }, pageTextStyle: text, pageIconColor: P.ink };
  const grid = (top = 12) => ({ left: 8, right: 22, top, bottom: 8, containLabel: true });
  const amount = (unit, extra = {}) => ({ type: 'value', max: unit ? 100 : null, minInterval: unit ? null : 1, axisLabel: { ...text, formatter: `{value}${unit}` }, splitLine: { lineStyle: { color: P.line } }, axisLine: { show: false }, axisTick: { show: false }, ...extra });
  const cut = (axis, at, label, end = axis === 'x' ? 'start' : 'end') => ({ silent: true, symbol: 'none', lineStyle: { color: P.muted, type: 'dashed', width: 1 }, label: { ...text, fontSize: 11, formatter: label, position: end, distance: 4 }, data: [{ [axis === 'x' ? 'xAxis' : 'yAxis']: at }] });

  if (t.kind === 'dots') {
    const rows = dots(), risky = (r) => ['low', 'fail', 'both'].includes(r.st), label = (r) => tip(D.students[r.s][0], [['Matric', D.students[r.s][1] || '–'], ['Course', course(r).code], ['Attendance', `${r.a}%`], ['Total', `${r.t}% (${r.g})`]]);
    if (t.type === 'dots3d') {
      const used = DIMS.course.order().filter((c) => rows.some((r) => r.c === c));
      const mk = (name, list, color) => ({ type: 'scatter3D', name, symbolSize: 9, itemStyle: { color, opacity: 0.9 }, emphasis: { itemStyle: { color: P.ink } }, data: list.map((r) => ({ value: [r.a, used.indexOf(r.c), r.t], row: r })) });
      return { ...base, legend, tooltip: { ...base.tooltip, formatter: (p) => label(p.data.row) },
        ...space(t, o, { x: { type: 'value', name: 'Attendance %', min: 0, max: 100 }, y: { type: 'category', name: '', data: used.map(DIMS.course.label) }, z: { type: 'value', name: 'Total %', min: 0, max: 100 } }),
        series: [mk('On track', rows.filter((r) => !risky(r)), P.series[0]), mk('At risk', rows.filter(risky), P.series[1])] };
    }
    const mk = (name, list, color, symbol) => ({ type: 'scatter', name, symbol, symbolSize: 11, itemStyle: { color, opacity: 0.82, borderColor: P.surface, borderWidth: 1.5 }, emphasis: { scale: 1.7 }, data: list.map((r) => ({ value: [r.a, r.t], row: r })) });
    return { ...base, legend, grid: { ...grid(48), left: 26, right: 62, bottom: 24 }, tooltip: { ...base.tooltip, formatter: (p) => label(p.data.row) },
      xAxis: amount('%', { min: 0, name: 'Attendance', nameLocation: 'middle', nameGap: 28, nameTextStyle: text }), yAxis: amount('%', { min: 0, name: 'Total', nameLocation: 'middle', nameGap: 42, nameTextStyle: text }),
      series: [{ ...mk('On track', rows.filter((r) => !risky(r)), P.series[0], 'circle'), markLine: cut('x', D.limits.attendance, `${D.limits.attendance}% attendance`, 'end') }, { ...mk('At risk', rows.filter(risky), P.series[1], 'diamond'), markLine: cut('y', D.limits.pass, `Pass ${D.limits.pass}%`) }] };
  }
  if (t.kind === 'box') {
    const list = five();
    return { ...base, grid: { ...grid(), right: 62 }, xAxis: { type: 'category', data: list.map((x) => D.courses[x.c].code), axisLabel: { ...text, rotate: list.length > 6 ? 35 : 0 }, axisLine: { lineStyle: { color: P.line } }, axisTick: { show: false } }, yAxis: amount('%', { min: 0 }),
      tooltip: { ...base.tooltip, formatter: (p) => { const x = list[p.dataIndex]; return tip(DIMS.course.full(x.c), [['Highest', `${x.q[4]}%`], ['Upper quarter', `${x.q[3]}%`], ['Median', `${x.q[2]}%`], ['Lower quarter', `${x.q[1]}%`], ['Lowest', `${x.q[0]}%`], ['Results', x.n]]); } },
      series: [{ type: 'boxplot', boxWidth: [12, 38], data: list.map((x) => ({ value: x.q, key: x.c, itemStyle: { color: tint(P.series[0], 0.25), borderColor: P.series[0], borderWidth: 2, opacity: faded('course', x.c) } })), markLine: cut('y', D.limits.pass, `Pass ${D.limits.pass}%`) }] };
  }
  if (t.kind === 'flow') {
    const b = bands(), gi = (g) => D.grades.findIndex((x) => x[1] === g), lv = uniq(b.map((x) => x.l)), from = flowFrom();
    return { ...base, tooltip: { ...base.tooltip, formatter: (p) => (p.dataType === 'edge' ? tip(`${p.data.source} to ${p.data.target}`, [['Results', p.data.value]]) : tip(p.name, [['Results', p.value]])) },
      series: [{ type: 'sankey', left: 4, right: 74, top: 10, bottom: 10, nodeWidth: 16, nodeGap: 12, draggable: false, layoutIterations: 0, label: { color: P.ink, fontFamily: FONT, fontSize: 13 }, lineStyle: { color: 'source', opacity: 0.32, curveness: 0.5 }, emphasis: { focus: 'adjacency' },
        data: [...lv.map((l, i) => ({ name: DIMS[from].label(l), dim: from, key: l, itemStyle: { color: P.series[i % 8] } })), ...D.grades.filter((g) => b.some((x) => x.g === g[1])).map((g) => ({ name: `Grade ${g[1]}`, dim: 'grade', key: g[1], itemStyle: { color: P.grade[gi(g[1])] } }))],
        links: b.map((x) => ({ source: DIMS[from].label(x.l), target: `Grade ${x.g}`, value: x.n })) }] };
  }
  if (t.kind === 'radar') {
    const cs = trio();
    return { ...base, legend, radar: { center: ['50%', '56%'], radius: '66%', indicator: AXES.map((m) => ({ name: MEASURES[m].name, max: 100 })), axisName: { ...text, color: P.ink }, splitLine: { lineStyle: { color: P.line } }, splitArea: { show: false }, axisLine: { lineStyle: { color: P.line } } },
      tooltip: { ...base.tooltip, formatter: (p) => tip(p.name, AXES.map((m, i) => [MEASURES[m].name, show(p.data.real[i], '%')])) },
      series: [{ type: 'radar', symbolSize: 7, data: cs.map((c, i) => { const v = profile(c); return { name: D.courses[c].code, value: v.map((x) => r1(x) ?? 0), real: v, itemStyle: { color: P.series[i] }, lineStyle: { width: 2 }, areaStyle: { opacity: 0.12 } }; }) }] };
  }

  const d = table(t), m = MEASURES[t.m], unit = m.unit || '', dp = m.dp, by = DIMS[t.by];
  const paint = (s, i) => (t.split === 'grade' ? P.grade[D.grades.findIndex((g) => g[1] === s.k)] : t.split === 'standing' ? P.standing[s.k] : s.k === null ? P.muted : t.split ? P.series[DIMS[t.split].order().indexOf(s.k) % 8] : accent);
  const one = !t.split;
  if (t.type === 'donut') {
    let parts = d.cats.map((c, i) => ({ ...c, v: sum(d.series.map((s) => s.v[i] || 0)) })).filter((c) => c.v);
    if (parts.length > 6) parts = [...parts.sort((a, b) => b.v - a.v).slice(0, 5), { k: null, label: 'Other', v: sum(parts.slice(5).map((c) => c.v)) }];
    return { ...base, tooltip: { ...base.tooltip, formatter: (p) => tip(p.name, [[m.name, show(p.value)], ['Share', `${p.percent}%`]]) }, series: [{ type: 'pie', radius: ['42%', '64%'], center: ['50%', '52%'], padAngle: 2, itemStyle: { borderRadius: 7 }, minAngle: 3,
      label: { color: P.ink, fontFamily: FONT, formatter: (p) => `${p.name}\n${show(p.value)} (${Math.round(p.percent)}%)`, lineHeight: 17, overflow: 'none' }, labelLine: { lineStyle: { color: P.muted } }, emphasis: { scaleSize: 9 },
      data: parts.map((c, i) => ({ name: c.label, value: c.v, key: c.k, itemStyle: { color: t.by === 'grade' ? P.grade[D.grades.findIndex((g) => g[1] === c.k)] : c.k === null ? P.muted : P.series[i % 8], opacity: faded(t.by, c.k) } })) }] };
  }
  if (t.type === 'tree') return { ...base, tooltip: { ...base.tooltip, formatter: (p) => tip(p.name, [[m.name, show(p.value, unit)]]) }, series: [{ type: 'treemap', roam: false, nodeClick: false, breadcrumb: { show: false }, left: 0, right: 0, top: 0, bottom: 0, itemStyle: { borderColor: P.surface, borderWidth: 2, gapWidth: 2, borderRadius: 8 },
    label: { color: '#fff', fontFamily: FONT, fontWeight: 600, formatter: (p) => `${p.name}\n${show(p.value, unit)}`, lineHeight: 18, textBorderColor: 'rgba(0,0,0,.45)', textBorderWidth: 2 }, data: d.cats.filter((c, i) => sum(d.series.map((s) => s.v[i] || 0)) > 0).map((c) => ({ name: c.label, value: r1(c.v), key: c.k, itemStyle: { color: P === PAINT.light ? '#257de0' : accent, opacity: faded(t.by, c.k) } })) }] };
  if (t.type === 'heat' || t.type === 'bars3d') {
    const list = one ? [{ k: '', label: m.name, v: d.series[0].v }] : d.series, cells = [];
    list.forEach((s, y) => s.v.forEach((v, x) => { if (v !== null && (v || !m.adds || t.type === 'heat')) cells.push({ value: [x, y, r1(v)], key: d.cats[x].k, key2: s.k }); }));
    const top = unit ? 100 : Math.max(1, ...cells.map((c) => c.value[2])), low = unit ? Math.max(0, Math.floor(Math.min(90, ...cells.map((c) => c.value[2])) / 10) * 10) : 0;
    const formatter = (p) => tip(`${d.cats[p.value[0]].label}${one ? '' : `, ${list[p.value[1]].label}`}`, [[m.name, show(p.value[2], unit)]]);
    if (t.type === 'bars3d') return { ...base, tooltip: { ...base.tooltip, formatter }, visualMap: { show: false, dimension: 2, min: low, max: top, inRange: { color: P === PAINT.light || P.ramp === PAINT.light.ramp ? P.ramp.slice(1) : P.ramp.slice(1) } },
      ...space(t, o, { x: { type: 'category', name: '', data: d.cats.map((c) => c.label) }, y: { type: 'category', name: '', data: list.map((s) => s.label) }, z: { type: 'value', name: unit ? m.name + ' %' : m.name, min: 0, max: unit ? 100 : null } }),
      series: [{ type: 'bar3D', bevelSize: 0.25, bevelSmoothness: 3, shading: 'lambert', barSize: Math.max(3, Math.min(11, 62 / Math.max(d.cats.length, list.length))), data: cells, emphasis: { label: { show: false }, itemStyle: { color: P.series[1] } } }] };
    const few = cells.length <= 110 && !o.narrow;
    return { ...base, animationDelay: 0, grid: { ...grid(8), bottom: 44 }, tooltip: { ...base.tooltip, formatter }, visualMap: { min: low, max: top, calculable: false, orient: 'horizontal', left: 'center', bottom: 0, itemWidth: 12, itemHeight: 130, text: [`${top}${unit}`, `${low}${unit}`], textStyle: text, inRange: { color: P.ramp } },
      xAxis: { type: 'category', data: d.cats.map((c) => c.label), axisLabel: { ...text, hideOverlap: true }, axisLine: { show: false }, axisTick: { show: false } }, yAxis: { type: 'category', inverse: true, data: list.map((s) => s.label), axisLabel: { ...text, color: P.ink }, axisLine: { show: false }, axisTick: { show: false } },
      series: [{ type: 'heatmap', animation: false, data: cells.map((c) => ({ ...c, itemStyle: { opacity: faded(t.by, c.key) }, label: { color: (c.value[2] - low) / (top - low || 1) > 0.45 === (P.ramp === PAINT.light.ramp) ? '#fff' : P.ramp === PAINT.light.ramp ? '#14203a' : '#0b1326' } })), itemStyle: { borderColor: P.surface, borderWidth: 2, borderRadius: 5 }, label: { show: few, fontFamily: FONT, fontSize: 11, formatter: (p) => (few && (p.value[2] || unit) ? Math.round(p.value[2]) : '') }, emphasis: { itemStyle: { borderColor: P.ink } } }] };
  }
  // Bars, columns, lines and areas.
  const flat = t.type === 'bar', lines = t.type === 'line' || t.type === 'area', stack = m.adds && !one && t.type !== 'line';
  const catAxis = { type: 'category', data: d.cats.map((c) => c.label), inverse: flat, boundaryGap: !lines, axisLabel: { ...text, color: P.ink, rotate: !flat && d.cats.length > (o.narrow ? 5 : 9) ? 38 : 0, width: flat ? 170 : undefined, overflow: 'truncate' }, axisLine: { lineStyle: { color: P.line } }, axisTick: { show: false } };
  const numAxis = amount(unit, m.max ? { max: m.max } : {});
  const labels = one && d.cats.length <= 16;
  return { ...base, legend: one ? undefined : legend, grid: { ...grid(one ? 22 : 36), right: flat || t.m === 'turnout' || t.m === 'attendance' ? 46 : 22 }, xAxis: flat ? numAxis : catAxis, yAxis: flat ? catAxis : numAxis,
    tooltip: { ...base.tooltip, trigger: 'axis', axisPointer: { type: lines ? 'line' : 'shadow', lineStyle: { color: P.muted }, shadowStyle: { color: P.line } }, formatter: (ps) => tip(d.cats[ps[0].dataIndex].full, ps.map((p) => [p.seriesName, show(p.value, unit, dp)])) },
    series: d.series.map((s, i) => { const color = paint(s, i); return lines
      ? { type: 'line', name: s.label, connectNulls: false, smooth: 0.25, symbol: 'circle', symbolSize: 9, stack: stack ? 'all' : undefined, lineStyle: { width: 2.5, color }, itemStyle: { color, borderColor: P.surface, borderWidth: 2 }, areaStyle: t.type === 'area' ? { opacity: stack ? 0.55 : 1, color: stack ? color : { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: tint(color, one ? 0.42 : 0.2) }, { offset: 1, color: tint(color, 0.02) }] } } : undefined,
        data: s.v.map((v, x) => ({ value: rd(v, dp), key: d.cats[x].k, itemStyle: { opacity: faded(t.by, d.cats[x].k) } })), label: { show: labels, position: 'top', color: P.ink, fontFamily: FONT, formatter: (p) => show(p.value, unit, dp) }, markLine: i === 0 && ['turnout', 'attendance'].includes(t.m) ? cut('y', D.limits.attendance, `${D.limits.attendance}%`) : undefined }
      : { type: 'bar', name: s.label, stack: stack ? 'all' : undefined, barMaxWidth: 34, barCategoryGap: '32%',
        data: s.v.map((v, x) => ({ value: rd(v, dp), key: d.cats[x].k, itemStyle: { opacity: faded(t.by, d.cats[x].k) } })),
        itemStyle: { color: t.by === 'grade' && one ? undefined : color, borderColor: P.surface, borderWidth: stack ? 1 : 0, borderRadius: stack ? 2 : flat ? [0, 6, 6, 0] : [6, 6, 0, 0] }, emphasis: { itemStyle: { shadowBlur: 14, shadowColor: tint(P.series[0], 0.5) } },
        ...(t.by === 'grade' && one ? { colorBy: 'data', color: d.cats.map((c) => P.grade[D.grades.findIndex((g) => g[1] === c.k)]) } : {}),
        label: { show: labels, position: flat ? 'right' : 'top', color: P.ink, fontFamily: FONT, fontWeight: 600, formatter: (p) => show(p.value, unit, dp) },
        markLine: i === 0 && ['turnout', 'attendance'].includes(t.m) ? cut(flat ? 'x' : 'y', D.limits.attendance, `${D.limits.attendance}%`) : undefined }; }) };
}
const faded = (dim, k) => (!S.f[dim]?.length || S.f[dim].includes(k) ? 1 : 0.24);
// The 3D box: axes, light and camera.
function space(t, o, ax) {
  const { P } = o, a = (x) => ({ ...x, nameTextStyle: { color: P.muted, fontFamily: FONT, fontSize: 12 }, nameGap: 24, axisLabel: { color: P.ink, fontFamily: FONT, fontSize: 11, margin: 10, interval: 0 }, axisLine: { lineStyle: { color: P.muted, opacity: 0.5 } }, splitLine: { lineStyle: { color: P.muted, opacity: 0.18 } }, splitArea: { show: false }, axisPointer: { lineStyle: { color: P.ink } } });
  return { xAxis3D: a(ax.x), yAxis3D: a(ax.y), zAxis3D: a(ax.z), grid3D: { boxWidth: t.wide ? 170 : 115, boxDepth: 85, boxHeight: 62, top: 0, environment: 'none', viewControl: { autoRotate: Boolean(o.motion && spin), autoRotateSpeed: 7, autoRotateAfterStill: 6, distance: o.narrow ? 235 : t.wide ? 222 : 206, center: [0, -9, 0], minDistance: 110, maxDistance: 420, alpha: 24, beta: 32, animation: o.motion },
    light: { main: { intensity: 1.15, shadow: true, shadowQuality: 'medium', alpha: 42, beta: 28 }, ambient: { intensity: 0.45 } } } };
}

// ---------------------------------------------------------------- the numbers at the top, and what they say

const KPIS = [
  { m: 'students', label: 'Students' }, { m: 'average', label: 'Average total' }, { m: 'pass', label: 'Pass rate' }, { m: 'attendance', label: 'Attendance', low: () => D.limits.attendance },
  { m: 'risk', label: 'At risk', flag: true }, { m: 'waiting', label: 'To be marked' },
];
const kpi = ({ m, fixed, dp }) => { if (fixed) return { v: fixed(), all: fixed(), unit: '', dp }; const x = MEASURES[m]; return { dp: x.dp, v: x.of(filtered(x.on)), all: x.of(FACTS[x.on]), unit: x.unit || '' }; };

// What a student should notice about their own record.
function myFindings() {
  const out = [], L = D.limits, by = DIMS.course.order(), code = (c) => D.courses[c].code;
  const res = filtered('result').filter((r) => r.t !== null).sort((a, b) => b.t - a.t);
  if (res.length > 1) out.push(`Your best total is in ${code(res[0].c)}, ${show(res[0].t, '%')}. Your lowest is in ${code(res.at(-1).c)}, ${show(res.at(-1).t, '%')}.`);
  for (const r of res.filter((x) => x.t < L.pass)) out.push(`Your total in ${code(r.c)} is below the ${L.pass}% pass mark so far.`);
  // Every class of the course counts here, whatever week or day is chosen.
  const met = FACTS.class.filter((m) => !S.f.course?.length || S.f.course.includes(m.c));
  for (const c of by) {
    const ms = met.filter((m) => m.c === c), came = sum(ms.map((m) => m.n)), p = L.attendance / 100;
    if (!ms.length || came / ms.length >= p) continue;
    const n = Math.ceil((p * ms.length - came) / (1 - p));
    out.push(`You attended ${came} of ${ms.length} classes in ${code(c)}. Attend the next ${n === 1 ? 'one' : `${n} in a row`} to reach ${L.attendance}%.`);
  }
  if (met.length && !out.some((x) => x.startsWith('You attended'))) out.push(`Your attendance is ${L.attendance}% or more in every course shown.`);
  const w = MEASURES.waiting.of(filtered('mark'));
  if (w) out.push(`${w} piece${w === 1 ? '' : 's'} of work you handed in ${w === 1 ? 'has' : 'have'} no result yet.`);
  return out;
}

function findings() {
  if (D.mine) return myFindings();
  const out = [], rs = filtered('result'), L = D.limits;
  const by = DIMS.course.order().map((c) => ({ c, v: MEASURES.average.of(rs.filter((r) => r.c === c)) })).filter((x) => x.v !== null).sort((a, b) => a.v - b.v);
  if (by.length > 1) out.push([`${D.courses[by[0].c].code} has the lowest average, ${show(by[0].v, '%')}. ${D.courses[by.at(-1).c].code} has the highest, ${show(by.at(-1).v, '%')}.`]);
  const both = rs.filter((r) => r.t !== null && r.a !== null), low = both.filter((r) => r.a < L.attendance), good = both.filter((r) => r.a >= L.attendance);
  if (low.length >= 5 && good.length >= 5) { const a = mean(vals(low, 't')), b = mean(vals(good, 't')); out.push([Math.abs(a - b) < 2 ? `Results are about the same above and below ${L.attendance}% attendance (${show(b, '%')} and ${show(a, '%')}).` : `Results average ${show(a, '%')} where attendance is below ${L.attendance}%, and ${show(b, '%')} where it is not. That is a link, not proof of cause.`]); }
  const wk = table({ m: 'turnout', by: 'week', type: 'line' }).cats.filter((c) => c.v !== null && faded('week', c.k) === 1);
  if (wk.length > 1) { const a = wk[0], b = wk.at(-1), d = b.v - a.v; out.push([`Turnout ${Math.abs(d) < 2 ? 'held steady' : d > 0 ? 'rose' : 'fell'} from ${show(a.v, '%')} in ${a.label.toLowerCase()} to ${show(b.v, '%')} in ${b.label.toLowerCase()}.`]); }
  const n = MEASURES.risk.of(rs);
  if (n) { const worst = DIMS.course.order().map((c) => ({ c, v: MEASURES.risk.of(rs.filter((r) => r.c === c)) })).sort((a, b) => b.v - a.v)[0]; out.push([`${n} student${n === 1 ? ' is' : 's are'} at risk.${by.length > 1 ? ` The most are in ${D.courses[worst.c].code} (${worst.v}).` : ''}`]); }
  const w = MEASURES.waiting.of(filtered('mark'));
  if (w) out.push([`${show(w)} piece${w === 1 ? '' : 's'} of work wait${w === 1 ? 's' : ''} to be marked.`]);
  return out.map((x) => x[0]);
}

// ---------------------------------------------------------------- the screen

const live = new Map();   // tile id -> { chart, sig, type }
let P;

const GLYPH = { big: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', save: 'M12 4v11M7 11l5 5 5-5M4 20h16', full: 'M3 8V3h5M21 8V3h-5M3 16v5h5M21 16v5h-5', turn: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5' };
const glyph = (k) => safe(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${GLYPH[k]}"/></svg>`);

function shell() {
  root.innerHTML = h`<div class="ins-top"><div class="ins-pages" role="tablist" aria-label="Dashboard pages">${PAGES.map(([k, l]) => h`<button type="button" role="tab" id="pg-${k}" data-page="${k}" aria-controls="ins-body">${l}</button>`)}</div>
    <div class="ins-tools"><details class="pop" id="views"><summary class="tool">Saved views</summary><div class="pop-in"></div></details><button type="button" class="tool" data-do="full">${glyph('full')}Full screen</button><button type="button" class="tool main" data-do="export">${glyph('save')}Export</button></div></div>
    <div class="ins-slicers" role="group" aria-label="Filters">${SLICERS.filter((k) => (!D.mine || k !== 'standing') && DIMS[k].order().length > 1).map((k) => h`<details class="pop slicer" data-dim="${k}"><summary><span>${DIMS[k].name}</span></summary><div class="pop-in"></div></details>`)}<button type="button" class="link" data-do="clear" hidden>Clear filters</button></div>
    <div class="ins-chips" aria-live="polite"></div>
    <div class="ins-kpis">${KPIS.map((k) => h`<button type="button" class="kpi" data-kpi="${k.m}" ${k.flag ? '' : safe('tabindex="-1" disabled')}><span>${k.label}</span><b></b><small></small></button>`)}</div>
    <section class="ins-says" aria-labelledby="says-h"><h2 id="says-h">What the figures say</h2><ul></ul></section>
    <div id="ins-body" role="tabpanel"></div>
    <div class="ins-pickbar" hidden><b></b><button type="button" class="tool main" data-do="export-picked">Export these</button><button type="button" class="tool" data-do="stop-pick">Cancel</button></div>
    <dialog class="ins-dialog" id="ins-export" aria-labelledby="ex-h"></dialog><dialog class="ins-dialog" id="ins-student" aria-labelledby="st-h"></dialog>`.s;
}

const tileHtml = (id) => { const t = spec(id); return h`<article class="vis ${t.wide ? 'wide' : ''} ${t.tall ? 'tall' : ''}" id="t-${id}" data-tile="${id}">
  <header><label class="pick" hidden><input type="checkbox" data-pick="${id}"><span class="vh">Choose ${t.title}</span></label><div class="tt"><h2>${t.title}</h2><p class="says"></p></div>
  <div class="tile-tools">${id === 'custom' ? '' : h`<select aria-label="How to show ${t.title}" data-type="${id}">${t.types.map((x) => h`<option value="${x}" ${x === t.type ? safe('selected') : ''}>${TYPES[x]}</option>`)}</select>`}<button type="button" class="ico spin" data-spin aria-label="Turn by itself" title="Turn by itself" hidden>${glyph('turn')}</button><button type="button" class="ico" data-big="${id}" aria-label="Make ${t.title} larger" title="Larger" aria-pressed="false">${glyph('big')}</button><button type="button" class="ico" data-save="${id}" aria-label="Export ${t.title}" title="Export">${glyph('save')}</button></div></header>
  <div class="plot"></div></article>`; };

function builder() {
  const b = S.build, dims = Object.keys(DIMS).filter((k) => fits(b.m, k)), list = (name, label, opts, now) => h`<label>${label}<select data-build="${name}">${opts.map(([k, l]) => h`<option value="${k}" ${k === now ? safe('selected') : ''}>${l}</option>`)}</select></label>`;
  const types = TILES.custom.types.filter((x) => (!['donut', 'tree'].includes(x) || (MEASURES[b.m].adds && !b.split)) && (!['heat', 'bars3d'].includes(x) || b.split));
  if (!types.includes(b.type)) b.type = types[0];
  return h`<div class="ins-build">${list('m', 'Show', Object.entries(MEASURES).map(([k, m]) => [k, m.name]), b.m)}${list('by', 'for each', dims.map((k) => [k, DIMS[k].name]), b.by)}${list('split', 'split by', [['', 'Nothing'], ...dims.filter((k) => k !== b.by).map((k) => [k, DIMS[k].name])], b.split)}${list('type', 'as', types.map((k) => [k, TYPES[k]]), b.type)}</div>`;
}

function openPage() {
  for (const x of live.values()) x.chart?.dispose();
  live.clear();
  const [k, , tiles] = PAGES.find(([p]) => p === S.page);
  $('#ins-body').setAttribute('aria-labelledby', `pg-${k}`);
  $('#ins-body').innerHTML = h`${k === 'build' ? builder() : ''}<div class="tiles">${tiles.map(tileHtml)}</div>`.s;
  for (const b of $$('[data-page]')) { const on = b.dataset.page === k; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  setPicking(picking);
  refresh();
}

let gl3d;
const need3d = () => (gl3d ||= import('./vendor/charts/charts3d.js'));
const webgl = (() => { let ok; return () => (ok ??= Boolean(document.createElement('canvas').getContext('webgl'))); })();
const is3d = (type) => type === 'bars3d' || type === 'dots3d';

async function drawTile(id) {
  const el = $(`#t-${id}`), t = spec(id);
  if (!el) return;
  const box = $('.plot', el), now = live.get(id) || {};
  $('h2', el).textContent = t.title;
  if (is3d(t.type) && !webgl()) { t.type = t.kind ? 'dots' : 'heat'; t.note = 'This device cannot draw in 3D, so this is the flat version.'; }
  const on = t.kind ? 'result' : MEASURES[t.m].on, deaf = active().filter(([k]) => !DIMS[k].on.includes(on)).map(([k]) => DIMS[k].name.toLowerCase());
  $('.says', el).textContent = [t.note, deaf.length && `Not affected by the ${deaf.join(' or ')} filter.`].filter(Boolean).join(' ');
  const spinner = $('[data-spin]', el); spinner.hidden = !is3d(t.type) || still; spinner.setAttribute('aria-pressed', String(spin));
  const data = rowsOf(id);
  if (t.type === 'table' || !data.rows.length) {
    now.chart?.dispose(); live.set(id, { type: 'table' });
    box.innerHTML = (data.rows.length ? h`<div class="scroll" tabindex="0" role="region" aria-label="${t.title}"><table><thead><tr>${data.columns.map((c) => h`<th>${c}</th>`)}</tr></thead><tbody>${data.rows.slice(0, 500).map((r) => h`<tr>${r.map((v) => h`<td>${typeof v === 'number' ? v.toLocaleString('en-GB') : v ?? '–'}</td>`)}</tr>`)}</tbody></table></div>` : h`<p class="none">Nothing to show for these filters.</p>`).s;
    return;
  }
  if (is3d(t.type)) await need3d();
  if (!el.isConnected || spec(id).type !== (S.types[id] || spec(id).type)) return;
  let { chart, sig } = live.get(id) || {};
  if (chart && is3d(live.get(id).type) !== is3d(t.type)) { chart.dispose(); chart = null; }
  if (!chart) {
    box.textContent = '';
    chart = init(box, null, { renderer: 'canvas' });
    chart.on('click', (p) => clicked(id, p));
    sig = '';
  }
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `${t.title}. ${data.rows.slice(0, 8).map((r) => r.slice(t.kind === 'dots' ? 2 : 0).join(' ')).join('; ')}${data.rows.length > 8 ? `; and ${data.rows.length - 8} more. Choose Table to read them all.` : '.'}`);
  const opt = draw(t, { P, motion: !still, narrow: box.clientWidth < 480 });
  const next = [t.type, t.split, t.by, opt.series.length, opt.series.map((s) => s.data.length).join()].join('|');
  if (box.dataset.w !== String(box.clientWidth)) { chart.resize(); box.dataset.w = box.clientWidth; }
  chart.setOption(opt, { notMerge: next !== sig });
  live.set(id, { chart, sig: next, type: t.type });
}

function clicked(id, p) {
  const t = spec(id), d = p.data || {};
  if (d.row) return student(d.row.s);
  if (t.kind === 'flow') { if (d.dim) toggle(d.dim, d.key, true); return; }
  if (d.key === undefined || d.key === null) return;
  const dim = t.kind === 'box' ? 'course' : t.by;
  if (t.split && d.key2 !== undefined && dim !== 'course') { S.f[dim] = [d.key]; toggle(t.split, d.key2, true); } else toggle(dim, d.key, !(p.event?.event?.ctrlKey || p.event?.event?.metaKey));
}

const last = {};
function numbers() {
  for (const k of KPIS) {
    const el = $(`[data-kpi="${k.m}"]`), x = kpi(k), b = $('b', el), from = last[k.m] ?? 0, to = x.v;
    last[k.m] = to;
    el.classList.toggle('bad', Boolean((k.flag && to) || (k.low && to !== null && to < k.low())));
    $('small', el).textContent = active().length && x.v !== x.all ? `${show(x.all, x.unit, x.dp)} without filters` : k.flag ? 'press to filter' : '';
    if (still || to === null) { b.textContent = show(to, x.unit, x.dp); continue; }
    const start = performance.now(), whole = Number.isInteger(to);
    const step = (now) => { if (last[k.m] !== to) return; const q = Math.min(1, (now - start) / 700), v = from + (to - from) * (1 - (1 - q) ** 3); b.textContent = show(q === 1 ? to : whole ? Math.round(v) : v, x.unit, x.dp); if (q < 1) requestAnimationFrame(step); };
    b.textContent = show(to, x.unit, x.dp); requestAnimationFrame(step);
  }
}

function filters() {
  for (const el of $$('.slicer')) {
    const k = el.dataset.dim, d = DIMS[k], mine = S.f[k] || [], open = $('.pop-in', el), focus = open.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    $('summary span', el).textContent = mine.length ? `${d.name}: ${mine.length === 1 ? d.label(mine[0]) : mine.length}` : d.name;
    el.classList.toggle('set', Boolean(mine.length));
    open.innerHTML = h`${d.order().map((x, i) => h`<label><input type="checkbox" data-key="${i}" ${mine.includes(x) ? safe('checked') : ''}>${(d.full || d.label)(x)}</label>`)}`.s;
    if (focus) $(`[data-key="${focus}"]`, open)?.focus();
  }
  const on = active();
  $('.ins-chips').innerHTML = h`${on.flatMap(([k, v]) => v.map((x) => h`<button type="button" data-chip="${k}" data-key="${DIMS[k].order().indexOf(x)}" aria-label="Remove filter ${DIMS[k].name} ${DIMS[k].label(x)}">${DIMS[k].name}: ${DIMS[k].label(x)} <i aria-hidden="true">×</i></button>`))}`.s;
  $('[data-do=clear]').hidden = !on.length;
  $('.ins-says ul').innerHTML = h`${findings().map((x) => h`<li>${x}</li>`)}`.s;
  $('.ins-says').hidden = S.page !== 'summary' || !$('.ins-says li');
}

function refresh() {
  history.replaceState(null, '', `#${encodeURIComponent(pack())}`);
  P = screenPaint();
  filters(); numbers();
  for (const id of PAGES.find(([k]) => k === S.page)[2]) drawTile(id).catch((e) => { console.error(e); const b = $(`#t-${id} .plot`); if (b) b.innerHTML = '<p class="none">This chart could not be drawn. Choose Table to read the figures.</p>'; });
}

function student(s) {
  const [name, matric, level] = D.students[s], rows = FACTS.result.filter((r) => r.s === s), box = $('#ins-student');
  box.innerHTML = h`<form method="dialog"><h2 id="st-h">${name}</h2><p class="muted">${[matric, level && `${level} level`].filter(Boolean).join(' · ')}</p>
    <table><thead><tr><th>Course</th><th>Total</th><th>Grade</th><th>Attendance</th><th>Standing</th></tr></thead><tbody>${rows.map((r) => h`<tr><td>${course(r).code}</td><td>${show(r.t, '%')}</td><td>${r.g || '–'}</td><td>${show(r.a, '%')}</td><td>${STANDING[r.st]}</td></tr>`)}</tbody></table>
    <div class="row"><a class="tool" href="?tab=students&amp;q=${encodeURIComponent(matric || name)}">Open in the student list</a><button class="tool main">Close</button></div></form>`.s;
  box.showModal();
}

function savedViews() {
  $('#views .pop-in').innerHTML = h`${views().map((v, i) => h`<div class="view"><button type="button" class="link" data-view="${i}">${v.name}</button><button type="button" class="link" data-forget="${i}" aria-label="Delete ${v.name}">×</button></div>`)}
    <form data-saveview><label>Save this page and its filters as<input name="name" maxlength="40" required placeholder="Level 300, at risk"></label><button class="tool main">Save</button></form><button type="button" class="link" data-do="copy">Copy a link to this view</button><p class="muted small">Views are kept on this device. ${D.mine ? 'A link opens your own figures: anyone else who opens it sees theirs.' : 'A link only works for people who may see these reports.'}</p>`.s;
}

// ---------------------------------------------------------------- files: pictures, PDF, Excel, CSV

function setPicking(on) {
  picking = on;
  if (!on) picked.clear();
  root.classList.toggle('picking', on);
  for (const l of $$('.pick')) { l.hidden = !on; $('input', l).checked = picked.has($('input', l).dataset.pick); }
  $('.ins-pickbar').hidden = !on;
  $('.ins-pickbar b').textContent = `${picked.size} chart${picked.size === 1 ? '' : 's'} chosen`;
  $('[data-do=export-picked]').disabled = !picked.size;
}

function exportDialog(what, id) {
  const box = $('#ins-export'), radio = (name, opts, now) => opts.map(([k, l, s]) => h`<label class="choice"><input type="radio" name="${name}" value="${k}" ${k === now ? safe('checked') : ''}><span><b>${l}</b>${s ? h`<small>${s}</small>` : ''}</span></label>`);
  const page = PAGES.find(([k]) => k === S.page)[1];
  const scopes = [...(id ? [['one', spec(id).title, 'This chart only']] : []), ...(picked.size ? [['picked', `The ${picked.size} chosen`, 'Charts you ticked']] : []), ['page', 'This whole page', page], ['all', 'Every page', 'All charts'], ...(what === 'picked' ? [] : [['choose', 'Choose charts…', 'Tick the ones you want']])];
  box.innerHTML = h`<form method="dialog"><h2 id="ex-h">Export</h2>
    <fieldset><legend>What</legend><div class="opts">${radio('what', scopes, what)}</div></fieldset>
    <fieldset><legend>File</legend><div class="opts">${radio('format', [['png', 'PNG', 'Sharp picture'], ['jpeg', 'JPEG', 'Smaller picture'], ['pdf', 'PDF', 'To print or send'], ['xlsx', 'Excel', 'The figures'], ['csv', 'CSV', 'The figures, plain']], 'png')}</div></fieldset>
    <fieldset data-for="picture"><legend>Look</legend><div class="opts">${radio('look', [['screen', 'As on screen', 'Your colours'], ['light', 'White', 'Best for print'], ['dark', 'Dark', 'For slides']], 'screen')}</div>
      <label class="tick"><input type="checkbox" name="top" ${what === 'one' ? '' : safe('checked')}> Include the headline numbers</label></fieldset>
    ${D.mine ? '' : h`<fieldset data-for="figures" hidden><legend>Privacy</legend><label class="tick"><input type="checkbox" name="names"> Include student names and matric numbers</label></fieldset>`}
    <p class="ex-note" role="status"></p><div class="row"><button type="button" class="tool" data-do="close">Cancel</button><button type="button" class="tool main" data-do="go">Download</button></div></form>`.s;
  box.showModal();
}

const ids = (what, id) => (what === 'one' ? [id] : what === 'picked' ? [...picked] : what === 'page' ? PAGES.find(([k]) => k === S.page)[2] : uniq(PAGES.flatMap(([k, , t]) => (k === 'build' ? [] : t))));
const filterLine = () => active().map(([k, v]) => `${DIMS[k].name}: ${v.map(DIMS[k].label).join(', ')}`).join(' · ');

function save(blob, ext) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = `${D.slug}-${D.mine ? 'my-progress' : 'reports'}-${new Date().toISOString().slice(0, 10)}.${ext}`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function runExport(f, id) {
  const what = f.get('what'), format = f.get('format'), list = ids(what, id);
  const title = D.mine ? `${D.students[0][0]}: my progress` : `${D.account}: reports`, subtitle = [D.mine && `${D.account}${D.students[0][1] ? `, ${D.students[0][1]}` : ''}`, D.semester, filterLine() && `Filtered by ${filterLine()}`, new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })].filter(Boolean).join(' · ');
  if (format === 'xlsx' || format === 'csv') {
    const names = f.get('names') === 'on';
    const sheets = [{ name: 'Headline numbers', columns: ['Measure', 'Value'], rows: KPIS.map((k) => { const x = kpi(k); return [`${k.label}${x.unit ? ' %' : ''}`, rd(x.v, x.dp)]; }) }, ...list.map((t) => ({ name: spec(t).title, ...rowsOf(t, names) }))];
    const out = fileBytes(format, { title, subtitle, sheets: what === 'one' ? sheets.slice(1) : sheets });
    return save(new Blob([out.body], { type: out.type }), format);
  }
  const look = f.get('look'), p = look === 'screen' ? P : { ...PAINT[look], accent: PAINT[look].series[0] };
  const top = f.get('top') === 'on', paged = format === 'pdf', sheets = plan(list, top, paged);
  for (const x of sheets.flat().flatMap((r) => r.r)) Object.assign(x, await picture(x, p));
  const pages = compose(sheets, { p, title, subtitle, top, paged });
  if (format === 'pdf') {
    const out = [];
    for (const c of pages) out.push({ jpeg: new Uint8Array(await (await toBlob(c, 'image/jpeg', 0.93)).arrayBuffer()), w: c.width, h: c.height });
    return save(new Blob([picturesPdf(title, out)], { type: 'application/pdf' }), 'pdf');
  }
  save(await toBlob(pages[0], `image/${format}`, 0.94), format === 'jpeg' ? 'jpg' : 'png');
}
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture is too large. Export fewer charts.'))), type, q));

const W = 1600, GAP = 28, EDGE = 44, HALF = (W - 2 * EDGE - GAP) / 2, HEAD = 74, PAD = 20;
const headOf = (top) => 118 + (top ? 122 : 0), A4 = Math.round((W * 595) / 842);
// Where everything goes: two charts side by side where they fit; in a PDF, two rows to a page, stretched to fill it.
function plan(list, top, paged) {
  const rows = [];
  for (const id of list) {
    const t = spec(id), x = { id, w: t.wide || list.length === 1 ? W - 2 * EDGE : HALF, h: t.tall ? 520 : 390 }, r = rows.at(-1);
    if (list.length === 1) x.h = paged ? 700 : 560;
    if (r?.length === 1 && r[0].w === HALF && x.w === HALF && r[0].h === x.h) r.push(x); else rows.push([x]);
  }
  for (const r of rows) if (r.length === 1) r[0].w = W - 2 * EDGE;
  const sheets = [];
  if (paged) for (let i = 0; i < rows.length; i += 2) sheets.push(rows.slice(i, i + 2)); else sheets.push(rows);
  return sheets.map((s, n) => {
    let y = n ? 60 : headOf(top);
    const each = paged ? Math.min(700, Math.floor((A4 - y - 20) / s.length) - GAP) : 0;
    return s.map((r) => { for (const x of r) x.h = each || x.h; const at = y; y += r[0].h + GAP; return { r, y: at }; });
  });
}
// One chart drawn off screen at a fixed size, so a file looks the same from a phone and from a desktop.
async function picture({ id, w, h: ht }, p) {
  const t = spec(id), data = rowsOf(id, true);
  if (is3d(t.type) && !webgl()) t.type = t.kind ? 'dots' : 'heat';
  if (t.type === 'table' || !data.rows.length) return { t, w, h: ht, data };
  if (is3d(t.type)) await need3d();
  const box = document.createElement('div');
  box.style.cssText = `position:fixed;left:-9999px;top:0;width:${w - 2 * PAD}px;height:${ht - HEAD - 8}px`;
  document.body.append(box);
  const chart = init(box, null, { renderer: 'canvas', devicePixelRatio: 2 });
  try {
    const done = new Promise((ok) => { chart.on('finished', ok); setTimeout(ok, is3d(t.type) ? 2500 : 1200); });
    chart.setOption(draw(t, { P: p, motion: false, file: true }));
    await done;
    if (is3d(t.type)) await new Promise((ok) => setTimeout(ok, 700));   // the camera reaches its place a few frames later
    const img = new Image();
    img.src = chart.getDataURL({ type: 'png', pixelRatio: 2 });
    await img.decode();
    return { t, w, h: ht, img };
  } finally { chart.dispose(); box.remove(); }
}

function compose(sheets, { p, title, subtitle, top, paged }) {
  const width = W;
  const bg = p.surface === '#ffffff' ? '#f4f6fb' : null;
  return sheets.map((s, n) => {
    const hgt = paged ? A4 : s.at(-1).y + s.at(-1).r[0].h + EDGE, c = document.createElement('canvas'), k = Math.min(2, Math.sqrt(1.4e8 / (width * hgt)) || 2, 16000 / hgt);
    c.width = Math.round(width * k); c.height = Math.round(hgt * k);
    const g = c.getContext('2d'); g.scale(k, k);
    const write = (s2, x, yy, size, color, weight = 400, max = width - 2 * EDGE) => { g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; let q = String(s2); if (g.measureText(q).width > max) { while (q && g.measureText(`${q}…`).width > max) q = q.slice(0, -1); q += '…'; } g.fillText(q, x, yy); };
    const card = (x, yy, w, hh) => { g.fillStyle = p.surface; g.strokeStyle = p.line; g.beginPath(); g.roundRect(x, yy, w, hh, 18); g.fill(); g.stroke(); };
    g.fillStyle = bg || (p === P ? css('--bg') : '#0c1122'); g.fillRect(0, 0, width, hgt);
    if (n === 0) {
      write(title, EDGE, 62, 32, p.ink, 750); write(subtitle, EDGE, 92, 16, p.muted);
      if (top) { const kw = (width - 2 * EDGE - 5 * 14) / 6; KPIS.forEach((q, i) => { const x = EDGE + i * (kw + 14), v = kpi(q); card(x, 116, kw, 98); write(q.label, x + 18, 146, 15, p.muted, 500, kw - 30); write(show(v.v, v.unit, v.dp), x + 18, 190, 34, p.ink, 800); }); }
    } else write(`${title}, page ${n + 1} of ${sheets.length}`, EDGE, 38, 15, p.muted);
    for (const { r, y: yy } of s) r.reduce((x, f) => {
      const { w } = f;
      card(x, yy, w, f.h); write(f.t.title, x + PAD, yy + 36, 20, p.ink, 700, w - 2 * PAD); if (f.t.note) write(f.t.note.replace(/ (Press|Drag).*$/, ''), x + PAD, yy + 58, 13, p.muted, 400, w - 2 * PAD);
      if (f.img) g.drawImage(f.img, x + PAD, yy + HEAD, w - 2 * PAD, f.h - HEAD - 8);
      else if (!f.data.rows.length) write('Nothing to show for these filters.', x + PAD, yy + 110, 16, p.muted);
      else {
        const cw = (w - 2 * PAD) / f.data.columns.length, fit = Math.floor((f.h - HEAD - 60) / 25), more = f.data.rows.length - fit;
        f.data.columns.forEach((q, i) => write(q, x + PAD + i * cw, yy + HEAD + 14, 13, p.muted, 700, cw - 8));
        f.data.rows.slice(0, fit).forEach((q, j) => q.forEach((v, i) => write(typeof v === 'number' ? v.toLocaleString('en-GB') : v ?? '–', x + PAD + i * cw, yy + HEAD + 40 + j * 25, 14, p.ink, 400, cw - 8)));
        if (more > 0) write(`and ${more} more rows: export as Excel or CSV for all of them`, x + PAD, yy + f.h - 14, 13, p.muted);
      }
      return x + w + GAP;
    }, EDGE);
    return c;
  });
}

// ---------------------------------------------------------------- what people press

let asked = null;
function listen() {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.page) { S.page = d.page; openPage(); }
    else if (d.chip) toggle(d.chip, DIMS[d.chip].order()[d.key]);
    else if (d.kpi === 'risk') { S.f.standing = S.f.standing?.length === 3 ? [] : ['low', 'fail', 'both']; refresh(); }
    else if (d.save) { asked = d.save; exportDialog('one', d.save); }
    else if (d.big) { const t = $(`#t-${d.big}`), on = t.classList.toggle('big'); b.setAttribute('aria-pressed', String(on)); live.get(d.big)?.chart?.resize(); drawTile(d.big); if (on) t.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' }); }
    else if (d.spin !== undefined) { spin = !spin; refresh(); }
    else if (d.view) { S = unpack(views()[d.view].state); $('#views').open = false; openPage(); }
    else if (d.forget) { const v = views(); v.splice(d.forget, 1); localStorage.setItem(store, JSON.stringify(v)); savedViews(); }
    else if (d.do === 'clear') { S.f = {}; refresh(); }
    else if (d.do === 'full') { if (document.fullscreenElement) document.exitFullscreen(); else root.requestFullscreen?.(); }
    else if (d.do === 'export') { asked = null; exportDialog('page'); }
    else if (d.do === 'export-picked') { asked = null; exportDialog('picked'); }
    else if (d.do === 'stop-pick') setPicking(false);
    else if (d.do === 'close') $('#ins-export').close();
    else if (d.do === 'copy') { try { await navigator.clipboard.writeText(location.href); b.textContent = 'Link copied'; } catch { b.textContent = 'Copy the address of this page instead'; } }
    else if (d.do === 'go') {
      const f = new FormData($('#ins-export form')), note = $('.ex-note');
      if (f.get('what') === 'choose') { $('#ins-export').close(); return setPicking(true); }
      b.disabled = true; note.textContent = 'Making the file…';
      await new Promise((ok) => setTimeout(ok, 30));
      try { await runExport(f, asked); $('#ins-export').close(); if (picking) setPicking(false); } catch (err) { console.error(err); note.textContent = `That did not work: ${err.message}`; }
      b.disabled = false;
    }
  });
  root.addEventListener('change', (e) => {
    const t = e.target, d = t.dataset, dim = t.closest('.slicer')?.dataset.dim;
    if (dim) toggle(dim, DIMS[dim].order()[d.key]);
    else if (d.type) { S.types[d.type] = t.value; refresh(); }
    else if (d.pick) { if (t.checked) picked.add(d.pick); else picked.delete(d.pick); setPicking(true); }
    else if (d.build) {
      S.build[d.build] = t.value;
      if (!fits(S.build.m, S.build.by)) S.build.by = 'course';
      if (S.build.split && (!fits(S.build.m, S.build.split) || S.build.split === S.build.by)) S.build.split = '';
      const name = d.build; $('.ins-build').outerHTML = builder().s; $(`[data-build="${name}"]`).focus(); refresh();
    } else if (t.name === 'format') { const figures = ['xlsx', 'csv'].includes(t.value); for (const x of $$('[data-for]')) x.hidden = (x.dataset.for === 'figures') !== figures; }
  });
  root.addEventListener('submit', (e) => { if (!e.target.matches('[data-saveview]')) return; e.preventDefault(); const name = new FormData(e.target).get('name').trim(); if (!name) return; try { localStorage.setItem(store, JSON.stringify([...views().filter((v) => v.name !== name), { name, state: pack() }].slice(-20))); } catch { /* storage is off */ } savedViews(); });
  root.addEventListener('keydown', (e) => {
    const tab = e.target.closest('[role=tab]');
    if (tab && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { const all = $$('[role=tab]'), n = all[(all.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length]; n.click(); n.focus(); }
    if (e.key === 'Escape') { const p = e.target.closest('.pop[open]'); if (p) { p.open = false; $('summary', p).focus(); } }
  });
  // One open list at a time; a press anywhere else closes it.
  document.addEventListener('pointerdown', (e) => { for (const p of $$('.pop[open]')) if (!p.contains(e.target)) p.open = false; });
  $('#views').addEventListener('toggle', () => $('#views').open && savedViews());
  let wait; new ResizeObserver(() => { clearTimeout(wait); wait = setTimeout(() => { for (const x of live.values()) x.chart?.resize({ animation: { duration: still ? 0 : 250 } }); }, 80); }).observe(root);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refresh);
  addEventListener('hashchange', () => { S = unpack(decodeURIComponent(location.hash.slice(1))); openPage(); });
  // Number cards lean towards the pointer.
  if (!still && matchMedia('(pointer: fine)').matches) $('.ins-kpis').addEventListener('pointermove', (e) => { const k = e.target.closest('.kpi'); for (const x of $$('.kpi')) if (x !== k) x.style.transform = ''; if (!k) return; const r = k.getBoundingClientRect(); k.style.transform = `perspective(600px) rotateY(${(((e.clientX - r.left) / r.width) - 0.5) * 14}deg) rotateX(${(0.5 - (e.clientY - r.top) / r.height) * 14}deg) translateZ(8px)`; });
  $('.ins-kpis').addEventListener('pointerleave', () => { for (const x of $$('.kpi')) x.style.transform = ''; });
}

(async () => {
  const q = new URLSearchParams(root.dataset.src.slice(1));
  const res = await fetch(`?data=1${q.has('mine') ? '&mine=1' : ''}`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`figures: ${res.status}`);
  prepare(await res.json());
  if (!D.courses.length) { root.innerHTML = '<p class="muted">There are no courses to report on yet.</p>'; if (D.mine) root.hidden = true; return; }
  S = unpack(decodeURIComponent(location.hash.slice(1)) || '[]');
  const only = D.courses.findIndex((c) => c.id === Number(q.get('pick')));
  if (only >= 0 && !location.hash) S.f.course = [only];
  shell(); listen(); openPage();
  document.getElementById('plain').hidden = true;
})().catch((e) => { console.error(e); root.innerHTML = '<p class="muted">The interactive dashboard could not start here, so the same figures are below as tables.</p>'; });
