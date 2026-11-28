import {createHash, randomBytes} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {cp, lstat, mkdir, readdir, readFile, readlink, realpath, rename, rm, rmdir, symlink, unlink, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';

const folderName='HeavyMP Server Cache';
const markerName='heavy-mp-cache.json';
const markerContents='HeavyMP server cache v1\n';
const absolute=path=>process.platform==='win32'?resolve(path).toLowerCase():resolve(path);
const same=(left,right)=>absolute(left)===absolute(right);

async function info(path){
 try{return await lstat(path);}catch(error){if(error.code==='ENOENT')return null;throw error;}
}

export async function cacheBase(userDirectory){
 const alias=join(userDirectory,'content');
 const entry=await info(alias);
 if(!entry||entry.isDirectory()&&!entry.isSymbolicLink())return userDirectory;
 if(!entry.isSymbolicLink())throw Error('Invalid HeavyMP cache folder.');
 let target;
 try{target=await realpath(alias);}catch{throw Error('The selected HeavyMP cache drive is unavailable. Reconnect it to use server files.');}
 const base=dirname(target);
 const marker=await info(join(base,markerName));
 if(!same(target,join(base,'content'))||!marker?.isFile()||marker.isSymbolicLink()||marker.size!==Buffer.byteLength(markerContents)||
  await readFile(join(base,markerName),'utf8')!==markerContents||!(await info(target))?.isDirectory())throw Error('The cache link points outside managed HeavyMP storage.');
 return base;
}

export async function cacheFolderLabel(userDirectory){
 const alias=join(userDirectory,'content');
 try{return join(await cacheBase(userDirectory),'content');}
 catch(error){
  if((await info(alias))?.isSymbolicLink()){
   const target=await readlink(alias);
   if(isAbsolute(target))return target;
  }
  throw error;
 }
}

async function tree(root){
 const records=[];
 async function scan(inside){
  for(const entry of await readdir(join(root,inside),{withFileTypes:true})){
   const rel=join(inside,entry.name);
   if(entry.isDirectory()&&!entry.isSymbolicLink())await scan(rel);
   else if(entry.isFile()&&!entry.isSymbolicLink()){
    const file=await lstat(join(root,rel));
    if(!file.isFile()||file.isSymbolicLink())throw Error('Unexpected file in the cache.');
    records.push({rel,size:file.size});
   }else throw Error('The cache contains a link or unsupported file.');
  }
 }
 await scan('');
 return records;
}

async function digest(path){
 const hash=createHash('sha256');
 for await(const bytes of createReadStream(path))hash.update(bytes);
 return hash.digest('hex');
}

function contains(root,path){
 const distance=relative(absolute(root),absolute(path));
 return distance===''||(!isAbsolute(distance)&&distance!=='..'&&!distance.startsWith('..'+sep));
}

async function removeVerifiedCopy(path,expectedParent){
 if(!same(dirname(path),expectedParent)||!same(await realpath(path),path)){
  throw Error('The previous cache location changed during the move.');
 }
 await rm(path,{recursive:true});
}

export async function moveServerCache(userDirectory,pickedFolder,{progress=()=>{}}={}){
 const oldBase=await cacheBase(userDirectory);
 const oldContent=join(oldBase,'content'),alias=join(userDirectory,'content');
 const parent=await realpath(pickedFolder);
 const destinationBase=join(parent,folderName);
 const destination=join(destinationBase,'content');
 if(same(oldBase,destinationBase))return {path:destination};
 if(contains(oldContent,destination)||contains(destination,oldContent)||same(destination,alias)){
  throw Error('Choose a folder outside the current HeavyMP cache.');
 }
 await mkdir(destinationBase,{recursive:true});
 if(!same(await realpath(destinationBase),destinationBase))throw Error('Choose a real folder for the server cache.');
 const marker=join(destinationBase,markerName);
 const oldMarker=await info(marker);
 if(oldMarker){
  if(!oldMarker.isFile()||oldMarker.isSymbolicLink()||oldMarker.size!==Buffer.byteLength(markerContents)||await readFile(marker,'utf8')!==markerContents)throw Error('The selected folder already contains other data.');
 }else{
  if((await readdir(destinationBase)).length)throw Error('The selected folder already contains other data.');
  await writeFile(marker,markerContents,{flag:'wx'});
 }
 if(await info(destination))throw Error('The chosen location already contains a server cache. Choose a different folder to move this cache.');
 const suffix=randomBytes(8).toString('hex');
 const scratch=join(destinationBase,'.moving-'+suffix);
 const nextAlias=join(userDirectory,'.next-cache-'+suffix);
 const previousAlias=join(userDirectory,'.previous-cache-'+suffix);
 const hadAlias=Boolean(await info(alias));
 try{
  const cachedFiles=hadAlias?await tree(oldContent):[];
  const total=cachedFiles.reduce((sum,file)=>sum+file.size,0);
  await mkdir(scratch);
  let copied=0;
  for(const file of cachedFiles){
   const input=join(oldContent,file.rel),output=join(scratch,file.rel);
   progress(copied,total);
   await mkdir(dirname(output),{recursive:true});
   await cp(input,output,{force:false,errorOnExist:true});
   if((await lstat(output)).size!==file.size||await digest(output)!==await digest(input))throw Error('A copied server file could not be verified.');
   copied+=file.size;
  }
  await rename(scratch,destination);
  await symlink(destination,nextAlias,process.platform==='win32'?'junction':'dir');
  if(hadAlias)await rename(alias,previousAlias);
  try{await rename(nextAlias,alias);}
  catch(error){if(hadAlias)await rename(previousAlias,alias);throw error;}
 }catch(error){
  await unlink(nextAlias).catch(()=>{});
  // Preserve a complete destination if an interrupted move needs recovery.
  throw error;
 }
 let oldCopy=null;
 if(hadAlias){
  try{
   if(same(oldBase,userDirectory))await removeVerifiedCopy(previousAlias,userDirectory);
   else{
    if(!same(await realpath(previousAlias),oldContent))throw Error('The old cache link changed.');
    if(process.platform==='win32')await rmdir(previousAlias);
    else await unlink(previousAlias);
    await removeVerifiedCopy(oldContent,oldBase);
   }
  }catch{oldCopy=same(oldBase,userDirectory)?previousAlias:oldContent;}
 }
 return {path:destination,oldCopy};
}
