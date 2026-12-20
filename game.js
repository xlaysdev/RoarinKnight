/* CINDER REGENT — an original bullet-hell boss fight.
   All art is drawn in code, all audio is synthesized at runtime. No external assets.
   Logic runs at a fixed 30 Hz; tuning constants are in TUNE. */
(() => {
'use strict';

const W = 640, H = 480, TAU = Math.PI * 2;
const TUNE = {
  playerHP: 100, bossHP: 700, soulSpeed: 3.4, slowFactor: 0.5, iframes: 36,
  bulletDmg: 10, beamDmg: 16, mendHeal: 35, mendCharges: 3,
  burstCost: 50, burstDmg: 150, grazeFocus: 1.4, strikeMin: 40, strikeMax: 120,
};
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------------- settings ---------------- */
const settings = { music: 0.5, sfx: 0.7, touch: 'auto', shake: true };
try { Object.assign(settings, JSON.parse(localStorage.getItem('cinder_settings') || '{}')); } catch (e) { /* storage blocked */ }
function saveSettings() { try { localStorage.setItem('cinder_settings', JSON.stringify(settings)); } catch (e) { /* ignore */ } }

/* ---------------- audio (all synthesized) ---------------- */
const Aud = {
  ctx: null, music: null, sfx: null, noise: null, lastGraze: 0,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.music = this.ctx.createGain(); this.sfx = this.ctx.createGain();
    this.music.connect(this.ctx.destination); this.sfx.connect(this.ctx.destination);
    const len = this.ctx.sampleRate; const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf; this.apply();
  },
  apply() { if (!this.ctx) return; this.music.gain.value = settings.music * 0.3; this.sfx.gain.value = settings.sfx * 0.5; },
  tone(f, dur, type = 'square', vol = 0.3, slideTo = 0, when = 0, dest = null) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.sfx); o.start(t); o.stop(t + dur + 0.02);
  },
  hiss(dur, vol = 0.3, hp = 2000, when = 0, dest = null) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when, s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    s.buffer = this.noise; f.type = 'highpass'; f.frequency.value = hp;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || this.sfx); s.start(t); s.stop(t + dur + 0.02);
  },
  play(n) {
    if (!this.ctx) return;
    switch (n) {
      case 'move': this.tone(520, 0.04, 'square', 0.15); break;
      case 'ok': this.tone(660, 0.05, 'square', 0.2); this.tone(990, 0.08, 'square', 0.2, 0, 0.05); break;
      case 'back': this.tone(400, 0.07, 'square', 0.18, 260); break;
      case 'hurt': this.hiss(0.25, 0.5, 600); this.tone(220, 0.25, 'sawtooth', 0.3, 50); break;
      case 'graze': { const now = performance.now(); if (now - this.lastGraze > 70) { this.lastGraze = now; this.tone(1800, 0.04, 'sine', 0.12); } break; }
      case 'hit': this.hiss(0.2, 0.5, 800); this.tone(140, 0.2, 'square', 0.35, 50); break;
      case 'crit': this.hiss(0.3, 0.6, 500); this.tone(180, 0.3, 'sawtooth', 0.35, 40); this.tone(1200, 0.2, 'triangle', 0.25, 2400, 0.05); break;
      case 'warn': this.tone(760, 0.05, 'triangle', 0.14); break;
      case 'beam': this.hiss(0.18, 0.35, 1500); this.tone(1400, 0.15, 'sawtooth', 0.18, 300); break;
      case 'heal': [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.12, 'triangle', 0.25, 0, i * 0.07)); break;
      case 'win': [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.25, 0, i * 0.12)); break;
      case 'lose': [440, 370, 311, 220].forEach((f, i) => this.tone(f, 0.4, 'sawtooth', 0.25, f * 0.8, i * 0.2)); break;
      case 'type': this.tone(300 + Math.random() * 40, 0.025, 'square', 0.06); break;
      default: break;
    }
  },
};

/* procedural music: D minor, two moods */
const Mus = {
  timer: null, step: 0, next: 0, mode: 'title',
  start(mode) { this.mode = mode; if (!Aud.ctx || this.timer) return; this.next = Aud.ctx.currentTime + 0.06; this.step = 0; this.timer = setInterval(() => this.pump(), 60); },
  setMode(m) { this.mode = m; this.step = 0; },
  pump() {
    const c = Aud.ctx; if (!c) return;
    while (this.next < c.currentTime + 0.25) {
      this.playStep(this.step, this.next - c.currentTime);
      const bpm = this.mode === 'fight' ? 146 : 92;
      this.next += 60 / bpm / 4; this.step = (this.step + 1) % 64;
    }
  },
  playStep(s, when) {
    const roots = [73.42, 58.27, 87.31, 65.41], r = roots[(s >> 4) & 3], d = Aud.music, fight = this.mode === 'fight';
    const semis = [0, 3, 7, 12, 15, 19], at = (i) => r * 4 * Math.pow(2, semis[i] / 12);
    if (fight) {
      if (s % 4 === 0) Aud.tone(125, 0.12, 'sine', 0.9, 40, when, d);
      if (s % 2 === 0) Aud.tone(r, 0.16, 'square', 0.35, 0, when, d);
      if (s % 4 === 2) Aud.hiss(0.05, 0.25, 6000, when, d);
      const pat = [0, 2, 1, 3, 2, 4, 3, 5]; Aud.tone(at(pat[s % 8]), 0.11, 'triangle', 0.3, 0, when, d);
      if ((s & 15) === 0) Aud.tone(r * 2, 0.9, 'sawtooth', 0.1, 0, when, d);
    } else {
      if (s % 8 === 0) Aud.tone(r, 0.7, 'triangle', 0.5, 0, when, d);
      if (s % 2 === 0) Aud.tone(at((s >> 1) % 4), 0.35, 'sine', 0.22, 0, when, d);
      if (s % 16 === 0) { Aud.tone(r * 2, 1.4, 'sawtooth', 0.06, 0, when, d); Aud.tone(r * 2 * 1.189, 1.4, 'sawtooth', 0.05, 0, when, d); }
    }
  },
};

