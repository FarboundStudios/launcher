// Which server did the local player join, and what does it say about them? Node.js 22+, no dependency.
//   node my-player.mjs

const MONITOR = `http://127.0.0.1:${process.env.HEAVYMP_MONITOR_PORT ?? 34062}/events`;

// First event of the launcher's local stream, or null when there is no game session.
async function localStatus() {
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 3000);
  try {
    const response = await fetch(MONITOR, {signal: abort.signal});
    if (!response.ok) return null;
    let text = '';
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      text += chunk;
      const end = text.indexOf('\n\n');
      if (end >= 0) return JSON.parse(text.slice(0, end).replace(/^data: /, ''));
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

async function getJson(url) {
  const response = await fetch(url, {signal: AbortSignal.timeout(5000), redirect: 'error'});
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  return response.json();
}

async function findPlayer(origin, id) {
  for (let offset = 0; offset <= 10000; offset += 500) {
    const page = await getJson(new URL(`/players?limit=500&offset=${offset}`, origin));
    const player = page.players.find(entry => entry.id === id);
    if (player || page.returned < 500) return player ?? null;
  }
  return null;
}

export async function myPlayer() {
  const status = await localStatus();
  if (!status?.connected || !status.id || !status.server) return {connected: false};
  const {url} = status.server;
  // A server started without the Manager has no name route.
  const info = await getJson(new URL('/manager/api/public/v1/server', url)).catch(() => ({name: null, id: null}));
  const player = await findPlayer(url, status.id);
  return {connected: true, server: {name: info.name, id: info.id, address: url}, player};
}

console.log(JSON.stringify(await myPlayer(), null, 2));
