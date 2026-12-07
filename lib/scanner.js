'use strict';
const { sma, rsi, atr } = require('./indicators');

// Analyserar en akties dagsstaplar (äldst först). Returnerar signal eller null.
// bar: {t,o,h,l,c,v}
function analyze(symbol, bars, opts = {}) {
  const minPrice = opts.minPrice ?? 5;
  const minDollarVol = opts.minDollarVol ?? 5e6;
  if (!bars || bars.length < 30) return null;
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  if (last.c < minPrice) return null;
  const closes = bars.map(b => b.c);
  const vols = bars.map(b => b.v);
  const avgVol = sma(vols.slice(0, -1), 20);
  if (!avgVol || avgVol * last.c < minDollarVol) return null;

  const prior20High = Math.max(...bars.slice(-21, -1).map(b => b.h));
  const volRatio = last.v / avgVol;
  const r = rsi(closes, 14);
  const a = atr(bars, 14);
  const signals = [];

  if (last.c > prior20High && volRatio >= 1.5) {
    signals.push({ type: 'breakout', note: `Stängde över 20-dagarshögsta (${prior20High.toFixed(2)}) på ${volRatio.toFixed(1)}x volym` });
  }
  if (r !== null && r < 30 && last.c > prev.c) {
    signals.push({ type: 'oversold-bounce', note: `RSI ${r.toFixed(0)} och dagens stängning över gårdagens` });
  }
  if (!signals.length) return null;
  return {
    symbol, price: last.c, rsi: r, atr: a, volRatio,
    changePct: (last.c / prev.c - 1) * 100,
    signals,
  };
}

async function scan(symbols, fetchBars, opts = {}, onProgress = () => {}) {
  const batch = opts.batch ?? 150;
  const out = [];
  for (let i = 0; i < symbols.length; i += batch) {
    const chunk = symbols.slice(i, i + batch);
    const map = await fetchBars(chunk);
    for (const s of chunk) {
      const res = analyze(s, map[s], opts);
      if (res) out.push(res);
    }
    onProgress(Math.min(i + batch, symbols.length), symbols.length);
  }
  out.sort((a, b) => b.volRatio - a.volRatio);
  return out;
}

module.exports = { analyze, scan };
