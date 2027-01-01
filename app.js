import {Chessground} from './chessground.min.js';
import {Chess} from './chess.js';

const $ = s => document.querySelector(s);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// ------------------------------------------------------------ lokale Daten (statt Server)
let D = null;                       // entschlüsselte Repertoire-Daten
const LS = {get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v))};
const NU = u => ({e1h1:'e1g1', e1a1:'e1c1', e8h8:'e8g8', e8a8:'e8c8'})[u] || u;
const sameU = (a, b) => NU(a) === NU(b);
const AUTO_MIN = 10, AUTO_GAP = 30;   // >= 10 Meisterpartien und Engine max. 30 cp hinter dem Besten
function gapOk(d, uci) {   // Engine max. AUTO_GAP cp hinter dem Besten (Sicht des Ziehenden); ohne Wert: ok
  const moves = (d.explorer && d.explorer.moves) || [];
  const sg = d.turn === 'b' ? -1 : 1;
  const val = e => !e ? null : sg * (e.mate !== undefined ? (e.mate > 0 ? 1e5 : -1e5) : e.cp);
  const lines = (d.eval && d.eval.lines) || (d.live && d.live.lines) || [];
  const ev = m => { const l = lines.find(x => sameU(x.uci, m.uci)); return val(l || m.eval); };
  const vals = moves.map(ev).filter(v => v !== null).concat(lines.map(val));
  const best = vals.length ? Math.max(...vals) : null;
  const m = moves.find(x => sameU(x.uci, uci));
  const v = m ? ev(m) : null;
  return v === null || best === null || v >= best - AUTO_GAP;
}
// Ohne Meisterzug mit >=10 Partien (Nutzerregel): Weiss-Zug unter 0,00 ist keine Hauptvariante; Schwarz nach Guenstigkeit fuer Schwarz sortiert.
function noMasters(d) { return !((d.explorer && d.explorer.moves) || []).some(m => m.white + m.draws + m.black >= 10); }
function whiteCut(d, uci) {
  if (d.turn !== 'w' || !noMasters(d)) return false;
  const l = ((d.eval && d.eval.lines) || (d.live && d.live.lines) || []).find(x => sameU(x.uci, uci));
  const m = ((d.explorer && d.explorer.moves) || []).find(x => sameU(x.uci, uci));
  const e = l || (m && m.eval);
  return !!e && (e.mate !== undefined ? e.mate < 0 : e.cp < 0);
}
function autoMains(d) {
  const moves = (d.explorer && d.explorer.moves) || [];
  const sg = d.turn === 'b' ? -1 : 1;
  const val = e => !e ? null : sg * (e.mate !== undefined ? (e.mate > 0 ? 1e5 : -1e5) : e.cp);
  const lines = (d.eval && d.eval.lines) || (d.live && d.live.lines) || [];
  const ev = m => { const l = lines.find(x => sameU(x.uci, m.uci)); return val(l || m.eval); };
  const vals = moves.map(ev).filter(v => v !== null).concat(lines.map(val));
  const best = vals.length ? Math.max(...vals) : null;
  const side = (d.alts || []).filter(x => x.kind !== 'haupt');   // bewusst als Nebenvariante/widerlegt markiert
  const open = best !== null && Math.abs(best) < 100;             // Eröffnung nicht vorbei (|Eval| < 1,00)
  const inGap = v => v !== null && best !== null && v >= best - AUTO_GAP;
  const ok = m => !side.some(x => sameU(x.uci, m.uci)) && (((m.white + m.draws + m.black) >= AUTO_MIN && (ev(m) === null || best === null || inGap(ev(m)))) || (open && inGap(ev(m))));
  const out = moves.filter(ok);
  if (open) for (const l of lines) {   // Enginezüge in der 0,3-Range auch ohne Meisterpartien
    if (!inGap(val(l)) || out.some(x => sameU(x.uci, l.uci)) || moves.some(x => sameU(x.uci, l.uci)) || side.some(x => sameU(x.uci, l.uci))) continue;
    const san = Array.isArray(l.san) ? l.san[0] : String(l.san || l.uci).split(' ').pop().replace(/^\d+\.+/, '');
    out.push({uci: l.uci, san: String(san).replace(/^\d+\.+/, ''), white: 0, draws: 0, black: 0});
  }
  return out.filter(m => !whiteCut(d, m.uci));
}
function mainSortKey(d, uci) {
  const m = ((d.explorer && d.explorer.moves) || []).find(x => sameU(x.uci, uci));
  const el = ((d.eval && d.eval.lines) || (d.live && d.live.lines) || []).find(x => sameU(x.uci, uci));
  const ev = el || (m && m.eval);
  const g = m ? m.white + m.draws + m.black : 0;
  const sc = g >= 10 ? ((d.turn === 'b' ? m.black : m.white) + m.draws / 2) / g : null;
  const en = !ev ? null : (ev.mate !== undefined ? (ev.mate > 0 ? 1e6 - ev.mate : -1e6 - ev.mate) : ev.cp);
  return {sc, en};
}
function sortMains(d, list) {
  const k = new Map(list.map(x => [x, mainSortKey(d, x.uci)]));
  const blackByEngine = d.turn === 'b';
  return [...list].sort((x, y) => {
    const a = k.get(x), b = k.get(y);
    if ((a.sc !== null) !== (b.sc !== null)) return a.sc !== null ? -1 : 1;   // Zuege mit Score zuerst
    if (a.sc !== null) return b.sc - a.sc;
    if (blackByEngine) return (a.en ?? Infinity) - (b.en ?? Infinity);         // Schwarz: kleinster Wert zuerst
    return (b.en ?? -Infinity) - (a.en ?? -Infinity);                           // ohne Score: nach Engine
  });
}
function mainStats(d, uci) {
  const m = ((d.explorer && d.explorer.moves) || []).find(x => sameU(x.uci, uci));
  const parts = [];
  const el = ((d.eval && d.eval.lines) || (d.live && d.live.lines) || []).find(x => sameU(x.uci, uci));
  const ev = el || (m && m.eval);
  if (ev) parts.push(`Engine ${fmtEval(ev)}`);
  const g = m ? m.white + m.draws + m.black : 0;
  if (g >= 10) {
    const sc = (((d.turn === 'b' ? m.black : m.white) + m.draws / 2) / g * 100).toFixed(1).replace('.', ',');
    parts.push(`Score ${sc} %`);
  }
  return parts.length ? `<br><span class="muted">${parts.join(' · ')}</span>` : '';
}
function normKey(fen) {
  const ch = new Chess(fen), p = ch.fen().split(' ');
  return `${p[0]} ${p[1]} ${p[2]} ${p[3]}`;
}
const rpm = key => D.rep[key] || null;
function evalRow(key) { return D.evals[key] || null; }
function localPosition(fen) {
  const ch = new Chess(fen), key = normKey(fen);
  const turn = ch.turn();
  const rm = rpm(key);
  const ex = D.ex[key] ? JSON.parse(JSON.stringify(D.ex[key])) : {white: 0, draws: 0, black: 0, moves: [], offline: true};
  for (const m of ex.moves) {
    const c2 = new Chess(fen);
    try { c2.move({from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4]}); } catch (e) { continue; }
    const k2 = normKey(c2.fen());
    m.in_rep = !!rpm(k2) || (D.alt[k2] || []).some(a => a.kind === 'haupt') || (turn === 'w' && ((rm && sameU(rm.uci, m.uci)) || (D.alt[key] || []).some(a => a.kind === 'haupt' && sameU(a.uci, m.uci))));
    const e2 = evalRow(k2);
    if (e2) { const l = e2.lines[0]; m.eval = {}; if ('cp' in l) m.eval.cp = l.cp; if ('mate' in l) m.eval.mate = l.mate; m.eval_depth = e2.depth; }
  }
  const notes = LS.get('notes', {});
  return {alts: D.alt[key] || [], explain: D.explain[key] || [], key, turn, explorer: ex, eval: evalRow(key), live: null,
          rep: rm, note: key in notes ? notes[key] : (D.notes[key] || ''), job: null};
}
const inOp = (k, op) => !op || (LAB[k] && LAB[k][2].includes(op));
function localTrain() { // Wiederholungsplan wie am Mac (SM-2-light)
  const t = LS.get('train', {});
  for (const k of Object.keys(D.rep)) if (!t[k]) t[k] = {due: 0, interval: 0, ease: 2.5, reps: 0};
  for (const k of Object.keys(t)) if (!D.rep[k]) delete t[k];
  return t;
}
const api = async (p, o) => {
  const u = new URL(p, 'http://x'), q = u.searchParams, m = (o && o.method) || 'GET', body = o && o.body ? JSON.parse(o.body) : {};
  if (u.pathname === '/api/position') return localPosition(q.get('fen'));
  if (u.pathname === '/api/repertoire') {
    const out = Object.entries(D.rep).map(([key, r]) => {
      const fen = key + ' 0 1', ev = evalRow(key), nk = (() => { const c = new Chess(fen); c.move({from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4]}); return normKey(c.fen()); })();
      const e2 = evalRow(nk);
      return {fen, san: r.san, uci: r.uci, note: (LS.get('notes', {})[key] ?? D.notes[key]) || '', move_no: new Chess(fen).moveNumber(),
              eval: e2 ? (({cp, mate}) => cp !== undefined ? {cp} : {mate})(e2.lines[0]) : null};
    });
    return {moves: out, gaps: 0};
  }
  if (u.pathname === '/api/train/openings') {
    const t = localTrain(), now = Date.now() / 1000, cnt = {};
    for (const [k, v] of Object.entries(t)) for (const pf of (LAB[k] ? LAB[k][2] : ['Sonstige'])) { const c = cnt[pf] || (cnt[pf] = [0, 0]); c[0]++; if (v.due <= now) c[1]++; }
    return Object.entries(cnt).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([name, c]) => ({name, total: c[0], due: c[1]}));
  }
  if (u.pathname === '/api/train/next') {
    const t = localTrain(), now = Date.now() / 1000, op = q.get('opening') || '';
    const due = Object.entries(t).filter(([k, v]) => v.due <= now && inOp(k, op)).sort((a, b) => a[1].due - b[1].due);
    const total = Object.keys(t).filter(k => inOp(k, op)).length;
    if (!due.length) return {done: true, total};
    const [key] = due[0], r = D.rep[key];
    const lb = LAB[key];
    return {done: false, fen: key + ' 0 1', uci: r.uci, san: r.san, due: due.length, total, opening: lb ? lb[2].map(opLabel).join(' › ') : '', eco: lb ? lb[0] : ''};
  }
  if (u.pathname === '/api/train/grade') {
    const t = localTrain(), key = normKey(body.fen), v = t[key];
    if (v) {
      if (body.correct) { v.interval = v.reps === 0 ? 86400 : v.reps === 1 ? 3 * 86400 : v.interval * v.ease; v.reps++; v.ease = Math.min(3, v.ease + 0.05); }
      else { v.interval = 600; v.reps = 0; v.ease = Math.max(1.3, v.ease - 0.2); }
      v.due = Date.now() / 1000 + v.interval;
    }
    LS.set('train', t); return {ok: true};
  }
  if (u.pathname === '/api/note') {
    const n = LS.get('notes', {}); n[normKey(body.fen)] = body.note; LS.set('notes', n); return {ok: true};
  }
  throw new Error('offline nicht verfügbar');
};
const post = (p, b) => api(p, {method: 'POST', body: JSON.stringify(b || {})});


