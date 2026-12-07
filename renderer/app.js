'use strict';
// Allt som kommer utifrån (aktienamn, text från SEC osv.) skrivs med textContent, aldrig innerHTML.
const $ = id => document.getElementById(id);
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); }
  for (const k of kids.flat()) e.append(k instanceof Node ? k : document.createTextNode(String(k ?? '')));
  return e;
}
const money = n => '$' + Number(n).toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = n => (n * 100).toFixed(1).replace('.', ',') + ' %';
let msgTimer;
function msg(text, err = false) {
  const m = $('msg'); m.textContent = text; m.className = err ? 'err' : ''; m.style.display = 'block';
  clearTimeout(msgTimer); msgTimer = setTimeout(() => (m.style.display = 'none'), err ? 12000 : 4000);
}
async function call(p, btn) {
  if (btn) btn.disabled = true;
  try { const r = await p; if (!r.ok) { msg(r.error, true); return null; } return r.data; }
  finally { if (btn) btn.disabled = false; }
}
function table(cols, rows, onclick) {
  const t = h('table', {}, h('tr', {}, cols.map(c => h('th', {}, c))));
  for (const r of rows) {
    const tr = h('tr', onclick ? { class: 'click' } : {}, r.cells.map(c => h('td', c.cls ? { class: c.cls } : {}, c.v)));
    if (onclick) tr.addEventListener('click', () => onclick(r));
    t.append(tr);
  }
  return t;
}

// Flikar
document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
function showTab(name) {
  document.querySelectorAll('main > section').forEach(s => (s.hidden = s.id !== name));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  if (name === 'plan') startLive(); else stopLive();
}

// Livepris i planeringen: uppdateras var tredje sekund medan fliken är öppen.
let liveTimer = null, liveBusy = false, lastLive = null;
function stopLive() { clearInterval(liveTimer); liveTimer = null; }
function startLive() { stopLive(); pollLive(); liveTimer = setInterval(pollLive, 3000); }
async function pollLive() {
  const sym = $('p-sym').value.trim().toUpperCase();
  if (liveBusy) return;
  if (!/^[A-Z.]{1,6}$/.test(sym)) { $('live').replaceChildren(); return; }
  liveBusy = true;
  try {
    const r = await window.api.price(sym);
    if (!r.ok) { $('live').replaceChildren(h('div', { class: 'warn' }, r.error)); return; }
    const d = r.data; lastLive = d;
    const age = d.tradeTime ? Math.round((Date.now() - new Date(d.tradeTime).getTime()) / 1000) : null;
    const stale = age === null || age > 20 * 60;
    const entry = Number($('p-entry').value), stop = Number($('p-stop').value), target = Number($('p-target').value);
    const dist = (v) => (v > 0 && d.price ? ((v / d.price - 1) * 100).toFixed(2).replace('.', ',') + ' %' : '–');
    const cards = [['Senaste pris', d.price == null ? '–' : money(d.price)], ['Bud / utbud', (d.bid ? money(d.bid) : '–') + ' / ' + (d.ask ? money(d.ask) : '–')],
      ['Mot entry', dist(entry)], ['Mot stop', dist(stop)], ['Mot mål', dist(target)]];
    $('live').replaceChildren(...cards.map(([k, v]) => h('div', { class: 'card' }, k, h('b', {}, v))),
      h('button', { onclick: () => { if (d.price) { $('p-entry').value = d.price.toFixed(2); calc(); } } }, 'Använd som entry'),
      h('span', {}, stale ? ' Marknaden verkar stängd eller handeln är gles (priset är gammalt).' : ` Uppdaterat för ${age} s sedan (IEX-data).`));
  } finally { liveBusy = false; }
}
$('p-sym').addEventListener('change', () => { if (liveTimer) pollLive(); });

