'use strict';
// Rörelser över olika tidsperioder, räknat på dagsstaplar. Perioderna är handelsdagar.
const PERIODS = { dag: 1, vecka: 5, manad: 21, kvartal: 63 };

// bars: [{c,v}] äldst först. Returnerar nyckeltal eller null om för lite data.
function stats(symbol, bars) {
  if (!bars || bars.length < 22) return null;
  const n = bars.length, last = bars[n - 1].c;
  const prior = bars.slice(-21, -1);
  const dollarVol = prior.reduce((a, b) => a + b.c * b.v, 0) / prior.length;
  const out = { symbol, price: last, dollarVol, volRatio: prior.length && dollarVol ? (last * bars[n - 1].v) / dollarVol : null };
  for (const [k, p] of Object.entries(PERIODS)) out[k] = n > p && bars[n - 1 - p].c > 0 ? last / bars[n - 1 - p].c - 1 : null;
  return out;
}

// Rangordnar: största uppgångar och största nedgångar för vald period, efter filter på pris och omsättning.
function rank(list, { period = 'dag', minPrice = 5, minDollarVol = 5e6, top = 25 } = {}) {
  if (!(period in PERIODS)) throw new Error('Okänd period.');
  const ok = list.filter(s => s[period] != null && s.price >= minPrice && s.dollarVol >= minDollarVol);
  const sorted = [...ok].sort((a, b) => b[period] - a[period]);
  return { count: ok.length, gainers: sorted.slice(0, top), losers: sorted.slice(-top).reverse() };
}

module.exports = { PERIODS, stats, rank };
