// Le protocole et le client réseau ne sont PAS dupliqués à la main : ils viennent du serveur type (../scs-server), source unique de vérité.
// Ce script les copie dans payload/ (embarqué dans l'application) :
//   ../scs-server/client/*                      → payload/client/               client réseau (sans config.json ni identité locale)
//   ../scs-server/server/shared/*               → payload/server/shared/        protocole commun client + serveur
//   ../scs-server/launcher/server-discovery.mjs → payload/launcher/             adaptateur de l'API de découverte
// Lancé automatiquement avant « npm run dev » et « npm run build » ; à relancer après une mise à jour du serveur.
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Le serveur est dans ../scs-server (nom du dépôt) ; ../server reste accepté.
const server = ['scs-server', 'server'].map(name => join(root, '..', name)).find(dir => existsSync(join(dir, 'client', 'client.mjs'))) ?? join(root, '..', 'scs-server');
const SKIP = new Set(['config.json', 'player-identity.json', 'node_modules']);

try { await stat(join(server, 'client', 'client.mjs')); }
catch { console.error(`Serveur introuvable : ${server}\nCe dépôt contient le launcher (launcher/) et le serveur type (server/) côte à côte.`); process.exit(1); }

const copies = [
  [join(server, 'client'), join(root, 'payload', 'client')],
  [join(server, 'server', 'shared'), join(root, 'payload', 'server', 'shared')],
];
for (const [from, to] of copies) {
  await rm(to, { recursive: true, force: true });
  await mkdir(dirname(to), { recursive: true });
  await cp(from, to, { recursive: true, filter: source => !SKIP.has(source.split(/[\\/]/).pop()) });
  console.log(`synchronisé  ${to.slice(root.length + 1)}`);
}
await mkdir(join(root, 'payload', 'launcher'), { recursive: true });
await cp(join(server, 'launcher', 'server-discovery.mjs'), join(root, 'payload', 'launcher', 'server-discovery.mjs'));
console.log('synchronisé  payload/launcher/server-discovery.mjs');
