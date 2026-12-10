'use strict';

const KEY = 'scheda-palestra.v1';
const BASE = ['A', 'B', 'C'];   // i giorni della scheda
const EXTRA = 'DEFG';           // le lettere dei giorni aggiunti sul telefono (al massimo una settimana)
const RESTS = [60, 90, 120, 150, 180];   // i recuperi fra cui scegliere per un esercizio aggiunto
const ACTIVE_MS = 6 * 3600e3;   // una seduta resta "aperta" per 6 ore dall'ultima serie
const WORK_S = 40;              // durata media di una serie, per la stima dei minuti
const ENDED_SHOW_MS = 45e3;     // quanto resta visibile "Recupero finito"

/* ---------- dati ---------- */

// custom = ordine e nomi cambiati sul telefono, giorni ed esercizi aggiunti; lo storico resta legato all'id, non al nome
function blank() { return { v: 1, sessions: [], timer: null, focus: {}, draft: null, lastBackup: null, custom: { order: {}, names: {}, days: [], added: {} } }; }
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.v === 1 && Array.isArray(s.sessions)) return tidy(Object.assign(blank(), s));
  } catch (e) { /* dati illeggibili: si riparte puliti */ }
  return blank();
}
const cleanName = t => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, 40) : '');
// un esercizio aggiunto sul telefono: { id: 'u-…', name, sets, reps: '8-10', rest }
function cleanEx(x) {
  if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !/^u-[a-z0-9]{1,24}$/.test(x.id)) return null;
  const name = cleanName(x.name);
  const ok = name && Number.isInteger(x.sets) && x.sets >= 1 && x.sets <= 10 &&
    typeof x.reps === 'string' && /^\d{1,2}(-\d{1,2})?$/.test(x.reps) && Number.isInteger(x.rest) && x.rest >= 15 && x.rest <= 600;
  return ok ? { id: x.id, name, sets: x.sets, reps: x.reps, rest: x.rest } : null;
}
// tiene solo ordini, nomi, giorni ed esercizi ben fatti (anche da una copia vecchia o modificata a mano)
function tidy(s) {
  const c = s.custom && typeof s.custom === 'object' ? s.custom : {};
  const out = { order: {}, names: {}, days: [], added: {} };
  if (Array.isArray(c.days)) out.days = [...new Set(c.days.filter(d => typeof d === 'string' && d.length === 1 && EXTRA.includes(d)))].sort();
  const all = [...BASE, ...out.days];
  if (c.added && typeof c.added === 'object') {
    const seen = new Set();
    for (const d of all) {
      if (!Array.isArray(c.added[d])) continue;
      const list = c.added[d].map(cleanEx).filter(x => x && !seen.has(x.id) && seen.add(x.id));
      if (list.length) out.added[d] = list;
    }
  }
  if (c.order && typeof c.order === 'object') {
    for (const d of all) if (Array.isArray(c.order[d]) && c.order[d].every(x => typeof x === 'string')) out.order[d] = c.order[d].slice();
  }
  if (c.names && typeof c.names === 'object') {
    for (const k of Object.keys(c.names)) {
      const t = cleanName(c.names[k]);
      if (t) out.names[k] = t;
    }
  }
  s.custom = out;
  return s;
}
let S = load();
function save() { localStorage.setItem(KEY, JSON.stringify(S)); }

const partsOf = it => (it.parts ? it.parts : [it]);
// i giorni nell'ordine in cui si fanno: A, B, C e poi quelli aggiunti
const days = () => [...BASE, ...S.custom.days];
const isExtraDay = d => S.custom.days.includes(d);
const isAdded = id => id.startsWith('u-');
// gli esercizi di un giorno nell'ordine di partenza: quelli della scheda e poi quelli aggiunti
const baseItems = day => [...(PLAN[day] || []), ...(S.custom.added[day] || [])];
const count = (s, id) => (s && s.log[id] ? s.log[id].length : 0);

/* ---------- la scheda con l'ordine e i nomi scelti sul telefono ---------- */

