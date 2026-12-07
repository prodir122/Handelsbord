'use strict';
const { simulate } = require('./timemachine');

// Rutnät av stopp-avstånd (i multiplar av dagens ATR) och vinst/risk-förhållanden som provas för varje aktie.
const STOP_MULTS = [0.3, 0.5, 0.75, 1.0];
const RRS = [1, 1.5, 2, 3];

// Provar alla kombinationer för en aktie med Time Machine-simuleringen.
function ideasFor({ symbol, entry, atr, returns, runs = 2000, seed = 1, barsLeft = 78 }) {
  const out = [];
  for (const m of STOP_MULTS) for (const rr of RRS) {
    const risk = atr * m;
    const stop = entry - risk, target = entry + risk * rr;
    if (stop <= 0 || risk < 0.01) continue;
    const r = simulate({ entry, stop, target, returns, runs, seed, barsLeft, samplePaths: 0 });
    out.push({
      symbol, entry, stop, target, stopMult: m, rr,
      win: r.target, loss: r.stop, open: r.open,
      evR: r.avgPnl / risk, // förväntat resultat i "risk-enheter" (1 R = det man riskerar)
    });
  }
  return out;
}

// Filtrerar på lägsta vinstchans (0-1). Valfritt: kräv positivt förväntat värde. Sorterar bäst först.
function filterIdeas(ideas, { minWin = 0.5, requirePositiveEv = false } = {}) {
  return ideas
    .filter(i => i.win >= minWin && (!requirePositiveEv || i.evR > 0))
    .sort((a, b) => b.evR - a.evR || b.win - a.win);
}

module.exports = { ideasFor, filterIdeas, STOP_MULTS, RRS };
