import { createHash } from 'node:crypto';

// Serveurs de la liste du joueur : chaque entrée est l'adresse d'un serveur type, lue par son API de découverte publique
// (GET /manager/api/public/v1/server : nom, état, version du jeu, joueurs, salon, carte). Aucun identifiant n'est envoyé ;
// il n'y a ni liste centrale ni service d'inscription : le joueur ajoute les adresses qu'il connaît.

/** Identifiant stable et valide pour l'interface (a-z0-9_-, 32 car. max), tiré de l'origine du serveur. */
export const directId = address => `srv-${createHash('sha256').update(address).digest('hex').slice(0, 12)}`;

const gameVersion = value => (typeof value === 'string' ? value.replace(/s$/, '') : null);

const STATUS_TEXT = { running: null, starting: 'Starting…', stopping: 'Stopping…', stopped: 'Stopped by its operator', crashed: 'Crashed: its operator must restart it' };

/** { address, name } → entrée du navigateur de serveurs (forme `Srv` de l'interface). Hors ligne si la découverte échoue. */
export async function probeServer(entry, discover) {
  const base = {
    id: directId(entry.address), nameColors: null, country: null, category: 'COMMUNITY', game: 'ETS2', minimumVersion: null, outdated: false,
    traffic: null, collisions: null, avatar: null, banner: null, promoted: false, patreon: false, restricted: false, address: entry.address,
  };
  try {
    const server = await discover(entry.address);
    return {
      ...base, name: entry.name || server.name, summary: STATUS_TEXT[server.status] ?? null, map: server.map?.module ?? null,
      gameVersion: gameVersion(server.gameVersion), online: server.online, playerCount: server.playerCount, maxPlayers: server.maxPlayers,
    };
  } catch {
    return { ...base, name: entry.name || new URL(entry.address).host, summary: 'Unreachable or not a HeavyMP server', map: null, gameVersion: null, online: false, playerCount: null, maxPlayers: null };
  }
}

export const probeServers = (entries, discover) => Promise.all(entries.map(entry => probeServer(entry, discover)));
