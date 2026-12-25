import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Store, secret, hash } from './store.js';
import { COLORS, TOOL_TYPES, cleanText, webUrl, freePosition, overlaps, validPosition, cleanStroke, publicState } from './domain.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const port = Number(process.env.PORT || 3000);
const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, '') || '';
const store = new Store(process.env.DATA_DIR || join(root, 'data'));
const data = await store.load();
const clients = new Map();
const chat = [];
const limits = new Map();
const maxFile = 25 * 1024 * 1024;
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ...['app', 'map', 'tools', 'calls', 'ui', 'media'].map(n => ['/' + n + '.js', [n + '.js', 'text/javascript; charset=utf-8']])
]);
function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function cookie(req) {
  const match = /(?:^|;\s*)studio_session=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '');
  return match?.[1] || '';
}
function userFor(req) {
  const token = cookie(req);
  if (!token) return null;
  const session = data.sessions.find(s => s.hash === hash(token) && s.expires > Date.now());
  return session ? data.users.find(u => u.id === session.userId) || null : null;
}
function requireUser(req) {
  const user = userFor(req);
  if (!user) fail(401, 'سجّل الدخول من رابط الدعوة أولاً.');
  return user;
}
function officeFor(id, user, owner = false) {
  const office = data.offices.find(o => o.id === id);
  if (!office) fail(404, 'المكتب غير موجود.');
  if (owner && office.owner !== user.id) fail(403, 'التعديل متاح لصاحب المكتب فقط.');
  return office;
}
function equalSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function setSession(res, user) {
  const token = secret();
  data.sessions = data.sessions.filter(s => s.expires > Date.now());
  data.sessions.push({ hash: hash(token), userId: user.id, expires: Date.now() + 30 * 86400000 });
  const secure = publicUrl.startsWith('https://') ? '; Secure' : '';
  res.setHeader('Set-Cookie', 'studio_session=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000' + secure);
}
async function body(req, max = 1024 * 1024) {
  if (Number(req.headers['content-length'] || 0) > max) fail(413, 'الحجم أكبر من المسموح.');
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) fail(413, 'الحجم أكبر من المسموح.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function json(req) {
  try { return JSON.parse((await body(req)).toString('utf8') || '{}'); }
  catch (e) { if (e.status) throw e; fail(400, 'بيانات غير صالحة.'); }
}
function emit(client, event, payload) {
  if (client.res.writableLength > 1024 * 1024) { client.res.destroy(); return; }
  client.res.write('event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n');
}
function broadcast(event, payload) { for (const c of clients.values()) emit(c, event, payload); }
function presence() {
  return [...clients.values()].map(c => ({
    id: c.id, userId: c.userId, name: c.name, color: c.color,
    x: c.x, y: c.y, callRoom: c.callRoom, micOn: c.micOn, camOn: c.camOn, sharing: c.sharing
  }));
}
function announce() { broadcast('presence', presence()); }
async function changed() {
  await store.save();
  broadcast('workspace', publicState(data));
}
function makeOffice(user, title, subject = '') {
  return {
    id: randomUUID(), owner: user.id, name: title, subject,
    color: COLORS[data.offices.length % COLORS.length],
    ...freePosition(data.offices),
    tools: [
      { id: randomUUID(), type: 'board', name: 'سبورة الرسم', strokes: [] },
      { id: randomUUID(), type: 'circuit', name: 'مختبر الدوائر' },
      { id: randomUUID(), type: 'files', name: 'ملفات الدرس', files: [] },
      { id: randomUUID(), type: 'link', name: 'محاكي Falstad', url: 'https://www.falstad.com/circuit/' },
      { id: randomUUID(), type: 'capture', name: 'التصوير' },
      { id: randomUUID(), type: 'edit', name: 'المونتاج' }
    ]
  };
}
function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  const allowed = new Set(['http://' + req.headers.host, 'https://' + req.headers.host]);
  if (publicUrl) allowed.add(new URL(publicUrl).origin);
  if (!allowed.has(origin)) fail(403, 'مصدر الطلب غير مسموح.');
}
function rateLimit(req) {
  const key = req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  let entry = limits.get(key);
  if (!entry || now - entry.start > 60000) { entry = { start: now, count: 0 }; limits.set(key, entry); }
  if (++entry.count > 1800) fail(429, 'طلبات كثيرة، حاول بعد دقيقة.');
}
function security(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self)');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
}
async function route(req, res) {
  security(res);
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const path = url.pathname, method = req.method;
  if (path.startsWith('/api/')) {
    rateLimit(req);
    if (!['GET', 'HEAD'].includes(method)) checkOrigin(req);
    if (path === '/api/session' && method === 'GET') {
      const user = userFor(req);
      return send(res, 200, { user: user ? { id: user.id, name: user.name, color: user.color, admin: !!user.admin } : null,
        iceServers: process.env.ICE_SERVERS ? JSON.parse(process.env.ICE_SERVERS) :
          [{ urls: process.env.STUN_URL || 'stun:stun.l.google.com:19302' }] });
    }
    if (path === '/api/join' && method === 'POST') {
      const input = await json(req);
      const name = cleanText(input.name, 40);
      if (!equalSecret(input.invite, data.invite)) fail(403, 'رابط الدعوة غير صالح.');
      if (!name) fail(400, 'اكتب اسمك أولاً.');
      if (userFor(req)) fail(409, 'أنت مسجل بالفعل في هذا المتصفح.');
      const recovery = secret();
      const user = { id: randomUUID(), name, color: COLORS[data.users.length % COLORS.length], admin: data.users.length === 0, recoveryHash: hash(recovery) };
      data.users.push(user);
      data.offices.push(makeOffice(user, 'مكتب ' + name));
      setSession(res, user);
      await changed();
      return send(res, 201, { user: { id: user.id, name: user.name, color: user.color }, recovery });
    }
    if (path === '/api/recover' && method === 'POST') {
      const input = await json(req);
      if (userFor(req)) fail(409, 'أنت مسجل بالفعل.');
      if (typeof input.key !== 'string' || input.key.length > 100) fail(403, 'مفتاح غير صالح.');
      const user = data.users.find(u => u.recoveryHash === hash(input.key.trim()));
      if (!user) fail(403, 'مفتاح الاستعادة غير صالح.');
      setSession(res, user); await store.save();
      return send(res, 200, { user: { id: user.id, name: user.name, color: user.color } });
    }
    const user = requireUser(req);
    if (path === '/api/logout' && method === 'POST') {
      const tokenHash = hash(cookie(req));
      data.sessions = data.sessions.filter(s => s.hash !== tokenHash);
      for (const client of clients.values()) if (client.sessionHash === tokenHash) client.res.end();
      await store.save();
      res.setHeader('Set-Cookie', 'studio_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
      return send(res, 200, { ok: true });
    }
    if (path === '/api/recovery-key' && method === 'POST') {
      const key = secret(); user.recoveryHash = hash(key); await store.save();
      return send(res, 200, { key });
    }
    if (path === '/api/rotate-invite' && method === 'POST') {
      if (!user.admin) fail(403, 'هذا الإجراء متاح لمالك المساحة فقط.');
      data.invite = secret(); await store.save();
      return send(res, 200, { url: (publicUrl || ('http://' + req.headers.host)) + '/?invite=' + data.invite });
    }
    if (path === '/api/workspace' && method === 'GET') return send(res, 200, publicState(data));
    if (path === '/api/invite' && method === 'GET') {
      const base = publicUrl || ('http://' + req.headers.host);
      return send(res, 200, { url: base + '/?invite=' + encodeURIComponent(data.invite) });
    }
    if (path === '/api/events' && method === 'GET') {
      const office = data.offices.find(o => o.owner === user.id);
      const client = { id: randomUUID(), userId: user.id, sessionHash: hash(cookie(req)), name: user.name, color: user.color,
        x: office ? office.x + 130 : 150, y: office ? office.y + 194 : 200, callRoom: null, micOn: false, camOn: false, sharing: false, res };
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      clients.set(client.id, client);
      emit(client, 'hello', { id: client.id, workspace: publicState(data), chat: chat.slice(-100) });
      announce();
      const heartbeat = setInterval(() => {
        if (!userFor(req)) { res.end(); return; }
        res.write(': heartbeat\n\n');
      }, 20000);
      req.on('close', () => { clearInterval(heartbeat); clients.delete(client.id); announce(); });
      return;
    }
    if (path === '/api/presence' && method === 'POST') {
      const input = await json(req);
      const client = clients.get(input.id);
      if (!client || client.userId !== user.id) fail(403, 'جلسة الاتصال غير صالحة.');
      if (Number.isFinite(input.x) && Number.isFinite(input.y)) {
        client.x = Math.max(0, Math.min(12500, input.x)); client.y = Math.max(0, Math.min(12500, input.y));
      }
      if ('callRoom' in input) {
        if (input.callRoom !== null && input.callRoom !== 'lobby' && !data.offices.some(o => o.id === input.callRoom)) fail(400, 'غرفة غير صالحة.');
        client.callRoom = input.callRoom;
        if (!client.callRoom) { client.micOn = false; client.camOn = false; client.sharing = false; }
      }
      if (client.callRoom && typeof input.micOn === 'boolean') client.micOn = input.micOn;
      if (client.callRoom && typeof input.camOn === 'boolean') client.camOn = input.camOn;
      if (client.callRoom && typeof input.sharing === 'boolean') client.sharing = input.sharing;
      announce(); return send(res, 200, { ok: true });
    }
    if (path === '/api/signal' && method === 'POST') {
      const input = await json(req), from = clients.get(input.from), to = clients.get(input.to);
      if (!from || from.userId !== user.id || !to || !from.callRoom || from.callRoom !== to.callRoom) fail(403, 'الاتصال غير متاح.');
      if (!input.signal || JSON.stringify(input.signal).length > 100000) fail(400, 'إشارة غير صالحة.');
      emit(to, 'signal', { from: from.id, signal: input.signal });
      return send(res, 200, { ok: true });
    }
    if (path === '/api/chat' && method === 'POST') {
      const input = await json(req), text = cleanText(input.text, 1000);
      if (!text) fail(400, 'الرسالة فارغة.');
      const message = { id: randomUUID(), user: user.name, text, at: Date.now() };
      chat.push(message); if (chat.length > 100) chat.shift();
      broadcast('chat', message); return send(res, 201, message);
    }
    if (path === '/api/offices' && method === 'POST') {
      const input = await json(req), name = cleanText(input.name, 60);
      if (!name) fail(400, 'اسم المكتب مطلوب.');
      const office = makeOffice(user, name, cleanText(input.subject, 60));
      data.offices.push(office); await changed(); return send(res, 201, office);
    }
    const removeFile = /^\/api\/offices\/([a-f0-9-]+)\/tools\/([a-f0-9-]+)\/files\/([a-f0-9-]+)$/.exec(path);
    if (removeFile && method === 'DELETE') {
      const office = officeFor(removeFile[1], user, true);
      const tool = office.tools.find(t => t.id === removeFile[2] && t.type === 'files');
      const file = tool?.files.find(f => f.id === removeFile[3]);
      if (!file) fail(404, 'الملف غير موجود.');
      tool.files = tool.files.filter(f => f.id !== file.id);
      await changed(); await unlink(join(store.directory, 'uploads', file.id)).catch(() => {});
      return send(res, 200, { ok: true });
    }
    const officeMatch = /^\/api\/offices\/([a-f0-9-]+)(?:\/tools(?:\/([a-f0-9-]+))?(?:\/(stroke|files))?)?$/.exec(path);
    if (officeMatch) {
      const [, officeId, toolId, action] = officeMatch;
      const office = officeFor(officeId, user, true);
      if (!path.includes('/tools') && method === 'DELETE') {
        data.offices = data.offices.filter(o => o.id !== office.id);
        for (const client of clients.values()) if (client.callRoom === office.id) {
          client.callRoom = null; client.micOn = false; client.camOn = false; client.sharing = false;
        }
        await changed(); announce();
        for (const t of office.tools) for (const f of t.files || [])
          await unlink(join(store.directory, 'uploads', f.id)).catch(() => {});
        return send(res, 200, { ok: true });
      }
      if (!path.includes('/tools') && method === 'PATCH') {
        const input = await json(req);
        if ('name' in input) { const name = cleanText(input.name, 60); if (!name) fail(400, 'اسم المكتب مطلوب.'); office.name = name; }
        if ('subject' in input) office.subject = cleanText(input.subject, 60);
        if (COLORS.includes(input.color)) office.color = input.color;
        if ('x' in input || 'y' in input) {
          if (!validPosition(input.x, input.y) || overlaps(data.offices, input.x, input.y, office.id)) fail(409, 'المكان يتداخل مع مكتب آخر.');
          office.x = input.x; office.y = input.y;
        }
        if ('toolOrder' in input) {
          if (!Array.isArray(input.toolOrder) || input.toolOrder.length !== office.tools.length ||
            new Set(input.toolOrder).size !== office.tools.length ||
            !input.toolOrder.every(id => office.tools.some(t => t.id === id))) fail(400, 'ترتيب الأدوات غير صالح.');
          office.tools = input.toolOrder.map(id => office.tools.find(t => t.id === id));
        }
        await changed(); return send(res, 200, office);
      }
      if (path.endsWith('/tools') && method === 'POST') {
        const input = await json(req), name = cleanText(input.name, 60);
        if (!TOOL_TYPES.includes(input.type) || !name) fail(400, 'نوع الأداة واسمها مطلوبان.');
        const tool = { id: randomUUID(), type: input.type, name };
        if (tool.type === 'board') tool.strokes = [];
        if (tool.type === 'files') tool.files = [];
        if (tool.type === 'link') { tool.url = webUrl(input.url); if (!tool.url) fail(400, 'أدخل رابط HTTP أو HTTPS.'); }
        office.tools.push(tool); await changed(); return send(res, 201, tool);
      }
      const tool = office.tools.find(t => t.id === toolId);
      if (!tool) fail(404, 'الأداة غير موجودة.');
      if (!action && method === 'DELETE') {
        office.tools = office.tools.filter(t => t.id !== tool.id);
        await changed();
        for (const f of tool.files || []) await unlink(join(store.directory, 'uploads', f.id)).catch(() => {});
        return send(res, 200, { ok: true });
      }
      if (!action && method === 'PATCH') {
        const input = await json(req), name = cleanText(input.name, 60);
        if (!name) fail(400, 'اسم الأداة مطلوب.');
        if (tool.type === 'link' && 'url' in input) {
          const url = webUrl(input.url); if (!url) fail(400, 'الرابط غير صالح.'); tool.url = url;
        }
        tool.name = name; await changed(); return send(res, 200, tool);
      }
      if (action === 'stroke' && tool.type === 'board' && method === 'POST') {
        const input = await json(req);
        if (input.action === 'undo') tool.strokes.pop();
        else if (input.action === 'clear') tool.strokes = [];
        else {
          const stroke = cleanStroke(input.stroke);
          if (!stroke || tool.strokes.length >= 1500) fail(400, 'تعذر حفظ الخط.');
          tool.strokes.push(stroke);
        }
        await changed(); return send(res, 200, { ok: true });
      }
      if (action === 'files' && tool.type === 'files' && method === 'POST') {
        let name;
        try { name = cleanText(decodeURIComponent(req.headers['x-file-name'] || ''), 180); } catch { fail(400, 'اسم الملف غير صالح.'); }
        if (!name) fail(400, 'اسم الملف مطلوب.');
        const bytes = await body(req, maxFile), id = randomUUID();
        await writeFile(join(store.directory, 'uploads', id), bytes, { mode: 0o600 });
        const file = { id, name, size: bytes.length, at: Date.now() };
        tool.files.push(file); await changed(); return send(res, 201, file);
      }
    }
    const fileMatch = /^\/api\/files\/([a-f0-9-]+)$/.exec(path);
    if (fileMatch && method === 'GET') {
      const file = data.offices.flatMap(o => o.tools.flatMap(t => t.files || [])).find(f => f.id === fileMatch[1]);
      if (!file) fail(404, 'الملف غير موجود.');
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(file.name), 'Cache-Control': 'no-store' });
      createReadStream(join(store.directory, 'uploads', file.id)).on('error', () => res.destroy()).pipe(res);
      return;
    }
    fail(404, 'المسار غير موجود.');
  }
  if (method !== 'GET' && method !== 'HEAD') fail(405, 'الطريقة غير مسموحة.');
  const asset = staticFiles.get(path);
  if (!asset) fail(404, 'الصفحة غير موجودة.');
  const bytes = await readFile(join(root, 'public', asset[0]));
  res.writeHead(200, { 'Content-Type': asset[1], 'Cache-Control': 'no-cache' });
  res.end(method === 'HEAD' ? undefined : bytes);
}
const server = http.createServer((req, res) => {
  route(req, res).catch(error => {
    if (res.headersSent) { res.destroy(); return; }
    if (!error.status) console.error(error);
    send(res, error.status || 500, { error: error.status ? error.message : 'حدث خطأ في الخادم.' });
  });
});
setInterval(() => {
  for (const [key, value] of limits) if (Date.now() - value.start > 120000) limits.delete(key);
}, 60000).unref();
server.listen(port, '0.0.0.0', () => {
  const base = publicUrl || 'http://localhost:' + port;
  console.log('Engineering Virtual Studio: ' + base);
  console.log('Private invite: ' + base + '/?invite=' + data.invite);
});
