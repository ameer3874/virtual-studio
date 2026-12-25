import { $, el, api, toast, safe } from './ui.js';

// Each room uses a small WebRTC mesh. Devices are acquired only on a user click.
export function createCalls({ getState, publish }) {
  let room = null, stream = new MediaStream(), iceServers = [], peers = new Map();
  let mic = null, cam = null, screen = null, busy = false;
  const state = () => getState();
  const config = value => { iceServers = value || []; };
  function title(id) { return id === 'lobby' ? 'المساحة العامة' : state().offices.find(o => o.id === id)?.name || 'المكتب'; }
  async function updatePresence() {
    const id = state().peerId;
    if (!id) throw new Error('الاتصال غير جاهز.');
    await publish({ id, callRoom: room, micOn: !!mic, camOn: !!cam, sharing: !!screen });
  }
  function buttons() {
    $('callDock').hidden = !room;
    $('callName').textContent = room ? title(room) : '';
    $('micButton').textContent = mic ? '🎙 إيقاف المايك' : '🎙 تشغيل المايك';
    $('camButton').textContent = cam ? '▣ إيقاف الكاميرا' : '▣ تشغيل الكاميرا';
    $('micButton').classList.toggle('primary', !!mic);
    $('camButton').classList.toggle('primary', !!cam);
    $('shareButton').textContent = screen ? 'إيقاف المشاركة' : 'مشاركة الشاشة';
    $('shareButton').classList.toggle('primary', !!screen);
  }
  function tile(id, name, media, muted = false) {
    let box = document.getElementById('video-' + id);
    if (!box) {
      box = el('div', 'videoTile'); box.id = 'video-' + id;
      const video = el('video'); video.autoplay = true; video.playsInline = true; video.muted = muted;
      const label = el('span', '', name); box.append(video, label); $('videos').append(box);
    }
    const video = box.querySelector('video');
    if (video.srcObject !== media) video.srcObject = media;
    if (media) video.play().catch(() => { if (!muted) $('audioUnlock').hidden = false; });
    return box;
  }
  function localTile() {
    if (!room) return;
    const video = screen || cam;
    const local = new MediaStream(video ? [video] : []);
    tile('local', 'أنت', local, true);
  }
  function closePeer(id) {
    const p = peers.get(id); if (!p) return;
    p.closed = true; p.pc.onicecandidate = null; p.pc.ontrack = null;
    p.pc.close(); peers.delete(id); document.getElementById('video-' + id)?.remove();
  }
  function stopLocal() {
    for (const t of stream.getTracks()) t.stop();
    screen?.stop(); screen = null;
    stream = new MediaStream(); mic = null; cam = null;
  }
  function reset() {
    room = null; stopLocal();
    for (const id of [...peers.keys()]) closePeer(id);
    $('videos').replaceChildren(); $('audioUnlock').hidden = true; buttons();
  }
  async function signal(id, payload) {
    if (!state().peerId || !room) return;
    await api('signal', 'POST', { from: state().peerId, to: id, signal: payload });
  }
  function makePeer(id) {
    if (peers.has(id)) return peers.get(id);
    const pc = new RTCPeerConnection({ iceServers });
    const p = { pc, candidates: [], remote: new MediaStream(), chain: Promise.resolve(), closed: false };
    peers.set(id, p);
    pc.onicecandidate = e => {
      if (e.candidate) signal(id, { candidate: e.candidate.toJSON() }).catch(() => {});
    };
    pc.ontrack = e => {
      if (!p.remote.getTracks().some(t => t.id === e.track.id)) p.remote.addTrack(e.track);
      const person = state().presence.find(v => v.id === id);
      tile(id, person?.name || 'صديق', p.remote);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') toast('تعذر اتصال الوسائط. قد تحتاج الشبكة إلى خادم TURN.');
    };
    return p;
  }
  async function setTracks(p) {
    for (const t of p.pc.getTransceivers()) {
      const kind = t.receiver.track.kind;
      const track = kind === 'audio' ? mic : (screen || cam);
      if (t.direction !== 'sendrecv') t.direction = 'sendrecv';
      if (t.sender.track !== track) await t.sender.replaceTrack(track);
    }
  }
  async function offer(id) {
    const p = makePeer(id), pc = p.pc;
    pc.addTransceiver('audio', { direction: 'sendrecv' });
    pc.addTransceiver('video', { direction: 'sendrecv' });
    await setTracks(p);
    await pc.setLocalDescription(await pc.createOffer());
    await signal(id, { description: pc.localDescription.toJSON() });
  }
  function sync() {
    if (!room || !state().peerId) return;
    if (room !== 'lobby' && !state().offices.some(o => o.id === room)) { reset(); return; }
    const id = state().peerId;
    const members = state().presence.filter(p => p.callRoom === room && p.id !== id);
    const active = new Set(members.map(p => p.id));
    for (const peer of [...peers.keys()]) if (!active.has(peer)) closePeer(peer);
    for (const member of members) {
      if (id < member.id && !peers.has(member.id)) {
        offer(member.id).catch(err => { closePeer(member.id); toast(err.message); });
      }
    }
  }
  function receive({ from, signal: data }) {
    if (!room || !state().peerId || !data) return;
    const p = makePeer(from);
    p.chain = p.chain.then(async () => {
      if (p.closed) return;
      if (data.description) {
        await p.pc.setRemoteDescription(data.description);
        for (const candidate of p.candidates.splice(0)) await p.pc.addIceCandidate(candidate);
        if (data.description.type === 'offer') {
          await setTracks(p);
          await p.pc.setLocalDescription(await p.pc.createAnswer());
          await signal(from, { description: p.pc.localDescription.toJSON() });
        }
      } else if (data.candidate) {
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.candidate);
        else p.candidates.push(data.candidate);
      }
    }).catch(err => { console.warn('WebRTC', err); });
  }
  async function join(id) {
    if (room === id) return;
    if (room) await leave();
    room = id; buttons(); localTile();
    try { await updatePresence(); sync(); }
    catch (e) { reset(); throw e; }
  }
  async function leave() {
    reset(); if (state().peerId) await updatePresence().catch(() => {});
  }
  async function toggle(kind) {
    if (!room || busy) return;
    busy = true;
    try {
      const current = kind === 'audio' ? mic : cam;
      if (current) {
        stream.removeTrack(current); current.stop();
        if (kind === 'audio') mic = null; else cam = null;
      } else {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('تحتاج HTTPS أو localhost لتشغيل الأجهزة.');
        const acquired = await navigator.mediaDevices.getUserMedia({ audio: kind === 'audio', video: kind === 'video' });
        if (!room) { acquired.getTracks().forEach(t => t.stop()); return; }
        const track = acquired.getTracks()[0]; stream.addTrack(track);
        if (kind === 'audio') mic = track; else cam = track;
        track.onended = () => {
          if (kind === 'audio') mic = null; else cam = null;
          buttons(); localTile(); updatePresence().catch(() => {});
          for (const p of peers.values()) setTracks(p).catch(() => {});
        };
      }
      for (const p of peers.values()) await setTracks(p);
      buttons(); localTile(); await updatePresence();
    } catch (e) { toast(e.name === 'NotAllowedError' ? 'لم تُمنح صلاحية الجهاز.' : e.message); }
    finally { busy = false; }
  }
  $('leaveCall').onclick = safe(leave);
  $('micButton').onclick = () => toggle('audio');
  $('camButton').onclick = () => toggle('video');
  async function stopSharing() {
    screen?.stop(); screen = null;
    for (const p of peers.values()) await setTracks(p);
    buttons(); localTile(); await updatePresence();
  }
  $('shareButton').onclick = safe(async () => {
    if (!room || busy) return;
    if (screen) { await stopSharing(); return; }
    if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('مشاركة الشاشة تحتاج HTTPS ومتصفحاً يدعمها.');
    busy = true;
    try {
      const media = await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
      if (!room) { media.getTracks().forEach(t => t.stop()); return; }
      screen = media.getVideoTracks()[0];
      screen.onended = () => { stopSharing().catch(e => toast(e.message)); };
      for (const p of peers.values()) await setTracks(p);
      buttons(); localTile(); await updatePresence();
    } finally { busy = false; }
  });
  $('audioUnlock').onclick = () => {
    document.querySelectorAll('#videos video').forEach(v => v.play().catch(() => {}));
    $('audioUnlock').hidden = true;
  };
  return { config, join, leave, reset, sync, receive, current: () => room };
}
