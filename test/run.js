'use strict';
const assert = require('assert');
const { rsi, atr } = require('../lib/indicators');
const { analyze, scan } = require('../lib/scanner');
const { buildPlan } = require('../lib/plan');
const { simulate, intradayReturns, rng } = require('../lib/timemachine');
const { parseInfoTable, diffHoldings } = require('../lib/edgar');
const { Alpaca } = require('../lib/alpaca');

// RSI: stigande serie => 100, fallande => 0
assert.strictEqual(rsi(Array.from({ length: 30 }, (_, i) => i + 1)), 100);
assert.ok(rsi(Array.from({ length: 30 }, (_, i) => 30 - i)) < 1);

// Plan: portfölj 100 000 $, risk 1 % = 1000 $, stopp-avstånd 5,86 $ => 170 aktier, men max 25 % av portföljen = 68 st
let p = buildPlan({ entry: 364.18, stop: 358.32, target: 370.04, equity: 100000, riskPct: 1 });
assert.ok(p.ok); assert.strictEqual(p.qty, 68); assert.ok(p.maxLossActual <= 1000); assert.strictEqual(p.maxLossAllowed, 1000);
// Hög risk kapas vid 2 %
p = buildPlan({ entry: 100, stop: 90, target: 120, equity: 100000, riskPct: 10 });
assert.strictEqual(p.riskPctUsed, 2); assert.ok(p.maxLossActual <= 2000);
// Liten portfölj: 1 % av 1000 $ = 10 $, stopp-avstånd 20 $ => ingen aktie
assert.ok(!buildPlan({ entry: 400, stop: 380, target: 440, equity: 1000, riskPct: 1 }).ok);
assert.ok(!buildPlan({ entry: 10, stop: 11, target: 12, equity: 1e5, riskPct: 1 }).ok);
assert.ok(!buildPlan({ entry: 10, stop: 9, target: 9.5, equity: 1e5, riskPct: 1 }).ok);
assert.ok(!buildPlan({ entry: 10, stop: 9, target: 12, riskPct: 1 }).ok, 'saknad portfölj ska ge fel');
assert.strictEqual(buildPlan({ entry: 100, stop: 99, target: 102, equity: 100000, riskPct: 1, buyingPower: 500 }).qty, 5);

