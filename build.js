// Joins the page, style and code into one file, so a browser can never mix an old file with a new one.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const dist = new URL('dist/', import.meta.url);

function swap(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`Expected one place in the page with: ${from}`);
  return text.replace(from, () => to);
}

const script = read('digest.js').replace(/^export /gm, '') + read('app.js').replace(/^import .*\n/m, '');
if (/<\/script|^(import|export)\b/im.test(script)) throw new Error('The script cannot be placed inside the page.');

let page = swap(read('index.html'), '<link rel="stylesheet" href="style.css">', `<style>\n${read('style.css')}</style>`);
page = swap(page, '<script type="module" src="app.js"></script>', `<script type="module">\n${script}</script>`);

mkdirSync(dist, { recursive: true });
writeFileSync(new URL('index.html', dist), page);
for (const folder of ['icons', 'fonts']) cpSync(new URL(folder, import.meta.url), new URL(folder, dist), { recursive: true });
