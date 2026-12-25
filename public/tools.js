import { $, el, btn, api, safe, toast, download } from './ui.js';
import { mountCapture, mountEditor } from './media.js';

export const toolInfo = {
  board: ['✎','سبورة رسم'], circuit: ['⌁','محاكاة كهربائية'],
  files: ['▤','ملفات وملازم'], link: ['↗','رابط موقع'],
  capture: ['◉','تصوير وتسجيل'], edit: ['▥','مونتاج']
};
export function toolIcon(type) { return toolInfo[type]?.[0] || '◇'; }
export function toolTile(tool, open) {
  const b = btn('', open, 'toolTile');
  b.append(el('div','toolIcon',toolIcon(tool.type)), el('strong','',tool.name), el('small','',toolInfo[tool.type]?.[1] || 'أداة'));
  return b;
}
const path = (o,t) => 'offices/' + o.id + '/tools/' + t.id;

function board(body, office, tool, own, getTool) {
  const bar=el('div','row'); bar.style.marginBottom='10px';
  const color=el('input'); color.type='color'; color.value='#17304c'; color.title='لون القلم';
  const size=el('select'); size.style.width='auto'; size.setAttribute('aria-label','سمك القلم');
  for(const [n,name] of [[3,'رفيع'],[6,'متوسط'],[12,'سميك']]){const o=el('option','',name);o.value=n;size.append(o);}
  size.value='6';
  const canvas=el('canvas','boardCanvas'); canvas.width=1200;canvas.height=700;
  const ctx=canvas.getContext('2d'); let drawing=null, erase=false, strokes=tool.strokes||[];
  function stroke(s) {
    if(!s?.points?.length)return;
    ctx.save();ctx.strokeStyle=s.erase?'#fff':s.color;ctx.fillStyle=ctx.strokeStyle;
    ctx.lineWidth=s.width*(s.erase?5:1);ctx.lineCap='round';ctx.lineJoin='round';
    const p=s.points[0];
    if(s.points.length===1){ctx.beginPath();ctx.arc(p.x,p.y,ctx.lineWidth/2,0,Math.PI*2);ctx.fill();}
    else {ctx.beginPath();ctx.moveTo(p.x,p.y);for(const q of s.points.slice(1))ctx.lineTo(q.x,q.y);ctx.stroke();}
    ctx.restore();
  }
  function draw(){ctx.fillStyle='#fff';ctx.fillRect(0,0,1200,700);strokes.forEach(stroke);if(drawing)stroke(drawing);}
  function pt(e){const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(1200,(e.clientX-r.left)*1200/r.width)),y:Math.max(0,Math.min(700,(e.clientY-r.top)*700/r.height))};}
  if(own){
    const pen=btn('قلم',()=>{erase=false;pen.className='primary';eraser.className='soft';},'primary');
    const eraser=btn('ممحاة',()=>{erase=true;pen.className='soft';eraser.className='primary';});
    const action=kind=>safe(async()=>{if(kind==='clear'&&!confirm('مسح كل رسومات السبورة؟'))return;await api(path(office,tool)+'/stroke','POST',{action:kind});})();
    bar.append(pen,eraser,color,size,btn('تراجع',()=>action('undo')),btn('مسح',()=>action('clear'),'dangerBtn'));
  }
  bar.append(btn('تصدير PNG',()=>canvas.toBlob(b=>b&&download(b,'whiteboard.png'))));
  body.append(bar,canvas,el('p','help',own?'ارسم بالماوس أو القلم أو اللمس. تُحفظ الخطوط عند رفع القلم.':'السبورة للعرض. صاحب المكتب يستطيع تعديلها.'));
  if(own){
    canvas.onpointerdown=e=>{if(drawing)return;canvas.setPointerCapture(e.pointerId);drawing={points:[pt(e)],color:color.value,width:+size.value,erase};draw();};
    canvas.onpointermove=e=>{if(!drawing||drawing.points.length>=3000)return;drawing.points.push(pt(e));draw();};
    const finish=safe(async()=>{
      if(!drawing)return;
      const completed=drawing;drawing=null;strokes=[...strokes,completed];draw();
      try{await api(path(office,tool)+'/stroke','POST',{stroke:completed});}
      catch(e){strokes=getTool()?.strokes||[];draw();throw e;}
    });
    canvas.onpointerup=finish;canvas.onpointercancel=finish;
  }
  draw();
  return {update(next){if(!drawing&&next){strokes=next.strokes||[];draw();}}};
}
function circuit(body) {
  const panel=el('div','panel');
  const diagram=el('div');
  // Static circuit drawing, with values updated through textContent.
  diagram.innerHTML='<svg class="simDiagram" viewBox="0 0 360 210" aria-label="دائرة مقاومة ومصدر جهد"><g stroke="#286b72" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M55 87V43H125 M235 43H305V172H55V121"/><path d="M125 43l9 -12 13 24 13 -24 13 24 13 -24 13 24 13 -24 13 24 10 -12"/><path d="M35 87h40 M44 121h22"/></g><g fill="#28535a" font-family="Segoe UI,Arial" font-size="14" direction="ltr"><text id="circuitR" x="180" y="22" text-anchor="middle"></text><text id="circuitV" x="15" y="78"></text><text x="79" y="88">+</text><text x="79" y="129">−</text></g></svg>';
  panel.append(diagram);
  const metrics=el('div','metrics'),a=el('div','metric'),w=el('div','metric'),amp=el('b'),power=el('b');
  a.append(amp,el('small','','التيار'));w.append(power,el('small','','القدرة'));metrics.append(a,w);panel.append(metrics);
  function range(title,min,max,step,value,unit){
    const label=el('label','',title),number=el('span','',value+' '+unit),input=el('input');
    input.type='range';input.min=min;input.max=max;input.step=step;input.value=value;
    label.append(number,input);panel.append(label);return {input,number,unit};
  }
  const v=range('الجهد',0,24,.5,9,'V'),r=range('المقاومة',10,1000,10,100,'Ω');
  function update(){
    const V=+v.input.value,R=+r.input.value;
    v.number.textContent=V+' V';r.number.textContent=R+' Ω';
    diagram.querySelector('#circuitR').textContent='R = '+R+' Ω';diagram.querySelector('#circuitV').textContent=V+' V';
    amp.textContent=(V/R).toFixed(3)+' A';power.textContent=(V*V/R).toFixed(2)+' W';
  }
  v.input.oninput=r.input.oninput=update;update();
  panel.append(el('p','help','قانون أوم · I = V / R. نموذج تعليمي مثالي لمصدر مستمر ومقاومة واحدة.'));
  body.append(panel);return {};
}
function files(body,office,tool,own,getTool) {
  const list=el('div','stack');let signature='';
  function refresh(t){
    const items=t?.files||[],sig=JSON.stringify(items);if(sig===signature)return;signature=sig;list.replaceChildren();
    if(!items.length)list.append(el('p','help','لا توجد ملفات بعد.'));
    for(const f of items){
      const row=el('div','fileRow'),name=el('strong','',f.name),meta=el('p','help',Math.max(1,Math.round(f.size/1024))+' KB');
      const actions=el('div','row'),a=el('a','soft','تنزيل');a.href='/api/files/'+f.id; a.download=f.name;actions.append(a);
      if(own)actions.append(btn('حذف',safe(async()=>{if(confirm('حذف الملف؟'))await api(path(office,tool)+'/files/'+f.id,'DELETE');}),'dangerBtn'));
      row.append(name,meta,actions);list.append(row);
    }
  }
  if(own){
    const label=el('label','panel','إضافة ملفات · حتى 25 MB للملف'),input=el('input');input.type='file';input.multiple=true;
    input.onchange=safe(async()=>{
      input.disabled=true;
      try{
        for(const f of input.files){
          if(f.size>25*1024*1024){toast('الملف أكبر من 25 MB: '+f.name);continue;}
          await api(path(office,tool)+'/files','POST',f,{'X-File-Name':encodeURIComponent(f.name)});
        }
        refresh(getTool());toast('اكتمل رفع الملفات.');
      }finally{input.disabled=false;input.value='';}
    });
    label.append(input);body.append(label);
  }
  body.append(list);refresh(tool);return {update:refresh};
}
export function mountTool({body,office,tool,own,getTool}) {
  if(tool.type==='board')return board(body,office,tool,own,getTool);
  if(tool.type==='circuit')return circuit(body);
  if(tool.type==='files')return files(body,office,tool,own,getTool);
  if(tool.type==='capture')return mountCapture(body);
  if(tool.type==='edit')return mountEditor(body);
  if(tool.type==='link'){
    const p=el('div','panel');p.append(el('h3','',tool.name),el('p','help',tool.url));
    const a=el('a','primary','فتح الموقع ↗');a.href=tool.url;a.target='_blank';a.rel='noopener noreferrer';a.style.display='inline-block';a.style.padding='8px 13px';a.style.borderRadius='10px';a.style.textDecoration='none';p.append(a);body.append(p);return {};
  }
  return {};
}
