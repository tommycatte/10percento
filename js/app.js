// 10% — interfaccia
import * as M from './model.js';
import * as I from './importers.js';
import * as Drive from './drive.js';
import { exportXlsx } from './excel.js';

const { SECTIONS, ACCOUNT_KINDS, FREQS, live, byId, upsert, remove, uid, round2, todayStr, parseAmount } = M;

// ---------------- archivio sul dispositivo (IndexedDB) ----------------
const DB_NAME = '10percento';
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(key) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction('kv').objectStore('kv').get(key); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); });
}
async function idbSet(key, val) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(val, key); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}

let S = null; // stato
const ui = { view: 'home', month: todayStr().slice(0, 7), ftype: 'all', facc: '', fq: '', fcat: null, fyear: null, year: null, rtab: 'rend', sync: 'off', syncMsg: '' };
let saveTimer = null, syncTimer = null;

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => idbSet('state', S).catch(e => toast('Errore nel salvataggio: ' + e.message)), 150);
  if (Drive.isLinked()) { clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(false), 4000); }
}
function commit() { persist(); render(); }

// ---------------- formati ----------------
const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const money = n => eur.format(n || 0);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const monthName = ym => new Date(ym + '-15T12:00:00').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
const dayName = d => new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const shortDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : '';
const prefs = () => M.prefs(S);
const accounts = () => live(S.accounts).filter(a => !a.archived).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const acc = id => S.accounts.find(a => a.id === id);
const cat = id => S.categories.find(c => c.id === id);
const clientId = () => localStorage.getItem('10p-client-id') || (window.APP_CONFIG && window.APP_CONFIG.googleClientId) || '';
const pendingTx = () => live(S.transactions).filter(t => t.status === 'pending');

function catsFor(type) {
  const incomeWanted = type === 'entrata';
  return M.pickable(S).filter(c => SECTIONS[(M.voceOf(S, c.id) || c).section].income === incomeWanted)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}
function catOptions(type, selected) {
  const list = M.pickable(S);
  const sel = cat(selected);
  if (sel && !list.includes(sel)) list.push(sel);
  const incomeWanted = type === 'entrata';
  const inc = c => SECTIONS[(M.voceOf(S, c.id) || c).section].income;
  const opt = c => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${esc(c.icon || '')} ${esc(c.name)}</option>`;
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
  const main = list.filter(c => inc(c) === incomeWanted).sort(byOrder);
  const other = list.filter(c => inc(c) !== incomeWanted).sort(byOrder);
  return `<option value="">— scegli la categoria —</option><optgroup label="${incomeWanted ? 'Entrate' : 'Uscite'}">${main.map(opt).join('')}</optgroup>
    <optgroup label="${incomeWanted ? 'Uscite (per un rimborso)' : 'Entrate (per una restituzione)'}">${other.map(opt).join('')}</optgroup>`;
}
function accOptions(selected, { exclude, allowEmpty, label = '— scegli il conto —' } = {}) {
  return (allowEmpty ? `<option value="">${label}</option>` : '') + accounts().filter(a => a.id !== exclude)
    .map(a => `<option value="${a.id}" ${a.id === selected ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
}

// ---------------- avvisi ----------------
let toastTimer;
function toast(msg, undo, label = 'Annulla', ms) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button>${esc(label)}</button>` : ''}`;
  if (undo) t.querySelector('button').onclick = () => { undo(); t.remove(); };
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), ms || (undo ? 6000 : 3500));
}

// ---------------- foglio modale ----------------
function openSheet(html, onMount) {
  closeSheet();
  const back = document.createElement('div');
  back.className = 'sheet-back';
  back.innerHTML = `<div class="sheet" role="dialog"><div class="grab"></div>${html}</div>`;
  back.addEventListener('click', e => { if (e.target === back) closeSheet(); });
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  onMount && onMount(back.querySelector('.sheet'));
}
function closeSheet() {
  document.querySelector('.sheet-back')?.remove();
  document.body.style.overflow = '';
}

// ---------------- riga di un movimento ----------------
function txTitle(t) {
  if (t.type === 'giroconto') return 'Giroconto';
  const c = cat(t.categoryId);
  return c ? c.name : 'Da classificare';
}
function txIcon(t) {
  if (t.type === 'giroconto') return '🔁';
  return cat(t.categoryId)?.icon || (t.type === 'entrata' ? '➕' : '➖');
}
function txSub(t) {
  const parts = [];
  if (t.note) parts.push(t.note);
  else if (t.bankText) parts.push(t.bankText.split(' — ')[0].replace(/\s+/g, ' ').slice(0, 60));
  if (t.type === 'giroconto') parts.push(`${acc(t.accountId)?.name || '?'} → ${acc(t.toAccountId)?.name || '?'}`);
  else parts.push(acc(t.accountId)?.name || '');
  return parts.filter(Boolean).join(' · ');
}
function txRow(t, { showDate = true } = {}) {
  const cls = t.type === 'entrata' ? 'in' : t.type === 'uscita' ? 'out' : 'muted';
  const sign = t.type === 'entrata' ? '+' : t.type === 'uscita' ? '−' : '';
  return `<button class="item" data-a="editTx" data-id="${t.id}">
    <span class="ic">${txIcon(t)}</span>
    <span class="tx"><div class="t">${esc(txTitle(t))} ${t.status === 'pending' ? '<span class="badge">da confermare</span>' : ''}${t.recurringId ? ' <span class="badge grey">ricorrente</span>' : ''}</div>
    <div class="s">${esc(txSub(t))}</div></span>
    <span class="amt ${cls}">${sign}${money(t.amount)}${showDate ? `<small>${shortDate(t.date)}</small>` : ''}</span>
  </button>`;
}

// ---------------- render ----------------
const root = () => document.getElementById('app');

function render() {
  if (!S || !live(S.prefs).length) { root().innerHTML = viewOnboarding(); return; }
  const views = { home: viewHome, movimenti: viewMovimenti, inbox: viewInbox, rendiconto: viewRendiconto, altro: viewAltro,
    ricorrenti: viewRicorrenti, importa: viewImporta, conti: viewConti, categorie: viewCategorie, drive: viewDrive, profilo: viewProfilo };
  const v = views[ui.view] || viewHome;
  const scroll = window.scrollY;
  const keep = ui.keepScroll; ui.keepScroll = false;
  root().innerHTML = topBar() + `<main>${v()}</main>` + navBar();
  if (keep) window.scrollTo(0, scroll);
}

function topBar() {
  const titles = { home: '10%', movimenti: 'Movimenti', inbox: 'Da confermare', rendiconto: 'Rendiconto', altro: 'Altro', ricorrenti: 'Ricorrenti',
    importa: 'Importa movimenti', conti: 'Conti', categorie: 'Categorie', drive: 'Google Drive e copie', profilo: 'Dati personali' };
  const sub = ['ricorrenti', 'importa', 'conti', 'categorie', 'drive', 'profilo'].includes(ui.view);
  let syncBtn = '';
  if (clientId()) {
    const map = { ok: ['☁︎ ✓', 'sync-ok', 'Sincronizzato'], need: ['☁︎ Sincronizza', 'sync-need', 'Tocca per sincronizzare'], busy: ['☁︎ …', '', 'Sincronizzazione in corso'], err: ['☁︎ !', 'sync-err', ui.syncMsg], off: ['☁︎', 'sync-need', 'Collega Google Drive'] };
    const [txt, cls, title] = map[ui.sync] || map.off;
    syncBtn = `<button class="iconbtn ${cls}" data-a="syncNow" title="${esc(title)}">${txt}</button>`;
  }
  return `<div class="top">${sub ? `<button class="iconbtn" data-a="go" data-v="altro" aria-label="Indietro">‹</button>` : ''}
    <h1>${titles[ui.view] || '10%'}</h1>${syncBtn}</div>`;
}

function navBar() {
  const n = pendingTx().length;
  const tab = (v, i, l) => `<button class="${ui.view === v || (v === 'altro' && ['ricorrenti', 'importa', 'conti', 'categorie', 'drive', 'profilo'].includes(ui.view)) ? 'on' : ''}" data-a="go" data-v="${v}"><span class="i">${i}</span>${l}${v === 'inbox' && n ? `<span class="dot">${n}</span>` : ''}</button>`;
  const fab = ['home', 'movimenti'].includes(ui.view) ? `<button class="fab" data-a="newTx" aria-label="Nuovo movimento">+</button>` : '';
  return `${fab}
  <nav class="tabs"><div class="inner">${tab('home', '⌂', 'Home')}${tab('movimenti', '☰', 'Movimenti')}${tab('inbox', '✓', 'Conferma')}${tab('rendiconto', '▤', 'Rendiconto')}${tab('altro', '⋯', 'Altro')}</div></nav>`;
}

// ---------- Home ----------
function viewHome() {
  const today = todayStr();
  const accs = accounts();
  const bal = a => M.balance(S, a.id, today);
  const disp = round2(accs.filter(a => a.kind !== 'carta').reduce((s, a) => s + bal(a), 0));
  const carte = round2(accs.filter(a => a.kind === 'carta').reduce((s, a) => s + bal(a), 0));
  const n = pendingTx().length;
  const ym = today.slice(0, 7);
  const monthTx = live(S.transactions).filter(t => t.status === 'ok' && t.date.startsWith(ym) && t.type !== 'giroconto');
  let ent = 0, usc = 0; const perVoce = {};
  for (const t of monthTx) {
    const a = M.rendicontoAmount(S, t); const v = M.voceOf(S, t.categoryId);
    if (!v) continue;
    if (SECTIONS[v.section].income) ent += a; else { usc += a; perVoce[t.categoryId] = (perVoce[t.categoryId] || 0) + a; }
  }
  const top = Object.entries(perVoce).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = top.length ? top[0][1] : 1;
  const soon = live(S.recurrings).filter(r => !r.paused).map(r => ({ r, d: M.nextOccurrence(r) })).filter(x => x.d && M.daysBetween(today, x.d) <= 10).sort((a, b) => a.d.localeCompare(b.d));
  const recent = live(S.transactions).filter(t => t.status === 'ok').sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt - a.updatedAt)).slice(0, 6);
  const driveHint = !clientId() ? '' : (ui.sync === 'off' ? `<button class="banner" data-a="go" data-v="drive"><span class="count">☁︎</span><span><b>Collega Google Drive</b><br><span class="small">Per avere gli stessi dati su telefono e computer, e una copia di sicurezza.</span></span></button>` : '');
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installHint = standalone || localStorage.getItem('10p-hide-install') ? '' : `<div class="card small"><div class="row between"><b>Installa 10% come app</b><button class="btn ghost small" data-a="hideInstall">Chiudi</button></div>
    ${isIOS ? 'Su iPhone: apri questa pagina con <b>Safari</b>, tocca <b>Condividi</b> (il quadrato con la freccia) e poi <b>Aggiungi alla schermata Home</b>.'
      : 'Su Android (Chrome): menu ⋮ → <b>Installa app</b>. Sul computer (Chrome o Edge): icona di installazione nella barra dell\'indirizzo. Su Mac con Safari: menu <b>File → Aggiungi al Dock</b>.'}</div>`;
  return `
  ${installHint}
  ${n ? `<button class="banner" data-a="go" data-v="inbox"><span class="count">${n}</span><span><b>${n === 1 ? '1 movimento da confermare' : n + ' movimenti da confermare'}</b><br><span class="small">Non contano nel rendiconto finché non li confermi.</span></span></button>` : ''}
  ${driveHint}
  <div class="card hero">
    <h2>Disponibilità</h2>
    <div class="big">${money(disp)}</div>
    ${carte ? `<div class="sub">Carte di credito da pagare: ${money(-carte)}</div>` : ''}
  </div>
  <div class="list">${accs.map(a => `<button class="item" data-a="openAcc" data-id="${a.id}"><span class="ic">${{ banca: '🏦', cassa: '💶', carta: '💳', altri: '📲', economato: '📒' }[a.kind] || '💼'}</span><span class="tx"><div class="t">${esc(a.name)}</div><div class="s">${esc(ACCOUNT_KINDS[a.kind]?.label || '')}</div></span><span class="amt ${bal(a) < 0 ? 'out' : ''}">${money(bal(a))}</span></button>`).join('')}</div>
  <div class="card">
    <h2 style="text-transform:none;font-size:15px;color:var(--ink)">${monthName(ym)}</h2>
    <div class="grid3"><div><span class="small muted">Entrate</span><b class="in">${money(ent)}</b></div><div><span class="small muted">Uscite</span><b class="out">${money(usc)}</b></div><div><span class="small muted">Differenza</span><b>${money(ent - usc)}</b></div></div>
  </div>
  ${top.length ? `<div class="card"><h2>Dove vanno le uscite del mese</h2>${top.map(([id, v]) => { const c = cat(id); return `<div style="margin:8px 0"><div class="row between small"><span>${c.icon || ''} ${esc(c.name)}</span><b>${money(v)}</b></div><div class="bar"><i style="width:${Math.max(2, v / max * 100)}%"></i></div></div>`; }).join('')}</div>` : ''}
  ${soon.length ? `<div class="section-title">In arrivo</div><div class="list">${soon.map(({ r, d }) => `<button class="item" data-a="editRec" data-id="${r.id}"><span class="ic">${r.type === 'giroconto' ? '🔁' : cat(r.categoryId)?.icon || '🔄'}</span><span class="tx"><div class="t">${esc(r.name)}</div><div class="s">${d === today ? 'oggi' : shortDate(d)} · ${esc(FREQS[r.freq]?.label || '')}</div></span><span class="amt">${r.variable ? '≈ ' : ''}${money(r.amount)}</span></button>`).join('')}</div>` : ''}
  <div class="section-title">Ultimi movimenti</div>
  ${recent.length ? `<div class="list">${recent.map(t => txRow(t)).join('')}</div>` : `<div class="card empty">Ancora nessun movimento.<br>Tocca <b>+</b> per inserirne uno, oppure importa un estratto conto da <b>Altro</b>.</div>`}`;
}

