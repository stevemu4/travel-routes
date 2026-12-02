import {copyFile} from 'node:fs/promises';
// Keep the existing worker URL for migration, but ship no itinerary cache manifest.
export async function buildOfflineWorker(output) {
  await copyFile(new URL('../templates/sw.js', import.meta.url), new URL('sw.js', output));
}
