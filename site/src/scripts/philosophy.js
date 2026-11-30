import Lenis from 'lenis';
import { buildProgram, createScene } from './scene.js';
import { createClose } from './close.js';
import { createScore } from './score.js';
import { createTone } from './tone.js';
import { isCalm } from './calm.js';
import { startCursor } from './cursor.js';

const GRAINS = innerWidth < 640 ? 12000 : 30000;
const DESERT = innerWidth < 640 ? 26000 : 58000; // the close's dots, as on the home page
const PAPER = [0.953, 0.933, 0.894];
const NEON = [0.957, 0.973, 1];
const root = document.documentElement;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ramp = (v, a, b) => clamp((v - a) / (b - a));
const ease = (t) => t * t * (3 - 2 * t);

const VERT = `
attribute vec3 aSeed;
uniform float uFrame, uAspect, uSize, uTime, uPortrait;
varying float vSeed, vLit, vFog;
const float tau = 6.2831853;
void main() {
  float t = aSeed.x, angle = tau * aSeed.y;
  float turn = angle + t * 10.0;
  // A ribbon carries a voice. Its grains separate into pockets of archived work.
  vec3 ribbon = vec3((t-.5)*3.8, .28*sin(t*8.) + .14*cos(turn), .18*sin(turn));
  float group = floor(t*11.);
  vec3 center = vec3(.98*sin(group*7.1), .78*cos(group*2.37), .6*sin(group*5.2));
  vec3 shell = vec3(cos(angle), sin(angle), sin(t*583.)) * (.035+.12*aSeed.z);
  vec3 archive = center + shell;
  // One record comes forward. The others recede before the aperture opens.
  float found = 1.-step(1.,group);
  vec3 record = mix(archive*.78, shell*3., found);
  float radius = .64 + .06*sin(angle*3.+uTime*.22) + .09*(aSeed.z-.5);
  vec3 aperture = vec3(radius*cos(angle), radius*sin(angle), .19*sin(turn));
  vec3 p = mix(ribbon, archive, smoothstep(.55,1.22,uFrame));
  p = mix(p,record,smoothstep(1.6,2.24,uFrame));
  p = mix(p,aperture,smoothstep(2.64,3.24,uFrame));
  p.xy += .014*vec2(sin(uTime*.4+turn),cos(uTime*.32+turn));
  float focus = smoothstep(1.6,2.24,uFrame)*(1.-smoothstep(2.64,3.24,uFrame));
  float last = smoothstep(2.64,3.24,uFrame);
  float scale = mix(.8,.43,uPortrait);
  vec2 xy = p.xy*scale/(1.-p.z*.16);
  xy.x /= uAspect;
  xy += vec2((1.-uPortrait)*.38*(1.-last), mix(.2,.36,uPortrait)+last*.07);
  gl_Position = vec4(xy,0.,1.);
  gl_PointSize = uSize*(.48+.85*aSeed.z+.6*found*focus);
  vSeed = aSeed.z;
  vLit = focus*found;
  vFog = (.45+.5*aSeed.y)*(1.-.86*focus*(1.-found));
}`;

// Grains of sand, not dots: each one an irregular little stone, a different size and shade.
const FRAG = `
precision mediump float;
uniform vec3 uPaper, uNeon;
varying float vSeed, vLit, vFog;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a = atan(p.y, p.x);
  float edge = 0.42 + 0.07 * sin(a * 3.0 + vSeed * 40.0) + 0.05 * sin(a * 5.0 + vSeed * 91.0);
  float shape = 1.0 - smoothstep(edge - 0.12, edge, length(p));
  float tone = 0.35 + 0.6 * fract(vSeed * 13.7);
  vec3 colour = mix(uPaper * tone, uNeon, vLit);
  gl_FragColor = vec4(colour, shape * (0.55 + 0.4 * vLit) * vFog);
}`;

function createStage(count) {
  const canvas = document.createElement('canvas');
  canvas.className = 'scene';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false });
  if (!gl) return null;
  let program;
  try { program = buildProgram(gl, VERT, FRAG); } catch (err) { console.warn('Dust failed to compile; showing the static page.', err); return null; }
  gl.useProgram(program);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE); // additive, so where dust gathers it reads brighter
  gl.clearColor(0, 0, 0, 0);
  const u = Object.fromEntries(['uFrame', 'uTime', 'uPortrait', 'uAspect', 'uSize', 'uPaper', 'uNeon'].map((name) => [name, gl.getUniformLocation(program, name)]));
  gl.uniform3fv(u.uPaper, PAPER);
  gl.uniform3fv(u.uNeon, NEON);

  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'aSeed');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);

  return {
    canvas,
    resize() {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(innerWidth * dpr);
      canvas.height = Math.round(innerHeight * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(u.uPortrait, innerWidth <= 760 ? 1 : 0);
      gl.uniform1f(u.uAspect, innerWidth / innerHeight);
      gl.uniform1f(u.uSize, (innerWidth < 640 ? 1.7 : 2.2) * dpr);
    },
    draw(frame, time) {
      gl.uniform1f(u.uFrame, frame);
      gl.uniform1f(u.uTime, time);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS, 0, count);
    },
  };
}

