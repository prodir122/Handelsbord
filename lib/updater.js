'use strict';
// Uppdatering från ett publikt GitHub-förråd. Hämtar manifest.json (lista över filer + sha256),
// laddar bara ner filer som skiljer sig, kontrollerar checksumman och skriver dem säkert.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SAFE_PATH = /^(?:(?:lib|renderer|scripts|test)\/)?[A-Za-z0-9_.-]+$/;
const BLOCKED = /^(?:settings|\.env)/i;
const MAX_BYTES = 2 * 1024 * 1024;

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const validRepo = r => /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(r || '');

function rawUrl(repo, branch, p) {
  return `https://raw.githubusercontent.com/${repo}/${branch}/${p}`;
}

async function getManifest(repo, branch, f) {
  if (!validRepo(repo)) throw new Error('Ange GitHub-förrådet som "ägare/namn" under Inställningar.');
  const r = await f(rawUrl(repo, branch, 'manifest.json') + '?t=' + Date.now());
  if (!r.ok) throw new Error(`Hittade ingen manifest.json i förrådet (HTTP ${r.status}). Är förrådet publikt?`);
  const m = await r.json();
  if (!m || !Array.isArray(m.files)) throw new Error('Ogiltig manifest.json.');
  for (const x of m.files) {
    if (!SAFE_PATH.test(x.path) || BLOCKED.test(x.path) || !/^[0-9a-f]{64}$/.test(x.sha256)) throw new Error('Ogiltig fil i manifestet: ' + x.path);
  }
  return m;
}

function changedFiles(manifest, root) {
  return manifest.files.filter(x => {
    try { return sha(fs.readFileSync(path.join(root, x.path))) !== x.sha256; } catch { return true; }
  });
}

async function check({ repo, branch = 'main', root, localVersion, fetchImpl = fetch }) {
  const m = await getManifest(repo, branch, fetchImpl);
  const changed = changedFiles(m, root);
  return { localVersion, remoteVersion: m.version, changed: changed.map(x => x.path), upToDate: changed.length === 0 };
}

async function apply({ repo, branch = 'main', root, fetchImpl = fetch }) {
  const m = await getManifest(repo, branch, fetchImpl);
  const changed = changedFiles(m, root);
  // Hämta och kontrollera ALLT först, skriv sedan. Då blir inte appen halvuppdaterad om något går fel.
  const downloaded = [];
  for (const x of changed) {
    const r = await fetchImpl(rawUrl(repo, branch, x.path) + '?t=' + Date.now());
    if (!r.ok) throw new Error(`Kunde inte hämta ${x.path} (HTTP ${r.status}).`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error(x.path + ' är för stor.');
    if (sha(buf) !== x.sha256) throw new Error('Checksumman stämmer inte för ' + x.path + '. Uppdateringen avbröts.');
    downloaded.push([x.path, buf]);
  }
  for (const [p, buf] of downloaded) {
    const dest = path.join(root, p);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest + '.tmp', buf);
    fs.renameSync(dest + '.tmp', dest);
  }
  return { version: m.version, updated: downloaded.map(d => d[0]) };
}

module.exports = { check, apply, validRepo, sha, SAFE_PATH };