// ------------------------------------------------------------ ECO / Eröffnungsnamen (grob gegliedert)
let OPEN = {};
try { OPEN = await (await fetch(new URL('openings.json', import.meta.url))).json(); } catch (e) {}
function normKeyOpen(fen) { const p = new Chess(fen).fen().split(' '); return `${p[0]} ${p[1]} ${p[2]} ${p[3]}`; }
const TAGS = ['Accepted', 'Declined', 'Fried Liver Attack'];
function nameGroups(name, tag) {   // Ebene 1 Familie, 2 erste Variante, 3 nur Accepted/Declined/Fried Liver
  const i = name.indexOf(': '), fam = i < 0 ? name : name.slice(0, i), rest = i < 0 ? '' : name.slice(i + 2), g = [fam];
  if (rest) {
    const seg = rest.split(', '); let first = seg[0];
    for (const t of ['Accepted', 'Declined']) if (first.endsWith(' ' + t)) { first = first.slice(0, -t.length - 1); tag = t; }
    g.push(`${fam}: ${first}`);
    for (const sg of [...seg.slice(1), first]) for (const t of TAGS) if (sg === t || sg.startsWith(t)) tag = t;
  }
  if (tag && g.length === 2) g.push(`${g[1]}: ${tag}`);
  return [g, tag];
}
const opLabel = g => g.split(': ').pop();
const opDepth = g => (g.match(/: /g) || []).length;
function openingAt(i) {   // ECO-Code + grober Name auf dem Weg bis zur Stellung i
  let cur = null, tag;
  for (let j = 0; j <= i; j++) { const o = OPEN[normKeyOpen(hist[j].fen)]; if (o) { cur = o; tag = nameGroups(o[1], tag)[1]; } }
  return cur ? {eco: cur[0], groups: nameGroups(cur[1], tag)[0]} : null;
}

