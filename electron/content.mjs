import {beginProfileMods,restoreProfileMods} from './profile-mods.mjs';
import {mkdir,readFile,writeFile,rename,unlink,lstat,stat,open,copyFile,readdir,access} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
const sharedContent=import.meta.url.includes('/app.asar/')?join(process.resourcesPath,'payload','server','shared','content.mjs'):resolve(dirname(fileURLToPath(import.meta.url)),'..','payload','server','shared','content.mjs');
const {validMapManifest,mapRevision,mapAssetUrl}=await import(pathToFileURL(sharedContent).href);
const exists=async path=>{try{await access(path);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
async function plain(path){try{if((await lstat(path)).isSymbolicLink())throw Error('Le cache de carte contient un lien inattendu.');}catch(e){if(e.code!=='ENOENT')throw e;}}
async function hashFile(path){const h=createHash('sha256');for await(const b of createReadStream(path))h.update(b);return h.digest('hex');}
export function serverContentOrigin(config){return 'https://'+(config.host.includes(':')?'['+config.host+']':config.host)+':'+config.port;}
export async function discoverMap(config,{fetch:fetcher=fetch}={}){
 const origin=serverContentOrigin(config);const response=await fetcher(origin+'/content/manifest',{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(response.status===404)return null;if(!response.ok)throw Error('Could not download the server map manifest.');let bytes=0;const chunks=[];for await(const chunk of response.body){bytes+=chunk.length;if(bytes>128*1024)throw Error('Manifeste de carte trop volumineux.');chunks.push(Buffer.from(chunk));}
 const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(value.schema!==1)throw Error('Incompatible map response.');if(value.manifest===null&&value.revision===null)return null;
 const manifest=validMapManifest(value.manifest),revision=mapRevision(manifest);if(value.revision!==revision)throw Error('Incorrect map revision.');for(const f of manifest.files)f.url=mapAssetUrl(f.url,origin);
 return {manifest,revision};
}
async function downloadAsset(file,cache,{fetch:fetcher,progress}){
 const target=join(cache,file.sha256+'.scs'),partial=target+'.part';await plain(target);await plain(partial);
 if(await exists(target)){if((await stat(target)).size===file.size&&await hashFile(target)===file.sha256)return target;await unlink(target);}
 for(let attempt=0;attempt<3;attempt++){
  let offset=await exists(partial)?(await stat(partial)).size:0;if(offset>=file.size){await unlink(partial);offset=0;}
  let handle;try{const response=await fetcher(file.url,{redirect:'error',headers:offset?{Range:'bytes='+offset+'-'}:{},signal:AbortSignal.timeout(30*60*1000)});
   if(!response.ok)throw Error('Map download refused ('+response.status+').');if(response.status===206){const range=response.headers.get('content-range');if(range!=='bytes '+offset+'-'+(file.size-1)+'/'+file.size)throw Error('Invalid resumed download response.');}else if(response.status===200)offset=0;else throw Error('Invalid map response.');
   handle=await open(partial,offset?'a':'w');let received=offset,last=0;for await(const chunk of response.body){received+=chunk.length;if(received>file.size)throw Error('Map file exceeds its expected size.');await handle.writeFile(chunk);if(Date.now()-last>=250){last=Date.now();progress('Downloading resources... ['+Math.floor(received/file.size*100)+'%]');}}
   await handle.close();handle=null;if(received!==file.size)throw Error('Incomplete map download.');if(await hashFile(partial)!==file.sha256){await unlink(partial);throw Error('Map checksum mismatch.');}
   await rename(partial,target);return target;
  }catch(error){await handle?.close();if(attempt===2)throw error;}
 }throw Error('Download failed.');
}
// Storage-only entry point for the separate content manager. Unlike prepareMap,
// this never installs into Documents/mod and never activates a profile's mods.
export async function prepareContentObjects(plan,{directory,gameRoot,fetch:fetcher=fetch,progress=()=>{}}){
 if(!plan)return null;
 const manifest=validMapManifest(plan.manifest);
 if(mapRevision(manifest)!==plan.revision)throw Error('Invalid map revision.');
 for(const dlc of manifest.requiredDlcs)if(!await exists(join(gameRoot,dlc+'.scs')))throw Error('DLC requis pour cette carte : '+dlc);
 const root=resolve(directory);await mkdir(root,{recursive:true});await plain(root);
 const content=join(root,'content');await plain(content);await mkdir(content,{recursive:true});
 const objects=join(content,'objects');await plain(objects);await mkdir(objects,{recursive:true});
 const files=[];
 for(const file of manifest.files){
  const url=mapAssetUrl(file.url);progress('Verifying content '+file.name+'…');
  const path=await downloadAsset({...file,url},objects,{fetch:fetcher,progress});
  files.push({name:file.name,size:file.size,sha256:file.sha256,path});
 }
 return {root:content,revision:plan.revision,id:manifest.id,version:manifest.version,gameVersion:manifest.gameVersion,module:manifest.module,requiredDlcs:manifest.requiredDlcs,files};
}
export function validateContentCatalogIdentity(catalog){
 const manifest=validMapManifest({schema:1,id:catalog.id,version:catalog.version,gameVersion:catalog.gameVersion,module:catalog.module===undefined?'europe':catalog.module,requiredDlcs:catalog.requiredDlcs,
  files:catalog.packages.map(({name,size,sha256})=>({name,size,sha256}))});
 if(mapRevision(manifest)!==catalog.revision)throw Error('Incorrect catalogue revision.');
}
export async function retireLegacyMapFiles({directory,documents,isRunning=async()=>false}){
 if(await isRunning())throw Error('Close ETS2 before migrating server content.');
 const registry=join(directory,'official-map-files.json');await plain(registry);
 if(!await exists(registry))return {retired:[],preserved:[]};
 const owned=JSON.parse(await readFile(registry,'utf8'));
 if(!owned||typeof owned!=='object'||Array.isArray(owned))throw Error('Invalid legacy map registry.');
 const mod=join(documents,'Euro Truck Simulator 2','mod'),backup=join(directory,'content','legacy-imports');
 await plain(mod);await plain(join(directory,'content'));await mkdir(join(directory,'content'),{recursive:true});await plain(backup);await mkdir(backup,{recursive:true});
 const retired=[],preserved=[];
 for(const [name,expected] of Object.entries(owned)){
  if(!/^heavymp_[A-Za-z0-9_.-]+\.scs$/.test(name)||!/^[a-f0-9]{64}$/.test(expected))throw Error('Invalid legacy content package.');
  const source=join(mod,name);await plain(source);
  if(!await exists(source)){delete owned[name];continue;}
  if(await hashFile(source)!==expected){preserved.push(name);continue;}
  const target=join(backup,expected+'-'+name);await plain(target);
  if(await exists(target)){if(await hashFile(target)!==expected)throw Error('Migration backup was modified.');}
  else await copyFile(source,target);
  if(await hashFile(target)!==expected)throw Error('Could not verify the migration backup.');
  if(await isRunning())throw Error('Migration stopped because ETS2 started.');
  if(await hashFile(source)!==expected){preserved.push(name);continue;}
  await unlink(source);delete owned[name];retired.push(name);
 }
 await plain(registry+'.tmp');await writeFile(registry+'.tmp',JSON.stringify(owned,null,2)+'\n');await rename(registry+'.tmp',registry);
 return {retired,preserved};
}
export async function prepareMap(plan,{directory,serverId,documents,gameRoot,fetch:fetcher=fetch,progress=()=>{}}){
 if(!plan)return null;if(!/^[a-z0-9_-]{1,32}$/.test(serverId??''))throw Error('Invalid map server.');const manifest=validMapManifest(plan.manifest);if(mapRevision(manifest)!==plan.revision)throw Error('Invalid map revision.');
 for(const dlc of manifest.requiredDlcs)if(!await exists(join(gameRoot,dlc+'.scs')))throw Error('DLC requis pour cette carte : '+dlc);
 const root=resolve(directory),cache=join(root,'map-cache'),home=join(resolve(documents),'Euro Truck Simulator 2');
 await mkdir(root,{recursive:true});await plain(cache);await mkdir(cache,{recursive:true});await mkdir(home,{recursive:true});
 const files=[];for(const f of manifest.files){f.url=mapAssetUrl(f.url);progress('Verifying map '+f.name+'…');files.push({file:f,path:await downloadAsset(f,cache,{fetch:fetcher,progress})});}
 const mod=join(home,'mod');await plain(mod);await mkdir(mod,{recursive:true});
 const wanted=new Map(files.map(({file,path},i)=>['heavymp_'+serverId+'_'+String(i).padStart(3,'0')+'_'+file.name,{file,path}]));
 const ownership=join(root,'official-map-files.json');let owned={};if(await exists(ownership))owned=JSON.parse(await readFile(ownership,'utf8'));
 if(!owned||typeof owned!=='object'||Array.isArray(owned))throw Error('Invalid map file registry.');
 for(const [name,{file,path}] of wanted){
  const target=join(mod,name);await plain(target);
  if(await exists(target)){
   const current=await hashFile(target);
   if(current===file.sha256){owned[name]=file.sha256;continue;}
   if(owned[name]!==current)throw Error('File '+name+' has been modified and will be kept.');
  }
  const temp=target+'.heavymp.tmp';await plain(temp);await copyFile(path,temp);await rename(temp,target);owned[name]=file.sha256;
 }
 // Personal mods and old map packages are left intact; only these IDs are activated.
 await plain(ownership);await plain(ownership+'.tmp');await writeFile(ownership+'.tmp',JSON.stringify(owned,null,2)+'\n');await rename(ownership+'.tmp',ownership);
 const packages=[...wanted.keys()].map(name=>name.replace(/\.scs$/i,''));
 await beginProfileMods({directory:root,documents,packages});
 return {home,revision:plan.revision,files:[...wanted.keys()],packages,id:manifest.id};
}

export async function launchMapSteam(plan,inventory,{arguments:args=[]}={}){
 if(!Array.isArray(args)||args.some(a=>!['-pure','-noworkshop','-nointro','-unlimitedlog'].includes(a)))throw Error('Options de contenu invalides.');
 const candidates=[...(inventory.steamPaths??[]),...[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean).map(p=>join(p,'Steam'))];let steam;
 for(const directory of candidates){const path=join(directory,'steam.exe');if(await exists(path)){steam=path;break;}}if(!steam)throw Error('Could not find Steam to launch HeavyMP.');
 const child=spawn(steam,['-applaunch','227300',...args],{windowsHide:true,detached:true,stdio:'ignore'});await new Promise((yes,no)=>{child.once('spawn',yes);child.once('error',no);});child.unref();
}
export async function verifyMapLaunch(plan){
 const logfile=join(plan.home,'game.log.txt'),info=await stat(logfile);
 if(!Number.isFinite(plan.startedAt)||info.mtimeMs+1000<plan.startedAt)throw Error('Le journal ETS2 ne correspond pas au lancement actuel.');
 const text=await readFile(logfile,'utf8');
 if(/Command line:.*(?:-force_mods|-homedir)\b/i.test(text))throw Error('Retirez -homedir et -force_mods des options de lancement Steam pour utiliser le dossier officiel.');
 const lines=text.split(/\r?\n/);
 const missing=plan.files.filter(name=>!lines.some(line=>/\[mod_package_manager\].*has been mounted/i.test(line)&&(line.includes(name)||line.includes('package_name: '+name.replace(/\.scs$/i,'' )+','))));
 if(missing.length)throw Error('ETS2 has not confirmed the server map in the loaded profile.');
}

export async function waitMapLaunch(plan,{isRunning,progress=()=>{},wait=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now,timeout=180000}){
 const since=now();progress('Select your ETS2 profile · waiting for the server map…');
 while(now()-since<timeout){
  if(!await isRunning())throw Error('ETS2 closed before loading the server map.');
  try{await verifyMapLaunch(plan);return;}catch(error){if(error.message?.includes('options de lancement Steam'))throw error;if(error.code&&error.code!=='ENOENT')throw error;}
  await wait(1000);
 }
 throw Error('The profile did not confirm the server map. Synchronisation is paused. Check game.log.txt.');
}
export {restoreProfileMods};
