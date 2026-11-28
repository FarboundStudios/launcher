import {createHash,randomUUID} from 'node:crypto';
import {constants, createReadStream, createWriteStream} from 'node:fs';
import {copyFile, link, lstat, mkdir, mkdtemp, open, readFile, readdir, rename, rmdir, unlink, writeFile} from 'node:fs/promises';
import {basename, join, resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import yazl from 'yazl';
import {MAX_MOD_METADATA, modEntryPath, optionalArchiveMetadata} from './optional-mod-archive.mjs';
import {steamLibraries} from './game.mjs';
import {decodeProfile, profileFromGameLog, profileMods} from './profile-mods.mjs';

const MAX_ADDON_BYTES = 8 * 1024 ** 3;
const archiveName = /\.(?:scs|zip)$/i;
const decode = bytes => new TextDecoder('utf8', {fatal: true}).decode(bytes);
const missing = error => {
  if (error.code !== 'ENOENT') throw error;
  return null;
};

async function metadataFile(path) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > MAX_MOD_METADATA) throw Error('Invalid ETS2 mod metadata file.');
  return readFile(path);
}

function siiUnits(bytes, unitName) {
  const text = decode(bytes).replace(/"(?:[^"\\\r\n]|\\.)*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|#[^\r\n]*/g,
    match => match.startsWith('"') ? match : ' ');
  const units = [];
  const unit = new RegExp('(?:^|[\\s{])' + unitName + '\\s*:\\s*[^\\s{}]+\\s*\\{([^{}]*)\\}', 'g');
  for (const match of text.matchAll(unit)) {
    const fields = new Map();
    const assignment = /([a-z_][a-z_0-9]*)(\[\s*\d*\s*\])?\s*:\s*("(?:[^"\\\r\n]|\\.)*"|[^\s{}"]+)/g;
    for (const field of match[1].matchAll(assignment)) {
      const key = field[1] + (field[2] ? '[]' : '');
      const values = fields.get(key) ?? [];
      let value = field[3];
      if (value.startsWith('"')) value = value.slice(1, -1);
      values.push({value, quoted: field[3].startsWith('"')});
      fields.set(key, values);
    }
    units.push(fields);
  }
  return units;
}

function values(unit, key) {
  return (unit.get(key) ?? []).map(field => field.value);
}

function matchingVersion(pattern, gameVersion) {
  const expected = /^\d+(?:\.\d+){1,3}(?:\.\*|s)?$/.test(pattern) && pattern.replace(/s$/, '');
  return expected && (expected.endsWith('.*') ?
    gameVersion.startsWith(expected.slice(0, -1)) : gameVersion.replace(/s$/, '') === expected);
}

export function workshopPackageName(bytes, gameVersion) {
  const units = siiUnits(bytes, 'package_version_info');
  const candidates = units.map(unit => ({
    names: values(unit, 'package_name'),
    versions: values(unit, 'compatible_versions[]'),
    informational: values(unit, 'informational').includes('true'),
  }));
  const specific = candidates.filter(unit => unit.versions.some(version => matchingVersion(version, gameVersion)));
  const compatible = specific.length ? specific : candidates.filter(unit => !unit.versions.length);
  const choice = compatible[0];
  if (compatible.length !== 1 || choice.informational || choice.names.length !== 1 ||
      !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,119}$/u.test(choice.names[0]) || /[ .]$/.test(choice.names[0])) {
    throw Error('This Workshop mod has no unambiguous package for the installed game version.');
  }
  return choice.names[0];
}

