// 10% — esportazione del rendiconto per l'economo, nello schema del modello CSFC (con le formule corrette)
import { loadExcelJS } from './importers.js';
import { SECTIONS, ACCOUNT_KINDS, live, voci, voceOf, rendiconto, rendicontoAmount, budgetFor, nota, noteFor, prefs, fondi, round2 } from './model.js';

const EUR = '#,##0.00 [$€-410];[Red]-#,##0.00 [$€-410]';
const BLUE = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCEBFA' } };
const GREY = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
const thin = { style: 'thin', color: { argb: 'FFBBBBBB' } };
const box = { top: thin, left: thin, bottom: thin, right: thin };

function itDate(iso) { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; }

export async function buildWorkbook(state, year, accs = null) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = '10%';
  wb.created = new Date();
  const p = prefs(state);
  const name = p.name || '';
  const LG = "'Libro giornale'";

  // ---------- Libro giornale ----------
  const lg = wb.addWorksheet('Libro giornale', { views: [{ state: 'frozen', ySplit: 3 }] });
  lg.columns = [
    { width: 12 }, { width: 12 }, { width: 8 }, { width: 50 }, { width: 13 }, { width: 14 }, { width: 22 }, { width: 30 },
  ];
  lg.getCell('A1').value = `Registro transazioni in Euro — anno ${year}`;
  lg.getCell('A1').font = { bold: true, size: 13 };
  const hdr = ['data', 'importo', 'COD.', 'dettaglio', 'fondo', 'movimento conto', 'conto', 'categoria'];
  lg.getRow(3).values = hdr;
  lg.getRow(3).font = { bold: true };
  lg.getRow(3).eachCell(c => { c.fill = GREY; c.border = box; });
  const txs = live(state.transactions)
    .filter(t => t.status === 'ok' && t.date && t.date.slice(0, 4) === String(year))
    .filter(t => !accs || accs.has(t.accountId) || (t.type === 'giroconto' && accs.has(t.toAccountId)))
    .sort((a, b) => a.date.localeCompare(b.date));
  const accName = id => (state.accounts.find(a => a.id === id) || {}).name || '?';
  const accFondo = id => ACCOUNT_KINDS[(state.accounts.find(a => a.id === id) || {}).kind]?.fondo || 'Altri conti';
  let r = 4;
  const sumByFondo = {};
  for (const t of txs) {
    const det = [t.note, t.bankText].filter(Boolean).join(' — ').slice(0, 200);
    if (t.type === 'giroconto') {
      for (const [acc, sign] of [[t.accountId, -1], [t.toAccountId, 1]]) {
        if (!acc || (accs && !accs.has(acc))) continue;
        lg.getRow(r).values = [new Date(t.date + 'T12:00:00'), null, 'gir', 'Giroconto: ' + accName(t.accountId) + ' → ' + accName(t.toAccountId) + (det ? ' — ' + det : ''), accFondo(acc), sign * t.amount, accName(acc), 'Giroconto'];
        sumByFondo[accFondo(acc)] = round2((sumByFondo[accFondo(acc)] || 0) + sign * t.amount);
        r++;
      }
      continue;
    }
    const v = voceOf(state, t.categoryId);
    const cat = state.categories.find(c => c.id === t.categoryId);
    const eff = t.type === 'entrata' ? t.amount : -t.amount;
    lg.getRow(r).values = [new Date(t.date + 'T12:00:00'), rendicontoAmount(state, t), v ? v.code : '', det, accFondo(t.accountId), eff, accName(t.accountId), cat ? cat.name : ''];
    sumByFondo[accFondo(t.accountId)] = round2((sumByFondo[accFondo(t.accountId)] || 0) + eff);
    r++;
  }
  const lastLG = Math.max(r - 1, 4);
  for (let i = 4; i <= lastLG; i++) {
    lg.getCell(`A${i}`).numFmt = 'dd/mm/yyyy';
    lg.getCell(`B${i}`).numFmt = EUR;
    lg.getCell(`F${i}`).numFmt = EUR;
  }
  const RNG = (c) => `${LG}!$${c}$4:$${c}$${lastLG + 500}`;
  const sumifFondo = f => `SUMIFS(${RNG('F')},${RNG('E')},"${f}")`;

  // ---------- Rendiconto e Preventivo (stessa impaginazione) ----------
  const rend = rendiconto(state, year, accs);
  const accLabel = accs ? live(state.accounts).filter(a => accs.has(a.id)).map(a => a.name).join(', ') : 'tutti';
  function layoutSheet(ws, title, valueFor, formulaFor) {
    ws.columns = [{ width: 7 }, { width: 44 }, { width: 14 }, { width: 3 }, { width: 7 }, { width: 46 }, { width: 14 }];
    ws.getCell('A1').value = title; ws.getCell('A1').font = { bold: true, size: 13 };
    ws.getCell('A3').value = 'Cognome e Nome:'; ws.getCell('C3').value = name; ws.getCell('C3').font = { bold: true };
    if (accs && title.startsWith('Rendiconto')) { ws.getCell('E3').value = 'Conti inclusi: ' + accLabel; ws.getCell('E3').font = { italic: true }; }
    const vs = voci(state).filter(v => !v.archived || rend.totals[v.id] || budgetFor(state, year + 1, v.id)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const put = (side, startRow, blocks) => {
      const [cc, nc, vc] = side === 'L' ? ['A', 'B', 'C'] : ['E', 'F', 'G'];
      let row = startRow;
      for (const [sec, first] of blocks) {
        if (!first) row++;
        ws.getCell(`${cc}${row}`).value = 'COD.'; ws.getCell(`${nc}${row}`).value = SECTIONS[sec].label; ws.getCell(`${vc}${row}`).value = 'Importo';
        [cc, nc, vc].forEach(c => { ws.getCell(`${c}${row}`).font = { bold: true }; ws.getCell(`${c}${row}`).fill = GREY; ws.getCell(`${c}${row}`).border = box; });
        row += 2;
        for (const v of vs.filter(x => x.section === sec)) {
          ws.getCell(`${cc}${row}`).value = v.code;
          ws.getCell(`${nc}${row}`).value = v.name;
          const val = valueFor(v);
          const f = formulaFor ? formulaFor(`${cc}${row}`) : null;
          ws.getCell(`${vc}${row}`).value = f ? { formula: f, result: val } : val;
          ws.getCell(`${vc}${row}`).numFmt = EUR;
          [cc, nc, vc].forEach(c => { ws.getCell(`${c}${row}`).border = box; });
          row++;
        }
      }
      return row;
    };
    const endL = put('L', 5, [['EO', true], ['ES', false]]);
    const endR = put('R', 5, [['UO', true], ['US', false]]);
    const tot = Math.max(endL, endR) + 1;
    const sumL = round2(vs.filter(v => SECTIONS[v.section].income).reduce((s, v) => s + (valueFor(v) || 0), 0));
    const sumR = round2(vs.filter(v => !SECTIONS[v.section].income).reduce((s, v) => s + (valueFor(v) || 0), 0));
    ws.getCell(`B${tot}`).value = 'Totale entrate'; ws.getCell(`C${tot}`).value = { formula: `SUM(C6:C${tot - 1})`, result: sumL };
    ws.getCell(`F${tot}`).value = 'Totale uscite'; ws.getCell(`G${tot}`).value = { formula: `SUM(G6:G${tot - 1})`, result: sumR };
    ws.getCell(`B${tot + 2}`).value = 'Avanzo/disavanzo anno corrente'; ws.getCell(`C${tot + 2}`).value = { formula: `C${tot}-G${tot}`, result: round2(sumL - sumR) };
    for (const c of [`B${tot}`, `F${tot}`, `B${tot + 2}`, `C${tot}`, `G${tot}`, `C${tot + 2}`]) ws.getCell(c).font = { bold: true };
    for (const c of [`C${tot}`, `G${tot}`, `C${tot + 2}`]) ws.getCell(c).numFmt = EUR;
    return { avanzoCell: `C${tot + 2}` };
  }
  const wsR = wb.addWorksheet('Rendiconto');
  const R = layoutSheet(wsR, `Rendiconto in Euro dal 01.01.${year} al 31.12.${year}`, v => rend.totals[v.id] || 0,
    codeCell => `SUMIF(${RNG('C')},${codeCell},${RNG('B')})`);
  const wsP = wb.addWorksheet('Preventivo');
  // il preventivo consegnato insieme al rendiconto è quello dell'anno successivo
  layoutSheet(wsP, `Preventivo in Euro dal 01.01.${year + 1} al 31.12.${year + 1}`, v => budgetFor(state, year + 1, v.id) || 0, null);

  // ---------- Nota al rendiconto ----------
  const N = nota(state, year, accs);
  const nf = noteFor(state, year).f || {};
  const ws = wb.addWorksheet('Nota al rendiconto');
  ws.columns = [{ width: 58 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }];
  const set = (addr, v, opts = {}) => {
    const c = ws.getCell(addr); c.value = v;
    if (opts.eur) c.numFmt = EUR;
    if (opts.bold) c.font = { bold: true };
    if (opts.input) c.fill = BLUE;
    if (opts.wrap) c.alignment = { wrapText: true, vertical: 'top' };
    if (opts.border) c.border = box;
    return c;
  };
  const F = (formula, result) => ({ formula, result });
  set('A1', `Note al rendiconto annuale consuntivo dal 01.01.${year} al 31.12.${year}`, { bold: true });
  set('A3', 'Cognome e Nome:'); set('B3', name, { bold: true });
  if (accs) set('D3', 'Conti inclusi: ' + accLabel);
  set('A5', 'Tutti i valori si intendono in Euro. Le caselle in azzurro sono da compilare, il resto si compila automaticamente.', { wrap: true });
  set('A7', 'Quadro A: situazione dei conti', { bold: true });
  set('A9', 'Situazione patrimoniale*', { bold: true, border: true });
  set('B9', `situazione al 31.12.${year - 1}`, { bold: true, wrap: true, border: true });
  set('C9', `situazione al 31.12.${year}`, { bold: true, wrap: true, border: true });
  set('D9', 'differenza', { bold: true, border: true });
  set('E9', F('SUM(C10:C13)', N.liquido), { eur: true, bold: true });
  const rowsA = [
    [10, 'Saldo banca (sottraendo il valore di eventuali fondi accantonamento presenti)', N.A.banca, 'Banca', true],
    [11, "Saldo economato (se si è a debito far precedere l'importo dal segno -)", N.A.economato, 'Economato', false],
    [12, 'Saldo cassa', N.A.cassa, 'Cassa', false],
    [13, 'Investimenti in titoli e altri conti', N.A.altri, 'Altri conti', false],
  ];
  for (const [row, label, val, fondo, isBank] of rowsA) {
    set(`A${row}`, label, { wrap: true, border: true });
    set(`B${row}`, val.b, { eur: true, border: true });
    const f = isBank ? `B${row}+B19+B20+${sumifFondo(fondo)}-(E19+E20)` : `B${row}+${sumifFondo(fondo)}`;
    set(`C${row}`, F(f, val.c), { eur: true, border: true });
    set(`D${row}`, F(`C${row}-B${row}`, round2(val.c - val.b)), { eur: true, border: true });
  }
  set('A14', '* non vanno considerati i fondi accantonamento auto e fondo di solidarietà, così come risultano dal quadro B', { wrap: true });

  set('A16', 'Quadro B: fondi ed esposizione finanziaria', { bold: true });
  ['Fondi', `situazione al 31.12.${year - 1}`, "quota accumulata nell'anno in corso", 'somme eventualmente sottratte al fondo', 'situazione attuale']
    .forEach((t, i) => set(`${'ABCDE'[i]}18`, t, { bold: true, wrap: true, border: true }));
  for (const [row, label, fo] of [[19, 'Fondo accantonamento auto', N.fondoAuto], [20, 'Fondo di solidarietà', N.fondoSol]]) {
    set(`A${row}`, label, { border: true });
    set(`B${row}`, fo.b, { eur: true, input: true, border: true });
    set(`C${row}`, fo.c, { eur: true, input: true, border: true });
    set(`D${row}`, fo.d, { eur: true, input: true, border: true });
    set(`E${row}`, F(`B${row}+C${row}-D${row}`, fo.e), { eur: true, border: true });
  }
  ['Esposizione finanziaria**', `situazione al 31.12.${year - 1}`, `situazione al 31.12.${year}`].forEach((t, i) => set(`${'ABC'[i]}22`, t, { bold: true, wrap: true, border: true }));
  set('A23', 'Crediti verso terzi', { border: true }); set('B23', N.crediti.b, { eur: true, input: true, border: true }); set('C23', N.crediti.c, { eur: true, input: true, border: true });
  set('A24', 'Debiti verso terzi (compreso il saldo delle carte di credito)', { border: true, wrap: true });
  set('B24', N.debiti.b, { eur: true, input: true, border: true });
  set('C24', F(`${round2(Number(nf.deC) || 0)}+${round2(N.carteInizio)}-${sumifFondo('Carta')}`, N.debiti.c), { eur: true, border: true });
  set('A25', '** indica la situazione creditoria/debitoria con soggetti diversi alla data di chiusura del presente rendiconto', { wrap: true });

  set('C27', 'Variazione del patrimonio', { bold: true, wrap: true }); set('E27', 'Avanzo da rendiconto', { bold: true });
  set('A28', "Variazione del patrimonio confrontata con l'avanzo del rendiconto: i due valori devono approssimativamente coincidere", { wrap: true });
  set('C28', F('B43-(SUM(B10:B13)+SUM(B19:B20)+B23-B24)', N.variazione), { eur: true, bold: true, border: true });
  set('E28', F(`Rendiconto!${R.avanzoCell}`, N.avanzo), { eur: true, bold: true, border: true });

  set('A30', `Quadro C: situazione patrimoniale complessiva al 31.12.${year}`, { bold: true });
  set('A32', 'Situazione patrimoniale', { bold: true, border: true }); set('B32', 'valori di fine periodo', { bold: true, border: true });
  const qc = [
    [33, 'Saldo banca', 'C10', N.A.banca.c], [34, '+ Saldo economato', 'C11', N.A.economato.c], [35, '+ Saldo cassa', 'C12', N.A.cassa.c],
    [36, '+ Investimenti in titoli e altri conti', 'C13', N.A.altri.c],
  ];
  for (const [row, l, ref, val] of qc) { set(`A${row}`, l, { border: true }); set(`B${row}`, F(ref, val), { eur: true, border: true }); }
  set('A37', 'Patrimonio liquido (totale)', { bold: true, border: true }); set('B37', F('SUM(B33:B36)', N.liquido), { eur: true, bold: true, border: true });
  const qc2 = [[38, '+ Fondo accantonamento auto', 'E19', N.fondoAuto.e], [39, '+ Fondo di solidarietà', 'E20', N.fondoSol.e], [40, '+ Crediti', 'C23', N.crediti.c], [41, '- Debiti', 'C24', N.debiti.c]];
  for (const [row, l, ref, val] of qc2) { set(`A${row}`, l, { border: true }); set(`B${row}`, F(ref, val), { eur: true, border: true }); }
  set('A43', 'Totale patrimonio', { bold: true, border: true }); set('B43', F('B37+B38+B39+B40-B41', N.totale), { eur: true, bold: true, border: true });

  set('A45', 'Quadro D: natura del patrimonio', { bold: true });
  set('A47', 'Patrimonio personale composto da:', { bold: true }); set('D47', F('D48+D49', N.D.personale), { eur: true, bold: true });
  set('A48', 'a. Fondo di solidarietà'); set('D48', F('E20', N.D.solidarieta), { eur: true });
  set('A49', `b. Somme di natura personale detenute al 31.12 su conti diversi dal fondo di solidarietà`, { wrap: true }); set('D49', N.D.personaliAltri, { eur: true, input: true });
  set('A50', 'Patrimonio della Fraternità dato in amministrazione composto da:', { bold: true, wrap: true }); set('D50', F('B43-D47', N.D.fraternita), { eur: true, bold: true });
  set('A51', 'a. patrimonio liquido netto'); set('D51', F('B37-D49', N.D.liquidoNetto), { eur: true });
  set('A52', 'b. fondo accantonamento auto'); set('D52', F('B38', N.D.auto), { eur: true });
  set('A53', 'c. saldo crediti debiti'); set('D53', F('B40-B41', N.D.creditiDebiti), { eur: true });

  set('A55', 'Quadro E: Varie e commenti', { bold: true });
  set('A57', '1. Fondo comune della fraternità', { bold: true }); set('B57', 'attuale', { bold: true }); set('C57', "proposta per l'anno prossimo", { bold: true, wrap: true });
  set('A58', 'Quota mensile'); set('B58', Number(nf.fcAtt) || null, { eur: true, input: true }); set('C58', Number(nf.fcProp) || null, { eur: true, input: true });
  set('A60', "2. Quota annuale di accantonamento auto proposta per l'anno prossimo e da approvare", { wrap: true }); set('C60', Number(nf.accProp) || null, { eur: true, input: true });
  set('A62', 'Estremi conto corrente 1:', { bold: true }); set('D62', 'Estremi conto corrente 2:', { bold: true });
  const cc = [['intestato a', 'Int'], ['presso la banca', 'Banca'], ['IBAN', 'Iban']];
  cc.forEach(([l, k], i) => {
    set(`A${63 + i}`, l + ': ' + (nf['cc1' + k] || ''), { input: true });
    set(`D${63 + i}`, l + ': ' + (nf['cc2' + k] || ''), { input: true });
  });
  set('A69', "Altre note in riferimento alle voci di entrata e di uscita del consuntivo attuale e al preventivo per il prossimo anno", { bold: true, wrap: true });
  ws.mergeCells('A70:E78');
  set('A70', nf.note || '', { wrap: true, input: true });
  ws.getRow(9).height = 32; ws.getRow(18).height = 45; ws.getRow(22).height = 32;

  // ordine dei fogli come nel modello
  wb.worksheets.forEach((w, i) => { w.orderNo = i; });
  return wb;
}

export async function exportXlsx(state, year, accs = null) {
  const wb = await buildWorkbook(state, year, accs);
  const buf = await wb.xlsx.writeBuffer();
  const p = prefs(state);
  const who = (p.name || 'rendiconto').replace(/[^\p{L}\d ._-]/gu, '').trim().replace(/\s+/g, '_');
  const part = accs ? '_' + live(state.accounts).filter(a => accs.has(a.id)).map(a => a.name.replace(/[^\p{L}\d]/gu, '')).join('-').slice(0, 40) : '';
  return { buffer: buf, fileName: `Rendiconto_${year}_Preventivo_${year + 1}_${who}${part}.xlsx` };
}
