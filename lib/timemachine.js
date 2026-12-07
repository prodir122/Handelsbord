'use strict';

// Enkel seedbar slumpgenerator (mulberry32) så att tester blir reproducerbara.
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tar fram 5-minuters log-avkastningar ur historiska staplar (äldst först, c = stängning).
// Hoppar över nattgap så att bara intradag-rörelser används.
function intradayReturns(bars) {
  const rets = [];
  for (let i = 1; i < bars.length; i++) {
    const d0 = bars[i - 1].t.slice(0, 10), d1 = bars[i].t.slice(0, 10);
    if (d0 !== d1) continue;
    rets.push(Math.log(bars[i].c / bars[i - 1].c));
  }
  return rets;
}

// Spelar upp resten av dagen `runs` gånger genom att dra slumpmässigt (bootstrap) ur historiska returns.
// Resultatet visar vilken nivå som nås först: mål, stopp eller ingen (öppen vid stängning).
function simulate({ entry, stop, target, returns, barsLeft = 78, runs = 10000, seed = 1, samplePaths = 200 }) {
  if (!returns || returns.length < 50) throw new Error('För lite historik för simuleringen (minst 50 femminutersstaplar).');
  const rand = rng(seed);
  let hitTarget = 0, hitStop = 0, open = 0, pnlSum = 0;
  const paths = [];
  const n = returns.length;
  let p = entry;
  for (let r = 0; r < runs; r++) {
    p = entry; let outcome = 'open';
    const keep = r < samplePaths;
    const path = keep ? [p] : null;
    for (let k = 0; k < barsLeft; k++) {
      p *= Math.exp(returns[Math.floor(rand() * n)]);
      if (keep) path.push(p);
      if (outcome === 'open') {
        // Om båda nivåerna skulle nås på samma stapel räknas stopp (försiktigt antagande).
        if (p <= stop) outcome = 'stop';
        else if (p >= target) outcome = 'target';
        if (outcome !== 'open' && !keep) break;
      }
    }
    if (outcome === 'target') { hitTarget++; pnlSum += target - entry; }
    else if (outcome === 'stop') { hitStop++; pnlSum += stop - entry; }
    else { open++; pnlSum += p - entry; }
    if (keep) paths.push(path);
  }
  return {
    runs,
    target: hitTarget / runs,
    stop: hitStop / runs,
    open: open / runs,
    avgPnl: pnlSum / runs, // snittresultat per aktie (stopp antas fyllas exakt)
    paths,
  };
}

module.exports = { simulate, intradayReturns, rng };
