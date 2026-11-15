import {writeFile,mkdir,rename,readdir} from 'node:fs/promises';
import {join} from 'node:path';

// Fixed labels and durations only: no tickets, account data, URLs or launch files.
export function createLaunchDiagnostics(directory,{now=Date.now,onError=()=>{}}={}){
 const started=now(),events=[];let writes=Promise.resolve();
 const mark=(stage,details={})=>{
  events.push({stage,elapsedMs:Math.max(0,now()-started),...details});
  const text=JSON.stringify({schema:1,startedAt:new Date(started).toISOString(),events},null,2)+'\n';
  writes=writes.then(async()=>{
   await mkdir(directory,{recursive:true});
   const path=join(directory,'launch-timings.json');
   await writeFile(path+'.tmp',text,{mode:0o600});await rename(path+'.tmp',path);
  }).catch(onError);
 };
 return {mark,async step(stage,run){mark(stage+'.start');try{const result=await run();mark(stage+'.done');return result;}catch(error){mark(stage+'.failed');throw error;}},async plugins(gameRoot){
  try{const entries=await readdir(join(gameRoot,'bin','win_x64','plugins'),{withFileTypes:true});mark('plugins.inventory',{plugins:entries.filter(p=>p.isFile()&&/\.dll$/i.test(p.name)).map(p=>p.name).sort()});}catch{mark('plugins.inventory-unavailable');}
 },async finish(ok){mark(ok?'launch.ready':'launch.failed');await writes;}};
}
