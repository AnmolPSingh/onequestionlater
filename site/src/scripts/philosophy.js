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
  // Give each grain a lifetime along a streamline. Fade at its ends so
  // replenishing the stream stays invisible, even during chapter changes.
  float strand = floor(aSeed.z * 3.);
  float phase = tau * strand / 3.;
  float speed = .09 + .035 * fract(aSeed.z * 3.);
  float t = fract(aSeed.x + uTime * speed);
  float life = smoothstep(0., .075, t) * (1. - smoothstep(.91, 1., t));
  float angle = tau * aSeed.y;
  float wave = tau * t - uTime * .83;
  float ripple = sin(wave);
  float x = (t - .5) * 3.5;
  // An impulse runs ahead of the grains and lifts the whole filament.
  vec3 thread = vec3(x, .27*ripple + .13*sin(2.*wave), .25*cos(wave));
  // The story wraps around a hollow space. Grains circulate along its walls.
  float arc = t * tau * 1.35 - uTime * .46;
  vec3 room = vec3(.80*cos(arc), .48*sin(arc) + .32*(t-.5), .74*sin(arc));
  // Three travelling voices weave in and out of phase.
  float twist = t*10. + phase - uTime*.96;
  vec3 braid = vec3(x, .32*sin(twist) + .09*ripple, .40*cos(twist));
  // The same current forks. Each branch bends as pulses pass through it.
  float spread = smoothstep(.22,.95,t);
  vec3 paths = vec3(x, .18*ripple + spread*((strand-1.)*.67 + .20*sin(wave+phase)),
                    .30*spread*cos(wave+phase));
  vec3 p = mix(thread, room, smoothstep(.55,1.22,uFrame));
  p = mix(p,braid,smoothstep(1.6,2.24,uFrame));
  float last = smoothstep(2.64,3.24,uFrame);
  p = mix(p,paths,last);
  // Rippling sheets of dust swell and narrow along the flow.
  float glint = pow(.5 + .5*cos(2.*wave), 5.);
  float orbit = angle + t*8. + uTime*.45;
  float width = (.025 + .15*aSeed.z*aSeed.z) * (.55 + glint);
  p.yz += width * vec2(cos(orbit),sin(orbit));
  // Scroll carries the camera through the gap between passages.
  float passage = clamp(uFrame, 0., 3.);
  float crossing = pow(sin(3.14159 * fract(passage + .5)), 4.);
  float camera = .16*sin(uTime*.21) + .52*passage;
  p.xz = mat2(cos(camera),sin(camera),-sin(camera),cos(camera))*p.xz;
  float scale = mix(.96,.64,uPortrait) * (1. + .48*crossing);
  vec2 xy = p.xy*scale/(1.-p.z*.24);
  xy.x /= uAspect;
  float side = mix(.38, -.48, smoothstep(.53,1.26,uFrame));
  side = mix(side,.36,smoothstep(1.6,2.28,uFrame));
  xy += vec2((1.-uPortrait)*side*(1.-last), mix(.15,.27,uPortrait)+last*.12);
  // Loose grains drift past at different depths, continuing across scene boundaries.
  float ambient = step(.72,fract(aSeed.z*71.));
  float depth = fract(aSeed.x + .045*uTime + .28*uFrame);
  vec2 sky = vec2(cos(angle),sin(angle))*(.035+1.32*fract(aSeed.z*193.));
  sky *= .32/(1.12-depth);
  sky.x /= uAspect;
  sky.y += .15;
  xy = mix(xy,sky,ambient);
  gl_Position = vec4(xy,0.,1.);
  gl_PointSize = uSize*mix(.48+.85*aSeed.z+.35*glint,.35+1.25*depth*depth,ambient);
  vSeed = aSeed.z;
  vLit = .5*glint*(1.-ambient);
  vFog = mix(life*(.48+.38*aSeed.y+.14*glint),
             .53*depth*smoothstep(0.,.16,depth)*(1.-smoothstep(.86,1.,depth)),ambient);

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
  const words = beats.map(el => [...el.querySelectorAll('.beat-word')]);
  const details = beats.map(el => el.querySelector('.beat-line'));
  const portrait = matchMedia('(max-width: 760px)');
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
  const opened = performance.now();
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
    const first = at === 0;
    const final = at === beats.length - 1;
    const entrance = first ? ramp(now - opened, 0, 780) : ramp(local, .06, .40);
    const departure = final ? 0 : ease(ramp(local, .67, .94));
    const detail = first ? ease(ramp(now - opened, 380, 980)) : ease(ramp(local, .28, .48));
    const el = beats[at];
    const distance = portrait.matches ? screen * .68 : screen * .35;
    const travel = (1 - ease(entrance)) * (first ? 32 : distance) - departure * distance;
    el.style.setProperty('--travel', `${travel}px`);
    el.style.opacity = 1 - departure;
    details[at].style.opacity = detail;
    const link = el.querySelector('.beat-on');
    if (link) link.style.opacity = detail;
    words[at].forEach((word, i, list) => {
      const offset = i / list.length * .58;
      word.style.opacity = ease(ramp(entrance, offset, offset + .42));
    });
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