async function requireOptional(bytes, gameVersion, gameRoot) {
  const [manifest, extra] = siiUnits(bytes, 'mod_package');
  const flag = manifest?.get('mp_mod_optional');
  if (!flag || extra || flag.length !== 1 || flag[0].value !== 'true' || flag[0].quoted) {
    throw Error('The manifest must set mp_mod_optional: true.');
  }
  if ([...values(manifest, 'category[]'), ...values(manifest, 'category')].some(category => category.toLowerCase() === 'map')) {
    throw Error('Map mods cannot be optional.');
  }
  const versions = values(manifest, 'compatible_versions[]');
  if (versions.length && !versions.some(version => matchingVersion(version, gameVersion))) {
    throw Error('The mod is marked incompatible with this game version.');
  }
  for (const dlc of values(manifest, 'dlc_dependencies[]')) {
    if (!/^dlc_[a-z0-9_]{1,80}$/.test(dlc) ||
        !(await lstat(join(gameRoot, dlc + '.scs')).catch(missing))?.isFile()) {
      throw Error('The mod needs an ETS2 DLC that is missing from this installation.');
    }
  }
}

async function directoryArchive(source, target) {
  const zip = new yazl.ZipFile();
  const entries = new Set();
  let bytes = 0;
  async function add(folder, prefix = '') {
    for (const item of await readdir(folder, {withFileTypes: true})) {
      const name = prefix + item.name;
      const key = modEntryPath(name);
      if (entries.has(key) || entries.size >= 100_000) throw Error('Invalid mod directory.');
      entries.add(key);
      const file = join(folder, item.name);
      const stat = await lstat(file);
      if (stat.isDirectory()) await add(file, name + '/');
      else if (stat.isFile()) {
        bytes += stat.size;
        if (bytes > MAX_ADDON_BYTES) throw Error('The mod is larger than 8 GiB.');
        zip.addFile(file, name, {compress: false});
      } else throw Error('The mod contains a link or a special file.');
    }
  }
  const output = pipeline(zip.outputStream, createWriteStream(target, {flags: 'wx'}));
  const onError = error => zip.outputStream.destroy(error);
  zip.on('error', onError);
  try {
    await Promise.all([output, (async () => {
      await add(source);
      zip.end();
    })()]);
  } catch (error) {
    onError(error);
    await output.catch(() => {});
    throw error;
  }
}

async function contentPackage(selected, gameVersion) {
  const item = await lstat(selected);
  if (!item.isDirectory()) return selected;
  const versions = await metadataFile(join(selected, 'versions.sii')).catch(missing);
  if (!versions) return selected;
  const name = workshopPackageName(versions, gameVersion);
  const choices = [];
  for (const extension of ['', '.zip', '.scs']) {
    const path = join(selected, name + extension);
    if (await lstat(path).catch(missing)) choices.push(path);
  }
  if (choices.length !== 1) throw Error('The selected Workshop version is missing or ambiguous.');
  return choices[0];
}

async function modParts(source, gameRoot) {
  if (!(await lstat(source)).isDirectory()) return null;
  const parts = [];
  const names = new Set();
  for (const entry of await readdir(source, {withFileTypes: true})) {
    const match = /^(base|dlc_[a-z0-9_]+)(?:\.(?:zip|scs))?$/i.exec(entry.name);
    if (!match || (!entry.isDirectory() && !archiveName.test(entry.name))) continue;
    const name = match[1].toLowerCase();
    if (names.has(name) || entry.isSymbolicLink()) throw Error('The mod has invalid or duplicate package parts.');
    names.add(name);
    if (name === 'base' || (await lstat(join(gameRoot, name + '.scs')).catch(missing))?.isFile()) {
      parts.push({name, path: join(source, entry.name)});
    }
  }
  if (!names.size) return null;
  if (!names.has('base') || !parts.some(part => part.name === 'base')) throw Error('The mod is missing its base package.');
  return parts.sort((a, b) => a.name.localeCompare(b.name)).map(part => part.path);
}

async function storePackage(source, temp, objects, {expectManifest, gameRoot, gameVersion}) {
  const stat = await lstat(source);
  if (stat.isDirectory()) await directoryArchive(source, temp);
  else {
    if (!stat.isFile() || !archiveName.test(source) || stat.size > MAX_ADDON_BYTES) {
      throw Error('Choose a regular .scs or .zip mod file up to 8 GiB.');
    }
    await copyFile(source, temp, constants.COPYFILE_EXCL);
  }
  const {size} = await lstat(temp);
  if (size < 22 || size > MAX_ADDON_BYTES) throw Error('Invalid mod archive size.');
  const manifest = await optionalArchiveMetadata(temp, {expectManifest});
  if (manifest) await requireOptional(manifest, gameVersion, gameRoot);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(temp)) hash.update(chunk);
  const sha256 = hash.digest('hex');
  try {
    await link(temp, join(objects, sha256 + '.scs'));
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  return {size, sha256};
}

