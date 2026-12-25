import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
async function freePort() {
  const s = createServer();
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const port = s.address().port;
  await new Promise(r => s.close(r)); return port;
}
test('shared workspace enforces ownership and saves tools', {timeout:20000}, async () => {
  const dir = await mkdtemp(join(tmpdir(),'engineering-studio-test-'));
  const port = await freePort(), base = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['server/index.js'], {cwd:root,env:{...process.env,PORT:String(port),DATA_DIR:dir,PUBLIC_URL:''},stdio:['ignore','pipe','pipe']});
  let output = '', errors = '';
  child.stdout.on('data', b => output += b); child.stderr.on('data', b => errors += b);
  const call = async (path, method='GET', payload, cookie='', headers={}) => {
    const r = await fetch(base + '/api/' + path, {method,headers:{...(payload!==undefined && !(payload instanceof Blob)?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...headers},
      body:payload===undefined?undefined:payload instanceof Blob?payload:JSON.stringify(payload)});
    return {status:r.status, cookie:r.headers.get('set-cookie')?.split(';')[0] || '', data:await r.json()};
  };
  try {
    for(let i=0;i<100&&!output.includes('Private invite:');i++){
      if(child.exitCode!==null)throw new Error(errors);
      await new Promise(r=>setTimeout(r,50));
    }
    const invite = /invite=([\w-]+)/.exec(output)?.[1]; assert.ok(invite,errors);
    assert.equal((await call('workspace')).status,401);
    assert.equal((await call('join','POST',{name:'x',invite:'wrong'})).status,403);
    const a = await call('join','POST',{name:'علي',invite});
    const b = await call('join','POST',{name:'نور',invite});
    assert.equal(a.status,201); assert.equal(b.status,201); assert.ok(a.data.recovery);
    const workspace = (await call('workspace','GET',undefined,a.cookie)).data;
    const office = workspace.offices.find(o=>o.owner===a.data.user.id);
    assert.ok(office);
    assert.equal((await call('offices/'+office.id,'PATCH',{name:'تغيير'},b.cookie)).status,403);
    assert.equal((await call('offices/'+office.id,'PATCH',{name:'مختبر'},a.cookie)).status,200);
    const board = office.tools.find(t=>t.type==='board'), files = office.tools.find(t=>t.type==='files');
    const path = 'offices/'+office.id+'/tools/';
    assert.equal((await call(path+board.id+'/stroke','POST',{stroke:{points:[{x:1,y:2},{x:5,y:6}],color:'#123456',width:4}},a.cookie)).status,200);
    const upload = await call(path+files.id+'/files','POST',new Blob(['hello']),a.cookie,{'X-File-Name':encodeURIComponent('ملزمة.txt')});
    assert.equal(upload.status,201);
    const file = await fetch(base+'/api/files/'+upload.data.id,{headers:{Cookie:b.cookie}});
    assert.equal(await file.text(),'hello');
    assert.equal((await call(path+files.id+'/files/'+upload.data.id,'DELETE',undefined,a.cookie)).status,200);
    assert.equal((await call('offices/'+office.id+'/tools','POST',{type:'link',name:'رابط',url:'javascript:alert(1)'},a.cookie)).status,400);
    assert.equal((await call('chat','POST',{text:'مرحبا'},b.cookie)).status,201);
    const snapshot = (await call('workspace','GET',undefined,b.cookie)).data;
    assert.equal(snapshot.offices.find(o=>o.id===office.id).tools.find(t=>t.id===board.id).strokes.length,1);
    const openEvents = async cookie => {
      const abort = new AbortController(), received = [];
      const r = await fetch(base+'/api/events',{headers:{Cookie:cookie},signal:abort.signal});
      const reader = r.body.getReader(), decoder = new TextDecoder();
      (async()=>{
        let buffer='';
        try {
          for(;;){
            const part=await reader.read(); if(part.done)break;
            buffer+=decoder.decode(part.value,{stream:true});
            let end;
            while((end=buffer.indexOf('\n\n'))>=0){
              const block=buffer.slice(0,end);buffer=buffer.slice(end+2);
              const event=/^event: (.+)$/m.exec(block)?.[1], data=/^data: (.+)$/m.exec(block)?.[1];
              if(event&&data)received.push({event,data:JSON.parse(data)});
            }
          }
        } catch {}
      })();
      const wait = async event => {
        for(let i=0;i<100;i++){
          const match=received.find(e=>e.event===event);if(match)return match.data;
          await new Promise(r=>setTimeout(r,20));
        }
        throw Error('Missing event: '+event);
      };
      return {wait,abort};
    };
    const ea=await openEvents(a.cookie), eb=await openEvents(b.cookie);
    try {
      const pa=await ea.wait('hello'), pb=await eb.wait('hello');
      assert.equal((await call('signal','POST',{from:pa.id,to:pb.id,signal:{candidate:{candidate:'test'}}},a.cookie)).status,403);
      await call('presence','POST',{id:pa.id,callRoom:office.id},a.cookie);
      await call('presence','POST',{id:pb.id,callRoom:office.id},b.cookie);
      assert.equal((await call('signal','POST',{from:pa.id,to:pb.id,signal:{candidate:{candidate:'test'}}},a.cookie)).status,200);
      assert.equal((await eb.wait('signal')).from,pa.id);
    } finally { ea.abort.abort(); eb.abort.abort(); }
    assert.equal((await call('logout','POST',{},a.cookie)).status,200);
    const recovered = await call('recover','POST',{key:a.data.recovery});
    assert.equal(recovered.status,200); assert.equal(recovered.data.user.id,a.data.user.id);
  } finally {
    child.kill();
    await new Promise(r=>child.exitCode!==null?r():child.once('exit',r));
    if(resolve(dir).startsWith(resolve(tmpdir(),'engineering-studio-test-')))await rm(dir,{recursive:true,force:true});
  }
});
