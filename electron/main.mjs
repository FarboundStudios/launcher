import {serverTrafficPolicy,standaloneTrafficPolicy} from './traffic-launch.mjs';
import {watchMapSession} from './map-session.mjs';
import {hasMapCareer} from './profile-mods.mjs';
import {discoverMap,serverContentOrigin,launchMapSteam,restoreProfileMods,retireLegacyMapFiles} from './content.mjs';
import {stageServerContent} from './content-manager.mjs';
import {prepareContentSession} from './content-session.mjs';
import { app, BrowserWindow, ipcMain, dialog, shell, Menu, net } from 'electron';
import { readFile, writeFile, mkdir, access, appendFile } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NATIVE_GAME_VERSION, detectGames, inspectGame, versionCompatibility, installPlugin, configureServerTraffic, setDeveloperMode, windowsInventory } from './game.mjs';
import {launchSession,verifyLaunchAssets,gameProcesses} from './session.mjs';
import {createLaunchDiagnostics} from './launch-diagnostics.mjs';
import { createNetworkClient,reconcileLaunchNetwork } from './network-process.mjs';
import { playBlock, updateBlock, canUseDeveloperMode } from './account-sync.mjs';
import { PROTOCOL, createTrust, parseDeepLink, scrubAddress } from './config.mjs';
import { loadSettings, saveSettings, normalizeServerAddress } from './settings.mjs';
import { directId, probeServers } from './servers.mjs';
import { startSteamLogin, verifySteamAssertion, fetchSteamProfile } from './steam-login.mjs';
import { createStore } from './store.mjs';

