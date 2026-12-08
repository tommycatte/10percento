// 10% — lettura degli estratti conto e proposta delle categorie
import { SECTIONS, parseAmount, hash, round2, live, byId, uid, upsert, daysBetween, pad, now } from './model.js';

// ---------- CSV robusto (virgolette, a capo dentro le celle, ; o ,) ----------
export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ''));
}

function cellText(v) {
  if (v == null) return '';
  if (v instanceof Date) return `${pad(v.getDate())}/${pad(v.getMonth() + 1)}/${v.getFullYear()}`;
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(t => t.text).join('');
    if (v.text) return String(v.text);
    if ('result' in v) return cellText(v.result);
  }
  return String(v);
}

// Legge un file Excel con ExcelJS e restituisce i fogli come tabelle di valori
export async function readXlsx(arrayBuffer) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);
  const sheets = [];
  wb.eachSheet(ws => {
    const rows = [];
    ws.eachRow({ includeEmpty: false }, r => {
      const vals = r.values.slice(1).map(v => (v && typeof v === 'object' && !(v instanceof Date)) ? (('result' in v) ? v.result : cellText(v)) : v);
      rows.push(vals);
    });
    sheets.push({ name: ws.name, rows });
  });
  return sheets;
}

let excelPromise = null;
export function loadExcelJS() {
  if (globalThis.ExcelJS) return Promise.resolve(globalThis.ExcelJS);
  if (!excelPromise) {
    excelPromise = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'vendor/exceljs.min.js';
      s.onload = () => res(globalThis.ExcelJS);
      s.onerror = () => rej(new Error('Impossibile caricare il modulo Excel'));
      document.head.appendChild(s);
    });
  }
  return excelPromise;
}

// ---------- date ----------
function toISO(v, order /* 'dmy' | 'mdy' */) {
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) { // numero seriale Excel
    const d = new Date(Math.round((v - 25569) * 86400000));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
  if (!m) return null;
  let [a, b, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 100) y += 2000;
  let d, mo;
  if (order === 'mdy') { mo = a; d = b; } else { d = a; mo = b; }
  if (mo > 12 && d <= 12) [d, mo] = [mo, d];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function findHeader(rows, required) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const r = rows[i].map(c => norm(cellText(c)));
    if (required.every(req => r.some(c => c === req || c.startsWith(req)))) return i;
  }
  return -1;
}
function col(header, name) {
  const h = header.map(c => norm(cellText(c)));
  let i = h.findIndex(c => c === name);
  if (i < 0) i = h.findIndex(c => c.startsWith(name));
  return i;
}

