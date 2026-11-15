import {mkdir,lstat,writeFile,rename,unlink,readFile,realpath,open} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {join,relative,isAbsolute,resolve} from 'node:path';
import {prepareContentObjects,validateContentCatalogIdentity} from './content.mjs';

export const CONTENT_SCHEMA=1;
// Addresses/ABI are implemented in native/heavymp_content.cpp and restricted to
// this exact binary. A successful native receipt is still required each launch.
export const CONTENT_ADAPTERS=Object.freeze({
 '055ec5343d53bd427de54b06eca74937f0d348dbb0c5d71862edddcf45e2db66':Object.freeze({id:'ets2-1.62.3.3s-direct-v1',receiptRequired:true})
});
const serverPattern=/^[a-z0-9_-]{1,32}$/;
const digestPattern=/^[a-f0-9]{64}$/;

async function regularDirectory(path){
 try{const s=await lstat(path);if(s.isSymbolicLink()||!s.isDirectory())throw Error('Invalid content directory.');}
 catch(e){if(e.code!=='ENOENT')throw e;await mkdir(path);}
}
async function atomicJson(path,value){
 const tmp=path+'.'+randomBytes(8).toString('hex')+'.tmp';
 try{await writeFile(tmp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});await rename(tmp,path);}
 finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
function catalogValue(content,serverId){
 return {schema:CONTENT_SCHEMA,serverId,revision:content.revision,id:content.id,version:content.version,gameVersion:content.gameVersion,
  module:content.module,requiredDlcs:content.requiredDlcs,
  // Order is meaningful and must not be sorted by name or digest.
  packages:content.files.map((file,order)=>({order,name:file.name,size:file.size,sha256:file.sha256,object:'objects/'+file.sha256+'.scs'}))};
}

export async function stageServerContent(plan,{serverId,...options}){
 if(!serverPattern.test(serverId??''))throw Error('Invalid content server.');
 const content=await prepareContentObjects(plan,options);if(!content)return null;
 const servers=join(content.root,'servers');await regularDirectory(servers);
 const server=join(servers,serverId);await regularDirectory(server);
 const revisions=join(server,'revisions');await regularDirectory(revisions);
 const revision=join(revisions,content.revision);await regularDirectory(revision);
 const catalog=catalogValue(content,serverId),catalogPath=join(revision,'manifest.json');
 await atomicJson(catalogPath,catalog);
 // The pointer is changed only after all objects are verified and the immutable
 // revision description has been written. A failed update keeps the old pointer.
 await atomicJson(join(server,'current.json'),{schema:CONTENT_SCHEMA,revision:content.revision});
 return {root:content.root,catalogPath,catalog};
}

export async function verifyContentCatalog(root,catalog){
 if(!catalog||catalog.schema!==CONTENT_SCHEMA||!serverPattern.test(catalog.serverId??'')||!digestPattern.test(catalog.revision??'')||
    !Array.isArray(catalog.packages)||!catalog.packages.length||catalog.packages.length>256)throw Error('Invalid content catalogue.');
 validateContentCatalogIdentity(catalog);
 const canonical=await realpath(root),objects=join(canonical,'objects');
 if((await lstat(objects)).isSymbolicLink())throw Error('Le magasin de contenu contient un lien inattendu.');
 const files=[];
 for(const [order,p] of catalog.packages.entries()){
  if(p.order!==order||!digestPattern.test(p.sha256??'')||p.object!=='objects/'+p.sha256+'.scs'||!Number.isSafeInteger(p.size)||p.size<22||p.size>8*1024**3)throw Error('Invalid catalogue package.');
  const path=join(canonical,'objects',p.sha256+'.scs'),info=await lstat(path);
  if(info.isSymbolicLink()||!info.isFile()||info.size!==p.size)throw Error('Invalid content object.');
  const actual=await realpath(path),rel=relative(canonical,actual);
  if(isAbsolute(rel)||rel==='..'||rel.startsWith('..\\')||rel.startsWith('../'))throw Error('Objet hors du magasin de contenu.');
  const file=await open(actual,'r');
  try{
   const h=createHash('sha256');for await(const chunk of file.createReadStream({autoClose:false}))h.update(chunk);
   if(h.digest('hex')!==p.sha256)throw Error('Content checksum mismatch.');
  }finally{await file.close();}
  files.push({order,path:actual,sha256:p.sha256,size:p.size});
 }
 return files;
}

export function contentAdapter(executableSha256){
 const adapter=CONTENT_ADAPTERS[executableSha256];
 if(!adapter)throw Error('The launcher does not recognise this ETS2 executable. Mods and profiles were left untouched.');
 return adapter;
}

// Native sessions will use an explicit receipt, never a successful download or
// a generic "mounted" line as proof that personal content was excluded.
export function verifyContentReceipt(receipt,request,{now=Date.now()}={}){
 if(!receipt||!request||request.schema!==CONTENT_SCHEMA||!Number.isInteger(request.pid)||request.pid<=0||
    !Number.isSafeInteger(request.processCreated)||request.processCreated<=0||!Number.isSafeInteger(request.createdAt)||!Number.isSafeInteger(request.expiresAt)||
    request.createdAt>now||now>request.expiresAt||request.expiresAt-request.createdAt>60000||request.expiresAt<=request.createdAt||
    !/^[a-f0-9]{32}$/.test(request.nonce??'')||!digestPattern.test(request.revision??'')||
    !Array.isArray(request.packages)||!request.packages.length||request.packages.length>256||request.packages.some(p=>!digestPattern.test(p.sha256??''))||
    receipt.schema!==CONTENT_SCHEMA||receipt.pid!==request.pid||receipt.processCreated!==request.processCreated||receipt.nonce!==request.nonce||
    receipt.revision!==request.revision||receipt.status!=='mounted'||receipt.personalModsBlocked!==true||receipt.workshopBlocked!==true||
    !Array.isArray(receipt.mounted)||receipt.mounted.length!==request.packages.length||
    receipt.mounted.some((p,i)=>p.order!==i||p.sha256!==request.packages[i].sha256))throw Error('Missing or invalid native content confirmation.');
 return true;
}

export async function readServerContent(directory,serverId){
 if(!serverPattern.test(serverId??''))throw Error('Invalid content server.');
 const root=resolve(directory,'content'),servers=join(root,'servers'),server=join(servers,serverId),revisions=join(server,'revisions');
 for(const p of [root,servers,server,revisions]){const s=await lstat(p);if(s.isSymbolicLink()||!s.isDirectory())throw Error('Invalid catalogue directory.');}
 const current=JSON.parse(await readFile(join(server,'current.json'),'utf8'));
 if(current.schema!==CONTENT_SCHEMA||!digestPattern.test(current.revision??''))throw Error('Invalid installed revision.');
 const revision=join(revisions,current.revision);if((await lstat(revision)).isSymbolicLink())throw Error('Invalid revision directory.');
 const catalog=JSON.parse(await readFile(join(revision,'manifest.json'),'utf8'));
 if(catalog.serverId!==serverId||catalog.revision!==current.revision)throw Error('Catalogue does not match the installed revision.');
 const files=await verifyContentCatalog(root,catalog);
 return {root,catalog,files};
}
