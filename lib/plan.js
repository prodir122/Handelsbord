'use strict';

// Säkerhetsgränser som gäller oavsett vad man skriver i fälten.
const MAX_RISK_PCT = 2;        // högst 2 % av portföljen riskeras per affär
const MAX_POSITION_PCT = 25;   // högst 25 % av portföljen i en enda aktie

// Beräknar antal aktier så att förlusten vid stopp blir högst riskPct % av portföljen.
// Ger också med sig hur stor förlusten i dollar får vara.
function buildPlan({ entry, stop, target, equity, riskPct = 1, buyingPower }) {
  const e = Number(entry), s = Number(stop), t = Number(target), eq = Number(equity), r = Number(riskPct);
  const errors = [];
  if (![e, s, t].every(Number.isFinite) || e <= 0 || s <= 0 || t <= 0) errors.push('Fyll i entry, stop och mål som positiva tal.');
  if (!Number.isFinite(eq) || eq <= 0) errors.push('Portföljens värde saknas. Kontrollera nycklarna under Inställningar.');
  if (!Number.isFinite(r) || r <= 0) errors.push('Ange risk i procent (t.ex. 1).');
  if (errors.length) return { ok: false, errors };
  if (s >= e) return { ok: false, errors: ['Stop måste ligga under entry (appen hanterar bara köp/long).'] };
  if (t <= e) return { ok: false, errors: ['Mål måste ligga över entry.'] };

  const riskUsed = Math.min(r, MAX_RISK_PCT);
  const maxLoss = eq * riskUsed / 100;
  const riskPerShare = e - s;
  let qty = Math.floor(maxLoss / riskPerShare);
  const notes = [];
  if (r > MAX_RISK_PCT) notes.push(`Risken sänktes till ${MAX_RISK_PCT} % (appens övre gräns).`);

  const posCap = Math.floor((eq * MAX_POSITION_PCT / 100) / e);
  if (qty > posCap) { qty = posCap; notes.push(`Storleken begränsades till ${MAX_POSITION_PCT} % av portföljen.`); }
  if (buyingPower && qty * e > buyingPower) { qty = Math.floor(buyingPower / e); notes.push('Storleken begränsades av din köpkraft.'); }
  if (qty < 1) {
    return { ok: false, errors: [`Ingen aktie ryms. Risken är ${maxLoss.toFixed(2)} $ (${riskUsed} % av ${eq.toFixed(0)} $), men stopp-avståndet är ${riskPerShare.toFixed(2)} $ per aktie. Flytta stoppen närmare eller välj en billigare aktie.`] };
  }
  return {
    ok: true, qty, notes,
    equity: round2(eq), riskPctUsed: riskUsed, maxLossAllowed: round2(maxLoss),
    cost: round2(qty * e),
    maxLossActual: round2(qty * riskPerShare),
    maxGain: round2(qty * (t - e)),
    rr: round2((t - e) / riskPerShare),
  };
}
const round2 = x => Math.round(x * 100) / 100;

module.exports = { buildPlan, MAX_RISK_PCT, MAX_POSITION_PCT };