// ---------- Movimenti ----------
function viewMovimenti() {
  let list = live(S.transactions);
  let head;
  if (ui.fcat) {
    const c = cat(ui.fcat);
    const ids = new Set([ui.fcat, ...live(S.categories).filter(x => x.parentId === ui.fcat).map(x => x.id)]);
    list = list.filter(t => ids.has(t.categoryId) && t.date.startsWith(String(ui.fyear)));
    head = `<div class="monthnav"><button class="btn ghost" data-a="clearCat">‹ Tutti</button><b>${esc(c?.icon || '')} ${esc(c?.name || '')} · ${ui.fyear}</b><span></span></div>`;
  } else {
    list = list.filter(t => t.date.startsWith(ui.month));
    head = `<div class="monthnav"><button class="iconbtn" data-a="month" data-d="-1">‹</button><b>${monthName(ui.month)}</b><button class="iconbtn" data-a="month" data-d="1">›</button></div>`;
  }
  if (ui.ftype !== 'all') list = list.filter(t => t.type === ui.ftype);
  if (ui.facc) list = list.filter(t => t.accountId === ui.facc || t.toAccountId === ui.facc);
  if (ui.fq) {
    const q = ui.fq.toLowerCase();
    list = list.filter(t => [t.note, t.bankText, txTitle(t), String(t.amount).replace('.', ',')].join(' ').toLowerCase().includes(q));
  }
  list.sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt - a.updatedAt));
  let ent = 0, usc = 0;
  for (const t of list) if (t.status === 'ok') { if (t.type === 'entrata') ent += t.amount; else if (t.type === 'uscita') usc += t.amount; }
  const chip = (v, l) => `<button class="${ui.ftype === v ? 'on' : ''}" data-a="ftype" data-v="${v}">${l}</button>`;
  let html = head + `<input class="i search" type="search" placeholder="Cerca (descrizione, importo…)" value="${esc(ui.fq)}" data-on="fq">
    <div class="chips">${chip('all', 'Tutti')}${chip('uscita', 'Uscite')}${chip('entrata', 'Entrate')}${chip('giroconto', 'Giroconti')}
    <select class="i" style="width:auto;padding:5px 10px;border-radius:999px" data-on="facc"><option value="">Tutti i conti</option>${accOptions(ui.facc)}</select></div>
    <div class="row small muted" style="margin:0 4px 6px;gap:14px"><span>Entrate <b class="in">${money(ent)}</b></span><span>Uscite <b class="out">${money(usc)}</b></span></div>`;
  if (!list.length) return html + `<div class="card empty">Nessun movimento.</div>`;
  let day = '';
  let open = false;
  for (const t of list) {
    if (t.date !== day) { if (open) html += '</div>'; day = t.date; html += `<div class="day">${dayName(day)}</div><div class="list">`; open = true; }
    html += txRow(t, { showDate: false });
  }
  return html + (open ? '</div>' : '');
}

// ---------- Da confermare ----------
function viewInbox() {
  const list = pendingTx().sort((a, b) => b.date.localeCompare(a.date));
  if (!list.length) return `<div class="card empty">Niente da confermare. 👍<br><span class="small">Qui arrivano i movimenti importati dagli estratti conto e i ricorrenti che chiedono conferma.</span></div>`;
  const ready = list.filter(isComplete);
  return `<div class="card small">Controlla la categoria proposta e conferma. Quando correggi una categoria, 10% se la ricorda per le volte successive.</div>
  ${ready.length ? `<button class="btn block" data-a="confirmAll" style="margin-bottom:14px">Conferma tutti quelli completi (${ready.length})</button>` : ''}
  ${list.map(t => inboxCard(t)).join('')}`;
}
function isComplete(t) {
  if (t.type === 'giroconto') return !!(t.accountId && t.toAccountId && t.accountId !== t.toAccountId);
  return !!(t.categoryId && t.accountId);
}
function inboxCard(t) {
  const sign = t.type === 'entrata' ? '+' : t.type === 'uscita' ? '−' : '';
  const cls = t.type === 'entrata' ? 'in' : t.type === 'uscita' ? 'out' : '';
  const fixedAcc = t.importAccountId || t.accountId;
  let ctl;
  if (t.type === 'giroconto') {
    const isIn = t.importDir === 'in';
    const otherId = isIn ? t.accountId : t.toAccountId;
    ctl = `<div class="small muted" style="grid-column:1/-1">${isIn ? 'Arriva su' : 'Esce da'} <b>${esc(acc(fixedAcc)?.name || '?')}</b>, ${isIn ? 'proviene da' : 'va a'}:</div>
      <select class="i" data-a="inGiroAcc" data-id="${t.id}">${accOptions(otherId, { exclude: fixedAcc, allowEmpty: true, label: '— scegli l\'altro conto —' })}</select>`;
  } else {
    ctl = `<select class="i" data-a="inCat" data-id="${t.id}">${catOptions(t.type, t.categoryId)}</select>`;
  }
  return `<div class="inbox-card">
    <div class="row between"><b>${shortDate(t.date)} · ${esc(t.type === 'giroconto' ? 'Giroconto' : (t.recurringId ? t.note : acc(t.accountId)?.name || ''))}</b><b class="${cls}">${sign}${money(t.amount)}</b></div>
    <div class="bank">${esc(t.bankText || t.note || '')}${t.suggested ? ` <span class="badge grey">${esc(t.suggested)}</span>` : ''}</div>
    <div class="ctl">${ctl}<button class="btn small" data-a="confirmOne" data-id="${t.id}" ${isComplete(t) ? '' : 'disabled'}>Conferma</button></div>
    <div class="btns acts">
      <button class="btn ghost small" data-a="inType" data-id="${t.id}" data-v="${t.type === 'giroconto' ? (t.importDir === 'in' ? 'entrata' : 'uscita') : 'giroconto'}">${t.type === 'giroconto' ? 'Non è un giroconto' : 'È un giroconto'}</button>
      <button class="btn ghost small" data-a="editTx" data-id="${t.id}">Modifica / dividi</button>
      <button class="btn danger small" data-a="delTx" data-id="${t.id}">Elimina</button>
    </div></div>`;
}

