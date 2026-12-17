import {serverTrafficPolicy,standaloneTrafficPolicy} from './traffic-launch.mjs';
import {watchMapSession} from './map-session.mjs';
import {hasMapCareer} from './profile-mods.mjs';
import {discoverMap,discoverLaunchContent,serverContentOrigin,launchMapSteam,restoreProfileMods} from './content.mjs';
import {listServerCache,removeServerCacheFile,serverCacheFile,serverCacheFolder,stageServerContent} from './content-manager.mjs';
import {cacheBase,cacheFolderLabel,moveServerCache} from './cache-location.mjs';
import {createLauncherUpdater,launcherUpdatesEnabled} from './launcher-updater.mjs';
import {prepareContentSession} from './content-session.mjs';
import {chooseOptionalProfile,resolveOptionalMods} from './optional-mods.mjs';
import {createCareerPicker} from './career-picker.mjs';
import { app, BrowserWindow, ipcMain, dialog, shell, Menu, net } from 'electron';
import { readFile, writeFile, mkdir, access, appendFile } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GAMES, activeGame, setActiveGame, nativeVersionOf } from './active-game.mjs';
import { NATIVE_GAME_VERSION, detectGameHome, detectGames, inspectGame, versionCompatibility, installPlugin, configureServerTraffic, setDeveloperMode, verifyCustomHomeBridge, verifyMultiplayerProcess, windowsInventory } from './game.mjs';
import {launchSession,verifyLaunchAssets,gameProcesses} from './session.mjs';
import {createLaunchDiagnostics} from './launch-diagnostics.mjs';
import { createNetworkClient,reconcileLaunchNetwork,waitForServerAdmission } from './network-process.mjs';
import { playBlock, updateBlock, canUseDeveloperMode } from './account-sync.mjs';
import { PROTOCOL, createTrust, parseDeepLink, scrubAddress } from './config.mjs';
import { loadSettings, saveSettings, normalizeServerAddress } from './settings.mjs';
import { connectionAddress, directId, loadServerPage, probeServers } from './servers.mjs';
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
const buildMetadata=JSON.parse(await readFile(join(sourceDirectory,'..','package.json'),'utf8'));
const releasesUrl=`https://github.com/${buildMetadata.heavyMpReleaseRepository??'FarboundStudios/launcher'}/releases`;
const { cleanName, port } = await import(pathToFileURL(join(payloadRoot, 'server', 'shared', 'protocol.mjs')).href);
const { canonicalRoom } = await import(pathToFileURL(join(payloadRoot, 'server', 'shared', 'branding.mjs')).href);
const { describeRefusal } = await import(pathToFileURL(join(payloadRoot, 'server', 'shared', 'refusals.mjs')).href);
// API de découverte publique du serveur type (nom, état, version du jeu, joueurs, salon, carte), fournie avec le serveur.
const { discoverCommunityServer, fetchCommunityLogo } = await import(pathToFileURL(join(payloadRoot, 'launcher', 'server-discovery.mjs')).href);
let restoringProfiles=null;
async function restoreStoppedProfiles(){
 if(!userDirectory)return;
 if(restoringProfiles)return restoringProfiles;
 restoringProfiles=(async()=>{
  const inventory=await windowsInventory();if(inventory.running)return;
  await restoreProfileMods({directory:userDirectory,documents:inventory.documents});
 })().finally(()=>{restoringProfiles=null;});
 return restoringProfiles;
}
let mapWatch;
function stopMapWatch(){mapWatch?.stop();mapWatch=null;}
let updater = null, window, game = null, config = null, serverId = null, client = null, busy = false, running = false;
let serverContent = null, sessionReady = false;
function resetGameSession() {
  stopMapWatch();
  sessionReady = false;
  if (config) config.mapReady = false;
  client?.setMapReady(false);
}
// Compte (api/sync : bannissement, Steam, grade, permissions en jeu), mise à jour exigée par le site, ticket de la 1re connexion, dernière synchronisation.
let account = null, updateRequired = null, firstTicket = null;
let phase = 'Looking for ETS2…', error = '', lastStatus = null, preferences = {}, userDirectory, selecting = Promise.resolve();
// L'adresse du serveur ne doit jamais atteindre la page : l'état public n'expose que l'identifiant du serveur,
// et les messages d'erreur sont nettoyés de toute adresse (nom d'hôte, IP) avant d'être transmis.
const scrub = text => scrubAddress(text, config?.host);
const publicConfig = () => ({ name: config?.name ?? null, room: config?.room ?? 'HeavyMP', mapModule:config?.mapModule??activeGame().defaultModule, serverId, ready: Boolean(config) });
function checkSavedServer(id){
 const server=settings.extraServers.find(server=>directId(server.address)===id);
 if(!server)throw Error('This server is not in your list.');
 return server;
}
const careerPicker = createCareerPicker();
const state = () => ({ launcher: { version: launcherVersion, releasesUrl, autoUpdateSupported:Boolean(updater) }, update: updater?.status() ?? null,
  autoLauncherUpdates:launcherUpdatesEnabled(preferences),autoServerUpdates:preferences.autoServerUpdates===true,
  account, updateRequired, game, installs, running, busy, phase, sessionReady, serverContent, careerChoice: careerPicker.current(), error: scrub(error), config: publicConfig(), network: lastStatus ? {
  connected: lastStatus.connected, mapReady:lastStatus.mapReady??null, telemetry: lastStatus.telemetry, pingMs: lastStatus.pingMs, diagnostics:lastStatus.network??null,
  announcement: lastStatus.connected ? lastStatus.chat?.findLast(message=>message.system===true&&/^\[(?:Announcement|Annonce)\] /.test(message.text))?.text.replace(/^\[(?:Announcement|Annonce)\] /,'') : null,
  players: lastStatus.playerCount??lastStatus.players.length, error: scrub(lastStatus.error), refusal: lastStatus.refusal?{code:String(lastStatus.refusal.code),reason:scrub(lastStatus.refusal.reason??null)}:null, renderer: lastStatus.renderer, appearance: lastStatus.appearance, trailerAppearance:lastStatus.trailerAppearance,
  world:lastStatus.world,worldCompatible:lastStatus.worldCompatible,hornCompatible:lastStatus.hornCompatible
} : null });
function publish() { if (window && !window.isDestroyed()) window.webContents.send('launcher:status', state()); }
// Paramètres fournis par le site pour le compte connecté (pseudo de jeu, adresse, salon) : rien n'est saisi par l'utilisateur.
function validateConfig(value) {
  if (!value || typeof value !== 'object' || !cleanName(value.name)) throw new Error('Invalid player name: check your account profile.');
  if (typeof value.host !== 'string' || !/^(?=.{1,253}$)[a-z0-9:.\-]+$/i.test(value.host)) throw new Error('Server unavailable.');
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(value.room ?? 'HeavyMP')) throw new Error('Server unavailable.');
  return { name: cleanName(value.name), host: value.host, port: port(value.port, 443), room: canonicalRoom(value.room),
    telemetryPort: 34061, monitorPort: 34062, vehiclePort: 34063, localWebsocket: value.localWebsocket === true };
}
async function savePreferences() { await writeFile(join(userDirectory, 'preferences.json'), JSON.stringify(preferences, null, 2)); }
// Découverte d'un serveur par son adresse : lue directement, sans identifiant.
const discover = address => discoverCommunityServer(address, { fetch: (url, options) => net.fetch(url, options) });
const contentFetch = {fetch:(url,options)=>net.fetch(url,options)};
async function serverLaunchContent(policy) {
  const content=await discoverLaunchContent(config,contentFetch);
  if(policy.map && (content.map?.revision??null)!==policy.map.revision){
    throw Error('The server changed its published files. Check server files again.');
  }
  return content;
}
function reportServerContent(progress, revision) {
  const previous=serverContent?.serverId===serverId&&serverContent.revision===revision?serverContent:null;
  const activity=[...(previous?.activity??[])];
  if(progress.file&&(previous?.stage!==progress.stage||previous?.file!==progress.file)){
    const verb={checking:'Checking',downloading:'Downloading',verifying:'Verifying'}[progress.stage];
    if(verb)activity.push(verb+' '+progress.file);
  }
  serverContent={serverId,revision,...progress,activity:activity.slice(-3)};
  publish();
}
async function checkServerFiles(map, download) {
  const revision=map?.revision??null;
  if(map&&!game)throw Error('Choose the ETS2 folder before checking server files.');
  return stageServerContent(map,{
    directory:await cacheBase(userDirectory),serverId,gameRoot:game?.root,...contentFetch,download,
    onContentProgress:progress=>reportServerContent(progress,revision)
  });
}
// Paramètres de connexion : le joueur se connecte en « invité » avec le nom de son profil Steam et son identité locale (client/identity.mjs).
// Il n'y a ni ticket ni API : le serveur type accepte les invités (connection.auth === "guest").
async function fetchConnection(id) {
  const identity = identityStore.identity();
  if (!identity) throw Object.assign(new Error('Sign in with Steam first.'), { code: 'signin_required' });
  const entry = settings.extraServers.find(item => directId(item.address) === id);
  if (!entry) throw new Error('This server is not in your list.');
  const server = await discover(entry.address);
  if (!server.online) throw new Error(`This server is ${server.status}.`);
  if (!GAMES[server.game]?.available) throw new Error(`This server runs ${GAMES[server.game]?.name ?? 'another game'}, which this launcher does not support yet.`);
  return { config: { ...validateConfig({ name: identity.name, ...connectionAddress(server.origin), room: server.room }), game: server.game }, address: entry.address };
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
    if (id === serverId && client?.status?.connected) return;
    const retrySameServer=id===serverId&&Boolean(client);
    // En parallèle : ETS2 est-il fermé ? (PowerShell) et ticket + paramètres du site : la connexion au serveur ne perd pas de temps.
    const [inventory, fetched] = await Promise.all([windowsInventory(), fetchConnection(id, interactive)]);
    if(inventory.running)throw Error('Close ETS2 before switching servers.');
    const next = fetched.config;
    setActiveGame(next.game);
    next.ets2Home = join(inventory.documents, activeGame().documents);
    const map=await discoverMap(next,{fetch:(url,options)=>net.fetch(url,options)});next.mapRevision=map?.revision??null;next.mapModule=map?.manifest.module??activeGame().defaultModule;next.mapReady=false;
    resetGameSession();
    serverContent = null;
    if (client) { const previous=client;client=null;lastStatus=null;await previous.close(); }
    config = next; serverId = id; serverAddress = fetched.address;
    if ((game?.gameId ?? 'ets2') !== activeGame().id) { game = null; await detect(); } else await refreshRequirements();
    phase = game ? (game.compatible ? gameLabel() + ' detected · ready to launch' : incompatiblePhase()) : gameLabel() + ' not found · choose its folder';
    publish();
    await connect(retrySameServer);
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
async function connect(retryPreviousAdmission=false) {
  if (!config || client) return;
  await checkNetworkFiles();
  client = await createNetworkClient({...config,identityDirectory:userDirectory,useTicket:false,retryPreviousAdmission}, {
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
const gameLabel = () => activeGame().short;
const rootPreference = () => (activeGame().id === 'ets2' ? 'gameRoot' : activeGame().id + 'Root');
let required = { version: NATIVE_GAME_VERSION, source: 'none' };
// Installations de chaque jeu (ETS2 et ATS séparément) pour les réglages : indépendantes du serveur sélectionné.
let installs = {};
const rootKey = id => (id === 'ets2' ? 'gameRoot' : id + 'Root');
async function scanInstalls() {
  const next = {};
  for (const [id, definition] of Object.entries(GAMES)) {
    if (definition.available === false) continue;
    try {
      const found = (await detectGames(preferences[rootKey(id)], undefined, null, id))[0] ?? null;
      next[id] = { id, name: definition.name, short: definition.short, version: found?.version ?? null, root: found?.root ?? null, detected: Boolean(found) };
    } catch { next[id] = { id, name: definition.name, short: definition.short, version: null, root: null, detected: false }; }
  }
  installs = next;
}
async function refreshRequirements() {
  const server = serverAddress ? await discover(serverAddress).catch(() => null) : null;
  const version = typeof server?.gameVersion === 'string' ? server.gameVersion.replace(/s$/, '').trim() : null;
  if (server?.game) setActiveGame(server.game);
  required = { version: /^\d{1,4}(?:\.\d{1,4}){1,4}$/.test(version ?? '') ? version : nativeVersionOf(activeGame().id), source: version ? 'server' : 'none' };
  if (game) game = { ...game, requiredVersion: required.version, ...versionCompatibility(game.version, required.version, nativeVersionOf(activeGame().id)) };
  return required.version;
}
const incompatiblePhase = () => game?.siteCompatible&&game?.nativeCompatible===false ? 'A launcher update is required for this ' + gameLabel() + ' version' : required.version ? 'Incompatible ' + gameLabel() + ' version' : 'Required ' + gameLabel() + ' version unavailable · check your connection';
async function detect() {
  phase = 'Searching Steam libraries…'; publish();
  await refreshRequirements();
  const games = await detectGames(preferences[rootPreference()], undefined, required.version, activeGame().id);
  game = games.find(item => item.compatible) ?? games[0] ?? null;
  if (game) game = { ...game, requiredVersion: required.version, ...versionCompatibility(game.version, required.version, nativeVersionOf(activeGame().id)) };
  await scanInstalls();
  running = (await windowsInventory()).running;
  phase = game ? (game.compatible ? gameLabel() + ' detected · ready to launch' : incompatiblePhase()) : gameLabel() + ' not found · choose its folder';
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
  let result;
  try { result = await callback(); }
  catch (exception) { if(exception.code==='session_expired')return {ok:false,error:exception.message};
    error = exception.code === 'EADDRINUSE'
    ? 'Another multiplayer client is already using the local ports. Close the old client or the demo and try again.'
    : exception.code === 'EACCES' || exception.code === 'EPERM'
      ? 'Access to the game folder was denied. Check this folder’s permissions and try again.' : exception.message; return { ok: false, error: scrub(error) }; }
  finally { await restoreStoppedProfiles().catch(e=>{error=error?error+' · '+e.message:e.message;});busy=false;publish(); }
  return { ok: true, ...result, state: state() };
}

// heavymp://auth?code=… : retour du navigateur par défaut après la connexion Steam/Discord (comme Discord).
// En développement (electron .), le protocole est enregistré pour l'utilisateur courant avec le chemin de l'application.
// Le lien heavymp:// est global à la session Windows : en développement on ne l'enregistre jamais (il écraserait celui d'un launcher installé),
// sauf demande explicite (LAUNCHER_REGISTER_PROTOCOL=1). Une version installée l'enregistre : un seul launcher à la fois doit le gérer.
if (process.defaultApp) { if (process.env.LAUNCHER_REGISTER_PROTOCOL === '1') app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [resolve(process.argv[1])]); }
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
    title: 'HeavyMP Launcher', backgroundColor: '#090a0f', show: false,
    webPreferences: { preload: join(sourceDirectory, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: !app.isPackaged } });
  secureWindow(window, trust.allowNavigation, true);
  window.on('closed', () => careerPicker.cancel());
  window.webContents.on('render-process-gone', () => careerPicker.cancel());
  window.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) careerPicker.cancel();
  });
  settings = await loadSettings(userDirectory);
  identityStore = await createStore(userDirectory);
  account = localAccount();
  if(app.isPackaged&&process.platform==='win32'&&!process.env.PORTABLE_EXECUTABLE_FILE){
    const feed=await access(join(process.resourcesPath,'app-update.yml')).then(()=>true,()=>false);
    if(feed){
      const {default:electronUpdater}=await import('electron-updater');
      updater=createLauncherUpdater(electronUpdater.autoUpdater,{
        onChange:publish,
        isAutomatic:()=>launcherUpdatesEnabled(preferences),
        canInstall:async()=>!running&&!busy&&!(await windowsInventory()).running&&!busy,
      });
    }
  }
  openLink = link => {
    const route = parseDeepLink(link);
    if (route && !window.isDestroyed()) { showWindow(); window.webContents.send('launcher:navigate', route); }
  };
  ipcMain.handle('launcher:update', async (event,command) => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    if (!updater||!['check','download','install'].includes(command)) return {ok:false,error:'Open Releases to update this build.'};
    if(command==='install'&&(running||busy))return {ok:false,error:'Close ETS2 and wait for launcher tasks to finish before installing.'};
    await updater.command(command);
    const update=updater.status();
    return update.status==='error'?{ok:false,error:update.error}:{ok:true};
  });
  ipcMain.handle('launcher:autoUpdate', (event,category,enabled) => action(event,async()=>{
    if(!['autoLauncherUpdates','autoServerUpdates'].includes(category)||typeof enabled!=='boolean')throw Error('Invalid update preference.');
    if(category==='autoLauncherUpdates'&&!updater)throw Error('Automatic launcher updates require the Windows installer.');
    preferences={...preferences,[category]:enabled};
    await savePreferences();
  }));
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
    loginTask?.cancel(); await identityStore.clear(); firstTicket = null; resetGameSession(); config = null; serverId = null; serverAddress = null; serverContent = null; await dropConnection();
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
    const rows=await probeServers(settings.extraServers,discover,server=>fetchCommunityLogo(server,contentFetch),contentFetch);
    const directory=await cacheBase(userDirectory).catch(()=>null);
    return Promise.all(rows.map(async row=>{
      const cache=directory&&await listServerCache(directory,row.id).catch(()=>null);
      return {...row,hasCache:Boolean(cache),cachedFileCount:cache?.files.filter(file=>file.cached).length??0,cachedRevision:cache?.files.every(file=>file.cached)?cache.revision:null};
    }));
  });
  ipcMain.handle('launcher:serverPage', async(event,id)=>{
    if(!trusted(event))throw Error('Action not allowed.');
    const {address}=checkSavedServer(id);
    return loadServerPage(address,discover,contentFetch);
  });
  ipcMain.handle('launcher:cache:location',async event=>{
    if(!trusted(event))throw Error('Action not allowed.');
    return cacheFolderLabel(userDirectory);
  });
  ipcMain.handle('launcher:cache:choose',event=>action(event,async()=>{
    if((await windowsInventory()).running)throw Error('Close ETS2 before moving server files.');
    const picked=await dialog.showOpenDialog(window,{title:'Choose a location for all server cache files',properties:['openDirectory']});
    if(picked.canceled)return {};
    const target=join(picked.filePaths[0],'HeavyMP Server Cache');
    const {response}=await dialog.showMessageBox(window,{type:'question',title:'Change server cache folder',message:'Use this folder for server files?',
      detail:`The new cache folder will be ${target}. Available downloads will move to it. You can download missing files again.`,buttons:['Cancel','Use folder'],defaultId:0,cancelId:0});
    if(response!==1)return {};
    if((await windowsInventory()).running)throw Error('Close ETS2 before moving server files.');
    phase='Moving server cache…';publish();
    const result=await moveServerCache(userDirectory,picked.filePaths[0],{progress(copied,total){
      phase=total?`Moving server cache… ${Math.floor(copied/total*100)}%`:'Creating server cache folder…';publish();
    }});
    phase=game?.compatible?'ETS2 detected · ready to launch':'Server cache moved';
    if(result.oldCopy)error='Cache moved. The old copy could not be removed from '+result.oldCopy+'.';
    return {cachePath:result.path};
  }));
  ipcMain.handle('launcher:cache:list',async(event,id)=>{
    if(!trusted(event))throw Error('Action not allowed.');
    checkSavedServer(id);
    return (await listServerCache(await cacheBase(userDirectory),id))?.files??[];
  });
  ipcMain.handle('launcher:cache:open',async(event,id,digest)=>{
    if(!trusted(event))throw Error('Action not allowed.');
    checkSavedServer(id);
    const directory=await cacheBase(userDirectory);
    if(digest!==undefined){
      const file=await serverCacheFile(directory,id,digest);
      if(!file)throw Error('This file is missing from the cache.');
      shell.showItemInFolder(file);
    }else{
      const message=await shell.openPath(await serverCacheFolder(directory,id));
      if(message)throw Error('Could not open this server’s cache folder.');
    }
    return {ok:true};
  });
  ipcMain.handle('launcher:cache:remove',(event,id,digest)=>action(event,async()=>{
    checkSavedServer(id);
    if((await windowsInventory()).running)throw Error('Close ETS2 before removing cached files.');
    const directory=await cacheBase(userDirectory);
    const cache=await listServerCache(directory,id);
    const files=cache?.files.filter(item=>item.cached&&(digest===undefined||item.sha256===digest))??[];
    if(!files.length)throw Error('There are no matching downloaded files in this server cache.');
    const all=digest===undefined;
    const {response}=await dialog.showMessageBox(window,{
      type:'question',title:all?'Uninstall cached files':'Remove cached file',message:all?'Uninstall all downloaded files for this server?':'Remove '+files[0].name+' from this server’s cache?',
      detail:'HeavyMP will restore required files when you update this server.',buttons:['Cancel',all?'Uninstall':'Remove'],defaultId:0,cancelId:0
    });
    if(response!==1)return {};
    if((await windowsInventory()).running)throw Error('ETS2 started while the confirmation was open. Try again after closing it.');
    for(const file of files)await removeServerCacheFile(directory,id,file.sha256);
    if(id===serverId){
      const updated=await listServerCache(directory,id);
      const missing=new Map(updated.files.filter(row=>!row.available).map(row=>[row.sha256,row.size]));
      const cachedFiles=updated.files.filter(row=>row.cached).length;
      reportServerContent({stage:'required',totalFiles:updated.files.length,
        completedFiles:cachedFiles,cachedFiles,receivedBytes:0,
        totalBytes:[...missing.values()].reduce((total,size)=>total+size,0)},updated.revision);
    }
    return {};
  }));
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
  ipcMain.handle('launcher:career:respond', (event, token, selection) => {
    if (!trusted(event)) throw new Error('Action not allowed.');
    const accepted = careerPicker.answer(token, selection);
    if (accepted) publish();
    return accepted;
  });
  ipcMain.handle('launcher:detect', event => action(event, detect));
  ipcMain.handle('launcher:chooseGame', (event, requested) => action(event, async () => {
    const id = typeof requested === 'string' && Object.hasOwn(GAMES, requested) ? requested : activeGame().id;
    const selection = await dialog.showOpenDialog(window, { title: 'Choose the ' + GAMES[id].name + ' folder', properties: ['openDirectory'] });
    if (selection.canceled) return;
    await refreshRequirements();
    const chosen = await inspectGame(selection.filePaths[0], null, id);
    preferences[rootKey(id)] = chosen.root; await savePreferences();
    await scanInstalls();
    if (id === activeGame().id) {
      game = await inspectGame(chosen.root, required.version, id);
      phase = game.compatible ? gameLabel() + ' detected · ready to launch' : incompatiblePhase();
    }
  }));
  // Choix du serveur par identifiant : la page ne manipule jamais d'adresse.
  ipcMain.handle('launcher:selectServer', (event,id,interactive) => action(event,async()=>{
    if(typeof id!=='string'||!/^[a-z0-9_-]{1,32}$/.test(id))throw Error('Invalid server.');
    const blocked = playBlock(account, describeRefusal);if (blocked) throw new Error(blocked);
    await useServer(id, interactive !== false);return {};
  }));
  ipcMain.handle('launcher:prepareServer', (event,id,download) => action(event,async()=>{
    if(id!==serverId||!config)throw Error('Choose a server before checking its files.');
    if(running)throw Error('Close ETS2 before updating server files.');
    reportServerContent({stage:'checking'},null);
    try{
      const policy=await discover(serverAddress);
      if(!policy.online)throw Error('This server is '+policy.status+'.');
      const {map,optionalOrder}=await serverLaunchContent(policy);
      await checkServerFiles(map,download===true);
      const needsNewAdmission=config.mapRevision!==(map?.revision??null)||config.optionalModsActive&&config.optionalOrderRevision!==(optionalOrder?.revision??null);
      if(needsNewAdmission){
        resetGameSession();
        await dropConnection();
        Object.assign(config,{mapRevision:map?.revision??null,mapModule:map?.manifest.module??activeGame().defaultModule,optionalModsActive:false,optionalOrderRevision:null});
        await connect(true);
      }
    }catch(error){
      reportServerContent({stage:'failed'},serverContent?.revision??null);
      throw error;
    }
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
    resetGameSession();
    const ui=join(payloadRoot,'native','build','heavymp-ui.dll');
    const plugin=join(payloadRoot, 'native', 'build', 'heavymp-telemetry.dll');
    await verifyLaunchAssets(ui);
    await trace.step('requirements',()=>refreshRequirements());
    game = await trace.step('game.inspect',()=>inspectGame(game.root, required.version, activeGame().id));
    const inventory = await windowsInventory();
    if (inventory.running) throw new Error('ETS2 has just started. Close it before preparing the multiplayer launch.');
    const policy=await discover(serverAddress);
    if(!policy.online)throw Error('This server is '+policy.status+'.');
    const fetchOptions=contentFetch;
    phase = 'Checking server content…';publish();
    reportServerContent({stage:'checking'},null);
    const {map,optionalOrder}=await trace.step('content.discover',()=>serverLaunchContent(policy));
    const preparedMap=await trace.step('content.stage',()=>checkServerFiles(map,false));
    if(map&&!preparedMap)throw Error('Server files need an update. Download them before playing.');
    const gameHome=await trace.step('game.home',()=>detectGameHome(inventory,identityStore.identity()?.steamId,game));
    if(gameHome.blocked)throw Error('Steam launch option '+gameHome.blocked+' conflicts with HeavyMP. Check ETS2 → Properties → General → Launch Options.');
    const cacheDirectory=await cacheBase(userDirectory);
    if(gameHome.customHome||cacheDirectory!==userDirectory)await trace.step('game.content-bridge',()=>verifyCustomHomeBridge(plugin,{relocatedCache:cacheDirectory!==userDirectory}));
    phase = 'Installing the HeavyMP plugin…'; publish();
    await trace.step('plugin.install',()=>installPlugin(game,plugin,join(userDirectory,'plugin-backups'),
      windowsInventory,join(payloadRoot,'native','heavymp-render.ini')));
    await trace.plugins(game.root);
    await restoreStoppedProfiles();
    let optionalGroups=[],skippedOptional=[],optionalProfileFound=true,optionalProfile=null;
    if(policy.allowOptionalMods&&optionalOrder?.slots.length){
      const progress=value=>{phase=value;publish();};
      const choice=await chooseOptionalProfile({home:gameHome.path,choose(careers,preferredIndex){
        if(window.isDestroyed()||!trusted(event)||window.webContents.isLoadingMainFrame())return null;
        const answer=careerPicker.request(careers,preferredIndex);
        phase='Choose an ETS2 career';
        publish();
        return answer;
      }});
      if(choice.cancelled){phase='Launch cancelled';return {launched:false};}
      if(choice.profile){
        const result=await trace.step('content.optional',()=>resolveOptionalMods({
          slots:optionalOrder.slots,inventory,game,gameHome:gameHome.path,directory:cacheDirectory,progress,
          profileKey:choice.profile.key,maxPackages:256-(map?.manifest.files.length??0)
        }));
        optionalGroups=result.groups;
        skippedOptional=result.skipped;
        optionalProfileFound=result.profileFound;
        optionalProfile=choice.profile;
      }else optionalProfileFound=choice.withoutOptional===true;
      if(!optionalProfileFound)trace.mark('content.optional.profile_unavailable');
      if(skippedOptional.length)trace.mark('content.optional.skipped',{mods:skippedOptional});
    }
    const module=map?.manifest.module??activeGame().defaultModule,standalone=module!==activeGame().defaultModule;
    const gameDataParent=dirname(gameHome.path);
    const starterCareer=standalone&&await hasMapCareer(gameDataParent,module,{requireSave:true})===false;
    if(optionalGroups.length){
      if(!(await discover(serverAddress)).allowOptionalMods)throw Error('This server disabled optional mods. Play again without them.');
      const latestOrder=(await discoverLaunchContent(config,fetchOptions)).optionalOrder;
      if(latestOrder?.revision!==optionalOrder?.revision)throw Error('The server changed its load order. Press Play again for the new order.');
    }
    const contentSession=await trace.step('content.session',()=>prepareContentSession(preparedMap,{directory:userDirectory,executable:game.executable,starterCareer,optionalGroups}));
    try{
    const hasCareer=standalone?await hasMapCareer(gameDataParent,module):null;
    const careerHint=hasCareer===false?`In ETS2, choose New Career and select ${module}.mbd as the map module`
      :hasCareer===true?`In ETS2, select your existing ${module}.mbd career`
      :`In ETS2, create or select a career using ${module}.mbd`;
    if(standalone)trace.mark('game.map-career',{found:hasCareer});
    config.mapModule=module;config.mapReady=false;
    await reconcileLaunchNetwork({
      client,currentRevision:config.mapRevision,nextRevision:map?.revision,
      currentOptionalMods:config.optionalModsActive,nextOptionalMods:contentSession.optionalCount>0,
      currentOptionalOrder:config.optionalOrderRevision,
      nextOptionalOrder:contentSession.optionalCount>0?optionalOrder?.revision??null:null,
      currentHome:config.ets2Home,nextHome:gameHome.path,
      disconnect:async()=>{const previous=client;client=null;lastStatus=null;await previous.close();},
      connect:async (revision,optionalModsActive,optionalOrderRevision,handingOff)=>{Object.assign(config,{mapRevision:revision,optionalModsActive,optionalOrderRevision,ets2Home:gameHome.path});await connect(handingOff);}
    });
    client?.setMapReady(false);
    await trace.step('network.connect',()=>connect());
    await trace.step('network.admission',()=>waitForServerAdmission(client));
    const trafficPolicy=await trace.step('traffic.policy',()=>standalone
      ? standaloneTrafficPolicy(serverContentOrigin(config),{fetch:(url,options)=>net.fetch(url,options)})
      : serverTrafficPolicy(()=>client?.status));
    phase=trafficPolicy.enabled?'Preparing synchronised traffic…':'Disabling AI traffic…';publish();
    await configureServerTraffic(join(gameHome.path,'config.cfg'),join(userDirectory,'game-backups'),trafficPolicy);
    // Mode développeur d'ETS2 (téléportation, console) : seulement avec la permission « game.developer », remis à 0 pour tous les autres.
    await setDeveloperMode(join(gameHome.path,'config.cfg'),join(userDirectory,'game-backups'),canUseDeveloperMode(account));
    phase = 'Starting ETS2 through Steam…'; publish();
    trace.mark('steam.start');
    const result=await launchSession(game,ui,userDirectory,{
      launchSteam:()=>trace.step('steam.dispatch',()=>launchMapSteam(preparedMap,inventory,{arguments:contentSession.arguments})),
      onWaitingForGame:()=>contentSession.renew(),
      requireWindow:false,
      onGameDetected:async process=>{
        trace.mark('game.detected');
        await trace.step('game.arguments',()=>verifyMultiplayerProcess(process,gameHome.customHome));
        // Claim the process before SDK init, without waiting for a game window.
        // Explicit native receipt authorizes uploads independently of menu ACK.
        await contentSession.claim(process);
        await trace.step('game.early-menu',()=>contentSession.waitEarlyMenu({isAlive:async()=>(await gameProcesses()).some(p=>p.pid===process.pid&&p.created===process.created),progress:value=>{phase=value;publish();}}));
        await trace.step('game.content-sdk',()=>contentSession.wait({isAlive:async()=>(await gameProcesses()).some(p=>p.pid===process.pid&&p.created===process.created),progress:value=>{phase=value;publish();}}));
      },
      isLoaded:async()=>client?.status?.telemetry===true&&client.status.renderer?.hooked===true,
      progress:value=>{phase=value;publish();}
    });
    const sessionProfile=optionalProfileFound?optionalProfile:null;
    const optionalNote=optionalProfileFound
      ? (skippedOptional.length?' · '+skippedOptional.length+' optional mod(s) skipped':'')
      : ' · Optional mods skipped because the ETS2 profile could not be read';
    if(standalone||sessionProfile){
        phase=sessionProfile?'Select the '+sessionProfile.name+' career in ETS2 to enable multiplayer':careerHint;
        mapWatch=watchMapSession({
          log:join(gameHome.path,'game.log.txt'),token:contentSession.logSession,expected:standalone?module:null,profile:sessionProfile,
          onState({ready,loaded,loading,profileReady}){
            config.mapReady=ready;client?.setMapReady(ready);
            if(ready)phase=(standalone?'Map '+module+'.mbd loaded · multiplayer enabled':'HeavyMP session started')+optionalNote;
            else if(!profileReady)phase='Select the '+sessionProfile.name+' career in ETS2 to enable multiplayer';
            else phase=loaded?careerHint+' · current map: '+loaded+'.mbd':loading===module?'Loading '+module+'.mbd…':careerHint;
            publish();
          }
        });
    }else{
      config.mapReady=true;client?.setMapReady(true);
      phase = 'HeavyMP session started'+optionalNote;
    }
    running=true;sessionReady=true;launchReady=true;
    return { launched: true,pid:result.pid };
    }finally{await contentSession.cleanup();}
    }finally{if(!launchReady){resetGameSession();if(serverContent?.stage==='checking')reportServerContent({stage:'failed'},serverContent.revision);}await trace.finish(launchReady);}
  }));
  await (devUrl ? window.loadURL(devUrl) : window.loadFile(rendererFile)).catch(() => {});
  window.show();
  // Lien heavymp:// reçu avant l'ouverture de la fenêtre (retour Steam, serveur) : transmis à l'interface une fois chargée.
  const initialLink = pendingLink;
  if (initialLink) window.webContents.once('did-finish-load', () => setTimeout(() => openLink(initialLink), 300));
  try { await detect(); } catch (e) { error = e.message; publish(); }
  void updater?.tick();
  const polling = setInterval(async () => {
    try { const next = (await windowsInventory()).running; if(!next&&!busy&&running){resetGameSession();await restoreStoppedProfiles();}if (next !== running) { running = next; publish(); } } catch(e) {if(error!==e.message){error=e.message;publish();}}
    void updater?.tick();
  }, 3000);
  app.on('window-all-closed', () => app.quit());
  let quitting=false;
  app.on('before-quit', event => {
    if(quitting)return;event.preventDefault();quitting=true;
    careerPicker.cancel();clearInterval(polling);stopMapWatch();client?.close().catch(()=>{});
    restoreStoppedProfiles().catch(()=>{}).finally(()=>app.quit());
  });
}