const fileStamp=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':');

async function optionalCacheRecord(content,source){
  const index=join(content,'optional-index');
  await mkdir(index,{recursive:true});
  if(!(await lstat(index)).isDirectory())throw Error('Invalid optional mod cache directory.');
  return join(index,createHash('sha256').update(resolve(source)).digest('hex')+'.json');
}

async function reuseOptional(record,stamp,objects,gameVersion,gameRoot){
  const info=await lstat(record).catch(missing);
  if(!info?.isFile()||info.size>512)return null;
  let cached;
  try{cached=JSON.parse(await readFile(record,'utf8'));}catch{return null;}
  if(cached?.stamp!==stamp||!/^[a-f0-9]{64}$/.test(cached.sha256??''))return null;
  const path=join(objects,cached.sha256+'.scs'),file=await lstat(path,{bigint:true}).catch(missing);
  if(!file?.isFile()||fileStamp(file)!==cached.objectStamp)return null;
  const manifest=await optionalArchiveMetadata(path,{expectManifest:true});
  await requireOptional(manifest,gameVersion,gameRoot);
  return {sha256:cached.sha256,size:Number(file.size)};
}

export async function stageOptionalMod(selected, {directory, gameRoot, gameVersion}) {
  const content = resolve(directory, 'content');
  const objects = join(content, 'objects');
  for (const folder of [content, objects]) {
    await mkdir(folder, {recursive: true});
    if (!(await lstat(folder)).isDirectory()) throw Error('Invalid content directory.');
  }
  const source = await contentPackage(selected, gameVersion);
  const original=await lstat(source,{bigint:true});
  let record;
  if(original.isFile()){
    if(!archiveName.test(source)||original.size>BigInt(MAX_ADDON_BYTES))throw Error('Choose a regular .scs or .zip mod file up to 8 GiB.');
    record=await optionalCacheRecord(content,source).catch(()=>null);
    const cached=record?await reuseOptional(record,fileStamp(original),objects,gameVersion,gameRoot):null;
    if(cached&&fileStamp(await lstat(source,{bigint:true}))===fileStamp(original)){
      return {name:basename(selected),files:[cached]};
    }
    // Read only the archive index and manifest before creating a potentially large copy.
    await requireOptional(await optionalArchiveMetadata(source,{expectManifest:true}),gameVersion,gameRoot);
  }
  const parts = await modParts(source, gameRoot);
  if (parts) await requireOptional(await metadataFile(join(source, 'manifest.sii')), gameVersion, gameRoot);
  const scratch = await mkdtemp(join(content, 'optional-'));
  const files = [];
  try {
    for (const part of parts ?? [source]) {
      const temp = join(scratch, 'mod.scs');
      try {
        files.push(await storePackage(part, temp, objects, {
          expectManifest: !parts, gameRoot, gameVersion,
        }));
      } finally {
        await unlink(temp).catch(missing);
      }
    }
    if(record){
      const stamp=fileStamp(original);
      if(fileStamp(await lstat(source,{bigint:true}))!==stamp)throw Error('The optional mod changed while it was being checked. Try again.');
      const sha256=files[0].sha256,objectStamp=fileStamp(await lstat(join(objects,sha256+'.scs'),{bigint:true}));
      const temp=record+'.'+randomUUID()+'.tmp';
      try{
        await writeFile(temp,JSON.stringify({stamp,sha256,objectStamp}),{flag:'wx'});
        await rename(temp,record);
      }catch{
        // The verified package remains usable if its optional index cannot be saved.
      }finally{await unlink(temp).catch(()=>{});}
    }
    return {name: basename(selected), files};
  } finally {
    await rmdir(scratch);
  }
}