// ---------- Rendiconto ----------
function years() {
  const cur = Number(todayStr().slice(0, 4));
  // anche l'anno prossimo, per compilarne il preventivo in anticipo
  const ys = new Set([prefs().startYear, cur, cur + 1]);
  for (const t of live(S.transactions)) ys.add(Number(t.date.slice(0, 4)));
  return [...ys].filter(Boolean).sort();
}
// conti esclusi dal rendiconto (salvati su questo dispositivo; i conti nuovi sono inclusi)
function rExcluded() {
  if (!ui.rexcl) { try { ui.rexcl = new Set(JSON.parse(localStorage.getItem('10p-rexcl') || '[]')); } catch { ui.rexcl = new Set(); } }
  return ui.rexcl;
}
function rAccs() {
  const ex = rExcluded();
  const all = live(S.accounts);
  if (!all.some(a => ex.has(a.id))) return null;
  return new Set(all.filter(a => !ex.has(a.id)).map(a => a.id));
}
function accChips() {
  const ex = rExcluded();
  const list = live(S.accounts).filter(a => !a.archived || !ex.has(a.id)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const allOn = !list.some(a => ex.has(a.id));
  return `<div class="chips noprint" style="flex-wrap:wrap;margin-bottom:6px"><button class="${allOn ? 'on' : ''}" data-a="raccAll">Tutti i conti</button>${list.map(a =>
    `<button class="${ex.has(a.id) ? '' : 'on'}" data-a="racc" data-id="${a.id}">${ex.has(a.id) ? '' : '✓ '}${esc(a.name)}</button>`).join('')}</div>`;
}

function viewRendiconto() {
  const year = ui.year || Math.max(prefs().startYear, Number(todayStr().slice(0, 4)));
  ui.year = year;
  const tab = (v, l) => `<button class="${ui.rtab === v ? 'on' : ''}" data-a="rtab" data-v="${v}">${l}</button>`;
  const sel = rAccs();
  const pend = pendingTx().filter(t => t.date.startsWith(String(year)) && (!sel || sel.has(t.accountId) || sel.has(t.toAccountId))).length;
  let html = `<div class="row between noprint" style="margin-bottom:10px"><select class="i" style="width:auto" data-on="year">${years().map(y => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>
    <button class="btn small" data-a="export">Excel per l'economo</button></div>
    <p class="small muted noprint" style="margin:-4px 2px 10px">Il file contiene il rendiconto ${year} e il preventivo ${year + 1}.</p>
    ${ui.rtab !== 'prev' ? accChips() : ''}
    ${ui.rtab !== 'prev' && rAccs() ? `<div class="warn-box small noprint">Stai vedendo solo alcuni conti: anche il file Excel conterrà solo questi.${ui.rtab === 'nota' ? ' I giroconti con i conti esclusi cambiano i saldi ma non il rendiconto, quindi la verifica del patrimonio può non tornare.' : ''}</div>` : ''}
    <div class="seg noprint">${tab('rend', 'Rendiconto')}${tab('prev', 'Preventivo')}${tab('nota', 'Nota')}</div>
    ${pend ? `<div class="warn-box noprint">Ci sono <b>${pend}</b> movimenti del ${year} da confermare: non sono ancora inclusi. <button class="btn ghost small" data-a="go" data-v="inbox">Vai</button></div>` : ''}`;
  if (ui.rtab === 'prev') html += viewPreventivo(year);
  else if (ui.rtab === 'nota') html += viewNota(year);
  else html += viewRendTable(year);
  return html;
}
function viewRendTable(year) {
  const R = M.rendiconto(S, year, rAccs());
  const vs = M.voci(S).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const hasB = vs.some(v => M.budgetFor(S, year, v.id));
  const block = sec => {
    const rows = vs.filter(v => v.section === sec && (!v.archived || R.totals[v.id]));
    return `<tr><th colspan="2">${SECTIONS[sec].label}</th><th class="n">${hasB ? 'Reale' : ''}</th>${hasB ? '<th class="n">Previsto</th>' : ''}</tr>` + rows.map(v => {
      const val = R.totals[v.id] || 0, b = M.budgetFor(S, year, v.id);
      const pct = b ? Math.min(100, val / b * 100) : 0;
      return `<tr class="click" data-a="voceTx" data-id="${v.id}"><td class="code">${esc(v.code)}</td><td>${esc(v.icon || '')} ${esc(v.name)}${b ? `<div class="bar"><i class="${val > b && !SECTIONS[sec].income ? 'over' : ''}" style="width:${pct}%"></i></div>` : ''}</td><td class="n">${val ? money(val) : '<span class="muted">—</span>'}</td>${hasB ? `<td class="n muted small">${b ? money(b) : ''}</td>` : ''}</tr>`;
    }).join('');
  };
  const tot = (l, v, c) => `<tr class="tot"><td></td><td>${l}</td><td class="n ${c}">${money(v)}</td>${hasB ? '<td></td>' : ''}</tr>`;
  return `<div class="card"><h2>Rendiconto ${year} — ${esc(prefs().name)}</h2>
    <table class="r">${block('EO')}${block('ES')}${tot('Totale entrate', R.entrate, 'in')}</table></div>
    <div class="card"><table class="r">${block('UO')}${block('US')}${tot('Totale uscite', R.uscite, 'out')}</table></div>
    <p class="small muted noprint" style="margin:-4px 4px 12px">Tocca una voce per vedere i suoi movimenti.</p>
    <div class="card hero"><h2>Avanzo / disavanzo ${year}</h2><div class="big ${R.avanzo < 0 ? 'out' : 'in'}">${money(R.avanzo)}</div></div>
    <div class="btns noprint"><button class="btn sec" data-a="print">Stampa o salva in PDF</button></div>`;
}
function viewPreventivo(year) {
  const vs = M.voci(S).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const block = sec => `<tr><th colspan="2">${SECTIONS[sec].label}</th><th class="n">Preventivo</th></tr>` + vs.filter(v => v.section === sec && !v.archived).map(v =>
    `<tr><td class="code">${esc(v.code)}</td><td>${esc(v.name)}</td><td class="n"><input class="i num" inputmode="decimal" data-a="budget" data-id="${v.id}" value="${M.budgetFor(S, year, v.id) ? String(M.budgetFor(S, year, v.id)).replace('.', ',') : ''}" placeholder="0"></td></tr>`).join('');
  let te = 0, tu = 0;
  for (const v of vs) { const b = M.budgetFor(S, year, v.id); if (SECTIONS[v.section].income) te += b; else tu += b; }
  return `<div class="card small">Qui prepari quanto prevedi di incassare e spendere nel ${year}. All'economo il preventivo ${year} arriva insieme al rendiconto ${year - 1} (scegli il ${year - 1} in alto e tocca «Excel per l'economo»). Durante il ${year}, nel rendiconto, una barra confronta le spese reali con quanto previsto.</div>
    <div class="btns" style="margin-bottom:12px"><button class="btn sec small" data-a="copyBudget" data-y="${year}">Copia dal consuntivo ${year - 1}</button></div>
    <div class="card"><table class="r">${block('EO')}${block('ES')}<tr class="tot"><td></td><td>Totale entrate previste</td><td class="n">${money(te)}</td></tr></table></div>
    <div class="card"><table class="r">${block('UO')}${block('US')}<tr class="tot"><td></td><td>Totale uscite previste</td><td class="n">${money(tu)}</td></tr></table></div>
    <div class="card hero"><h2>Avanzo previsto</h2><div class="big">${money(te - tu)}</div></div>`;
}
function viewNota(year) {
  const N = M.nota(S, year, rAccs());
  const f = M.noteFor(S, year).f || {};
  const inp = (k, ph = '0') => `<input class="i num" inputmode="decimal" data-a="notaNum" data-k="${k}" value="${f[k] != null && f[k] !== '' ? String(f[k]).replace('.', ',') : ''}" placeholder="${ph}">`;
  const txt = (k, ph = '') => `<input class="i" data-a="notaTxt" data-k="${k}" value="${esc(f[k] || '')}" placeholder="${esc(ph)}">`;
  const diff = round2(N.variazione - N.avanzo);
  const okCheck = Math.abs(diff) < 1;
  return `<div class="card small">Le cifre dei conti si calcolano da sole dai movimenti. Compila solo le caselle: fondi, crediti e debiti, quote proposte e note.</div>
  <div class="card"><h2>Quadro A — situazione dei conti</h2>
    <table class="r"><tr><th></th><th class="n">31.12.${year - 1}</th><th class="n">31.12.${year}</th></tr>
    <tr><td>Saldo banca <span class="small muted">(esclusi i fondi)</span></td><td class="n">${money(N.A.banca.b)}</td><td class="n">${money(N.A.banca.c)}</td></tr>
    <tr><td>Saldo economato</td><td class="n">${money(N.A.economato.b)}</td><td class="n">${money(N.A.economato.c)}</td></tr>
    <tr><td>Saldo cassa</td><td class="n">${money(N.A.cassa.b)}</td><td class="n">${money(N.A.cassa.c)}</td></tr>
    <tr><td>Titoli e altri conti</td><td class="n">${money(N.A.altri.b)}</td><td class="n">${money(N.A.altri.c)}</td></tr>
    <tr class="tot"><td>Patrimonio liquido</td><td></td><td class="n">${money(N.liquido)}</td></tr></table></div>
  <div class="card"><h2>Quadro B — fondi</h2>
    <table class="r"><tr><th></th><th class="n">Al 31.12.${year - 1}</th><th class="n">Accumulato</th><th class="n">Sottratto</th></tr>
    <tr><td>Fondo accantonamento auto</td><td>${inp('faB')}</td><td>${inp('faC')}</td><td>${inp('faD')}</td></tr>
    <tr><td>Fondo di solidarietà</td><td>${inp('fsB')}</td><td>${inp('fsC')}</td><td>${inp('fsD')}</td></tr></table>
    <p class="small muted">Situazione attuale: auto ${money(N.fondoAuto.e)}, solidarietà ${money(N.fondoSol.e)}. Si considerano tenuti sul conto in banca.</p>
    <h2 style="margin-top:14px">Esposizione finanziaria</h2>
    <table class="r"><tr><th></th><th class="n">31.12.${year - 1}</th><th class="n">31.12.${year}</th></tr>
    <tr><td>Crediti verso terzi</td><td>${inp('crB')}</td><td>${inp('crC')}</td></tr>
    <tr><td>Altri debiti verso terzi</td><td>${inp('deB')}</td><td>${inp('deC')}</td></tr>
    <tr><td class="small muted">+ saldo carte di credito</td><td class="n small">${money(N.carteInizio)}</td><td class="n small">${money(N.carteFine)}</td></tr></table></div>
  <div class="card"><h2>Quadro C — patrimonio al 31.12.${year}</h2>
    <table class="r"><tr><td>Patrimonio liquido</td><td class="n">${money(N.liquido)}</td></tr>
    <tr><td>+ Fondi</td><td class="n">${money(N.fondoAuto.e + N.fondoSol.e)}</td></tr>
    <tr><td>+ Crediti − Debiti</td><td class="n">${money(N.crediti.c - N.debiti.c)}</td></tr>
    <tr class="tot"><td>Totale patrimonio</td><td class="n">${money(N.totale)}</td></tr></table>
    <div class="${okCheck ? 'ok-box' : 'warn-box'} small">${okCheck
      ? `✓ La variazione del patrimonio (${money(N.variazione)}) coincide con l'avanzo del rendiconto (${money(N.avanzo)}).`
      : `La variazione del patrimonio (${money(N.variazione)}) non coincide con l'avanzo del rendiconto (${money(N.avanzo)}): differenza ${money(diff)}. Di solito dipende da fondi, crediti o debiti da aggiornare, o da movimenti non ancora confermati.`}</div></div>
  <div class="card"><h2>Quadro D — natura del patrimonio</h2>
    <label class="f"><span>Somme di natura personale su conti diversi dal fondo di solidarietà</span>${inp('d49')}</label>
    <table class="r"><tr><td>Patrimonio personale</td><td class="n">${money(N.D.personale)}</td></tr><tr><td>Patrimonio della Fraternità in amministrazione</td><td class="n">${money(N.D.fraternita)}</td></tr></table></div>
  <div class="card"><h2>Quadro E — varie</h2>
    <table class="r"><tr><th>Fondo comune, quota mensile</th><th class="n">Attuale</th><th class="n">Proposta</th></tr><tr><td></td><td>${inp('fcAtt')}</td><td>${inp('fcProp')}</td></tr></table>
    <label class="f" style="margin-top:10px"><span>Quota annuale di accantonamento auto proposta per l'anno prossimo</span>${inp('accProp')}</label>
    <div class="row" style="gap:10px;align-items:flex-start"><div style="flex:1"><div class="small muted">Conto corrente 1</div>${txt('cc1Int', 'intestato a')}<div style="height:6px"></div>${txt('cc1Banca', 'presso la banca')}<div style="height:6px"></div>${txt('cc1Iban', 'IBAN')}</div>
    <div style="flex:1"><div class="small muted">Conto corrente 2</div>${txt('cc2Int', 'intestato a')}<div style="height:6px"></div>${txt('cc2Banca', 'presso la banca')}<div style="height:6px"></div>${txt('cc2Iban', 'IBAN')}</div></div>
    <label class="f" style="margin-top:12px"><span>Altre note sul consuntivo e sul preventivo</span><textarea class="i" rows="5" data-a="notaTxt" data-k="note">${esc(f.note || '')}</textarea></label></div>`;
}

// ---------- Altro ----------
function viewAltro() {
  const it = (v, i, t, s) => `<button class="item" data-a="go" data-v="${v}"><span class="ic">${i}</span><span class="tx"><div class="t">${t}</div><div class="s">${s}</div></span><span class="muted">›</span></button>`;
  const nr = live(S.recurrings).length;
  return `<div class="list">
    ${it('ricorrenti', '🔄', 'Movimenti ricorrenti', nr ? `${nr} impostati` : 'Abbonamenti, bollette, entrate fisse')}
    ${it('importa', '📥', 'Importa movimenti', 'Estratti conto, file di un\'altra app, annulla un\'importazione')}
  </div><div class="list">
    ${it('conti', '🏦', 'Conti e carte', accounts().length + ' conti')}
    ${it('categorie', '🏷️', 'Categorie', 'Le voci del rendiconto e le tue sottocategorie')}
    ${it('profilo', '👤', 'Dati personali', esc(prefs().name || 'Nome per il rendiconto'))}
    ${it('drive', '☁︎', 'Google Drive e copie di sicurezza', clientId() ? (Drive.isLinked() ? 'Collegato' : 'Da collegare') : 'Non configurato')}
  </div>
  <p class="small muted" style="text-align:center">10% · versione 1.7 · i dati restano sul tuo dispositivo e nel tuo Google Drive · <a href="privacy.html" style="color:inherit">privacy</a></p>`;
}

function viewProfilo() {
  const p = prefs();
  return `<div class="card"><form data-form="profilo">
    <label class="f"><span>Cognome e nome (compare sul rendiconto)</span><input class="i" name="name" value="${esc(p.name)}" required></label>
    <label class="f"><span>Primo anno di rendicontazione</span><input class="i" name="startYear" type="number" min="2000" max="2100" value="${p.startYear}"></label>
    <p class="small muted">I saldi iniziali dei conti si riferiscono al 1° gennaio di questo anno.</p>
    <button class="btn block">Salva</button></form></div>`;
}

// ---------- Ricorrenti ----------
function viewRicorrenti() {
  const list = live(S.recurrings).sort((a, b) => (a.paused - b.paused) || a.name.localeCompare(b.name));
  return `<div class="card small">Ogni volta che arriva la data, 10% crea il movimento. Per le spese con importo variabile (bollette) te lo fa confermare. Se importi l'estratto conto, il movimento della banca viene abbinato a quello già previsto, senza doppioni.</div>
  <button class="btn block" data-a="editRec" style="margin-bottom:14px">+ Nuovo ricorrente</button>
  ${list.length ? `<div class="list">${list.map(r => {
    const d = M.nextOccurrence(r);
    return `<div class="item" style="cursor:default"><span class="ic">${r.type === 'giroconto' ? '🔁' : cat(r.categoryId)?.icon || '🔄'}</span>
      <span class="tx" data-a="editRec" data-id="${r.id}" style="cursor:pointer"><div class="t">${esc(r.name)} ${r.paused ? '<span class="badge">in pausa</span>' : ''}</div>
      <div class="s">${r.variable ? '≈ ' : ''}${money(r.amount)} · ${esc(FREQS[r.freq]?.label || '')}${d ? ' · prossimo ' + shortDate(d) : r.paused ? '' : ' · concluso'}</div></span>
      <button class="btn sec small" data-a="togglePause" data-id="${r.id}">${r.paused ? 'Riattiva' : 'Pausa'}</button></div>`;
  }).join('')}</div>` : `<div class="card empty">Nessun ricorrente.<br><span class="small">Esempi: affitto, telefono, Netflix, stipendio.</span></div>`}`;
}

// ---------- Importa ----------
let importState = null;
function viewImporta() {
  if (!accounts().length) return `<div class="card">Prima aggiungi almeno un conto.</div>`;
  let html = `<div class="card small">
    <b>Quale file usare</b><br>
    • <b>Banco BPM</b>: dall'home banking scarica la <i>lista movimenti</i> in Excel.<br>
    • <b>American Express</b>: scarica l'estratto in <i>Excel</i> (va bene anche CSV).<br>
    • Altre banche: Excel o CSV con data, importo e descrizione.<br>
    • <b>Un'altra app di spese</b> (Excel con i fogli Spese ed Entrate): le sue categorie vengono abbinate alle voci del rendiconto.<br>
    I movimenti arrivano in <b>Da confermare</b> con la categoria già proposta. Lo stesso file importato due volte non crea doppioni.</div>
    <label class="btn block" style="text-align:center;margin-bottom:14px">Scegli il file…<input type="file" accept=".xlsx,.xlsm,.csv,.txt,.xls,.pdf" data-on="importFile" hidden></label>`;
  if (importState?.error) html += `<div class="warn-box">${esc(importState.error)}</div>`;
  if (importState?.parsed?.format === 'app') return html + viewImportApp();
  if (!importState?.parsed) html += viewImportsDone();
  if (importState?.parsed) {
    const { parsed, fileName } = importState;
    const prep = I.prepareImport(S, parsed, importState.accountId);
    importState.prep = prep;
    html += `<div class="card"><h2>${esc(fileName)}</h2>
      <p style="margin-top:0">Riconosciuto: <b>${esc(parsed.label)}</b></p>
      <label class="f"><span>Su quale conto?</span><select class="i" data-on="importAcc">${accOptions(importState.accountId)}</select></label>
      <p>${parsed.rows.length} movimenti nel file: <b>${prep.fresh.length} nuovi</b>${prep.duplicates ? `, ${prep.duplicates} già presenti (saltati)` : ''}.<br>
      <span class="small muted">Entrate ${money(prep.sumIn)} · Uscite ${money(prep.sumOut)}</span></p>
      ${prep.check ? `<div class="${prep.check.ok ? 'ok-box' : 'warn-box'} small">${esc(prep.check.text)}</div>` : `<div class="warn-box small">Questo file non riporta i totali. Dopo l'importazione confronta il saldo di <b>${esc(prep.account?.name || '')}</b> in 10% con quello dell'app della banca.</div>`}
      <button class="btn block" data-a="doImport" ${prep.fresh.length ? '' : 'disabled'}>Importa ${prep.fresh.length} movimenti</button></div>
      ${prep.fresh.length ? `<div class="section-title">Anteprima</div><div class="list">${prep.fresh.slice(0, 12).map(it => {
        const s = it.sug; const c = s.categoryId ? cat(s.categoryId) : null;
        const label = s.type === 'giroconto' ? '🔁 Giroconto' + (s.otherAccountId ? ' ' + (it.row.amount > 0 ? 'da ' : 'verso ') + (acc(s.otherAccountId)?.name || '') : '') : c ? `${c.icon || ''} ${c.name}` : '❔ da classificare';
        return `<div class="item" style="cursor:default"><span class="tx"><div class="t">${esc(label)}</div><div class="s">${shortDate(it.row.date)} · ${esc(it.row.desc)}</div></span><span class="amt ${it.row.amount > 0 ? 'in' : 'out'}">${money(it.row.amount)}</span></div>`;
      }).join('')}${prep.fresh.length > 12 ? `<div class="item muted small" style="cursor:default">… e altri ${prep.fresh.length - 12}</div>` : ''}</div>` : ''}`;
  }
  return html;
}

// importazioni già fatte: si possono annullare in blocco
function importGroups() {
  const g = {};
  for (const t of live(S.transactions)) {
    if (t.source?.kind !== 'import') continue;
    const k = (t.source.file || 'file senza nome') + '|' + (t.source.format || '');
    g[k] = g[k] || { key: k, file: t.source.file || 'file senza nome', format: t.source.format, n: 0, pending: 0, from: t.date, to: t.date };
    g[k].n++; if (t.status === 'pending') g[k].pending++;
    if (t.date < g[k].from) g[k].from = t.date; if (t.date > g[k].to) g[k].to = t.date;
  }
  return Object.values(g).sort((a, b) => b.to.localeCompare(a.to));
}
function viewImportsDone() {
  const gs = importGroups();
  if (!gs.length) return '';
  return `<div class="section-title">Importazioni fatte</div><div class="list">${gs.map(g => `<div class="item" style="cursor:default"><span class="tx"><div class="t">${esc(g.file)}</div>
    <div class="s">${g.n} movimenti${g.pending ? ` (${g.pending} da confermare)` : ''} · dal ${shortDate(g.from)} ${g.from.slice(0, 4)} al ${shortDate(g.to)} ${g.to.slice(0, 4)}</div></span>
    <button class="btn danger small" data-a="undoImport" data-k="${esc(g.key)}">Elimina</button></div>`).join('')}</div>
    <p class="small muted">«Elimina» toglie tutti i movimenti arrivati da quel file, anche quelli già confermati.</p>`;
}

function viewImportApp() {
  const { parsed, fileName } = importState;
  const prep = I.prepareAppImport(S, parsed);
  importState.prep = prep;
  const map = importState.map || (importState.map = { cats: {}, accounts: {} });
  for (const c of parsed.cats) { const k = c.dir + ':' + c.name; if (!(k in map.cats)) map.cats[k] = I.guessOldCat(S, c.dir, c.name); }
  for (const o of parsed.oldAccounts) if (!(o in map.accounts)) {
    const same = accounts().find(a => a.name.toLowerCase() === o.toLowerCase());
    map.accounts[o] = (same || accounts().find(a => a.kind === 'banca') || accounts()[0]).id;
  }
  const start = prefs().startYear;
  const before = parsed.rows.filter(r => r.date < `${start}-01-01`).length;
  const catRow = c => `<tr><td>${esc(c.name)}<div class="small muted">${c.count} · ${money(c.total)}</div></td>
    <td><select class="i" data-a="mapCat" data-k="${esc(c.dir + ':' + c.name)}">${catOptions(c.dir === 'in' ? 'entrata' : 'uscita', map.cats[c.dir + ':' + c.name])}</select></td></tr>`;
  const n = prep.fresh.length + prep.freshTr.length;
  return `<div class="card"><h2>${esc(fileName)}</h2>
    <p style="margin-top:0">Riconosciuto: <b>${esc(parsed.label)}</b>.<br>${parsed.rows.length + (parsed.transfers || []).length} movimenti: <b>${n} nuovi</b>${prep.duplicates ? `, ${prep.duplicates} già presenti (saltati)` : ''}.</p>
    ${before ? `<div class="warn-box small">${before} movimenti sono precedenti al ${start}, il tuo primo anno: entreranno nel rendiconto del loro anno ma non cambiano i saldi dei conti. Se vuoi usare 10% anche per quell'anno, cambia il primo anno in <b>Altro → Dati personali</b> e i saldi iniziali dei conti.</div>` : ''}
    <p class="small">Controlla a quale voce del rendiconto va ogni categoria della vecchia app. 10% si ricorderà queste scelte.</p></div>
    <div class="card"><h2>Conti</h2><table class="r">${parsed.oldAccounts.map(o => `<tr><td>${esc(o)}</td><td><select class="i" data-a="mapAcc" data-k="${esc(o)}">${accOptions(map.accounts[o])}</select></td></tr>`).join('')}</table></div>
    <div class="card"><h2>Categorie delle uscite</h2><table class="r">${parsed.cats.filter(c => c.dir === 'out').map(catRow).join('')}</table></div>
    <div class="card"><h2>Categorie delle entrate</h2><table class="r">${parsed.cats.filter(c => c.dir === 'in').map(catRow).join('')}</table></div>
    <label class="check"><input type="checkbox" data-on="appConfirmed" ${importState.confirmed !== false ? 'checked' : ''}><span>Registra i movimenti già confermati (altrimenti finiscono in «Da confermare»)</span></label>
    <button class="btn block" data-a="doImportApp" ${n ? '' : 'disabled'}>Importa ${n} movimenti</button>`;
}

// ---------- Conti ----------
function viewConti() {
  const p = prefs();
  const all = live(S.accounts).sort((a, b) => (a.archived - b.archived) || ((a.order ?? 0) - (b.order ?? 0)));
  return `<div class="list">${all.map(a => `<button class="item" data-a="openAcc" data-id="${a.id}"><span class="ic">${{ banca: '🏦', cassa: '💶', carta: '💳', altri: '📲', economato: '📒' }[a.kind] || '💼'}</span>
    <span class="tx"><div class="t">${esc(a.name)} ${defaultAccount()?.id === a.id ? '<span class="badge grey">predefinito</span>' : ''} ${a.archived ? '<span class="badge grey">archiviato</span>' : ''}</div><div class="s">${esc(ACCOUNT_KINDS[a.kind]?.label || '')} · saldo al 1/1/${p.startYear}: ${money(a.opening)}</div></span>
    <span class="amt">${money(M.balance(S, a.id, todayStr()))}</span></button>`).join('')}</div>
    <button class="btn block" data-a="openAcc">+ Nuovo conto o carta</button>
    <p class="small muted">Le carte di credito e i conti come PayPal o Satispay si ricaricano dal conto in banca: quegli addebiti sono <b>giroconti</b>, non spese. Le spese vere si vedono importando l'estratto della carta.</p>`;
}