// Konto
function renderCards(a) {
  $('acct').replaceChildren(
    ...[['Totalt värde', money(a.equity)], ['Kontanter', money(a.cash)], ['Köpkraft', money(a.buying_power)]]
      .map(([k, v]) => h('div', { class: 'card' }, k, h('b', {}, v))));
}
const sg = (n, str) => (Number(n) >= 0 ? '+' : '') + str;
function renderPositions(positions) {
  const pc = v => (Number(v) * 100).toFixed(2).replace('.', ',') + ' %';
  $('positions').replaceChildren(positions.length ? table(['Ticker', 'Antal', 'Snittpris', 'Aktuellt pris', 'Marknadsvärde', 'Vinst/förlust', 'Idag'],
    positions.map(p => ({ cells: [{ v: p.symbol }, { v: p.qty }, { v: money(p.avg_entry_price) }, { v: money(p.current_price) }, { v: money(p.market_value) },
      { v: `${sg(p.unrealized_pl, money(p.unrealized_pl))} (${sg(p.unrealized_plpc, pc(p.unrealized_plpc))})`, cls: p.unrealized_pl >= 0 ? 'pos' : 'neg' },
      { v: sg(p.change_today, pc(p.change_today)), cls: p.change_today >= 0 ? 'pos' : 'neg' }] }))) : h('p', {}, 'Inga positioner.'),
    h('p', {}, 'Live: uppdateras var 5:e sekund medan den här fliken är öppen. Senast ' + new Date().toLocaleTimeString('sv-SE') + '.'));
}
let keysOk = false, kontoBusy = false;
async function refreshAccount() {
  const d = await call(window.api.account(), $('refresh'));
  if (!d) return;
  keysOk = true;
  renderCards(d.account);
  renderPositions(d.positions);
  const flat = []; (function walk(o) { for (const x of o) { flat.push(x); if (x.legs) walk(x.legs); } })(d.orders);
  $('orders').replaceChildren(flat.length ? table(['Ticker', 'Sida', 'Typ', 'Antal', 'Pris', 'Status', ''],
    flat.map(o => ({ cells: [{ v: o.symbol }, { v: o.side }, { v: o.type }, { v: o.qty }, { v: o.limit_price || o.stop_price || '–' }, { v: o.status },
      { v: h('button', { onclick: async () => { if (await call(window.api.cancel(o.id))) { msg('Order avbruten'); refreshAccount(); } } }, 'Avbryt') }] }))) : h('p', {}, 'Inga öppna order.'));
}
$('refresh').addEventListener('click', refreshAccount);
// Live: enbart konto och positioner hämtas (inte order), så att avbryt-knappar inte byts ut mitt i ett klick.
setInterval(async () => {
  if (!keysOk || kontoBusy || document.hidden || $('konto').hidden) return;
  kontoBusy = true;
  try { const r = await window.api.positions(); if (r.ok) { renderCards(r.data.account); renderPositions(r.data.positions); } }
  finally { kontoBusy = false; }
}, 5000);

// Scanner
$('runscan').addEventListener('click', async () => {
  $('scanstatus').textContent = 'Skannar… det kan ta någon minut.';
  const d = await call(window.api.scan(), $('runscan'));
  $('scanstatus').textContent = d ? `Skannade ${d.scanned} aktier, ${d.results.length} träffar.` : '';
  if (!d) return;
  $('scanres').replaceChildren(table(['Ticker', 'Pris', 'Idag', 'Volym x', 'RSI', 'Signal'],
    d.results.map(r => ({ r, cells: [{ v: r.symbol }, { v: money(r.price) }, { v: r.changePct.toFixed(1) + ' %', cls: r.changePct >= 0 ? 'pos' : 'neg' },
      { v: r.volRatio.toFixed(1) }, { v: r.rsi == null ? '–' : r.rsi.toFixed(0) }, { v: r.signals.map(s => s.type).join(', ') }] })),
    row => {
      const r = row.r; const risk = (r.atr || r.price * 0.02) * 1.5;
      $('p-sym').value = r.symbol; $('p-entry').value = r.price.toFixed(2);
      $('p-stop').value = (r.price - risk).toFixed(2); $('p-target').value = (r.price + risk * 2).toFixed(2);
      showTab('plan'); msg('Förslag: stopp 1,5 x ATR under, mål 2 x risken över. Justera själv.');
    }));
});

