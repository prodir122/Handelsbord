'use strict';
const { ema, atrSeries } = require('./indicators');

// Backtest av EMA-korsning (endast köp/long) på dagsstaplar. Ingen "framtidsblick":
//  - signal bildas på stängningen av stapel t, köp sker på ÖPPNINGEN av t+1 (plus slippage)
//  - stopp = entry - stopAtr * ATR(vid signalen), mål = entry + rr * risken
//  - luckor: öppnar kursen under stoppet fylls stoppen på öppningskursen (inte på stoppnivån)
//  - träffas både stopp och mål på samma stapel antas stoppet (försiktigt)
//  - utgång vid nedåtkorsning (om exitOnCross), säljs på nästa öppning
//  - storlek: riskPct % av kapitalet riskeras, högst maxPosPct % av kapitalet i aktien
const DEFAULTS = { fast: 9, slow: 21, atrLen: 14, stopAtr: 2, rr: 2, riskPct: 1, maxPosPct: 25, slippageBps: 5, exitOnCross: true, trendFilter: false, trendLen: 200, startEquity: 100000 };

function runSymbol(symbol, bars, opt) {
  const o = { ...DEFAULTS, ...opt };
  const n = bars.length, trades = [];
  const closes = bars.map(b => b.c);
  const f = ema(closes, o.fast), s = ema(closes, o.slow), a = atrSeries(bars, o.atrLen), tr = o.trendFilter ? ema(closes, o.trendLen) : null;
  const slip = o.slippageBps / 10000;
  let equity = o.startEquity, peak = equity, maxDD = 0;
  let pos = null; // {entry, stop, target, qty, risk, i}
  const warm = Math.max(o.slow, o.atrLen, o.trendFilter ? o.trendLen : 0) + 1;
  const close = (price, i, reason) => {
    const exit = price * (1 - slip);
    const pnl = (exit - pos.entry) * pos.qty;
    trades.push({ symbol, entryDate: bars[pos.i].t, exitDate: bars[i].t, r: pnl / (pos.risk * pos.qty), pnlPct: pnl / pos.equityAtEntry, days: i - pos.i, reason });
    equity += pnl; peak = Math.max(peak, equity); maxDD = Math.max(maxDD, (peak - equity) / peak); pos = null;
  };
  let pendingEntry = null, pendingExit = false; // beslutade på stängning, genomförs på nästa öppning
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    // 1) Genomför beslut från gårdagens stängning på dagens öppning
    if (pendingExit && pos) { close(b.o, i, 'cross'); }
    pendingExit = false;
    if (pendingEntry && !pos) {
      const entry = b.o * (1 + slip), risk = pendingEntry.atr * o.stopAtr;
      let qty = Math.floor((equity * o.riskPct / 100) / risk);
      qty = Math.min(qty, Math.floor((equity * o.maxPosPct / 100) / entry));
      if (qty >= 1 && risk > 0 && entry - risk > 0) pos = { entry, stop: entry - risk, target: entry + o.rr * risk, qty, risk, i, equityAtEntry: equity };
    }
    pendingEntry = null;
    // 2) Stopp och mål under dagen (inklusive inträdesdagen)
    if (pos) {
      if (b.o <= pos.stop) close(b.o, i, 'stop-gap');
      else if (b.l <= pos.stop) close(pos.stop, i, 'stop');
      else if (b.h >= pos.target) close(b.o >= pos.target ? b.o : pos.target, i, 'target');
    }
    // 3) Nya signaler på dagens stängning (verkställs imorgon)
    if (i < warm || f[i] == null || s[i] == null || f[i - 1] == null || s[i - 1] == null || a[i] == null) continue;
    const up = f[i - 1] <= s[i - 1] && f[i] > s[i], down = f[i - 1] >= s[i - 1] && f[i] < s[i];
    if (!pos && up && (!tr || b.c > tr[i])) pendingEntry = { atr: a[i] };
    if (pos && down && o.exitOnCross) pendingExit = true;
  }
  if (pos) close(bars[n - 1].c, n - 1, 'slut'); // stäng öppen position på sista kursen
  const ret = equity / o.startEquity - 1;
  return { symbol, trades, ret, maxDD, buyHold: bars[n - 1].c / bars[0].c - 1, bars: n };
}

function summarize(trades) {
  const n = trades.length;
  if (!n) return { n: 0 };
  const wins = trades.filter(t => t.r > 0), losses = trades.filter(t => t.r <= 0);
  const sum = a => a.reduce((x, y) => x + y, 0);
  const gw = sum(wins.map(t => t.r)), gl = -sum(losses.map(t => t.r));
  return {
    n, winRate: wins.length / n,
    avgWinR: wins.length ? gw / wins.length : 0, avgLossR: losses.length ? -gl / losses.length : 0,
    expectancyR: sum(trades.map(t => t.r)) / n, profitFactor: gl > 0 ? gw / gl : null,
    avgDays: sum(trades.map(t => t.days)) / n,
  };
}
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Kör alla aktier och delar affärerna i en första del (utveckling) och en sista del (kontroll).
function backtest(barsBySymbol, opt = {}, splitFrac = 0.6) {
  const per = [];
  for (const [sym, bars] of Object.entries(barsBySymbol)) {
    if (bars && bars.length > Math.max(opt.slow || 21, opt.trendFilter ? (opt.trendLen || 200) : 0) + 30) per.push(runSymbol(sym, bars, opt));
  }
  const all = per.flatMap(p => p.trades);
  const allDates = Object.values(barsBySymbol).filter(b => b && b.length).flatMap(b => [b[0].t, b[b.length - 1].t]).sort();
  const t0 = new Date(allDates[0]).getTime(), t1 = new Date(allDates[allDates.length - 1]).getTime();
  const cut = new Date(t0 + (t1 - t0) * splitFrac).toISOString();
  return {
    symbols: per.length, cutDate: cut, from: allDates[0], to: allDates[allDates.length - 1],
    all: summarize(all),
    first: summarize(all.filter(t => t.entryDate < cut)),
    last: summarize(all.filter(t => t.entryDate >= cut)),
    medianReturn: median(per.map(p => p.ret)), meanReturn: per.reduce((a, p) => a + p.ret, 0) / (per.length || 1),
    medianBuyHold: median(per.map(p => p.buyHold)), meanBuyHold: per.reduce((a, p) => a + p.buyHold, 0) / (per.length || 1),
    share: per.filter(p => p.ret > 0).length / (per.length || 1),
    avgMaxDD: per.reduce((a, p) => a + p.maxDD, 0) / (per.length || 1),
    perSymbol: per.map(p => ({ symbol: p.symbol, ret: p.ret, buyHold: p.buyHold, trades: p.trades.length, maxDD: p.maxDD })).sort((a, b) => b.ret - a.ret),
  };
}
module.exports = { backtest, runSymbol, summarize, DEFAULTS };
