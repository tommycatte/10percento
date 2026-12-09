// 10% — modello dei dati e calcoli (nessuna dipendenza dall'interfaccia)

export const SECTIONS = {
  EO: { label: 'Entrate ordinarie', income: true },
  ES: { label: 'Entrate straordinarie', income: true },
  UO: { label: 'Uscite ordinarie', income: false },
  US: { label: 'Uscite straordinarie', income: false },
};

export const ACCOUNT_KINDS = {
  banca: { label: 'Conto in banca', fondo: 'Banca' },
  cassa: { label: 'Contanti', fondo: 'Cassa' },
  carta: { label: 'Carta di credito', fondo: 'Carta' },
  altri: { label: 'Altro conto (PayPal, Satispay, titoli…)', fondo: 'Altri conti' },
  economato: { label: 'Economato', fondo: 'Economato' },
};

export const FREQS = {
  week: { label: 'Ogni settimana', unit: 'w', n: 1 },
  month: { label: 'Ogni mese', unit: 'm', n: 1 },
  bimonth: { label: 'Ogni 2 mesi', unit: 'm', n: 2 },
  quarter: { label: 'Ogni 3 mesi', unit: 'm', n: 3 },
  half: { label: 'Ogni 6 mesi', unit: 'm', n: 6 },
  year: { label: 'Ogni anno', unit: 'm', n: 12 },
};

// Categorie (un solo livello). Modello: le categorie della vecchia app; integrate con le voci utili del modello dell'economo.
// [sezione, codice, nome, icona, altri nomi riconosciuti]
export const DEFAULT_CATEGORIES = [
  // entrate ordinarie
  ['EO', 'rap', 'ISC', '⛪', ['sostentamento clero', 'remunerazione da attività pastorale', 'remunerazione']],
  ['EO', 'mes', 'Parrocchia', '🕯️', ['messe', 'ss. messe']],
  ['EO', 'ast', 'Università', '🎓', ['altri stipendi', 'stipendio', 'compensi', 'lavoro']],
  ['EO', 'iba', 'Interessi', '🏦', ['interessi bancari']],
  // entrate straordinarie
  ['ES', 'off', 'Offerte', '🎁', ['contributo genitori']],
  ['ES', 'apa', 'Attività pastorali', '💒', ['matrimoni', 'battesimi']],
  ['ES', 'rgr', 'Regali', '🎀', ['regali ricevuti']],
  ['ES', 'ras', 'Rimborsi CSFC', '↩️', ['rimborsi da associazione', 'rimborsi']],
  ['ES', 'riv', 'Altro', '➕', ['ricavi vari e diversi', 'varie']],
  // uscite ordinarie
  ['UO', 'cib', 'Cibo', '🍽️', ['alimentari', 'spesa', 'ristorante', 'bar']],
  ['UO', 'csc', 'Casa', '🏠', ['contributo spese casa', 'utenze']],
  ['UO', 'aff', 'Affitto', '🔑', []],
  ['UO', 'tra', 'Trasporti', '🚆', ['trasporto', 'treni', 'benzina', 'carburante']],
  ['UO', 'aut', 'Auto e scooter', '🛵', ['automobile assicurazione', 'automobile manutenzione', 'assicurazione', 'manutenzione']],
  ['UO', 'atp', 'Pastorale', '✝️', ['attività pastorale', 'attività pastorale (compr. benzina e viaggi)']],
  ['UO', 'rit', 'Viaggi di comunità', '🙏', ['ritiri e incontri', 'ritiri e incontri (comp. benzina)', 'esercizi spirituali']],
  ['UO', 'vva', 'Viaggi e vacanze', '🧳', ['viaggi e vacanze personali', 'viaggi e vacanze personali (comp. benzina)', 'vacanze']],
  ['UO', 'tel', 'Telefono', '📱', ['telefono personale']],
  ['UO', 'abo', 'Abbonamenti', '📺', []],
  ['UO', 'ind', 'Tempo libero', '🎭', ['intrattenimenti e divertimenti', 'svago']],
  ['UO', 'spo', 'Attività fisica', '🏃', ['sport', 'palestra']],
  ['UO', 'glr', 'Libri e riviste', '📚', ['giornali - libri - riviste', 'libri', 'giornali']],
  ['UO', 'for', 'Formazione', '🎓', ['corsi', 'studio']],
  ['UO', 'abb', 'Abbigliamento', '👔', ['vestiti']],
  ['UO', 'cur', 'Cura personale', '💇', ['igiene', 'barbiere']],
  ['UO', 'spm', 'Salute', '💊', ['spese mediche', 'farmacia']],
  ['UO', 'reg', 'Regali', '🎁', ['regalie']],
  ['UO', 'cav', 'Beneficenza', '❤️', ['carità varie', 'carità']],
  ['UO', 'cam', 'Comunità di amicizia', '🤝', []],
  ['UO', 'con', 'Contributo CSFC', '🏛️', ['contributo associazione csfc', 'contributo associazione']],
  ['UO', 'ocf', 'Offerte Casa Formazione', '🏫', []],
  ['UO', 'pre', 'Previdenza', '🛡️', ['previdenza (pensione, infortuni, malattia)', 'pensione']],
  ['UO', 'tax', 'Tasse', '🧾', ['imposte']],
  ['UO', 'var', 'Altro', '🧺', ['varie']],
  // uscite straordinarie
  ['US', 'alt', 'Spese straordinarie', '📦', ['altro (straordinario)']],
];

