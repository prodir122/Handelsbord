'use strict';
// Antal återstående femminutersstaplar i dagens USA-handel (09:30-16:00 New York-tid).
// Utanför börstid (kväll, helg, före öppning) räknas en hel handelsdag = 78 staplar.
// Helgdagar känner funktionen inte till.
function barsLeftToday(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
    .formatToParts(now).map(x => [x.type, x.value]));
  const min = Number(p.hour) * 60 + Number(p.minute);
  if (p.weekday === 'Sat' || p.weekday === 'Sun' || min < 570 || min >= 960) return 78;
  return Math.max(1, Math.floor((960 - min) / 5));
}
module.exports = { barsLeftToday };
