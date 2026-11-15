import {phoneKeys} from './input-model.mjs?v=070-phone-5';
export const defaultShortcuts=()=>({chat:89});
export const validAppRoute=id=>typeof id==='string'&&(/^(messages|contacts|notes|calc|clock|settings|store|calendar|reminders|photos|files|chat|dialer)$/.test(id)||/^app:[a-z0-9-]{1,40}$/.test(id));
export function normalizeShortcuts(input,phoneKey=9){const result={},used=new Set([phoneKey]);if(!input||typeof input!=='object'||Array.isArray(input))return result;for(const [id,key]of Object.entries(input).slice(0,64)){if(validAppRoute(id)&&phoneKeys.some(k=>k.code===key)&&!used.has(key)){result[id]=key;used.add(key);}}return result;}
export function shortcutConflict(shortcuts,id,key,phoneKey){return key!==0&&(key===phoneKey||Object.entries(shortcuts).some(([route,binding])=>route!==id&&binding===key));}
