import { readdir, readFile, stat } from "node:fs/promises";

const dist = new URL("../dist/", import.meta.url);

async function htmlFiles(directory, prefix = "") {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = `${prefix}${entry.name}`;
    if (entry.isDirectory()) files.push(...await htmlFiles(new URL(`${entry.name}/`, directory), `${relative}/`));
    else if (entry.name.endsWith(".html")) files.push(relative);
  }
  return files;
}

const missing = [];
for (const file of await htmlFiles(dist)) {
  const html = await readFile(new URL(file, dist), "utf8");
  if (!html.includes('/assets/motion-tokens.css') || !html.includes('/assets/motion-core.js')) missing.push(file + ': shared motion assets');
  for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const value = match[1];
    if (!value.startsWith("/") || value.startsWith("//")) continue;
    const pathname = new URL(value, "https://travel.invalid").pathname;
    const target = pathname.endsWith("/") ? `${pathname.slice(1)}index.html` : pathname.slice(1);
    try {
      await stat(new URL(target, dist));
    } catch {
      missing.push(`${file}: ${value}`);
    }
  }
}

if (missing.length) {
  throw new Error(`Missing public assets:\n${missing.join("\n")}`);
}
console.log("All local page links and assets resolve.");
