import {fileURLToPath,pathToFileURL} from 'node:url';
import { readFile, writeFile, access, mkdir, copyFile, realpath, lstat, unlink } from 'node:fs/promises';
import { join, resolve, dirname, relative, isAbsolute } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { LEGACY_PLUGIN_FILES } from './migration.mjs';
const protocolPath=import.meta.url.includes('/app.asar/')?join(process.resourcesPath,'payload','server', 'shared','protocol.mjs'):resolve(dirname(fileURLToPath(import.meta.url)),'..','payload','server','shared','protocol.mjs');
const {GAME_VERSION}=await import(pathToFileURL(protocolPath).href);
export const NATIVE_GAME_VERSION=GAME_VERSION.replace(/s$/,'');
const execute = promisify(execFile);
const ps = async (script, env = {}) => {
  const { stdout } = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
    { windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024, env: { ...process.env, ...env } });
  return JSON.parse(stdout.replace(/^\uFEFF/, '').trim() || 'null');
};
const exists = async path => { try { await access(path); return true; } catch { return false; } };

// VDF has nested quoted key/value pairs, braces, escapes and // comments.
export function parseVdf(text) {
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}]|\/\/[^\r\n]*|[^\s{}"]+/g) ?? [];
  let i = 0;
  const value = token => token?.startsWith('"') ? token.slice(1, -1).replace(/\\([\\"])/g, '$1') : token;
  function object(nested = false) {
    const result = Object.create(null);
    while (i < tokens.length) {
      if (tokens[i].startsWith('//')) { i++; continue; }
      if (tokens[i] === '}') { if (!nested) throw new Error('Invalid VDF'); i++; return result; }
      const key = value(tokens[i++]);
      while (tokens[i]?.startsWith('//')) i++;
      if (tokens[i] === '{') { i++; result[key] = object(true); }
      else { if (tokens[i] === undefined || tokens[i] === '}') throw new Error('VDF incomplet'); result[key] = value(tokens[i++]); }
    }
    if (nested) throw new Error('VDF incomplet');
    return result;
  }
  return object();
}

export async function windowsInventory() {
  return ps("$steamPaths=@(); foreach($registryPath in @('HKCU:\\Software\\Valve\\Steam','HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam','HKLM:\\SOFTWARE\\Valve\\Steam')) { $item=Get-ItemProperty -LiteralPath $registryPath -ErrorAction SilentlyContinue; if($item.SteamPath){$steamPaths+=$item.SteamPath}; if($item.InstallPath){$steamPaths+=$item.InstallPath} }; $drives=@(Get-PSDrive -PSProvider FileSystem | Where-Object {$_.Root -match '^[A-Z]:\\\\$'} | ForEach-Object {$_.Root}); $running=@(Get-Process -Name eurotrucks2 -ErrorAction SilentlyContinue).Count -gt 0; @{steamPaths=@($steamPaths); drives=$drives; running=$running; documents=[Environment]::GetFolderPath('MyDocuments')} | ConvertTo-Json -Compress");
}

export function withoutTraffic(text) {
  return withServerTraffic(text,{enabled:false,limit:0});
}
export function withServerTraffic(text,{enabled=false,limit=32}={}) {
  if(typeof enabled!=='boolean'||enabled&&(!Number.isInteger(limit)||limit<1||limit>0x3fffffff))throw Error('Invalid server traffic configuration.');
  const expression = /^(\s*uset\s+g_traffic\s+")[^"]*("[^\r\n]*)/gm;
  const matches = [...text.matchAll(expression)];
  if (matches.length !== 1) throw new Error('The g_traffic setting is missing or ambiguous in config.cfg.');
  return text.replace(expression, (_match, first, last) => `${first}${enabled?1:0}${last}`);
}

export async function disableTraffic(configPath, backupRoot) {
  return configureServerTraffic(configPath,backupRoot,{enabled:false,limit:0});
}
export async function configureServerTraffic(configPath,backupRoot,policy) {
  let contents;
  try { contents = await readFile(configPath, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') throw new Error('ETS2 configuration not found. Start the game once or check your Documents folder.'); throw error; }
  const modified = withServerTraffic(contents,policy);
  if (modified === contents) return { changed: false, configPath };
  await mkdir(backupRoot, { recursive: true });
  const backup = join(backupRoot, `ets2-config-${Date.now()}.cfg`);
  await copyFile(configPath, backup);
  await writeFile(configPath, modified, 'utf8');
  return { changed: true, configPath, backup };
}

/**
 * Mode développeur d'ETS2 (g_developer) et console (g_console) : ils permettent de se téléporter (Alt+F9 en mode développeur) et de
 * tricher. Ils ne sont activés QUE pour les membres qui ont la permission « game.developer » sur le site du compte ; pour tous les autres
 * le launcher les remet à 0 avant chaque lancement, même si le joueur les avait activés lui-même.
 * Les autres réglages (BOM, fins de ligne) sont conservés ; un réglage absent est ajouté en fin de fichier.
 */
export function withDeveloperMode(text, enabled) {
  const value = enabled ? '1' : '0';
  let result = text;
  for (const key of ['g_developer', 'g_console']) {
    const expression = new RegExp(String.raw`^(\s*uset\s+${key}\s+")[^"]*("[^\r\n]*)`, 'gm');
    const count = [...result.matchAll(expression)].length;
    if (count > 1) throw new Error(`Setting ${key} is ambiguous in config.cfg.`);
    const separator = result === '' || result.endsWith('\n') ? '' : '\r\n';
    result = count === 1
      ? result.replace(expression, (_match, first, last) => `${first}${value}${last}`)
      : `${result}${separator}uset ${key} "${value}"\r\n`;
  }
  return result;
}

export async function setDeveloperMode(configPath, backupRoot, enabled) {
  let contents;
  try { contents = await readFile(configPath, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') throw new Error('ETS2 configuration not found. Start the game once or check your Documents folder.'); throw error; }
  const modified = withDeveloperMode(contents, enabled);
  if (modified === contents) return { changed: false, configPath, enabled };
  await mkdir(backupRoot, { recursive: true });
  const backup = join(backupRoot, `ets2-config-dev-${Date.now()}.cfg`);
  await copyFile(configPath, backup);
  await writeFile(configPath, modified, 'utf8');
  return { changed: true, configPath, backup, enabled };
}

// La version d'ETS2 installée correspond-elle à celle exigée par le site (« 1.61.1.9 ») ? Comparaison sur le début de la
// version du fichier (« 1.61.1.9 », « 1.61.1.9.0 »…), jamais sur une valeur écrite dans l'application : voir requirements.mjs.
export function versionMatches(actual, required) {
  if (typeof actual !== 'string' || typeof required !== 'string' || !required) return false;
  return new RegExp(`^${required.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(actual);
}

export function versionCompatibility(actual,required){const siteCompatible=versionMatches(actual,required),nativeCompatible=versionMatches(actual,NATIVE_GAME_VERSION);return {siteCompatible,nativeCompatible,nativeVersion:NATIVE_GAME_VERSION,compatible:siteCompatible&&nativeCompatible};}

export async function inspectGame(root, required = null) {
  const gameRoot = await realpath(resolve(root));
  const executable = join(gameRoot, 'bin', 'win_x64', 'eurotrucks2.exe');
  if (!await exists(executable)) throw new Error('Select the Euro Truck Simulator 2 folder containing bin/win_x64/eurotrucks2.exe.');
  const info = await ps("$item=Get-Item -LiteralPath $env:LAUNCHER_QUERY_PATH -ErrorAction Stop; @{version=$item.VersionInfo.FileVersion; description=$item.VersionInfo.FileDescription} | ConvertTo-Json -Compress", { LAUNCHER_QUERY_PATH: executable });
  return { root: gameRoot, executable, version: info.version ?? '', requiredVersion: required, ...versionCompatibility(info.version ?? '', required) };
}

export async function detectGames(savedRoot, inventory = undefined, required = null) {
  const data = inventory ?? await windowsInventory();
  const steamPaths = new Set(data.steamPaths ?? []);
  for (const prefix of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]) if (prefix) steamPaths.add(join(prefix, 'Steam'));
  const libraries = new Set(steamPaths);
  for (const steam of steamPaths) {
    try {
      const folders = parseVdf(await readFile(join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8')).libraryfolders;
      for (const item of Object.values(folders ?? {})) if (typeof item === 'string' || item?.path) libraries.add(typeof item === 'string' ? item : item.path);
    } catch { /* Steam may be installed in another root. */ }
  }
  for (const drive of data.drives ?? []) libraries.add(join(drive, 'SteamLibrary'));
  const roots = new Set(savedRoot ? [savedRoot] : []);
  for (const library of libraries) {
    let installDir = 'Euro Truck Simulator 2';
    try {
      const manifest = parseVdf(await readFile(join(library, 'steamapps', 'appmanifest_227300.acf'), 'utf8')).AppState;
      if (manifest?.installdir && !manifest.installdir.includes('..') && !isAbsolute(manifest.installdir)) installDir = manifest.installdir;
    } catch {}
    roots.add(join(library, 'steamapps', 'common', installDir));
  }
  const games = [];
  for (const root of roots) {
    if (!await exists(join(root, 'bin', 'win_x64', 'eurotrucks2.exe'))) continue;
    try { const game = await inspectGame(root, required); if (!games.some(g => g.root.toLowerCase() === game.root.toLowerCase())) games.push(game); } catch {}
  }
  return games;
}

export async function installPlugin(game, dll, backupRoot, inventory = windowsInventory, renderConfig = undefined) {
  if(game.siteCompatible&&game.nativeCompatible===false)throw Error('Cette version du launcher ne prend pas encore en charge les DLL pour ETS2 '+game.version+'. Update HeavyMP.');
  if (!game.compatible) throw new Error(game.requiredVersion
    ? `Detected version ${game.version}. The server requires ETS2 ${game.requiredVersion}.`
    : `Detected version ${game.version}. The required ETS2 version could not be read from the launcher website.`);
  if ((await inventory()).running) throw new Error('Close ETS2 before updating the plugin, then click Play again.');
  const gameRoot = await realpath(game.root);
  const directory = join(gameRoot, 'bin', 'win_x64', 'plugins');
  await mkdir(directory, { recursive: true });
  const resolved = await realpath(directory);
  const distance = relative(gameRoot, resolved);
  if (distance.startsWith('..') || isAbsolute(distance)) throw new Error('The plugins folder points outside the ETS2 folder.');
  const legacyFiles = [];
  for (const name of LEGACY_PLUGIN_FILES) {
    const path = join(directory, name);
    let info;
    try { info = await lstat(path); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    if (!info.isFile() || info.isSymbolicLink() || dirname(await realpath(path)).toLowerCase() !== resolved.toLowerCase())
      throw new Error('An old plugin is a link or an invalid file. Check the ETS2 plugins folder.');
    legacyFiles.push(path);
  }
  const target = join(directory, 'heavymp-telemetry.dll');
  const source = await readFile(dll);
  const settings = renderConfig ? await readFile(renderConfig) : null;
  const hash = buffer => createHash('sha256').update(buffer).digest('hex');
  let updated = true;
  if (await exists(target)) {
    const targetReal = await realpath(target);
    if (dirname(targetReal).toLowerCase() !== resolved.toLowerCase()) throw new Error('The multiplayer plugin is a link to another folder.');
    const previous = await readFile(target);
    updated = hash(previous) !== hash(source);
    if (updated) {
      await mkdir(backupRoot, { recursive: true });
      const backup = join(backupRoot, `heavymp-telemetry-${Date.now()}.dll`);
      await copyFile(target, backup);
    }
  }
  if (updated) await copyFile(dll, target);
  if (hash(await readFile(target)) !== hash(source)) throw new Error('Verification of the copied DLL failed.');
  let settingsUpdated = false;
  if (settings) {
    const settingsTarget = join(directory, 'heavymp-render.ini');
    let previous = null;
    if (await exists(settingsTarget)) {
      if (dirname(await realpath(settingsTarget)).toLowerCase() !== resolved.toLowerCase()) throw new Error('The multiplayer configuration is a link to another folder.');
      previous = await readFile(settingsTarget);
    }
    settingsUpdated = !previous || hash(previous) !== hash(settings);
    if (settingsUpdated) {
      if (previous) {
        await mkdir(backupRoot, { recursive: true });
        await copyFile(settingsTarget, join(backupRoot, `heavymp-render-${Date.now()}.ini`));
      }
      await writeFile(settingsTarget, settings);
      if (hash(await readFile(settingsTarget)) !== hash(settings)) throw new Error('Verification of the native configuration failed.');
    }
  }
  if (legacyFiles.length) {
    if ((await inventory()).running) throw new Error('ETS2 has just started. Close it before finishing the migration.');
    await mkdir(backupRoot, { recursive: true });
    for (const path of legacyFiles) {
      // Preserve each exact legacy file before removing its duplicate from the SDK search path.
      const contents = await readFile(path);
      const backup = join(backupRoot, `previous-plugin-${Date.now()}-${legacyFiles.indexOf(path)}.${path.endsWith('.ini') ? 'ini' : 'dll'}`);
      await copyFile(path, backup);
      if (hash(await readFile(backup)) !== hash(contents)) throw new Error('Backup of the old plugin could not be verified.');
      await unlink(path);
    }
  }
  return { target, updated, settingsUpdated, migrated: legacyFiles.length };
}
