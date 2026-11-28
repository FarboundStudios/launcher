// Contrôle avant de construire l'installateur : tout ce que le launcher embarque doit être présent.
import { access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyCustomHomeBridge } from '../electron/game.mjs';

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
export async function checkPayload(directory = root) {
  const missing = [];
  for (const file of required) {
    try { await access(join(directory, ...file.split('/'))); } catch { missing.push(file); }
  }
  if (missing.length) throw Error(`Missing launcher payload files:\n  ${missing.join('\n  ')}`);
  try {
    await verifyCustomHomeBridge(join(directory, 'payload', 'native', 'build', 'heavymp-telemetry.dll'), { relocatedCache: true });
  } catch (error) {
    throw Error('The bundled ETS2 bridge must support custom game and cache folders. Import the compatible bridge before packaging.', { cause: error });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await checkPayload();
  console.log('Launcher payload and custom-folder bridge verified.');
}
