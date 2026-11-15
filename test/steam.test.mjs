import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import test from 'node:test';
import { buildLoginUrl, fetchSteamProfile, startSteamLogin, steamIdOf, verifySteamAssertion } from '../electron/steam-login.mjs';

const STEAM_ID = '76561198000000001';
const assertion = (over = {}) => ({
  'openid.ns': 'http://specs.openid.net/auth/2.0', 'openid.mode': 'id_res', 'openid.op_endpoint': 'https://steamcommunity.com/openid/login',
  'openid.claimed_id': `https://steamcommunity.com/openid/id/${STEAM_ID}`, 'openid.identity': `https://steamcommunity.com/openid/id/${STEAM_ID}`,
  'openid.return_to': `http://127.0.0.1:50123/callback?state=${'a'.repeat(32)}`, 'openid.signed': 'signed', 'openid.sig': 'sig', ...over,
});
function fakeSteam({ valid = true, persona = 'Trix <3', avatar = 'https://avatars.steamstatic.com/abc_full.jpg' } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body });
    if (String(url).includes('/openid/login')) return { status: 200, text: async () => (valid ? 'ns:http://specs.openid.net/auth/2.0\nis_valid:true\n' : 'ns:http://specs.openid.net/auth/2.0\nis_valid:false\n') };
    return { status: 200, text: async () => `<profile><steamID><![CDATA[${persona}]]></steamID><avatarFull><![CDATA[${avatar}]]></avatarFull></profile>` };
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

test('verifySteamAssertion confirme auprès de Steam et renvoie le SteamID64', async () => {
  const steam = fakeSteam();
  assert.deepEqual(await verifySteamAssertion(assertion(), { fetch: steam }), { ok: true, steamId: STEAM_ID });
  assert.match(steam.calls[0].body, /openid\.mode=check_authentication/);
});

test('verifySteamAssertion refuse ce qui n\'est pas une vraie réponse Steam', async () => {
  const steam = fakeSteam();
  assert.equal((await verifySteamAssertion(assertion({ 'openid.op_endpoint': 'https://evil.example/openid' }), { fetch: steam })).reason, 'wrong_provider');
  assert.equal((await verifySteamAssertion(assertion({ 'openid.claimed_id': 'https://evil.example/id/1' }), { fetch: steam })).reason, 'bad_identity');
  assert.equal((await verifySteamAssertion(assertion({ 'openid.mode': 'checkid_setup' }), { fetch: steam })).reason, 'not_an_assertion');
  assert.equal((await verifySteamAssertion(assertion(), { fetch: fakeSteam({ valid: false }) })).reason, 'steam_refused');
  assert.equal((await verifySteamAssertion(assertion(), { fetch: async () => { throw new Error('réseau'); } })).reason, 'steam_unreachable');
  assert.equal(steam.calls.length, 0);
});

test('fetchSteamProfile nettoie le pseudo aux règles du jeu et a un nom de secours', async () => {
  assert.deepEqual(await fetchSteamProfile(STEAM_ID, { fetch: fakeSteam({ persona: 'Trix <3 ✨' }) }), { name: 'Trix 3', avatar: 'https://avatars.steamstatic.com/abc_full.jpg' });
  assert.equal((await fetchSteamProfile(STEAM_ID, { fetch: fakeSteam({ persona: '★★★' }) })).name, 'Player0001');
  assert.equal((await fetchSteamProfile(STEAM_ID, { fetch: fakeSteam({ persona: 'x'.repeat(60) }) })).name.length, 24);
  assert.deepEqual(await fetchSteamProfile(STEAM_ID, { fetch: async () => { throw new Error('réseau'); } }), { name: 'Player0001', avatar: null });
});

test('steamIdOf et l\'adresse de connexion Steam', () => {
  assert.equal(steamIdOf({ 'openid.claimed_id': `https://steamcommunity.com/openid/id/${STEAM_ID}` }), STEAM_ID);
  assert.equal(steamIdOf({ 'openid.claimed_id': 'https://evil.example/id/1' }), null);
  const url = new URL(buildLoginUrl('http://127.0.0.1:50000/callback?state=ab', 'http://127.0.0.1:50000'));
  assert.equal(url.origin + url.pathname, 'https://steamcommunity.com/openid/login');
  assert.equal(url.searchParams.get('openid.return_to'), 'http://127.0.0.1:50000/callback?state=ab');
  assert.equal(url.searchParams.get('openid.mode'), 'checkid_setup');
});

const get = url => new Promise((resolve, reject) => {
  const req = httpRequest(url, response => { response.resume(); response.on('end', () => resolve(response.statusCode)); });
  req.on('error', reject); req.end();
});

test('connexion Steam locale : le retour valide sur 127.0.0.1 est transmis tel quel', async () => {
  const login = startSteamLogin({
    openExternal: async url => {
      const returnTo = new URL(url).searchParams.get('openid.return_to');
      const callback = new URL(returnTo);
      for (const [key, value] of Object.entries({
        'openid.ns': 'http://specs.openid.net/auth/2.0', 'openid.mode': 'id_res', 'openid.return_to': returnTo,
        'openid.claimed_id': `https://steamcommunity.com/openid/id/${STEAM_ID}`, 'openid.identity': `https://steamcommunity.com/openid/id/${STEAM_ID}`,
      })) callback.searchParams.set(key, value);
      assert.equal(await get(`http://127.0.0.1:${callback.port}/other`), 404);
      assert.equal(await get(callback.href), 200);
    },
  });
  const { params, steamId } = await login.promise;
  assert.equal(steamId, STEAM_ID);
  assert.equal(params['openid.mode'], 'id_res');
});

test('connexion Steam locale : mauvais état, annulation et délai', async () => {
  const forged = startSteamLogin({
    timeoutMs: 400,
    openExternal: async url => {
      const callback = new URL(new URL(url).searchParams.get('openid.return_to'));
      callback.searchParams.set('state', 'f'.repeat(32));
      callback.searchParams.set('openid.mode', 'id_res');
      callback.searchParams.set('openid.claimed_id', `https://steamcommunity.com/openid/id/${STEAM_ID}`);
      assert.equal(await get(callback.href), 400);
    },
  });
  await assert.rejects(forged.promise, error => error.code === 'timeout');
  const cancelled = startSteamLogin({ openExternal: () => {} });
  cancelled.cancel();
  await assert.rejects(cancelled.promise, error => error.code === 'cancelled');
});
