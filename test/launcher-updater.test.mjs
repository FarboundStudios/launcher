import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {createLauncherUpdater,launcherUpdatesEnabled} from '../electron/launcher-updater.mjs';

test('installed launcher updates are enabled unless the user opted out',()=>{
 assert.equal(launcherUpdatesEnabled({}),true);
 assert.equal(launcherUpdatesEnabled({autoLauncherUpdates:false}),false);
 assert.equal(launcherUpdatesEnabled({autoLauncherUpdates:true}),true);
});

test('automatic launcher updates wait for ETS2 to close and respect opt-out',async()=>{
 const source=new EventEmitter(),version='1.0.15',statuses=[];
 let enabled=false,canInstall=false,installs=0;
 source.checkForUpdates=async()=>source.emit('update-available',{version});
 source.downloadUpdate=async()=>{
  source.emit('download-progress',{percent:50});
  source.emit('update-downloaded',{version});
 };
 source.quitAndInstall=(silent,restart)=>{assert.ok(silent&&restart);installs++;};
 const updates=createLauncherUpdater(source,{onChange:()=>statuses.push(updates.status()),canInstall:async()=>canInstall,isAutomatic:()=>enabled});
 await updates.tick();
 assert.equal(updates.status().status,'idle');
 enabled=true;
 await updates.tick();
 assert.deepEqual(updates.status(),{status:'ready',version});
 assert.ok(statuses.some(state=>state.progress===0.5));
 assert.equal(installs,0);
 enabled=false;
 canInstall=true;
 await updates.tick();
 assert.equal(installs,0);
 enabled=true;
 await updates.tick();
 assert.equal(installs,1);
 assert.equal(updates.status().status,'restarting');
 assert.equal(source.autoInstallOnAppQuit,false);
});