let planCache = {};
function planOf(day) {
  if (planCache[day]) return planCache[day];
  const ord = S.custom.order[day] || [];
  const pos = id => { const i = ord.indexOf(id); return i < 0 ? ord.length : i; };
  const names = S.custom.names;
  const rename = ex => (Object.prototype.hasOwnProperty.call(names, ex.id) ? { ...ex, name: names[ex.id] } : ex);
  planCache[day] = baseItems(day)
    .map((it, i) => ({ it, i }))
    .sort((a, b) => pos(a.it.id) - pos(b.it.id) || a.i - b.i)
    .map(({ it }) => (it.parts ? { ...it, parts: it.parts.map(rename) } : rename(it)));
  return planCache[day];
}
function customChanged() { planCache = {}; save(); }
// il nome scritto nella scheda originale, e gli altri giorni che hanno lo stesso esercizio
function baseEx(id) {
  for (const d of BASE) for (const it of PLAN[d]) for (const p of partsOf(it)) if (p.id === id) return p;
  return null;
}
const daysWith = id => BASE.filter(d => PLAN[d].some(it => partsOf(it).some(p => p.id === id)));
const renamed = id => Object.prototype.hasOwnProperty.call(S.custom.names, id);

function steps(day) {
  const out = [];
  for (const it of planOf(day)) {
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
  for (const it of planOf(day)) {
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
// i nomi possono essere scritti a mano: si mostrano sempre come testo, mai come codice
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const itemName = it => esc(it.parts ? it.parts.map(p => p.name).join(' + ') : it.name);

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

// rename = l'esercizio di cui si sta cambiando il nome; noClickUntil = dopo un trascinamento il tocco non apre la riga
// newDay = il giorno appena creato col «+», che esiste davvero solo dal primo esercizio; prevDay = dove si torna con «Annulla»
// form = l'esercizio che si sta scrivendo: mode 'first' (giorno vuoto), 'add' (in fondo all'elenco) o 'edit' (nel dettaglio)
const ui = { day: null, open: null, edit: false, rename: null, lastSeen: Date.now(), flipKey: null, lastLog: 0, noClickUntil: 0, newDay: null, prevDay: null, form: null };

function initialDay() {
  const recent = [...S.sessions].reverse().find(s => Object.keys(s.log).length);
  if (!recent || !days().includes(recent.day)) return 'A';
  if (Date.now() - lastAct(recent) < ACTIVE_MS) return recent.day;
  return nextDay(recent.day);
}
function nextDay(day) {
  const list = days(), i = list.indexOf(day);
  return i < 0 ? 'A' : list[(i + 1) % list.length];
}

/* ---------- disegno ---------- */

const app = document.getElementById('app');

function render() {
  const day = ui.day;
  const s = activeSession(day);
  const st = nextStep(day, s);
  const total = totalSets(day), done = doneSets(day, s);
  const items = planOf(day);
  const empty = !items.length;
  // un giorno vuoto mostra subito dove scrivere il primo esercizio
  if (empty && (!ui.form || ui.form.mode !== 'first')) ui.form = blankForm('first');
  if (!empty && ui.form && ui.form.mode === 'first') ui.form = null;
  let sum;
  if (empty) sum = 'Ancora nessun esercizio';
  else if (!done) sum = `${total} serie · circa ${estimateMin(day)} min`;
  else if (st) sum = `${done} di ${total} serie fatte`;
  else sum = 'Allenamento finito';

  // i giorni in alto; il giorno appena creato compare al suo posto anche prima del primo esercizio
  const list = ui.newDay ? [...days(), ui.newDay].sort() : days();
  const canAdd = list.length < BASE.length + EXTRA.length;
  const adding = ui.form && ui.form.mode === 'add';
  const custom = isExtraDay(day);
  app.innerHTML = `
    <header class="top${list.length > BASE.length ? ' many' : ''}">
      <h1>Giorno ${day}</h1>
      <div class="seg" role="group" aria-label="Giorno">
        ${list.map(d => `<button type="button" data-a="day" data-v="${d}" aria-pressed="${d === day}">${d}</button>`).join('')}
        ${canAdd ? `<button type="button" class="add" data-a="newday" aria-label="Aggiungi un giorno">${ic(I.plus)}</button>` : ''}
      </div>
      <p class="sum">${sum}</p>
    </header>
    ${empty ? formHTML(day, ui.form) : `
    <div class="lead">
      ${signHTML(day, s, st)}
      <div id="rest-slot">${restHTML(day, s, st)}</div>
    </div>
    <section class="list" aria-label="Esercizi del giorno ${day}">
      ${items.map(it => rowHTML(day, s, st, it)).join('')}
      <div class="more">
        ${adding ? formHTML(day, ui.form) : `
        ${items.length > 1 ? `<p>Per cambiare l'ordine tieni premuto un esercizio e trascinalo.</p>` : ''}
        <div class="more-ctl">
          <button type="button" class="b-line" data-a="addex">Aggiungi un esercizio</button>
          ${S.custom.order[day] ? `<button type="button" class="b-line" data-a="reset">${custom ? "Rimetti l'ordine in cui li hai aggiunti" : "Rimetti l'ordine della scheda"}</button>` : ''}
          ${custom ? `<button type="button" class="b-line" data-a="delday">Elimina il giorno ${day}</button>` : ''}
        </div>`}
      </div>
      ${backupHTML()}
    </section>`}`;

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
      <p class="prev">La prossima volta: Giorno ${nextDay(day)}</p>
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
    lines.push(pi === 0 ? `${it.label}: poi subito ${esc(other.name)}` : `${it.label}: poi recupero ${restTxt(it.rest)}`);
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
      <p class="l1">${ic(I.arrow)}<span class="name">${esc(ex.name)}</span><span class="of">serie ${st.i + 1} di ${ex.sets}</span></p>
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
  const mark = isDone ? ic(I.check, 20) : '';
  return `
    <button type="button" class="row${isCur ? ' cur' : ''}${isDone ? ' done' : ''}" data-a="open" data-v="${it.id}" aria-expanded="${open}"${isCur ? ' aria-current="step"' : ''}>
      <span class="mark">${mark}</span>
      <span class="nm"><span class="nt">${itemName(it)}</span><small>${presc(it)}</small></span>
      <span class="st">${state}</span>
    </button>
    ${open ? detHTML(day, s, st, it, isCur, isDone) : ''}`;
}

function detHTML(day, s, st, it, isCur, isDone) {
  const parts = partsOf(it);
  if (ui.form && ui.form.mode === 'edit' && ui.form.id === it.id) return `<div class="det">${formHTML(day, ui.form)}</div>`;
  if (ui.rename === it.id) return renameHTML(day, it);
  const tables = parts.map(p => {
    const today = (s && s.log[p.id]) || [];
    const lt = lastTime(p.id, s);
    const cols = Math.max(p.sets, today.length, lt ? lt.sets.length : 0);
    const cells = arr => Array.from({ length: cols }, (_, i) => `<td>${arr[i] ? shortTxt(arr[i], p) : '—'}</td>`).join('');
    return `<table class="reg">
      <caption>${parts.length > 1 ? esc(p.name) + ' · ' : ''}${p.zavorra ? 'kg di zavorra × ripetizioni' : 'kg × ripetizioni'}</caption>
      <tr><th scope="row">Oggi</th>${cells(today)}</tr>
      <tr><th scope="row">${lt ? dateFmt.format(lt.s.start) : 'Ultima volta'}</th>${lt ? cells(lt.sets) : `<td colspan="${cols}" class="none">ancora nessuna</td>`}</tr>
    </table>`;
  }).join('');
  const any = parts.some(p => count(s, p.id));
  const btns = [];
  if (!isCur && !isDone) btns.push(`<button type="button" class="b-line" data-a="focus" data-v="${it.id}">Fai adesso</button>`);
  if (any) btns.push(`<button type="button" class="b-line" data-a="undo" data-v="${it.id}">Togli l'ultima serie</button>`);
  if (isAdded(it.id)) {
    btns.push(`<button type="button" class="b-line" data-a="editex" data-v="${it.id}">Modifica</button>`);
    btns.push(`<button type="button" class="b-line" data-a="rmex" data-v="${it.id}">Togli dal giorno</button>`);
  } else btns.push(`<button type="button" class="b-line" data-a="rename" data-v="${it.id}">${parts.length > 1 ? 'Cambia i nomi' : 'Cambia nome'}</button>`);
  return `<div class="det">${tables}<div class="det-ctl">${btns.join('')}</div></div>`;
}

// il nome si scrive al posto delle tabelle; si salva a ogni lettera
function renameHTML(day, it) {
  const parts = partsOf(it);
  const fields = parts.map((p, k) => {
    const others = daysWith(p.id).filter(d => d !== day);
    const label = parts.length > 1 ? (k ? 'Secondo esercizio' : 'Primo esercizio') : 'Nome';
    return `<label for="nm-${p.id}">${label}</label>
      <input id="nm-${p.id}" data-n="${p.id}" value="${esc(p.name)}" placeholder="${esc(baseEx(p.id).name)}" maxlength="40" autocomplete="off" autocapitalize="sentences" spellcheck="false" enterkeyhint="${k < parts.length - 1 ? 'next' : 'done'}">
      ${others.length ? `<small>Il nome cambia anche nel giorno ${others.join(' e ')}</small>` : ''}`;
  }).join('');
  const changed = parts.some(p => renamed(p.id));
  return `<div class="det"><div class="ren">${fields}</div>
    <div class="det-ctl">
      <button type="button" class="b-line" data-a="renamed">Fatto</button>
      <button type="button" class="b-line" data-a="unname" data-v="${it.id}"${changed ? '' : ' hidden'}>${parts.length > 1 ? 'Rimetti i nomi della scheda' : 'Rimetti il nome della scheda'}</button>
    </div></div>`;
}

/* ---------- esercizi e giorni aggiunti ---------- */

function blankForm(mode, from) {
  const f = from || ui.form;
  return { mode, id: null, name: '', sets: f ? f.sets : 3, from: f ? f.from : '8', to: f ? f.to : '10', rest: f ? f.rest : 120 };
}
function formOf(ex) {
  const [a, b] = ex.reps.split('-');
  return { mode: 'edit', id: ex.id, name: ex.name, sets: ex.sets, from: a, to: b || a, rest: ex.rest };
}
// nome, serie, ripetizioni e recupero: si scrivono dentro l'elenco, senza aprire un'altra schermata
function formHTML(day, f) {
  const first = f.mode === 'first', edit = f.mode === 'edit';
  const title = first ? `<h2>Primo esercizio del giorno ${day}</h2>` : edit ? '' : '<h2>Nuovo esercizio</h2>';
  let second;
  if (edit) second = `<button type="button" class="b-line" data-a="nx-close">Annulla</button>`;
  else if (!first) second = `<button type="button" class="b-line" data-a="nx-close">Chiudi</button>`;
  else if (ui.newDay === day) second = `<button type="button" class="b-line" data-a="nx-drop">Annulla</button>`;
  else second = `<button type="button" class="b-line" data-a="delday">Elimina il giorno ${day}</button>`;
  const ok = !!cleanName(f.name);
  return `<section class="newex${first ? '' : ' inl'}" aria-label="${edit ? 'Modifica esercizio' : 'Nuovo esercizio'}">
      ${title}
      <div class="ren">
        <label for="nx-name">Nome</label>
        <input id="nx-name" data-x="name" value="${esc(f.name)}" placeholder="Per esempio Panca piana" maxlength="40" autocomplete="off" autocapitalize="sentences" spellcheck="false" enterkeyhint="done">
      </div>
      <div class="f"><span class="k" id="nx-sets-l">Serie</span>
        <div class="mini" role="group" aria-labelledby="nx-sets-l">
          <button type="button" data-a="nx-sets" data-d="-1" aria-label="Una serie in meno">${ic(I.minus)}</button>
          <output id="nx-sets" aria-live="polite">${f.sets}</output>
          <button type="button" data-a="nx-sets" data-d="1" aria-label="Una serie in più">${ic(I.plus)}</button>
        </div>
      </div>
      <div class="f"><span class="k">Ripetizioni</span>
        <span class="rp">da <input data-x="from" value="${esc(f.from)}" inputmode="numeric" maxlength="2" autocomplete="off" enterkeyhint="done" aria-label="Ripetizioni, da"> a <input data-x="to" value="${esc(f.to)}" inputmode="numeric" maxlength="2" autocomplete="off" enterkeyhint="done" aria-label="Ripetizioni, fino a"></span>
      </div>
      <div class="f col"><span class="k" id="nx-rest-l">Recupero</span>
        <div class="seg" role="group" aria-labelledby="nx-rest-l">
          ${RESTS.map(r => `<button type="button" data-a="nx-rest" data-v="${r}" aria-pressed="${r === f.rest}">${restTxt(r)}</button>`).join('')}
        </div>
      </div>
      <div class="det-ctl">
        <button type="button" class="b-yes" data-a="${edit ? 'nx-save' : 'nx-add'}"${ok ? '' : ' disabled'}>${edit ? 'Salva' : 'Aggiungi'}</button>
        ${second}
      </div>
    </section>`;
}
// dal modulo all'esercizio: le ripetizioni «da 8 a 10» diventano '8-10', «da 12 a 12» diventa '12'
function exFromForm(f, id) {
  const a = Math.min(99, Math.max(1, parseInt(f.from, 10) || parseInt(f.to, 10) || 8));
  const b = Math.min(99, Math.max(a, parseInt(f.to, 10) || a));
  return { id, name: cleanName(f.name), sets: f.sets, reps: b > a ? `${a}-${b}` : `${a}`, rest: f.rest };
}
const newId = () => 'u-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

function addExercise() {
  const day = ui.day, f = ui.form;
  if (!f || !cleanName(f.name)) return;
  const ex = exFromForm(f, newId());
  if (ui.newDay === day) { S.custom.days = [...S.custom.days, day].sort(); ui.newDay = null; ui.prevDay = null; }
  (S.custom.added[day] = S.custom.added[day] || []).push(ex);
  // il modulo resta aperto in fondo all'elenco, pronto per il prossimo esercizio
  ui.form = blankForm('add', f);
  customChanged();
  render();
  const row = app.querySelector(`.list .row[data-v="${ex.id}"]`);
  if (row) row.classList.add('moved');
  const form = app.querySelector('.newex');
  if (form) form.scrollIntoView({ block: 'end', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function saveExercise() {
  const day = ui.day, f = ui.form;
  const list = S.custom.added[day] || [];
  const k = list.findIndex(x => x.id === f.id);
  if (k < 0 || !cleanName(f.name)) return;
  list[k] = exFromForm(f, f.id);
  ui.form = null;
  S.draft = null;
  customChanged();
  render();
}
// togliere un esercizio cancella anche le sue serie segnate: senza l'esercizio non servono più a niente
function dropLogs(test) {
  let had = false;
  for (const s of S.sessions) for (const id of Object.keys(s.log)) if (test(s, id)) { had = true; delete s.log[id]; }
  S.sessions = S.sessions.filter(s => Object.keys(s.log).length);
  return had;
}
const hasLogs = test => S.sessions.some(s => Object.keys(s.log).some(id => test(s, id) && s.log[id].length));
function removeExercise(id) {
  const day = ui.day, list = S.custom.added[day] || [];
  const ex = list.find(x => x.id === id);
  if (!ex) return;
  const mine = (s, k) => k === id;
  if (!confirm(`Tolgo «${ex.name}» dal giorno ${day}?${hasLogs(mine) ? ' Si cancellano anche le serie segnate.' : ''}`)) return;
  const live = activeSession(day);
  S.custom.added[day] = list.filter(x => x !== ex);
  if (!S.custom.added[day].length) delete S.custom.added[day];
  if (S.custom.order[day]) S.custom.order[day] = S.custom.order[day].filter(x => x !== id);
  if (S.focus[day] && S.focus[day].id === id) delete S.focus[day];
  dropLogs(mine);
  // la seduta di oggi conteneva solo quell'esercizio: anche il suo recupero non serve più
  if (live && !S.sessions.includes(live) && S.timer) stopTimer();
  S.draft = null;
  ui.open = null; ui.form = null;
  customChanged();
  render();
}
function deleteDay(day) {
  if (!isExtraDay(day)) return;
  const n = (S.custom.added[day] || []).length;
  const ofDay = s => s.day === day;
  const logs = S.sessions.some(s => ofDay(s) && Object.keys(s.log).length);
  const what = n === 0 ? '' : n === 1 ? ' con il suo esercizio' : ` con i suoi ${n} esercizi`;
  if (!confirm(`Elimino il giorno ${day}${what}?${logs ? ' Si cancellano anche le serie segnate in quel giorno.' : ''}`)) return;
  const live = activeSession(day);
  if (live && S.timer) stopTimer();
  const prev = days()[days().indexOf(day) - 1] || 'A';
  S.custom.days = S.custom.days.filter(d => d !== day);
  delete S.custom.added[day];
  delete S.custom.order[day];
  delete S.focus[day];
  S.sessions = S.sessions.filter(s => !ofDay(s));
  S.draft = null;
  ui.day = prev; ui.open = null; ui.edit = false; ui.rename = null; ui.form = null;
  customChanged();
  render();
  window.scrollTo(0, 0);
}
// il «+» apre un giorno nuovo: la prima lettera libera dopo C
function newDay() {
  // il giorno nuovo è già aperto e vuoto: il «+» porta solo al campo del nome
  if (ui.newDay) { const f = document.getElementById('nx-name'); if (f) f.focus(); return; }
  const d = [...EXTRA].find(x => !S.custom.days.includes(x));
  if (!d) return;
  ui.prevDay = ui.day; ui.newDay = d; ui.day = d;
  ui.open = null; ui.edit = false; ui.rename = null; ui.form = blankForm('first', null);
  S.draft = null;
  save();
  render();
  window.scrollTo(0, 0);
  const f = document.getElementById('nx-name');
  if (f) f.focus();
}
function leaveNewDay() {
  if (ui.newDay && ui.day === ui.newDay) ui.day = ui.prevDay && days().includes(ui.prevDay) ? ui.prevDay : 'A';
  ui.newDay = null; ui.prevDay = null; ui.form = null;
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
  const it = planOf(day).find(x => x.id === itemId);
  if (!it) return;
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

/* ---------- nomi ---------- */

function setName(id, value) {
  const t = value.replace(/\s+/g, ' ').trim().slice(0, 40);
  const ex = baseEx(id);
  if (!ex) return;
  if (!t || t === ex.name) delete S.custom.names[id]; else S.custom.names[id] = t;
  customChanged();
  // si aggiornano solo il cartello giallo e il nome nella riga, per non togliere la tastiera
  const day = ui.day, s = activeSession(day);
  const sign = app.querySelector('.sign');
  if (sign) sign.outerHTML = signHTML(day, s, nextStep(day, s));
  const it = planOf(day).find(x => partsOf(x).some(p => p.id === id));
  if (!it) return;
  const nt = app.querySelector(`.row[data-v="${it.id}"] .nt`);
  if (nt) nt.textContent = partsOf(it).map(p => p.name).join(' + ');
  const back = app.querySelector(`[data-a="unname"][data-v="${it.id}"]`);
  if (back) back.hidden = !partsOf(it).some(p => renamed(p.id));
}
function unname(itemId) {
  const it = planOf(ui.day).find(x => x.id === itemId);
  if (!it) return;
  for (const p of partsOf(it)) delete S.custom.names[p.id];
  customChanged();
  render();
}
function resetOrder(day) {
  if (!confirm(`Rimetto gli esercizi del giorno ${day} ${isExtraDay(day) ? "nell'ordine in cui li hai aggiunti" : "nell'ordine della scheda"}?`)) return;
  delete S.custom.order[day];
  customChanged();
  render();
}

/* ---------- ordine: tieni premuto un esercizio e trascinalo ---------- */

const HOLD_MS = 400;   // quanto tenere premuto prima che la riga si stacchi
const SLOP = 8;        // se il dito si muove di più prima, è uno scorrimento della pagina
let drag = null;

function holdStart(target, x, y, kind, pid) {
  if (drag) return;
  const row = target.closest && target.closest('.list .row');
  if (!row) return;
  drag = { row, kind, pid, x0: x, y0: y, y, lifted: false, raf: 0 };
  drag.timer = setTimeout(lift, HOLD_MS);
  row.classList.add('hold');
}
function lift() {
  const d = drag;
  if (!d) return;
  // il dettaglio aperto si chiude, così le righe sono tutte di seguito
  const grab = d.y - d.row.getBoundingClientRect().top;
  const det = app.querySelector('.list .det');
  if (det) {
    if (document.activeElement && det.contains(document.activeElement)) document.activeElement.blur();
    const owner = det.previousElementSibling;
    if (owner) owner.setAttribute('aria-expanded', 'false');
    const before = d.row.getBoundingClientRect().top;
    det.remove();
    // se il dettaglio era sopra, la pagina scorre di quanto era alto: la riga resta sotto il dito
    const shift = d.row.getBoundingClientRect().top - before;
    if (shift) window.scrollBy(0, shift);
  }
  ui.open = null; ui.rename = null;
  if (ui.form && ui.form.mode === 'edit') ui.form = null;
  const sy = scrollY;
  const rows = [...app.querySelectorAll('.list .row')];
  d.items = rows.map(r => { const b = r.getBoundingClientRect(); return { r, top: b.top + sy, h: b.height }; });
  d.from = d.to = rows.indexOf(d.row);
  d.grab = grab;
  d.lifted = true;
  d.row.classList.remove('hold');
  d.row.classList.add('lift');
  app.querySelector('.list').classList.add('dragging');
  place();
  d.raf = requestAnimationFrame(autoScroll);
}
// mette la riga sotto il dito e fa spazio alle altre
function place() {
  const d = drag, me = d.items[d.from];
  const first = d.items[0], last = d.items[d.items.length - 1];
  const top = Math.min(Math.max(d.y + scrollY - d.grab, first.top), last.top + last.h - me.h);
  d.row.style.transform = `translateY(${top - me.top}px)`;
  const c = top + me.h / 2;
  let to = 0;
  d.items.forEach((x, k) => { if (k !== d.from && x.top + x.h / 2 < c) to++; });
  if (to === d.to) return;
  d.to = to;
  d.items.forEach((x, k) => {
    if (k === d.from) return;
    const dy = d.from < to && k > d.from && k <= to ? -me.h : to < d.from && k >= to && k < d.from ? me.h : 0;
    x.r.style.transform = dy ? `translateY(${dy}px)` : '';
  });
}
// vicino al bordo dello schermo la pagina scorre da sola
function autoScroll() {
  const d = drag;
  if (!d || !d.lifted) return;
  const edge = 72, h = innerHeight;
  const v = d.y < edge ? -(edge - d.y) / 5 : d.y > h - edge ? (d.y - (h - edge)) / 5 : 0;
  if (v) {
    const before = scrollY;
    window.scrollBy(0, Math.max(-14, Math.min(14, v)));
    if (scrollY !== before) place();
  }
  d.raf = requestAnimationFrame(autoScroll);
}
function dragMove(x, y) {
  const d = drag;
  d.y = y;
  if (!d.lifted) { if (Math.hypot(x - d.x0, y - d.y0) > SLOP) drop(false); return; }
  place();
}
function drop(keep) {
  const d = drag;
  if (!d) return;
  drag = null;
  clearTimeout(d.timer);
  cancelAnimationFrame(d.raf);
  if (!d.lifted) { d.row.classList.remove('hold'); return; }
  ui.noClickUntil = Date.now() + 500;
  const day = ui.day, id = d.row.dataset.v;
  const finish = () => {
    if (keep && d.to !== d.from) {
      const ids = d.items.map(x => x.r.dataset.v);
      ids.splice(d.to, 0, ids.splice(d.from, 1)[0]);
      if (ids.join() === baseItems(day).map(it => it.id).join()) delete S.custom.order[day];
      else S.custom.order[day] = ids;
      customChanged();
    }
    render();
    const row = app.querySelector(`.list .row[data-v="${id}"]`);
    if (row && keep && d.to !== d.from) row.classList.add('moved');
  };
  // la riga si posa nel suo posto, poi l'elenco si ridisegna nel nuovo ordine
  const k = keep ? d.to : d.from;
  let dy = 0;
  if (k > d.from) for (let j = d.from + 1; j <= k; j++) dy += d.items[j].h;
  else for (let j = k; j < d.from; j++) dy -= d.items[j].h;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return; }
  d.row.classList.add('settle');
  d.row.style.transform = `translateY(${dy}px)`;
  if (!keep) d.items.forEach(x => { if (x.r !== d.row) x.r.style.transform = ''; });
  setTimeout(finish, 170);
}

// dito: eventi touch (su iPhone fermano lo scorrimento in modo affidabile); mouse: eventi pointer
app.addEventListener('touchstart', e => {
  if (e.touches.length !== 1) { if (drag) drop(drag.lifted); return; }
  const t = e.changedTouches[0];
  holdStart(e.target, t.clientX, t.clientY, 'touch', t.identifier);
}, { passive: true });
app.addEventListener('touchmove', e => {
  if (!drag || drag.kind !== 'touch') return;
  const t = [...e.changedTouches].find(x => x.identifier === drag.pid);
  if (!t) return;
  if (drag.lifted) e.preventDefault();   // mentre si trascina la pagina non scorre
  dragMove(t.clientX, t.clientY);
}, { passive: false });
app.addEventListener('touchend', e => {
  if (drag && drag.kind === 'touch' && [...e.changedTouches].some(x => x.identifier === drag.pid)) drop(true);
});
app.addEventListener('touchcancel', () => { if (drag && drag.kind === 'touch') drop(false); });
app.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button === 0) holdStart(e.target, e.clientX, e.clientY, 'mouse', e.pointerId); });
window.addEventListener('pointermove', e => { if (drag && drag.kind === 'mouse' && e.pointerId === drag.pid) dragMove(e.clientX, e.clientY); });
window.addEventListener('pointerup', e => { if (drag && drag.kind === 'mouse' && e.pointerId === drag.pid) drop(true); });
window.addEventListener('pointercancel', e => { if (drag && drag.kind === 'mouse' && e.pointerId === drag.pid) drop(false); });
// dopo aver posato una riga, il tocco che segue non la apre
app.addEventListener('click', e => { if (Date.now() < ui.noClickUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
app.addEventListener('contextmenu', e => { if (drag) e.preventDefault(); });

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
  return d.sessions.every(s => s && typeof s.day === 'string' && /^[A-G]$/.test(s.day) && isNum(s.start) && s.log && typeof s.log === 'object' && !Array.isArray(s.log) &&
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
    S = tidy(Object.assign(blank(), d));
    planCache = {};
    save();
    ui.newDay = null; ui.prevDay = null;
    ui.day = initialDay(); ui.open = null; ui.edit = false; ui.rename = null; ui.form = null;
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
      if (v !== day) {
        if (v !== ui.newDay) leaveNewDay();
        ui.day = v; ui.open = null; ui.edit = false; ui.rename = null; ui.form = null; S.draft = null; save(); render();
      }
      break;
    case 'newday': newDay(); break;
    case 'delday': deleteDay(day); break;
    case 'addex': {
      ui.form = blankForm('add'); ui.rename = null;
      render();
      const f = document.getElementById('nx-name');
      if (f) f.focus();
      break;
    }
    case 'editex': {
      const ex = (S.custom.added[day] || []).find(x => x.id === v);
      if (ex) { ui.form = formOf(ex); ui.rename = null; render(); }
      break;
    }
    case 'rmex': removeExercise(v); break;
    case 'nx-sets': {
      if (!ui.form) break;
      ui.form.sets = Math.min(10, Math.max(1, ui.form.sets + +b.dataset.d));
      const o = document.getElementById('nx-sets');
      if (o) o.textContent = ui.form.sets;
      break;
    }
    case 'nx-rest':
      if (!ui.form) break;
      ui.form.rest = +v;
      b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      break;
    case 'nx-add': addExercise(); break;
    case 'nx-save': saveExercise(); break;
    case 'nx-close': ui.form = null; render(); break;
    case 'nx-drop': leaveNewDay(); save(); render(); break;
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
    case 'open':
      ui.open = ui.open === v ? null : v; ui.rename = null;
      if (ui.form && ui.form.mode === 'edit') ui.form = null;
      render();
      break;
    case 'focus': S.focus[day] = { id: v, t: Date.now() }; S.draft = null; ui.edit = false; ui.open = null; save(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'undo': undo(v); break;
    case 'export': exportData(); break;
    case 'import': restoreInput.click(); break;
    case 'rename': {
      ui.rename = v; render();
      const f = app.querySelector('.ren input');
      if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
      break;
    }
    case 'renamed': ui.rename = null; render(); break;
    case 'unname': unname(v); break;
    case 'reset': resetOrder(day); break;
  }
});

app.addEventListener('input', e => {
  if (e.target.dataset && e.target.dataset.n) { setName(e.target.dataset.n, e.target.value); return; }
  const x = e.target.dataset && e.target.dataset.x;
  if (x) {
    if (!ui.form) return;
    ui.form[x] = e.target.value;
    const go = app.querySelector('[data-a="nx-add"], [data-a="nx-save"]');
    if (go) go.disabled = !cleanName(ui.form.name);
    return;
  }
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
app.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.matches('input')) return;
  if (e.target.dataset.n) {
    // nei nomi «Invio» passa al campo dopo, dall'ultimo chiude
    const all = [...app.querySelectorAll('.ren input')];
    const next = all[all.indexOf(e.target) + 1];
    e.preventDefault();
    if (next) next.focus(); else { ui.rename = null; render(); }
    return;
  }
  e.target.blur();
});
app.addEventListener('animationend', e => e.target.classList.remove('flip'));

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') { ui.lastSeen = Date.now(); if (drag) drop(false); return; }
  if (Date.now() - ui.lastSeen > 3600e3) { leaveNewDay(); ui.day = initialDay(); ui.open = null; ui.edit = false; ui.rename = null; ui.form = null; }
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