export const COLLECTIONS = ['accounts', 'categories', 'transactions', 'recurrings', 'rules', 'budgets', 'notes', 'prefs'];

// ---------- utilità ----------
export function uid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
export function now() { return Date.now(); }
export function pad(n) { return String(n).padStart(2, '0'); }
export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function round2(x) { return Math.round((x + Number.EPSILON) * 100) / 100; }
export function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
export function parseAmount(s) {
  if (typeof s === 'number') return s;
  if (s == null) return NaN;
  let t = String(s).trim().replace(/\s|€|EUR/gi, '');
  if (!t) return NaN;
  const neg = /^-/.test(t) || /^\(.*\)$/.test(t);
  t = t.replace(/[()+-]/g, '');
  if (t.includes(',') && t.includes('.')) {
    // il separatore decimale è l'ultimo dei due
    if (t.lastIndexOf(',') > t.lastIndexOf('.')) t = t.replace(/\./g, '').replace(',', '.');
    else t = t.replace(/,/g, '');
  } else if (t.includes(',')) {
    t = t.replace(',', '.');
  } else if ((t.match(/\./g) || []).length > 1) {
    t = t.replace(/\./g, '');
  }
  const v = parseFloat(t);
  return isNaN(v) ? NaN : (neg ? -v : v);
}
export function addMonthsClamped(dateStr, months) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const total = (m - 1) + months;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const last = new Date(ny, nm + 1, 0).getDate();
  return `${ny}-${pad(nm + 1)}-${pad(Math.min(d, last))}`;
}
export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}
export function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

// ---------- stato ----------
export function emptyState() {
  const s = { version: 1 };
  for (const c of COLLECTIONS) s[c] = [];
  return s;
}

export function defaultCategories() {
  return DEFAULT_CATEGORIES.map(([section, code, name, icon, aliases], i) => ({
    id: 'cat-' + code, code, name, section, icon, aliases, parentId: null, order: i, archived: false, updatedAt: 1,
  }));
}

export const CATS_VERSION = 3;
// Vecchie categorie che confluiscono in una nuova (codice vecchio → codice nuovo)
const MERGED = { aus: 'aut', man: 'aut' };
// Sottocategorie della versione 1.2 → categoria unica
const V12 = {
  'out-cibo': 'cib', 'out-casa': 'csc', 'out-affitto': 'aff', 'out-trasporti': 'tra', 'out-pastorale': 'atp', 'out-viaggi': 'vva',
  'out-viaggi-comunita': 'rit', 'out-veicoli-ass': 'aut', 'out-veicoli-man': 'aut', 'out-telefono': 'tel', 'out-abbonamenti': 'abo',
  'out-tempo-libero': 'ind', 'out-attivita-fisica': 'spo', 'out-libri': 'glr', 'out-formazione': 'for', 'out-abbigliamento': 'abb',
  'out-cura': 'cur', 'out-salute': 'spm', 'out-regali': 'reg', 'out-beneficenza': 'cav', 'out-comunita-amicizia': 'cam',
  'out-contributo-csfc': 'con', 'out-casa-formazione': 'ocf', 'out-tasse': 'tax', 'out-previdenza': 'pre', 'out-altro': 'var',
  'out-straordinarie': 'alt', 'in-isc': 'rap', 'in-parrocchia': 'mes', 'in-universita': 'ast', 'in-attivita-pastorali': 'apa',
  'in-offerte': 'off', 'in-regali': 'rgr', 'in-rimborsi-csfc': 'ras', 'in-interessi': 'iba', 'in-altro': 'riv',
};

