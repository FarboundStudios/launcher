// Contrôle avant de construire l'installateur : tout ce que le launcher embarque doit être présent.
import { access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const required = [
  'dist/index.html',
  'payload/launcher/network-worker.mjs',
  'payload/client/client.mjs',
  'payload/server/shared/protocol.mjs',
  'payload/node_modules/ws/package.json',
  'payload/native/heavymp-render.ini',
  'payload/native/build/heavymp-telemetry.dll',
  'payload/native/build/heavymp-ui.dll',
  'payload/runtime/node.exe',
];
const missing = [];
for (const file of required) {
  try { await access(join(root, ...file.split('/'))); } catch { missing.push(file); }
}
if (missing.length) {
  console.error(`Fichiers manquants :\n  ${missing.join('\n  ')}\n` + (missing.some(file => /\.(dll|exe)$/.test(file)) ? 'Les binaires ne sont pas dans le dépôt : npm run binaries -- "<dossier resources\\heavymp>" (voir README).' : 'Lancez d\'abord « npm run build ».'));
  process.exit(1);
}
console.log('Charge utile complète.');