export function profileModIdentities(text) {
  return profileMods(text).map(row => {
    const key = row.slice(1, -1).split('|', 1)[0].replace(/\\(["\\])/g, '$1');
    const workshop = /^mod_workshop_package\.([0-9a-f]{1,16})$/i.exec(key);
    return workshop ? {source: 'workshop', match: BigInt('0x' + workshop[1]).toString()} :
      {source: 'local', match: key};
  });
}

async function lastGameProfile(home) {
  const log = await open(join(home, 'game.log.txt'), 'r').catch(missing);
  if (!log) return null;
  try {
    const {size} = await log.stat();
    const buffer = Buffer.alloc(Math.min(size, 2 * 1024 ** 2));
    const {bytesRead} = await log.read(buffer, 0, buffer.length, size - buffer.length);
    let profile = null;
    for (const line of buffer.subarray(0, bytesRead).toString('utf8').split(/\r?\n/)) {
      profile = profileFromGameLog(line) ?? profile;
    }
    return profile;
  } finally {
    await log.close();
  }
}

export async function optionalProfiles(home) {
  const config = await readFile(join(home, 'config.cfg'), 'utf8').catch(missing);
  const recent = /^\s*uset\s+g_last_profile\s+"([0-9a-f]{2,256})"/im.exec(config ?? '')?.[1].toLowerCase();
  const profiles = [];
  for (const area of ['profiles', 'steam_profiles']) {
    const root = join(home, area);
    for (const entry of await readdir(root, {withFileTypes: true}).catch(missing) ?? []) {
      if (entry.isDirectory() && /^(?:[0-9a-f]{2}){1,128}$/i.test(entry.name)) {
        const id = entry.name.toLowerCase();
        const path = join(root, entry.name, 'profile.sii');
        const info = await lstat(path).catch(missing);
        if (info?.isFile() && info.size <= 4 * 1024 ** 2) {
          const name=Buffer.from(id,'hex').toString('utf8').replace(/[\u0000-\u001f\u007f]/g,'').trim() || 'Unnamed career';
          profiles.push({area,id,path,name,key:area+':'+id});
        }
      }
    }
  }
  let selected = recent ? profiles.filter(profile => profile.id === recent) : profiles;
  if (selected.length !== 1) {
    const last = await lastGameProfile(home).catch(() => null);
    selected = last ? profiles.filter(profile => profile.id === last.id && (!last.area || profile.area === last.area)) : [];
  }
  for(const profile of profiles)profile.requireArea=profiles.some(other=>other!==profile&&other.id===profile.id);
  const preferred=selected.length===1?selected[0]:null;
  profiles.sort((a,b)=>a.name.localeCompare(b.name));
  return {profiles,preferred};
}

async function profileSelection(home, profileKey) {
  try {
    const {profiles,preferred} = await optionalProfiles(home);
    const selected = profileKey === undefined ? preferred : profiles.find(profile=>profile.key===profileKey);
    return selected ? profileModIdentities(decodeProfile(await readFile(selected.path))) : null;
  } catch {
    return null;
  }
}

async function installedMods(home, game, inventory) {
  const local = new Map();
  const modDir = join(home, 'mod');
  for (const item of await readdir(modDir, {withFileTypes: true}).catch(missing) ?? []) {
    if (item.isDirectory() || item.isFile() && archiveName.test(item.name)) {
      const key = item.name.toLowerCase(), path = join(modDir, item.name);
      local.set(key, local.has(key) ? null : path);
    }
  }
  const appId = game.steamAppId ?? '227300';
  const steamapps = [resolve(game.root, '..', '..'),
    ...[...await steamLibraries(inventory)].map(root => join(root, 'steamapps'))];
  const workshop = [...new Map(steamapps.map(root => [root.toLowerCase(), join(root, 'workshop', 'content', appId)])).values()];
  return async (source, match, fromProfile = false) => {
    if (source === 'workshop') {
      if (!/^[1-9][0-9]{0,19}$/.test(match)) return null;
      for (const root of workshop) {
        const path = join(root, match);
        if ((await lstat(path).catch(missing))?.isDirectory()) return path;
      }
      return null;
    }
    const key = match.toLowerCase();
    if (local.has(key)) return local.get(key);
    if (!fromProfile || archiveName.test(key)) return null;
    const choices = [local.get(key + '.scs'), local.get(key + '.zip')].filter(Boolean);
    return choices.length === 1 ? choices[0] : null;
  };
}

export async function resolveOptionalMods({slots,inventory,game,directory,gameHome,profileKey,maxPackages=256,progress=()=>{}}) {
  const home = gameHome ?? join(inventory.documents, game.storageName ?? 'Euro Truck Simulator 2');
  const profile = await profileSelection(home, profileKey);
  if (!profile?.length||!slots.length) return {groups: [], skipped: [], profileFound: profile !== null};
  const find = await installedMods(home, game, inventory);
  const planned = [], skipped = [], stagedPaths = new Set();
  let remaining = maxPackages;
  const enabled = new Map(profile.map(mod=>[mod.source+':'+mod.match.toLowerCase(),mod]));
  for (const slot of slots) {
    const match=slot.match.toLowerCase();
    const exact=enabled.get(slot.source+':'+match);
    const stem=slot.source==='local'&&archiveName.test(match)?enabled.get('local:'+match.replace(archiveName,'')):null;
    if(!exact&&!stem)continue;
    try{
      const path=await find(slot.source,slot.match);
      if(!path)throw Error('Mod is not installed.');
      if(!exact&&(await find(stem.source,stem.match,true))!==path){
        throw Error('The profile does not identify this mod file unambiguously.');
      }
      if(stagedPaths.has(path))continue;
      stagedPaths.add(path);
      if(!remaining)throw Error('The session archive limit was reached.');
      progress('Checking optional mod '+slot.name+'…');
      const mod=await stageOptionalMod(path,{directory,gameRoot:game.root,gameVersion:game.requiredVersion});
      if(mod.files.length>remaining)throw Error('The session archive limit was reached.');
      remaining-=mod.files.length;
      planned.push({after:slot.after,files:mod.files});
    }catch(error){
      skipped.push({name:slot.name,reason:error.message});
    }
  }
  return {groups:planned,skipped,profileFound:true};
}

export async function chooseOptionalProfile({dialog,window,home}){
  const {profiles,preferred}=await optionalProfiles(home).catch(()=>({profiles:[],preferred:null}));
  if(profiles.length<=1)return {profile:profiles[0]??null};
  const perPage=5;
  let page=preferred?Math.floor(profiles.indexOf(preferred)/perPage):0;
  for(;;){
    const visible=profiles.slice(page*perPage,(page+1)*perPage);
    const options=visible.map(profile=>({
      label:profile.name.replaceAll('&','&&')+(profile.area==='steam_profiles'?' (Steam Cloud)':profile.requireArea?' (Local)':''),
      profile,
    }));
    if(page>0)options.push({label:'Previous careers',page:page-1});
    if((page+1)*perPage<profiles.length)options.push({label:'More careers',page:page+1});
    options.push({label:'Play with shared mods only',profile:null,withoutOptional:true});
    options.push({label:'Cancel',cancelled:true});
    const cancelId=options.length-1;
    const preferredIndex=visible.indexOf(preferred);
    const {response}=await dialog.showMessageBox(window,{
      type:'question',title:'Choose an ETS2 career',
      message:'Which career will you use?',
      detail:'Only optional mods enabled in that career will load. Choose the same career after ETS2 opens.',
      buttons:options.map(option=>option.label),defaultId:preferredIndex>=0?preferredIndex:cancelId,cancelId,noLink:true,
    });
    const chosen=options[response]??options[cancelId];
    if(chosen.page===undefined)return chosen;
    page=chosen.page;
  }
}
