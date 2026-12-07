'use strict';
// Hämtar 13F-innehav från SEC EDGAR (officiell, gratis) och jämför de två senaste rapporterna.
// OBS: 13F rapporteras kvartalsvis och senast 45 dagar efter kvartalets slut, så datan är försenad.
// SEC kräver en User-Agent med kontaktuppgift.

const FUNDS = [
  { name: 'Berkshire Hathaway (Buffett)', cik: '1067983' },
  { name: 'Pershing Square (Ackman)', cik: '1336528' },
  { name: 'Scion Asset Mgmt (Burry)', cik: '1649339' },
  { name: 'Bridgewater Associates (Dalio)', cik: '1350694' },
  { name: 'Appaloosa (Tepper)', cik: '1656456' },
  { name: 'Third Point (Loeb)', cik: '1040273' },
];

const pad = c => String(c).padStart(10, '0');

function parseInfoTable(xml) {
  const rows = [];
  const re = /<(?:\w+:)?infoTable>([\s\S]*?)<\/(?:\w+:)?infoTable>/g;
  let m;
  const tag = (s, t) => { const x = new RegExp(`<(?:\\w+:)?${t}>([\\s\\S]*?)</(?:\\w+:)?${t}>`).exec(s); return x ? x[1].trim() : ''; };
  while ((m = re.exec(xml))) {
    const b = m[1];
    const shares = Number(tag(tag(b, 'shrsOrPrnAmt'), 'sshPrnamt')) || 0;
    const putCall = tag(b, 'putCall');
    if (putCall) continue; // hoppa över optioner
    rows.push({
      name: tag(b, 'nameOfIssuer').replace(/&amp;/g, '&'),
      cusip: tag(b, 'cusip'),
      value: Number(tag(b, 'value')) || 0,
      shares,
    });
  }
  // Slå ihop dubbletter på samma CUSIP
  const map = new Map();
  for (const r of rows) {
    const x = map.get(r.cusip);
    if (x) { x.shares += r.shares; x.value += r.value; } else map.set(r.cusip, { ...r });
  }
  return [...map.values()];
}

function diffHoldings(prev, cur) {
  const p = new Map(prev.map(r => [r.cusip, r]));
  const c = new Map(cur.map(r => [r.cusip, r]));
  const changes = [];
  for (const [k, r] of c) {
    const o = p.get(k);
    if (!o) changes.push({ name: r.name, cusip: k, kind: 'NY', delta: r.shares, pct: null, shares: r.shares });
    else if (r.shares !== o.shares) {
      changes.push({
        name: r.name, cusip: k, kind: r.shares > o.shares ? 'ÖKAT' : 'MINSKAT',
        delta: r.shares - o.shares, pct: (r.shares / o.shares - 1) * 100, shares: r.shares,
      });
    }
  }
  for (const [k, o] of p) if (!c.has(k)) changes.push({ name: o.name, cusip: k, kind: 'SÅLT ALLT', delta: -o.shares, pct: -100, shares: 0 });
  const big = c => (c.kind === 'NY' || c.kind === 'SÅLT ALLT') ? 1 : 0;
  changes.sort((a, b) => big(b) - big(a) || Math.abs(b.pct ?? 0) - Math.abs(a.pct ?? 0));
  return changes;
}

async function getJson(f, url, ua) {
  const r = await f(url, { headers: { 'User-Agent': ua, 'Accept-Encoding': 'gzip, deflate' } });
  if (!r.ok) throw new Error(`SEC ${r.status} för ${url}`);
  return r.json();
}
async function getText(f, url, ua) {
  const r = await f(url, { headers: { 'User-Agent': ua } });
  if (!r.ok) throw new Error(`SEC ${r.status} för ${url}`);
  return r.text();
}

async function holdingsFor(f, cik, accession, ua) {
  const nodash = accession.replace(/-/g, '');
  const base = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${nodash}`;
  const idx = await getJson(f, `${base}/index.json`, ua);
  const files = idx.directory.item.map(i => i.name).filter(n => n.toLowerCase().endsWith('.xml'));
  const info = files.find(n => !/primary_doc/i.test(n)) || files[0];
  if (!info) throw new Error('Hittade ingen informationstabell i rapporten.');
  return parseInfoTable(await getText(f, `${base}/${info}`, ua));
}

async function fundChanges(cik, userAgent, f = fetch) {
  const sub = await getJson(f, `https://data.sec.gov/submissions/CIK${pad(cik)}.json`, userAgent);
  const r = sub.filings.recent;
  const filings = [];
  for (let i = 0; i < r.form.length; i++) {
    if (r.form[i] === '13F-HR') filings.push({ accession: r.accessionNumber[i], filed: r.filingDate[i], period: r.reportDate[i] });
    if (filings.length === 2) break;
  }
  if (filings.length < 2) throw new Error('Hittade inte två 13F-rapporter att jämföra.');
  const [curF, prevF] = filings;
  const [cur, prev] = [await holdingsFor(f, cik, curF.accession, userAgent), await holdingsFor(f, cik, prevF.accession, userAgent)];
  return { name: sub.name, period: curF.period, filed: curF.filed, prevPeriod: prevF.period, changes: diffHoldings(prev, cur) };
}

module.exports = { FUNDS, parseInfoTable, diffHoldings, fundChanges };
