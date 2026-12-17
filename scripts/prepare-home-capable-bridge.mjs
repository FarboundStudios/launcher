import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {CUSTOM_HOME_BRIDGE_SHA256,RELOCATABLE_CACHE_BRIDGE_SHA256,SOURCE_BRIDGE_SHA256,MULTIGAME_BRIDGE_SHA256} from '../electron/game.mjs';

export const ORIGINAL_BRIDGE_SHA256='47080223fc89476c56f13ce2c30016ac1afffda5e68b30f2a635959c3962d310';
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

// The released ETS2 bridge has early-menu protection that is absent from the
// public source snapshot. Keep that binary and change only the single homedir
// entry in its incompatible-argument list. The replacement reuses the existing
// -force_mods entry. Required flags, other blocked options, and both native
// confirmation messages remain in place. Never apply this to another build.
export function prepareHomeCapableBridge(original){
 if(sha256(original)!==ORIGINAL_BRIDGE_SHA256)throw Error('This adaptation requires the original ETS2 1.62.3.3s release bridge.');
 const result=Buffer.from(original);
 const instructionOffset=0x1fc25;
 const instruction=Buffer.from('488d0554450700','hex');
 if(!result.subarray(instructionOffset,instructionOffset+instruction.length).equals(instruction))throw Error('Unexpected bridge argument check.');
 const forceModsLiteral=0x94d68, instructionEnd=0x2082c;
 result.writeInt32LE(forceModsLiteral-instructionEnd,instructionOffset+3);
 return result;
}

export function prepareCacheCapableBridge(original){
 const inputHash=sha256(original);
 if([RELOCATABLE_CACHE_BRIDGE_SHA256,SOURCE_BRIDGE_SHA256,MULTIGAME_BRIDGE_SHA256].includes(inputHash))return Buffer.from(original);
 if(![ORIGINAL_BRIDGE_SHA256,CUSTOM_HOME_BRIDGE_SHA256].includes(inputHash))throw Error('Unexpected ETS2 release bridge.');
 const result=inputHash===ORIGINAL_BRIDGE_SHA256?prepareHomeCapableBridge(original):Buffer.from(original);
 const check=0x23485;
 // The launcher validates the managed cache-root junction. Keep the native
 // ordinary-directory requirement for objects and the file/checksum checks.
 if(!result.subarray(check,check+8).equals(Buffer.from('251004000083f810','hex')))throw Error('Unexpected bridge directory validation.');
 result.writeUInt32LE(0x10,check+1);
 if(sha256(result)!==RELOCATABLE_CACHE_BRIDGE_SHA256)throw Error('The adapted bridge did not match the verified binary.');
 return result;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [source,destination]=process.argv.slice(2);
 if(!source||!destination)throw Error('Pass the original DLL path and a new output path.');
 const bytes=prepareCacheCapableBridge(await readFile(source));
 await writeFile(destination,bytes,{flag:'wx'});
 console.log(sha256(bytes));
}