/* ---------------- input ---------------- */
const held = { l: 0, r: 0, u: 0, d: 0, slow: 0 };
const keysDown = new Set();
let pend = new Set(), P = new Set();
const stick = { x: 0, y: 0, dirs: new Set() };
const KM = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd' };
const OK = new Set(['KeyZ', 'Enter', 'Space']), CANCEL = new Set(['KeyX', 'Escape', 'Backspace']), SLOW = new Set(['ShiftLeft', 'ShiftRight', 'KeyX']);
function recomputeHeld() {
  held.l = held.r = held.u = held.d = held.slow = 0;
  for (const k of keysDown) { if (KM[k]) held[KM[k]] = 1; if (SLOW.has(k)) held.slow = 1; }
}
window.addEventListener('keydown', (e) => {
  const k = e.code;
  if (KM[k] || OK.has(k) || CANCEL.has(k) || SLOW.has(k)) e.preventDefault();
  if (S.mode === 'boot') { startFromBoot(); return; }
  keysDown.add(k); recomputeHeld();
  if (e.repeat) return;
  if (KM[k]) pend.add(KM[k]);
  if (OK.has(k)) pend.add('ok');
  if (CANCEL.has(k)) pend.add('cancel');
});
window.addEventListener('keyup', (e) => { keysDown.delete(e.code); recomputeHeld(); });
window.addEventListener('blur', () => { keysDown.clear(); recomputeHeld(); stick.x = stick.y = 0; });

const touchEl = document.getElementById('touch'), stickEl = document.getElementById('stick'), knobEl = document.getElementById('knob');
const bOk = document.getElementById('bOk'), bCancel = document.getElementById('bCancel');
function updateTouchVisibility() {
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  touchEl.hidden = !(settings.touch === 'on' || (settings.touch === 'auto' && coarse));
}
let stickId = null;
function stickMove(e) {
  const r = stickEl.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, R = r.width / 2;
  let dx = (e.clientX - cx) / R, dy = (e.clientY - cy) / R; const m = Math.hypot(dx, dy);
  if (m > 1) { dx /= m; dy /= m; }
  stick.x = Math.abs(dx) < 0.15 ? 0 : dx; stick.y = Math.abs(dy) < 0.15 ? 0 : dy;
  knobEl.style.transform = `translate(${dx * R * 0.6}px,${dy * R * 0.6}px)`;
}
stickEl.addEventListener('pointerdown', (e) => { e.preventDefault(); if (S.mode === 'boot') { startFromBoot(); return; } stickId = e.pointerId; stickEl.setPointerCapture(e.pointerId); stickMove(e); });
stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) stickMove(e); });
const stickEnd = (e) => { if (e.pointerId !== stickId) return; stickId = null; stick.x = stick.y = 0; knobEl.style.transform = ''; };
stickEl.addEventListener('pointerup', stickEnd); stickEl.addEventListener('pointercancel', stickEnd);
bOk.addEventListener('pointerdown', (e) => { e.preventDefault(); if (S.mode === 'boot') { startFromBoot(); return; } pend.add('ok'); bOk.classList.add('on'); });
bOk.addEventListener('pointerup', () => bOk.classList.remove('on')); bOk.addEventListener('pointercancel', () => bOk.classList.remove('on'));
bCancel.addEventListener('pointerdown', (e) => { e.preventDefault(); pend.add('cancel'); held.slow = 1; bCancel.classList.add('on'); });
const cancelUp = () => { bCancel.classList.remove('on'); recomputeHeld(); };
bCancel.addEventListener('pointerup', cancelUp); bCancel.addEventListener('pointercancel', cancelUp);

let hits = [];
cv.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (S.mode === 'boot') { startFromBoot(); return; }
  Aud.init();
  const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * H / r.height;
  for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) { h.fn(); return; } }
  pend.add('ok');
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
const hit = (x, y, w, h, fn) => hits.push({ x, y, w, h, fn });

/* ---------------- state ---------------- */
const S = { mode: 'boot', sel: 0, t: 0, shake: 0, flash: 0 };
let F = null;
const dust = Array.from({ length: 50 }, () => ({ x: rnd(0, W), y: rnd(0, H), v: rnd(0.2, 0.8), s: rnd(1, 2.4), p: rnd(0, TAU) }));

function startFromBoot() { Aud.init(); Aud.apply(); Mus.start('title'); S.mode = 'title'; S.sel = 0; Aud.play('ok'); }
function toTitle() { S.mode = 'title'; S.sel = 0; F = null; Mus.setMode('title'); }
function shake(n) { if (settings.shake) S.shake = Math.max(S.shake, n); }

/* ---------------- drawing helpers ---------------- */
function text(str, x, y, size = 20, col = '#fff', align = 'left', glow = 0) {
  ctx.font = `bold ${size}px "Courier New", Courier, monospace`; ctx.textAlign = align; ctx.textBaseline = 'top';
  if (glow) { ctx.shadowColor = col; ctx.shadowBlur = glow; }
  ctx.fillStyle = col; ctx.fillText(str, x, y); ctx.shadowBlur = 0;
}
function wrap(str, maxW, size) {
  ctx.font = `bold ${size}px "Courier New", Courier, monospace`;
  const words = str.split(' '), lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}
