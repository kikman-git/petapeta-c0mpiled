// Fails when anything that must never be published is tracked by git: keys, local settings, or provenance metadata in images.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const findings = [];

const KEYS = [
  ['provider API key', /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const LOCAL = [/(^|\/)\.env(\.[^/]*)?$/, /(^|\/)\.secret(\.[^/]*)?$/, /\.pem$/, /service-account.*\.json$/];
// Checked in on purpose: emulator host only, nothing secret.
const ALLOWED = new Set(['web/.env.development']);
const IMAGE = /\.(png|jpe?g|webp|gif)$/i;
// C2PA manifests, EXIF and XMP can carry the generating tool, the model or the author.
const PROVENANCE = [['C2PA manifest', 'c2pa'], ['C2PA manifest', 'jumb'], ['EXIF block', 'Exif\0\0'], ['XMP packet', 'x:xmpmeta']];

for (const file of files) {
  if (LOCAL.some(pattern => pattern.test(file)) && !/\.example$/.test(file) && !ALLOWED.has(file)) findings.push(`${file}: local settings file is tracked`);
  let bytes;
  try { bytes = readFileSync(file); } catch { continue; }
  if (IMAGE.test(file)) {
    const text = bytes.toString('latin1');
    for (const [label, marker] of PROVENANCE) if (text.includes(marker)) { findings.push(`${file}: ${label}`); break; }
    continue;
  }
  if (bytes.includes(0)) continue;
  const text = bytes.toString('utf8');
  for (const [label, pattern] of KEYS) if (pattern.test(text)) findings.push(`${file}: looks like a ${label}`);
}

if (findings.length) {
  console.error(`leak-scan: ${findings.length} finding(s)\n  ${findings.join('\n  ')}`);
  process.exit(1);
}
console.log(`leak-scan: ${files.length} tracked files clean`);