// ---------- Categorie ----------
function viewCategorie() {
  const all = live(S.categories);
  const used = {};
  for (const t of live(S.transactions)) if (t.categoryId) used[t.categoryId] = (used[t.categoryId] || 0) + 1;
  const block = sec => `<div class="section-title">${SECTIONS[sec].label}</div><div class="list">${all.filter(c => c.section === sec).sort((a, b) => (a.archived - b.archived) || ((a.order ?? 0) - (b.order ?? 0))).map(c =>
    `<button class="item" data-a="editCat" data-id="${c.id}"><span class="ic">${c.icon || '🏷️'}</span><span class="tx"><div class="t">${esc(c.name)} ${c.archived ? '<span class="badge grey">archiviata</span>' : ''}</div>
    <div class="s">${used[c.id] ? used[c.id] + ' movimenti' : 'nessun movimento'}</div></span><span class="muted small">${esc(c.code || '')}</span></button>`).join('')}</div>`;
  return `<div class="card small">Sono le categorie che scegli per ogni movimento e le stesse righe del rendiconto per l'economo. Puoi aggiungerne, rinominarle, spostarle tra ordinarie e straordinarie, o archiviarle.</div>
    <button class="btn block" data-a="editCat">+ Nuova categoria</button>
    ${block('EO')}${block('ES')}${block('UO')}${block('US')}`;
}