// ------------------------------------------------------------ Eröffnungsauswahl (Analyse · Repertoire · Training)
let LAB = {};   // Stellungsschlüssel -> [ECO, Name, Gruppen, Ply, Pfad]
let selOp = localStorage.getItem('selOp') || '';
let opList = [], opPos = -1;
const labKeysFor = op => Object.keys(LAB).filter(k => !op || LAB[k][2].includes(op)).sort((a, b) => LAB[a][4] < LAB[b][4] ? -1 : LAB[a][4] > LAB[b][4] ? 1 : 0);
function opOptions(list) {
  return '<option value="">Alle Eröffnungen</option>' + list.map(o =>
    `<option value="${esc(o.name)}">${'\u00a0\u00a0'.repeat(opDepth(o.name))}${esc(opLabel(o.name))} (${o.due !== undefined ? o.due + '/' : ''}${o.total})</option>`).join('');
}
function labGroups() {
  const c = {};
  for (const v of Object.values(LAB)) for (const g of v[2]) c[g] = (c[g] || 0) + 1;
  return Object.entries(c).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([name, total]) => ({name, total}));
}
function fillOps() {
  if (!Object.keys(LAB).some(k => LAB[k][2].includes(selOp))) selOp = '';
  const h = opOptions(labGroups());
  for (const id of ['#opAna', '#opRep']) { $(id).innerHTML = h; $(id).value = selOp; }
}
function setOp(v, from) {
  selOp = v; localStorage.setItem('selOp', v); opList = []; opPos = -1; opNavUpdate();
  for (const id of ['#opAna', '#opRep', '#opsel']) if ([...$(id).options].some(o => o.value === v)) $(id).value = v;
  if (from === 'ana') opStart(); else if (from === 'rep') loadRep(); else if (from === 'tr') nextTrain();
}
function jumpPathUci(path) {
  const ch = new Chess();
  hist = [{fen: ch.fen(), san: null, uci: null}];
  for (const u of path.split(' ').filter(Boolean)) {
    const mv = ch.move({from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4]});
    hist.push({fen: ch.fen(), san: mv.san, uci: mv.from + mv.to + (mv.promotion || '')});
  }
  idx = hist.length - 1; setBoard(); loadPos();
}
function opNavUpdate() { $('#opcount').textContent = opList.length ? `${opPos + 1} / ${opList.length}` : ''; }
function opGo(i) {
  if (!opList.length) return;
  opPos = (i + opList.length) % opList.length;
  jumpPathUci(LAB[opList[opPos]][4]); opNavUpdate();
}
function opStart() { opList = labKeysFor(selOp); opGo(0); }
$('#opAna').onchange = () => setOp($('#opAna').value, 'ana');
$('#opRep').onchange = () => setOp($('#opRep').value, 'rep');
$('#opNext').onclick = () => { if (!opList.length) opList = labKeysFor(selOp); opGo(opPos + 1); };
$('#opPrev').onclick = () => { if (!opList.length) opList = labKeysFor(selOp); opGo(opPos - 1); };


