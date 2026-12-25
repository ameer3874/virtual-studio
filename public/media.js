import { el, btn, toast, download, safe } from './ui.js';

function recorderFor(stream) {
  if (!window.MediaRecorder) throw new Error('التسجيل غير مدعوم في هذا المتصفح.');
  const mime = ['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm']
    .find(t => MediaRecorder.isTypeSupported(t));
  if (!mime) throw new Error('استخدم متصفح Chrome أو Edge لدعم WebM.');
  return new MediaRecorder(stream, { mimeType: mime });
}
function resultPanel(body) {
  const result=el('div','panel');result.hidden=true;
  const video=el('video');video.controls=true;video.playsInline=true;video.style.width='100%';
  const save=btn('تنزيل WebM',()=>{},'primary');result.append(video,save);body.append(result);
  let url=null,blob=null;
  save.onclick=()=>{if(blob)download(blob,'engineering-video.webm');};
  return {
    show(b){if(url)URL.revokeObjectURL(url);blob=b;url=URL.createObjectURL(b);video.src=url;result.hidden=false;},
    dispose(){video.pause();video.removeAttribute('src');if(url)URL.revokeObjectURL(url);}
  };
}
export function mountCapture(body) {
  const p=el('div','panel stack');p.append(el('h3','','تسجيل الدرس'),el('p','help','اختر مصدر التسجيل. يطلب المتصفح إذنك قبل تشغيل الكاميرا أو مشاركة الشاشة.'));
  const status=el('p','help','جاهز للتسجيل');let recorder=null,stream=null,disposed=false;
  const result=resultPanel(body);
  const screen=btn('تسجيل الشاشة',safe(()=>start('screen')),'primary');
  const camera=btn('تسجيل الكاميرا',safe(()=>start('camera')));
  const stop=btn('إيقاف',()=>finish(),'dangerBtn');stop.disabled=true;
  const row=el('div','row');row.append(screen,camera,stop);p.append(row,status);body.prepend(p);
  async function start(kind) {
    if(recorder)return;
    if(!navigator.mediaDevices)throw new Error('التسجيل يحتاج HTTPS أو localhost.');
    stream=kind==='screen'
      ?await navigator.mediaDevices.getDisplayMedia({video:true,audio:true})
      :await navigator.mediaDevices.getUserMedia({video:true,audio:true});
    if(disposed){stream.getTracks().forEach(t=>t.stop());return;}
    try{recorder=recorderFor(stream);}catch(e){stream.getTracks().forEach(t=>t.stop());stream=null;throw e;}
    const chunks=[];const current=recorder;
    current.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    current.onstop=()=>{
      stream?.getTracks().forEach(t=>t.stop());stream=null;recorder=null;
      screen.disabled=camera.disabled=false;stop.disabled=true;status.textContent='اكتمل التسجيل.';
      const blob=new Blob(chunks,{type:current.mimeType});
      if(disposed){if(blob.size)download(blob,'engineering-recording.webm');}
      else result.show(blob);
    };
    stream.getVideoTracks()[0].onended=()=>finish();
    current.start(1000);screen.disabled=camera.disabled=true;stop.disabled=false;status.textContent='جارٍ التسجيل…';
  }
  function finish(){if(recorder&&recorder.state!=='inactive')recorder.stop();}
  return {dispose(){disposed=true;finish();result.dispose();if(!recorder)stream?.getTracks().forEach(t=>t.stop());}};
}
export function mountEditor(body) {
  const p=el('div','panel stack');p.append(el('h3','','مونتاج مقاطع محلي'),el('p','help','أضف مقاطع من جهازك، حدّد بداية ونهاية كل مقطع، ورتّبها ثم صدّرها إلى WebM. التصدير يستغرق وقت تشغيل المقاطع.'));
  const input=el('input');input.type='file';input.accept='video/*';input.multiple=true;
  const list=el('div','stack'),status=el('p','help','');let clips=[],running=false,cancel=false,disposed=false;
  const renderBtn=btn('تصدير المقاطع',safe(render),'primary');
  const cancelBtn=btn('إلغاء التصدير',()=>{cancel=true;},'dangerBtn');cancelBtn.hidden=true;
  p.append(input,list,renderBtn,cancelBtn,status);body.append(p);
  const result=resultPanel(body);
  function duration(url){return new Promise((resolve,reject)=>{
    const v=el('video');v.preload='metadata';v.onloadedmetadata=()=>Number.isFinite(v.duration)?resolve(v.duration):reject(new Error('مدة غير صالحة.'));
    v.onerror=()=>reject(new Error('تعذر قراءة الفيديو.'));v.src=url;
  });}
  input.onchange=safe(async()=>{
    for(const file of input.files){
      const url=URL.createObjectURL(file);
      try{const length=await duration(url);if(disposed){URL.revokeObjectURL(url);continue;}
        clips.push({name:file.name,url,start:0,end:length,length});
      }catch(e){URL.revokeObjectURL(url);toast(e.message);}
    }
    input.value='';show();
  });
  function show(){
    list.replaceChildren();
    clips.forEach((c,i)=>{
      const row=el('div','fileRow stack');row.append(el('strong','',c.name));
      const times=el('div','row');
      for(const [key,title] of [['start','البداية بالثواني'],['end','النهاية بالثواني']]){
        const l=el('label','',title),v=el('input');v.type='number';v.min=0;v.max=c.length;v.step=.1;v.value=+c[key].toFixed(2);
        v.style.width='100px';v.oninput=()=>c[key]=+v.value;l.append(v);times.append(l);
      }
      const actions=el('div','row');
      const up=btn('↑',()=>{if(i>0){[clips[i-1],clips[i]]=[clips[i],clips[i-1]];show();}});up.disabled=i===0||running;
      const down=btn('↓',()=>{if(i<clips.length-1){[clips[i+1],clips[i]]=[clips[i],clips[i+1]];show();}});down.disabled=i===clips.length-1||running;
      const del=btn('حذف',()=>{URL.revokeObjectURL(c.url);clips.splice(i,1);show();},'dangerBtn');del.disabled=running;
      actions.append(up,down,del);row.append(times,actions);list.append(row);
    });
    renderBtn.disabled=!clips.length||running;input.disabled=running;
  }
  async function render(){
    if(running||!clips.length)return;
    if(clips.some(c=>!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<0||c.end>c.length+.01||c.end<=c.start))
      throw new Error('راجع أوقات البداية والنهاية لكل مقطع.');
    if(!HTMLCanvasElement.prototype.captureStream||!window.AudioContext)throw new Error('التصدير غير مدعوم في هذا المتصفح.');
    const canvas=el('canvas');canvas.width=1280;canvas.height=720;
    const ctx=canvas.getContext('2d'),video=el('video');video.playsInline=true;
    const audio=new AudioContext(),source=audio.createMediaElementSource(video),dest=audio.createMediaStreamDestination();
    source.connect(dest);await audio.resume();
    const stream=canvas.captureStream(30);dest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
    const rec=recorderFor(stream),chunks=[];
    rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    const stopped=new Promise(resolve=>rec.onstop=resolve);
    running=true;cancel=false;cancelBtn.hidden=false;show();
    let frame=0;
    function paint(){
      ctx.fillStyle='#101719';ctx.fillRect(0,0,1280,720);
      if(video.videoWidth){
        const ratio=Math.min(1280/video.videoWidth,720/video.videoHeight),w=video.videoWidth*ratio,h=video.videoHeight*ratio;
        ctx.drawImage(video,(1280-w)/2,(720-h)/2,w,h);
      }
      frame=requestAnimationFrame(paint);
    }
    try{
      paint();rec.start(1000);
      for(let i=0;i<clips.length&&!cancel;i++){
        const c=clips[i];status.textContent='جارٍ تصدير المقطع '+(i+1)+' من '+clips.length;
        await new Promise((resolve,reject)=>{video.onloadedmetadata=resolve;video.onerror=()=>reject(new Error('تعذر تشغيل المقطع.'));video.src=c.url;});
        if(c.start>0)await new Promise(resolve=>{video.onseeked=resolve;video.currentTime=c.start;});
        await video.play();
        await new Promise(resolve=>{
          const tick=()=>{if(cancel||video.ended||video.currentTime>=c.end){video.pause();resolve();}else setTimeout(tick,30);};tick();
        });
      }
      if(rec.state!=='inactive')rec.stop();await stopped;
      if(!cancel&&!disposed)result.show(new Blob(chunks,{type:rec.mimeType}));
      status.textContent=cancel?'أُلغي التصدير.':'اكتمل التصدير.';
    }finally{
      cancelAnimationFrame(frame);video.pause();video.removeAttribute('src');
      if(rec.state!=='inactive')rec.stop();
      stream.getTracks().forEach(t=>t.stop());await audio.close();
      running=false;cancelBtn.hidden=true;show();
    }
  }
  show();
  return {dispose(){disposed=true;cancel=true;for(const c of clips)URL.revokeObjectURL(c.url);result.dispose();}};
}
