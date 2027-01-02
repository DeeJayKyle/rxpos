// In-app voice calls between staff (WebRTC, audio goes directly between the two devices; the RxPOS cloud only passes
// the short call set-up messages). Calls to clients use the phone's own dialler (tel: links).
import { useEffect, useRef, useState } from 'react';
import { Phone, PhoneOff, PhoneIncoming, Mic, MicOff, MessageCircle, Wifi } from 'lucide-react';
import { useStore, uid, normalizePhone, put } from './store.tsx';
import { liveSend, liveUp, onLive } from './live.ts';
import { whatsappLink } from './cloud.ts';
import { playSound } from './notify.tsx';
import { notifyOS } from './badges.ts';
import { toast } from './feedback.tsx';
import { setupCallPush } from './callpush.ts';
import { freshCfg } from './session.ts';
import { callNote, callReport, newCallReport } from './callreport.ts';

/** Start a call to a colleague from anywhere: startCall({ id, name }) */
export const startCall = (peer: any) => window.dispatchEvent(new CustomEvent('rxpos-call', { detail: peer }));
/** Phone link for a client */
export const telLink = (phone: any) => 'tel:' + String(phone || '').replace(/[^\d+]/g, '');

/** "Call" button with a choice: in-app call (colleagues, over the internet), WhatsApp, or a normal phone call */
export function CallMenu({ person, label = 'Call', compact }: any) {
  const { syncCfg } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<any>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: any) => !ref.current?.contains(e.target) && setOpen(false);
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  const phone = person.phone || person.whatsapp || '';
  const wa = normalizePhone(person.whatsapp || person.phone || '');
  const inApp = !!(person.id && person.staff && syncCfg?.key?.startsWith('u.'));
  if (!inApp && !phone) return null;
  const stop = (e: any) => e.stopPropagation();
  return (
    <span className="call-menu" ref={ref} onClick={stop}>
      <button data-act="send" type="button" className={compact ? 'icon-btn sm' : 'btn sm ghost'} title={`Call ${person.name}`} onClick={() => setOpen((o) => !o)}><Phone size={14} />{!compact && label}</button>
      {open && (
        <span className="call-pop">
          {inApp && <button type="button" onClick={() => { setOpen(false); startCall({ id: person.id, name: person.name }); }}><Wifi size={15} /><span><b>In-app call</b><small>Free, over the internet</small></span></button>}
          {wa.length >= 12 && <a href={whatsappLink(wa, '')} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}><MessageCircle size={15} /><span><b>WhatsApp</b><small>Opens the chat; tap the call button</small></span></a>}
          {phone && <a href={telLink(phone)} onClick={() => setOpen(false)}><Phone size={15} /><span><b>Phone call</b><small>{phone}</small></span></a>}
        </span>
      )}
    </span>
  );
}