const sourceDirectory = dirname(fileURLToPath(import.meta.url));
// Interface embarquée (dist/index.html, construite par Vite) ; en développement, le serveur Vite (ELECTRON_RENDERER_URL).
const rendererFile = join(sourceDirectory, '..', 'dist', 'index.html');
const devUrl = app.isPackaged ? null : process.env.ELECTRON_RENDERER_URL ?? null;
const trust = createTrust({ rendererFileUrl: pathToFileURL(rendererFile).href, devUrl });
// Aucune API : la liste des serveurs (settings.json), les jetons Steam (identity.json) et les tickets viennent des serveurs eux-mêmes.
let settings = { extraServers: [] };
let identityStore, loginTask = null, serverAddress = null;
// Service réseau, plugin ETS2 et node.exe : resources/payload dans l'application installée, le dossier payload/ en développement.
const payloadRoot = app.isPackaged ? join(process.resourcesPath, 'payload') : resolve(sourceDirectory, '..', 'payload');
const bundledRoot = payloadRoot;
const launcherVersion = app.getVersion();
const { cleanName, port } = await import(pathToFileURL(join(payloadRoot, 'server', 'shared', 'protocol.mjs')).href);
const { canonicalRoom } = await import(pathToFileURL(join(payloadRoot, 'server', 'shared', 'branding.mjs')).href);
const { describeRefusal } = await import(pathToFileURL(join(payloadRoot, 'server', 'shared', 'refusals.mjs')).href);
// API de découverte publique du serveur type (nom, état, version du jeu, joueurs, salon, carte), fournie avec le serveur.
const { discoverCommunityServer } = await import(pathToFileURL(join(payloadRoot, 'launcher', 'server-discovery.mjs')).href);
let profileCleanup=null,restoringProfiles=null;
async function restoreStoppedProfiles(){
 if(!userDirectory)return;
 if(restoringProfiles)return restoringProfiles;
 restoringProfiles=(async()=>{
  const inventory=await windowsInventory();if(inventory.running)return;
  await restoreProfileMods({directory:userDirectory,documents:inventory.documents});profileCleanup=null;
 })().finally(()=>{restoringProfiles=null;});
 return restoringProfiles;
}
let mapWatch;
function stopMapWatch(){mapWatch?.stop();mapWatch=null;}
let updater = null, window, game = null, config = null, serverId = null, client = null, busy = false, running = false;
// Compte (api/sync : bannissement, Steam, grade, permissions en jeu), mise à jour exigée par le site, ticket de la 1re connexion, dernière synchronisation.
let account = null, updateRequired = null, firstTicket = null;
let phase = 'Looking for ETS2…', error = '', lastStatus = null, preferences = {}, userDirectory, selecting = Promise.resolve();
// L'adresse du serveur ne doit jamais atteindre la page : l'état public n'expose que l'identifiant du serveur,
// et les messages d'erreur sont nettoyés de toute adresse (nom d'hôte, IP) avant d'être transmis.
const scrub = text => scrubAddress(text, config?.host);
const publicConfig = () => ({ name: config?.name ?? null, room: config?.room ?? 'HeavyMP', mapModule:config?.mapModule??'europe', serverId, ready: Boolean(config) });
const state = () => ({ launcher: { version: launcherVersion }, update: updater?.status() ?? null, account, updateRequired, game, running, busy, phase, error: scrub(error), config: publicConfig(), network: lastStatus ? {
  connected: lastStatus.connected, mapReady:lastStatus.mapReady??null, telemetry: lastStatus.telemetry, pingMs: lastStatus.pingMs, diagnostics:lastStatus.network??null,
  players: lastStatus.playerCount??lastStatus.players.length, error: scrub(lastStatus.error), renderer: lastStatus.renderer, appearance: lastStatus.appearance, trailerAppearance:lastStatus.trailerAppearance,
  world:lastStatus.world,worldCompatible:lastStatus.worldCompatible,hornCompatible:lastStatus.hornCompatible
} : null });
function publish() { if (window && !window.isDestroyed()) window.webContents.send('launcher:status', state()); }
// Paramètres fournis par le site pour le compte connecté (pseudo de jeu, adresse, salon) : rien n'est saisi par l'utilisateur.
function validateConfig(value) {
  if (!value || typeof value !== 'object' || !cleanName(value.name)) throw new Error('Invalid player name: check your account profile.');
  if (typeof value.host !== 'string' || !/^(?=.{1,253}$)[a-z0-9:.\-]+$/i.test(value.host)) throw new Error('Server unavailable.');
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(value.room ?? 'HeavyMP')) throw new Error('Server unavailable.');
  return { name: cleanName(value.name), host: value.host, port: port(value.port, 443), room: canonicalRoom(value.room),
    telemetryPort: 34061, monitorPort: 34062, vehiclePort: 34063, plaintext: false };
}
async function savePreferences() { await writeFile(join(userDirectory, 'preferences.json'), JSON.stringify(preferences, null, 2)); }
// Découverte d'un serveur par son adresse : lue directement, sans identifiant.
const discover = address => discoverCommunityServer(address, { fetch: (url, options) => net.fetch(url, options) });
// Paramètres de connexion : le joueur se connecte en « invité » avec le nom de son profil Steam et son identité locale (client/identity.mjs).
// Il n'y a ni ticket ni API : le serveur type accepte les invités (connection.auth === "guest").
async function fetchConnection(id) {
  const identity = identityStore.identity();
  if (!identity) throw Object.assign(new Error('Sign in with Steam first.'), { code: 'signin_required' });
  const entry = settings.extraServers.find(item => directId(item.address) === id);
  if (!entry) throw new Error('This server is not in your list.');
  const server = await discover(entry.address);
  if (!server.online) throw new Error(`This server is ${server.status}.`);
  const url = new URL(server.origin);
  if (url.protocol !== 'https:') throw new Error('Only HTTPS servers can be joined: a local HTTP server can only be monitored.');
  return { config: validateConfig({ name: identity.name, host: url.hostname, port: url.port ? Number(url.port) : 443, room: server.room }), address: entry.address };
}

