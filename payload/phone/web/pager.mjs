export function swipeTarget(page,dx,width,duration){
 const fast=Math.abs(dx)>18&&Math.abs(dx)/Math.max(1,duration)>.5;
 return Math.max(0,Math.min(2,page+((Math.abs(dx)>width*.22||fast)?(dx<0?1:-1):0)));
}
// Three persistent pages share one compositor layer. No animation runs at rest.
export function createPager({viewport,track,canStart,onPage,onSettled,onSwipe}){
 let index=0,gesture=null,animation=null,raf=0,pending=0;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const width=()=>viewport.clientWidth;
 function stop(){const x=new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;animation?.cancel();animation=null;cancelAnimationFrame(raf);raf=0;track.style.transform=`translate3d(${x}px,0,0)`;return x;}
 function position(x){pending=x;if(raf)return;raf=requestAnimationFrame(()=>{raf=0;track.style.transform=`translate3d(${pending}px,0,0)`;});}
 function snap(page=index){index=page;animation?.cancel();animation=null;cancelAnimationFrame(raf);raf=0;track.style.transform=`translate3d(${-index*width()}px,0,0)`;onPage(index);}
 function settle(page){const x=stop(),target=-page*width();index=page;onPage(index);track.style.transform=`translate3d(${target}px,0,0)`;if(Math.abs(x-target)<.5||reduced){onSettled?.();return;}const a=track.animate([{transform:`translate3d(${x}px,0,0)`},{transform:`translate3d(${target}px,0,0)`}],{duration:Math.min(420,Math.max(190,220+Math.abs(target-x)*.4)),easing:'cubic-bezier(.22,.8,.22,1)',fill:'both'});animation=a;a.finished.then(()=>{if(animation!==a)return;animation=null;a.cancel();onSettled?.();}).catch(()=>{});}
 viewport.addEventListener('pointerdown',e=>{if(e.button!==0||!canStart(e))return;gesture={id:e.pointerId,x:e.clientX,y:e.clientY,at:performance.now(),base:new DOMMatrixReadOnly(getComputedStyle(track).transform).m41,page:index,active:false,dx:0};});
 viewport.addEventListener('pointermove',e=>{const g=gesture;if(!g||e.pointerId!==g.id)return;if(!canStart(e)){gesture=null;settle(index);return;}const scale=viewport.getBoundingClientRect().width/width(),dx=(e.clientX-g.x)/scale,dy=(e.clientY-g.y)/scale;if(!g.active){if(Math.abs(dy)>Math.abs(dx)&&Math.abs(dy)>10){gesture=null;return;}if(Math.abs(dx)<8)return;g.active=true;g.base=stop();viewport.setPointerCapture(e.pointerId);onSwipe();}e.preventDefault();g.dx=dx;let x=g.base+dx;if(x>0)x*=.25;else if(x< -2*width())x= -2*width()+(x+2*width())*.25;position(x);});
 function finish(e,cancel=false){const g=gesture;if(!g||e.pointerId!==g.id)return;gesture=null;if(!g.active)return;onSwipe();if(raf){cancelAnimationFrame(raf);raf=0;track.style.transform=`translate3d(${pending}px,0,0)`;}settle(cancel?g.page:swipeTarget(g.page,g.dx,width(),performance.now()-g.at));try{viewport.releasePointerCapture(e.pointerId);}catch{}}
 viewport.addEventListener('pointerup',e=>finish(e));viewport.addEventListener('pointercancel',e=>finish(e,true));
 return {snap,page:delta=>settle(Math.max(0,Math.min(2,index+delta))),busy:()=>Boolean(gesture?.active||animation),cancel:()=>{gesture=null;snap();}};
}
