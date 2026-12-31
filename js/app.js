import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';
import { Renders } from './engine.js';
import { Nav } from './nav.js';
import { ROOMS, TOUR, PLAN, FLOOR, EYE, SCALE } from './rooms.js';

const $ = s => document.querySelector(s), body = document.body, view = $('#view'), touch = matchMedia('(pointer:coarse)').matches, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const P3 = (x, y, z) => new THREE.Vector3(x, z, -y); // Blender -> three
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const save = (k, v) => { try { localStorage.setItem('house-' + k, v); } catch { } }, load = (k, d) => { try { return localStorage.getItem('house-' + k) ?? d; } catch { return d; } };
if (touch) body.classList.add('touch');

let gl;
try { gl = new THREE.WebGLRenderer({ canvas: view, antialias: true, powerPreference: 'high-performance' }); }
catch { $('#msg').textContent = 'This browser cannot show 3D. Turn on hardware acceleration, or open the page in Chrome or Edge.'; throw new Error('no webgl'); }
gl.toneMapping = THREE.NoToneMapping; gl.info.autoReset = false; // the renders already carry Blender's film look
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(66, 1, .06, 420);
let quality = load('quality', touch ? 'low' : 'high'), nav, renders, list = [], T = 0;

// ---------- loading, with real byte progress
let sizes = {}, got = {}, plan = [];
async function bytes(url, quiet) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); if (quiet) return r.blob();
  const rd = r.body.getReader(), parts = []; for (; ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got[url] = (got[url] || 0) + value.length; progress(); } return new Blob(parts);
}
function progress() { let a = 0, b = 0; for (const k of plan) { a += got[k] || 0; b += Math.max(sizes[k] || 0, got[k] || 0); } $('#bar i').style.width = 80 * a / Math.max(b, 1) + '%'; $('#msg').textContent = `Loading ${(a / 1e6).toFixed(0)} of ${(b / 1e6).toFixed(0)} MB`; }
const bitmap = b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
async function texture(url, quiet) {
  const t = new THREE.Texture(await bitmap(await bytes(url, quiet))); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy()); t.needsUpdate = true; gl.initTexture(t); t.image.close?.(); return t;
}
async function boot() {
  const man = await (await fetch('manifest.json')).json(); sizes = man.sizes; nav = new Nav(man.nav);
  list = man.renders.map(r => ({ ...r, p: P3(r.x, r.y, FLOOR + EYE) }));
  const low = list.map(r => `renders/${r.id}_s.webp`), alphas = Object.keys(man.leaves); plan = [...man.models, ...low, ...alphas.map(k => man.leaves[k])]; progress();
  const [glbs, lows, al] = await Promise.all([Promise.all(man.models.map(u => bytes(u))), Promise.all(low.map(async u => bitmap(await bytes(u)))), Promise.all(alphas.map(k => texture(man.leaves[k])))]);
  $('#msg').textContent = 'Setting up the rooms'; renders = new Renders(gl, list); renders.lowRes(lows, 1536, 768);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), all = new THREE.Group(), meshes = [], solid = renders.material(null);
  for (const b of glbs) all.add((await loader.parseAsync(await b.arrayBuffer(), '')).scene);
  all.updateMatrixWorld(true); all.traverse(o => o.isMesh && meshes.push(o));
  for (const o of meshes) { const n = /_L$/.test(o.name) ? o.name : o.parent.name, i = alphas.indexOf(n), g = o.geometry; if (g.attributes.color) { g.setAttribute('tint', g.attributes.color); g.deleteAttribute('color'); } o.userData.leaf = i >= 0 ? al[i] : null; o.material = i >= 0 ? renders.material(al[i]) : solid; o.matrixAutoUpdate = false; }
  const sg = new THREE.SphereGeometry(180, 48, 24); sg.setAttribute('tint', new THREE.Float32BufferAttribute(new Float32Array(sg.attributes.position.count * 3).map((_, i) => [.74, .82, .9][i % 3]), 3)); const sky = new THREE.Mesh(sg, solid); meshes.push(sky); all.add(sky);
  scene.add(all); await renders.distances(scene, meshes, f => { $('#bar i').style.width = 80 + 18 * f + '%'; }); makeSpots(); resize();
  teleport(ROOMS.find(r => r.id === location.hash.slice(1)) || ROOMS[0]); want([order0()]); await hiReady(order0()); frame(performance.now()); frame(performance.now() + 16, true); $('#bar i').style.width = '100%'; body.classList.add('ready'); $('#enter').focus({ preventScroll: true });
}
// full-size renders are fetched as you approach them, and the ones furthest away are let go
const order0 = () => list.map((r, i) => i).sort((a, b) => Math.hypot(list[a].x - me.x, list[a].y - me.y) - Math.hypot(list[b].x - me.x, list[b].y - me.y))[0];
function want(ids) {
  if (quality === 'low') ids = ids.slice(0, 1); const H = renders.hi, max = quality === 'high' ? 6 : 4;
  for (const i of ids) { const h = H.get(i); if (h) { h.t = T; continue; } if ([...H.values()].filter(x => !x.tex).length > 1) return; const e = { t: T, tex: null }; H.set(i, e); e.job = texture(`renders/${list[i].id}.webp`, true).then(t => { e.tex = t; }, () => { setTimeout(() => H.delete(i), 4000); }); }
  if (H.size > max) { const o = [...H].filter(([i, h]) => h.tex && !ids.includes(i)).sort((a, b) => a[1].t - b[1].t)[0]; if (o) { o[1].tex.dispose(); H.delete(o[0]); renders.hiFade[o[0]] = 0; } }
}
const hiReady = i => renders.hi.get(i)?.job;

