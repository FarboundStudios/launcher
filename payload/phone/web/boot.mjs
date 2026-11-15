export function startBoot(){
 const splash=document.querySelector('#boot');let timeout,finished=false;
 splash.style.transitionDuration='180ms';const logo=splash.querySelector('img');if(logo)logo.style.animationDuration='250ms';
 try{if(sessionStorage.getItem('velora-booted')==='1'){splash.remove();return {ready(){}};}}catch{}
 const started=performance.now();
 const watchdog=setTimeout(()=>{if(finished)return;splash.replaceChildren();const text=document.createElement('p');text.textContent='The phone is not responding.';const retry=document.createElement('button');retry.textContent='Retry';retry.onclick=()=>location.reload();splash.append(text,retry);},12000);
 return {ready({immediate=false}={}){if(finished)return;finished=true;clearTimeout(watchdog);if(immediate){splash.remove();try{sessionStorage.setItem('velora-booted','1');}catch{}return;}timeout=setTimeout(()=>{splash.classList.add('boot-complete');setTimeout(()=>{splash.remove();try{sessionStorage.setItem('velora-booted','1');}catch{}},180);},Math.max(0,350-(performance.now()-started)));}};
}