// ---------- Drive ----------
function viewDrive() {
  const cid = clientId();
  const last = localStorage.getItem('10p-last-sync');
  let html = '';
  if (!cid) {
    html += `<div class="card"><h2>Google Drive non è ancora configurato</h2><p class="small">Chi ha pubblicato l'app deve inserire il <i>Client ID</i> di Google nel file <code>config.js</code>. In alternativa incollalo qui sotto.</p>
      <label class="f"><span>Client ID</span><input class="i" data-on="clientId" placeholder="…apps.googleusercontent.com"></label></div>`;
  } else {
    html += `<div class="card"><h2>Sincronizzazione</h2>
      <p style="margin-top:0">${Drive.isLinked() ? '✓ Collegato a Google Drive' + (ui.driveUser ? ' (' + esc(ui.driveUser) + ')' : '') : 'Non collegato in questo momento.'}<br>
      <span class="small muted">${last ? 'Ultima sincronizzazione: ' + new Date(Number(last)).toLocaleString('it-IT') : 'Mai sincronizzato su questo dispositivo.'}</span></p>
      ${ui.sync === 'err' ? `<div class="warn-box small">${esc(ui.syncMsg)}</div>` : ''}
      <div class="btns"><button class="btn" data-a="syncNow">${Drive.isLinked() ? 'Sincronizza ora' : 'Collega e sincronizza'}</button>${Drive.isLinked() ? '<button class="btn sec" data-a="driveOff">Scollega</button>' : ''}</div>
      <p class="small muted">I dati si salvano in una cartella privata dell'app nel tuo Drive: 10% non vede gli altri tuoi file. ${Drive.autoMode()
        ? "Dopo il primo collegamento la sincronizzazione è automatica: all'apertura, dopo ogni modifica e ogni 5 minuti."
        : "Google chiede di riconfermare l'accesso circa ogni ora: se l'icona ☁︎ diventa arancione, toccala."}</p></div>
      <div class="card"><h2>Copie settimanali su Drive</h2><p class="small" style="margin-top:0">Ogni settimana 10% salva una copia datata (si tengono le ultime 12).</p>
      <button class="btn sec small" data-a="listBackups">Mostra le copie</button><div id="bk"></div></div>`;
  }
  html += `<div class="card"><h2>Copia sul dispositivo</h2>
    <p class="small" style="margin-top:0">Un file con tutti i tuoi dati, da conservare dove vuoi.</p>
    <div class="btns"><button class="btn sec" data-a="exportJson">Scarica copia (.json)</button>
    <label class="btn sec">Ripristina da file…<input type="file" accept=".json,application/json" data-on="importJson" hidden></label></div></div>`;
  if (cid && localStorage.getItem('10p-client-id')) html += `<p class="small muted">Client ID personalizzato su questo dispositivo. <button class="btn ghost small" data-a="clearClientId">Rimuovi</button></p>`;
  return html;
}

// ---------- primo avvio ----------
function viewOnboarding() {
  const y = Math.max(2027, Number(todayStr().slice(0, 4)));
  const preset = [
    ['Conto corrente', 'banca', true], ['Contanti', 'cassa', true], ['Carta di credito', 'carta', false],
    ['American Express', 'carta', false], ['PayPal', 'altri', false], ['Satispay', 'altri', false], ['Titoli e investimenti', 'altri', false],
  ];
  return `<div class="top"><h1>Benvenuto in 10%</h1></div><main>
  <form data-form="onboarding">
  <div class="card"><p style="margin-top:0">Registra entrate e uscite durante l'anno: a fine anno rendiconto e nota per l'economo si compilano da soli.</p>
    <label class="f"><span>Cognome e nome (compare sul rendiconto)</span><input class="i" name="name" required autocomplete="name"></label>
    <label class="f"><span>Da quale anno inizi?</span><input class="i" name="startYear" type="number" value="${y}" min="2000" max="2100"></label></div>
  <div class="card"><h2>I tuoi conti</h2><p class="small muted" style="margin-top:0">Seleziona quelli che usi e scrivi il saldo al 1° gennaio. Potrai cambiarli dopo.</p>
    ${preset.map(([n, k, on], i) => `<div class="row" style="margin-bottom:10px"><label class="check" style="flex:1;margin:0"><input type="checkbox" name="use${i}" ${on ? 'checked' : ''}><span>${n}</span></label>
      <input class="i num" name="op${i}" inputmode="decimal" placeholder="saldo 1/1" style="width:120px"><input type="hidden" name="n${i}" value="${n}"><input type="hidden" name="k${i}" value="${k}"></div>`).join('')}
    <p class="small muted">Per le carte di credito il saldo iniziale è quanto devi ancora pagare, con il segno meno.</p></div>
  <button class="btn block">Inizia</button></form>
  <div class="card" style="margin-top:14px"><b>Usi già 10% su un altro dispositivo?</b><p class="small muted" style="margin:4px 0 10px">Non compilare il modulo qui sopra: recupera i tuoi dati da Google Drive.</p>
    ${clientId() ? `<button class="btn sec block" data-a="onbDrive">Recupera i miei dati da Google Drive</button>` : ''}
    <label class="btn ghost small" style="margin-top:6px;display:inline-block">Oppure ripristina da un file di copia…<input type="file" accept=".json" data-on="importJson" hidden></label></div>
  </main>`;
}