// ---------- player
const me = { x: 0, y: 0 }, vel = { x: 0, y: 0 }, keys = {}; let yaw = 0, pitch = 0, tyaw = 0, tpitch = 0, bob = 0, room = null, trip = null, tour = null, sens = +load('sens', 1), pace = +load('pace', 1), steering = 0;
const aimAt = (x, y, l) => ({ yaw: Math.atan2(-(l[0] - x), l[1] - y), pitch: Math.atan2(l[2] - FLOOR - EYE, Math.hypot(l[0] - x, l[1] - y)) }); // yaw 0 looks along +Y in Blender
function teleport(r) { me.x = r.spot[0]; me.y = r.spot[1]; const a = aimAt(me.x, me.y, r.look); yaw = tyaw = a.yaw; pitch = tpitch = a.pitch; trip = null; }
function travel(x, y, look, done) {
  const pts = nav.route(me, { x, y }); if (!pts) return; pts[0] = { x: me.x, y: me.y };
  if (pts.length < 2 && !look) return;
  // rounded corners, then an even spacing along the way
  let c = pts.length > 1 ? new THREE.CatmullRomCurve3(dense(pts), false, 'centripetal') : null, len = c ? c.getLength() : 0; if (!(len > .05)) c = null; trip = { c, len, t: 0, dur: calm ? .01 : clamp(len / (3.3 * pace), .9, 9), look, done, free: false };
}
const dense = p => { const o = [new THREE.Vector3(p[0].x, p[0].y, 0)]; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], l = Math.hypot(b.x - a.x, b.y - a.y), k = Math.min(.45, l / 3) / Math.max(l, .001); if (l > 1) { o.push(new THREE.Vector3(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, 0), new THREE.Vector3(b.x - (b.x - a.x) * k, b.y - (b.y - a.y) * k, 0)); } if (i === p.length - 1) o.push(new THREE.Vector3(b.x, b.y, 0)); else if (l <= 1) o.push(new THREE.Vector3(b.x, b.y, 0)); } return o; };
function goRoom(r, done) { travel(...r.spot, r.look, done); }
function stopTour() { if (tour) { tour = null; $('#tour').setAttribute('aria-pressed', false); } }
function startTour() { let i = -1; tour = { hold: 0, next() { i++; if (i >= TOUR.length) return stopTour(); tour.hold = 1e9; goRoom(ROOMS.find(r => r.id === TOUR[i]), () => tour && (tour.hold = 3.6)); } }; $('#tour').setAttribute('aria-pressed', true); tour.next(); }