/** What a call can't do without: also kept in the cloud, for a line that looks open but is dead, and for a phone just waking */
const KEPT = new Set(['offer', 'answer', 'hangup', 'decline', 'busy']);
async function signal(cfg: any, body: any) {
  if (body && liveSend({ type: 'rtc', kind: body.type, to: body.to, callId: body.callId, data: body.data })) {
    lastSent.set(body.callId + ':' + body.type, body);
    callNote('sent ' + body.type + ' (live)');
    if (KEPT.has(body.type)) httpSignal(cfg, { ...body, copy: true }).catch(() => {});
    return { ok: true, live: true };
  }
  callNote('sent ' + body.type + ' (cloud)');
  return httpSignal(cfg, { ...body, device: cfg.deviceId });
}
const lastSent = new Map<any, any>(); // in case the other device isn't on the live line: resend over HTTP
async function httpSignal(cfg: any, body: any) {
  const r = await fetch(cfg.url + '/api/rtc', { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await freshCfg(cfg)).key }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Call service unavailable');
  return j;
}
const gathered = (pc: any) => new Promise((resolve: any) => {
  if (pc.iceGatheringState === 'complete') return resolve();
  const done = () => { if (pc.iceGatheringState === 'complete') { pc.removeEventListener('icegatheringstatechange', done); resolve(); } };
  pc.addEventListener('icegatheringstatechange', done);
  setTimeout(resolve, 700); // the first candidates go inside the offer; later ones (relay, mobile data) follow as 'ice' messages
});
/** Why a call didn't connect, in words staff can act on. relay: the cloud has a TURN relay (mobile data needs it) */
export function failReason({ relay, started }: any) {
  if (started) return 'The call dropped: the network went away. Call back, or use WhatsApp or a normal phone call.';
  if (relay === false) return 'The call could not connect. Phones on mobile data (MTN, Airtel) need the call relay, which is not set up on this RxPOS cloud yet. Use WhatsApp or a normal phone call for now.';
  return 'The call could not connect on this network. Try again on Wi-Fi, or use WhatsApp or a normal phone call.';
}
/** The microphone's own errors, in words staff can act on */
export const micReason = (err: any, doing: 'make' | 'answer') => (err?.name === 'NotAllowedError' ? `Allow the microphone to ${doing} calls (phone Settings → Apps → RxPOS → Permissions).`
  : err?.name === 'NotFoundError' ? 'This device has no microphone. Plug in a headset or use a phone.'
  : err?.name === 'NotReadableError' ? 'Another app is using the microphone. Close it and try again.'
  : err?.message || (doing === 'make' ? 'The call could not start.' : 'The call could not connect.'));
/** Call settings when the cloud gives none: enough for two devices on ordinary Wi-Fi */
const BASIC_ICE = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const ICE_KEY = 'rxpos-call-servers';
/** Still ringing or talking (a finished call may stay on screen with its reason; that is not "busy") */
const active = (c: any) => !!c && ['calling', 'ringing', 'connecting', 'live'].includes(c.status);
const fmtSecs = (secs: any) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

/** The call ended while it was being set up: nothing more to say */
class CallOver extends Error {}

