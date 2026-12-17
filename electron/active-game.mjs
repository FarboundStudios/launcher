// The game the selected server runs (ETS2 or ATS). One launcher session works with one game at a time:
// detection, plugin folder, Steam app, process name and Documents folder all follow this choice.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const gamesPath = import.meta.url.includes('/app.asar/')
  ? join(process.resourcesPath, 'payload', 'server', 'shared', 'games.mjs')
  : resolve(dirname(fileURLToPath(import.meta.url)), '..', 'payload', 'server', 'shared', 'games.mjs');
export const { GAMES, DEFAULT_GAME } = await import(pathToFileURL(gamesPath).href);

let active = GAMES[DEFAULT_GAME];
export const activeGame = () => active;
/** Selects the game by id; an unknown id falls back to ETS2. Returns the selected definition. */
export function setActiveGame(id) { active = (typeof id === 'string' && Object.hasOwn(GAMES, id) ? GAMES[id] : GAMES[DEFAULT_GAME]); return active; }
export const gameDefinition = id => (typeof id === 'string' && Object.hasOwn(GAMES, id) ? GAMES[id] : GAMES[DEFAULT_GAME]);
/** Version of the game this launcher's plugin was validated against. */
export const nativeVersionOf = id => gameDefinition(id).version.replace(/s$/, '');