function panel(x, y, w, h) { ctx.fillStyle = '#05030a'; ctx.fillRect(x, y, w, h); ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = 3; ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3); }
function soulShape(x, y, s, col) {
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = col; ctx.shadowColor = '#ff8a2a'; ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.moveTo(0, -s * 1.5); ctx.quadraticCurveTo(s * 1.1, -s * 0.2, 0, s * 1.2); ctx.quadraticCurveTo(-s * 1.1, -s * 0.2, 0, -s * 1.5); ctx.fill();
  ctx.restore();
}
function background(t) {
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0b0510'); g.addColorStop(0.6, '#180a14'); g.addColorStop(1, '#050205');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const hue = F ? 18 + Math.sin(F.turn * 0.9) * 14 : 22;
  ctx.strokeStyle = `hsla(${hue},90%,50%,0.12)`; ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(320, 120, 90 + i * 55 + Math.sin(t * 0.02 + i) * 6, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke(); }
  ctx.fillStyle = 'rgba(255,150,70,0.5)';
  for (const d of dust) { d.y -= d.v; d.x += Math.sin(t * 0.02 + d.p) * 0.3; if (d.y < -4) { d.y = H + 4; d.x = rnd(0, W); } ctx.globalAlpha = 0.25 + 0.25 * Math.sin(t * 0.05 + d.p); ctx.fillRect(d.x, d.y, d.s, d.s); }
  ctx.globalAlpha = 1;
}
function drawBoss(b, t) {
  const bob = Math.sin(t * 0.07) * 5, x = b.x, y = b.y + bob;
  ctx.save(); ctx.translate(x, y);
  if (b.dead > 0) ctx.globalAlpha = Math.max(0, 1 - b.dead / 90);
  const g = ctx.createRadialGradient(0, 10, 10, 0, 10, 130);
  g.addColorStop(0, `rgba(255,110,30,${0.22 + 0.1 * Math.sin(t * 0.1) + b.charge * 0.25})`); g.addColorStop(1, 'rgba(255,110,30,0)');
  ctx.fillStyle = g; ctx.fillRect(-140, -120, 280, 280);
  for (let i = 0; i < 3; i++) { // orbiting blades
    const a = t * 0.03 + i * (TAU / 3), bx = Math.cos(a) * 92, by = Math.sin(a) * 24 + 16;
    ctx.save(); ctx.translate(bx, by); ctx.rotate(a * 0.6 + Math.PI / 2); ctx.fillStyle = '#c9b8cf'; ctx.strokeStyle = '#ff9a40'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(5, 6); ctx.lineTo(0, 12); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  const flash = b.flash > 0 && (b.flash % 4) < 2;
  ctx.fillStyle = flash ? '#fff' : '#1d1020'; ctx.strokeStyle = flash ? '#fff' : '#5b2a3a'; ctx.lineWidth = 2;
  ctx.beginPath(); // robe
  ctx.moveTo(-14, -52); ctx.lineTo(0, -70); ctx.lineTo(14, -52); ctx.lineTo(24, -18); ctx.lineTo(54, 66); ctx.lineTo(24, 58 + Math.sin(t * 0.1) * 3); ctx.lineTo(0, 68); ctx.lineTo(-24, 58 + Math.sin(t * 0.1 + 1) * 3); ctx.lineTo(-54, 66); ctx.lineTo(-24, -18); ctx.closePath(); ctx.fill(); ctx.stroke();
  const arm = b.charge * 26; // sleeves raise while charging
  ctx.beginPath(); ctx.moveTo(-24, -10); ctx.lineTo(-52, 14 - arm); ctx.lineTo(-44, 24 - arm); ctx.lineTo(-18, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(24, -10); ctx.lineTo(52, 14 - arm); ctx.lineTo(44, 24 - arm); ctx.lineTo(18, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#040106'; ctx.beginPath(); ctx.ellipse(0, -36, 11, 15, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ffb347'; ctx.shadowColor = '#ff7a20'; ctx.shadowBlur = 8; ctx.fillRect(-7, -39, 5, 3); ctx.fillRect(2, -39, 5, 3); ctx.shadowBlur = 0;
  ctx.fillStyle = '#ff8a2a'; // ember crown
  for (let i = -2; i <= 2; i++) { const h = 12 + (2 - Math.abs(i)) * 5 + Math.sin(t * 0.2 + i) * 3; ctx.beginPath(); ctx.moveTo(i * 8 - 4, -64); ctx.lineTo(i * 8, -64 - h); ctx.lineTo(i * 8 + 4, -64); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}
function drawBullet(b) {
  const a = b.safe && b.age < b.safe ? 0.35 : 1; ctx.globalAlpha = a;
  if (b.kind === 'ember' || b.kind === 'ash') {
    ctx.fillStyle = b.kind === 'ash' ? '#b9a9b4' : '#ff6a1a'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
    ctx.fillStyle = b.kind === 'ash' ? '#fff' : '#ffe08a'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.5, 0, TAU); ctx.fill();
  } else if (b.kind === 'petal') {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(Math.atan2(b.vy, b.vx)); ctx.fillStyle = '#ff4f7a'; ctx.strokeStyle = '#ffd0dc'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(0, 5); ctx.lineTo(-7, 0); ctx.lineTo(0, -5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  } else { // orb
    ctx.fillStyle = '#6b3fd1'; ctx.strokeStyle = '#d9c7ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill(); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
function drawBeam(m) {
  const fire = m.t >= m.warn && m.t < m.warn + m.fireT;
  ctx.save(); ctx.lineCap = 'round';
  if (!fire && m.t < m.warn) {
    ctx.strokeStyle = `rgba(255,90,40,${0.35 + 0.35 * Math.sin(m.t * 0.9)})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(m.x1, m.y1); ctx.lineTo(m.x2, m.y2); ctx.stroke();
  } else if (fire) {
    ctx.shadowColor = '#ff6a1a'; ctx.shadowBlur = 18; ctx.strokeStyle = '#ff7a2a'; ctx.lineWidth = m.w; ctx.beginPath(); ctx.moveTo(m.x1, m.y1); ctx.lineTo(m.x2, m.y2); ctx.stroke();
    ctx.shadowBlur = 0; ctx.strokeStyle = '#fff3d0'; ctx.lineWidth = m.w * 0.45; ctx.beginPath(); ctx.moveTo(m.x1, m.y1); ctx.lineTo(m.x2, m.y2); ctx.stroke();
  }
  ctx.restore();
}
function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy; let t = l2 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0; t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

/* ---------------- attacks (original patterns) ---------------- */
function addB(o) { const b = Object.assign({ vx: 0, vy: 0, r: 6, kind: 'ember', age: 0, dmg: TUNE.bulletDmg, grazed: false }, o); if (b.upd) b.upd(b, true); F.bullets.push(b); return b; }
function addBeam(x1, y1, x2, y2, warn = 28, fireT = 9, w = 24) { F.beams.push({ x1, y1, x2, y2, warn, fireT, w, t: 0, warned: false, fired: false }); }
function polarUpd(b, init) {
  if (!init) { b.rad += b.vr || 0; b.ang += b.va || 0; }
  b.x = b.cx + Math.cos(b.ang) * b.rad; b.y = b.cy + Math.sin(b.ang) * b.rad; if (b.rad < 4) b.dead = true;
}
const boxC = () => ({ x: F.box.x + F.box.w / 2, y: F.box.y + F.box.h / 2 });
function aimed(x, y, sp, kind = 'petal') { const a = Math.atan2(F.soul.y - y, F.soul.x - x); addB({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 5, kind }); }

const ATK = {
  rain: { name: 'EMBER RAIN', dur: 240, init(a) { a.g = F.box.x + F.box.w / 2; },
    tick(a, t) {
      const B = F.box, vy = 2.5 + F.turn * 0.07;
      if (t % 18 === 0) { a.g = clamp(a.g + rnd(-70, 70), B.x + 34, B.x + B.w - 34); for (let x = B.x + 8; x < B.x + B.w; x += 22) if (Math.abs(x - a.g) > 30) addB({ x, y: B.y - 12, vy, r: 6 }); }
      if (t % 16 === 8) { const x = rnd(B.x, B.x + B.w); if (Math.abs(x - F.soul.x) > 30) addB({ x, y: B.y - 12, vx: rnd(-0.4, 0.4), vy: rnd(2, 3.2), r: 5 }); }
    } },
  ring: { name: 'CINDER RING', dur: 270, init(a) { a.dir = Math.random() < 0.5 ? 1 : -1; },
    tick(a, t) {
      if (t % 52 === 0) { const c = boxC(), n = 22, gap = Math.floor(rnd(0, n)); for (let i = 0; i < n; i++) { if ((i - gap + n) % n < 4) continue; addB({ cx: c.x, cy: c.y, ang: i / n * TAU, rad: 200, vr: -2.3, va: 0.006 * a.dir, r: 6, kind: 'orb', upd: polarUpd }); } Aud.play('warn'); }
    } },
  blades: { name: 'ASH BLADES', dur: 300,
    tick(a, t) {
      const B = F.box;
      if (t >= 20 && t % 56 === 20) for (let i = 0; i < 2; i++) { if (Math.random() < 0.5) { const y = rnd(B.y + 14, B.y + B.h - 14); addBeam(B.x - 40, y, B.x + B.w + 40, y); } else { const x = rnd(B.x + 14, B.x + B.w - 14); addBeam(x, B.y - 40, x, B.y + B.h + 40); } }
      if (t % 20 === 0) addB({ x: rnd(B.x, B.x + B.w), y: B.y - 10, vy: 1.6, r: 5, kind: 'ash' });
    } },
  spiral: { name: 'SPIRAL BLOOM', dur: 280,
    tick(a, t) {
      if (t % 3 === 0) for (let arm = 0; arm < 2; arm++) { const ang = t * 0.11 + arm * Math.PI; addB({ x: 320, y: 150, vx: Math.cos(ang) * 2.3, vy: Math.sin(ang) * 2.3, r: 5, kind: 'petal' }); }
      if (t > 100 && t % 50 === 0) aimed(320, 150, 2.1);
    } },
  wheel: { name: 'EMBER WHEEL', dur: 300, init(a) { a.dir = Math.random() < 0.5 ? 1 : -1; },
    tick(a, t) {
      const c = boxC();
      if (t === 10) for (let arm = 0; arm < 2; arm++) for (let k = 0; k < 4; k++) addB({ cx: c.x, cy: c.y, ang: arm * Math.PI, rad: 34 + k * 34, va: 0.021 * a.dir, r: 7, kind: 'orb', safe: 14, upd: polarUpd });
      if (t > 60 && t % 40 === 0) aimed(F.box.x + (Math.random() < 0.5 ? 0 : F.box.w), F.box.y - 10, 2);
    } },
  storm: { name: 'CINDER STORM', dur: 300, init(a) { a.r = {}; a.q = {}; ATK.rain.init(a.r); ATK.ring.init(a.q); },
    tick(a, t) { if (t < 140) ATK.rain.tick(a.r, t); else ATK.ring.tick(a.q, t - 140); } },
};
const ORDER = ['rain', 'ring', 'blades', 'spiral', 'wheel'];
const FLAVOR = ['The Regent\'s embers flare.', 'Ash drifts across the arena.', 'The Regent studies your flame.', 'The air tastes of smoke.', 'The Regent\'s blades hum.'];

/* ---------------- fight ---------------- */
function startFight() {
  S.mode = 'fight'; Mus.setMode('fight');
  F = { boss: { hp: TUNE.bossHP, max: TUNE.bossHP, flash: 0, x: 320, y: 132, charge: 0, dead: 0 }, hp: TUNE.playerHP, focus: 0, mends: TUNE.mendCharges, turn: 0, phase: 'text', t: 0,
    msg: '', shown: 0, next: null, cmd: 0, box: { x: 210, y: 210, w: 220, h: 150 }, boxA: 0, bullets: [], beams: [], parts: [], soul: { x: 320, y: 285, inv: 0 },
    atk: null, meter: null, nums: [], label: 0, end: null, lose: 0, pendingDmg: 0 };
  say('The Cinder Regent rises from the ash.', toMenu);
}
function say(msg, next) { F.phase = 'text'; F.msg = msg; F.shown = 0; F.next = next; }
function toMenu() { F.phase = 'menu'; F.boss.charge = 0; }
function spawnParts(x, y, n, col, sp = 3) { for (let i = 0; i < n; i++) { const a = rnd(0, TAU), v = rnd(0.5, sp); F.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rnd(18, 40), max: 40, col, s: rnd(2, 4) }); } }
function dealBoss(dmg, crit) {
  const b = F.boss; b.hp = Math.max(0, b.hp - dmg); b.flash = 18; shake(crit ? 9 : 5); Aud.play(crit ? 'crit' : 'hit');
  F.nums.push({ x: b.x + rnd(-20, 20), y: b.y - 40, t: 0, v: String(dmg), col: crit ? '#ffe060' : '#fff' }); spawnParts(b.x, b.y, 20, '#ff9a40');
}
function afterPlayerAction(msg) {
  if (F.boss.hp <= 0) { F.phase = 'dying'; F.lose = 0; Aud.play('win'); return; }
  say(msg, startAttack);
}
function doCommand(i) {
  if (F.phase !== 'menu') return;
  F.cmd = i;
  if (i === 0) { F.phase = 'strike'; F.meter = { x: 0, dir: 1, sp: 7, passes: 0, stop: 0, res: null }; Aud.play('ok'); }
  else if (i === 1) {
    if (F.focus < TUNE.burstCost) { Aud.play('back'); say('Not enough FOCUS. Graze bullets to build it.', toMenu); return; }
    F.focus -= TUNE.burstCost; Aud.play('ok'); dealBoss(TUNE.burstDmg, true); afterPlayerAction('Your flame bursts for ' + TUNE.burstDmg + '!');
  } else {
    if (F.mends <= 0) { Aud.play('back'); say('No MENDs left.', toMenu); return; }
    if (F.hp >= TUNE.playerHP) { Aud.play('back'); say('You are already at full strength.', toMenu); return; }
    F.mends--; const h = Math.min(TUNE.mendHeal, TUNE.playerHP - F.hp); F.hp += h; Aud.play('heal'); spawnParts(320, 285, 14, '#7dff9a', 2);
    afterPlayerAction('You mend yourself. +' + h + ' HP.');
  }
}
function startAttack() {
  const lowStorm = F.boss.hp < F.boss.max * 0.35 && F.turn % 3 === 2;
  const key = lowStorm ? 'storm' : ORDER[F.turn % ORDER.length];
  launchAttack(key);
}
function launchAttack(key) {
  F.phase = 'attack'; F.atk = { key, def: ATK[key], t: 0, s: {} }; F.bullets = []; F.beams = []; F.soul.x = F.box.x + F.box.w / 2; F.soul.y = F.box.y + F.box.h / 2; F.soul.inv = 20;
  F.label = 60; F.boss.charge = 1; if (F.atk.def.init) F.atk.def.init(F.atk.s);
}
function hurt(d) {
  const s = F.soul; if (s.inv > 0 || F.phase !== 'attack') return;
  F.hp = Math.max(0, F.hp - d); s.inv = TUNE.iframes; shake(6); Aud.play('hurt'); spawnParts(s.x, s.y, 10, '#ff5a3a', 3);
  F.nums.push({ x: s.x, y: s.y - 14, t: 0, v: String(d), col: '#ff6a5a' });
  if (F.hp <= 0) { F.phase = 'losing'; F.lose = 0; F.bullets = []; F.beams = []; Aud.play('lose'); spawnParts(s.x, s.y, 30, '#ffb060', 4); }
}
function endAttack() {
  F.bullets = []; F.beams = []; F.turn++; F.boss.charge = 0;
  say(FLAVOR[F.turn % FLAVOR.length], toMenu);
}
function setEnd(title, items) { F.phase = 'end'; F.end = { title, items, sel: 0 }; }

function updateFight() {
  F.t++;
  const b = F.boss; if (b.flash > 0) b.flash--;
  for (const n of F.nums) n.t++; F.nums = F.nums.filter((n) => n.t < 40);
  for (const p of F.parts) { p.x += p.vx; p.y += p.vy; p.vy += 0.04; p.life--; } F.parts = F.parts.filter((p) => p.life > 0);
  F.boxA = clamp(F.boxA + (F.phase === 'attack' ? 0.12 : -0.15), 0, 1);
  const ph = F.phase;
  if (ph === 'text') {
    if (F.shown < F.msg.length) { F.shown += 2; if (F.t % 2 === 0) Aud.play('type'); if (P.has('ok') || P.has('cancel')) F.shown = F.msg.length; }
    else if (P.has('ok')) { Aud.play('ok'); const n = F.next; F.next = null; if (n) n(); }
  } else if (ph === 'menu') {
    if (P.has('l') || P.has('u')) { F.cmd = (F.cmd + 2) % 3; Aud.play('move'); }
    if (P.has('r') || P.has('d')) { F.cmd = (F.cmd + 1) % 3; Aud.play('move'); }
    if (P.has('ok')) doCommand(F.cmd);
  } else if (ph === 'strike') {
    const m = F.meter;
    if (m.res === null) {
      m.x += m.dir * m.sp; if (m.x >= 130) { m.x = 130; m.dir = -1; m.passes++; } if (m.x <= -130) { m.x = -130; m.dir = 1; m.passes++; }
      if (P.has('ok') || m.passes >= 3) {
        const off = Math.abs(m.x), acc = clamp(1 - off / 130, 0, 1), crit = off <= 8;
        m.res = m.passes >= 3 ? { dmg: 0, crit: false } : { dmg: Math.round(TUNE.strikeMin + (TUNE.strikeMax - TUNE.strikeMin) * acc * acc) * (crit ? 1.5 : 1) | 0, crit };
        m.stop = 0; Aud.play('ok');
      }
    } else if (++m.stop === 12) {
      if (m.res.dmg > 0) { dealBoss(m.res.dmg, m.res.crit); afterPlayerAction(m.res.crit ? 'PERFECT! ' + m.res.dmg + ' damage!' : 'You strike for ' + m.res.dmg + '.'); }
      else { Aud.play('back'); afterPlayerAction('Your strike missed.'); }
    }
  } else if (ph === 'attack') updateAttack();
  else if (ph === 'dying') {
    b.dead++; if (b.dead % 2 === 0) spawnParts(b.x + rnd(-40, 40), b.y + rnd(-50, 60), 4, '#ff9a40', 3);
    if (b.dead > 100) setEnd('VICTORY', [{ label: 'PLAY AGAIN', fn: startFight }, { label: 'TITLE', fn: toTitle }]);
  } else if (ph === 'losing') {
    F.lose++; if (F.lose > 70) setEnd('DEFEATED', [{ label: 'RETRY', fn: startFight }, { label: 'TITLE', fn: toTitle }]);
  } else if (ph === 'end') {
    const e = F.end;
    if (P.has('u')) { e.sel = (e.sel + e.items.length - 1) % e.items.length; Aud.play('move'); }
    if (P.has('d')) { e.sel = (e.sel + 1) % e.items.length; Aud.play('move'); }
    if (P.has('ok')) { Aud.play('ok'); e.items[e.sel].fn(); }
  }
}
function updateAttack() {
  const A = F.atk, s = F.soul, B = F.box;
  // soul movement
  let mx = (held.r - held.l) + stick.x, my = (held.d - held.u) + stick.y; const m = Math.hypot(mx, my);
  if (m > 1) { mx /= m; my /= m; }
  const sp = TUNE.soulSpeed * (held.slow ? TUNE.slowFactor : 1);
  s.x = clamp(s.x + mx * sp, B.x + 7, B.x + B.w - 7); s.y = clamp(s.y + my * sp, B.y + 7, B.y + B.h - 7);
  if (s.inv > 0) s.inv--; if (F.label > 0) F.label--;
  A.def.tick(A.s, A.t); A.t++;
  for (const b of F.bullets) {
    b.age++; if (b.upd) b.upd(b); else { b.x += b.vx; b.y += b.vy; }
    if (b.life && b.age > b.life) b.dead = true;
    if (b.x < -60 || b.x > W + 60 || b.y < -60 || b.y > H + 60) b.dead = true;
    if (b.dead || (b.safe && b.age < b.safe)) continue;
    const d = Math.hypot(b.x - s.x, b.y - s.y);
    if (d < b.r + 4) { hurt(b.dmg); b.dead = true; }
    else if (!b.grazed && d < b.r + 15 && s.inv <= 0) { b.grazed = true; F.focus = Math.min(100, F.focus + TUNE.grazeFocus); Aud.play('graze'); }
  }
  F.bullets = F.bullets.filter((b) => !b.dead);
  for (const m2 of F.beams) {
    if (m2.t === 0) Aud.play('warn'); if (m2.t === m2.warn) Aud.play('beam');
    m2.t++;
    if (m2.t > m2.warn && m2.t <= m2.warn + m2.fireT && segDist(s.x, s.y, m2.x1, m2.y1, m2.x2, m2.y2) < m2.w / 2 + 3) hurt(TUNE.beamDmg);
  }
  F.beams = F.beams.filter((m2) => m2.t < m2.warn + m2.fireT + 6);
  if (F.phase === 'attack' && A.t >= A.def.dur) endAttack();
}

/* ---------------- fight drawing ---------------- */
function drawFight() {
  const t = F.t, b = F.boss;
  if (b.hp > 0 || b.dead < 100) drawBoss(b, t);
  // boss hp bar
  panelBar(170, 8, 300, 10, b.hp / b.max, '#e8503a', '#2a0f12'); text('CINDER REGENT', 320, 21, 13, '#ffd9a0', 'center');
  // arena box
  if (F.boxA > 0) {
    const B = F.box, sc = F.boxA, cx = B.x + B.w / 2, cy = B.y + B.h / 2, w = B.w * sc, h = B.h * sc;
    ctx.fillStyle = 'rgba(0,0,0,0.88)'; ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
    ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = 4; ctx.shadowColor = '#ff8a2a'; ctx.shadowBlur = 10; ctx.strokeRect(cx - w / 2, cy - h / 2, w, h); ctx.shadowBlur = 0;
  }
  if (F.phase === 'attack' || F.phase === 'losing') {
    for (const m of F.beams) drawBeam(m);
    for (const bl of F.bullets) drawBullet(bl);
    const s = F.soul;
    if (F.phase === 'attack') {
      if (s.inv % 6 < 3) soulShape(s.x, s.y, 7, s.inv > 0 ? '#ffd0a0' : '#ffb030');
      ctx.strokeStyle = 'rgba(255,200,120,0.25)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(s.x, s.y, 14, 0, TAU); ctx.stroke();
    }
    if (F.label > 0 && F.atk) text(F.atk.def.name, 320, 186, 18, '#ffb060', 'center', 8);
  }
  for (const p of F.parts) { ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.col; ctx.fillRect(p.x, p.y, p.s, p.s); } ctx.globalAlpha = 1;
  for (const n of F.nums) text(n.v, n.x, n.y - n.t * 0.9, 22, n.col, 'center', 6);
  // bottom UI
  const ph = F.phase;
  if (ph === 'text' || ph === 'menu' || ph === 'strike') {
    panel(24, 350, 592, 84);
    if (ph === 'text') {
      const lines = wrap(F.msg.slice(0, F.shown), 540, 20); lines.forEach((l, i) => text(l, 44, 368 + i * 26, 20, '#fff'));
      if (F.shown >= F.msg.length && F.t % 30 < 18) text('▼', 584, 408, 16, '#ffd9a0');
      hit(0, 340, W, 100, () => { pend.add('ok'); });
    } else if (ph === 'menu') {
      const items = ['STRIKE', 'BURST', 'MEND x' + F.mends], desc = ['Time your hit on the bar.', 'Cost ' + TUNE.burstCost + ' FOCUS. Heavy damage.', 'Heal ' + TUNE.mendHeal + ' HP.'];
      items.forEach((it, i) => {
        const x = 60 + i * 190, sel = F.cmd === i, dim = (i === 1 && F.focus < TUNE.burstCost) || (i === 2 && F.mends <= 0);
        if (sel) soulShape(x, 378, 6, '#ffb030'); text(it, x + 16, 368, 20, dim ? '#7a6a7a' : sel ? '#ffd060' : '#fff');
        hit(x - 20, 358, 180, 40, () => { if (F.cmd === i) pend.add('ok'); else { F.cmd = i; Aud.play('move'); } });
      });
      text(desc[F.cmd], 44, 404, 15, '#c9b8cf');
    } else {
      const m = F.meter, cx = 320;
      ctx.fillStyle = '#241526'; ctx.fillRect(cx - 130, 378, 260, 24); ctx.fillStyle = '#3d7a45'; ctx.fillRect(cx - 54, 378, 108, 24); ctx.fillStyle = '#ffd24a'; ctx.fillRect(cx - 8, 378, 16, 24);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(cx - 130, 378, 260, 24);
      ctx.fillStyle = m.res ? '#ffb030' : '#fff'; ctx.fillRect(cx + m.x - 2, 372, 4, 36);
      text('Press A / Z / tap to stop the cursor', 320, 410, 14, '#c9b8cf', 'center');
      if (!m.res) hit(0, 340, W, 100, () => { pend.add('ok'); });
    }
  }
  // player HUD
  const hy = 444; text('WICK', 30, hy, 18, '#ffd9a0'); panelBar(100, hy + 2, 160, 14, F.hp / TUNE.playerHP, F.hp < 30 ? '#e8503a' : '#58d06a', '#26141a');
  text(F.hp + '/' + TUNE.playerHP, 270, hy, 16, '#fff'); text('FOCUS', 370, hy, 16, '#ffb060'); panelBar(440, hy + 2, 160, 14, F.focus / 100, F.focus >= TUNE.burstCost ? '#ffb030' : '#a66a2a', '#26141a');
  if (F.phase === 'dying' || F.phase === 'end' && F.end.title === 'VICTORY') { /* boss gone */ }
  if (F.phase === 'losing') { ctx.fillStyle = `rgba(0,0,0,${clamp(F.lose / 70, 0, 0.8)})`; ctx.fillRect(0, 0, W, H); }
  if (F.phase === 'end') overlayMenu(F.end);
}
function panelBar(x, y, w, h, f, col, back) { ctx.fillStyle = back; ctx.fillRect(x, y, w, h); ctx.fillStyle = col; ctx.fillRect(x, y, Math.max(0, w * clamp(f, 0, 1)), h); ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, w, h); }
function overlayMenu(e) {
  ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fillRect(0, 0, W, H);
  text(e.title, 320, 130, 56, e.title === 'VICTORY' ? '#ffd060' : '#ff6a4a', 'center', 18);
  e.items.forEach((it, i) => { const y = 250 + i * 54, sel = e.sel === i; text((sel ? '▸ ' : '  ') + it.label, 320, y, 28, sel ? '#ffd060' : '#fff', 'center'); hit(200, y - 6, 240, 44, () => { Aud.play('ok'); it.fn(); }); });
}

/* ---------------- menus ---------------- */
function drawTitle(t) {
  const fake = { x: 320, y: 120, flash: 0, charge: 0.4 + 0.4 * Math.sin(t * 0.04), dead: 0 };
  ctx.globalAlpha = 0.9; drawBoss(fake, t); ctx.globalAlpha = 1;
  text('CINDER', 320, 190, 62, '#ffb347', 'center', 22); text('REGENT', 320, 244, 62, '#ff6a2a', 'center', 22);
  text('an original boss fight', 320, 306, 16, '#c9b8cf', 'center');
  const items = ['PLAY', 'SETTINGS', 'CREDITS'];
  items.forEach((it, i) => { const y = 340 + i * 36, sel = S.sel === i; text((sel ? '▸ ' : '  ') + it, 320, y, 24, sel ? '#ffd060' : '#fff', 'center'); hit(220, y - 4, 200, 34, () => { S.sel = i; pend.add('ok'); }); });
  text('Arrows/WASD move  -  Z/Enter confirm  -  X/Shift slow', 320, 452, 13, '#8a7a8a', 'center');
}
const SET_ROWS = ['MUSIC', 'SOUND FX', 'TOUCH CONTROLS', 'SCREEN SHAKE', 'BACK'];
function setVal(i) { return i === 0 ? Math.round(settings.music * 100) + '%' : i === 1 ? Math.round(settings.sfx * 100) + '%' : i === 2 ? settings.touch.toUpperCase() : i === 3 ? (settings.shake ? 'ON' : 'OFF') : ''; }
function adjust(i, d) {
  if (i === 0) settings.music = clamp(Math.round((settings.music + d * 0.1) * 10) / 10, 0, 1);
  else if (i === 1) settings.sfx = clamp(Math.round((settings.sfx + d * 0.1) * 10) / 10, 0, 1);
  else if (i === 2) { const o = ['auto', 'on', 'off']; settings.touch = o[(o.indexOf(settings.touch) + d + 3) % 3]; updateTouchVisibility(); }
  else if (i === 3) settings.shake = !settings.shake;
  Aud.apply(); saveSettings(); Aud.play('move');
}
function drawSettings() {
  text('SETTINGS', 320, 60, 40, '#ffb347', 'center', 14);
  SET_ROWS.forEach((r, i) => {
    const y = 150 + i * 56, sel = S.sel === i;
    text((sel ? '▸ ' : '  ') + r, 90, y, 24, sel ? '#ffd060' : '#fff'); if (i < 4) text('◄ ' + setVal(i) + ' ►', 560, y, 24, sel ? '#ffd060' : '#c9b8cf', 'right');
    if (i < 4) { hit(300, y - 6, 140, 44, () => { S.sel = i; adjust(i, -1); }); hit(440, y - 6, 160, 44, () => { S.sel = i; adjust(i, 1); }); hit(60, y - 6, 240, 44, () => { S.sel = i; }); }
    else hit(60, y - 6, 300, 44, () => { Aud.play('back'); S.mode = 'title'; S.sel = 1; });
  });
}
function drawCredits() {
  text('CREDITS', 320, 50, 40, '#ffb347', 'center', 14);
  const L = ['CINDER REGENT', 'An original game. All characters, art, patterns', 'and names are original to this project.', '', 'Art: drawn in code (canvas 2D)', 'Music + SFX: synthesized live with Web Audio', 'No samples, no third-party assets', '', 'Repo: github.com/xlaysdev/RoarinKnight', '', 'Thanks for playing!'];
  L.forEach((l, i) => text(l, 320, 130 + i * 28, 18, i === 0 ? '#ffd060' : '#fff', 'center'));
  text('A / tap to go back', 320, 450, 14, '#8a7a8a', 'center'); hit(0, 0, W, H, () => { Aud.play('back'); S.mode = 'title'; S.sel = 2; });
}
function updateMenus() {
  if (S.mode === 'title') {
    if (P.has('u')) { S.sel = (S.sel + 2) % 3; Aud.play('move'); } if (P.has('d')) { S.sel = (S.sel + 1) % 3; Aud.play('move'); }
    if (P.has('ok')) { Aud.play('ok'); if (S.sel === 0) startFight(); else if (S.sel === 1) { S.mode = 'settings'; S.sel = 0; } else S.mode = 'credits'; }
  } else if (S.mode === 'settings') {
    if (P.has('u')) { S.sel = (S.sel + 4) % 5; Aud.play('move'); } if (P.has('d')) { S.sel = (S.sel + 1) % 5; Aud.play('move'); }
    if (S.sel < 4) { if (P.has('l')) adjust(S.sel, -1); if (P.has('r') || P.has('ok')) adjust(S.sel, 1); }
    else if (P.has('ok')) { Aud.play('back'); S.mode = 'title'; S.sel = 1; }
    if (P.has('cancel')) { Aud.play('back'); S.mode = 'title'; S.sel = 1; }
  } else if (S.mode === 'credits') { if (P.has('ok') || P.has('cancel')) { Aud.play('back'); S.mode = 'title'; S.sel = 2; } }
}

/* ---------------- main loop ---------------- */
function tick() {
  S.t++;
  P = pend; pend = new Set();
  // translate analog stick into menu edges
  const dirs = new Set(); if (stick.x < -0.6) dirs.add('l'); if (stick.x > 0.6) dirs.add('r'); if (stick.y < -0.6) dirs.add('u'); if (stick.y > 0.6) dirs.add('d');
  for (const d of dirs) if (!stick.dirs.has(d)) P.add(d); stick.dirs = dirs;
  if (S.mode === 'fight') { updateFight(); if (F && F.phase === 'menu' && P.has('cancel')) { /* no-op */ } } else if (S.mode !== 'boot') updateMenus();
  if (S.shake > 0) S.shake = Math.max(0, S.shake - 0.6);
}
function render() {
  hits = [];
  ctx.save();
  if (S.shake > 0) ctx.translate(rnd(-S.shake, S.shake), rnd(-S.shake, S.shake));
  background(S.t);
  if (S.mode === 'boot') {
    text('CINDER REGENT', 320, 190, 44, '#ffb347', 'center', 16);
    if (S.t % 60 < 40) text('PRESS ANY KEY  /  TAP TO START', 320, 290, 20, '#fff', 'center');
    text('Sound on recommended', 320, 330, 14, '#8a7a8a', 'center');
  } else if (S.mode === 'title') drawTitle(S.t);
  else if (S.mode === 'settings') drawSettings();
  else if (S.mode === 'credits') drawCredits();
  else if (S.mode === 'fight' && F) drawFight();
  ctx.restore();
}
let last = performance.now(), acc = 0;
function frame(now) {
  acc += Math.min(250, now - last); last = now;
  const step = 1000 / 30; while (acc >= step) { tick(); acc -= step; }
  render(); requestAnimationFrame(frame);
}
updateTouchVisibility();
requestAnimationFrame(frame);

/* small debug hook for automated checks */
window.__game = { state: () => ({ mode: S.mode, phase: F && F.phase, hp: F && F.hp, bossHp: F && F.boss.hp, bullets: F && F.bullets.length }), force: (k) => { if (F) { F.bullets = []; F.beams = []; launchAttack(k); } }, start: startFight, press: (a) => pend.add(a), tune: TUNE };
})();
