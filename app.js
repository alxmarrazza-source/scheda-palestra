'use strict';

const KEY = 'scheda-palestra.v1';
const DAYS = ['A', 'B', 'C'];
const ACTIVE_MS = 6 * 3600e3;   // una seduta resta "aperta" per 6 ore dall'ultima serie
const WORK_S = 40;              // durata media di una serie, per la stima dei minuti
const ENDED_SHOW_MS = 45e3;     // quanto resta visibile "Recupero finito"

/* ---------- dati ---------- */

function blank() { return { v: 1, sessions: [], timer: null, focus: {}, draft: null, lastBackup: null }; }
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.v === 1 && Array.isArray(s.sessions)) return Object.assign(blank(), s);
  } catch (e) { /* dati illeggibili: si riparte puliti */ }
  return blank();
}
let S = load();
function save() { localStorage.setItem(KEY, JSON.stringify(S)); }

const partsOf = it => (it.parts ? it.parts : [it]);
const count = (s, id) => (s && s.log[id] ? s.log[id].length : 0);

function steps(day) {
  const out = [];
  for (const it of PLAN[day]) {
    if (it.parts) {
      const rounds = Math.max(...it.parts.map(p => p.sets));
      for (let r = 0; r < rounds; r++) for (const p of it.parts) if (r < p.sets) out.push({ item: it, ex: p, i: r });
    } else for (let r = 0; r < it.sets; r++) out.push({ item: it, ex: it, i: r });
  }
  return out;
}
const totalSets = day => steps(day).length;
function doneSets(day, s) { return steps(day).filter(st => st.i < count(s, st.ex.id)).length; }

function lastAct(s) {
  let t = s.start;
  for (const k in s.log) for (const x of s.log[k]) if (x.t > t) t = x.t;
  return t;
}
function activeSession(day) {
  const now = Date.now();
  for (let k = S.sessions.length - 1; k >= 0; k--) {
    const s = S.sessions[k];
    if (s.day === day && now - lastAct(s) < ACTIVE_MS) return s;
  }
  return null;
}
function nextStep(day, s) {
  const pending = steps(day).filter(st => st.i >= count(s, st.ex.id));
  if (!pending.length) return null;
  const f = focusOf(day);
  if (f) { const p = pending.find(st => st.item.id === f); if (p) return p; }
  return pending[0];
}
function focusOf(day) {
  const f = S.focus[day];
  return f && typeof f === 'object' && Date.now() - f.t < ACTIVE_MS ? f.id : null;
}
function lastTime(id, exclude) {
  for (let k = S.sessions.length - 1; k >= 0; k--) {
    const s = S.sessions[k];
    if (s !== exclude && s.log[id] && s.log[id].length) return { s, sets: s.log[id] };
  }
  return null;
}
function proposal(st, s) {
  const key = `${st.ex.id}:${st.i}`;
  if (S.draft && S.draft.key === key) return S.draft;
  const today = (s && s.log[st.ex.id]) || [];
  const lt = lastTime(st.ex.id, s);
  const ref = lt ? (lt.sets[st.i] || lt.sets[lt.sets.length - 1]) : null;
  const prev = today[today.length - 1];
  const kg = prev ? prev.kg : ref ? ref.kg : st.ex.zavorra ? 0 : st.ex.load ? parseFloat(st.ex.load) : null;
  const reps = ref ? ref.reps : prev ? prev.reps : parseInt(st.ex.reps, 10);
  return { key, kg, reps };
}
function estimateMin(day) {
  let sec = 0, lastRest = 0;
  for (const it of PLAN[day]) {
    const rounds = it.parts ? Math.max(...it.parts.map(p => p.sets)) : it.sets;
    const n = partsOf(it).reduce((a, p) => a + p.sets, 0);
    sec += n * WORK_S + rounds * it.rest;
    lastRest = it.rest;
  }
  return Math.round((sec - lastRest) / 300) * 5;
}

/* ---------- formati ---------- */

