import { $, el, btn, api, safe, toast, modal, drawer, closeDrawer } from './ui.js';
import { createMap } from './map.js';
import { createCalls } from './calls.js';
import { toolInfo, toolTile, mountTool } from './tools.js';

const state = { user: null, peerId: null, offices: [], users: [], presence: [], chat: [] };
let map, calls, events, activeView = null, mounted = null, unread = 0, editing = false;
let moveTimer, nextMove;
const officeById = id => state.offices.find(o => o.id === id);
const own = o => o?.owner === state.user?.id;
const toolPath = (o,t) => 'offices/' + o.id + '/tools/' + t.id;
function setWorkspace(data) {
  const before = state.offices.length;
  state.offices = data.offices || []; state.users = data.users || [];
  map?.render();
  calls?.sync();
  if (state.offices.length > before) map?.fit();
  if (!activeView) return;
  if (activeView.kind === 'office') renderOffice(activeView.id, activeView.manage);
  else if (activeView.kind === 'tool') {
    const o = officeById(activeView.officeId), t = o?.tools.find(t => t.id === activeView.toolId);
    if (!t) openOffice(activeView.officeId);
    else mounted?.update?.(t);
  }
}
function dispose() { mounted?.dispose?.(); mounted = null; }
document.addEventListener('studio:drawer-close', () => { dispose(); activeView = null; });
function openOffice(id, manage = false) {
  if (editing) toggleEdit();
  dispose(); activeView = { kind: 'office', id, manage }; renderOffice(id, manage);
}
function renderOffice(id, manage = false) {
  const o = officeById(id);
  if (!o) { closeDrawer(); return; }
  activeView = { kind: 'office', id, manage };
  const body = drawer(own(o) ? 'مكتبك' : 'مكتب مشترك', o.name);
  const owner = state.users.find(u => u.id === o.owner);
  const intro = el('div','panel');
  intro.append(el('h3','',o.subject || 'مساحة الدرس'), el('p','','صاحب المكتب · ' + (owner?.name || 'عضو')));
  const actions = el('div','row'); actions.style.marginTop = '10px';
  actions.append(btn(calls.current() === o.id ? 'أنت في اتصال المكتب' : 'الانضمام لاتصال المكتب',
    safe(async () => { await calls.join(o.id); toast('انضممت إلى اتصال المكتب.'); }), 'primary'));
  if (own(o)) {
    actions.append(btn('إعدادات المكتب', () => officeSettings(o)),
      btn(manage ? 'عرض الأدوات' : 'ترتيب الأدوات', () => openOffice(id, !manage)));
  }
  intro.append(actions); body.append(intro);
  if (manage && own(o)) {
    const list = el('div','stack'); body.append(list);
    o.tools.forEach((t,i) => {
      const row = el('div','fileRow'), controls = el('div','row');
      row.append(el('strong','',t.name));
      const reorder = direction => safe(async () => {
        const ids = o.tools.map(v => v.id), j = i + direction;
        if (j < 0 || j >= ids.length) return;
        [ids[i],ids[j]] = [ids[j],ids[i]];
        await api('offices/' + o.id, 'PATCH', { toolOrder: ids });
      })();
      const up = btn('↑', () => reorder(-1)), down = btn('↓', () => reorder(1));
      up.disabled = i === 0; down.disabled = i === o.tools.length - 1;
      controls.append(up, down, btn('تعديل', () => editTool(o,t)),
        btn('حذف', safe(async () => {
          if (confirm('حذف الأداة ومحتواها؟')) await api(toolPath(o,t),'DELETE');
        }), 'dangerBtn'));
      row.append(controls); list.append(row);
    });
  } else {
    body.append(el('h3','','أدوات المكتب'));
    const grid = el('div','toolGrid');
    for (const t of o.tools) grid.append(toolTile(t, () => openTool(o.id,t.id)));
    if (!o.tools.length) grid.append(el('p','help','لا توجد أدوات في هذا المكتب بعد.'));
    body.append(grid);
  }
  if (own(o)) body.append(btn('＋ إضافة أداة', () => addTool(o), 'primary'));
  if (manage && own(o)) {
    const remove = btn('حذف المكتب', safe(async () => {
      if (!confirm('حذف المكتب وكل أدواته وملفاته نهائياً؟')) return;
      await api('offices/' + o.id,'DELETE'); closeDrawer();
    }),'dangerBtn');
    remove.style.marginInlineStart = '8px'; body.append(remove);
  }
}
function officeSettings(o) {
  const colors = [['mint','نعناعي'],['blue','أزرق'],['peach','خوخي'],['lavender','بنفسجي'],['sand','رملي'],['rose','وردي']];
  modal('إعدادات المكتب',[
    { key:'name',label:'اسم المكتب',value:o.name,required:true,max:60 },
    { key:'subject',label:'المادة أو وصف المكتب',value:o.subject,max:60 },
    { key:'color',label:'لون المكتب',value:o.color,options:colors }
  ], values => api('offices/' + o.id,'PATCH',values));
}
const typeOptions = Object.entries(toolInfo).map(([k,v]) => [k,v[1]]);
function addTool(o) {
  modal('إضافة أداة للمكتب',[
    {key:'type',label:'نوع الأداة',options:typeOptions},
    {key:'name',label:'اسم الأداة',required:true,max:60,placeholder:'مثلاً سبورة المحاضرة'},
    {key:'url',label:'الرابط (لأداة رابط الموقع فقط)',type:'url',placeholder:'https://'}
  ], values => api('offices/' + o.id + '/tools','POST',values), 'إضافة');
}
function editTool(o,t) {
  const fields = [{key:'name',label:'اسم الأداة',value:t.name,required:true,max:60}];
  if (t.type === 'link') fields.push({key:'url',label:'الرابط',type:'url',value:t.url,required:true});
  modal('تعديل الأداة',fields,values => api(toolPath(o,t),'PATCH',values));
}
function openTool(officeId,toolId) {
  const o = officeById(officeId), t = o?.tools.find(x => x.id === toolId);
  if (!t) return;
  dispose(); activeView = {kind:'tool',officeId,toolId};
  const body = drawer(o.name,t.name);
  const back = btn('→ العودة للمكتب', () => openOffice(officeId));
  back.style.marginBottom = '14px'; body.append(back);
  mounted = mountTool({body,office:o,tool:t,own:own(o),getTool:() => officeById(officeId)?.tools.find(v => v.id === toolId)});
}
function openLounge() { safe(async () => { await calls.join('lobby'); toast('انضممت إلى اتصال المساحة العامة.'); })(); }
function toggleEdit() {
  editing = !editing; map.setEditing(editing);
  $('editMap').textContent = editing ? '✓ إنهاء الترتيب' : '✎ ترتيب مكتبي';
  $('editHint').hidden = !editing;
  $('editMap').className = editing ? 'primary' : 'soft';
  if (editing) toast('اسحب مكتبك على الخريطة لتغيير مكانه.');
}
function publishMove(x,y) {
  nextMove = {x,y};
  if (moveTimer) return;
  moveTimer = setTimeout(async () => {
    const p = nextMove; moveTimer = null;
    if (state.peerId && p) await api('presence','POST',{id:state.peerId,...p}).catch(e => toast(e.message));
  },70);
}
function addMessage(message) {
  const node = el('div','message');
  node.append(el('small','',message.user + ' · ' + new Date(message.at).toLocaleTimeString('ar',{hour:'2-digit',minute:'2-digit'})),
    el('div','',message.text));
  return node;
}
function openChat() {
  dispose(); activeView = {kind:'chat'}; unread = 0; updateUnread();
  const body = drawer('المساحة المشتركة','الدردشة العامة');
  const messages = el('div','messages'); state.chat.forEach(m => messages.append(addMessage(m)));
  const form = el('form','stack'), input = el('input'); input.placeholder = 'اكتب رسالة…'; input.maxLength = 1000; input.required = true;
  const send = el('button','primary','إرسال'); send.type = 'submit';
  form.append(input,send); body.append(messages,form); messages.scrollTop = messages.scrollHeight;
  form.onsubmit = safe(async e => { e.preventDefault(); const text = input.value.trim(); if (!text) return;
    send.disabled = true; try { await api('chat','POST',{text}); input.value = ''; } finally { send.disabled = false; }
  });
  input.focus();
}
function updateUnread() { $('chatCount').hidden = !unread; $('chatCount').textContent = unread > 99 ? '99+' : unread; }
function showSecret(title, value, help) {
  modal(title,[{key:'secret',label:help,value}],async values => {
    try { await navigator.clipboard.writeText(values.secret); toast('تم النسخ.'); }
    catch { throw new Error('حدد النص وانسخه يدوياً.'); }
  },'نسخ');
  $('modalFields').querySelector('input').dir = 'ltr';
}
function openProfile() {
  dispose(); activeView = {kind:'profile'};
  const body = drawer('حسابك',state.user.name), p = el('div','panel stack');
  p.append(el('h3','','مفتاح استعادة الحساب'),el('p','','احتفظ بالمفتاح في مكان آمن للدخول إلى مكتبك من جهاز آخر. إنشاء مفتاح جديد يلغي المفتاح السابق.'),
    btn('إنشاء مفتاح جديد',safe(async () => {
      if (!confirm('إلغاء المفتاح السابق وإنشاء مفتاح جديد؟')) return;
      const {key} = await api('recovery-key','POST',{}); showSecret('مفتاح الاستعادة الجديد',key,'احتفظ بهذا المفتاح بسرية');
    }),'primary'));
  body.append(p);
  if (state.user.admin) {
    const admin = el('div','panel stack');
    admin.append(el('h3','','إدارة الدعوة'),el('p','','إنشاء رابط جديد يلغي رابط الدعوة السابق.'),
      btn('تغيير رابط الدعوة',safe(async () => {
        if (!confirm('إلغاء الرابط السابق وإنشاء رابط جديد؟')) return;
        const {url} = await api('rotate-invite','POST',{});
        showSecret('رابط الدعوة الجديد',url,'أرسل الرابط للأعضاء الجدد');
      })));
    body.append(admin);
  }
  body.append(btn('تسجيل الخروج',safe(async () => {
    if (!confirm('تسجيل الخروج من هذا المتصفح؟ تأكد من حفظ مفتاح الاستعادة.')) return;
    await calls.leave(); await api('logout','POST',{}); events?.close(); location.reload();
  }),'dangerBtn'));
}
function connect() {
  events = new EventSource('/api/events');
  events.onopen = () => { $('connectionDot').classList.add('on'); $('connectionText').textContent = 'متصل'; };
  events.onerror = () => {
    $('connectionDot').classList.remove('on'); $('connectionText').textContent = 'إعادة الاتصال';
    state.peerId = null; state.presence = []; map.renderPeople(); calls.reset();
  };
  const on = (name, fn) => events.addEventListener(name, e => {
    try { fn(JSON.parse(e.data)); } catch (err) { console.error(name,err); }
  });
  on('hello',data => { state.peerId = data.id; state.chat = data.chat || []; setWorkspace(data.workspace); });
  on('workspace',setWorkspace);
  on('presence',data => {
    state.presence = data; $('onlineCount').textContent = data.length;
    map.renderPeople(); calls.sync();
  });
  on('signal',data => calls.receive(data));
  on('chat',message => {
    state.chat.push(message); if (state.chat.length > 100) state.chat.shift();
    if (activeView?.kind === 'chat') {
      const list = $('drawerBody').querySelector('.messages');
      if (list) { list.append(addMessage(message)); list.scrollTop = list.scrollHeight; }
    } else { unread++; updateUnread(); }
  });
}
async function startApp(session) {
  state.user = session.user;
  $('login').hidden = true; $('shell').hidden = false;
  $('profile').textContent = [...state.user.name][0] || '•'; $('profile').title = state.user.name;
  map = createMap({ getState:() => state, openOffice, openLounge, move:publishMove,
    place:(id,p) => api('offices/' + id,'PATCH',p), notify:toast });
  calls = createCalls({getState:() => state,publish:p => api('presence','POST',p)});
  calls.config(session.iceServers);
  $('editMap').onclick = toggleEdit;
  $('newOffice').onclick = () => modal('مكتب جديد',[
    {key:'name',label:'اسم المكتب',required:true,max:60,placeholder:'مثلاً مختبر الإلكترونيات'},
    {key:'subject',label:'المادة أو وصف المكتب',max:60}
  ],async values => {
    const o = await api('offices','POST',values);
    if (!officeById(o.id)) { state.offices.push(o); map.render(); map.fit(); }
    openOffice(o.id);
  },'إنشاء');
  $('inviteButton').onclick = safe(async () => {
    const {url} = await api('invite','GET');
    showSecret('دعوة صديق',url,'أرسل الرابط لأصدقائك. يجب أن يكون الموقع متاحاً عبر الإنترنت.');
  });
  $('chatButton').onclick = openChat; $('profile').onclick = openProfile; $('lobbyCall').onclick = openLounge;
  connect();
}
let recoveryMode = false;
function showLogin() {
  $('login').hidden = false;
  const query = new URLSearchParams(location.search);
  if (query.get('invite')) $('joinInvite').value = query.get('invite');
  const switcher = btn('لدي مفتاح استعادة', () => {
    recoveryMode = !recoveryMode;
    $('joinName').parentElement.hidden = recoveryMode; $('joinName').required = !recoveryMode;
    // Labels contain a text node followed by the input.
    const label = $('joinInvite').parentElement;
    label.firstChild.textContent = recoveryMode ? 'مفتاح الاستعادة' : 'رمز الدعوة';
    $('joinInvite').value = recoveryMode ? '' : (query.get('invite') || '');
    $('joinForm').querySelector('button[type=submit]').textContent = recoveryMode ? 'استعادة الحساب' : 'دخول المساحة ←';
    switcher.textContent = recoveryMode ? 'العودة إلى الدخول بالدعوة' : 'لدي مفتاح استعادة';
  },'soft');
  $('joinForm').append(switcher);
  $('joinForm').onsubmit = async e => {
    e.preventDefault(); $('joinError').textContent = '';
    const submit = $('joinForm').querySelector('button[type=submit]'); submit.disabled = true;
    try {
      let value = $('joinInvite').value.trim();
      if (!recoveryMode && /^https?:\/\//i.test(value)) value = new URL(value).searchParams.get('invite') || '';
      const result = recoveryMode ? await api('recover','POST',{key:value}) :
        await api('join','POST',{name:$('joinName').value,invite:value});
      history.replaceState({},'',location.pathname);
      const session = await api('session'); await startApp(session);
      if (result.recovery) showSecret('احفظ مفتاح استعادة حسابك',result.recovery,'المفتاح يتيح لك العودة إلى مكتبك من جهاز آخر');
    } catch (err) { $('joinError').textContent = err.message; }
    finally { submit.disabled = false; }
  };
}
try {
  const session = await api('session');
  if (session.user) await startApp(session); else showLogin();
} catch (err) {
  $('login').hidden = false; $('joinError').textContent = 'تعذر الاتصال بالخادم. أعد تحميل الصفحة.';
}