// Backtest
const DEFAULT_TICKERS = 'AAPL MSFT NVDA AMZN GOOGL META TSLA AVGO JPM V MA UNH XOM JNJ WMT PG HD COST ORCL BAC KO PEP ABBV MRK CVX LLY CRM AMD NFLX ADBE TMO MCD CSCO ACN LIN ABT WFC DIS INTC QCOM TXN IBM CAT GE AMGN HON UNP LOW NEE PM RTX SPGI BA GS MS BLK SBUX DE T VZ PFE MMM C AXP NKE MDLZ GILD ADP BKNG CVS MO CB SO DUK USB TGT LMT COP SLB MU PYPL UBER SHOP ISRG NOW INTU AMAT LRCX KLAC MRVL PANW SNPS CDNS MAR HCA ZTS EL F GM'.split(' ').join(', ');
$('b-syms').value = DEFAULT_TICKERS;
const fx = (v, d = 2) => v == null ? '–' : Number(v).toFixed(d).replace('.', ',');
const pc1 = v => (v >= 0 ? '+' : '') + (v * 100).toFixed(1).replace('.', ',') + ' %';
$('b-go').addEventListener('click', async () => {
  $('b-status').textContent = 'Hämtar kurser och kör… första gången tar det en stund.';
  const d = await call(window.api.backtest({
    symbols: $('b-syms').value.split(/[\s,;]+/).filter(Boolean), years: $('b-years').value,
    params: { fast: $('b-fast').value, slow: $('b-slow').value, stopAtr: $('b-stop').value, rr: $('b-rr').value, riskPct: $('b-risk').value, slippageBps: $('b-slip').value, exitOnCross: $('b-cross').checked, trendFilter: $('b-trend').checked },
  }), $('b-go'));
  $('b-status').textContent = '';
  if (!d) return;
  const row = (name, x) => ({ cells: x.n ? [{ v: name }, { v: x.n }, { v: pct(x.winRate) }, { v: fx(x.avgWinR) + ' R' }, { v: fx(x.avgLossR) + ' R' },
    { v: (x.expectancyR >= 0 ? '+' : '') + fx(x.expectancyR) + ' R', cls: x.expectancyR >= 0 ? 'pos' : 'neg' }, { v: fx(x.profitFactor) }, { v: fx(x.avgDays, 1) + ' dagar' }] : [{ v: name }, { v: 0 }, { v: '–' }, { v: '–' }, { v: '–' }, { v: '–' }, { v: '–' }, { v: '–' }] });
  const day = t => String(t).slice(0, 10);
  const verdict = (d.first.n >= 30 && d.last.n >= 30)
    ? (d.first.expectancyR > 0 && d.last.expectancyR <= 0 ? 'Strategin gick bra i första delen men inte i sista. Det är ett typiskt tecken på att den inte håller framåt.'
      : d.last.expectancyR > 0 ? 'Sista delen har positivt förväntat värde per affär, vilket är en bättre signal. Kolla ändå att antalet affärer är stort och att det inte är några få aktier som drar upp resultatet.'
      : 'Varken första eller sista delen visar något positivt förväntat värde.')
    : 'För få affärer i någon av delarna för att dra några slutsatser.';
  $('b-res').replaceChildren(
    h('p', {}, `${d.symbols} av ${d.requested} aktier hade tillräckligt med historik. Period ${day(d.from)} till ${day(d.to)}. Delningen mellan första och sista delen sker ${day(d.cutDate)}.`),
    table(['Del', 'Affärer', 'Vinstchans', 'Snittvinst', 'Snittförlust', 'Förväntat per affär', 'Profit factor', 'Snitt tid'],
      [row('Första 60 %', d.first), row('Sista 40 %', d.last), row('Hela perioden', d.all)].map(r => r)),
    h('div', { class: 'warn' }, verdict),
    h('div', { class: 'cards' }, ...[['Strategin, median per aktie', pc1(d.medianReturn)], ['Strategin, snitt per aktie', pc1(d.meanReturn)], ['Bara köpa och behålla, median', pc1(d.medianBuyHold)],
      ['Bara köpa och behålla, snitt', pc1(d.meanBuyHold)], ['Aktier med vinst', pct(d.share)], ['Största nedgång, snitt', pct(d.avgMaxDD)]].map(([k, v]) => h('div', { class: 'card' }, k, h('b', {}, v)))),
    h('p', {}, 'R betyder det man riskerar i en affär. +1 R är lika mycket vinst som den planerade förlusten. Köpa och behålla jämför mot att bara äga aktien hela tiden.'),
    h('h3', {}, 'Bäst och sämst per aktie'),
    table(['Ticker', 'Strategin', 'Köpa och behålla', 'Affärer', 'Största nedgång'], [...d.perSymbol.slice(0, 8), ...d.perSymbol.slice(-8)].map(p => ({ cells: [{ v: p.symbol }, { v: pc1(p.ret), cls: p.ret >= 0 ? 'pos' : 'neg' }, { v: pc1(p.buyHold) }, { v: p.trades }, { v: pct(p.maxDD) }] }))));
});