let hist = [{fen: START, san: null, uci: null}];
let idx = 0;
let orient = 'white';
let mode = 'explore';        // explore | train
let train = null;
let cur = null;               // letzte Positionsdaten
let pollT = null;

const cg = Chessground($('#board'), {
  fen: START, orientation: 'white', coordinates: true,
  animation: {duration: 180},
  movable: {free: false, color: 'both', showDests: true, rookCastle: false, events: {after: (o, d) => onMove(o, d)}},
  draggable: {showGhost: true}, premovable: {enabled: false},
  highlight: {lastMove: true, check: true},
  drawable: {enabled: true, visible: true},
});

function dests(ch) {
  const m = new Map();
  for (const mv of ch.moves({verbose: true})) {
    if (!m.has(mv.from)) m.set(mv.from, []);
    m.get(mv.from).push(mv.to);
  }
  return m;
}

function fmtEval(l) {
  if (!l) return '–';
  if (l.mate !== undefined) return (l.mate > 0 ? '+' : '−') + '#' + Math.abs(l.mate);
  const v = l.cp / 100;
  return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
}
const cls = l => !l ? '' : (l.mate !== undefined ? (l.mate > 0 ? 'pos' : 'neg') : (l.cp > 25 ? 'pos' : l.cp < -25 ? 'neg' : ''));
function winPct(l) {
  if (!l) return 50;
  if (l.mate !== undefined) return l.mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * l.cp)) - 1);
}
const fmtN = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(n);
const esc = s => String(s).replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]));

function numbered(fen, sans, limit = 10) {
  const ch = new Chess(fen);
  let n = ch.moveNumber(), white = ch.turn() === 'w';
  const out = [];
  sans.slice(0, limit).forEach((s, i) => {
    if (white) out.push(`${n}.${s}`); else out.push(i === 0 ? `${n}…${s}` : s);
    if (!white) n++;
    white = !white;
  });
  return out.join(' ');
}

// ------------------------------------------------------------ Brett
function setBoard() {
  const h = hist[idx];
  const ch = new Chess(h.fen);
  const lastMove = h.uci ? [h.uci.slice(0, 2), h.uci.slice(2, 4)] : undefined;
  const allowed = mode === 'train' ? 'white' : (ch.turn() === 'w' ? 'white' : 'black');
  cg.set({
    fen: h.fen.split(' ')[0], turnColor: ch.turn() === 'w' ? 'white' : 'black',
    check: ch.inCheck(), lastMove, orientation: orient,
    movable: {color: ch.isGameOver() ? undefined : allowed, dests: dests(ch)},
  });
  renderMoves();
}

function renderMoves() {
  const el = $('#moves');
  const base = new Chess(hist[0].fen);
  let n = base.moveNumber(), white = base.turn() === 'w';
  let html = '';
  hist.forEach((h, i) => {
    if (i === 0) return;
    if (white) html += `<i>${n}.</i>`; else if (i === 1) html += `<i>${n}…</i>`;
    html += `<span data-i="${i}" class="${i === idx ? 'cur' : ''}">${esc(h.san)}</span>`;
    if (!white) n++;
    white = !white;
  });
  el.innerHTML = html || '<i>Startstellung</i>';
  el.querySelectorAll('span').forEach(s => s.onclick = () => go(+s.dataset.i));
}

function go(i) {
  idx = Math.max(0, Math.min(hist.length - 1, i));
  setBoard();
  if (mode === 'explore') loadPos();
}