export function CallManager() {
  const { syncCfg, user, db, update, branchId } = useStore();
  const [call, setCall] = useState<any>(null); // { id, peer, dir, status, muted, startedAt, offer }
  const [, tick] = useState(0);
  const pcRef = useRef<any>(null), streamRef = useRef<any>(null), audioRef = useRef<any>(null), sinceRef = useRef(0), callRef = useRef<any>(null), ringRef = useRef<any>(null), iceRef = useRef<any>(null), acceptRef = useRef(false);
  const pendingIce = useRef<any>([]), dropRef = useRef<any>(null), wakeRef = useRef<any>(null), noAnswerRef = useRef<any>(null), connectRef = useRef<any>(null);
  const lookRef = useRef<() => void>(() => {});
  const doneIds = useRef(new Set<any>()); // calls already over: a late copy of their ring (live line and HTTP both carry it) never rings again
  callRef.current = call;
  const can = !!(syncCfg?.url && syncCfg?.key?.startsWith('u.'));

  /** WhatsApp-style call line in the private chat ("Missed voice call", "Voice call · 2:31"); written once, by the caller */
  const logCall = (c: any, status: any) => {
    if (c.dir !== 'out' || !c.peer?.id || !['calling', 'connecting', 'live'].includes(c.status)) return;
    const secs = c.startedAt ? Math.round((Date.now() - c.startedAt) / 1000) : 0;
    const conv = 'dm:' + [user.id, c.peer.id].sort().join(':');
    update((d: any) => { put(d, 'messages', { id: 'call-' + c.id, date: new Date().toISOString(), fromId: user.id, fromName: user.name, conv, branchId, channel: 'team', call: { status: secs ? 'done' : status === 'ended' && c.status === 'connecting' ? 'failed' : status, secs } }); });
  };
  const cleanup = (status = 'ended', reason = '') => {
    clearInterval(ringRef.current); ringRef.current = null;
    clearTimeout(dropRef.current); clearTimeout(noAnswerRef.current); clearTimeout(connectRef.current);
    if (callRef.current) doneIds.current.add(callRef.current.id);
    pcRef.current?.close(); pcRef.current = null;
    streamRef.current?.getTracks().forEach((t: any) => t.stop()); streamRef.current = null;
    pendingIce.current = []; acceptRef.current = false;
    wakeRef.current?.release().catch(() => {}); wakeRef.current = null;
    if (callRef.current) {
      callNote('ended: ' + status + (reason ? ' · ' + reason : ''));
      logCall(callRef.current, status);
      callRef.current = { ...callRef.current, status, reason };
    }
    setCall((c: any) => (c ? { ...c, status, reason } : c));
    // a failed call stays on screen with the reason and the other ways to reach the person, until closed
    if (!reason) setTimeout(() => setCall((c: any) => (c && c.status === status ? null : c)), 1800);
  };
  /** The call could not connect, or dropped: tell the other side, then show why and offer WhatsApp / a phone call */
  const fail = (c: any) => {
    signal(syncCfg, { type: 'hangup', to: c.peer.id, callId: c.id }).catch(() => {});
    cleanup('failed', failReason({ relay: iceRef.current?.relay, started: !!callRef.current?.startedAt }));
  };
  const ice = async () => {
    if (iceRef.current && iceRef.current.at > Date.now() - 6 * 3600e3) return iceRef.current.servers;
    for (let n = 0; n < 3; n++) { // one bad answer from the network must not end the call
      try {
        const r = await fetch(syncCfg.url + '/api/rtc/config', { headers: { Authorization: 'Bearer ' + (await freshCfg(syncCfg)).key }, signal: AbortSignal.timeout(5000) });
        const j = await r.json().catch(() => ({}));
        callNote(`settings: ${r.status}${Array.isArray(j.iceServers) ? ', relay ' + (j.relay ? 'yes' : 'no') : ', not usable: ' + (j.error || r.headers.get('content-type') || 'empty')}`);
        if (r.ok && Array.isArray(j.iceServers)) {
          iceRef.current = { servers: j.iceServers, relay: j.relay, push: j.push, at: Date.now() };
          try { sessionStorage.setItem(ICE_KEY, JSON.stringify(iceRef.current)); } catch { /* full */ }
          return j.iceServers;
        }
      } catch (e: any) { callNote('settings: ' + (e.name || 'error')); }
      await new Promise((r) => setTimeout(r, 400 * (n + 1)));
    }
    // still none: the last good ones (a relay pass lasts a day), else enough for ordinary Wi-Fi; tried again next call
    let kept: any = null;
    try { kept = JSON.parse(sessionStorage.getItem(ICE_KEY) || 'null'); } catch { /* unreadable */ }
    callNote(kept ? 'settings: the last good ones' : 'settings: basic ones');
    return kept?.at > Date.now() - 20 * 3600e3 ? kept.servers : BASIC_ICE;
  };
  useEffect(() => { if (can) ice().catch(() => { iceRef.current = null; }); }, [can]); // eslint-disable-line react-hooks/exhaustive-deps
  const addIce = async (cand: any) => {
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription) { pendingIce.current.push(cand); return; }
    await pc.addIceCandidate(cand).catch(() => {});
  };
  const drainIce = async () => { const list = pendingIce.current; pendingIce.current = []; for (const c of list) await addIce(c); };
  const newPc = async (c: any) => {
    const servers = await ice();
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (callRef.current?.id !== c.id || !active(callRef.current)) { mic.getTracks().forEach((t: any) => t.stop()); throw new CallOver(); } // hung up meanwhile
    callNote('microphone on');
    const pc = new RTCPeerConnection({ iceServers: servers, bundlePolicy: 'max-bundle' });
    streamRef.current = mic;
    streamRef.current.getTracks().forEach((t: any) => pc.addTrack(t, streamRef.current));
    pc.ontrack = (e) => { if (audioRef.current) { audioRef.current.srcObject = e.streams[0]; audioRef.current.play().catch(() => {}); } };
    pc.onicecandidate = (e) => { if (e.candidate) callNote('route: ' + (e.candidate.type || '?') + ' ' + (e.candidate.protocol || '')); if (e.candidate && callRef.current?.id === c.id) signal(syncCfg, { type: 'ice', to: c.peer.id, callId: c.id, data: e.candidate.toJSON() }).catch(() => {}); };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (pcRef.current !== pc) return;
      callNote('sound path: ' + st);
      if (st === 'connected') {
        clearTimeout(dropRef.current); clearTimeout(connectRef.current);
        setCall((x: any) => (x ? { ...x, status: 'live', startedAt: x.startedAt || Date.now(), weak: false } : x));
        navigator.wakeLock?.request('screen').then((w) => { wakeRef.current = w; }).catch(() => {}); // keep the screen on during the call
      }
      // a moment of bad signal is normal on phones: wait, try a fresh route, and only give up after ~15 s
      if (st === 'disconnected' && callRef.current?.id === c.id) {
        setCall((x: any) => (x ? { ...x, weak: true } : x));
        clearTimeout(dropRef.current);
        dropRef.current = setTimeout(() => restart(c), 3000);
      }
      if (st === 'failed' && callRef.current?.id === c.id) {
        if (!c.restarted) return restart(c);
        fail(c);
      }
    };
    pcRef.current = pc;
    return pc;
  };
  /** New network path without hanging up (the caller makes a fresh offer) */
  const restart = async (c: any) => {
    const pc = pcRef.current;
    if (!pc || callRef.current?.id !== c.id || pc.connectionState === 'connected') return;
    c.restarted = true;
    dropRef.current = setTimeout(() => { if (pcRef.current === pc && pc.connectionState !== 'connected') fail(c); }, 12000);
    if (c.dir !== 'out') return;
    try {
      await pc.setLocalDescription(await pc.createOffer({ iceRestart: true }));
      await signal(syncCfg, { type: 'reoffer', to: c.peer.id, callId: c.id, data: pc.localDescription });
    } catch { /* the timer above ends it */ }
  };

  // outgoing
  useEffect(() => {
    const onStart = async (e: any) => {
      const peer = e.detail;
      if (!can) return toast('Calls need the internet and your own sign-in.', 'warn');
      if (active(callRef.current)) return toast('You are already on a call', 'warn');
      if (!navigator.mediaDevices?.getUserMedia) return toast('This device cannot make in-app calls', 'error');
      const c = { id: uid(), peer, dir: 'out', status: 'calling', muted: false };
      callRef.current = c; setCall(c);
      newCallReport(c.id, 'out', liveUp());
      // rings straight away: over the live line, and through the cloud, which also wakes the callee's phone by push
      // when their app is closed (the callee ignores the second copy)
      const rang = liveSend({ type: 'rtc', kind: 'ring', to: peer.id, callId: c.id });
      httpSignal(syncCfg, { copy: rang, type: 'ring', to: peer.id, callId: c.id }).then((j) => {
        if (callRef.current?.id === c.id) setCall((x: any) => (x?.id === c.id ? { ...x, pushed: !!j.push } : x));
      }).catch(() => {});
      try {
        const pc = await newPc(c);
        await pc.setLocalDescription(await pc.createOffer());
        await gathered(pc);
        if (callRef.current?.id !== c.id || !active(callRef.current)) return;
        await signal(syncCfg, { type: 'offer', to: peer.id, callId: c.id, data: pc.localDescription });
        if (callRef.current?.id !== c.id || callRef.current.status !== 'calling') return; // answered or over already
        playSound('ringback');
        ringRef.current = setInterval(() => playSound('ringback'), 3000);
        noAnswerRef.current = setTimeout(() => {
          const x = callRef.current;
          if (x?.id !== c.id || x.status !== 'calling') return;
          signal(syncCfg, { type: 'hangup', to: peer.id, callId: c.id }).catch(() => {});
          if (x.offline && !x.pushed) cleanup('no answer', `${peer.name} is not online in RxPOS (the app is closed or the phone has no internet), so the call did not reach them. Try WhatsApp or a normal phone call.`);
          else { toast(`${peer.name} didn't pick up`, 'info'); cleanup('no answer'); }
        }, 45000);
      } catch (err: any) {
        if (err instanceof CallOver || callRef.current?.id !== c.id) return;
        // the ring has gone out: without this the colleague answered a call that was already over and saw "Connecting…"
        signal(syncCfg, { type: 'hangup', to: peer.id, callId: c.id }).catch(() => {});
        cleanup('failed', micReason(err, 'make'));
      }
    };
    window.addEventListener('rxpos-call', onStart);
    return () => window.removeEventListener('rxpos-call', onStart);
  }, [can, syncCfg]); // eslint-disable-line react-hooks/exhaustive-deps

  // incoming call messages: instantly over the live line …
  useEffect(() => {
    if (!can) return;
    return onLive((m: any) => {
      if (m.type === 'rtc') onMessage({ type: m.kind, call_id: m.call_id, from_uid: m.from_uid, from_name: m.from_name, data: m.data, at: m.at });
      if (m.type === 'rtc-offline') { // that colleague isn't on the live line (app closed, older app or poor network): send by HTTP instead
        for (const [k, body] of lastSent) if (k.startsWith(m.call_id + ':')) { if (!KEPT.has(body.type)) httpSignal(syncCfg, body).catch(() => {}); lastSent.delete(k); } // the kept ones are there already
        setCall((x: any) => (x?.id === m.call_id && x.dir === 'out' && !x.offline ? { ...x, offline: true } : x));
      }
    });
  }, [can, syncCfg?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // … by polling while the live line is down, and with one look at once when the app opens, comes back on screen or
  // a call push arrives: a ring sent while this phone was asleep waits in the cloud for 2 minutes
  useEffect(() => {
    if (!can) return;
    let stop = false, t: any, busy = false;
    const fetchWaiting = async () => {
      if (busy) return; busy = true;
      try {
        const r = await fetch(`${syncCfg.url}/api/rtc?since=${sinceRef.current}`, { headers: { Authorization: 'Bearer ' + (await freshCfg(syncCfg)).key }, signal: AbortSignal.timeout?.(10000) }); // one that hangs must not stop the next look
        const j = await r.json();
        if (r.ok) { for (const m of j.messages) await onMessage(m); if (sinceRef.current || j.messages.length) sinceRef.current = j.last || sinceRef.current; } // an empty first look is asked again from the start: a ring may be stored a moment after it
      } catch {} finally { busy = false; }
    };
    const poll = async () => {
      // until a call has its sound path, the cloud is asked too: this line, or the other person's, may only look open
      const c = callRef.current, setting = active(c) && c.status !== 'live';
      if (!liveUp() || setting) await fetchWaiting();
      if (stop) return;
      t = setTimeout(poll, liveUp() ? (setting ? 1500 : 4000) : document.visibilityState !== 'hidden' ? (callRef.current ? 600 : 1500) : 8000);
    };
    const onShow = () => { if (document.visibilityState === 'visible') fetchWaiting(); };
    fetchWaiting().then(() => { if (!stop) t = setTimeout(poll, 1500); });
    document.addEventListener('visibilitychange', onShow);
    lookRef.current = fetchWaiting;
    setupCallPush(syncCfg, fetchWaiting).catch(() => {});
    return () => { stop = true; clearTimeout(t); document.removeEventListener('visibilitychange', onShow); };
  }, [can, syncCfg?.url, syncCfg?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const onMessage = async (m: any) => {
    const c = callRef.current;
    // 2027-01-02: about this call, but not from the person on it: meant for another of their devices (answering on one tells
    // the others to stop ringing). A phone that still had a line from an earlier sign-in ended its own call this way.
    if (c && c.id === m.call_id && m.from_uid && m.from_uid !== c.peer.id) return;
    if (m.type === 'ice') { if (c && c.id === m.call_id) await addIce(m.data); return; }
    if (m.type === 'offer' && c && c.id === m.call_id && c.dir === 'in') {
      // the connection details follow the ring a moment later
      const next = { ...c, offer: m.data };
      callRef.current = next; setCall(next);
      if (acceptRef.current) { acceptRef.current = false; answer(next); }
      return;
    }
    if (m.type === 'ring' || m.type === 'offer') {
      if (doneIds.current.has(m.call_id)) return;
      if (active(c) && c.id !== m.call_id && c.status === 'ringing' && c.peer.id === m.from_uid) { doneIds.current.add(c.id); clearTimeout(noAnswerRef.current); } // they hung up and call again: the new call takes its place
      else if (active(c)) return c.id === m.call_id ? undefined : signal(syncCfg, { type: 'busy', to: m.from_uid, callId: m.call_id }).catch(() => {});
      if (Date.now() - m.at > 40000) return;
      const name = m.from_name || db.users.find((u: any) => u.id === m.from_uid)?.name || 'Colleague';
      const next = { id: m.call_id, peer: { id: m.from_uid, name }, dir: 'in', status: 'ringing', offer: m.type === 'offer' ? m.data : null, muted: false };
      callRef.current = next; setCall(next);
      newCallReport(m.call_id, 'in', liveUp());
      playSound('ring');
      clearInterval(ringRef.current);
      ringRef.current = setInterval(() => playSound('ring'), 3000);
      notifyOS('Incoming call', `${name} is calling you on RxPOS`, { tag: 'call' });
      noAnswerRef.current = setTimeout(() => { if (callRef.current?.id === m.call_id && callRef.current.status === 'ringing') cleanup('missed'); }, 46000);
      return;
    }
    if (!c || c.id !== m.call_id || !active(c)) return;
    callNote('got ' + m.type);
    if (m.type === 'answer' && c.status === 'calling') { callRef.current = { ...c, status: 'connecting' }; clearInterval(ringRef.current); clearTimeout(noAnswerRef.current); setCall((x: any) => ({ ...x, status: 'connecting' })); watchConnect(c); await pcRef.current?.setRemoteDescription(m.data).catch(() => {}); await drainIce(); }
    if (m.type === 'reoffer' && pcRef.current) { // the caller found a new route after a network change
      const pc = pcRef.current;
      await pc.setRemoteDescription(m.data).catch(() => {});
      await pc.setLocalDescription(await pc.createAnswer());
      signal(syncCfg, { type: 'reanswer', to: c.peer.id, callId: c.id, data: pc.localDescription }).catch(() => {});
    }
    if (m.type === 'reanswer') await pcRef.current?.setRemoteDescription(m.data).catch(() => {});
    if (m.type === 'decline' || m.type === 'busy') { toast(m.type === 'busy' ? `${c.peer.name} is on another call` : `${c.peer.name} can't talk right now`, 'info'); cleanup(m.type === 'busy' ? 'busy' : 'declined'); }
    if (m.type === 'hangup') cleanup(c.status === 'ringing' ? 'missed' : 'ended');
  };

  /** Answered but no sound path after 25 s (a blocked network, or no relay on mobile data): stop and say why */
  const watchConnect = (c: any) => {
    clearTimeout(connectRef.current);
    connectRef.current = setTimeout(() => {
      const x = callRef.current;
      if (x?.id === c.id && x.status === 'connecting' && pcRef.current?.connectionState !== 'connected') fail(x);
    }, 25000);
  };
  const accept = () => {
    const c = callRef.current;
    clearInterval(ringRef.current); clearTimeout(noAnswerRef.current);
    const next = { ...c, status: 'connecting' };
    callRef.current = next; setCall(next);
    watchConnect(next);
    callNote('answered');
    if (!c.offer) { acceptRef.current = true; lookRef.current(); return; } // answered before the details arrived: connect as soon as they do
    answer(next);
  };
  const answer = async (c: any) => {
    try {
      const pc = await newPc(c);
      await pc.setRemoteDescription(c.offer);
      await drainIce();
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      await signal(syncCfg, { type: 'answer', to: c.peer.id, callId: c.id, data: pc.localDescription });
    } catch (err: any) {
      if (err instanceof CallOver || callRef.current?.id !== c.id) return;
      signal(syncCfg, { type: 'hangup', to: c.peer.id, callId: c.id }).catch(() => {});
      cleanup('failed', micReason(err, 'answer'));
    }
  };
  const decline = () => { const c = callRef.current; signal(syncCfg, { type: 'decline', to: c.peer.id, callId: c.id }).catch(() => {}); cleanup('declined'); };
  const hangup = () => { const c = callRef.current; if (c) signal(syncCfg, { type: 'hangup', to: c.peer.id, callId: c.id }).catch(() => {}); cleanup(); };
  const mute = () => { const on = !call.muted; streamRef.current?.getAudioTracks().forEach((t: any) => { t.enabled = !on; }); setCall({ ...call, muted: on }); };
  useEffect(() => { if (call?.status !== 'live') return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [call?.status]);

  const secs = call?.startedAt ? Math.floor((Date.now() - call.startedAt) / 1000) : 0;
  const label = call && ({ calling: 'Ringing…', ringing: 'Incoming call', connecting: 'Connecting…', live: call.weak ? 'Reconnecting…' : fmtSecs(secs), ended: secs ? `Call ended · ${fmtSecs(secs)}` : 'Call ended', declined: 'Busy right now', busy: 'On another call', 'no answer': 'No answer', missed: 'Missed call', failed: 'Call failed' }[call.status as 'calling'] || call.status);
  const peerRec = call ? db.users?.find((u: any) => u.id === call.peer.id) : null;
  const peerPhone = peerRec?.phone || peerRec?.whatsapp || '';
  const peerWa = normalizePhone(peerRec?.whatsapp || peerRec?.phone || '');
  const close = () => setCall(null);
  const initials = call?.peer.name.split(/\s+/).map((w: any) => w[0]).slice(0, 2).join('').toUpperCase();
  // one <audio> element for the whole life of the app, so the voice never cuts when the screen changes
  return (
    <>
      <audio ref={audioRef} autoPlay playsInline />
      {call && (
        <div className={'call-screen ' + call.status}>
          <div className="call-card">
            <span className={'call-avatar' + (['ringing', 'calling'].includes(call.status) ? ' pulse' : '')}>{initials}</span>
            <strong>{call.peer.name}</strong>
            <span className="muted call-status">{call.dir === 'in' && call.status === 'ringing' ? <><PhoneIncoming size={14} /> {label}</> : label}</span>
            {call.status === 'live' && <span className="call-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>}
            {call.status === 'calling' && call.offline && !call.pushed && <span className="muted call-hint">{call.peer.name} is not online in RxPOS right now: the call reaches them only if they open the app.</span>}
            {call.reason && (
              <div className="call-reason" role="alert">
                <span>{call.reason}</span>
                <div className="row gap call-fallback">
                  {peerWa.length >= 12 && <a data-act="send" className="btn sm" href={whatsappLink(peerWa, '')} target="_blank" rel="noreferrer" onClick={close}><MessageCircle size={15} /> WhatsApp</a>}
                  {peerPhone && <a data-act="send" className="btn sm" href={telLink(peerPhone)} onClick={close}><Phone size={15} /> Phone call</a>}
                  <button data-act="plain" type="button" className="btn sm ghost" onClick={() => navigator.clipboard?.writeText(callReport()).then(() => toast('Call report copied. Paste it in a message to your RxPOS provider.'), () => toast('The report could not be copied here', 'warn'))}>Copy report</button>
                  <button data-act="plain" type="button" className="btn sm ghost" onClick={close}>Close</button>
                </div>
              </div>
            )}
            <div className="row gap call-actions">
              {call.status === 'ringing' && call.dir === 'in' ? (
                <><button className="call-btn end" onClick={decline} aria-label="Decline"><PhoneOff size={22} /></button><button className="call-btn accept" onClick={accept} aria-label="Answer"><Phone size={22} /></button></>
              ) : ['calling', 'connecting', 'live'].includes(call.status) ? (
                <><button className={'call-btn' + (call.muted ? ' on' : '')} onClick={mute} aria-label={call.muted ? 'Unmute' : 'Mute'}>{call.muted ? <MicOff size={20} /> : <Mic size={20} />}</button><button className="call-btn end" onClick={hangup} aria-label="Hang up"><PhoneOff size={22} /></button></>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
