import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';

const publicDir = new URL('../public/', import.meta.url);
const headersPath = new URL('_headers', publicDir);
const classicTypes = new Set([
  '', 'module', 'importmap', 'speculationrules', 'text/javascript', 'application/javascript',
  'text/ecmascript', 'application/ecmascript', 'application/x-javascript', 'text/jscript',
]);
const attr = (name, attributes) => {
  const match = attributes.match(new RegExp(`(?:^|\\s)${name}(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?(?=\\s|$)`, 'i'));
  return match && (match[1] ?? match[2] ?? match[3] ?? '');
};

async function* htmlFiles(url) {
  for (const entry of (await readdir(url, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const child = new URL(encodeURIComponent(entry.name) + (entry.isDirectory() ? '/' : ''), url);
    if (entry.isDirectory()) yield* htmlFiles(child);
    else if (entry.isFile() && /\.html$/i.test(entry.name)) yield child;
  }
}

const hashes = new Set();
let count = 0;
for await (const file of htmlFiles(publicDir)) {
  const html = (await readFile(file, 'utf8')).replace(/\r\n?/g, '\n');
  // Skip markup comments without changing the exact bytes within script elements.
  for (const match of html.matchAll(/<!--[\s\S]*?-->|<script\b((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (match[1] === undefined) continue;
    const [, attrs, source] = match;
    const type = (attr('type', attrs) || '').toLowerCase().trim().split(';', 1)[0].trim();
    if (attr('src', attrs) !== null || !classicTypes.has(type) || !source.trim()) continue;
    hashes.add(`'sha256-${createHash('sha256').update(source).digest('base64')}'`);
    count++;
  }
}

const old = await readFile(headersPath, 'utf8');
const policy = ["script-src 'self'", ...[...hashes].sort()].join(' ');
const expected = old.replace(/\bscript-src[^;\r\n]*/, policy);
if (expected === old && !old.includes(policy + ';')) throw new Error('Geen script-src in public/_headers gevonden.');
if (process.argv.includes('--write')) await writeFile(headersPath, expected);
else if (expected !== old) {
  console.error('CSP komt niet overeen met de inline scripts. Voer uit: node scripts/test-site-script-csp.mjs --write');
  process.exitCode = 1;
}
console.log(`${count} uitvoerbare inline scripts gecontroleerd; ${hashes.size} exacte SHA-256-hashes.`);
