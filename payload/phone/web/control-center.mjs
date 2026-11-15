// The status cluster is the only entry point; controls affect this phone only.
export function createControlCenter({screen,device,getPrefs,pref,audio,notifications,onVisibility=()=>{}}){
 const status=document.querySelector('.status-right');status.tabIndex=0;status.role='button';status.setAttribute('aria-label','Control Centre');status.setAttribute('aria-expanded','false');
 const panel=document.createElement('section');panel.className='control-center';panel.hidden=true;panel.setAttribute('aria-label','Control Centre');screen.append(panel);let opened=false,gesture;
 const el=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 const saved=()=>{try{return Math.min(1,Math.max(.35,Number(localStorage.getItem('phone-brightness'))||1));}catch{return 1;}};
 function brightness(value){device.style.setProperty('--phone-dim',String(1-value));try{localStorage.setItem('phone-brightness',String(value));}catch{}}
 brightness(saved());
 function show(value=true){if(value&&device.classList.contains('editing'))return;opened=value;panel.hidden=!value;onVisibility();status.setAttribute('aria-expanded',String(value));if(!value)return;panel.replaceChildren();
  const close=el('button','control-close','Close');close.onclick=()=>show(false);const title=el('h1','','Control Centre'),cards=el('div','control-grid');
  const network=el('div','control-tile connection-tile');network.append(el('strong','','HeavyMP'),el('small','','Launcher network'),el('span','control-network',document.querySelector('#widget-network').textContent));cards.append(network);
  const sound=el('div','control-tile');sound.append(el('strong','','Phone volume'));const volume=el('input');volume.type='range';volume.min=0;volume.max=100;volume.value=Math.round(audio.getVolume()*100);volume.setAttribute('aria-label','Phone volume');volume.oninput=()=>audio.setVolume(Number(volume.value)/100);sound.append(volume);cards.append(sound);
  const light=el('div','control-tile');light.append(el('strong','','Phone brightness'));const range=el('input');range.type='range';range.min=35;range.max=100;range.value=saved()*100;range.setAttribute('aria-label','Phone brightness');range.oninput=()=>brightness(Number(range.value)/100);light.append(range);cards.append(light);
  for(const [label,key]of [['App labels','labels'],['Large icons','large']]){const b=el('button','control-tile',label);b.classList.toggle('selected',Boolean(getPrefs()[key]));b.setAttribute('aria-pressed',String(Boolean(getPrefs()[key])));b.onclick=()=>{pref(key,!getPrefs()[key]);show(true);};cards.append(b);}
  const history=el('button','control-tile','Notifications');history.onclick=()=>{show(false);notifications.toggle(true);};cards.append(history);panel.append(close,title,cards);
 }
 status.addEventListener('pointerdown',e=>{if(e.button!==0)return;gesture={id:e.pointerId,x:e.clientX,y:e.clientY};status.setPointerCapture(e.pointerId);});
 status.addEventListener('pointerup',e=>{if(!gesture||e.pointerId!==gesture.id)return;const dy=(e.clientY-gesture.y)/(device.getBoundingClientRect().width/390),dx=Math.abs(e.clientX-gesture.x);gesture=null;if(dy>35||Math.abs(dy)<12&&dx<20)show(!opened);});
 status.addEventListener('pointercancel',()=>gesture=null);status.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();show(!opened);}});
 return {show,back:()=>{if(!opened)return false;show(false);return true;}};
}