// Passa i dati delle versioni precedenti alle categorie a un solo livello (una volta sola per dispositivo; il risultato è uguale ovunque)
export function upgradeCategories(state) {
  const p = live(state.prefs)[0];
  if (!p || (p.catsVersion || 0) >= CATS_VERSION) {
    // aggiunge comunque le categorie predefinite mancanti (dati arrivati da un altro dispositivo)
    let ch = false;
    for (const c of defaultCategories()) if (!state.categories.find(x => x.id === c.id)) { state.categories.push(c); ch = true; }
    return ch;
  }
  const t0 = now();
  const defs = defaultCategories();
  for (const d of defs) {
    const ex = state.categories.find(x => x.id === d.id);
    if (!ex) state.categories.push({ ...d, updatedAt: t0 });
    else Object.assign(ex, { name: d.name, icon: d.icon, section: d.section, order: d.order, aliases: d.aliases, parentId: null, deleted: false, archived: false, updatedAt: t0 });
  }
  const target = id => {
    if (!id) return id;
    if (id.startsWith('cc-')) return 'cat-' + (V12[id.slice(3)] || 'var');
    const code = id.startsWith('cat-') ? id.slice(4) : null;
    if (code && MERGED[code]) return 'cat-' + MERGED[code];
    return id;
  };
  const norm = x => String(x || '').trim().toLowerCase();
  const all = live(state.categories);
  for (const t of state.transactions) {
    let id = target(t.categoryId);
    // movimenti della vecchia app: tornano alla loro categoria originale
    if (t.oldCategory && t.type !== 'giroconto') {
      const inc = t.type === 'entrata';
      const same = defs.find(d => SECTIONS[d.section].income === inc && (norm(d.name) === norm(t.oldCategory) || d.aliases.includes(norm(t.oldCategory))));
      if (same) id = same.id;
    }
    if (id !== t.categoryId) { t.categoryId = id; t.updatedAt = t0; }
  }
  for (const coll of ['recurrings', 'rules']) for (const r of state[coll]) { const id = target(r.categoryId); if (id !== r.categoryId) { r.categoryId = id; r.updatedAt = t0; } }
  for (const b of state.budgets) { const id = target(b.categoryId); if (id !== b.categoryId) { b.deleted = true; b.updatedAt = t0; } }
  // via le sottocategorie della 1.2 e le categorie confluite
  for (const c of state.categories) {
    if (c.id.startsWith('cc-') || (c.id.startsWith('cat-') && MERGED[c.id.slice(4)])) { if (!c.deleted) { c.deleted = true; c.updatedAt = t0; } }
    else if (c.parentId) { c.parentId = null; c.updatedAt = t0; }
  }
  p.catsVersion = CATS_VERSION; p.updatedAt = t0;
  return true;
}

export function pickable(state) {
  return live(state.categories).filter(c => !c.archived);
}

export function createInitialState({ name = '', startYear = 2027, accounts = [] } = {}) {
  const s = emptyState();
  s.categories = defaultCategories();
  s.prefs = [{ id: 'prefs', name, startYear, catsVersion: CATS_VERSION, updatedAt: now() }];
  s.accounts = accounts.map((a, i) => ({
    id: uid(), name: a.name, kind: a.kind, opening: round2(a.opening || 0),
    format: a.format || null, order: i, archived: false, updatedAt: now(),
  }));
  return s;
}

export function live(arr) { return arr.filter(x => !x.deleted); }
export function prefs(s) { return live(s.prefs)[0] || { id: 'prefs', name: '', startYear: new Date().getFullYear() }; }
export function byId(arr, id) { return arr.find(x => x.id === id && !x.deleted); }

export function upsert(state, coll, rec) {
  rec.updatedAt = now();
  const arr = state[coll];
  const i = arr.findIndex(x => x.id === rec.id);
  if (i >= 0) arr[i] = rec; else arr.push(rec);
  return rec;
}
export function remove(state, coll, id) {
  const r = state[coll].find(x => x.id === id);
  if (r) { r.deleted = true; r.updatedAt = now(); }
  return r;
}

// Unione di due copie (telefono / computer / Drive): per ogni elemento vince la modifica più recente
export function mergeStates(a, b) {
  const out = emptyState();
  out.version = Math.max(a.version || 1, b.version || 1);
  for (const c of COLLECTIONS) {
    const map = new Map();
    for (const r of (a[c] || [])) map.set(r.id, r);
    for (const r of (b[c] || [])) {
      const ex = map.get(r.id);
      if (!ex || (r.updatedAt || 0) > (ex.updatedAt || 0)) map.set(r.id, r);
    }
    out[c] = [...map.values()];
  }
  return out;
}