// Scanner: bygg en breakout
const mk = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const flat = mk(40, i => ({ t: '2026-01-01', o: 50, h: 51, l: 49, c: 50, v: 1e6 }));
flat.push({ t: 'x', o: 50, h: 56, l: 50, c: 55, v: 3e6 });
const a = analyze('BRK', flat);
assert.ok(a && a.signals[0].type === 'breakout', 'breakout ska hittas');
assert.strictEqual(analyze('LOW', flat.map(b => ({ ...b, c: 2, h: 2.1, l: 1.9 }))), null, 'pennyaktier ska filtreras');
(async () => {
  const res = await scan(['BRK', 'NOPE'], async chunk => ({ BRK: flat, NOPE: flat.slice(0, 10) }), {}, () => {});
  assert.deepStrictEqual(res.map(r => r.symbol), ['BRK']);

  // Time Machine: syntetisk slumpvandring, symmetriska nivåer => ungefär lika sannolikt mål som stopp
  const r0 = rng(7); const rets = mk(2000, () => (r0() - 0.5) * 0.004);
  const sim = simulate({ entry: 100, stop: 99, target: 101, returns: rets, runs: 4000, seed: 3 });
  assert.ok(Math.abs(sim.target + sim.stop + sim.open - 1) < 1e-9);
  assert.ok(Math.abs(sim.target - sim.stop) < 0.05, `skev fördelning ${sim.target} vs ${sim.stop}`);
  assert.strictEqual(sim.paths.length, 200);
  // Samma seed => samma resultat
  assert.strictEqual(simulate({ entry: 100, stop: 99, target: 101, returns: rets, runs: 500, seed: 9 }).target,
                     simulate({ entry: 100, stop: 99, target: 101, returns: rets, runs: 500, seed: 9 }).target);
  // Nattgap räknas inte med
  const ir = intradayReturns([{ t: '2026-01-01T20:55:00Z', c: 100 }, { t: '2026-01-02T14:30:00Z', c: 150 }, { t: '2026-01-02T14:35:00Z', c: 151 }]);
  assert.strictEqual(ir.length, 1);

  // 13F-parser och diff
  const xml = (n, c, s) => `<infoTable><nameOfIssuer>${n}</nameOfIssuer><cusip>${c}</cusip><value>1</value><shrsOrPrnAmt><sshPrnamt>${s}</sshPrnamt><sshPrnamtType>SH</sshPrnamtType></shrsOrPrnAmt></infoTable>`;
  const prev = parseInfoTable('<informationTable>' + xml('APPLE INC', 'A1', 100) + xml('COCA COLA', 'C1', 50) + xml('OLD CO', 'O1', 10) + '</informationTable>');
  const cur = parseInfoTable('<ns1:informationTable>' + xml('APPLE INC', 'A1', 60) + xml('COCA COLA', 'C1', 50) + xml('NEW CO', 'N1', 5) + '</ns1:informationTable>'.replace(/ns1:/g, ''));
  const d = diffHoldings(prev, cur);
  const kinds = Object.fromEntries(d.map(x => [x.name, x.kind]));
  assert.deepStrictEqual(kinds, { 'NEW CO': 'NY', 'OLD CO': 'SÅLT ALLT', 'APPLE INC': 'MINSKAT' });

  // Alpaca: bekräfta att order går mot paper-adressen och har rätt form
  const calls = [];
  const fake = async (url, init) => { calls.push({ url, init }); return { ok: true, text: async () => '{"status":"accepted"}' }; };
  const al = new Alpaca('k', 's', fake);
  await al.placeBracketBuy({ symbol: 'TSLA', qty: 8, target: 370.04, stop: 358.32 });
  assert.ok(calls[0].url.startsWith('https://paper-api.alpaca.markets/v2/orders'));
  const body = JSON.parse(calls[0].init.body);
  assert.strictEqual(body.side, 'buy'); assert.strictEqual(body.order_class, 'bracket');
  assert.strictEqual(body.take_profit.limit_price, '370.04'); assert.strictEqual(body.stop_loss.stop_price, '358.32');
  console.log('Alla tester gick igenom.');
})().catch(e => { console.error('FEL:', e.message); process.exit(1); });
// 429-test: första svaret 429, andra OK
(async () => {
  let n = 0;
  const f = async () => (++n === 1 ? { ok: false, status: 429, headers: { get: () => '0.01' }, text: async () => '{"message":"too many"}' } : { ok: true, status: 200, headers: { get: () => null }, text: async () => '{"bars":{}}' });
  const al = new Alpaca('k', 's', f); al.minGap = 0;
  await al.bars(['A'], '1Day', {});
  assert.strictEqual(n, 2);
  console.log('429-test OK');
})();

// Förslagsmotorn: symmetriskt brus => förväntat värde nära noll för alla kombinationer
(() => {
  const { ideasFor, filterIdeas } = require('../lib/ideas');
  const r0 = rng(11); const rets = Array.from({ length: 3000 }, () => (r0() - 0.5) * 0.004);
  const all = ideasFor({ symbol: 'T', entry: 100, atr: 2, returns: rets, runs: 1500 });
  assert.strictEqual(all.length, 16);
  assert.ok(all.every(i => Math.abs(i.win + i.loss + i.open - 1) < 1e-9));
  assert.ok(all.every(i => Math.abs(i.evR) < 0.2), 'inget överläge i brus: ' + all.map(i => i.evR.toFixed(2)));
  const hi = filterIdeas(all, { minWin: 0.6 });
  assert.ok(hi.every(i => i.win >= 0.6));
  assert.ok(filterIdeas(all, { minWin: 0.01, requirePositiveEv: true }).every(i => i.evR > 0));
  console.log('Förslagstest OK (förväntat värde i brus: ' + Math.min(...all.map(i => i.evR)).toFixed(2) + ' till ' + Math.max(...all.map(i => i.evR)).toFixed(2) + ')');
})();

