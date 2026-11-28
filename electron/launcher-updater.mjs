export function launcherUpdatesEnabled(preferences){
 return preferences?.autoLauncherUpdates!==false;
}

export function createLauncherUpdater(updater,{onChange,canInstall,isAutomatic}){
 updater.autoDownload=false;
 updater.autoInstallOnAppQuit=false;
 updater.allowPrerelease=false;
 updater.allowDowngrade=false;

 let state={status:'idle'},pending=null,lastCheck=0;
 function show(status,details={}){
  state={status,...details};
  onChange();
 }
 const events={
  'checking-for-update':()=>show('checking'),
  'update-not-available':()=>show('uptodate'),
  'update-available':({version})=>show('available',{version}),
  'download-progress':({percent})=>show('downloading',{version:state.version,progress:percent/100}),
  'update-downloaded':({version})=>show('ready',{version}),
  error:error=>show('error',{error:error.message}),
 };
 for(const [name,listener] of Object.entries(events))updater.on(name,listener);

 async function run(command){
  if(command==='check'){
   if(state.status==='ready'||state.status==='restarting')return;
   lastCheck=Date.now();
   show('checking');
   await updater.checkForUpdates();
  }else if(command==='download'&&state.status==='available'){
   show('downloading',{version:state.version,progress:0});
   await updater.downloadUpdate();
  }else if(command==='install'&&state.status==='ready'){
   if(!await canInstall())return;
   show('restarting',{version:state.version});
   updater.quitAndInstall(true,true);
  }
 }
 function command(name){
  if(pending)return pending;
  pending=run(name).catch(events.error).finally(()=>{pending=null;});
  return pending;
 }

 async function tick(){
  if(!isAutomatic()||pending||state.status==='restarting')return;
  if(['idle','uptodate','error'].includes(state.status)&&Date.now()-lastCheck>=30*60*1000)await command('check');
  if(isAutomatic()&&state.status==='available')await command('download');
  if(isAutomatic()&&state.status==='ready')await command('install');
 }

 return {status:()=>state,command,tick};
}