// Rörelser
async function loadMovers(refresh) {
  $('m-status').textContent = 'Hämtar… första gången tar det några minuter.';
  const btn = refresh ? $('m-refresh') : $('m-go');
  const d = await call(window.api.movers({ period: $('m-period').value, minPrice: $('m-price').value, minDollarVolM: $('m-vol').value, refresh: !!refresh }), btn);
  if (!d) { $('m-status').textContent = ''; return; }
  const p = $('m-period').value;
  $('m-status').textContent = `${d.count} aktier klarar filtren (av ${d.scanned}). Data från ${new Date(d.cachedAt).toLocaleTimeString('sv-SE')}.`;
  const sign = v => (v >= 0 ? '+' : '') + (v * 100).toFixed(1).replace('.', ',') + ' %';
  const mk = rows => table(['Ticker', 'Pris', 'Förändring', 'Dygn', 'Vecka', 'Månad', 'Omsättning/dag'], rows.map(s => ({ s, cells: [
    { v: s.symbol }, { v: money(s.price) }, { v: sign(s[p]), cls: s[p] >= 0 ? 'pos' : 'neg' },
    ...['dag', 'vecka', 'manad'].map(k => ({ v: s[k] == null ? '–' : sign(s[k]), cls: s[k] >= 0 ? 'pos' : 'neg' })),
    { v: '$' + (s.dollarVol / 1e6).toFixed(1).replace('.', ',') + ' M' }] })),
    row => { $('p-sym').value = row.s.symbol; $('p-entry').value = row.s.price.toFixed(2); $('p-stop').value = ''; $('p-target').value = ''; showTab('plan'); msg('Fyll i stop och mål, eller använd AI-förslag för ' + row.s.symbol + '.'); });
  $('m-up').replaceChildren(mk(d.gainers)); $('m-down').replaceChildren(mk(d.losers));
}
$('m-go').addEventListener('click', () => loadMovers(false));
$('m-refresh').addEventListener('click', () => loadMovers(true));
$('m-period').addEventListener('change', () => { if ($('m-up').firstChild) loadMovers(false); });

// AI-förslag
$('runai').addEventListener('click', async () => {
  $('aistatus').textContent = 'Skannar och simulerar… tar några minuter.';
  const d = await call(window.api.ideas({ minWin: $('a-win').value, count: $('a-count').value, requireEv: $('a-ev').checked }), $('runai'));
  $('aistatus').textContent = d ? `Analyserade ${d.analyzed} aktier, ${d.tested} kombinationer, ${d.ideas.length} klarade gränsen.` : '';
  if (!d) return;
  $('aires').replaceChildren(d.ideas.length ? table(['Ticker', 'Entry', 'Stop', 'Mål', 'Vinst/risk', 'Vinstchans', 'Förlustchans', 'Öppen', 'Förväntat (R)'],
    d.ideas.map(i => ({ i, cells: [{ v: i.symbol }, { v: i.entry.toFixed(2) }, { v: i.stop.toFixed(2) }, { v: i.target.toFixed(2) }, { v: i.rr + ' : 1' },
      { v: pct(i.win) }, { v: pct(i.loss) }, { v: pct(i.open) }, { v: (i.evR >= 0 ? '+' : '') + i.evR.toFixed(2), cls: i.evR >= 0 ? 'pos' : 'neg' }] })),
    row => { const i = row.i; $('p-sym').value = i.symbol; $('p-entry').value = i.entry.toFixed(2); $('p-stop').value = i.stop.toFixed(2); $('p-target').value = i.target.toFixed(2); showTab('plan'); msg('Förslaget ligger i planeringen. Kör Time Machine för att se det i detalj.'); })
    : h('p', {}, 'Inget klarade gränsen. Sänk vinstchansen eller avmarkera kravet på positivt förväntat värde.'));
});