// Compte : l'identité est celle que Steam a confirmée au launcher ; les bannissements éventuels sont appliqués par le serveur de jeu.
function localAccount(ban = null) {
  const identity = identityStore?.identity() ?? null;
  return { name: identity?.name ?? null, steamLinked: true, ban, rank: null, permissions: [], signedIn: Boolean(identity) };
}
// Refus d'accès (banni) appris à la connexion : l'état du compte est mis à jour tout de suite.
function noteRefusal(refusal) { account = localAccount(refusal.code === 'banned' ? refusal.details : null); publish(); }
async function dropConnection() { if (client) { const previous = client; client = null; lastStatus = null; await previous.close().catch(() => {}); } }
function syncAccount() { account = localAccount(account?.ban ?? null); return Promise.resolve(account); }
// Change de serveur : le site fournit les paramètres, puis le service réseau se reconnecte. Appels sérialisés.
function useServer(id, interactive = true) {
  const run = async () => {
    if (id === serverId && client) return;
    // En parallèle : ETS2 est-il fermé ? (PowerShell) et ticket + paramètres du site : la connexion au serveur ne perd pas de temps.
    const [inventory, fetched] = await Promise.all([windowsInventory(), fetchConnection(id, interactive)]);
    if(inventory.running)throw Error('Close ETS2 before switching servers.');
    const next = fetched.config;
    serverAddress = fetched.address;
    const map=await discoverMap(next,{fetch:(url,options)=>net.fetch(url,options)});next.mapRevision=map?.revision??null;next.mapModule=map?.manifest.module??'europe';next.mapReady=!map;
    stopMapWatch();
    if (client) { const previous=client;client=null;lastStatus=null;await previous.close(); }
    config = next; serverId = id;
    await refreshRequirements();
    phase = game ? (game.compatible ? 'ETS2 detected · ready to launch' : incompatiblePhase()) : 'ETS2 not found · choose its folder';
    publish();
    await connect();
  };
  const task = selecting.then(run, run);
  selecting = task.catch(() => {});
  return task;
}
// Fichiers indispensables au service réseau : on les vérifie AVANT de le lancer pour donner un message précis
// (« fichier manquant : … ») plutôt qu'un échec obscur si l'installation est incomplète ou si un antivirus a retiré un fichier.
const NETWORK_FILES = [[() => bundledRoot, 'runtime/node.exe'], [() => payloadRoot, 'launcher/network-worker.mjs'], [() => payloadRoot, 'client/client.mjs'],
  [() => payloadRoot, 'server/shared/protocol.mjs'], [() => payloadRoot, 'node_modules/ws/package.json']];
async function checkNetworkFiles() {
  for (const [base, file] of NETWORK_FILES) {
    try { await access(join(base(), ...file.split('/'))); }
    catch { throw new Error(`The network service cannot start: missing file (${file}). Reinstall the launcher.`); }
  }
}
async function connect() {
  if (!config || client) return;
  await checkNetworkFiles();
  client = await createNetworkClient({...config,identityDirectory:userDirectory,useTicket:false}, {
    executable: join(bundledRoot, 'runtime', 'node.exe'),
    worker: join(payloadRoot, 'launcher', 'network-worker.mjs'),
    logFile: join(userDirectory, 'network-service.log') // diagnostic : écrit seulement si le service ne démarre pas
  });
  lastStatus = client.status;
  let lastPublish = 0;
  client.events.on('status', value => {
    lastStatus = value;
    if (Date.now() - lastPublish > 250) { lastPublish = Date.now(); publish(); }
  });
  publish();
}
// Version exigée : celle que le serveur sélectionné annonce (sinon la version prise en charge par le plugin).
let required = { ets2: NATIVE_GAME_VERSION, ats: { version: null, supported: false }, source: 'none' };
async function refreshRequirements() {
  const server = serverAddress ? await discover(serverAddress).catch(() => null) : null;
  const version = typeof server?.gameVersion === 'string' ? server.gameVersion.replace(/s$/, '').trim() : null;
  required = { ets2: /^\d{1,4}(?:\.\d{1,4}){1,4}$/.test(version ?? '') ? version : NATIVE_GAME_VERSION, ats: { version: null, supported: false }, source: version ? 'server' : 'none' };
  if (game) game = { ...game, requiredVersion: required.ets2, ...versionCompatibility(game.version, required.ets2) };
  return required.ets2;
}
const incompatiblePhase = () => game?.siteCompatible&&game?.nativeCompatible===false ? 'A launcher update is required for this ETS2 version' : required.ets2 ? 'Incompatible ETS2 version' : 'Required ETS2 version unavailable · check your connection';
async function detect() {
  phase = 'Searching Steam libraries…'; publish();
  await refreshRequirements();
  const games = await detectGames(preferences.gameRoot, undefined, required.ets2);
  game = games.find(item => item.compatible) ?? games[0] ?? null;
  if (game) game = { ...game, requiredVersion: required.ets2, ...versionCompatibility(game.version, required.ets2) };
  running = (await windowsInventory()).running;
  phase = game ? (game.compatible ? 'ETS2 detected · ready to launch' : incompatiblePhase()) : 'ETS2 not found · choose its folder';
  publish(); return state();
}
// Un lien qui sort du périmètre autorisé s'ouvre dans le navigateur par défaut, jamais dans l'application.
function openInBrowser(url) { if (trust.isExternal(url)) shell.openExternal(new URL(url).href).catch(() => {}); }
function secureWindow(target, allowNavigation, external = false) {
  target.webContents.setWindowOpenHandler(({ url }) => { if (external) openInBrowser(url); return { action: 'deny' }; });
  const guard = (event, url) => { if (!allowNavigation(url)) { event.preventDefault(); if (external) openInBrowser(url); } };
  target.webContents.on('will-navigate', guard);
  target.webContents.on('will-redirect', guard);
  target.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
}
// Une seule fenêtre, jamais plus : un lien heavymp:// ou une 2e instance ne fait que ramener la fenêtre existante au premier plan.
function showWindow() {
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show(); window.focus();
}
function trusted(event) {
  return event.sender === window?.webContents && event.senderFrame === window.webContents.mainFrame && trust.trustedFrame(event.senderFrame.url);
}
async function action(event, callback) {
  if (!trusted(event)) throw new Error('Action not allowed.');
  // Mise à jour obligatoire : TOUTE action est bloquée tant qu'elle n'est pas installée.
  const mustUpdate = updateBlock(updateRequired, describeRefusal);
  if (mustUpdate) return { ok: false, error: scrub(mustUpdate) };
  if (busy) return { ok: false, error: 'Another action is already in progress.' };
  busy = true; error = ''; publish();
  try { const result = await callback(); return { ok: true, state: state(), ...result }; }
  catch (exception) { if(exception.code==='session_expired')return {ok:false,error:exception.message};
    error = exception.code === 'EADDRINUSE'
    ? 'Another multiplayer client is already using the local ports. Close the old client or the demo and try again.'
    : exception.code === 'EACCES' || exception.code === 'EPERM'
      ? 'Access to the game folder was denied. Check this folder’s permissions and try again.' : exception.message; return { ok: false, error: scrub(error) }; }
  finally { await restoreStoppedProfiles().catch(e=>{error=error?error+' · '+e.message:e.message;});busy=false;publish(); }
}

