// Declarative widgets never execute background application code.
export function createWidgets({getData,open}){
 const builtins=[{key:'system:clock',get name(){return 'Clock';},kind:'clock',get title(){return 'Clock';},color:'#272636'},{key:'system:truck',get name(){return 'Journey';},kind:'truck',get title(){return 'My vehicle';},color:'#174e49'}];let catalogue=[...builtins];
 const el=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 function update(apps){catalogue=[...builtins,...apps.flatMap(a=>(a.widgets??[]).map(w=>({...w,key:a.id+':'+w.id,app:a.id})))];}
 function paint(target,w){target.replaceChildren();target.style.setProperty('--widget-color',w.color);let data={};if(w.app)try{data=JSON.parse(localStorage.getItem('phone-widget:'+w.key)||'{}');}catch{}
  target.append(el('small','widget-title',data.title??w.title));
  if(w.kind==='clock'){target.append(el('strong','widget-value',new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})),el('span','widget-detail',new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'})));}
  else if(w.kind==='truck'){const truck=getData();target.append(el('strong','widget-value',Number.isFinite(truck?.speedKmh)?Math.round(truck.speedKmh)+' km/h':'— km/h'),el('span','widget-detail',truck?.truck?.name||'HeavyMP'));}
  else target.append(el('strong','widget-text',data.text??w.text));
 }
 function render(key){const w=catalogue.find(w=>w.key===key),body=el('div','widget-body');body.dataset.widgetId=key;if(w)paint(body,w);else{body.append(el('strong','','Widget unavailable'),el('small','','Remove it or reinstall its app.'));}return body;}
 function refresh(){document.querySelectorAll('.widget-body').forEach(body=>{const w=catalogue.find(w=>w.key===body.dataset.widgetId);if(w)paint(body,w);});}
 let timer;function visible(value){clearInterval(timer);if(value){refresh();timer=setInterval(refresh,1000);}}
 addEventListener('phone-widget-update',refresh);
 function gallery(add){const p=el('section','page widget-gallery'),h=el('header','page-header'),body=el('div','page-scroll');h.append(el('h1','','Add to Home Screen'));const restore=el('button','wide-button','Hidden apps and recovery');restore.onclick=()=>open('library');body.append(restore,el('h2','section-title','Widgets'));
  for(const w of catalogue){const row=el('section','widget-choice'),preview=render(w.key),b=el('button','get','AJOUTER');b.onclick=()=>{if(add(w.key)===false)b.textContent='HOME SCREEN FULL';};row.append(preview,el('strong','',w.name),b);body.append(row);}p.append(h,body);return p;
 }
 return {update,render,refresh,visible,gallery};
}