const num = n => String(n).replace('.', ',');
const restTxt = sec => (sec % 60 ? `${Math.floor(sec / 60)}'${sec % 60}"` : `${sec / 60}'`);
const clock = ms => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const dateFmt = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
function setTxt(x, ex) {
  if (ex.zavorra) return x.kg > 0 ? `+${num(x.kg)} kg × ${x.reps}` : `corpo libero × ${x.reps}`;
  return `${num(x.kg)} × ${x.reps}`;
}
// nelle tabelle: «+22,5 × 10» e «0 × 10» per il corpo libero, senza «kg»
const shortTxt = (x, ex) => `${ex.zavorra && x.kg > 0 ? '+' : ''}${num(x.kg)} × ${x.reps}`;
function presc(it) {
  if (it.parts) return `${it.label} · ${it.parts.map(p => `${p.sets} × ${p.reps}`).join(' + ')} · ${restTxt(it.rest)}`;
  return `${it.sets} × ${it.reps}${it.note ? ' ' + it.note : ''} · ${restTxt(it.rest)}${it.load ? ' · ' + it.load : ''}`;
}
const itemName = it => (it.parts ? it.parts.map(p => p.name).join(' + ') : it.name);

/* ---------- icone (tratto unico, 2,4) ---------- */

const ic = (d, size = 22, extra = '') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
const I = {
  arrow: '<path d="M4 12h15M13 5l7 7-7 7"/>',
  check: '<path d="M4.5 12.5l4.5 4.5L19.5 6.5"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2.5h6"/>',
  pause: '<path d="M8 12h8"/><circle cx="12" cy="12" r="9"/>'
};

/* ---------- stato dell'interfaccia ---------- */

const ui = { day: null, open: null, edit: false, lastSeen: Date.now(), flipKey: null, lastLog: 0 };

function initialDay() {
  const recent = [...S.sessions].reverse().find(s => Object.keys(s.log).length);
  if (!recent) return 'A';
  if (Date.now() - lastAct(recent) < ACTIVE_MS) return recent.day;
  return DAYS[(DAYS.indexOf(recent.day) + 1) % 3];
}

/* ---------- disegno ---------- */

const app = document.getElementById('app');

function render() {
  const day = ui.day;
  const s = activeSession(day);
  const st = nextStep(day, s);
  const total = totalSets(day), done = doneSets(day, s);
  let sum;
  if (!done) sum = `${total} serie · circa ${estimateMin(day)} min`;
  else if (st) sum = `${done} di ${total} serie fatte`;
  else sum = 'Allenamento finito';

  app.innerHTML = `
    <header class="top">
      <h1>Giorno ${day}</h1>
      <div class="seg" role="group" aria-label="Giorno">
        ${DAYS.map(d => `<button type="button" data-a="day" data-v="${d}" aria-pressed="${d === day}">${d}</button>`).join('')}
      </div>
      <p class="sum">${sum}</p>
    </header>
    <div class="lead">
      ${signHTML(day, s, st)}
      <div id="rest-slot">${restHTML(day, s, st)}</div>
    </div>
    <section class="list" aria-label="Esercizi del giorno ${day}">
      ${PLAN[day].map(it => rowHTML(day, s, st, it)).join('')}
      ${backupHTML()}
    </section>`;

  const big = app.querySelector('.big');
  const k = st ? `${day}:${st.ex.id}:${st.i}` : `${day}:fine`;
  if (big && ui.flipKey && ui.flipKey !== k) big.classList.add('flip');
  ui.flipKey = k;
  syncWake();
}

