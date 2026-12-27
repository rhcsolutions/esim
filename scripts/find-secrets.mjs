// Reads a diff on stdin and ends with 1 when an added line holds a secret:
// one of the values stored in this app's own database, or something shaped
// like a well-known key. Says where, never what.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SHAPES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b[sr]k_(live|test)_[A-Za-z0-9]{20,}/,
  /\bwhsec_[A-Za-z0-9+/=]{24,}/,
  /\bxkeysib-[a-f0-9]{32,}/,
  /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/, // Telegram bot
  /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/,
  /\bAKIA[A-Z0-9]{16}\b/,
  /\bsk-ant-[A-Za-z0-9_-]{20,}/,
];

let stored = [];
const file = path.join(process.env.ESIM_DATA_DIR || 'data', 'esim.db');
if (fs.existsSync(file)) {
  const db = new DatabaseSync(file, { readOnly: true });
  stored = db.prepare('SELECT key, value FROM settings').all()
    .filter((r) => /SECRET|TOKEN|PASS|PRIVATE|API_KEY/.test(r.key) && r.value.length >= 8)
    .map((r) => r.value);
  db.close();
}

let name = '';
let found = 0;
for (const line of fs.readFileSync(0, 'utf8').split('\n')) {
  if (line.startsWith('+++ ')) name = line.slice(6);
  else if (line.startsWith('+') && (stored.some((v) => line.includes(v)) || SHAPES.some((s) => s.test(line)))) {
    console.error(`possible secret in ${name}`);
    found++;
  }
}
process.exit(found ? 1 : 0);