// ---------- formati riconosciuti ----------
// Restituisce { format, label, rows:[{date, amount (+ entra / − esce), desc, details, ref}], totals? }
export function detectAndParse(sheets, fileName = '') {
  // American Express (Excel o CSV)
  for (const sh of sheets) {
    const hi = findHeader(sh.rows, ['data', 'descrizione', 'importo', 'dettagli completi']);
    if (hi >= 0) {
      const H = sh.rows[hi];
      const ci = { d: col(H, 'data'), desc: col(H, 'descrizione'), amt: col(H, 'importo'), det: col(H, 'dettagli completi'), ref: col(H, 'riferimento') };
      const rows = [];
      for (const r of sh.rows.slice(hi + 1)) {
        const date = toISO(r[ci.d], 'mdy');
        const a = parseAmount(r[ci.amt]);
        if (!date || isNaN(a)) continue;
        rows.push({
          date, amount: round2(-a), // Amex: spese positive → per il conto sono uscite
          desc: cellText(r[ci.desc]).replace(/\s{2,}/g, '  ').trim(),
          details: cellText(r[ci.det]).trim(),
          ref: ci.ref >= 0 ? cellText(r[ci.ref]).replace(/'/g, '').trim() : '',
        });
      }
      let totals = null;
      const sum = sheets.find(s => /riepilogo/i.test(s.name));
      if (sum) {
        const get = lbl => { const row = sum.rows.find(r => norm(cellText(r[0])).startsWith(lbl)); return row ? parseAmount(row[1]) : null; };
        totals = { addebiti: get('addebiti'), crediti: get('pagamenti e crediti') };
      }
      const title = hi > 0 ? cellText(sh.rows[0]?.[1] || '') : '';
      return { format: 'amex', label: 'American Express' + (title ? ' — ' + title.replace(/^.*\/\s*/, '') : ''), rows, totals };
    }
  }
  // Banco BPM — lista movimenti
  for (const sh of sheets) {
    const hi = findHeader(sh.rows, ['data contabile', 'importo', 'causale']);
    if (hi >= 0) {
      const H = sh.rows[hi];
      const ci = { d: col(H, 'data contabile'), v: col(H, 'data valuta'), amt: col(H, 'importo'), desc: col(H, 'causale') };
      const rows = [];
      for (const r of sh.rows.slice(hi + 1)) {
        const date = toISO(r[ci.d], 'dmy');
        const a = parseAmount(r[ci.amt]);
        if (!date || isNaN(a)) continue;
        const desc = cellText(r[ci.desc]).replace(/\s{2,}/g, ' ').trim();
        rows.push({ date, amount: round2(a), desc, details: '', ref: '' });
      }
      return { format: 'bpm', label: 'Banco BPM — lista movimenti', rows, totals: null };
    }
  }
  // Esportazione di un'app di spese (fogli Spese / Entrate / Bonifici con colonna Categoria)
  const appSheets = sheets.filter(sh => findHeader(sh.rows, ['data e ora', 'categoria', 'conto', 'importo in valuta del conto']) >= 0);
  if (appSheets.length) {
    const rows = [], transfers = [], cats = {}, olds = new Set();
    for (const sh of sheets) {
      const isTr = /bonific|trasfer/i.test(sh.name);
      const hi = isTr ? findHeader(sh.rows, ['data e ora', 'in uscita', 'in entrata']) : findHeader(sh.rows, ['data e ora', 'categoria', 'conto']);
      if (hi < 0) continue;
      const H = sh.rows[hi];
      if (isTr) {
        const ci = { d: col(H, 'data e ora'), from: col(H, 'in uscita'), to: col(H, 'in entrata'), amt: col(H, 'importo nella valuta in uscita'), com: col(H, 'commento') };
        for (const r of sh.rows.slice(hi + 1)) {
          const date = toISO(r[ci.d], 'dmy'); const a = parseAmount(r[ci.amt]);
          if (!date || isNaN(a) || !a) continue;
          const from = cellText(r[ci.from]).trim(), to = cellText(r[ci.to]).trim();
          olds.add(from); olds.add(to);
          transfers.push({ date, amount: round2(Math.abs(a)), from, to, comment: ci.com >= 0 ? cellText(r[ci.com]).trim() : '' });
        }
        continue;
      }
      const dir = /entrat|incom|redd/i.test(sh.name) ? 'in' : 'out';
      const ci = { d: col(H, 'data e ora'), cat: col(H, 'categoria'), acc: col(H, 'conto'), amt: col(H, 'importo in valuta del conto'), com: col(H, 'commento') };
      for (const r of sh.rows.slice(hi + 1)) {
        const date = toISO(r[ci.d], 'dmy'); const a = parseAmount(r[ci.amt]);
        if (!date || isNaN(a) || !a) continue;
        const cat = cellText(r[ci.cat]).trim() || 'Senza categoria';
        const oldAcc = cellText(r[ci.acc]).trim();
        olds.add(oldAcc);
        const key = dir + ':' + cat;
        cats[key] = cats[key] || { dir, name: cat, count: 0, total: 0 };
        cats[key].count++; cats[key].total = round2(cats[key].total + Math.abs(a));
        rows.push({ date, amount: round2(dir === 'in' ? Math.abs(a) : -Math.abs(a)), desc: ci.com >= 0 ? cellText(r[ci.com]).trim() : '', oldCat: cat, oldAcc, dir });
      }
    }
    return { format: 'app', label: 'Esportazione di un\'app di spese (con categorie)', rows, transfers, cats: Object.values(cats).sort((x, y) => y.count - x.count), oldAccounts: [...olds].filter(Boolean), totals: null };
  }
  // Formato generico: Data + Importo (oppure Entrate/Uscite) + Descrizione
  for (const sh of sheets) {
    const hi = findHeader(sh.rows, ['data']);
    if (hi < 0) continue;
    const H = sh.rows[hi];
    const d = col(H, 'data');
    let amt = col(H, 'importo'); if (amt < 0) amt = col(H, 'amount');
    const inn = col(H, 'entrate'), out = col(H, 'uscite');
    let desc = col(H, 'descrizione'); if (desc < 0) desc = col(H, 'causale'); if (desc < 0) desc = col(H, 'dettaglio');
    if (d < 0 || (amt < 0 && (inn < 0 || out < 0))) continue;
    const rows = [];
    for (const r of sh.rows.slice(hi + 1)) {
      const date = toISO(r[d], 'dmy');
      let a = amt >= 0 ? parseAmount(r[amt]) : (parseAmount(r[inn]) || 0) - Math.abs(parseAmount(r[out]) || 0);
      if (!date || isNaN(a)) continue;
      rows.push({ date, amount: round2(a), desc: desc >= 0 ? cellText(r[desc]).trim() : '', details: '', ref: '' });
    }
    if (rows.length) return { format: 'generic', label: 'Formato generico (' + (fileName || 'file') + ')', rows, totals: null };
  }
  return null;
}

export async function readFile(file) {
  const name = file.name || '';
  if (/\.csv$|\.txt$/i.test(name)) return detectAndParse([{ name: 'csv', rows: parseCSV(await file.text()) }], name);
  if (/\.xlsx$|\.xlsm$/i.test(name)) return detectAndParse(await readXlsx(await file.arrayBuffer()), name);
  if (/\.xls$/i.test(name)) throw new Error('Il vecchio formato .xls non è supportato: scarica il file in .xlsx oppure in CSV.');
  if (/\.pdf$/i.test(name)) throw new Error('I PDF non sono ancora supportati in questa versione: scarica il file in Excel o CSV.');
  throw new Error('Formato non riconosciuto. Usa un file Excel (.xlsx) o CSV.');
}

// ---------- chiave del negozio / causale (per imparare le categorie) ----------
const PREFIXES = [
  /^pagamento con carta - /, /^spesa pagobancomat - /, /^pagamento internet - /, /^pagamento pos /,
  /^addebito diretto sdd - sdd core: \S+ /, /^sdd core: \S+ /, /^carta\s?\*+\s?\d+\s*/, /^mc digit-?/, /^mastercard-?/, /^-?\d{1,2}:\d{2}-/,
  /^bon\.da /, /^vs\.disp\. rif\. \S+ favore /, /^paypal \*/, /^sumup\s?\*/, /^market pay\s?\*/, /^www\./,
];
export function merchantKey(desc) {
  let s = norm(desc).replace(/[{}`]/g, '');
  for (let pass = 0; pass < 4; pass++) for (const p of PREFIXES) s = s.replace(p, '');
  s = s.replace(/-?\d{1,2}:\d{2}-/g, ' ').replace(/[^a-zà-ú ]/g, ' ').replace(/\s+/g, ' ').trim();
  const stop = new Set(['srl', 'snc', 'sas', 'spa', 's', 'a', 'r', 'l', 'di', 'e', 'c', 'ita', 'it', 'roma', 'reggio', 'nell', 'emilia', 'rm', 're', 'da', 'contab', 'nr', 'bonifico', 'sepa']);
  const words = s.split(' ').filter(w => w.length > 1 && !stop.has(w));
  return words.slice(0, 3).join(' ');
}

// ---------- regole predefinite ----------
// Ogni regola: test sul testo (descrizione + dettagli) → categoria (codice) oppure giroconto verso un tipo di conto
const BUILTIN = [
  // giroconti
  { re: /american express|addebito in c\/c salvo buon fine/, transfer: 'carta-amex' },
  { re: /nexi payments|spesa con carta di credito/, transfer: 'carta' },
  { re: /sott\.fondi|sottoscrizione .*dep|titoli/, transfer: 'altri-titoli' },
  { re: /paypal instant transfer|paypal europe/, transfer: 'altri-paypal' },
  { re: /satispay/, transfer: 'altri-satispay' },
  { re: /prelievo|prel\. ?bancomat|atm /, transfer: 'cassa' },
  // entrate
  { re: /istituto centrale per il sostent|sostentamento clero/, code: 'rap', income: true },
  { re: /messe|messes|ss\.? ?messe|intenzion/, code: 'mes', income: true },
  { re: /interessi|competenze a credito/, code: 'iba', income: true },
  { re: /competenze|interessi passivi/, code: 'var', income: false },
  { re: /associazione civile comunita|comunita' sacerd|csfc/, code: 'ras', income: true },
  { re: /associazione civile comunita|comunita' sacerd|csfc/, code: 'con', income: false },
  // uscite
  { re: /wind tre|windtre|tim s\.p\.a|vodafone|iliad|ho\. mobile|fastweb/, code: 'tel' },
  { re: /contributo casa|spese casa|enel|acea|\bgas\b|condominio/, code: 'csc' },
  { re: /affitto|canone locazione/, code: 'aff' },
  { re: /imposta di bollo|tasse|agenzia entrate|f24/, code: 'tax' },
  { re: /farmacia|parafarmacia|ospedale|medic|dentist|ottica/, code: 'spm' },
  { re: /libreria|feltrinelli|mondadori|edicola|giornal|scribd|kindle|audible/, code: 'glr' },
  { re: /abbigliamento|calzature|zara|ovs|h&m/, code: 'abb' },
  { re: /decathlon|palestra|piscina|sport/, code: 'spo' },
  { re: /barbiere|parrucchier|profumeria|erbolario|cosmetic/, code: 'cur' },
  { re: /articoli religiosi/, code: 'atp' },
  { re: /assicurazion|officina|gommista|meccanic|revisione/, code: 'aut' },
  { re: /stazioni di servizio|carburant|\beni\d*|tamoil|\bq8\b|\bip\b|\besso\b|agip|pedaggi|autostrade|telepass/, code: 'tra' },
  { re: /italotreno|trenitalia|italo |frecciarossa|\bnugo\b|atac|metro|taxi|dott |lime /, code: 'tra' },
  { re: /air france|transavia|ryanair|easyjet|vueling|ita airways|alitalia|booking\.com|airbnb|hotel/, code: 'vva' },
  { re: /fast food|bar, tavola calda|ristorant|pizz|mc donald|pasticceri|gelater|supermercato|coop |conad|esselunga|eurospar|carrefour|lidl|pam /, code: 'cib' },
  { re: /netflix|spotify|disney|dazn|apple\.com\/bill|icloud|prime video|anthropic|claude/, code: 'abo' },
  { re: /cinema|teatro|museo|ticketone|vivaticket/, code: 'ind' },
  { re: /canone carta|commissioni|spese tenuta|canone \/ forfait/, code: 'var' },
  { re: /tabacc|amazon/, code: 'var' },
];

function catByCode(state, code) {
  return live(state.categories).find(c => c.code === code && !c.archived);
}
function findAccountFor(state, hint, excludeId) {
  const accs = live(state.accounts).filter(a => a.id !== excludeId && !a.archived);
  const by = (kind, re) => accs.find(a => a.kind === kind && (!re || re.test(a.name.toLowerCase())));
  switch (hint) {
    case 'carta-amex': return by('carta', /amex|american/) || by('carta');
    case 'carta': return accs.find(a => a.kind === 'carta' && !/amex|american/.test(a.name.toLowerCase())) || null;
    case 'altri-titoli': return by('altri', /titol|invest|fond|dossier/) || null;
    case 'altri-paypal': return by('altri', /paypal/) || null;
    case 'altri-satispay': return by('altri', /satispay/) || null;
    case 'cassa': return by('cassa');
    case 'banca': return by('banca');
  }
  return null;
}

// Due chiavi indicano lo stesso negozio se la prima parola è uguale e la seconda è compatibile
// (le banche a volte spezzano le parole: "pontificia univ" / "pontificia un iv")
export function keyMatch(a, b) {
  if (!a || !b) return false;
  const wa = a.split(' '), wb = b.split(' ');
  if (wa[0] !== wb[0] || wa[0].length < 3) return false;
  if (wa.length < 2 || wb.length < 2) return wa.length === wb.length;
  return wa[1].startsWith(wb[1]) || wb[1].startsWith(wa[1]);
}

// Propone categoria / giroconto per una riga importata
export function suggest(state, row, account) {
  const text = norm(row.desc + ' ' + (row.details || ''));
  const key = merchantKey(row.desc);
  const isIn = row.amount > 0;
  // 1) regole imparate dalle tue conferme
  const dir = isIn ? 'in' : 'out';
  const rules = live(state.rules).filter(r => r.dir === dir && r.key);
  const learned = rules.find(r => r.key === key) || rules.find(r => keyMatch(r.key, key));
  if (learned) {
    if (learned.type === 'giroconto') {
      const other = byId(state.accounts, learned.otherAccountId);
      if (other) return { type: 'giroconto', otherAccountId: other.id, why: 'imparato' };
    } else if (byId(state.categories, learned.categoryId)) {
      return { type: isIn ? 'entrata' : 'uscita', categoryId: learned.categoryId, why: 'imparato' };
    }
  }
  // 2) bonifico da/a sé stessi
  const owner = norm(live(state.prefs)[0]?.name || '');
  if (owner && owner.length > 4) {
    const parts = owner.split(' ').filter(Boolean);
    if (parts.length >= 2 && parts.every(p => text.includes(p)) && /bon\.da|vs\.disp|bonifico/.test(text)) {
      return { type: 'giroconto', otherAccountId: null, why: 'bonifico a tuo nome' };
    }
  }
  // 3) regole predefinite
  for (const r of BUILTIN) {
    if (!r.re.test(text)) continue;
    if (r.income === true && !isIn) continue;
    if (r.income === false && isIn) continue;
    if (r.transfer) {
      // se il file è proprio del conto indicato dalla regola (es. il pagamento visto sull'estratto Amex), l'altro lato è la banca
      const target = findAccountFor(state, r.transfer, null);
      const other = target && account && target.id === account.id ? findAccountFor(state, 'banca', account.id) : findAccountFor(state, r.transfer, account?.id);
      if (other && other.id !== account?.id) return { type: 'giroconto', otherAccountId: other.id, why: 'giroconto riconosciuto' };
      continue; // il conto non esiste in 10%: lo tratto come spesa normale
    }
    const c = catByCode(state, r.code);
    if (c) {
      const inc = c.section.startsWith('E');
      // una categoria di uscita su un'entrata è un rimborso: va bene. Ma non proporre entrate su uscite e viceversa per regole ambigue
      return { type: isIn ? 'entrata' : 'uscita', categoryId: c.id, why: 'riconosciuto', mismatch: inc !== isIn };
    }
  }
  return { type: isIn ? 'entrata' : 'uscita', categoryId: null, why: '' };
}

// Prepara l'anteprima dell'importazione: nuovi, doppioni, abbinamenti
export function prepareImport(state, parsed, accountId) {
  const account = byId(state.accounts, accountId);
  const seen = {};
  const items = [];
  for (const row of parsed.rows) {
    const base = row.ref ? `${accountId}|ref|${row.ref}` : `${accountId}|${row.date}|${row.amount}|${norm(row.desc)}`;
    seen[base] = (seen[base] || 0) + 1;
    const id = 'imp-' + hash(base + '|' + seen[base]);
    // i movimenti eliminati non contano: reimportando il file tornano
    const exists = live(state.transactions).find(t => t.id === id || (t.links || []).includes(id));
    const sug = suggest(state, row, account);
    items.push({ id, row, sug, duplicate: !!exists });
  }
  const fresh = items.filter(i => !i.duplicate);
  const sumIn = round2(parsed.rows.filter(r => r.amount > 0).reduce((s, r) => s + r.amount, 0));
  const sumOut = round2(parsed.rows.filter(r => r.amount < 0).reduce((s, r) => s - r.amount, 0));
  let check = null;
  if (parsed.totals && parsed.totals.addebiti != null) {
    // Amex: addebiti = spese, crediti = pagamenti (negativi nel file)
    const okA = Math.abs(sumOut - parsed.totals.addebiti) < 0.005;
    const okC = parsed.totals.crediti == null || Math.abs(sumIn - Math.abs(parsed.totals.crediti)) < 0.005;
    check = { ok: okA && okC, text: okA && okC
      ? `I totali corrispondono al riepilogo della carta: spese ${fmt(sumOut)}, pagamenti ${fmt(sumIn)}.`
      : `Attenzione: i totali non corrispondono al riepilogo (spese lette ${fmt(sumOut)} invece di ${fmt(parsed.totals.addebiti)}). Controlla il file.` };
  }
  return { items, fresh, duplicates: items.length - fresh.length, sumIn, sumOut, check, account };
}

function fmt(n) { return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(n); }

// Registra i movimenti come "da confermare". Abbina ricorrenti già previsti e giroconti già presenti.
export function commitImport(state, prep, meta = {}) {
  const accountId = prep.account.id;
  let created = 0, linked = 0;
  for (const it of prep.fresh) {
    const { row, sug } = it;
    const amt = Math.abs(row.amount);
    const isIn = row.amount > 0;
    const text = row.desc + (row.details ? ' — ' + row.details : '');
    // a) giroconto già registrato dall'altro conto (es. pagamento Amex visto sia in banca sia sulla carta)
    if (sug.type === 'giroconto') {
      const match = live(state.transactions).find(t => t.type === 'giroconto' && Math.abs(t.amount - amt) < 0.005 &&
        Math.abs(daysBetween(t.date, row.date)) <= 10 &&
        (isIn ? (t.toAccountId === accountId || (!t.toAccountId && t.accountId !== accountId)) : (t.accountId === accountId || (!t.accountId && t.toAccountId !== accountId))) &&
        t.importAccountId !== accountId && !(t.links || []).some(l => l.startsWith('acc:' + accountId)));
      if (match) {
        match.links = [...(match.links || []), it.id, 'acc:' + accountId + ':' + it.id];
        if (isIn && !match.toAccountId) match.toAccountId = accountId;
        if (!isIn && !match.accountId) match.accountId = accountId;
        match.updatedAt = now();
        linked++; continue;
      }
    }
    // b) movimento ricorrente già previsto (stesso conto, stesso importo, entro 6 giorni)
    const rec = live(state.transactions).find(t => t.recurringId && !(t.links || []).length && t.accountId === accountId &&
      Math.abs(t.amount - amt) < 0.005 && Math.abs(daysBetween(t.date, row.date)) <= 6 &&
      ((t.type === 'entrata') === isIn || t.type === 'giroconto'));
    if (rec) {
      rec.links = [it.id]; rec.date = row.date; rec.bankText = text; rec.updatedAt = now();
      linked++; continue;
    }
    // c) nuovo movimento da confermare
    const tx = {
      id: it.id, date: row.date, amount: amt, note: '', bankText: text, status: 'pending',
      source: { kind: 'import', format: meta.format || '', file: meta.fileName || '' }, links: [],
      importAccountId: accountId, importDir: isIn ? 'in' : 'out',
    };
    if (sug.type === 'giroconto') {
      tx.type = 'giroconto';
      if (isIn) { tx.toAccountId = accountId; tx.accountId = sug.otherAccountId || null; }
      else { tx.accountId = accountId; tx.toAccountId = sug.otherAccountId || null; }
    } else {
      tx.type = isIn ? 'entrata' : 'uscita';
      tx.accountId = accountId;
      tx.categoryId = sug.categoryId || null;
    }
    tx.suggested = sug.why || '';
    upsert(state, 'transactions', tx);
    created++;
  }
  return { created, linked };
}

// Impara dalla conferma: lo stesso negozio avrà la stessa categoria
export function learn(state, tx) {
  if (!tx.bankText) return;
  const key = merchantKey(tx.bankText.split(' — ')[0]);
  if (!key) return;
  const dir = tx.importDir || (tx.type === 'entrata' ? 'in' : 'out');
  let r = live(state.rules).find(x => x.key === key && x.dir === dir);
  if (!r) r = { id: uid(), key, dir };
  if (tx.type === 'giroconto') {
    r.type = 'giroconto';
    r.otherAccountId = dir === 'in' ? tx.accountId : tx.toAccountId;
    r.categoryId = null;
  } else { r.type = 'categoria'; r.categoryId = tx.categoryId; }
  upsert(state, 'rules', r);
}

// Dopo una conferma, completa i movimenti simili ancora da confermare
export function applyLearned(state) {
  let n = 0;
  for (const t of live(state.transactions)) {
    if (t.status !== 'pending' || !t.bankText || t.categoryId || t.type === 'giroconto') continue;
    const row = { desc: t.bankText.split(' — ')[0], details: '', amount: t.importDir === 'in' || t.type === 'entrata' ? 1 : -1 };
    const acc = byId(state.accounts, t.importAccountId || t.accountId);
    const sug = suggest(state, row, acc);
    if (sug.why === 'imparato' && sug.categoryId) { t.categoryId = sug.categoryId; t.suggested = 'come prima'; t.updatedAt = now(); n++; }
  }
  return n;
}

// ---------- esportazione di un'app di spese: categorie già assegnate ----------
// Abbinamento proposto tra le categorie dell'app precedente e le voci del rendiconto
const OLDCAT_GUESS = {
  out: [
    [/cibo|aliment|spesa|ristor|bar|pranz|cena/, 'cib'], [/affitto/, 'aff'], [/casa|utenz/, 'csc'], [/trasport|treno|benzin|carbur|taxi|bus|metro/, 'tra'],
    [/auto|scooter|moto|assicuraz/, 'aut'], [/regal/, 'reg'], [/libr|rivist|giornal/, 'glr'], [/abbonament/, 'abo'], [/tempo libero|svago|divertim/, 'ind'],
    [/attivit. fisic|sport|palestr/, 'spo'], [/benefic|carit|donaz/, 'cav'], [/telefon|cellular/, 'tel'], [/salute|medic|farmac/, 'spm'],
    [/abbigl|vestit/, 'abb'], [/cura person|igiene/, 'cur'], [/formazion|cors|studio/, 'for'], [/tasse|impost/, 'tax'],
    [/viaggi di comunit|ritir|esercizi/, 'rit'], [/viagg|vacanz/, 'vva'], [/pastoral/, 'atp'], [/contributo csfc|associazione/, 'con'],
    [/comunit/, 'cam'], [/previdenz|pension/, 'pre'],
  ],
  in: [
    [/isc|sostentamento/, 'rap'], [/parrocch|mess/, 'mes'], [/interess/, 'iba'], [/attivit. pastoral|matrimon/, 'apa'], [/regal|dono/, 'rgr'],
    [/offert/, 'off'], [/universit|stipend|lavoro|compens/, 'ast'], [/rimbors/, 'ras'],
  ],
};
export function guessOldCat(state, dir, name) {
  const n0 = name.trim().toLowerCase();
  const saved = live(state.rules).find(r => r.dir === 'map' && r.key === `oldcat:${dir}:${n0}`);
  if (saved && byId(state.categories, saved.categoryId) && !byId(state.categories, saved.categoryId).archived) return saved.categoryId;
  const kids = live(state.categories).filter(c => !c.archived && SECTIONS_INCOME(c) === (dir === 'in'));
  const same = kids.find(c => c.name.toLowerCase() === n0) || kids.find(c => (c.aliases || []).includes(n0));
  if (same) return same.id;
  const n = name.toLowerCase();
  for (const [re, code] of OLDCAT_GUESS[dir]) if (re.test(n)) { const c = catByCode(state, code); if (c) return c.id; }
  const c = catByCode(state, dir === 'in' ? 'riv' : 'var');
  return c ? c.id : null;
}

export function prepareAppImport(state, parsed) {
  const seen = {}; let dups = 0; const fresh = [];
  for (const row of parsed.rows) {
    const base = `app|${row.date}|${row.amount}|${row.oldCat}|${row.oldAcc}|${row.desc}`;
    seen[base] = (seen[base] || 0) + 1;
    const id = 'imp-' + hash(base + '|' + seen[base]);
    if (live(state.transactions).find(t => t.id === id)) dups++; else fresh.push({ id, row });
  }
  const freshTr = [];
  for (const tr of parsed.transfers || []) {
    const base = `appgir|${tr.date}|${tr.amount}|${tr.from}|${tr.to}|${tr.comment}`;
    seen[base] = (seen[base] || 0) + 1;
    const id = 'imp-' + hash(base + '|' + seen[base]);
    if (live(state.transactions).find(t => t.id === id)) dups++; else freshTr.push({ id, tr });
  }
  return { fresh, freshTr, duplicates: dups };
}

// map: { cats: {'out:Cibo': catId}, accounts: {'Tommy': accountId} }
export function commitAppImport(state, parsed, prep, map, { confirmed = true, fileName = '' } = {}) {
  let created = 0;
  for (const { id, row } of prep.fresh) {
    const accountId = map.accounts[row.oldAcc];
    const categoryId = map.cats[row.dir + ':' + row.oldCat] || null;
    upsert(state, 'transactions', {
      id, date: row.date, amount: Math.abs(row.amount), type: row.dir === 'in' ? 'entrata' : 'uscita',
      accountId, categoryId, note: row.desc || '', bankText: '', oldCategory: row.oldCat,
      status: confirmed && categoryId && accountId ? 'ok' : 'pending',
      source: { kind: 'import', format: 'app', file: fileName }, links: [], importAccountId: accountId, importDir: row.dir,
    });
    created++;
  }
  for (const { id, tr } of prep.freshTr) {
    const a = map.accounts[tr.from], b = map.accounts[tr.to];
    if (a && b && a === b) continue; // due conti vecchi uniti nello stesso conto: non è un movimento
    upsert(state, 'transactions', {
      id, date: tr.date, amount: tr.amount, type: 'giroconto', accountId: a || null, toAccountId: b || null, note: tr.comment || '',
      status: confirmed && a && b ? 'ok' : 'pending', source: { kind: 'import', format: 'app', file: fileName }, links: [],
    });
    created++;
  }
  // ricorda gli abbinamenti per la prossima volta
  for (const [k, catId] of Object.entries(map.cats)) {
    if (!catId) continue;
    const [dir, ...rest] = k.split(':');
    const key = `oldcat:${dir}:${rest.join(':').toLowerCase()}`;
    const r = live(state.rules).find(x => x.dir === 'map' && x.key === key) || { id: uid(), dir: 'map', key };
    r.categoryId = catId; r.type = 'categoria';
    upsert(state, 'rules', r);
  }
  return { created };
}

function SECTIONS_INCOME(c) { return !!SECTIONS[c.section]?.income; }
