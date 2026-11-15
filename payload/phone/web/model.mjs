export const builtinApps=[['messages','Messages','messages'],['contacts','Contacts','contacts'],['notes','Notes','notes'],['calc','Calculator','calculator'],['clock','Clock','clock'],['settings','Settings','settings'],['store','App Store','appstore'],['calendar','Calendrier','calendar'],['reminders','Rappels','reminders'],['photos','Photos','photos'],['files','Fichiers','files'],['chat','Chat','chat'],['dialer','Phone','phone']].map(([id,name,icon],i)=>({id,name,icon,key:`builtin-${i}`,builtin:true,vector:i>=7}));
export function layoutApps(modules,order=''){
 const remaining=[...builtinApps,...modules.filter(a=>a.installed).map(a=>({...a,id:`app:${a.id}`,key:`module-${a.id}`}))];const slots=Array(24).fill(null);
 order.split(',').slice(0,24).forEach((key,i)=>{const n=remaining.findIndex(a=>a.key===key);if(n>=0)slots[i]=remaining.splice(n,1)[0];});for(let i=0;i<24&&remaining.length;i++)if(!slots[i])slots[i]=remaining.shift();return slots;
}
export function moveApp(slots,from,to){if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=slots.length||to>=slots.length||!slots[from])return slots;const next=slots.slice();[next[from],next[to]]=[next[to],next[from]];return next;}
export const serializeLayout=slots=>slots.map(a=>a?.key??'_').join(',');
export function wire(command,a='',b=''){if(!/^[a-z-]{1,24}$/.test(command))throw Error('Invalid command');const value=`v1|${command}|${encodeURIComponent(String(a))}|${encodeURIComponent(String(b))}`;if(value.length>32000)throw Error('Message too long');return value;}
export function calculate(input){
 if(typeof input!=='string'||input.length>128||!input.trim())throw Error('Invalid expression');let at=0,depth=0;const space=()=>{while(input[at]===' ')at++;};
 function factor(){space();if(++depth>24)throw Error('Expression too complex');let value;if(input[at]==='+'||input[at]==='-'){const sign=input[at++];value=factor()*(sign==='-'?-1:1);}else if(input[at]==='('){at++;value=expression();space();if(input[at++]!==')')throw Error('Missing parenthesis');}else{const m=input.slice(at).match(/^(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?/);if(!m)throw Error('Invalid number');at+=m[0].length;value=Number(m[0].replace(',','.'));}depth--;return value;}
 function term(){let v=factor();space();while(input[at]==='*'||input[at]==='/'){const op=input[at++],n=factor();if(op==='/'&&n===0)throw Error('Division by zero');v=op==='*'?v*n:v/n;space();}return v;}
 function expression(){let v=term();space();while(input[at]==='+'||input[at]==='-'){const op=input[at++],n=term();v+=op==='+'?n:-n;space();}return v;}
 const result=expression();space();if(at!==input.length||!Number.isFinite(result))throw Error('Invalid expression');return Number(result.toPrecision(12)).toString();
}
