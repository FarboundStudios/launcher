// OS-owned icon conversion. App workers never supply paths to native code.
export function createNotificationDelivery({request,application}){
 const registered=new Map(),pending=new Map();
 async function presentation(app){
  const info=application(app),key=info.icon+'|'+info.name;if(registered.get(app)===key)return;
  if(pending.has(app))return pending.get(app);
  const operation=(async()=>{
   const canvas=document.createElement('canvas');canvas.width=canvas.height=64;const ctx=canvas.getContext('2d');ctx.fillStyle=info.color??'#68778c';ctx.fillRect(0,0,64,64);
   if(info.icon)try{const image=new Image();image.src=info.icon;await Promise.race([image.decode(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Icon timed out')),1800))]);ctx.drawImage(image,0,0,64,64);}catch{ctx.fillStyle='#fff';ctx.font='600 32px sans-serif';ctx.textAlign='center';ctx.fillText(info.name.slice(0,1),32,44);}
   let icon=canvas.toDataURL('image/png');if(icon.length>16420){const small=document.createElement('canvas');small.width=small.height=48;small.getContext('2d').drawImage(canvas,0,0,48,48);icon=small.toDataURL('image/png');}const r=await request('POST','http://127.0.0.1:34062/phone/app-presentation',JSON.stringify({id:app,name:info.name,icon}));if(r.ok)registered.set(app,key);
  })();pending.set(app,operation);try{await operation;}finally{pending.delete(app);}
 }
 return {async deliver(n){try{await presentation(n.app);await request('POST','http://127.0.0.1:34062/phone/notify',JSON.stringify({id:n.id,app:n.app,title:n.title,message:n.message}));}catch(e){console.warn('[Phone notification]',e.message);}},register:presentation};
}
