import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {verifyCustomHomeBridge} from '../electron/game.mjs';
import {prepareCacheCapableBridge} from '../scripts/prepare-home-capable-bridge.mjs';

const bundledBridge=new URL('../payload/native/build/heavymp-telemetry.dll',import.meta.url);

test('the bundled ETS2 bridge supports custom homes and relocated caches',async()=>{
 await verifyCustomHomeBridge(bundledBridge);
 await verifyCustomHomeBridge(bundledBridge,{relocatedCache:true});
 const bytes=await readFile(bundledBridge);
 assert.deepEqual(prepareCacheCapableBridge(bytes),bytes);
});