function step(dt) {
  let fx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + stick.x, fy = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - stick.y; const l = Math.hypot(fx, fy);
  if (l > .05 && (trip || tour)) { trip = null; stopTour(); }
  if (trip) {
    trip.t = Math.min(1, trip.t + dt / trip.dur); const t = trip.t, e = Math.min(1, t * t * t * (t * (t * 6 - 15) + 10));
    if (trip.c) {
      const p = trip.c.getPointAt(e), was = { x: me.x, y: me.y }; me.x = p.x; me.y = p.y; bob += Math.hypot(me.x - was.x, me.y - was.y);
      if (!trip.free) { const q = trip.c.getPointAt(Math.min(1, e + 1.5 / Math.max(trip.len, 1.5))), h = Math.atan2(-(q.x - me.x), q.y - me.y), k = trip.look ? THREE.MathUtils.smoothstep(e, .55, .95) : 0; const a = trip.look && aimAt(me.x, me.y, trip.look), far = Math.hypot(q.x - me.x, q.y - me.y) > .25; let ty = far ? h : tyaw, tp = -.03; if (a) { ty = ty + wrap(a.yaw - ty) * k; tp += (a.pitch - tp) * k; } const s = 1 - Math.exp(-dt * 2.6); if (trip.look || trip.len > 2.5) { tyaw += wrap(ty - tyaw) * s; tpitch += (tp - tpitch) * s; } }
    }
    vel.x = vel.y = 0; if (t >= 1) { const d = trip; trip = null; if (d.look && !d.free) glide = aimAt(me.x, me.y, d.look); d.done?.(); }
  } else {
    const sp = (keys.ShiftLeft || keys.ShiftRight ? 4.9 : 2.7) * pace, k = l > 1 ? 1 / l : 1, s = Math.sin(yaw), c = Math.cos(yaw), wx = (fx * c - fy * s) * k * sp, wy = (fx * s + fy * c) * k * sp, a = 1 - Math.exp(-dt * (l > .05 ? 9 : 7));
    vel.x += (wx - vel.x) * a; vel.y += (wy - vel.y) * a; const ox = me.x, oy = me.y; if (Math.hypot(vel.x, vel.y) > .004) nav.move(me, vel.x * dt, vel.y * dt); bob += Math.hypot(me.x - ox, me.y - oy); if (l > .05) glide = null;
  }
  if (glide) { const s = 1 - Math.exp(-dt * 2.4); tyaw += wrap(glide.yaw - tyaw) * s; tpitch += (glide.pitch - tpitch) * s; if (Math.abs(wrap(glide.yaw - tyaw)) + Math.abs(glide.pitch - tpitch) < .004) glide = null; }
  if (tour && !trip) { tour.hold -= dt; if (!glide) tyaw += dt * .05; if (tour.hold <= 0) tour.next(); }
  const s = 1 - Math.exp(-dt * 20); yaw += (tyaw - yaw) * s; pitch += (tpitch - pitch) * s;
  const b = calm ? 0 : Math.sin(bob * 2.9) * .012 * clamp(Math.hypot(vel.x, vel.y), 0, 1); cam.position.set(me.x, FLOOR + EYE + b, -me.y); cam.rotation.set(pitch, yaw, 0, 'YXZ');
}
let glide = null;
function look(dx, dy, k) { tyaw -= dx * k * sens; tpitch = clamp(tpitch - dy * k * sens, -1.35, 1.35); glide = null; if (trip) trip.free = true; }