// ---------- categorie ----------
export function voci(state) {
  return live(state.categories).filter(c => !c.parentId);
}
export function voceOf(state, catId) {
  let c = byId(state.categories, catId) || state.categories.find(x => x.id === catId);
  if (c && c.parentId) c = state.categories.find(x => x.id === c.parentId) || c;
  return c;
}
export function isIncomeCat(state, catId) {
  const v = voceOf(state, catId);
  return v ? SECTIONS[v.section].income : false;
}
export function catLabel(state, catId) {
  const c = state.categories.find(x => x.id === catId);
  return c ? c.name : 'Senza categoria';
}

// ---------- saldi ----------
export function txEffect(tx, accountId) {
  if (tx.deleted || tx.status !== 'ok') return 0;
  if (tx.type === 'giroconto') {
    let e = 0;
    if (tx.accountId === accountId) e -= tx.amount;
    if (tx.toAccountId === accountId) e += tx.amount;
    return e;
  }
  if (tx.accountId !== accountId) return 0;
  return tx.type === 'entrata' ? tx.amount : -tx.amount;
}

export function balance(state, accountId, untilDate /* incluso */) {
  const a = state.accounts.find(x => x.id === accountId);
  if (!a) return 0;
  let b = a.opening || 0;
  // il saldo iniziale è al 1° gennaio del primo anno: i movimenti precedenti non lo modificano
  const from = `${prefs(state).startYear}-01-01`;
  for (const tx of state.transactions) {
    if (untilDate && tx.date > untilDate) continue;
    if (tx.date < from) continue;
    b += txEffect(tx, accountId);
  }
  return round2(b);
}

// Importo di un movimento ai fini del rendiconto, con il segno della voce
export function rendicontoAmount(state, tx) {
  if (tx.deleted || tx.status !== 'ok' || tx.type === 'giroconto' || !tx.categoryId) return 0;
  const income = isIncomeCat(state, tx.categoryId);
  const sign = income ? (tx.type === 'entrata' ? 1 : -1) : (tx.type === 'uscita' ? 1 : -1);
  return sign * tx.amount;
}

// accs: insieme dei conti da considerare (null = tutti)
export function rendiconto(state, year, accs = null) {
  const totals = {};
  for (const v of voci(state)) totals[v.id] = 0;
  const y = String(year);
  for (const tx of state.transactions) {
    if (!tx.date || tx.date.slice(0, 4) !== y) continue;
    if (accs && !accs.has(tx.accountId)) continue;
    const amt = rendicontoAmount(state, tx);
    if (!amt) continue;
    const v = voceOf(state, tx.categoryId);
    if (!v) continue;
    totals[v.id] = round2((totals[v.id] || 0) + amt);
  }
  let entrate = 0, uscite = 0;
  for (const v of voci(state)) {
    if (SECTIONS[v.section].income) entrate += totals[v.id] || 0; else uscite += totals[v.id] || 0;
  }
  return { totals, entrate: round2(entrate), uscite: round2(uscite), avanzo: round2(entrate - uscite) };
}

export function budgetFor(state, year, voceId) {
  const r = live(state.budgets).find(b => b.year === Number(year) && b.categoryId === voceId);
  return r ? r.amount : 0;
}
export function setBudget(state, year, voceId, amount) {
  const id = `${year}-${voceId}`;
  upsert(state, 'budgets', { id, year: Number(year), categoryId: voceId, amount: round2(amount || 0) });
}

// Saldi per "fondo" (Banca, Cassa, Economato, Altri conti, Carta) a una data
export function fondi(state, untilDate, accs = null) {
  const out = { Banca: 0, Cassa: 0, Economato: 0, 'Altri conti': 0, Carta: 0 };
  for (const a of live(state.accounts)) {
    if (accs && !accs.has(a.id)) continue;
    const f = ACCOUNT_KINDS[a.kind]?.fondo || 'Altri conti';
    out[f] = round2(out[f] + balance(state, a.id, untilDate));
  }
  return out;
}

export function noteFor(state, year) {
  const r = live(state.notes).find(n => n.year === Number(year));
  return r || { id: 'nota-' + year, year: Number(year), f: {} };
}

