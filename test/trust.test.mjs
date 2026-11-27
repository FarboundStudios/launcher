import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createTrust } from '../electron/config.mjs';

const root = process.platform === 'win32' ? 'C:/Users' : '/home';
const page = user => pathToFileURL(`${root}/${user}/AppData/Local/Temp/x/resources/app.asar/dist/index.html`).href;
// Chromium laisse « ~ », « [ » et « ] » tels quels dans l'adresse de la fenêtre.
const asChromium = url => url.replace(/%7E/g, '~').replace(/%5B/g, '[').replace(/%5D/g, ']');

test('l’interface reste reconnue quand le chemin contient ~ ou des crochets', () => {
  for (const user of ['trix-', 'JEANDU~1', 'Tom~', 'a[1]', 'Jean Dupont', 'Léo']) {
    const { trustedFrame } = createTrust({ rendererFileUrl: page(user) });
    assert.equal(trustedFrame(asChromium(page(user))), true, user);
    assert.equal(trustedFrame(`${asChromium(page(user))}?connect=abc#x`), true, user);
  }
});

test('toute autre page reste refusée', () => {
  const { trustedFrame } = createTrust({ rendererFileUrl: page('JEANDU~1') });
  for (const other of [page('JEANDU~2'), page('JEANDU~1').replace('index.html', 'autre.html'), 'https://example.org/index.html', 'about:blank', 'pas une adresse']) {
    assert.equal(trustedFrame(other), false, other);
  }
});