// ---------- mouse, touch, keyboard
let drag = null, locked = false, hover = null, ptr = { x: 0, y: 0, on: false };
const wantLock = () => { try { const p = view.requestPointerLock?.({ unadjustedMovement: true }); p?.catch?.(() => { try { view.requestPointerLock()?.catch?.(() => { }); } catch { } }); } catch { } };
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === view; body.classList.toggle('locked', locked); $('#lock').setAttribute('aria-pressed', locked); drag = null; view.classList.remove('drag'); });
document.addEventListener('mousemove', e => { if (locked && Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) look(e.movementX, e.movementY, .0019); });
view.addEventListener('pointerdown', e => { view.focus({ preventScroll: true }); sheet(false); if (locked) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, m: 0 }; try { view.setPointerCapture(e.pointerId); } catch { } });
view.addEventListener('pointermove', e => { ptr = { x: e.clientX, y: e.clientY, on: true }; if (drag?.id !== e.pointerId || locked) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.m += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY; if (drag.m > 5) { view.classList.add('drag'); look(-dx, -dy, touch ? .0052 : .0034); } });
view.addEventListener('pointerup', e => { if (locked) return pick(innerWidth / 2, innerHeight / 2); if (drag && drag.m < 7) pick(e.clientX, e.clientY); drag = null; view.classList.remove('drag'); });
view.addEventListener('pointercancel', () => { drag = null; view.classList.remove('drag'); }); view.addEventListener('pointerleave', () => ptr.on = false); view.addEventListener('contextmenu', e => e.preventDefault());
view.addEventListener('wheel', e => { e.preventDefault(); fov = clamp(fov + e.deltaY * .02, 38, 78); }, { passive: false }); let fov = 66;
const ray = new THREE.Raycaster(), nd = new THREE.Vector2(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -FLOOR), hitP = new THREE.Vector3();
function floorAt(px, py) { nd.set(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2); ray.setFromCamera(nd, cam); if (!ray.ray.intersectPlane(ground, hitP)) return null; const q = { x: hitP.x, y: -hitP.z }; return Math.hypot(q.x - me.x, q.y - me.y) < 16 && sees(q) ? q : null; }
const sees = q => { const d = Math.hypot(q.x - me.x, q.y - me.y), n = Math.ceil(d / (nav.cell * .8)); for (let i = 1; i < n; i++) if (nav.blocks(me.x + (q.x - me.x) * i / n, me.y + (q.y - me.y) * i / n)) return false; return true; };
function spotAt(q) { return q && spots.find(s => s.a > .3 && Math.hypot(s.x - q.x, s.y - q.y) < .62); }
function pick(px, py) { const q = floorAt(px, py), s = spotAt(q); if (s) { stopTour(); return goRoom(s.room); } if (q && nav.at(q.x, q.y) > .02) { stopTour(); travel(q.x, q.y, null); ping(q); } }
const isField = e => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || !body.classList.contains('live')) return; if (isField(e) && e.code.startsWith('Arrow')) return; keys[e.code] = true; if (/^Arrow|Space/.test(e.code) && !(e.code === 'Space' && e.target.tagName === 'BUTTON')) e.preventDefault(); if (e.repeat) return;
  if (/^Digit/.test(e.code)) { const r = ROOMS[(+e.code[5] + 9) % 10]; if (r) { stopTour(); goRoom(r); } }
  ({ KeyM: () => locked ? document.exitPointerLock() : wantLock(), KeyT: () => $('#tour').click(), KeyP: () => $('#mapb').click(), KeyF: () => $('#full').click(), KeyH: () => { document.exitPointerLock?.(); $('#set').click(); }, Escape: () => sheet(false) })[e.code]?.();
  if (/Key[WASD]|Arrow/.test(e.code)) setTimeout(() => $('#keys').style.opacity = 0, 2500);
});
addEventListener('keyup', e => keys[e.code] = false); addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
const stick = { x: 0, y: 0 }, st = $('#stick'); const mv = e => { const r = st.getBoundingClientRect(); let x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1; const l = Math.max(1, Math.hypot(x, y)); stick.x = x / l; stick.y = y / l; st.firstElementChild.style.transform = `translate(${stick.x * 34}px,${stick.y * 34}px)`; };
st.onpointerdown = e => { st.setPointerCapture(e.pointerId); mv(e); }; st.onpointermove = e => st.hasPointerCapture(e.pointerId) && mv(e); st.onpointerup = st.onpointercancel = () => { stick.x = stick.y = 0; st.firstElementChild.style.transform = ''; };