// Plan
const planInput = () => ({ symbol: $('p-sym').value.trim().toUpperCase(), entry: $('p-entry').value, stop: $('p-stop').value, target: $('p-target').value, riskPct: $('p-risk').value });
async function calc() {
  const p = await call(window.api.plan(planInput()));
  if (!p) return null;
  if (!p.ok) { $('planout').replaceChildren(h('div', { class: 'warn' }, p.errors.join(' '))); return null; }
  $('planout').replaceChildren(h('div', { class: 'cards' },
    ...[['Portfölj', money(p.equity)], ['Risk', p.riskPctUsed + ' % = ' + money(p.maxLossAllowed)], ['Antal aktier', p.qty], ['Kostnad', money(p.cost)], ['Största förlust', money(p.maxLossActual)], ['Största vinst', money(p.maxGain)], ['Vinst/risk', p.rr + ' : 1']]
      .map(([k, v]) => h('div', { class: 'card' }, k, h('b', {}, v)))),
    ...p.notes.map(n => h('div', { class: 'warn' }, n)));
  return p;
}
$('calc').addEventListener('click', calc);

$('tm').addEventListener('click', async () => {
  if (!(await calc())) return;
  const i = planInput();
  $('tmout').replaceChildren(h('p', {}, 'Hämtar historik och spelar upp dagen 10 000 gånger…'));
  const r = await call(window.api.timemachine(i), $('tm'));
  if (!r) { $('tmout').replaceChildren(); return; }
  const bar = (label, v, color) => h('div', { class: 'bars' }, label, h('div', { class: 'bar' }, h('i', { style: `width:${v * 100}%;background:${color}` })), pct(v));
  $('tmout').replaceChildren(
    bar('Mål nås först', r.target, '#2e8b57'), bar('Stopp nås först', r.stop, '#c0392b'), bar('Ingen nivå nås (öppen vid stängning)', r.open, '#555'),
    h('div', { class: 'warn' }, 'Detta är en simulering som slumpar om aktiens egna senaste femminutersrörelser. Den känner inte till nyheter, rapporter eller gap, och är inte en prognos eller en garanti.'));
  drawChart(r.paths, +i.entry, +i.stop, +i.target);
});
function drawChart(paths, entry, stop, target) {
  const c = $('chart'); c.hidden = false; const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  let lo = Math.min(stop, ...paths.map(p => Math.min(...p))), hi = Math.max(target, ...paths.map(p => Math.max(...p)));
  const pad = (hi - lo) * 0.05; lo -= pad; hi += pad;
  const Y = v => c.height - ((v - lo) / (hi - lo)) * c.height, n = paths[0].length - 1;
  g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,.12)';
  for (const p of paths) { g.beginPath(); p.forEach((v, k) => (k ? g.lineTo : g.moveTo).call(g, (k / n) * c.width, Y(v))); g.stroke(); }
  for (const [v, col, t] of [[target, '#2e8b57', 'MÅL'], [entry, '#111', 'ENTRY'], [stop, '#c0392b', 'STOP']]) {
    g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(0, Y(v)); g.lineTo(c.width, Y(v)); g.stroke();
    g.fillStyle = col; g.font = 'bold 13px sans-serif'; g.fillText(`${t} ${v.toFixed(2)}`, 6, Y(v) - 4);
  }
}

