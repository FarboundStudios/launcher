// Récupère les binaires que le dépôt ne contient pas (plugin ETS2 compilé, moteur Node du service réseau, WebView2Loader) depuis un
// HeavyMP déjà installé ou construit. Usage : npm run binaries -- "C:\Chemin\vers\resources\heavymp"
//   native/build/heavymp-telemetry.dll   plugin (télémétrie, camions, remorques)
//   native/build/heavymp-ui.dll          menus et interface en jeu
//   native/build/WebView2Loader.dll      chargeur WebView2 de l'interface en jeu
//   runtime/node.exe                     Node.js embarqué (service réseau)
import { createHash } from 'node:crypto';
import { copyFile, mkdir, access, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUSTOM_HOME_BRIDGE_SHA256 } from '../electron/game.mjs';
import { ORIGINAL_BRIDGE_SHA256, prepareCacheCapableBridge } from './prepare-home-capable-bridge.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = process.argv[2] ? resolve(process.argv[2]) : null;
if (!source) {
  console.error('Usage : npm run binaries -- "<dossier resources\\heavymp d\'un HeavyMP installé>"');
  process.exit(1);
}
const files = [
  ['native/build/heavymp-telemetry.dll', 'payload/native/build/heavymp-telemetry.dll'],
  ['native/build/heavymp-ui.dll', 'payload/native/build/heavymp-ui.dll'],
  ['native/build/WebView2Loader.dll', 'payload/native/build/WebView2Loader.dll'],
  ['runtime/node.exe', 'payload/runtime/node.exe'],
];
for (const [from, to] of files) {
  const input = join(source, ...from.split('/'));
  const output = join(root, ...to.split('/'));
  try { await access(input); } catch { console.error(`Introuvable : ${input}`); process.exit(1); }
  await mkdir(dirname(output), { recursive: true });
  const telemetry = from === 'native/build/heavymp-telemetry.dll' ? await readFile(input) : null;
  if (telemetry && [ORIGINAL_BRIDGE_SHA256,CUSTOM_HOME_BRIDGE_SHA256].includes(createHash('sha256').update(telemetry).digest('hex'))) {
    await writeFile(output, prepareCacheCapableBridge(telemetry));
    console.log('Imported ETS2 1.62.3.3s bridge with custom game and cache folder support.');
  } else {
    await copyFile(input, output);
  }
  console.log(`copié  ${to}`);
}
console.log('Binaires du launcher prêts.');