function signHTML(day, s, st) {
  if (!st) {
    const mins = s && s.end ? Math.max(1, Math.round((s.end - s.start) / 60000)) : null;
    return `<section class="sign fin" aria-live="polite">
      <p class="l1">${ic(I.check)}<span class="name">Giorno ${day} finito</span></p>
      <p class="big"><span>${totalSets(day)}</span><small>serie</small>${mins ? `<small>in</small><span>${mins}</span><small>min</small>` : ''}</p>
      <p class="prev">La prossima volta: Giorno ${DAYS[(DAYS.indexOf(day) + 1) % 3]}</p>
    </section>`;
  }
  const p = proposal(st, s);
  const ex = st.ex, it = st.item;
  const lt = lastTime(ex.id, s);
  const ref = lt ? (lt.sets[st.i] || lt.sets[lt.sets.length - 1]) : null;
  const lines = [];
  if (ref) lines.push(`Ultima volta ${ex.zavorra ? setTxt(ref, ex) : `${num(ref.kg)} kg × ${ref.reps}`}`);
  else lines.push(`Obiettivo ${ex.reps} ripetizioni${ex.note ? ' ' + ex.note : ''}${ex.load ? ' · ' + ex.load : ''}`);
  if (ref && ex.note) lines[0] += ` · ${ex.note}`;
  if (it.parts) {
    const pi = it.parts.indexOf(ex);
    const other = it.parts[pi === 0 ? 1 : 0];
    lines.push(pi === 0 ? `${it.label}: poi subito ${other.name}` : `${it.label}: poi recupero ${restTxt(it.rest)}`);
  } else if (ref) lines[0] += ` · recupero ${restTxt(it.rest)}`;

  let kgPart;
  if (p.kg == null) kgPart = `<span class="q">—</span><small>kg</small>`;
  else if (ex.zavorra) kgPart = p.kg > 0 ? `<span>+${num(p.kg)}</span><small>kg</small>` : `<small class="bw">corpo libero</small>`;
  else kgPart = `<span>${num(p.kg)}</span><small>kg</small>`;

  const editing = ui.edit || false;
  const body = editing ? `
      <div class="steppers">
        ${stepper('kg', p.kg == null ? '' : num(p.kg), ex.zavorra ? 'kg di zavorra' : 'kg', 'decimal')}
        ${stepper('reps', p.reps, 'ripetizioni', 'numeric')}
      </div>` : `
      <p class="big">${kgPart}<small>×</small><span>${p.reps}</span></p>`;

  const needKg = p.kg == null;
  const ctl = editing
    ? `<button type="button" class="b-line" data-a="edit">Chiudi</button><button type="button" class="b-go" data-a="log"${needKg ? ' disabled' : ''}>Serie fatta</button>`
    : needKg
      ? `<button type="button" class="b-go" data-a="edit">Scegli il peso</button>`
      : `<button type="button" class="b-line" data-a="edit">Cambia</button><button type="button" class="b-go" data-a="log">Serie fatta</button>`;

  return `<section class="sign" aria-live="polite">
      <p class="l1">${ic(I.arrow)}<span class="name">${ex.name}</span><span class="of">serie ${st.i + 1} di ${ex.sets}</span></p>
      ${body}
      ${lines.map(l => `<p class="prev">${l}</p>`).join('')}
      <div class="ctl">${ctl}</div>
    </section>`;
}

function stepper(field, value, unit, mode) {
  return `<div class="stp">
    <button type="button" data-a="step" data-f="${field}" data-d="-1" aria-label="Meno">${ic(I.minus, 26)}</button>
    <label><input id="in-${field}" data-f="${field}" inputmode="${mode}" enterkeyhint="done" autocomplete="off" value="${value}" placeholder="0"><span>${unit}</span></label>
    <button type="button" data-a="step" data-f="${field}" data-d="1" aria-label="Più">${ic(I.plus, 26)}</button>
  </div>`;
}

function restHTML(day, s, st) {
  const t = S.timer;
  if (t) {
    const left = t.end - Date.now();
    if (left > 0) {
      return `<div class="rest run">
        <span class="pict">${ic(I.clock, 26)}</span>
        <div><p class="t" id="t">${clock(left)}</p><p class="lbl">recupero</p></div>
        <div class="drain" aria-hidden="true"><i id="drain" style="transform:scaleX(${(left / (t.dur * 1000)).toFixed(3)})"></i></div>
        <button type="button" class="b-line sm" data-a="skip">Salta</button>
      </div>`;
    }
    if (-left < ENDED_SHOW_MS) {
      return `<div class="rest end" role="status">
        <span class="pict">${ic(I.arrow, 26)}</span>
        <div><p class="t">Recupero finito</p><p class="lbl">vai con la prossima serie</p></div>
      </div>`;
    }
  }
  if (!st) return '';
  const it = st.item;
  const lastOfRound = !it.parts || st.ex === it.parts[it.parts.length - 1];
  const after = lastOfRound ? `Dopo questa serie: recupero ${restTxt(it.rest)}` : `Dopo questa serie: niente recupero`;
  return `<div class="rest idle"><span class="pict">${ic(I.clock, 26)}</span><p class="lbl">${after}</p></div>`;
}