$('buy').addEventListener('click', async () => {
  const p = await calc(); if (!p) return;
  const i = planInput();
  if (!i.symbol) return msg('Ange en ticker.', true);
  let warn = '';
  try {
    const lp = await window.api.price(i.symbol);
    if (lp.ok && lp.data.price) {
      const dev = (lp.data.price / Number(i.entry) - 1) * 100;
      warn = `\nLivepris just nu: ${lp.data.price.toFixed(2)} $` + (Math.abs(dev) > 0.5 ? `\nOBS: ${dev.toFixed(1)} % från din entry. Ordern köper till marknadspris, så förlusten vid stopp kan bli större än planerat.` : '');
    }
  } catch {}
  const ok = confirm(`Lägga PAPER-order (låtsaspengar)?${warn}\n\nKöp ${p.qty} st ${i.symbol} till marknadspris\nStopp: ${i.stop}\nMål: ${i.target}\nStörsta förlust: ${money(p.maxLossActual)}`);
  if (!ok) return;
  const o = await call(window.api.order(i), $('buy'));
  if (o) { msg(`Order lagd (${o.status}). Se fliken Konto.`); refreshAccount(); }
});

// Investerare
(async () => {
  const f = await call(window.api.funds());
  if (f) $('fundsel').replaceChildren(...f.map(x => h('option', { value: x.cik }, x.name)));
})();
$('loadfund').addEventListener('click', async () => {
  $('fundstatus').textContent = 'Hämtar från SEC…';
  const d = await call(window.api.investor($('fundsel').value), $('loadfund'));
  $('fundstatus').textContent = '';
  if (!d) return;
  $('fundres').replaceChildren(
    h('p', {}, `${d.name}: rapport för ${d.period} (inlämnad ${d.filed}) jämförd med ${d.prevPeriod}.`),
    table(['Bolag', 'Förändring', 'Antal aktier', 'Skillnad'], d.changes.slice(0, 80).map(c => ({ cells: [
      { v: c.name }, { v: c.kind + (c.pct != null && c.kind !== 'SÅLT ALLT' ? ` (${c.pct.toFixed(0)} %)` : ''), cls: c.delta >= 0 ? 'pos' : 'neg' },
      { v: c.shares.toLocaleString('sv-SE') }, { v: (c.delta >= 0 ? '+' : '') + c.delta.toLocaleString('sv-SE') }] }))));
});

// Inställningar
(async () => {
  const s = await call(window.api.getSettings());
  if (s) { $('s-email').value = s.email; $('s-repo').value = s.repo; $('ver').textContent = s.version; $('savestatus').textContent = s.hasKeys ? 'Nycklar sparade.' : ''; if (!s.hasKeys) showTab('installningar'); else refreshAccount(); }
})();
$('save').addEventListener('click', async () => {
  const ok = await call(window.api.saveSettings({ key: $('s-key').value.trim(), secret: $('s-secret').value.trim(), email: $('s-email').value.trim(), repo: $('s-repo').value.trim() }));
  if (ok) { $('s-key').value = ''; $('s-secret').value = ''; $('savestatus').textContent = 'Sparat.'; refreshAccount(); }
});

// Uppdatering
$('upcheck').addEventListener('click', async () => {
  $('upstatus').textContent = 'Söker…'; $('upapply').hidden = true;
  const r = await call(window.api.updateCheck(), $('upcheck'));
  if (!r) { $('upstatus').textContent = ''; return; }
  $('upstatus').textContent = r.upToDate ? 'Du har senaste versionen.' : `Ny version ${r.remoteVersion} finns (${r.changed.length} filer ändras).`;
  $('upapply').hidden = r.upToDate;
});
$('upapply').addEventListener('click', async () => {
  $('upstatus').textContent = 'Uppdaterar…';
  const r = await call(window.api.updateApply(), $('upapply'));
  if (!r) { $('upstatus').textContent = ''; return; }
  $('upstatus').textContent = r.restart ? 'Klart. Appen startar om, ladda om sidan om några sekunder.' : 'Inget att uppdatera.';
  if (r.restart) setTimeout(() => location.reload(), 4000);
});