// ---------- hotspots
const spots = []; let ringPing;
function makeSpots() {
  const g = new THREE.PlaneGeometry(1.24, 1.24).rotateX(-Math.PI / 2), mk = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, a: { value: 0 }, h: { value: 0 } }, vertexShader: 'varying vec2 u; void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 u; uniform float t,a,h; float ring(float r,float c,float w){return smoothstep(w+fwidth(r),w,abs(r-c));}
    void main(){ float r=length(u); float p=fract(t*.45); float k=ring(r,.56+h*.06,.035)+smoothstep(.2+h*.08+fwidth(r),.2+h*.08,r)+ring(r,.56+p*.4,.014)*(1.-p)*.8; float sh=smoothstep(1.,.25,r)*.5; vec3 c=mix(vec3(1.),vec3(1.,.62,.26),h)*1.35; gl_FragColor=vec4(c*min(k,1.)/max(min(k,1.)+sh,.001),(min(k,1.)*.95+sh)*a); }` });
  for (const r of ROOMS) { const s = { x: r.spot[0], y: r.spot[1] }, m = new THREE.Mesh(g, mk()); m.position.copy(P3(s.x, s.y, FLOOR + .03)); m.renderOrder = 5; scene.add(m); const el = document.createElement('button'); el.className = 'tag glass'; el.tabIndex = -1; el.textContent = r.name; el.onclick = () => { stopTour(); goRoom(r); }; $('#tags').append(el); spots.push({ room: r, x: s.x, y: s.y, m, el, a: 0, vis: false });
    const d = document.createElement('i'); d.style.left = (s.x - PLAN.cx) / PLAN.unit / PLAN.w * 100 + 50 + '%'; d.style.top = 50 - (s.y - PLAN.cy) / PLAN.unit / PLAN.h * 100 + '%'; $('#plan').append(d); }
  ringPing = new THREE.Mesh(g, mk()); ringPing.renderOrder = 5; scene.add(ringPing);
}
let pingT = 9; function ping(q) { ringPing.position.copy(P3(q.x, q.y, FLOOR + .03)); pingT = 0; }
const tmp = new THREE.Vector3();
function drawSpots(dt) {
  const q = locked ? floorAt(innerWidth / 2, innerHeight / 2) : ptr.on && !drag ? floorAt(ptr.x, ptr.y) : null; hover = spotAt(q); view.classList.toggle('hit', !!hover || !!(q && nav.at(q.x, q.y) > .02)); body.classList.toggle('aimhit', !!hover);
  for (const s of spots) {
    const d = Math.hypot(s.x - me.x, s.y - me.y); s.vis = d > 1.5 && d < 15 && sees(s); s.a += ((s.vis ? 1 : 0) - s.a) * (1 - Math.exp(-dt * 6)); const u = s.m.material.uniforms, h = hover === s ? 1 : 0; u.t.value = T; u.a.value = s.a * clamp(1.25 - d / 16, .3, 1); u.h.value += (h - u.h.value) * (1 - Math.exp(-dt * 12)); s.m.visible = s.a > .01;
    tmp.copy(s.m.position); tmp.y += .75; tmp.project(cam); const on = s.a > .02 && tmp.z < 1 && Math.abs(tmp.x) < 1.1; s.el.style.display = on ? '' : 'none'; if (on) { const k = clamp(1.12 - d / 34, .8, 1); s.el.style.opacity = s.a * clamp(1.35 - d / 15, .35, 1); s.el.style.transform = `translate(${(tmp.x * .5 + .5) * innerWidth}px,${(.5 - tmp.y * .5) * innerHeight}px) translate(-50%,-50%) scale(${k})`; s.el.style.zIndex = 100 - d | 0; s.el.classList.toggle('on', !!h); }
  }
  pingT += dt; const u = ringPing.material.uniforms; ringPing.visible = pingT < .9; u.t.value = pingT; u.a.value = Math.max(0, 1 - pingT / .9); ringPing.scale.setScalar(.7);
}

// ---------- interface
ROOMS.forEach((r, i) => { const b = document.createElement('button'); b.textContent = r.name; b.dataset.id = r.id; b.title = i < 10 ? `Key ${(i + 1) % 10}` : ''; b.onclick = () => { stopTour(); goRoom(r); }; $('#dock').append(b); });
const dockEl = $('#dock'), edge = () => dockEl.classList.toggle('more', dockEl.scrollLeft + dockEl.clientWidth < dockEl.scrollWidth - 4); dockEl.onscroll = edge; addEventListener('resize', edge); edge();
function whereAmI() {
  const r = ROOMS.find(r => me.x > r.box[0] && me.x < r.box[2] && me.y > r.box[1] && me.y < r.box[3]); if (!r || r === room) return; const first = !room; room = r; const p = $('#place'), set = () => { p.children[0].textContent = r.name; p.children[1].textContent = r.note; p.classList.remove('swap'); }; if (first) set(); else { p.classList.add('swap'); setTimeout(() => room === r && set(), 300); }
  document.querySelectorAll('#dock button').forEach(b => { const on = b.dataset.id === r.id; b.setAttribute('aria-current', on); const d = $('#dock'); if (on) d.scrollTo({ left: b.offsetLeft - d.clientWidth / 2 + b.offsetWidth / 2, behavior: 'smooth' }); });
}
function drawMap() { const p = $('#plan'), w = p.clientWidth, h = p.clientHeight; $('#me').style.transform = `translate(${((me.x - PLAN.cx) / PLAN.unit / PLAN.w + .5) * w}px,${(.5 - (me.y - PLAN.cy) / PLAN.unit / PLAN.h) * h}px) rotate(${-yaw}rad)`; }
$('#plan').onclick = e => { const r = $('#plan').getBoundingClientRect(); stopTour(); travel(PLAN.cx + ((e.clientX - r.left) / r.width - .5) * PLAN.w * PLAN.unit, PLAN.cy - ((e.clientY - r.top) / r.height - .5) * PLAN.h * PLAN.unit, null); };
const sheet = v => { const s = $('#sheet'); const o = v ?? !s.classList.contains('open'); s.classList.toggle('open', o); $('#set').setAttribute('aria-expanded', o); };
$('#set').onclick = () => sheet(); $('#tour').onclick = () => { if (tour) { stopTour(); trip = null; } else startTour(); }; $('#lock').onclick = () => { wantLock(); view.focus(); };
$('#mapb').onclick = () => { const o = $('#map').classList.toggle('off'); $('#mapb').setAttribute('aria-pressed', !o); }; $('#full').onclick = () => { const d = document; (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen?.())?.catch?.(() => { }); };
$('#sens').value = sens; $('#speed').value = pace; $('#sens').oninput = e => save('sens', sens = +e.target.value); $('#speed').oninput = e => save('pace', pace = +e.target.value);
const qs = document.querySelectorAll('#qual button'), markQ = () => qs.forEach(b => b.setAttribute('aria-pressed', b.dataset.q === quality)); markQ();
qs.forEach(b => b.onclick = () => { quality = b.dataset.q; save('quality', quality); markQ(); scale = 1; resize(); });
$('#enter').onclick = () => { body.classList.add('live'); view.focus({ preventScroll: true }); if (!touch) wantLock(); intro = calm ? 0 : 1; setTimeout(() => $('#keys').style.opacity = 0, 14000); };
let intro = 0;

// ---------- frame loop, with resolution that adapts to the graphics card
let scale = 1, slow = 0, fast = 0, W = 0, H = 0;
function resize() { const cap = { low: 1, mid: 1.25, high: 2 }[quality], pr = Math.min(devicePixelRatio, cap) * scale; gl.setPixelRatio(1); W = Math.max(2, Math.round(innerWidth * pr)); H = Math.max(2, Math.round(innerHeight * pr)); gl.setSize(W, H, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', resize);
let last = 0;
function frame(now, snap) {
  const dt = clamp((now - last) / 1000, .001, .05), raw = now - last; last = now; T += dt; gl.info.reset();
  step(dt); intro = Math.max(0, intro - dt / 2.2); const portrait = innerHeight > innerWidth ? 10 : 0, f = fov + portrait - intro * intro * 14; if (Math.abs(f - cam.fov) > .01) { cam.fov += (f - cam.fov) * (1 - Math.exp(-dt * 10)); cam.updateProjectionMatrix(); } cam.updateMatrixWorld();
  renders.update(me, sees, dt, want, snap); drawSpots(dt); whereAmI(); drawMap(); gl.render(scene, cam);
  if (body.classList.contains('live') && raw < 400) { if (raw > 24) { slow++; fast = 0; } else { slow = Math.max(0, slow - .5); fast++; } if (slow > 50 && scale > .55) { scale = Math.max(.55, scale - .12); slow = 0; resize(); } if (fast > 900 && scale < 1) { scale = Math.min(1, scale + .06); fast = 0; resize(); } }
}
function loop(n) { requestAnimationFrame(loop); if (body.classList.contains('ready') && !document.hidden) frame(n); }
window.house = { me, fov(f) { fov = f; cam.fov = f; cam.updateProjectionMatrix(); }, get yaw() { return yaw; }, goRoom: id => goRoom(ROOMS.find(r => r.id === id)), teleport: id => teleport(ROOMS.find(r => r.id === id)), place(x, y, l) { me.x = x; me.y = y; const a = aimAt(x, y, l); yaw = tyaw = a.yaw; pitch = tpitch = a.pitch; trip = glide = null; }, info: () => ({ ...gl.info.render, scale, W, H }), frame, step, nav: () => nav, busy: () => !!trip, project(x, y) { const v = P3(x, y, FLOOR).project(cam); return [(v.x * .5 + .5) * innerWidth, (.5 - v.y * .5) * innerHeight]; } };
boot().then(() => requestAnimationFrame(loop)).catch(e => { console.error(e); $('#msg').textContent = location.protocol === 'file:' ? 'Open this page with "Start walkthrough.bat" so the browser is allowed to load the 3D files.' : 'The apartment did not load. Check the connection and refresh the page.'; });
