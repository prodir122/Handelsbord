'use strict';
const path = require('path');
const fs = require('fs');
const settings = require('./settings');
const { Alpaca } = require('./alpaca');
const { scan } = require('./scanner');
const { buildPlan } = require('./plan');
const { simulate, intradayReturns } = require('./timemachine');
const { FUNDS, fundChanges } = require('./edgar');
const { ideasFor, filterIdeas } = require('./ideas');
const updater = require('./updater');
const movers = require('./movers');

const root = path.join(__dirname, '..');
const config = () => { try { return JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8')); } catch { return {}; } };
const version = () => JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const repoOf = () => settings.load().repo || config().repo || '';

function client() {
  const s = settings.load();
  if (!s.key || !s.secret) throw new Error('Lägg först in dina Alpaca paper-nycklar under Inställningar.');
  return new Alpaca(s.key, s.secret);
}
// Portföljens värde och köpkraft hämtas från paper-kontot så att risken alltid räknas på riktiga siffror.
async function withAccount(p) {
  const a = await client().account();
  return { ...p, equity: Number(a.equity), buyingPower: Number(a.buying_power) };
}
const daysAgo = n => new Date(Date.now() - n * 86400e3).toISOString();
const delayed = () => new Date(Date.now() - 16 * 60 * 1000).toISOString(); // gratisdata får inte vara helt färsk

let moversCache = null;
const handlers = {
  async 'settings:get'() { const s = settings.load(); return { hasKeys: !!(s.key && s.secret), email: s.email, repo: s.repo || config().repo || '', version: version() }; },
  async 'settings:save'(s) {
    const old = settings.load(); // tomma fält betyder "behåll det som finns"
    settings.save({ ...old, key: s.key || old.key, secret: s.secret || old.secret, email: s.email ?? old.email, repo: s.repo ?? old.repo });
    return true;
  },
  async account() {
    const c = client();
    const [account, positions, orders] = await Promise.all([c.account(), c.positions(), c.orders()]);
    return { account, positions, orders };
  },
  async positions() {
    const c = client();
    const [account, positions] = await Promise.all([c.account(), c.positions()]);
    return { account, positions };
  },
  async scan() {
    const c = client();
    const symbols = await c.symbols();
    const results = await scan(symbols, chunk => c.bars(chunk, '1Day', { start: daysAgo(70), end: delayed() }));
    return { scanned: symbols.length, results: results.slice(0, 100) };
  },
  async ideas({ minWin, requireEv, count }) {
    const c = client();
    const symbols = await c.symbols();
    const found = (await scan(symbols, chunk => c.bars(chunk, '1Day', { start: daysAgo(70), end: delayed() }))).slice(0, Math.min(Number(count) || 12, 30));
    const bars = await c.bars(found.map(f => f.symbol), '5Min', { start: daysAgo(60), end: delayed() });
    let all = [];
    for (const f of found) {
      const b = (bars[f.symbol] || []).map(x => ({ t: x.t, c: x.c }));
      const returns = intradayReturns(b);
      if (returns.length < 200 || !f.atr) continue;
      all = all.concat(ideasFor({ symbol: f.symbol, entry: b[b.length - 1].c, atr: f.atr, returns }).map(i => ({ ...i, signal: f.signals.map(x => x.type).join(', ') })));
    }
    const kept = filterIdeas(all, { minWin: Number(minWin) / 100, requirePositiveEv: !!requireEv });
    return { analyzed: found.length, tested: all.length, ideas: kept.slice(0, 40) };
  },
  async price(symbol) {
    const sym = String(symbol || '').trim().toUpperCase();
    if (!/^[A-Z.]{1,6}$/.test(sym)) throw new Error('Ogiltig ticker.');
    return client().snapshot(sym);
  },
  // Hämtar dagsstaplar för alla aktier en gång och sparar nyckeltalen i 15 minuter.
  // Då går det snabbt att byta period och filter.
  async movers({ period, minPrice, minDollarVolM, refresh }) {
    const fresh = moversCache && Date.now() - moversCache.at < 15 * 60 * 1000;
    if (!fresh || refresh) {
      const c = client();
      const symbols = await c.symbols();
      const list = [];
      for (let i = 0; i < symbols.length; i += 120) {
        const chunk = symbols.slice(i, i + 120);
        const map = await c.bars(chunk, '1Day', { start: daysAgo(110), end: delayed() });
        for (const sym of chunk) { const st = movers.stats(sym, (map[sym] || []).map(b => ({ c: b.c, v: b.v }))); if (st) list.push(st); }
      }
      moversCache = { at: Date.now(), list, scanned: symbols.length };
    }
    const r = movers.rank(moversCache.list, { period, minPrice: Number(minPrice) || 0, minDollarVol: (Number(minDollarVolM) || 0) * 1e6 });
    return { ...r, scanned: moversCache.scanned, cachedAt: moversCache.at };
  },
  async plan(p) { return buildPlan(await withAccount(p)); },
  async timemachine({ symbol, entry, stop, target }) {
    const map = await client().bars([symbol], '5Min', { start: daysAgo(60), end: delayed() });
    const returns = intradayReturns((map[symbol] || []).map(b => ({ t: b.t, c: b.c })));
    return simulate({ entry, stop, target, returns, barsLeft: 78, runs: 10000 });
  },
  async order(o) {
    const plan = buildPlan(await withAccount(o)); // räknas om här med färska siffror, litar inte på skärmen
    if (!plan.ok) throw new Error(plan.errors.join(' '));
    return client().placeBracketBuy({ symbol: String(o.symbol).toUpperCase(), qty: plan.qty, target: o.target, stop: o.stop });
  },
  async cancel(id) { await client().cancelOrder(id); return true; },
  async funds() { return FUNDS; },
  async investor(cik) {
    const s = settings.load();
    if (!s.email) throw new Error('SEC kräver kontaktuppgift. Fyll i din e-postadress under Inställningar (den skickas bara till SEC som User-Agent).');
    return fundChanges(cik, `Handelsbord ${s.email}`);
  },
  async 'update:check'() { return updater.check({ repo: repoOf(), branch: config().branch || 'main', root, localVersion: version() }); },
  async 'update:apply'() {
    const r = await updater.apply({ repo: repoOf(), branch: config().branch || 'main', root });
    return { ...r, restart: r.updated.length > 0 };
  },
};
module.exports = { handlers };
