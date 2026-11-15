import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Identité Steam du joueur (SteamID64, nom, avatar), dans identity.json (droits restreints au propriétaire).
// Aucun mot de passe, aucun jeton de serveur : seulement ce que Steam a confirmé. « Se déconnecter » efface le fichier.

const clean = value => {
  const id = value && typeof value === 'object' ? value.identity : null;
  return /^\d{17}$/.test(id?.steamId ?? '') && typeof id?.name === 'string'
    ? { identity: { steamId: id.steamId, name: id.name.slice(0, 24), avatar: typeof id.avatar === 'string' && id.avatar.startsWith('https://') ? id.avatar : null } }
    : { identity: null };
};

export async function createStore(directory) {
  const file = join(directory, 'identity.json');
  let state;
  try { state = clean(JSON.parse(await readFile(file, 'utf8'))); } catch { state = clean({}); }
  let queue = Promise.resolve();
  const save = () => (queue = queue.then(async () => {
    const temp = `${file}.tmp`;
    await writeFile(temp, JSON.stringify(state, null, 2), { mode: 0o600 });
    await rename(temp, file);
  }));
  return {
    identity: () => state.identity,
    async setIdentity(identity) { state = clean({ identity }); await save(); },
    async clear() { state = clean({}); await save(); },
  };
}