function playUci(uci) {
  const ch = new Chess(hist[idx].fen);
  let mv;
  try { mv = ch.move({from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q'}); } catch (e) { return false; }
  hist = hist.slice(0, idx + 1);
  hist.push({fen: ch.fen(), san: mv.san, uci: mv.from + mv.to + (mv.promotion || '')});
  idx = hist.length - 1;
  return true;
}

function onMove(orig, dest) {
  if (mode === 'train') return trainMove(orig + dest);
  playUci(orig + dest);
  setBoard();
  loadPos();
}

// ------------------------------------------------------------ Analyse-Panel
let reqId = 0;
async function loadPos() {
  clearTimeout(pollT);
  const my = ++reqId;
  const fen = hist[idx].fen;
  const source = 'masters';
  let d;
  try { d = await api(`/api/position?fen=${encodeURIComponent(fen)}&source=${source}`); }
  catch (e) { $('#explorer').innerHTML = `<tr><td class="muted">Fehler: ${esc(e.message)}</td></tr>`; return; }
  if (my !== reqId) return;
  cur = d;
  renderPos(d);
  if (d.job === 'pending' || d.job === 'running') pollT = setTimeout(loadPos, 2500);
}

function renderPos(d) {
  const fen = hist[idx].fen;
  const op = openingAt(idx);
  $('#opening').textContent = op ? `${op.eco} · ${op.groups.map(opLabel).join(' › ')}` : (idx === 0 ? 'Grundstellung' : '');
  // Engine
  const lines = d.live ? d.live.lines : (d.eval ? d.eval.lines : []);
  const best = lines[0];
  $('#evaltxt').textContent = fmtEval(best);
  $('#evalfill').style.height = winPct(best) + '%';
  let info = 'nicht gespeichert';
  if (d.live) info = `läuft · Tiefe ${d.live.depth || '…'}`;
  else if (d.eval) info = `Tiefe ${d.eval.depth} · ${Math.round(d.eval.secs)} s`;
  else if (d.job === 'pending') info = 'in Warteschlange';
  $('#enginfo').textContent = info;
  $('#lines').innerHTML = lines.length ? lines.map(l =>
    `<div class="line" data-u="${l.uci}"><span class="ev ${cls(l)}">${fmtEval(l)}</span><span class="pv">${esc(numbered(fen, l.san, 12))}</span></div>`).join('')
    : '<div class="muted">Keine Engine-Daten für diese Stellung.</div>';
  document.querySelectorAll('#lines .line').forEach(e => e.onclick = () => { if (playUci(e.dataset.u)) { setBoard(); loadPos(); } });
  // Explorer
  const ex = d.explorer;
  const tot = ex.white + ex.draws + ex.black;
  const autoSet = new Set(autoMains(d).map(m => m.uci));
  let rows = '';
  if (ex.error) rows = `<tr><td class="muted">${esc(ex.error)}</td></tr>`;
  for (const m of ex.moves) {
    const g = m.white + m.draws + m.black;
    const pw = Math.round(m.white / g * 100), pd = Math.round(m.draws / g * 100), pb = Math.max(0, 100 - pw - pd);
    const ev = m.eval ? `<span class="chip ${cls(m.eval)}">${fmtEval(m.eval)}</span>` : '';
    rows += `<tr class="mv" data-u="${m.uci}"><td class="san">${((m.in_rep && (d.turn !== 'b' || gapOk(d, m.uci))) || autoSet.has(m.uci)) && !whiteCut(d, m.uci) ? '<span class="star">★</span> ' : ''}${esc(m.san)}</td>
      <td class="n">${fmtN(g)}<br>${tot ? Math.round(g / tot * 100) : 0}%</td>
      <td><div class="bar"><div class="w" style="width:${pw}%">${pw >= 14 ? pw : ''}</div><div class="d" style="width:${pd}%">${pd >= 14 ? pd : ''}</div><div class="b" style="width:${pb}%">${pb >= 14 ? pb : ''}</div></div></td>
      <td class="n" title="Erwarteter Punktwert des Ziehenden">${g >= 10 ? ('Pkt. '+(((fen.split(' ')[1] === 'b' ? m.black : m.white) + m.draws / 2) / g * 100).toFixed(1).replace('.', ',') + ' %') : ''}</td>
      <td class="n">${m.rating || ''}</td></tr>`;
  }
  $('#explorer').innerHTML = rows || '<tr><td class="muted">Keine Partien.</td></tr>';
  document.querySelectorAll('#explorer tr.mv').forEach(e => e.onclick = () => { if (playUci(e.dataset.u)) { setBoard(); loadPos(); } });
  // Kommentar
  if (noteEditing && noteKey !== d.key) noteMode(false);
  window.lastKey = d.key;
  if (!noteEditing) { $('#note').value = d.note || ''; $('#noteView').textContent = d.note || ''; }
  // Repertoire-Leiste
  renderRepBar(d);
  // Pfeil
  const shapes = [];
  if (d.turn === 'w' && d.rep) shapes.push({orig: d.rep.uci.slice(0, 2), dest: d.rep.uci.slice(2, 4), brush: 'green'});
  for (const a of (d.alts || [])) shapes.push({orig: a.uci.slice(0, 2), dest: a.uci.slice(2, 4), brush: a.kind === 'haupt' ? 'green' : 'blue'});
  cg.set({drawable: {autoShapes: openingOver(d) ? [] : shapes}});
}

// Ende der Eröffnung: jede Seite hat einmal im Partieverlauf entwickelt (Leichtfiguren/Dame weg, Türme verbunden) oder |Eval| >= 1,00
function sideDone(ch, c) {
  const r = c === 'w' ? '1' : '8', at = s => ch.get(s);
  for (const [f, t] of [['b', 'n'], ['g', 'n'], ['c', 'b'], ['f', 'b'], ['d', 'q']]) { const p = at(f + r); if (p && p.color === c && p.type === t) return false; }
  const rooks = [];
  for (const row of ch.board()) for (const p of row) if (p && p.color === c && p.type === 'r') rooks.push(p.square);
  if (rooks.length < 2) return true;
  const [a, b] = rooks;
  if (a[1] !== b[1]) return false;
  const x = a.charCodeAt(0), y = b.charCodeAt(0);
  for (let i = Math.min(x, y) + 1; i < Math.max(x, y); i++) if (at(String.fromCharCode(i) + a[1])) return false;
  return true;
}
function devLatch(extraFen) {
  let w = false, b = false;
  for (const f of [...hist.slice(0, idx + 1).map(h => h.fen), ...(extraFen ? [extraFen] : [])]) {
    const ch = new Chess(f); w = w || sideDone(ch, 'w'); b = b || sideDone(ch, 'b');
  }
  return w && b;
}
const decided = e => !!e && (e.mate !== undefined || Math.abs(e.cp) >= 100);
const openingOver = d => devLatch() || decided(((d.eval && d.eval.lines) || [])[0]);
function endsOpening(d, uci) {
  const ch = new Chess(hist[idx].fen);
  try { ch.move({from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q'}); } catch (e) { return false; }
  const l = ((d.eval && d.eval.lines) || []).find(x => sameU(x.uci, uci));
  return devLatch(ch.fen()) || decided(l);
}
// Zweitbester Zug (auch mehr als 0,30 schlechter), wenn der Hauptzug die Eröffnung beendet
function secondMove(d, mains) {
  const shown = [...mains, ...(d.alts || [])];
  if (shown.length !== 1 || !endsOpening(d, shown[0].uci)) return null;
  const l = ((d.eval && d.eval.lines) || []).find(x => !sameU(x.uci, shown[0].uci));
  if (!l) return null;
  const san = Array.isArray(l.san) ? l.san[0] : String(l.san).split(' ')[0];
  return {uci: l.uci, san};
}
function renderRepBar(d) {
  const el = $('#repbar');
  if (openingOver(d)) { el.innerHTML = '<div class="muted">Ende der Eröffnung</div>'; return; }
  let html = '';
  const h = hist[idx], prev = idx > 0 ? hist[idx - 1] : null;
  const base = [...(d.turn === 'w' && d.rep ? [{rep: true, uci: d.rep.uci, san: d.rep.san}] : []), ...(d.alts || []).filter(a => a.kind === 'haupt'), ...(d.turn === 'b' ? ((d.explorer && d.explorer.moves) || []).filter(m => m.in_rep && gapOk(d, m.uci)).map(m => ({blk: true, uci: m.uci, san: m.san})) : [])];
  const extra = autoMains(d).filter(m => !base.some(b => sameU(b.uci, m.uci))).map(m => ({auto: true, uci: m.uci, san: m.san}));
  const mains = sortMains(d, [...base, ...extra].filter(m => !whiteCut(d, m.uci)));
  mains.forEach((a, i) => {
    const lab = mains.length > 1 ? 'Hauptvariante ' + (i + 1) : 'Hauptvariante';
    html += `<div class="info">★ ${esc(lab)}: <b>${esc(a.san)}</b>${mainStats(d, a.uci)} <button class="small" ${a.rep ? 'id="rpPlay"' : `data-au="${a.uci}"`}>Spielen</button></div>`;
  });
  const sm = secondMove(d, mains);
  if (sm) html += `<div class="info alt">↳ Zweitbester Zug: <b>${esc(sm.san)}</b>${mainStats(d, sm.uci)} <button class="small" data-au="${sm.uci}">Spielen</button></div>`;
  for (const a of (d.alts || []).filter(a => a.kind !== 'haupt')) {
    html += `<div class="info alt">↳ ${esc(a.label || 'Untervariante')}: <b>${esc(a.san)}</b>${a.why ? `<br><span class="muted">${esc(a.why)}</span>` : ''} <button class="small" data-au="${a.uci}">Spielen</button></div>`;
  }
  if (d.turn === 'w' && !d.rep) {
    html += `<div class="muted">Weiß am Zug · kein Repertoirezug in dieser Stellung.</div>`;
  }
  el.innerHTML = html;
  el.querySelectorAll('[data-au]').forEach(b => b.onclick = () => { playUci(b.dataset.au); setBoard(); loadPos(); });
  if ($('#rpPlay')) $('#rpPlay').onclick = () => { playUci(d.rep.uci); setBoard(); loadPos(); };
}

// ------------------------------------------------------------ Tabs
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab));
  const t = b.dataset.tab;
  if (t === 'train') { startTrain(); } else if (mode === 'train') { mode = 'explore'; cg.set({drawable: {autoShapes: []}}); setBoard(); loadPos(); }
  if (t === 'rep') loadRep();
});

async function loadRep() {
  const d = await api('/api/repertoire');
  const byKey = {};
  d.moves.forEach(m => byKey[m.fen.replace(/ 0 1$/, '')] = m);
  const keys = labKeysFor(selOp).filter(k => byKey[k]);
  $('#replist').innerHTML = keys.map(k => {
    const m = byKey[k], l = LAB[k], n = Math.floor(l[3] / 2) + 1;
    const e = m.eval ? `<span class="chip ${cls(m.eval)}">${fmtEval(m.eval)}</span>` : '';
    return `<div class="item" data-k="${k}" style="padding-left:${6 + Math.min(l[3] / 2, 12) * 7}px"><span class="t">${n}. ${esc(m.san)} ${e}<br><span class="muted">${esc(l[0])} · ${l[2].map(opLabel).join(' › ')}${m.note ? ' · ' + esc(m.note.slice(0, 40)) : ''}</span></span></div>`;
  }).join('') || '<div class="muted">Keine Züge.</div>';
  document.querySelectorAll('#replist .item').forEach(e => e.onclick = () => {
    document.querySelector('[data-tab=analyse]').click(); jumpPathUci(LAB[e.dataset.k][4]);
    opList = labKeysFor(selOp); opPos = opList.indexOf(e.dataset.k); opNavUpdate();
  });
}

function jumpFen(fen) {
  hist = [{fen, san: null, uci: null}]; idx = 0;
  document.querySelector('[data-tab=analyse]').click();
  setBoard(); loadPos();
}




// ------------------------------------------------------------ Training

// ------------------------------------------------------------ Training: Eröffnung wählen
async function loadOpeningSelect() {
  let list = [];
  try { list = await api('/api/train/openings'); } catch (e) {}
  const sel = $('#opsel');
  sel.innerHTML = opOptions(list);
  if (![...sel.options].some(o => o.value === selOp)) selOp = '';
  sel.value = selOp;
}
$('#opsel').onchange = () => setOp($('#opsel').value, 'tr');
async function startTrain() {
  mode = 'train'; orient = 'white';
  await loadOpeningSelect();
  await nextTrain();
}
async function nextTrain() {
  const d = await api('/api/train/next?opening=' + encodeURIComponent(selOp));
  if (d.done) {
    $('#trmsg').innerHTML = d.total ? '<span class="ok">Alles fällig Erledigte gelernt. 🎯</span>' : 'Noch keine Repertoirezüge zum Üben.';
    $('#trinfo').textContent = '';
    $('#trop').textContent = '';
    train = null; return;
  }
  train = d;
  $('#trinfo').textContent = `${d.due} fällig von ${d.total}`;
  $('#trop').textContent = d.eco ? `${d.eco} · ${d.opening}` : (d.opening || '');
  $('#trmsg').textContent = 'Welcher Zug steht im Repertoire?';
  hist = [{fen: d.fen, san: null, uci: null}]; idx = 0;
  cg.set({drawable: {autoShapes: []}});
  setBoard();
}
async function trainMove(uci) {
  if (!train) return;
  const ok = uci === train.uci.slice(0, 4);
  await post('/api/train/grade', {fen: train.fen, correct: ok});
  if (ok) {
    $('#trmsg').innerHTML = `<span class="ok">✓ ${esc(train.san)}</span>`;
    setTimeout(nextTrain, 900);
  } else {
    $('#trmsg').innerHTML = `<span class="no">✗ Richtig wäre ${esc(train.san)}</span>`;
    cg.set({drawable: {autoShapes: [{orig: train.uci.slice(0, 2), dest: train.uci.slice(2, 4), brush: 'green'}]}});
    setTimeout(() => { setBoard(); }, 400);
    setTimeout(nextTrain, 2500);
  }
  train = null;
}
$('#bTrNext').onclick = nextTrain;
$('#bTrShow').onclick = () => { if (train) cg.set({drawable: {autoShapes: [{orig: train.uci.slice(0, 2), dest: train.uci.slice(2, 4), brush: 'green'}]}}); };

// ------------------------------------------------------------ Sonstiges
$('#bStart').onclick = () => go(0);
$('#bBack').onclick = () => go(idx - 1);
$('#bFwd').onclick = () => go(idx + 1);
$('#bEnd').onclick = () => go(hist.length - 1);
$('#bFlip').onclick = () => { orient = orient === 'white' ? 'black' : 'white'; cg.set({orientation: orient}); };
const fitNote = () => { const t = $('#note'); t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
let noteEditing = false, noteKey = null;
function noteMode(on) {
  noteEditing = on;
  $('#noteView').style.display = on ? 'none' : 'block';
  $('#note').style.display = on ? 'block' : 'none';
  $('#noteSave').classList.toggle('on', on);
  $('#noteEdit').classList.toggle('editing', on);
}
$('#noteEdit').onclick = () => {
  if (noteEditing) { $('#note').value = $('#noteView').textContent; noteMode(false); return; }   // Stift erneut: verwerfen
  noteKey = window.lastKey; noteMode(true); $('#note').focus(); fitNote();
};

const NT = {
  all: t => { t.focus(); t.select(); },
  copy: async t => { const s = t.value.slice(t.selectionStart, t.selectionEnd) || t.value; try { await navigator.clipboard.writeText(s); } catch (e) { t.focus(); document.execCommand('copy'); } },
  cut: async t => { const a = t.selectionStart, b = t.selectionEnd; if (a === b) return; try { await navigator.clipboard.writeText(t.value.slice(a, b)); } catch (e) {} t.focus(); t.setSelectionRange(a, b); document.execCommand('delete'); fitNote(); },
  paste: async t => { let s = ''; try { s = await navigator.clipboard.readText(); } catch (e) { return; } t.focus(); if (!document.execCommand('insertText', false, s)) t.setRangeText(s, t.selectionStart, t.selectionEnd, 'end'); fitNote(); },
  undo: t => { t.focus(); document.execCommand('undo'); fitNote(); }
};
document.body.insertAdjacentHTML('beforeend', '<div id="ntMenu"><button data-nt="all">Alles auswählen</button><button data-nt="copy">Kopieren</button><button data-nt="cut">Ausschneiden</button><button data-nt="paste">Einfügen</button><button data-nt="undo">Rückgängig</button></div>');
const ntMenu = $('#ntMenu');
const ntHide = () => { ntMenu.style.display = 'none'; };
$('#note').addEventListener('contextmenu', e => {
  e.preventDefault();
  ntMenu.style.display = 'block';
  const w = ntMenu.offsetWidth, h = ntMenu.offsetHeight;
  ntMenu.style.left = Math.max(4, Math.min(e.clientX, innerWidth - w - 4)) + 'px';
  ntMenu.style.top = Math.max(4, Math.min(e.clientY, innerHeight - h - 4)) + 'px';
});
document.addEventListener('pointerdown', e => { if (!ntMenu.contains(e.target)) ntHide(); });
addEventListener('scroll', ntHide, true);
ntMenu.querySelectorAll('[data-nt]').forEach(b => {
  b.onmousedown = e => e.preventDefault();
  b.onclick = () => { const f = NT[b.dataset.nt]; ntHide(); f($('#note')); };
});
$('#note').oninput = fitNote;
$('#noteSave').onclick = async () => {
  if (!noteEditing) return;
  await post('/api/note', {fen: hist[idx].fen, note: $('#note').value});
  $('#noteView').textContent = $('#note').value; noteMode(false);
};
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'TEXTAREA') return;
  if (e.key === 'ArrowLeft') go(idx - 1);
  if (e.key === 'ArrowRight') go(idx + 1);
});