function rowHTML(day, s, st, it) {
  const parts = partsOf(it);
  const need = parts.reduce((a, p) => a + p.sets, 0);
  const got = parts.reduce((a, p) => a + Math.min(count(s, p.id), p.sets), 0);
  const isCur = st && st.item === it;
  const isDone = got >= need;
  const open = ui.open === it.id;
  const state = isDone ? 'fatto' : got ? `${got} di ${need}` : '';
  const mark = isCur ? ic(I.arrow, 20) : isDone ? ic(I.check, 20) : '';
  return `
    <button type="button" class="row${isCur ? ' cur' : ''}${isDone ? ' done' : ''}" data-a="open" data-v="${it.id}" aria-expanded="${open}">
      <span class="mark">${mark}</span>
      <span class="nm">${itemName(it)}<small>${presc(it)}</small></span>
      <span class="st">${state}</span>
    </button>
    ${open ? detHTML(day, s, st, it, isCur, isDone) : ''}`;
}

function detHTML(day, s, st, it, isCur, isDone) {
  const parts = partsOf(it);
  const tables = parts.map(p => {
    const today = (s && s.log[p.id]) || [];
    const lt = lastTime(p.id, s);
    const cols = Math.max(p.sets, today.length, lt ? lt.sets.length : 0);
    const cells = arr => Array.from({ length: cols }, (_, i) => `<td>${arr[i] ? shortTxt(arr[i], p) : '—'}</td>`).join('');
    return `<table class="reg">
      <caption>${parts.length > 1 ? p.name + ' · ' : ''}${p.zavorra ? 'kg di zavorra × ripetizioni' : 'kg × ripetizioni'}</caption>
      <tr><th scope="row">Oggi</th>${cells(today)}</tr>
      <tr><th scope="row">${lt ? dateFmt.format(lt.s.start) : 'Ultima volta'}</th>${lt ? cells(lt.sets) : `<td colspan="${cols}" class="none">ancora nessuna</td>`}</tr>
    </table>`;
  }).join('');
  const any = parts.some(p => count(s, p.id));
  const btns = [];
  if (!isCur && !isDone) btns.push(`<button type="button" class="b-line" data-a="focus" data-v="${it.id}">Fai adesso</button>`);
  if (any) btns.push(`<button type="button" class="b-line" data-a="undo" data-v="${it.id}">Togli l'ultima serie</button>`);
  return `<div class="det">${tables}${btns.length ? `<div class="det-ctl">${btns.join('')}</div>` : ''}</div>`;
}

function backupHTML() {
  const when = S.lastBackup ? dateFmt.format(S.lastBackup) : 'mai';
  return `<footer class="backup">
    <p>Pesi e ripetizioni restano solo su questo telefono. Ultima copia salvata: ${when}.</p>
    <div class="bk"><button type="button" class="b-line" data-a="export">Salva una copia</button><button type="button" class="b-line" data-a="import">Ripristina una copia</button></div>
  </footer>`;
}

/* ---------- azioni ---------- */

function readDraft(st, s) {
  const p = proposal(st, s);
  return S.draft && S.draft.key === p.key ? S.draft : (S.draft = { ...p });
}

function logSet() {
  const day = ui.day;
  let s = activeSession(day);
  const st = nextStep(day, s);
  if (!st) return;
  const p = proposal(st, s);
  if (p.kg == null || !(p.reps > 0)) { ui.edit = true; render(); return; }
  if (!s) { s = { id: Date.now().toString(36), day, start: Date.now(), end: null, log: {} }; S.sessions.push(s); }
  (s.log[st.ex.id] = s.log[st.ex.id] || []).push({ kg: p.kg, reps: p.reps, t: Date.now() });
  S.draft = null;
  ui.edit = false;
  if (focusOf(day) === st.item.id && !nextIn(day, s, st.item)) delete S.focus[day];
  const it = st.item;
  const lastOfRound = !it.parts || st.ex === it.parts[it.parts.length - 1];
  if (!nextStep(day, s)) { s.end = Date.now(); stopTimer(); }
  else if (lastOfRound) startTimer(it.rest);
  else stopTimer();
  save();
  render();
}
const nextIn = (day, s, it) => steps(day).some(x => x.item === it && x.i >= count(s, x.ex.id));