try { sessionStorage.setItem('loaded', '1'); } catch { /* private mode: the home page's loader just plays */ }

async function start() {
  const stage = createStage(GRAINS);
  const desert = createScene(DESERT);
  if (!stage || !desert) return;
  const lenis = new Lenis({ lerp: 0.09 });
  const close = createClose(desert, lenis, DESERT);
  desert.canvas.style.opacity = '0';
  document.body.prepend(desert.canvas);
  document.body.prepend(stage.canvas);
  root.classList.add('scene-on', 'journey-on');
  await new Promise(requestAnimationFrame);

  const track = document.querySelector('[data-journey]');
  const counter = document.querySelector('[data-count-out]');
  const chapters = [...document.querySelectorAll('[data-to]')];
  const rail = document.querySelector('.rail');
  const beats = [...track.querySelectorAll('.beat')];
  let top = 0;
  let screen = 1;

  const layout = () => {
    stage.resize();
    screen = track.querySelector('.journey-stage').offsetHeight;
    top = track.getBoundingClientRect().top + scrollY;
    desert.resize();
    close.layout();
    close.build();
  };
  layout();
  let timer = 0;
  addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(layout, 180);
  }, { passive: true });

  // The chapter rail jumps to the middle of a beat, where its words are fully in.
  chapters.forEach((link) => link.addEventListener('click', (e) => {
    e.preventDefault();
    lenis.scrollTo(top + screen * (Number(link.dataset.to) + 0.5));
  }));

  const score = createScore();
  score.init(document.querySelector('[data-sound-toggle]'), isCalm, false);
  const tone = createTone();
  const cursor = startCursor();
  let shown = -1;
  const frame = (now) => {
    requestAnimationFrame(frame);
    lenis.raf(now);
    const vh = innerHeight;
    cursor.tick();
    const p = clamp((scrollY - top) / screen, 0, beats.length - 0.0001);
    const at = Math.floor(p);
    if (at !== shown) {
      beats.forEach((el, i) => {
        el.classList.toggle('on', i === at);
        el.inert = i !== at;
      });
      counter.textContent = beats[at].dataset.count;
      chapters.forEach((link, i) => {
        if (i === at) link.setAttribute('aria-current', 'step');
        else link.removeAttribute('aria-current');
      });
      shown = at;
    }
    const local = p - at;
    const enter = at === 0 ? 1 : ease(ramp(local, 0, .24));
    const exit = at === beats.length - 1 ? 1 : 1 - ease(ramp(local, .72, 1));
    const el = beats[at];
    el.style.opacity = enter * exit;
    const detail = at === 0 ? 1 : ease(ramp(local, .12, .36));
    el.querySelector('.beat-line').style.opacity = detail;
    el.querySelector('.beat-key').style.transform = `translateY(${(1-enter)*18 - (1-exit)*10}px)`;
    // As the close comes up, the dust fades and the desert takes over; the beat's tone fades with it.
    const { walk, focus, ground } = close.tick(now, scrollY, cursor);
    const handover = ramp(scrollY, close.top - vh * 1.2, close.top - vh * 0.3);
    stage.canvas.style.opacity = (1 - handover).toFixed(3);
    desert.canvas.style.opacity = handover.toFixed(3);
    rail.classList.toggle('gone', handover > 0.3); // the chapters belong to the philosophy, not the close
    const on = root.classList.contains('sound-on') && !root.classList.contains('talking'); // quiet while talking with Anmol AI
    tone.play([196, 165, 247, 196][at], on && handover < 0.5);
    if (handover < 1) {
      stage.draw(p, now / 1000);
    }
    if (handover > 0 && desert.has('desert')) {
      const light = cursor.on ? [((cursor.x / innerWidth) * 2 - 1) * (innerWidth / vh), 1 - (cursor.y / vh) * 2] : [0, 0];
      desert.draw({ from: 'desert', to: 'desert', morph: 1, time: now / 1000, mouse: light, walk, focus, ground });
    }
  };
  requestAnimationFrame(frame);
}

document.fonts.ready.then(() => { if (!isCalm()) start(); });
