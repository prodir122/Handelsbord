'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

// Inställningar och nycklar sparas utanför appmappen, så att uppdateringar aldrig rör dem.
const dir = () => process.env.HANDELSBORD_HOME || path.join(os.homedir(), '.handelsbord');
const file = () => path.join(dir(), 'settings.json');

function load() {
  try { return { key: '', secret: '', email: '', repo: '', ...JSON.parse(fs.readFileSync(file(), 'utf8')) }; }
  catch { return { key: '', secret: '', email: '', repo: '' }; }
}
function save(s) {
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(s, null, 2), { mode: 0o600 });
}
module.exports = { load, save, dir };