// ---------------- editor movimento ----------------
let ed = null;
function defaultAccount() {
  const d = byId(S.accounts, prefs().defaultAccountId);
  if (d && !d.archived) return d;
  return accounts().find(a => a.kind === 'cassa') || accounts()[0];
}
function openTxEditor(tx) {
  const isNew = !tx;
  ed = tx ? JSON.parse(JSON.stringify(tx)) : {
    id: uid(), type: 'uscita', amount: 0, date: todayStr(), accountId: defaultAccount()?.id,
    categoryId: null, toAccountId: null, note: '', status: 'ok', source: { kind: 'manual' },
  };
  ed._new = isNew;
  ed._amountText = ed.amount ? String(ed.amount).replace('.', ',') : '';
  ed._showAll = false;
  drawTxEditor();
}
function drawTxEditor() {
  const t = ed;
  const seg = (v, l) => `<button type="button" class="${t.type === v ? 'on' : ''}" data-a="edType" data-v="${v}">${l}</button>`;
  let catHtml = '';
  if (t.type !== 'giroconto') {
    const list = t._showAll ? catsFor(t.type).concat(catsFor(t.type === 'entrata' ? 'uscita' : 'entrata')) : catsFor(t.type);
    const freq = {};
    for (const x of live(S.transactions)) if (x.categoryId && x.type === t.type) freq[x.categoryId] = (freq[x.categoryId] || 0) + 1;
    const sorted = [...list].sort((a, b) => (freq[b.id] || 0) - (freq[a.id] || 0));
    const shown = t._showAll ? list : sorted.slice(0, 15);
    if (t.categoryId && !shown.find(c => c.id === t.categoryId) && cat(t.categoryId)) shown.unshift(cat(t.categoryId));
    catHtml = `<div class="cats">${shown.map(c => `<button type="button" class="${c.id === t.categoryId ? 'on' : ''}" data-a="edCat" data-id="${c.id}"><span class="e">${c.icon || '🏷️'}</span>${esc(c.name.replace(/\s*\(.*\)$/, ''))}${t._showAll && M.isIncomeCat(S, c.id) !== (t.type === 'entrata') ? '<br><span class="small muted">rimborso</span>' : ''}</button>`).join('')}
      ${t._showAll ? '' : `<button type="button" data-a="edAllCats"><span class="e">⋯</span>Tutte</button>`}</div>
      <label class="f"><span>Conto</span><select class="i" data-ed="accountId">${accOptions(t.accountId)}</select></label>`;
    if (t.type === 'entrata') catHtml += `<p class="small muted" style="margin-top:-6px">È il rimborso di una spesa? Tocca «Tutte» e scegli la categoria della spesa: verrà ridotta.</p>`;
  } else {
    catHtml = `<label class="f"><span>Da</span><select class="i" data-ed="accountId">${accOptions(t.accountId, { allowEmpty: true })}</select></label>
      <label class="f"><span>A</span><select class="i" data-ed="toAccountId">${accOptions(t.toAccountId, { allowEmpty: true })}</select></label>
      <p class="small muted" style="margin-top:-4px">Esempi: prelievo bancomat (banca → contanti), pagamento della carta di credito (banca → carta), ricarica PayPal.</p>`;
  }
  const html = `<h3>${t._new ? 'Nuovo movimento' : 'Movimento'}${t.status === 'pending' ? ' <span class="badge">da confermare</span>' : ''}</h3>
    <div class="seg">${seg('uscita', 'Uscita')}${seg('entrata', 'Entrata')}${seg('giroconto', 'Giroconto')}</div>
    <input class="amount ${t.type === 'entrata' ? 'in' : t.type === 'uscita' ? 'out' : ''}" inputmode="decimal" placeholder="0,00 €" data-ed="_amountText" value="${esc(t._amountText)}" autocomplete="off">
    ${catHtml}
    <div class="row" style="gap:10px"><label class="f" style="flex:1"><span>Data</span><input class="i" type="date" data-ed="date" value="${t.date}"></label></div>
    <label class="f"><span>Nota (facoltativa)</span><input class="i" data-ed="note" value="${esc(t.note || '')}" placeholder="es. benzina viaggio a Bologna"></label>
    ${t.bankText ? `<p class="small muted">Dall'estratto conto: ${esc(t.bankText)}</p>` : ''}
    <button class="btn block" data-a="edSave">${t.status === 'pending' ? 'Conferma' : 'Salva'}</button>
    <div class="btns" style="justify-content:space-between;margin-top:8px">
      ${!t._new && t.type !== 'giroconto' ? `<button class="btn ghost small" data-a="edSplit">Dividi in più categorie</button>` : '<span></span>'}
      ${t._new && !t.recurringId ? `<button class="btn ghost small" data-a="edRepeat">Ripeti ogni mese…</button>` : ''}
      ${!t._new ? `<button class="btn danger small" data-a="delTx" data-id="${t.id}">Elimina</button>` : ''}</div>`;
  const sheetEl = document.querySelector('.sheet');
  if (sheetEl && sheetEl.dataset.kind === 'tx') { sheetEl.innerHTML = '<div class="grab"></div>' + html; }
  else openSheet(html, s => { s.dataset.kind = 'tx'; if (t._new) setTimeout(() => s.querySelector('.amount')?.focus(), 250); });
}
function readEditor() {
  document.querySelectorAll('.sheet [data-ed]').forEach(el => { ed[el.dataset.ed] = el.value; });
  ed.amount = round2(Math.abs(parseAmount(ed._amountText)));
}
function saveEditor({ keepPending = false } = {}) {
  readEditor();
  const t = ed;
  if (!t.amount || isNaN(t.amount)) return toast("Scrivi l'importo");
  if (!t.date) return toast('Scegli la data');
  if (t.type === 'giroconto') {
    if (!t.accountId || !t.toAccountId || t.accountId === t.toAccountId) return toast('Scegli due conti diversi');
    t.categoryId = null;
  } else {
    if (!t.categoryId) return toast('Scegli la categoria');
    if (!t.accountId) return toast('Scegli il conto');
    t.toAccountId = null;
  }
  const wasPending = t.status === 'pending';
  if (!keepPending) t.status = 'ok';
  const rec = { ...t }; delete rec._new; delete rec._amountText; delete rec._showAll;
  upsert(S, 'transactions', rec);
  if (wasPending && rec.bankText && rec.status === 'ok') { I.learn(S, rec); I.applyLearned(S); }
  closeSheet();
  ui.keepScroll = true;
  commit();
  toast(t._new ? 'Movimento registrato' : 'Salvato');
}

function openSplit() {
  readEditor();
  const t = ed;
  if (!t.amount) return toast("Scrivi prima l'importo");
  const parts = [{ categoryId: t.categoryId, amount: t.amount }, { categoryId: null, amount: 0 }];
  const draw = () => {
    const rest = round2(t.amount - parts.reduce((s, p) => s + (p.amount || 0), 0));
    openSheet(`<h3>Dividi ${money(t.amount)}</h3>
      ${parts.map((p, i) => `<div class="row" style="margin-bottom:8px"><select class="i" data-sp="${i}" style="flex:1">${catOptions(t.type, p.categoryId)}</select>
        <input class="i num" inputmode="decimal" style="width:110px" data-spa="${i}" value="${p.amount ? String(p.amount).replace('.', ',') : ''}"></div>`).join('')}
      <button class="btn ghost small" data-a="spAdd">+ Aggiungi riga</button>
      <p class="${Math.abs(rest) < 0.005 ? 'muted' : 'out'}">Da assegnare: ${money(rest)}</p>
      <button class="btn block" data-a="spSave" ${Math.abs(rest) < 0.005 ? '' : 'disabled'}>Dividi</button>`, s => {
      s.querySelectorAll('[data-sp]').forEach(el => el.onchange = () => { parts[el.dataset.sp].categoryId = el.value || null; });
      s.querySelectorAll('[data-spa]').forEach(el => el.onchange = () => { parts[el.dataset.spa].amount = round2(Math.abs(parseAmount(el.value)) || 0); draw(); });
      s.querySelector('[data-a=spAdd]').onclick = () => { parts.push({ categoryId: null, amount: 0 }); draw(); };
      s.querySelector('[data-a=spSave]').onclick = () => {
        if (parts.some(p => p.amount && !p.categoryId)) return toast('Scegli la categoria di ogni riga');
        const good = parts.filter(p => p.amount > 0);
        good.forEach((p, i) => {
          const rec = { ...t, id: i === 0 ? t.id : uid(), amount: p.amount, categoryId: p.categoryId, status: 'ok', note: t.note || '', splitOf: i === 0 ? null : t.id, links: i === 0 ? (t.links || []) : [] };
          delete rec._new; delete rec._amountText; delete rec._showAll;
          upsert(S, 'transactions', rec);
        });
        closeSheet(); commit(); toast(`Diviso in ${good.length} movimenti`);
      };
    });
  };
  draw();
}

// ---------------- editor ricorrente ----------------
function openRecEditor(r, fromTx) {
  const isNew = !r;
  const base = fromTx || {};
  r = r ? { ...r } : {
    id: uid(), name: base.note || (base.categoryId ? cat(base.categoryId)?.name : '') || '', amount: base.amount || 0, type: base.type || 'uscita',
    categoryId: base.categoryId || null, accountId: base.accountId || accounts()[0]?.id, toAccountId: base.toAccountId || null,
    freq: 'month', start: base.date || todayStr(), end: '', paused: false, autoConfirm: true, variable: false, nextK: 0,
  };
  const draw = () => {
    const seg = (v, l) => `<button type="button" class="${r.type === v ? 'on' : ''}" data-rt="${v}">${l}</button>`;
    openSheet(`<h3>${isNew ? 'Nuovo ricorrente' : 'Ricorrente'}</h3>
      <div class="seg">${seg('uscita', 'Uscita')}${seg('entrata', 'Entrata')}${seg('giroconto', 'Giroconto')}</div>
      <label class="f"><span>Nome</span><input class="i" data-r="name" value="${esc(r.name)}" placeholder="es. Netflix, Telefono, Stipendio"></label>
      <label class="f"><span>Importo</span><input class="i num" inputmode="decimal" data-r="amount" value="${r.amount ? String(r.amount).replace('.', ',') : ''}"></label>
      <label class="check"><input type="checkbox" data-rc="variable" ${r.variable ? 'checked' : ''}><span>L'importo cambia ogni volta (es. bollette): chiedimi di confermarlo</span></label>
      ${r.type === 'giroconto'
        ? `<label class="f"><span>Da</span><select class="i" data-r="accountId">${accOptions(r.accountId)}</select></label><label class="f"><span>A</span><select class="i" data-r="toAccountId">${accOptions(r.toAccountId, { allowEmpty: true })}</select></label>`
        : `<label class="f"><span>Categoria</span><select class="i" data-r="categoryId">${catOptions(r.type, r.categoryId)}</select></label><label class="f"><span>Conto</span><select class="i" data-r="accountId">${accOptions(r.accountId)}</select></label>`}
      <label class="f"><span>Frequenza</span><select class="i" data-r="freq">${Object.entries(FREQS).map(([k, f]) => `<option value="${k}" ${r.freq === k ? 'selected' : ''}>${f.label}</option>`).join('')}</select></label>
      <div class="row" style="gap:10px"><label class="f" style="flex:1"><span>Prima volta</span><input class="i" type="date" data-r="start" value="${r.start}"></label>
      <label class="f" style="flex:1"><span>Fino a (facoltativo)</span><input class="i" type="date" data-r="end" value="${r.end || ''}"></label></div>
      <label class="check"><input type="checkbox" data-rc="autoConfirm" ${r.autoConfirm ? 'checked' : ''}><span>Registra senza chiedere conferma</span></label>
      <button class="btn block" data-a="recSave">Salva</button>
      ${!isNew ? `<div class="btns" style="justify-content:space-between;margin-top:8px"><button class="btn ghost small" data-a="recPause">${r.paused ? 'Riattiva' : 'Metti in pausa'}</button><button class="btn danger small" data-a="recDel">Elimina</button></div>
        <p class="small muted">Eliminando il ricorrente, i movimenti già registrati restano.</p>` : ''}`, s => {
      const read = () => {
        s.querySelectorAll('[data-r]').forEach(el => { r[el.dataset.r] = el.value; });
        s.querySelectorAll('[data-rc]').forEach(el => { r[el.dataset.rc] = el.checked; });
        r.amount = round2(Math.abs(parseAmount(r.amount)) || 0);
      };
      s.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { read(); r.type = b.dataset.rt; if (r.type !== 'giroconto') { const c = cat(r.categoryId); if (c && M.isIncomeCat(S, c.id) !== (r.type === 'entrata')) r.categoryId = null; } draw(); });
      s.querySelector('[data-a=recSave]').onclick = () => {
        read();
        if (!r.name.trim()) return toast('Dai un nome al ricorrente');
        if (!r.amount) return toast("Scrivi l'importo");
        if (r.type === 'giroconto' ? (!r.toAccountId || r.toAccountId === r.accountId) : !r.categoryId) return toast(r.type === 'giroconto' ? 'Scegli due conti diversi' : 'Scegli la categoria');
        const old = byId(S.recurrings, r.id);
        if (!old || old.start !== r.start || old.freq !== r.freq) {
          // nuovo calendario: non creare movimenti nel passato oltre a quelli già esistenti
          // da un movimento appena registrato: si parte dalla scadenza successiva
          r.nextK = fromTx ? M.firstIndexOnOrAfter(r, M.addDays(fromTx.date, 1)) : 0;
        }
        if (r.type === 'giroconto') r.categoryId = null; else r.toAccountId = null;
        upsert(S, 'recurrings', r);
        M.runRecurrings(S);
        closeSheet(); commit(); toast('Ricorrente salvato');
      };
      s.querySelector('[data-a=recPause]')?.addEventListener('click', () => { const x = byId(S.recurrings, r.id); if (x.paused) M.resumeRecurring(x); else M.pauseRecurring(x); M.runRecurrings(S); closeSheet(); commit(); toast(x.paused ? 'In pausa: non verranno creati movimenti' : 'Riattivato dalla prossima scadenza'); });
      s.querySelector('[data-a=recDel]')?.addEventListener('click', () => { if (!confirm('Eliminare questo ricorrente?')) return; remove(S, 'recurrings', r.id); closeSheet(); commit(); });
    });
  };
  draw();
}

// ---------------- editor conto ----------------
function openAccEditor(a) {
  const isNew = !a;
  a = a ? { ...a } : { id: uid(), name: '', kind: 'banca', opening: 0, order: S.accounts.length, archived: false };
  const used = !isNew && live(S.transactions).some(t => t.accountId === a.id || t.toAccountId === a.id);
  openSheet(`<h3>${isNew ? 'Nuovo conto' : esc(a.name)}</h3>
    ${!isNew ? `<div class="hero" style="margin-bottom:12px"><div class="small muted">Saldo oggi</div><div class="big">${money(M.balance(S, a.id, todayStr()))}</div>
      <button class="btn ghost small" data-a="accTx">Vedi i movimenti</button> <button class="btn ghost small" data-a="accAdjust">Correggi il saldo…</button></div>` : ''}
    <label class="f"><span>Nome</span><input class="i" data-k="name" value="${esc(a.name)}" placeholder="es. Conto BPM, Amex, Contanti"></label>
    <label class="f"><span>Tipo</span><select class="i" data-k="kind">${Object.entries(ACCOUNT_KINDS).map(([k, v]) => `<option value="${k}" ${a.kind === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
    <label class="f"><span>Saldo al 1° gennaio ${prefs().startYear}</span><input class="i num" inputmode="decimal" data-k="opening" value="${a.opening ? String(a.opening).replace('.', ',') : ''}" placeholder="0,00"></label>
    <p class="small muted" style="margin-top:-6px">Per una carta di credito: quanto dovevi ancora pagare, con il segno meno (es. −120,50).</p>
    <label class="check"><input type="checkbox" data-def ${(!isNew && defaultAccount()?.id === a.id) ? 'checked' : ''}><span>Conto predefinito: proposto quando inserisci un movimento</span></label>
    <button class="btn block" data-a="accSave">Salva</button>
    ${!isNew ? `<div class="btns" style="justify-content:flex-end;margin-top:8px"><button class="btn danger small" data-a="accDel">${used ? (a.archived ? 'Riattiva' : 'Archivia') : 'Elimina'}</button></div>` : ''}`, s => {
    const read = () => s.querySelectorAll('[data-k]').forEach(el => { a[el.dataset.k] = el.value; });
    s.querySelector('[data-a=accSave]').onclick = () => {
      read();
      if (!a.name.trim()) return toast('Scrivi il nome del conto');
      a.opening = round2(parseAmount(a.opening) || 0);
      upsert(S, 'accounts', a);
      const def = s.querySelector('[data-def]').checked;
      const p = prefs();
      if (def && p.defaultAccountId !== a.id) upsert(S, 'prefs', { ...p, defaultAccountId: a.id });
      else if (!def && p.defaultAccountId === a.id) upsert(S, 'prefs', { ...p, defaultAccountId: null });
      closeSheet(); commit();
    };
    s.querySelector('[data-a=accDel]')?.addEventListener('click', () => {
      if (used) { const x = byId(S.accounts, a.id); x.archived = !x.archived; x.updatedAt = M.now(); }
      else { if (!confirm('Eliminare il conto?')) return; remove(S, 'accounts', a.id); }
      closeSheet(); commit();
    });
    s.querySelector('[data-a=accTx]')?.addEventListener('click', () => { closeSheet(); Object.assign(ui, { view: 'movimenti', facc: a.id, fcat: null }); render(); });
    s.querySelector('[data-a=accAdjust]')?.addEventListener('click', () => {
      const cur = M.balance(S, a.id, todayStr());
      const v = prompt(`Saldo reale di ${a.name} oggi (secondo la banca o contando i contanti):`, String(cur).replace('.', ','));
      if (v == null) return;
      const real = parseAmount(v); if (isNaN(real)) return toast('Importo non valido');
      const diff = round2(real - cur); if (!diff) return toast('Il saldo è già giusto');
      const varie = live(S.categories).find(c => c.code === (diff > 0 ? 'riv' : 'var') && !c.parentId);
      upsert(S, 'transactions', { id: uid(), date: todayStr(), amount: Math.abs(diff), type: diff > 0 ? 'entrata' : 'uscita', categoryId: varie?.id || null, accountId: a.id, note: 'Correzione saldo', status: 'ok', source: { kind: 'adjust' } });
      closeSheet(); commit(); toast(`Registrata una correzione di ${money(diff)} (${diff > 0 ? 'Ricavi vari' : 'Varie'}): puoi cambiarne la categoria.`);
    });
  });
}

// ---------------- editor categoria ----------------
function openCatEditor(c) {
  const isNew = !c;
  c = c ? { ...c } : { id: uid(), name: '', icon: '', section: 'UO', code: '', parentId: null, archived: false };
  const n = live(S.transactions).filter(t => t.categoryId === c.id).length;
  openSheet(`<h3>${isNew ? 'Nuova categoria' : esc(c.name)}</h3>
    <div class="row" style="gap:10px"><label class="f" style="width:80px"><span>Icona</span><input class="i" data-k="icon" value="${esc(c.icon || '')}" maxlength="4" style="text-align:center;font-size:20px" placeholder="🏷️"></label>
    <label class="f" style="flex:1"><span>Nome</span><input class="i" data-k="name" value="${esc(c.name)}" placeholder="es. Benzina, Studio, Ospiti"></label></div>
    <label class="f"><span>Tipo</span><select class="i" data-k="section">${Object.entries(SECTIONS).map(([k, v]) => `<option value="${k}" ${c.section === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
    <label class="f"><span>Codice nel rendiconto (facoltativo)</span><input class="i" data-k="code" value="${esc(c.code || '')}" maxlength="6" placeholder="si crea da solo"></label>
    ${!isNew && n ? `<label class="f"><span>Unisci a un'altra categoria</span><select class="i" data-k="mergeInto"><option value="">— no —</option>${live(S.categories).filter(x => x.id !== c.id && !x.archived && SECTIONS[x.section].income === SECTIONS[c.section].income).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(x => `<option value="${x.id}">${esc(x.icon || '')} ${esc(x.name)}</option>`).join('')}</select></label>
      <p class="small muted" style="margin-top:-6px">Sposta i ${n} movimenti di questa categoria in quella scelta e archivia questa.</p>` : ''}
    <button class="btn block" data-a="catSave">Salva</button>
    ${!isNew ? `<div class="btns" style="justify-content:flex-end;margin-top:8px"><button class="btn danger small" data-a="catArch">${c.archived ? 'Riattiva' : (n ? 'Archivia' : 'Elimina')}</button></div>
      ${n ? '<p class="small muted">Una categoria archiviata non compare più nelle scelte; i movimenti passati restano.</p>' : ''}` : ''}`, s => {
    s.querySelector('[data-a=catSave]').onclick = () => {
      const v = {}; s.querySelectorAll('[data-k]').forEach(el => { v[el.dataset.k] = el.value; });
      if (!v.name.trim()) return toast('Scrivi il nome');
      let code = (v.code || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!code) {
        const base = v.name.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase().slice(0, 3) || 'cat';
        code = base; let i = 2;
        while (live(S.categories).some(x => x.code === code && x.id !== c.id)) code = base.slice(0, 2) + i++;
      }
      if (live(S.categories).some(x => x.code === code && x.id !== c.id)) return toast('Codice già usato da un\'altra categoria');
      if (v.mergeInto) {
        const into = byId(S.categories, v.mergeInto);
        if (!confirm(`Spostare i ${n} movimenti in «${into.name}» e archiviare «${c.name}»?`)) return;
        for (const t of live(S.transactions)) if (t.categoryId === c.id) { t.categoryId = into.id; t.updatedAt = M.now(); }
        for (const r of live(S.recurrings)) if (r.categoryId === c.id) { r.categoryId = into.id; r.updatedAt = M.now(); }
        for (const r of live(S.rules)) if (r.categoryId === c.id) { r.categoryId = into.id; r.updatedAt = M.now(); }
        c.archived = true;
      }
      const secChanged = c.section !== v.section;
      Object.assign(c, { name: v.name.trim(), icon: v.icon.trim(), section: v.section, code, parentId: null });
      // le nuove categorie vanno prima di «Altro», che resta in fondo
      if (isNew || secChanged) c.order = Math.max(0, ...live(S.categories).filter(x => x.section === v.section && x.id !== c.id && !['var', 'riv'].includes(x.code)).map(x => x.order ?? 0)) + 0.01 + Math.random() / 1000;
      upsert(S, 'categories', c); closeSheet(); commit();
    };
    s.querySelector('[data-a=catArch]')?.addEventListener('click', () => {
      const x = S.categories.find(y => y.id === c.id);
      if (!n && !x.archived) { if (!confirm('Eliminare la categoria?')) return; remove(S, 'categories', c.id); }
      else { x.archived = !x.archived; x.updatedAt = M.now(); }
      closeSheet(); commit();
    });
  });
}

// ---------------- sincronizzazione ----------------
let syncing = false;
async function sync(interactive) {
  const cid = clientId();
  if (!cid || syncing) return;
  try {
    if (!Drive.isLinked()) {
      if (!interactive) { ui.sync = localStorage.getItem('10p-drive-ok') ? 'need' : 'off'; render(); return; }
      await Drive.connect(cid, { first: !localStorage.getItem('10p-drive-ok') });
      localStorage.setItem('10p-drive-ok', '1');
      Drive.whoAmI().then(u => { if (u) { ui.driveUser = u.emailAddress; } });
    }
    syncing = true; ui.sync = 'busy'; ui.keepScroll = true; render();
    const { file, data } = await Drive.download();
    if (data && data.version) { S = M.mergeStates(S, data); M.upgradeCategories(S); }
    M.runRecurrings(S);
    await idbSet('state', S);
    await Drive.upload(file?.id, S);
    try { await Drive.weeklyBackup(S); } catch { /* la copia non è essenziale */ }
    localStorage.setItem('10p-last-sync', String(Date.now()));
    ui.sync = 'ok';
  } catch (e) {
    ui.sync = e.needAuth ? 'need' : 'err'; ui.syncMsg = e.message;
    if (e.needAuth) localStorage.setItem('10p-drive-ok', '1');
    if (interactive && !e.needAuth) toast(e.message);
  } finally {
    syncing = false; ui.keepScroll = true; render();
  }
}

// ---------------- azioni ----------------
const actions = {
  go: el => { ui.view = el.dataset.v; if (ui.view === 'movimenti') { ui.fcat = null; } if (ui.view !== 'importa') importState = null; window.scrollTo(0, 0); render(); },
  newTx: () => openTxEditor(null),
  editTx: el => { const t = byId(S.transactions, el.dataset.id); if (t) openTxEditor(t); },
  delTx: el => {
    const t = byId(S.transactions, el.dataset.id); if (!t) return;
    remove(S, 'transactions', t.id); closeSheet(); ui.keepScroll = true; commit();
    toast('Movimento eliminato', () => { t.deleted = false; t.updatedAt = M.now(); commit(); });
  },
  edType: el => { readEditor(); ed.type = el.dataset.v; if (ed.categoryId && ed.type !== 'giroconto' && M.isIncomeCat(S, ed.categoryId) !== (ed.type === 'entrata')) ed.categoryId = null; drawTxEditor(); },
  edCat: el => { readEditor(); ed.categoryId = el.dataset.id; drawTxEditor(); },
  edAllCats: () => { readEditor(); ed._showAll = true; drawTxEditor(); },
  edSave: () => saveEditor(),
  edSplit: () => openSplit(),
  edRepeat: () => { readEditor(); if (!ed.amount) return toast("Scrivi prima l'importo"); const base = { ...ed }; saveEditor(); if (byId(S.transactions, base.id)) openRecEditor(null, base); },
  month: el => { const [y, m] = ui.month.split('-').map(Number); const d = new Date(y, m - 1 + Number(el.dataset.d), 15); ui.month = `${d.getFullYear()}-${M.pad(d.getMonth() + 1)}`; render(); },
  ftype: el => { ui.ftype = el.dataset.v; render(); },
  clearCat: () => { ui.fcat = null; render(); },
  voceTx: el => { Object.assign(ui, { view: 'movimenti', fcat: el.dataset.id, fyear: ui.year, ftype: 'all', facc: '' }); window.scrollTo(0, 0); render(); },
  confirmOne: el => {
    const t = byId(S.transactions, el.dataset.id); if (!t || !isComplete(t)) return;
    t.status = 'ok'; t.updatedAt = M.now(); I.learn(S, t);
    const n = I.applyLearned(S);
    ui.keepScroll = true; commit();
    if (n) toast(`Ho proposto la stessa categoria per ${n} moviment${n === 1 ? 'o simile' : 'i simili'}`);
  },
  confirmAll: () => {
    const list = pendingTx().filter(isComplete);
    list.forEach(t => { t.status = 'ok'; t.updatedAt = M.now(); I.learn(S, t); });
    I.applyLearned(S);
    commit(); toast(`${list.length} movimenti confermati`);
  },
  inType: el => {
    const t = byId(S.transactions, el.dataset.id); if (!t) return;
    const fixed = t.importAccountId || t.accountId;
    const dir = t.importDir || (t.type === 'entrata' ? 'in' : 'out');
    if (el.dataset.v === 'giroconto') {
      t.type = 'giroconto'; t.categoryId = null;
      if (dir === 'in') { t.toAccountId = fixed; t.accountId = null; } else { t.accountId = fixed; t.toAccountId = null; }
    } else {
      t.type = el.dataset.v; t.accountId = fixed; t.toAccountId = null; t.categoryId = null;
    }
    t.importAccountId = fixed; t.importDir = dir; t.updatedAt = M.now();
    ui.keepScroll = true; commit();
  },
  racc: el => {
    const ex = rExcluded(); const id = el.dataset.id;
    if (ex.has(id)) ex.delete(id); else {
      if (live(S.accounts).filter(a => !ex.has(a.id)).length <= 1) return toast('Lascia almeno un conto selezionato');
      ex.add(id);
    }
    localStorage.setItem('10p-rexcl', JSON.stringify([...ex])); ui.keepScroll = true; render();
  },
  raccAll: () => { ui.rexcl = new Set(); localStorage.setItem('10p-rexcl', '[]'); ui.keepScroll = true; render(); },
  rtab: el => { ui.rtab = el.dataset.v; render(); },
  export: async () => {
    try {
      toast('Preparo il file Excel…');
      const hasNext = M.voci(S).some(v => M.budgetFor(S, ui.year + 1, v.id));
      const { buffer, fileName } = await exportXlsx(S, ui.year, rAccs());
      if (!hasNext) setTimeout(() => toast(`Il preventivo ${ui.year + 1} è vuoto: puoi compilarlo scegliendo il ${ui.year + 1} → Preventivo.`), 1200);
      download(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
    } catch (e) { toast('Esportazione non riuscita: ' + e.message); }
  },
  print: () => window.print(),
  copyBudget: el => {
    const y = Number(el.dataset.y); const R = M.rendiconto(S, y - 1);
    if (!Object.values(R.totals).some(Boolean)) return toast(`Nessun dato per il ${y - 1}`);
    for (const v of M.voci(S)) M.setBudget(S, y, v.id, Math.round(R.totals[v.id] || 0));
    commit(); toast('Preventivo copiato dal consuntivo');
  },
  togglePause: el => { const r = byId(S.recurrings, el.dataset.id); if (r.paused) M.resumeRecurring(r); else M.pauseRecurring(r); M.runRecurrings(S); ui.keepScroll = true; commit(); toast(r.paused ? `${r.name}: in pausa` : `${r.name}: riattivato dalla prossima scadenza`); },
  editRec: el => openRecEditor(el.dataset.id ? byId(S.recurrings, el.dataset.id) : null),
  doImport: () => {
    const prep = importState?.prep; if (!prep) return;
    const res = I.commitImport(S, prep, { format: importState.parsed.format, fileName: importState.fileName });
    importState = null;
    ui.view = 'inbox';
    commit();
    toast(`${res.created} movimenti da confermare${res.linked ? `, ${res.linked} abbinati a movimenti già presenti` : ''}`);
  },
  doImportApp: () => {
    const st = importState; if (!st?.prep) return;
    if (Object.values(st.map.accounts).some(v => !v)) return toast('Scegli il conto per ogni conto della vecchia app');
    const res = I.commitAppImport(S, st.parsed, st.prep, st.map, { confirmed: st.confirmed !== false, fileName: st.fileName });
    importState = null;
    const pend = pendingTx().length;
    ui.view = pend ? 'inbox' : 'movimenti';
    commit();
    toast(`${res.created} movimenti importati con la loro categoria`);
  },
  undoImport: el => {
    const g = importGroups().find(x => x.key === el.dataset.k); if (!g) return;
    if (!confirm(`Eliminare i ${g.n} movimenti arrivati da «${g.file}»?`)) return;
    const list = live(S.transactions).filter(t => t.source?.kind === 'import' && ((t.source.file || 'file senza nome') + '|' + (t.source.format || '')) === g.key);
    list.forEach(t => { t.deleted = true; t.updatedAt = M.now(); });
    ui.keepScroll = true; commit();
    toast(`${list.length} movimenti eliminati`, () => { list.forEach(t => { t.deleted = false; t.updatedAt = M.now(); }); commit(); });
  },
  openAcc: el => openAccEditor(el.dataset.id ? byId(S.accounts, el.dataset.id) : null),
  editCat: el => openCatEditor(el.dataset.id ? S.categories.find(c => c.id === el.dataset.id) : null),
  syncNow: () => { if (!clientId()) { ui.view = 'drive'; render(); return; } sync(true); },
  driveOff: async () => { await Drive.disconnect(); localStorage.removeItem('10p-drive-ok'); ui.sync = 'off'; render(); toast('Google Drive scollegato da questo dispositivo'); },
  listBackups: async () => {
    const box = document.getElementById('bk');
    try {
      if (!Drive.isLinked()) await Drive.connect(clientId());
      const list = await Drive.backupsList();
      box.innerHTML = list.length ? `<div class="list" style="margin-top:10px">${list.map(f => `<div class="item" style="cursor:default"><span class="tx"><div class="t">${esc(f.name.replace('backup-', '').replace('.json', ''))}</div></span><button class="btn sec small" data-a="restoreBk" data-id="${f.id}">Ripristina</button></div>`).join('')}</div>` : '<p class="small muted">Ancora nessuna copia.</p>';
    } catch (e) { box.innerHTML = `<p class="small out">${esc(e.message)}</p>`; }
  },
  restoreBk: async el => {
    if (!confirm('Ripristinare questa copia? I dati attuali verranno sostituiti (su tutti i dispositivi collegati).')) return;
    try {
      const data = await Drive.readBackup(el.dataset.id);
      replaceAll(data);
      toast('Copia ripristinata');
    } catch (e) { toast(e.message); }
  },
  exportJson: () => download(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }), `10percento-copia-${todayStr()}.json`),
  onbDrive: async () => {
    // stato vuoto con le sole categorie predefinite (stessi identificativi su tutti i dispositivi)
    S = M.emptyState(); S.categories = M.defaultCategories();
    await sync(true);
    if (ui.sync !== 'ok') { S = null; render(); if (ui.sync === 'need') toast('Accesso a Google non completato: riprova.'); return; }
    if (!live(S.prefs).length) { S = null; render(); toast('Su Google Drive non ho trovato dati di 10% per questo account.'); }
    else { ui.view = 'home'; persist(); render(); toast('Dati recuperati da Google Drive'); }
  },
  hideInstall: () => { localStorage.setItem('10p-hide-install', '1'); render(); },
  clearClientId: () => { localStorage.removeItem('10p-client-id'); render(); },
};

// Sostituzione completa (ripristino): marca come più recenti tutti i dati della copia
function replaceAll(data) {
  if (!data || !data.version || !Array.isArray(data.transactions)) throw new Error('File non valido');
  const t = M.now();
  const fresh = M.emptyState();
  for (const c of M.COLLECTIONS) {
    const incoming = (data[c] || []).map(r => ({ ...r, updatedAt: t }));
    const ids = new Set(incoming.map(r => r.id));
    const gone = (S?.[c] || []).filter(r => !ids.has(r.id)).map(r => ({ ...r, deleted: true, updatedAt: t }));
    fresh[c] = incoming.concat(gone);
  }
  S = fresh;
  persist(); render();
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

// ---------------- eventi ----------------
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return;
  const fn = actions[el.dataset.a];
  if (fn) { e.preventDefault(); fn(el); }
});

document.addEventListener('change', async e => {
  const el = e.target;
  // modifiche dirette nella pagina "Da confermare"
  if (el.dataset.a === 'inCat') { const t = byId(S.transactions, el.dataset.id); t.categoryId = el.value || null; t.updatedAt = M.now(); ui.keepScroll = true; commit(); return; }
  if (el.dataset.a === 'inGiroAcc') {
    const t = byId(S.transactions, el.dataset.id);
    if (t.importDir === 'in') t.accountId = el.value || null; else t.toAccountId = el.value || null;
    t.updatedAt = M.now(); ui.keepScroll = true; commit(); return;
  }
  if (el.dataset.a === 'mapCat') { importState.map.cats[el.dataset.k] = el.value || null; return; }
  if (el.dataset.a === 'mapAcc') { importState.map.accounts[el.dataset.k] = el.value || null; return; }
  if (el.dataset.on === 'appConfirmed') { importState.confirmed = el.checked; return; }
  if (el.dataset.a === 'budget') { M.setBudget(S, ui.year, el.dataset.id, parseAmount(el.value) || 0); ui.keepScroll = true; commit(); return; }
  if (el.dataset.a === 'notaNum' || el.dataset.a === 'notaTxt') {
    const n = M.noteFor(S, ui.year);
    const rec = { ...n, f: { ...(n.f || {}) } };
    rec.f[el.dataset.k] = el.dataset.a === 'notaNum' ? (el.value.trim() === '' ? '' : round2(parseAmount(el.value) || 0)) : el.value;
    upsert(S, 'notes', rec); ui.keepScroll = true; commit(); return;
  }
  const on = el.dataset.on;
  if (!on) return;
  if (on === 'facc') { ui.facc = el.value; render(); }
  if (on === 'year') { ui.year = Number(el.value); render(); }
  if (on === 'importAcc') { importState.accountId = el.value; render(); }
  if (on === 'clientId') { if (el.value.trim()) { localStorage.setItem('10p-client-id', el.value.trim()); render(); } }
  if (on === 'importFile') {
    const file = el.files[0]; if (!file) return;
    importState = { fileName: file.name };
    try {
      const parsed = await I.readFile(file);
      if (!parsed || !parsed.rows.length) throw new Error('Non ho trovato movimenti in questo file. Se è di una banca diversa, mandalo a chi ti ha dato l\'app.');
      importState.parsed = parsed;
      const accs = accounts();
      const pick = parsed.format === 'amex' ? accs.find(a => a.kind === 'carta' && /amex|american/i.test(a.name)) || accs.find(a => a.kind === 'carta')
        : parsed.format === 'bpm' ? accs.find(a => a.kind === 'banca' && /bpm|banco/i.test(a.name)) || accs.find(a => a.kind === 'banca') : accs.find(a => a.kind === 'banca');
      importState.accountId = (pick || accs[0]).id;
    } catch (err) { importState.error = err.message; }
    render();
  }
  if (on === 'importJson') {
    const file = el.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (S && live(S.prefs).length && !confirm('Sostituire tutti i dati attuali con quelli del file?')) return;
      replaceAll(data); toast('Dati ripristinati');
    } catch (err) { toast('File non valido: ' + err.message); }
  }
});

document.addEventListener('input', e => {
  if (e.target.dataset.on === 'fq') {
    ui.fq = e.target.value;
    clearTimeout(ui._qt);
    ui._qt = setTimeout(() => { const pos = e.target.selectionStart; ui.keepScroll = true; render(); const s = document.querySelector('[data-on=fq]'); if (s) { s.focus(); s.setSelectionRange(pos, pos); } }, 250);
  }
});

document.addEventListener('submit', e => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const fd = new FormData(form);
  if (form.dataset.form === 'onboarding') {
    const accs = [];
    for (let i = 0; i < 10; i++) {
      if (!fd.has('n' + i)) continue;
      if (fd.get('use' + i)) accs.push({ name: fd.get('n' + i), kind: fd.get('k' + i), opening: parseAmount(fd.get('op' + i)) || 0 });
    }
    if (!accs.length) accs.push({ name: 'Contanti', kind: 'cassa', opening: 0 });
    S = M.createInitialState({ name: String(fd.get('name')).trim(), startYear: Number(fd.get('startYear')) || 2027, accounts: accs });
    ui.view = 'home'; commit();
  }
  if (form.dataset.form === 'profilo') {
    const p = { ...prefs(), name: String(fd.get('name')).trim(), startYear: Number(fd.get('startYear')) || prefs().startYear };
    upsert(S, 'prefs', p); ui.view = 'altro'; commit(); toast('Salvato');
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S) {
    const n = M.runRecurrings(S);
    if (n) commit();
    if (Drive.isLinked()) sync(false);
  }
});

// ---------------- avvio ----------------
(async function start() {
  try { S = await idbGet('state'); } catch { S = null; }
  if (S) {
    // aggiunge eventuali raccolte nuove
    for (const c of M.COLLECTIONS) if (!Array.isArray(S[c])) S[c] = [];
    if (M.upgradeCategories(S)) persist();
    if (M.runRecurrings(S)) persist();
  }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  ui.sync = clientId() ? (Drive.isLinked() ? 'ok' : (localStorage.getItem('10p-drive-ok') ? 'need' : 'off')) : 'off';
  render();
  if (Drive.isLinked()) sync(false);
  // sincronizzazione periodica mentre l'app è aperta
  setInterval(() => { if (document.visibilityState === 'visible' && Drive.isLinked() && navigator.onLine !== false) sync(false); }, 5 * 60 * 1000);
  window.addEventListener('online', () => { if (Drive.isLinked()) sync(false); });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then(reg => reg.update().catch(() => {})).catch(() => {});
    // una nuova versione è stata scaricata: si usa riaprendo l'app (o subito, toccando Aggiorna)
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) toast('È disponibile una nuova versione di 10%.', () => location.reload(), 'Aggiorna', 15000);
    });
  }
})();

// per i test
window.__10p = { get state() { return S; }, M, I };