// heavymp://auth?code=… : retour du navigateur par défaut après la connexion Steam/Discord (comme Discord).
// En développement (electron .), le protocole est enregistré pour l'utilisateur courant avec le chemin de l'application.
// Le lien heavymp:// est global à la session Windows : en développement on ne l'enregistre jamais (il écraserait celui d'un launcher installé),
// sauf demande explicite (LAUNCHER_REGISTER_PROTOCOL=1). Une version installée l'enregistre : un seul launcher à la fois doit le gérer.
if (process.defaultApp) { if (process.env.LAUNCHER_REGISTER_PROTOCOL === '1') app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [resolve(process.argv[1])]); }
else app.setAsDefaultProtocolClient(PROTOCOL);
const linkFrom = argv => argv.find(value => typeof value === 'string' && value.startsWith(`${PROTOCOL}://`));
let openLink = link => { pendingLink = link; }, pendingLink = linkFrom(process.argv);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, argv) => {
    showWindow();
    const link = linkFrom(argv); if (link) openLink(link);
  });
  await app.whenReady();
  userDirectory = app.getPath('userData'); await mkdir(userDirectory, { recursive: true });
  await restoreStoppedProfiles().catch(e=>{error=e.message;});
  try { preferences = JSON.parse(await readFile(join(userDirectory, 'preferences.json'), 'utf8')); } catch {}
  Menu.setApplicationMenu(null);
  // Garde-fou : toute fenêtre créée en plus de la fenêtre principale est détruite aussitôt.
  app.on('browser-window-created', (_event, created) => { if (BrowserWindow.getAllWindows().length > 1) created.destroy(); });
  // Fenêtre sans cadre : la barre de titre et les boutons réduire/agrandir/fermer sont dessinés par l'interface.
  // Outils de développement désactivés dans la version packagée.
  window = new BrowserWindow({ width: 1180, height: 780, minWidth: 940, minHeight: 700, frame: false,
    title: 'HeavyMP — Launcher', backgroundColor: '#090a0f', show: false, icon: join(sourceDirectory, '..', 'build', 'icon.png'),
    webPreferences: { preload: join(sourceDirectory, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: !app.isPackaged } });
  secureWindow(window, trust.allowNavigation, true);
  settings = await loadSettings(userDirectory);
  identityStore = await createStore(userDirectory);
  account = localAccount();
  openLink = link => {
    const route = parseDeepLink(link);
    if (route && !window.isDestroyed()) { showWindow(); window.webContents.send('launcher:navigate', route); }
  };
  // Pas de mise à jour automatique : une nouvelle version s'installe à la main.
  ipcMain.handle('launcher:update', async event => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    return { ok: false, error: scrub('Install the new version manually.') };
  });
  // Connexion Steam du launcher : navigateur par défaut → retour local → confirmation par Steam → nom et avatar du profil public.
  ipcMain.handle('launcher:signIn', async event => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    if (loginTask) return { ok: false, error: 'A sign-in is already in progress.' };
    try {
      loginTask = startSteamLogin({ openExternal: url => shell.openExternal(url) });
      const { params } = await loginTask.promise;
      const checked = await verifySteamAssertion(params, { fetch: (url, options) => net.fetch(url, options) });
      if (!checked.ok) return { ok: false, error: checked.reason === 'steam_unreachable' ? 'Steam could not be reached. Try again.' : 'Steam did not confirm the sign-in. Try again.' };
      const profile = await fetchSteamProfile(checked.steamId, { fetch: (url, options) => net.fetch(url, options) });
      await identityStore.setIdentity({ steamId: checked.steamId, ...profile });
      account = localAccount(); publish();
      return { ok: true };
    } catch (failure) {
      return { ok: false, error: failure?.code === 'cancelled' ? '' : String(failure?.message ?? failure) };
    } finally { loginTask = null; }
  });
  ipcMain.handle('launcher:cancelLogin', event => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    loginTask?.cancel(); return { ok: true };
  });
  ipcMain.handle('launcher:signOut', async event => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    loginTask?.cancel(); await identityStore.clear(); firstTicket = null; config = null; serverId = null; serverAddress = null; stopMapWatch(); await dropConnection();
    account = localAccount(); publish();
    return { ok: true };
  });
  ipcMain.handle('launcher:me', event => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    const identity = identityStore.identity();
    return { signedIn: Boolean(identity), name: identity?.name ?? null, avatar: identity?.avatar ?? null, servers: settings.extraServers.map(item => ({ id: directId(item.address), name: item.name })) };
  });
  ipcMain.handle('launcher:players', async (event, id) => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    const entry = settings.extraServers.find(item => directId(item.address) === id);
    if (!entry) return null;
    try {
      const server = await discover(entry.address);
      const reply = await net.fetch(server.endpoints.players, { headers: { Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(3000) });
      return reply.status === 200 ? await reply.json() : null;
    } catch { return null; }
  });
  // Liens externes : toujours dans le navigateur par défaut, jamais dans l'application.
  ipcMain.handle('launcher:openExternal', (event, url) => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    if (typeof url !== 'string' || !trust.isExternal(url)) return { ok: false };
    shell.openExternal(new URL(url).href).catch(() => {}); return { ok: true };
  });
  ipcMain.handle('launcher:settings:get', event => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    return settings;
  });
  // Ajout d'un serveur : l'adresse doit répondre à l'API de découverte d'un serveur HeavyMP (sinon message clair, rien n'est enregistré).
  ipcMain.handle('launcher:settings:save', async (event, value) => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    if (!Array.isArray(value?.extraServers)) return settings;
    const known = new Set(settings.extraServers.map(item => item.address));
    const next = [];
    for (const item of value.extraServers) {
      const address = normalizeServerAddress(item?.address);
      if (!known.has(address)) {
        try { await discover(address); } catch (failure) { throw new Error(/HeavyMP|HTTPS|description|discovery/i.test(failure.message) ? failure.message : 'This server cannot be reached.'); }
      }
      next.push({ address, name: item?.name });
    }
    settings = await saveSettings(userDirectory, { extraServers: next });
    return settings;
  });
  ipcMain.handle('launcher:directServers', async event => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    return probeServers(settings.extraServers, discover);
  });
  ipcMain.handle('launcher:window', (event, command) => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    if (command === 'minimize') window.minimize();
    else if (command === 'toggleMaximize') { if (window.isMaximized()) window.unmaximize(); else window.maximize(); }
    else if (command === 'close') window.close();
  });
  ipcMain.handle('launcher:state', event => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    return state();
  });
  ipcMain.handle('launcher:detect', event => action(event, detect));
  ipcMain.handle('launcher:chooseGame', event => action(event, async () => {
    const selection = await dialog.showOpenDialog(window, { title: 'Choose the Euro Truck Simulator 2 folder', properties: ['openDirectory'] });
    if (selection.canceled) return;
    await refreshRequirements();
    game = await inspectGame(selection.filePaths[0], required.ets2); preferences.gameRoot = game.root; await savePreferences();
    phase = game.compatible ? 'ETS2 detected · ready to launch' : incompatiblePhase();
  }));
  // Choix du serveur par identifiant : la page ne manipule jamais d'adresse.
  ipcMain.handle('launcher:selectServer', (event,id,interactive) => action(event,async()=>{
    if(typeof id!=='string'||!/^[a-z0-9_-]{1,32}$/.test(id))throw Error('Invalid server.');
    const blocked = playBlock(account, describeRefusal);if (blocked) throw new Error(blocked);
    await useServer(id, interactive !== false);return {};
  }));
  ipcMain.handle('launcher:launch', event => action(event, async () => {
    const trace=createLaunchDiagnostics(userDirectory,{onError:()=>console.warn('Launcher: launch diagnostics could not be saved.')});
    let launchReady=false;
    try{
    // État du compte à jour juste avant de jouer : banni (site ou jeu), Steam non lié, launcher trop ancien.
    await trace.step('account',()=>syncAccount());
    const mustUpdate = updateBlock(updateRequired, describeRefusal) ?? playBlock(account, describeRefusal);
    if (mustUpdate) throw new Error(mustUpdate);
    if (!game) throw new Error('Choose the ETS2 folder before launching the game.');
    if (!config) throw new Error('Choose a server before launching the game.');
    await verifyLaunchAssets(join(payloadRoot,'native','build','heavymp-ui.dll'));
    await trace.step('requirements',()=>refreshRequirements());
    game = await trace.step('game.inspect',()=>inspectGame(game.root, required.ets2));
    phase = 'Installing the HeavyMP plugin…'; publish();
    await trace.step('plugin.install',()=>installPlugin(game, join(payloadRoot, 'native', 'build', 'heavymp-telemetry.dll'), join(userDirectory, 'plugin-backups'),
      windowsInventory, join(payloadRoot, 'native', 'heavymp-render.ini')));
    await trace.plugins(game.root);
    const inventory = await windowsInventory();
    if (inventory.running) throw new Error('ETS2 has just started. Close it before preparing the multiplayer launch.');
    phase = 'Checking server content…';publish();
    const map=await trace.step('content.discover',()=>discoverMap(config,{fetch:(url,options)=>net.fetch(url,options)}));
    await restoreStoppedProfiles();
    const preparedMap=await trace.step('content.stage',()=>stageServerContent(map,{directory:userDirectory,serverId,gameRoot:game.root,fetch:(url,options)=>net.fetch(url,options),progress:value=>{phase=value;publish();}}));
    const module=map?.manifest.module??'europe',standalone=module!=='europe';
    const starterCareer=standalone&&await hasMapCareer(inventory.documents,module,{requireSave:true})===false;
    const contentSession=await trace.step('content.session',()=>prepareContentSession(preparedMap,{directory:userDirectory,executable:game.executable,starterCareer}));
    try{
    await retireLegacyMapFiles({directory:userDirectory,documents:inventory.documents,isRunning:async()=>(await windowsInventory()).running});
    stopMapWatch();
    const hasCareer=standalone?await hasMapCareer(inventory.documents,module):null;
    const careerHint=hasCareer===false?`In ETS2, choose New Career and select ${module}.mbd as the map module`
      :hasCareer===true?`In ETS2, select your existing ${module}.mbd career`
      :`In ETS2, create or select a career using ${module}.mbd`;
    if(standalone)trace.mark('game.map-career',{found:hasCareer});
    config.mapModule=module;config.mapReady=false;
    await reconcileLaunchNetwork({
      client,currentRevision:config.mapRevision,nextRevision:map?.revision,
      disconnect:async()=>{const previous=client;client=null;lastStatus=null;await previous.close();},
      connect:async revision=>{config.mapRevision=revision;await connect();}
    });
    client?.setMapReady(false);
    await trace.step('network.connect',()=>connect());
    const trafficPolicy=await trace.step('traffic.policy',()=>standalone
      ? standaloneTrafficPolicy(serverContentOrigin(config),{fetch:(url,options)=>net.fetch(url,options)})
      : serverTrafficPolicy(()=>client?.status));
    phase=trafficPolicy.enabled?'Preparing synchronised traffic…':'Disabling AI traffic…';publish();
    await configureServerTraffic(join(inventory.documents,'Euro Truck Simulator 2','config.cfg'),join(userDirectory,'game-backups'),trafficPolicy);
    // Mode développeur d'ETS2 (téléportation, console) : seulement avec la permission « game.developer », remis à 0 pour tous les autres.
    await setDeveloperMode(join(inventory.documents, 'Euro Truck Simulator 2', 'config.cfg'), join(userDirectory, 'game-backups'), canUseDeveloperMode(account));
    await trace.step('network.connect',()=>connect());
    phase = 'Starting ETS2 through Steam…'; publish();
    trace.mark('steam.start');
    const result=await launchSession(game,join(payloadRoot,'native','build','heavymp-ui.dll'),join(app.getPath('appData'),'HeavyMP Launcher'),{
      launchSteam:()=>trace.step('steam.dispatch',()=>launchMapSteam(preparedMap,inventory,{arguments:contentSession.arguments})),
      onWaitingForGame:()=>contentSession.renew(),
      requireWindow:false,
      onGameDetected:async process=>{
        trace.mark('game.detected');
        // Claim the process before SDK init, without waiting for a game window.
        // Explicit native receipt authorizes uploads independently of menu ACK.
        await contentSession.claim(process);
        await trace.step('game.early-menu',()=>contentSession.waitEarlyMenu({isAlive:async()=>(await gameProcesses()).some(p=>p.pid===process.pid&&p.created===process.created),progress:value=>{phase=value;publish();}}));
        await trace.step('game.content-sdk',()=>contentSession.wait({isAlive:async()=>(await gameProcesses()).some(p=>p.pid===process.pid&&p.created===process.created),progress:value=>{phase=value;publish();}}));
        if(!standalone){client?.setMapReady(true);return;}
        mapWatch=watchMapSession({
          log:join(inventory.documents,'Euro Truck Simulator 2','game.log.txt'),token:contentSession.logSession,expected:module,
          onState({ready,loaded,loading}){
            config.mapReady=ready;client?.setMapReady(ready);
            phase=ready?'Map '+module+'.mbd loaded · multiplayer enabled'
              :loaded?careerHint+' · current map: '+loaded+'.mbd'
              :loading===module?'Loading '+module+'.mbd…'
              :careerHint;
            publish();
          }
        });
      },
      isLoaded:async()=>client?.status?.telemetry===true&&client.status.renderer?.hooked===true,
      progress:value=>{phase=value;publish();}
    });
    if(!standalone)phase = 'HeavyMP session started · in-game chat available';
    else if(!config.mapReady)phase=careerHint;
    launchReady=true;
    return { launched: true,pid:result.pid };
    }finally{await contentSession.cleanup();}
    }finally{if(!launchReady&&mapWatch){stopMapWatch();config.mapReady=false;client?.setMapReady(false);}await trace.finish(launchReady);}
  }));
  await (devUrl ? window.loadURL(devUrl) : window.loadFile(rendererFile)).catch(() => {});
  window.show();
  // Lien heavymp:// reçu avant l'ouverture de la fenêtre (retour Steam, serveur) : transmis à l'interface une fois chargée.
  const initialLink = pendingLink;
  if (initialLink) window.webContents.once('did-finish-load', () => setTimeout(() => openLink(initialLink), 300));
  try { await detect(); } catch (e) { error = e.message; publish(); }
    const polling = setInterval(async () => {
    try { const next = (await windowsInventory()).running; if(!next&&!busy&&mapWatch){stopMapWatch();config.mapReady=false;client?.setMapReady(false);}if(!next&&!busy&&(profileCleanup||running))await restoreStoppedProfiles();if (next !== running) { running = next; publish(); } } catch(e) {if(error!==e.message){error=e.message;publish();}}
  }, 3000);
  app.on('window-all-closed', () => app.quit());
  let quitting=false;
  app.on('before-quit', event => {
    if(quitting)return;event.preventDefault();quitting=true;
    clearInterval(polling);stopMapWatch();updater?.stop();client?.close().catch(()=>{});
    restoreStoppedProfiles().catch(()=>{}).finally(()=>app.quit());
  });
}
