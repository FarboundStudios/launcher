import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve} from 'node:path';
import {access,stat} from 'node:fs/promises';
import {loadMenu} from './menu-session.mjs';
import {activeGame} from './active-game.mjs';
const execute=promisify(execFile);
export async function verifyLaunchAssets(ui){
 for(const [path,label] of [[ui,'The multiplayer menu DLL']]){
  try{await access(path);if(!(await stat(path)).isFile())throw Error('Not a file');}
  catch(error){throw Error(`${label} is missing or inaccessible. Check the installation and Windows protection history before starting ETS2.`);}
 }
}
export async function gameProcesses(){
 const script="$result=@();foreach($gameProcess in @(Get-Process "+activeGame().process+" -ErrorAction SilentlyContinue)){try{$result+=@{pid=$gameProcess.Id;executable=$gameProcess.Path;created=([DateTimeOffset]$gameProcess.StartTime).ToUnixTimeMilliseconds();window=$gameProcess.MainWindowHandle.ToInt64()}}catch{}};ConvertTo-Json -InputObject $result -Compress";
 const {stdout}=await execute('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:10000,maxBuffer:65536});
 const value=JSON.parse(stdout.replace(/^\uFEFF/,'').trim()||'[]');return Array.isArray(value)?value:[value];
}
export function launchedGame(processes,executable,since,{requireWindow=true}={}){
 const expected=resolve(executable).toLowerCase();
 return processes.find(p=>Number.isInteger(p.pid)&&p.pid>0&&typeof p.executable==='string'&&resolve(p.executable).toLowerCase()===expected&&Number.isFinite(p.created)&&p.created>=since&&(!requireWindow||(Number.isFinite(p.window)&&p.window!==0)));
}
export async function launchSession(game,ui,directory,{launchSteam,onWaitingForGame=async()=>{},onGameDetected=()=>{},isLoaded,requireWindow=true,scan=gameProcesses,load=loadMenu,verify=verifyLaunchAssets,wait=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now,progress=()=>{},timeout=300000,menuTimeout=300000}){
 await verify(ui);
 const since=now();await onWaitingForGame();await launchSteam();progress('Waiting for ETS2 to start…');
 while(now()-since<timeout){
  await onWaitingForGame();
  const process=launchedGame(await scan(),game.executable,since,{requireWindow});
  if(process){
   await onGameDetected(process);
   progress('Chargement du menu multijoueur dans ETS2…');
   try{
    const result=await load(process,{directory,timeout:menuTimeout,progress,isLoaded,isAlive:async()=> (await scan()).some(p=>p.pid===process.pid&&p.created===process.created&&typeof p.executable==='string'&&resolve(p.executable).toLowerCase()===resolve(game.executable).toLowerCase())});if(result.loaded!==true||result.pid!==process.pid)throw Error('Invalid load result.');return result;
   }catch(error){throw Error(`ETS2 is running, but the multiplayer menu did not load. ${error.stderr?.trim()||error.message} Save and close the game, then retry from the launcher.`);}
  }
  await wait(350);
 }
 throw Error('The ETS2 window was not detected after the Steam launch. Close the game if it is open, then try again from the launcher.');
}
