const NS = 'http://www.w3.org/2000/svg';
const W = 260, H = 176;
const palette = {
  mint: ['#bcdcc9','#e4f0df','#6d9c82'],
  blue: ['#bed3e7','#e1ebf2','#7197b1'],
  peach: ['#e4c4a6','#f4e5d5','#b58b67'],
  lavender: ['#d4c6e5','#eee6f3','#9885b3'],
  sand: ['#dbd4aa','#f1edd5','#a49a68'],
  rose: ['#e4c2c5','#f3e1e1','#b9868c']
};
function s(tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
function rect(x,y,w,h,r,fill,extra={}) {
  return s('rect',{x,y,width:w,height:h,rx:r,fill,...extra});
}
function use(name,x,y,w,h) { return s('use',{href:'#'+name,x,y,width:w,height:h}); }
function label(x,y,text,size,fill,weight=600,max=220) {
  const e=s('text',{x,y,fill,'font-size':size,'font-weight':weight,'font-family':'Segoe UI, Tahoma, Arial',
    'text-anchor':'middle',direction:'rtl','unicode-bidi':'plaintext'},text);
  if ([...text].length * size * .58 > max) {
    e.setAttribute('textLength',max);e.setAttribute('lengthAdjust','spacingAndGlyphs');
  }
  return e;
}
function officeArt(o, own) {
  const [wall,floor,trim]=palette[o.color] || palette.mint;
  const g=s('g',{class:'office',transform:'translate('+o.x+' '+o.y+')',
    'data-office':o.id,tabindex:0,role:'button','aria-label':'فتح '+o.name});
  g.append(rect(0,0,W,H,12,wall,{filter:'url(#roomShadow)',class:'roomOutline',stroke:trim,'stroke-width':2}));
  g.append(rect(8,32,W-16,H-42,7,floor));
  g.append(rect(8,32,W-16,H-42,7,'url(#wood)'));
  g.append(rect(8,7,W-16,24,6,'#ffffff70'));
  g.append(label(W/2,24,o.name,15,'#203b40',700,225));
  const side = o.color === 'blue' || o.color === 'lavender' ? 'easel' :
    o.color === 'peach' || o.color === 'rose' ? 'camera' : 'plant';
  g.append(use('plant',13,45,34,40),use(side,207,45,39,45));
  if (o.color === 'blue' || o.color === 'sand') g.append(use('shelf',12,94,34,42));
  g.append(use('desk',74,48,112,64),use('chair',114,109,32,34));
  g.append(rect(14,146,88,21,8,'#ffffffaa'));
  g.append(label(58,161,o.tools.length+' أدوات',11,'#335359',600,76));
  if (own) {
    g.append(rect(194,146,52,21,8,'#246f63'));
    g.append(label(220,161,'مكتبك',11,'white',700,46));
  }
  // An opening at the bottom marks the entrance.
  g.append(rect(108,170,44,7,2,'#dce7e5'));
  return g;
}
function loungeArt(x,y) {
  const g=s('g',{transform:'translate('+x+' '+y+')','data-lounge':'true',class:'office',tabindex:0,role:'button','aria-label':'اتصال المساحة العامة'});
  g.append(rect(0,0,W,H,12,'#c7d9d2',{filter:'url(#roomShadow)',class:'roomOutline',stroke:'#89a79a','stroke-width':2}));
  g.append(rect(8,31,W-16,H-40,8,'#e2e9d9'));
  g.append(label(W/2,23,'الاستراحة المشتركة',15,'#28483e',700));
  g.append(rect(55,51,150,105,24,'#bacdbb'));
  g.append(rect(72,58,116,31,10,'#638c7b'),rect(77,65,106,19,7,'#83ab95'));
  g.append(rect(94,102,72,28,12,'#ad8666'),rect(94,98,72,27,12,'#c6a27e'));
  g.append(use('plant',14,55,34,40),use('plant',211,105,35,42));
  return g;
}
function avatar(p,me) {
  const colors={mint:'#298b72',blue:'#3978aa',peach:'#ba7549',lavender:'#8264ad',sand:'#96853b',rose:'#ac5b70'};
  const g=s('g',{transform:'translate('+p.x+' '+p.y+')','pointer-events':'none'});
  if (p.id===me) g.append(s('circle',{r:19,fill:'#fff9',stroke:'#087d72','stroke-width':2}));
  g.append(s('circle',{r:15,fill:colors[p.color]||'#298b72',stroke:'white','stroke-width':2.5}));
  g.append(s('circle',{cx:0,cy:-4,r:4.5,fill:'#f7eee2'}));
  g.append(s('path',{d:'M-8 8 Q0 -2 8 8',fill:'#f7eee2'}));
  const name=(p.name||'').slice(0,22);
  const width=Math.max(42,Math.min(145,[...name].length*8+15));
  g.append(rect(-width/2,20,width,20,8,'#203b40'));
  g.append(label(0,34,name+(p.id===me?' · أنت':''),10,'white',600,width-6));
  return g;
}
export function createMap({getState,openOffice,openLounge,move,place,notify}) {
  const svg=document.querySelector('#map'), rooms=document.querySelector('#officesLayer'), people=document.querySelector('#peopleLayer');
  let view={x:0,y:0,w:700,h:440}, editing=false, drag=null, ghost=null, lastSize='';
  function apply() { svg.setAttribute('viewBox',[view.x,view.y,view.w,view.h].join(' ')); }
  function fit() {
    const offices=getState().offices||[];
    let lounge={x:352,y:76};
    outer: for(let row=0;row<Math.max(2,Math.ceil(offices.length/2)+1);row++){
      for(let col=0;col<2;col++){
        const x=54+col*298,y=76+row*224;
        if(!offices.some(o=>x<o.x+W+12&&x+W+12>o.x&&y<o.y+H+12&&y+H+12>o.y)){lounge={x,y};break outer;}
      }
    }
    const maxX=Math.max(540,lounge.x+W+50,...offices.map(o=>o.x+W+50));
    const maxY=Math.max(330,lounge.y+H+75,...offices.map(o=>o.y+H+75));
    const box=svg.getBoundingClientRect(), ratio=box.width/Math.max(1,box.height)||1.6;
    let w=maxX+28,h=maxY+20;
    if(w/h>ratio)h=w/ratio;else w=h*ratio;
    view={x:(maxX-w)/2,y:(maxY-h)/2,w,h};apply();
  }
  function render() {
    const {offices=[],user}=getState();
    rooms.replaceChildren(...offices.map(o=>officeArt(o,o.owner===user?.id)));
    // The common lounge occupies the first available standard slot.
    for(let row=0;row<Math.max(2,Math.ceil(offices.length/2)+1);row++){
      let found=false;
      for(let col=0;col<2;col++){
        const x=54+col*298,y=76+row*224;
        if(!offices.some(o=>x<o.x+W+12&&x+W+12>o.x&&y<o.y+H+12&&y+H+12>o.y)){
          rooms.append(loungeArt(x,y));found=true;break;
        }
      }
      if(found)break;
    }
  }
  function renderPeople() {
    const {presence=[],peerId}=getState();
    people.replaceChildren(...presence.map(p=>avatar(p,peerId)));
  }
  function world(x,y) {
    const p=new DOMPoint(x,y), m=svg.getScreenCTM();
    return m?p.matrixTransform(m.inverse()):p;
  }
  function zoom(factor,anchor) {
    const a=anchor||{x:view.x+view.w/2,y:view.y+view.h/2};
    const w=Math.max(190,Math.min(30000,view.w*factor)),f=w/view.w;
    view={x:a.x-(a.x-view.x)*f,y:a.y-(a.y-view.y)*f,w,h:view.h*f};apply();
  }
  svg.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY>0?1.13:1/1.13,world(e.clientX,e.clientY));},{passive:false});
  svg.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    const node=e.target.closest('[data-office]'), id=node?.dataset.office;
    const o=(getState().offices||[]).find(v=>v.id===id);
    const canDrag=editing&&o&&o.owner===getState().user?.id;
    drag={pointer:e.pointerId,sx:e.clientX,sy:e.clientY,origin:{...view},start:world(e.clientX,e.clientY),
      office:o, node, lounge:!!e.target.closest('[data-lounge]'),canDrag,moved:false};
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    const dx=e.clientX-drag.sx,dy=e.clientY-drag.sy;
    if(Math.hypot(dx,dy)>5)drag.moved=true;
    if(!drag.moved)return;
    if(drag.canDrag){
      const p=world(e.clientX,e.clientY);
      const x=Math.max(12,Math.round(drag.office.x+p.x-drag.start.x)),y=Math.max(40,Math.round(drag.office.y+p.y-drag.start.y));
      drag.target={x,y};
      drag.node.setAttribute('transform','translate('+x+' '+y+')');drag.node.setAttribute('opacity','.78');
    } else {
      const scale=drag.origin.w/svg.getBoundingClientRect().width;
      view.x=drag.origin.x-dx*scale;view.y=drag.origin.y-dy*scale;apply();
    }
  });
  async function end(e) {
    if(!drag||e.pointerId!==drag.pointer)return;
    const d=drag;drag=null;
    if(d.moved&&d.canDrag&&d.target){
      try{await place(d.office.id,d.target);}catch(err){notify(err.message);render();}
      return;
    }
    if(d.moved)return;
    if(d.office&&!editing){move(d.office.x+W/2,d.office.y+H+16);openOffice(d.office.id);}
    else if(d.lounge&&!editing)openLounge();
    else if(!editing){const p=world(e.clientX,e.clientY);move(p.x,p.y);}
  }
  svg.addEventListener('pointerup',end);
  svg.addEventListener('pointercancel',()=>{drag=null;render();});
  svg.addEventListener('keydown',e=>{
    const id=e.target.closest('[data-office]')?.dataset.office;
    if((e.key==='Enter'||e.key===' ')&&id){e.preventDefault();openOffice(id);return;}
    const dirs={ArrowLeft:[-25,0],ArrowRight:[25,0],ArrowUp:[0,-25],ArrowDown:[0,25]};
    if(dirs[e.key]){
      e.preventDefault();const p=(getState().presence||[]).find(v=>v.id===getState().peerId);
      if(p){const [x,y]=dirs[e.key];move(p.x+x,p.y+y);}
    }
  });
  document.querySelector('#zoomIn').onclick=()=>zoom(1/1.25);
  document.querySelector('#zoomOut').onclick=()=>zoom(1.25);
  document.querySelector('#fitMap').onclick=fit;
  new ResizeObserver(()=>{
    const b=svg.getBoundingClientRect(),size=b.width+'x'+b.height;
    if(b.width&&b.height&&size!==lastSize){lastSize=size;fit();}
  }).observe(svg);
  return {render,renderPeople,fit,setEditing(value){editing=value;render();}};
}