// Uppdateraren: ändrade filer hämtas, checksumma kontrolleras, farliga sökvägar nekas
(async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const updater = require('../lib/updater');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hb-'));
  fs.mkdirSync(path.join(root, 'lib'));
  fs.writeFileSync(path.join(root, 'lib/a.js'), 'gammal');
  fs.writeFileSync(path.join(root, 'lib/same.js'), 'samma');
  const files = { 'lib/a.js': 'ny', 'lib/same.js': 'samma', 'renderer/new.js': 'helt ny' };
  const manifest = fs => ({ version: '9.9.9', files: Object.entries(fs).map(([p, c]) => ({ path: p, sha256: updater.sha(Buffer.from(c)) })) });
  const mkFetch = (m, bodies) => async url => {
    const p = url.split('/main/')[1].split('?')[0];
    if (p === 'manifest.json') return { ok: true, status: 200, json: async () => m };
    return bodies[p] === undefined ? { ok: false, status: 404 } : { ok: true, status: 200, arrayBuffer: async () => Buffer.from(bodies[p]) };
  };
  const c = await updater.check({ repo: 'a/b', root, localVersion: '0', fetchImpl: mkFetch(manifest(files), files) });
  assert.deepStrictEqual(c.changed.sort(), ['lib/a.js', 'renderer/new.js']);
  const r = await updater.apply({ repo: 'a/b', root, fetchImpl: mkFetch(manifest(files), files) });
  assert.deepStrictEqual(r.updated.sort(), ['lib/a.js', 'renderer/new.js']);
  assert.strictEqual(fs.readFileSync(path.join(root, 'lib/a.js'), 'utf8'), 'ny');
  assert.strictEqual(fs.readFileSync(path.join(root, 'renderer/new.js'), 'utf8'), 'helt ny');
  // Fel checksumma => inget skrivs
  fs.writeFileSync(path.join(root, 'lib/a.js'), 'gammal');
  await assert.rejects(updater.apply({ repo: 'a/b', root, fetchImpl: mkFetch(manifest(files), { ...files, 'lib/a.js': 'MANIPULERAD' }) }), /Checksumman/);
  assert.strictEqual(fs.readFileSync(path.join(root, 'lib/a.js'), 'utf8'), 'gammal');
  // Farliga sökvägar
  for (const bad of ['../evil.js', 'lib/../../evil.js', '/etc/passwd', 'settings.json', 'node_modules/x.js']) {
    await assert.rejects(updater.check({ repo: 'a/b', root, fetchImpl: mkFetch(manifest({ [bad]: 'x' }), {}) }), /Ogiltig fil/, bad);
  }
  await assert.rejects(updater.check({ repo: 'inte ett repo', root, fetchImpl: mkFetch({}, {}) }), /ägare\/namn/);
  console.log('Uppdaterartester OK');
})().catch(e => { console.error('FEL (uppdaterare):', e.message); process.exit(1); });

// Snapshot-parsning
(async () => {
  const f = async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ TSLA: { latestTrade: { p: 364.2, t: '2026-12-07T20:00:00Z' }, latestQuote: { bp: 364.1, ap: 364.3 }, prevDailyBar: { c: 360 } } }) });
  const al = new Alpaca('k', 's', f); al.minGap = 0;
  const s = await al.snapshot('TSLA');
  assert.deepStrictEqual([s.price, s.bid, s.ask, s.prevClose], [364.2, 364.1, 364.3, 360]);
  await assert.rejects(al.snapshot('NOPE'), /Hittade inget pris/);
  console.log('Snapshot-test OK');
})();

// Rörelser
(() => {
  const mv = require('../lib/movers');
  const mk = (start, step, n = 70, v = 2e6) => Array.from({ length: n }, (_, i) => ({ c: start + step * i, v }));
  const list = [mv.stats('UP', mk(10, 0.5)), mv.stats('DOWN', mk(60, -0.5)), mv.stats('FLAT', mk(20, 0)), mv.stats('PENNY', mk(1, 0.01)), mv.stats('KORT', mk(10, 1, 10)), mv.stats('ILLIK', mk(30, 0.5, 70, 100))].filter(Boolean);
  assert.strictEqual(list.length, 5, 'för kort historik ska ge null');
  const r = mv.rank(list, { period: 'vecka', minPrice: 5, minDollarVol: 5e6 });
  assert.strictEqual(r.gainers[0].symbol, 'UP'); assert.strictEqual(r.losers[0].symbol, 'DOWN');
  const sy = r.gainers.concat(r.losers).map(x => x.symbol);
  assert.ok(!sy.includes('PENNY') && !sy.includes('ILLIK'), 'pris- och omsättningsfilter');
  const up = list[0]; assert.ok(Math.abs(up.vecka - (up.price / (up.price - 2.5) - 1)) < 1e-9);
  assert.throws(() => mv.rank(list, { period: 'x' }));
  console.log('Rörelsetest OK');
})();