function undo(itemId) {
  const day = ui.day, s = activeSession(day);
  if (!s) return;
  const it = PLAN[day].find(x => x.id === itemId);
  let best = null;
  for (const p of partsOf(it)) {
    const a = s.log[p.id];
    if (a && a.length && (!best || a[a.length - 1].t > best.a[best.a.length - 1].t)) best = { a, id: p.id };
  }
  if (!best) return;
  best.a.pop();
  if (!best.a.length) delete s.log[best.id];
  s.end = null;
  S.draft = null;
  if (!Object.keys(s.log).length) S.sessions.splice(S.sessions.indexOf(s), 1);
  save();
  render();
}

/* ---------- timer di recupero ---------- */

let actx = null, beepOsc = null, wl = null;

function unlockAudio() {
  try {
    if (!actx) {
      if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // non ferma la musica
      actx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (actx.state === 'suspended') actx.resume();
  } catch (e) { actx = null; }
}
function scheduleBeep(sec) {
  cancelBeep();
  if (!actx) return;
  const t0 = actx.currentTime + sec;
  const g = actx.createGain();
  g.gain.setValueAtTime(0.0001, actx.currentTime);
  [0, 0.32, 0.64].forEach(d => {
    g.gain.setValueAtTime(0.0001, t0 + d);
    g.gain.exponentialRampToValueAtTime(0.5, t0 + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.2);
  });
  g.connect(actx.destination);
  const o = actx.createOscillator();
  o.type = 'triangle';
  o.frequency.value = 988;
  o.connect(g);
  o.start(t0);
  o.stop(t0 + 0.9);
  beepOsc = o;
}
function cancelBeep() { if (beepOsc) { try { beepOsc.stop(); } catch (e) { /* già fermo */ } beepOsc = null; } }
// una richiesta alla volta: si ricorda solo l'ultimo desiderio (acceso/spento) e lo si raggiunge
let wlWant = false, wlBusy = false;
async function wake(on) {
  wlWant = on;
  if (wlBusy) return;
  wlBusy = true;
  try {
    for (;;) {
      if (wlWant && !wl && 'wakeLock' in navigator && document.visibilityState === 'visible') {
        wl = await navigator.wakeLock.request('screen');
        wl.addEventListener('release', () => { wl = null; });
      } else if (!wlWant && wl) { const w = wl; wl = null; await w.release(); }
      else break;
    }
  } catch (e) { wl = null; } finally { wlBusy = false; }
}
function startTimer(sec) { S.timer = { end: Date.now() + sec * 1000, dur: sec }; scheduleBeep(sec); }
function stopTimer() { S.timer = null; cancelBeep(); }
// lo schermo resta acceso finché c'è una seduta in corso e non finita, oppure un recupero che corre
function syncWake() {
  const s = activeSession(ui.day);
  wake(document.visibilityState === 'visible' && (phase() === 'run' || !!(s && nextStep(ui.day, s))));
}

let lastPhase = null;
function phase() {
  if (!S.timer) return 'none';
  const left = S.timer.end - Date.now();
  return left > 0 ? 'run' : -left < ENDED_SHOW_MS ? 'end' : 'over';
}
function tick() {
  const ph = phase();
  if (ph === 'over') { stopTimer(); save(); }
  const now = phase();
  if (now !== lastPhase) {
    lastPhase = now;
    syncWake();
    const slot = document.getElementById('rest-slot');
    if (slot) { const day = ui.day, s = activeSession(day); slot.innerHTML = restHTML(day, s, nextStep(day, s)); }
    return;
  }
  if (now === 'run') {
    const left = S.timer.end - Date.now();
    const t = document.getElementById('t'), d = document.getElementById('drain');
    if (t) t.textContent = clock(left);
    if (d) d.style.transform = `scaleX(${(left / (S.timer.dur * 1000)).toFixed(3)})`;
  }
}

/* ---------- copia dei dati ---------- */

async function exportData() {
  const name = `scheda-palestra-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file] });
      S.lastBackup = Date.now(); save(); render();
      return;
    }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  S.lastBackup = Date.now(); save(); render();
}

const isNum = n => typeof n === 'number' && isFinite(n);
function validCopy(d) {
  if (!d || d.v !== 1 || !Array.isArray(d.sessions)) return false;
  return d.sessions.every(s => s && DAYS.includes(s.day) && isNum(s.start) && s.log && typeof s.log === 'object' && !Array.isArray(s.log) &&
    Object.values(s.log).every(a => Array.isArray(a) && a.every(x => x && isNum(x.kg) && isNum(x.reps) && isNum(x.t))));
}
const restoreInput = document.getElementById('restore');
restoreInput.addEventListener('change', async () => {
  const f = restoreInput.files[0];
  restoreInput.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!validCopy(d)) throw new Error('formato');
    const n = d.sessions.length;
    if (!confirm(`La copia contiene ${n} ${n === 1 ? 'allenamento' : 'allenamenti'}. Sostituisce i dati di questo telefono: continuo?`)) return;
    S = Object.assign(blank(), d);
    save();
    ui.day = initialDay(); ui.open = null; ui.edit = false;
    render();
  } catch (e) {
    alert('Questo file non è una copia della scheda. Scegli il file «scheda-palestra-…json» che avevi salvato.');
  }
});

/* ---------- eventi ---------- */

app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled) return;
  const a = b.dataset.a, v = b.dataset.v;
  const day = ui.day, s = activeSession(day), st = nextStep(day, s);
  switch (a) {
    case 'day':
      if (v !== day) { ui.day = v; ui.open = null; ui.edit = false; S.draft = null; save(); render(); }
      break;
    case 'log':
      if (Date.now() - ui.lastLog < 800) break;   // un secondo tocco per sbaglio non segna due serie
      ui.lastLog = Date.now(); unlockAudio(); logSet(); break;
    case 'edit':
      if (ui.edit) { ui.edit = false; } else { ui.edit = true; if (st) readDraft(st, s); save(); }
      render();
      if (ui.edit) { const k = document.getElementById('in-kg'); if (k && !k.value) k.focus(); }
      break;
    case 'step': {
      if (!st) break;
      const d = readDraft(st, s), dir = +b.dataset.d;
      if (b.dataset.f === 'kg') d.kg = Math.max(0, Math.round(((d.kg || 0) + dir * 2.5) * 100) / 100);
      else d.reps = Math.max(1, (d.reps || 0) + dir);
      save(); render();
      break;
    }
    case 'skip': stopTimer(); save(); render(); break;
    case 'open': ui.open = ui.open === v ? null : v; render(); break;
    case 'focus': S.focus[day] = { id: v, t: Date.now() }; S.draft = null; ui.edit = false; ui.open = null; save(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'undo': undo(v); break;
    case 'export': exportData(); break;
    case 'import': restoreInput.click(); break;
  }
});

app.addEventListener('input', e => {
  const f = e.target.dataset && e.target.dataset.f;
  if (!f) return;
  const day = ui.day, s = activeSession(day), st = nextStep(day, s);
  if (!st) return;
  const d = readDraft(st, s);
  const raw = e.target.value.replace(',', '.').trim();
  const n = f === 'kg' ? parseFloat(raw) : parseInt(raw, 10);
  if (f === 'kg') d.kg = raw === '' || isNaN(n) ? null : Math.max(0, n);
  else d.reps = isNaN(n) ? null : Math.max(1, n);
  save();
  const go = app.querySelector('.b-go[data-a="log"]');
  if (go) go.disabled = d.kg == null || !(d.reps > 0);
});
app.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
app.addEventListener('animationend', e => e.target.classList.remove('flip'));

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') { ui.lastSeen = Date.now(); return; }
  if (Date.now() - ui.lastSeen > 3600e3) { ui.day = initialDay(); ui.open = null; ui.edit = false; }
  if (phase() === 'run') scheduleBeep((S.timer.end - Date.now()) / 1000); else cancelBeep();
  render();
});
// iOS sblocca l'audio solo dopo un tocco: al primo tocco si riprogramma il segnale del recupero in corso
document.addEventListener('pointerdown', () => {
  const had = !!actx;
  unlockAudio();
  if (!had && phase() === 'run') scheduleBeep((S.timer.end - Date.now()) / 1000);
}, { passive: true });

/* ---------- avvio ---------- */

ui.day = initialDay();
if (S.timer && phase() === 'over') { S.timer = null; save(); }
lastPhase = phase();
render();
setInterval(tick, 250);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
