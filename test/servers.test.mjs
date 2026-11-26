import assert from 'node:assert/strict';
import test from 'node:test';
import { directId, probeServer } from '../electron/servers.mjs';
import { cleanSettings, normalizeServerAddress, withDefaultServers } from '../electron/settings.mjs';
import { canUseDeveloperMode, playBlock, updateBlock } from '../electron/account-sync.mjs';
import { communityOrigin, discoverCommunityServer } from '../payload/launcher/server-discovery.mjs';

const description = (over = {}) => ({
  schema: 1, service: 'HeavyMP', edition: 'community', id: 'community', name: 'HeavyMP Community Server', status: 'running', online: true,
  serverVersion: '0.7.0', gameVersion: '1.62.3.3s', protocol: 1, playerCount: 7, maxPlayers: 64, map: null,
  connection: { auth: 'guest', room: 'HeavyMP', transport: 'websocket', path: '/heavymp' },
  endpoints: { health: '/health', players: '/players', manifest: '/content/manifest' }, ...over,
});
const reply = body => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

test('normalizeServerAddress : HTTPS, origine seule, sans identifiants', () => {
  assert.equal(normalizeServerAddress('eu1.exemple.fr'), 'https://eu1.exemple.fr');
  assert.equal(normalizeServerAddress('https://eu1.exemple.fr:8443/manager/'), 'https://eu1.exemple.fr:8443');
  assert.equal(normalizeServerAddress('http://localhost:30007'), 'http://localhost:30007');
  assert.throws(() => normalizeServerAddress('http://eu1.exemple.fr'), /HTTPS/);
  assert.throws(() => normalizeServerAddress('https://a:b@eu1.exemple.fr'), /credentials/);
  assert.throws(() => normalizeServerAddress(''), /address/);
});

test('cleanSettings ignore les valeurs invalides et les doublons', () => {
  const settings = cleanSettings({ extraServers: [{ address: 'a.exemple.fr', name: ' A ' }, { address: 'https://a.exemple.fr' }, { address: 'http://b.exemple.fr' }, { address: 'c.exemple.fr' }] });
  assert.deepEqual(settings.extraServers, [{ address: 'https://a.exemple.fr', name: 'A' }, { address: 'https://c.exemple.fr', name: '' }]);
  assert.equal('apiUrl' in settings, false);
});

test('l\'adaptateur de découverte du serveur type valide la description et construit l\'adresse WebSocket', async () => {
  const server = await discoverCommunityServer('https://eu1.exemple.fr/manager/', { fetch: async () => reply(description()) });
  assert.equal(server.origin, 'https://eu1.exemple.fr');
  assert.equal(server.websocketUrl, 'wss://eu1.exemple.fr/heavymp');
  assert.equal(server.room, 'HeavyMP');
  assert.equal(server.auth, 'guest');
  await assert.rejects(() => discoverCommunityServer('https://eu1.exemple.fr', { fetch: async () => reply({ hello: 'world' }) }), /Invalid or incompatible/);
  await assert.rejects(() => discoverCommunityServer('https://eu1.exemple.fr', { fetch: async () => reply(description({ connection: { auth: 'ticket', room: 'HeavyMP', transport: 'websocket', path: '/heavymp' } })) }), /Invalid or incompatible/);
  assert.throws(() => communityOrigin('http://eu1.exemple.fr'), /HTTPS/);
});

test('probeServer : état du serveur lu par la découverte (version sans le « s » final)', async () => {
  const discover = address => discoverCommunityServer(address, { fetch: async () => reply(description()) });
  const server = await probeServer({ address: 'https://eu1.exemple.fr', name: '' }, discover);
  assert.equal(server.id, directId('https://eu1.exemple.fr'));
  assert.match(server.id, /^srv-[a-f0-9]{12}$/);
  assert.equal(server.name, 'HeavyMP Community Server');
  assert.equal(server.online, true);
  assert.equal(server.playerCount, 7);
  assert.equal(server.maxPlayers, 64);
  assert.equal(server.gameVersion, '1.62.3.3');
  assert.equal((await probeServer({ address: 'https://eu1.exemple.fr', name: 'Chez moi' }, discover)).name, 'Chez moi');
});

test('serveur arrêté, injoignable ou qui n\'est pas un serveur HeavyMP : hors ligne', async () => {
  const stopped = await probeServer({ address: 'https://a.exemple.fr', name: '' }, address => discoverCommunityServer(address, { fetch: async () => reply(description({ status: 'stopped', online: false })) }));
  assert.equal(stopped.online, false);
  assert.match(stopped.summary, /Stopped/);
  const down = await probeServer({ address: 'https://down.exemple.fr', name: 'Down' }, async () => { throw new Error('ECONNREFUSED'); });
  assert.equal(down.online, false);
  assert.equal(down.name, 'Down');
  assert.equal(down.playerCount, null);
  const stranger = await probeServer({ address: 'https://web.exemple.fr', name: '' }, address => discoverCommunityServer(address, { fetch: async () => reply({ hello: 'world' }) }));
  assert.equal(stranger.online, false);
});

test('playBlock, updateBlock et mode développeur', () => {
  const describe = ({ code }) => code;
  assert.equal(playBlock({ steamLinked: true, ban: { scope: 'game', until: null, reason: 'x' } }, describe), 'banned');
  assert.equal(playBlock({ steamLinked: false, ban: null }, describe), 'steam_required');
  assert.equal(playBlock({ steamLinked: true, ban: null }, describe), null);
  assert.equal(playBlock(null, describe), null);
  assert.equal(updateBlock({ minVersion: '1' }, describe), 'update_required');
  assert.equal(canUseDeveloperMode({ permissions: ['game.developer'] }), true);
  assert.equal(canUseDeveloperMode({ permissions: [] }), false);
});

test('le serveur de démonstration est proposé une fois, et reste retiré après enregistrement', () => {
  const demo = { address: 'https://demo.heavymp.com', name: 'Demo HeavyMP' };
  assert.deepEqual(withDefaultServers({}).extraServers, [demo]);
  assert.deepEqual(withDefaultServers({ extraServers: [{ address: 'a.exemple.fr' }] }).extraServers, [demo, { address: 'https://a.exemple.fr', name: '' }]);
  assert.deepEqual(withDefaultServers({ extraServers: [], defaultsAdded: true }).extraServers, []);
});