// Backtest-motorn
(() => {
  const { runSymbol, backtest } = require('../lib/backtest');
  const { ema } = require('../lib/indicators');
  // EMA: samma som SMA-seedad definition
  assert.deepStrictEqual(ema([1, 2, 3, 4], 2).map(x => x && +x.toFixed(4)), [null, 1.5, 2.5, 3.5]);
  const day = i => new Date(Date.UTC(2024, 0, 1) + i * 86400e3).toISOString();
  const bar = (i, o, h, l, c) => ({ t: day(i), o, h, l, c, v: 1e6 });
  // Konstruerad serie: lång nedgång, sedan stark uppgång (ger uppåtkorsning), sedan fall
  const closes = [];
  for (let i = 0; i < 60; i++) closes.push(100 - i * 0.3);
  for (let i = 0; i < 40; i++) closes.push(82 + i * 0.8);
  for (let i = 0; i < 40; i++) closes.push(114 - i * 1.5);
  const bars = closes.map((c, i) => bar(i, c, c + 1, c - 1, c));
  const r = runSymbol('X', bars, { fast: 5, slow: 15, atrLen: 10, stopAtr: 2, rr: 3, slippageBps: 0, exitOnCross: true });
  assert.ok(r.trades.length >= 1, 'minst en affär');
  // Ingen framtidsblick: första köpet sker på en stapel EFTER signalen, till den stapelns öppning
  const t = r.trades[0]; const ei = bars.findIndex(b => b.t === t.entryDate);
  assert.ok(ei > 60, 'köp först efter uppåtvändningen');
  // Slippage och kostnad ska minska utfallet
  const rc = runSymbol('X', bars, { fast: 5, slow: 15, atrLen: 10, stopAtr: 2, rr: 3, slippageBps: 50, exitOnCross: true });
  assert.ok(rc.ret < r.ret, 'slippage ger sämre resultat');
  // Lucka under stoppet fylls på öppningskursen, inte på stoppnivån, och R blir sämre än -1
  const g = closes.slice(0, 100).map((c, i) => bar(i, c, c + 1, c - 1, c));
  const sig = runSymbol('G', g, { fast: 5, slow: 15, atrLen: 10, stopAtr: 1, rr: 5, slippageBps: 0, exitOnCross: false });
  if (sig.trades.length) { const idx = g.findIndex(b => b.t === sig.trades[0].entryDate); g[idx + 2] = bar(idx + 2, g[idx].o * 0.7, g[idx].o * 0.71, g[idx].o * 0.69, g[idx].o * 0.7);
    const gap = runSymbol('G', g.slice(0, idx + 5), { fast: 5, slow: 15, atrLen: 10, stopAtr: 1, rr: 5, slippageBps: 0, exitOnCross: false });
    assert.ok(gap.trades[0].reason === 'stop-gap' && gap.trades[0].r < -1, 'gap: ' + JSON.stringify(gap.trades[0])); }
  // Sammanställning och uppdelning
  const bt = backtest({ A: bars, B: bars }, { fast: 5, slow: 15, atrLen: 10, slippageBps: 0 });
  assert.strictEqual(bt.symbols, 2); assert.strictEqual(bt.all.n, bt.first.n + bt.last.n);
  assert.strictEqual(backtest({ SHORT: bars.slice(0, 20) }, {}).symbols, 0);
  console.log('Backtesttest OK');
})();

// Börstid
(() => {
  const { barsLeftToday } = require('../lib/market');
  assert.strictEqual(barsLeftToday(new Date('2026-12-07T20:00:00Z')), 12);   // 15:00 NY => 60 min kvar = 12 staplar
  assert.strictEqual(barsLeftToday(new Date('2026-12-07T14:30:00Z')), 78);   // 09:30 NY => hel dag
  assert.strictEqual(barsLeftToday(new Date('2026-12-07T22:00:00Z')), 78);   // 17:00 NY, stängt
  assert.strictEqual(barsLeftToday(new Date('2026-12-05T17:00:00Z')), 78);   // lördag
  console.log('Börstidstest OK');
})();