// Calcolo della Nota al rendiconto (stessa logica del foglio Excel, corretta)
export function nota(state, year, accs = null) {
  const n = noteFor(state, year).f || {};
  const num = k => Number(n[k]) || 0;
  const start = fondi(state, `${year - 1}-12-31`, accs);
  const end = fondi(state, `${year}-12-31`, accs);
  const fondoAuto = { b: num('faB'), c: num('faC'), d: num('faD') };
  const fondoSol = { b: num('fsB'), c: num('fsC'), d: num('fsD') };
  fondoAuto.e = round2(fondoAuto.b + fondoAuto.c - fondoAuto.d);
  fondoSol.e = round2(fondoSol.b + fondoSol.c - fondoSol.d);
  // i fondi sono tenuti sul conto in banca: il saldo banca del quadro A li esclude
  const A = {
    banca: { b: round2(start.Banca - fondoAuto.b - fondoSol.b), c: round2(end.Banca - fondoAuto.e - fondoSol.e) },
    economato: { b: start.Economato, c: end.Economato },
    cassa: { b: start.Cassa, c: end.Cassa },
    altri: { b: start['Altri conti'], c: end['Altri conti'] },
  };
  const crediti = { b: num('crB'), c: num('crC') };
  const debiti = { b: round2(num('deB') - start.Carta), c: round2(num('deC') - end.Carta) };
  const liquido = round2(A.banca.c + A.economato.c + A.cassa.c + A.altri.c);
  const totale = round2(liquido + fondoAuto.e + fondoSol.e + crediti.c - debiti.c);
  const iniziale = round2(A.banca.b + A.economato.b + A.cassa.b + A.altri.b + fondoAuto.b + fondoSol.b + crediti.b - debiti.b);
  const r = rendiconto(state, year, accs);
  const personaliAltri = num('d49');
  return {
    A, fondoAuto, fondoSol, crediti, debiti, liquido, totale, iniziale,
    variazione: round2(totale - iniziale), avanzo: r.avanzo,
    carteInizio: round2(-start.Carta), carteFine: round2(-end.Carta),
    D: {
      personale: round2(fondoSol.e + personaliAltri), solidarieta: fondoSol.e, personaliAltri,
      fraternita: round2(totale - fondoSol.e - personaliAltri),
      liquidoNetto: round2(liquido - personaliAltri), auto: fondoAuto.e, creditiDebiti: round2(crediti.c - debiti.c),
    },
  };
}

// ---------- ricorrenti ----------
export function occurrence(rec, k) {
  const f = FREQS[rec.freq] || FREQS.month;
  if (f.unit === 'w') return addDays(rec.start, 7 * f.n * k);
  return addMonthsClamped(rec.start, f.n * k);
}
export function firstIndexOnOrAfter(rec, date) {
  let k = 0;
  // stima e poi aggiusta
  const f = FREQS[rec.freq] || FREQS.month;
  if (date > rec.start) {
    const days = daysBetween(rec.start, date);
    k = Math.max(0, Math.floor(f.unit === 'w' ? days / (7 * f.n) : days / (30.44 * f.n)) - 2);
  }
  while (occurrence(rec, k) < date) k++;
  return k;
}
export function nextOccurrence(rec) {
  if (rec.paused || rec.deleted) return null;
  const d = occurrence(rec, rec.nextK || 0);
  if (rec.end && d > rec.end) return null;
  return d;
}

// Crea i movimenti ricorrenti maturati fino a oggi. Id deterministici: due dispositivi non creano doppioni.
export function runRecurrings(state, today = todayStr()) {
  let created = 0;
  for (const r of live(state.recurrings)) {
    if (r.paused) continue;
    let k = r.nextK || 0;
    let guard = 0;
    while (guard++ < 400) {
      const d = occurrence(r, k);
      if (d > today || (r.end && d > r.end)) break;
      const id = `rec-${r.id}-${d}`;
      if (!state.transactions.find(t => t.id === id)) {
        upsert(state, 'transactions', {
          id, date: d, amount: r.amount, type: r.type, categoryId: r.type === 'giroconto' ? null : r.categoryId,
          accountId: r.accountId, toAccountId: r.toAccountId || null, note: r.name,
          status: r.autoConfirm && !r.variable ? 'ok' : 'pending', source: { kind: 'recurring' }, recurringId: r.id,
        });
        created++;
      }
      k++;
    }
    if (k !== (r.nextK || 0)) { r.nextK = k; r.updatedAt = now(); }
  }
  return created;
}

export function pauseRecurring(r) { r.paused = true; r.pausedAt = todayStr(); r.updatedAt = now(); }
export function resumeRecurring(r, today = todayStr()) {
  r.paused = false; r.pausedAt = null;
  r.nextK = Math.max(r.nextK || 0, firstIndexOnOrAfter(r, today));
  r.updatedAt = now();
}
