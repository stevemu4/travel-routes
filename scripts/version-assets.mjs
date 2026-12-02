import {createHash} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';

// Stamp every local script and stylesheet reference in dist/ with a hash of what it loads.
// Source files may carry any ?v= value (or none); nobody has to bump numbers by hand, and a
// changed dependency (for example an unversioned ES import) changes the URL of everything above it.
const REF = /(["'(=\s])((?:\.\.?\/|\/assets\/)[A-Za-z0-9_./-]+\.(?:js|css))(\?v=[A-Za-z0-9_-]+)?(?=["')\s])/g;

async function walk(directory, base = directory) {
  const files = [];
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
    if (entry.isDirectory()) files.push(...await walk(url, base));
    else if (/\.(html|js|css)$/.test(entry.name)) files.push(url);
  }
  return files;
}

export async function versionAssets(output) {
  const origin = 'https://build.invalid', root = output.href;
  const toPath = url => '/' + url.href.slice(root.length);
  const files = new Map();
  for (const url of await walk(output)) {
    const path = toPath(url);
    if ((path.includes('/vendor/') && !path.endsWith('/leaflet.css')) || path === '/sw.js') continue;
    files.set(path, {url, text: await readFile(url, 'utf8')});
  }
  const resolve = (from, ref) => { const target = new URL(ref, origin + from); return target.origin === origin && target.pathname.startsWith('/assets/') && files.has(target.pathname) ? target.pathname : null; };
  const deps = path => [...files.get(path).text.matchAll(REF)].map(match => resolve(path, match[2])).filter(Boolean);
  const hashes = new Map(), visiting = new Set();
  function deepHash(path) {
    if (hashes.has(path)) return hashes.get(path);
    if (visiting.has(path)) return 'cycle';
    visiting.add(path);
    const hash = createHash('sha256').update(files.get(path).text.replace(REF, '$1$2'));
    for (const dep of [...new Set(deps(path))].sort()) hash.update('\0' + dep + '\0' + deepHash(dep));
    visiting.delete(path);
    const value = hash.digest('hex').slice(0, 10);
    hashes.set(path, value); return value;
  }
  for (const path of ['/assets/motion-tokens.css', '/assets/motion-core.js']) {
    if (!files.has(path)) throw new Error('Missing shared asset: ' + path);
  }
  let stamped = 0;
  for (const [path, file] of files) {
    const next = file.text.replace(REF, (whole, lead, ref) => { const target = resolve(path, ref); if (!target) return whole; stamped++; return `${lead}${ref}?v=${deepHash(target)}`; });
    if (next !== file.text) await writeFile(file.url, next);
  }
  return {stamped, hashes: Object.fromEntries([...hashes].sort())};
}