// ------------------------------------------------------------ Entsperren / Start
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('rep', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idbGet = async k => { const d = await idb(); return new Promise(res => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); };
const idbSet = async (k, v) => { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); };
const idbDel = async () => { const d = await idb(); return new Promise(res => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').clear(); t.oncomplete = res; }); };

async function deriveKey(pw, salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter}, base, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
}
async function decrypt(blob, key) {
  const pt = await crypto.subtle.decrypt({name: 'AES-GCM', iv: b64d(blob.iv)}, key, b64d(blob.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function fetchBlob() {
  try { const r = await fetch('data.enc', {cache: 'no-cache'}); if (r.ok) return await r.json(); } catch (e) {}
  return null;
}
function showInfo() {
  const n = Object.keys(D.rep).length, e = Object.keys(D.evals).length;
  $('#engine').innerHTML = `${n} Züge · ${e} Engine-Stellungen (Tiefe ${D.depth})<br>Stand ${D.exported}<button class="lockbtn" id="bLock">Sperren</button>`;
  $('#bLock').onclick = async () => { if (confirm('Gespeicherte Daten vom Handy löschen? Zum erneuten Öffnen brauchst du Internet und das Passwort.')) { await idbDel(); location.reload(); } };
}
function start() {
  $('#lock').classList.add('hide');
  LAB = D.labels || {}; fillOps();
  showInfo(); setBoard(); loadPos();
}
async function boot() {
  const blob = await fetchBlob();
  let key = await idbGet('key'), cached = await idbGet('data');
  // Daten aktualisieren, wenn online und Schlüssel vorhanden
  if (blob && key) {
    try { if (!cached || cached.ct !== blob.ct) { D = await decrypt(blob, key); await idbSet('data', {ct: blob.ct, plain: D}); } else D = cached.plain; return start(); }
    catch (e) { await idbDel(); key = null; cached = null; }
  }
  if (cached && cached.plain) { D = cached.plain; return start(); }
  if (!blob) { $('#lockmsg').textContent = 'Keine Daten gespeichert und kein Internet. Bitte einmal online öffnen.'; $('#lockform').querySelector('button').disabled = true; return; }
  $('#lockform').onsubmit = async ev => {
    ev.preventDefault();
    $('#lockmsg').textContent = 'Entschlüssele …';
    try {
      const k = await deriveKey($('#pw').value, b64d(blob.salt), blob.iter);
      D = await decrypt(blob, k);
      await idbSet('key', k); await idbSet('data', {ct: blob.ct, plain: D});
      $('#pw').value = ''; start();
    } catch (e) { $('#lockmsg').textContent = 'Falsches Passwort.'; }
  };
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
boot();
