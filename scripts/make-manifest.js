'use strict';
// Skapar manifest.json med checksummor för alla appfiler. Körs innan uppdateringar publiceras.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const files = ['server.js', 'package.json', 'config.json', 'start.bat', 'start.sh', 'README.md'];
for (const d of ['lib', 'renderer', 'scripts', 'test']) for (const f of fs.readdirSync(path.join(root, d))) if (fs.statSync(path.join(root, d, f)).isFile()) files.push(d + '/' + f);
const list = files.filter(f => fs.existsSync(path.join(root, f))).sort()
  .map(f => ({ path: f, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex') }));
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ version, files: list }, null, 2));
console.log(`manifest.json: version ${version}, ${list.length} filer`);
