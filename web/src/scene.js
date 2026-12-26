// One set of plates plays every shot: an arch, a spine beside the text, a spine behind the cards, and the eye at the end.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const range = (v, a, b) => clamp((v - a) / (b - a)), smooth = (t) => t * t * (3 - 2 * t);
const COUNT = 132;

function plate() {
  const box = (s, h, r, path = new THREE.Path()) => { path.moveTo(-h + r, -h); path.lineTo(h - r, -h); path.quadraticCurveTo(h, -h, h, -h + r); path.lineTo(h, h - r); path.quadraticCurveTo(h, h, h - r, h); path.lineTo(-h + r, h); path.quadraticCurveTo(-h, h, -h, h - r); path.lineTo(-h, -h + r); path.quadraticCurveTo(-h, -h, -h + r, -h); return path; };
  const shape = box(1, 1, 0.34, new THREE.Shape()); shape.holes.push(box(1, 0.7, 0.3));
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.016, bevelSize: 0.016, bevelSegments: 2, curveSegments: 7 }); g.translate(0, 0, -0.011); return g;
}
/** A dark studio with a few softboxes. The plates are nearly black; everything seen on them is a reflection of this. */
function studio(renderer) {
  const s = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer);
  const light = (w, h, x, y, z, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  s.background = new THREE.Color(0x030303);
  light(2.2, 9, 7, 3, 3, 15); light(1.1, 8, -8, 1, 1, 6); light(9, 1.2, 0, 9, -1, 11); light(3, 3, -3, -8, 4, 1.4); light(1.4, 5, 2, 1, 9, 2.4); light(5, 1, -2, 3, -9, 5);
  const t = pm.fromScene(s, 0.012).texture; pm.dispose(); return t;
}

/* ---- where plate i sits in each shot: writes position, forward direction, roll and size into o ---- */
const SHOTS = {
  arch(i, t, p, o) {
    const u = i / (COUNT - 1), a = lerp(Math.PI * 1.16, -Math.PI * 0.16, u);
    o.p.set(Math.cos(a) * 4.15 + 0.1, Math.sin(a) * 3.7 - 4.75, Math.sin(a * 2 + 0.4) * 0.7);
    o.f.set(Math.sin(a) * 4.15, -Math.cos(a) * 3.7, Math.cos(a * 2 + 0.4) * -1.1); o.r = u * 2.3 + t * 0.09 + p * 1.1; o.s = 0.98;
  },
  spine(i, t, p, o) {
    const u = i / (COUNT - 1), y = lerp(9.5, -9.5, u) + p * 3.2 - 1.6;
    o.p.set(3.05 + Math.sin(y * 0.42 + 0.5) * 0.85, y, Math.cos(y * 0.35) * 0.8 + 0.6);
    o.f.set(-Math.cos(y * 0.42 + 0.5) * 0.357, -1, Math.sin(y * 0.35) * 0.28); o.r = 0.5 + u * 4.2 + t * 0.07 + p * 1.4; o.s = 1.32;
  },
  column(i, t, p, o) {
    const u = i / (COUNT - 1), y = lerp(10, -10, u) + p * 5 - 2.5;
    o.p.set(-0.55 + Math.sin(y * 0.3 + 1.2) * 0.42, y, -0.6 + Math.sin(y * 0.4) * 0.6);
    o.f.set(-Math.cos(y * 0.3 + 1.2) * 0.126, -1, -Math.cos(y * 0.4) * 0.24); o.r = 0.15 + u * 3.1 + t * 0.06 + p * 1.2; o.s = 1.15;
  },
  eye(i, t, p, o) {
    const u = i / (COUNT - 1), z = lerp(7.2, -13, u);
    o.p.set(Math.sin(u * 5 + t * 0.12) * 0.22 * (1 - u), Math.cos(u * 4 + t * 0.1) * 0.18 * (1 - u), z);
    o.f.set(0, 0, -1); o.r = u * 7.4 + t * 0.075 + p * 0.9; o.s = lerp(3.1, 2.25, u);
  },
};

/** `film` ({ w, h, shot }) is for the X kit: a fixed size, the time given to frame(), and the shot it returns instead of the page scroll. */
export function mount(canvas, { small, still, film }) {
  let renderer; try { renderer = new THREE.WebGLRenderer({ canvas, antialias: small, powerPreference: 'high-performance' }); } catch { return null; }
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.setClearColor(0x050506);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(34, 1, 0.1, 60); scene.fog = new THREE.Fog(0x050506, 9, 24);
  scene.environment = studio(renderer);
  const mat = new THREE.MeshStandardMaterial({ color: 0x9c9da0, metalness: 1, roughness: 0.27 }), mesh = new THREE.InstancedMesh(plate(), mat, COUNT);
  mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(mesh);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.62, 48, 32), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.06 })); ball.position.z = -4.6; scene.add(ball);

  // Light falling through the room behind the plates.
  const beams = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: 0 }, k: { value: 1 }, a: { value: 1.6 } },
    vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,1.,1.); }',
    fragmentShader: `varying vec2 v; uniform float t,k,a;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float ray(float x,float c,float w){ float d=(x-c)/w; return exp(-d*d); }
      void main(){ float y=1.-v.y, x=(v.x-.5)*a; float b=0.;
        b+=ray(x+y*.10,-.16+sin(t*.11)*.05,.10+y*.07)*.85; b+=ray(x-y*.34, .30+sin(t*.09+2.)*.06,.055+y*.05)*.75;
        b+=ray(x-y*.52, .42+sin(t*.07+4.)*.05,.03+y*.04)*.5; b+=ray(x+y*.30,-.62+sin(t*.08+1.)*.05,.12+y*.08)*.28;
        b*=mix(1.,.18,smoothstep(.0,1.,y)); float vig=smoothstep(1.15,.25,length(vec2(x*.72,v.y-.62)));
        vec3 c=vec3(.0196,.0196,.0225)+vec3(.255,.257,.262)*b*vig*k; c+=(h(gl_FragCoord.xy+fract(t))-.5)*.012; gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` }));
  beams.renderOrder = -2; beams.frustumCulled = false; scene.add(beams);

  const N = small ? 60 : 150, dp = new Float32Array(N * 3), ds = new Float32Array(N); for (let i = 0; i < N; i++) { dp.set([(Math.random() - 0.5) * 15, (Math.random() - 0.5) * 9, Math.random() * 7 - 2], i * 3); ds[i] = Math.random(); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('s', new THREE.BufferAttribute(ds, 1));
  const dust = new THREE.Points(dg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, y: { value: 0 }, d: { value: 1 } },
    vertexShader: 'attribute float s; uniform float t,y,d; varying float o; void main(){ vec3 p=position; p.x+=sin(t*.12+s*40.)*.3; p.y=mod(p.y+t*.05*(.4+s)+y*(.5+s)+4.5,9.)-4.5; vec4 m=viewMatrix*vec4(p+vec3(cameraPosition.xy,cameraPosition.z-9.),1.); gl_Position=projectionMatrix*m; gl_PointSize=(1.2+pow(s,6.)*13.)*d*(9./-m.z); o=mix(.5,.13,pow(s,3.)); }',
    fragmentShader: 'varying float o; void main(){ float r=length(gl_PointCoord-.5); gl_FragColor=vec4(vec3(.86),smoothstep(.5,.1,r)*o);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); dust.frustumCulled = false; scene.add(dust);

  let composer = null, bloom;
  if (!small) { composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })); composer.addPass(new RenderPass(scene, cam)); bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.34, 0.75, 0.72); composer.addPass(bloom); composer.addPass(new OutputPass()); }
  let W = 0, H = 0, wide = true, q = small ? 1.5 : 1.6;
  const size = () => { W = film ? film.w : innerWidth; H = film ? film.h : canvas.clientHeight || innerHeight; const d = film ? 1 : Math.min(devicePixelRatio, q); renderer.setPixelRatio(d); renderer.setSize(W, H, false); composer?.setPixelRatio(d); composer?.setSize(W, H); cam.aspect = W / H; wide = cam.aspect > 1; beams.material.uniforms.a.value = cam.aspect; dust.material.uniforms.d.value = d; };
  size(); let resized = 0; addEventListener('resize', () => { clearTimeout(resized); resized = setTimeout(() => { size(); dirty = true; }, 80); });

  canvas.addEventListener('webglcontextlost', () => { delete canvas.dataset.on; lost = true; }); let lost = false;
  const A = { p: new THREE.Vector3(), f: new THREE.Vector3(), r: 0, s: 1 }, B = { p: new THREE.Vector3(), f: new THREE.Vector3(), r: 0, s: 1 };
  const up = new THREE.Vector3(0, 0, 1), qa = new THREE.Quaternion(), roll = new THREE.Quaternion(), sc = new THREE.Vector3(), M = new THREE.Matrix4(), Z = new THREE.Vector3(0, 0, 1);
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 }; if (matchMedia('(hover:hover)').matches) addEventListener('pointermove', (e) => { mouse.tx = e.clientX / innerWidth - 0.5; mouse.ty = e.clientY / innerHeight - 0.5; }, { passive: true });

  const $ = (s) => document.querySelector(s), S = { hero: $('#top'), why: $('#why'), how: $('#how'), end: $('#end') };
  /** Where the page is, as one shot (or a blend of two) with a brightness. */
  function direct() {
    const v = innerHeight, r = (e) => e.getBoundingClientRect(), why = r(S.why), how = r(S.how), end = r(S.end), y = -r(S.hero).top;
    if (end.top < v) { const p = range(-end.top, -v, Math.max(1, end.height - v)); return { a: 'eye', p, gain: smooth(range(p, 0.05, 0.5)) * 0.8, beam: 0 }; }
    if (how.top < v * 0.55) { const p = range(-how.top, -v * 0.55, how.height); return { a: 'column', p, gain: smooth(range(p, 0.01, 0.2)) * (1 - smooth(range(p, 0.5, 0.7))) * (cam.aspect > 1.4 ? 1 : 0.4), beam: range(p, 0.75, 1) * 0.35 }; }
    const m = smooth(range(y, v * 0.06, S.why.offsetTop + v * 0.02)), p = range(y, S.why.offsetTop - v, S.why.offsetTop + why.height);
    return { a: 'arch', b: 'spine', m, p, gain: (1 - smooth(range(-why.top, why.height - v * 0.95, why.height - v * 0.6))) * lerp(1, wide ? 1 : 0.5, m), beam: lerp(1, 0.25, m), q: range(y, 0, v) };
  }

  // Slow graphics chip: draw fewer pixels first, then leave the glow out.
  let slow = 0, seen = 0; const pace = (ms) => { if (ms > 200) return; seen++; if (ms > 25) slow++; if (seen < 50) return; if (slow > 12) { if (Math.min(devicePixelRatio, q) > 0.8) { q = Math.max(0.75, Math.min(devicePixelRatio, q) * 0.78); size(); } else if (bloom?.enabled) bloom.enabled = false; } seen = slow = 0; };
  let t = 0, last = 0, dirty = true, sy = -1, quiet = 0;
  function frame(now) {
    if (lost) return; if (film) { t = now / 1000; return render(film.shot(t), 0); }
    const dt = Math.min(0.05, (now - last) / 1000 || 0), y = scrollY; if (y !== sy) { quiet = 0; dirty = true; } else quiet += dt;
    if (still && !dirty) return; if (quiet > 1 && now - last < 30 && !dirty) return; // 30 fps while nobody scrolls
    if (quiet === 0) pace(now - last); last = now; sy = y; dirty = false; if (!still) t += dt;
    mouse.x += (mouse.tx - mouse.x) * 0.05; mouse.y += (mouse.ty - mouse.y) * 0.05;
    render(direct(), y);
  }
  function render(d, y) {
    mesh.visible = d.gain > 0.004; ball.visible = d.a === 'eye' && mesh.visible;
    if (mesh.visible) {
      const fa = SHOTS[d.a], fb = d.b && d.m > 0 ? SHOTS[d.b] : null;
      for (let i = 0; i < COUNT; i++) {
        fa(i, t, d.p, A); if (fb) { const k = smooth(clamp(d.m * 1.5 - (i / COUNT) * 0.5)); fb(i, t, d.p, B); A.p.lerp(B.p, k); A.f.normalize().lerp(B.f.normalize(), k); A.r = lerp(A.r, B.r, k); A.s = lerp(A.s, B.s, k); }
        qa.setFromUnitVectors(up, A.f.normalize()); qa.multiply(roll.setFromAxisAngle(Z, A.r)); sc.setScalar(A.s); mesh.setMatrixAt(i, M.compose(A.p, qa, sc));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    const m = d.m || 0, eye = d.a === 'eye';
    if (eye) { cam.position.set(mouse.x * 0.5, -mouse.y * 0.4, lerp(8.6, 5.2, smooth(d.p))); cam.lookAt(0, 0, -4.6); cam.fov = wide ? 40 : 62; }
    else { const back = d.a === 'arch' ? lerp(wide ? 12 : 19, wide ? 9 : 14, m) : wide ? 9 : 14; cam.position.set(mouse.x * 0.7 + (d.a === 'arch' ? Math.sin(m * Math.PI) * 1.6 : 0), -mouse.y * 0.5 + (wide ? 0 : d.a === 'arch' ? lerp(-0.6, 0, m) : 0), back); cam.lookAt(d.a === 'arch' ? Math.sin(m * Math.PI) * 0.7 : 0, 0, 0); cam.fov = 34; }
    cam.updateProjectionMatrix(); scene.environmentIntensity = d.gain * (eye ? 0.62 : 0.95) * (small ? 2.3 : 1);
    scene.environmentRotation.set(mouse.y * 0.5 + (eye ? d.p * 0.5 : m * 1.1), t * 0.1 + d.p * 2.2 + mouse.x * 0.9 + (wide || eye ? 0 : 0.9), eye ? t * 0.05 : 0.2);
    ball.position.x = mouse.x * 0.25; ball.position.y = -mouse.y * 0.2; scene.fog.near = eye ? 8 : 9; scene.fog.far = eye ? 21 : 24;
    beams.material.uniforms.t.value = t; beams.material.uniforms.k.value = d.beam; dust.material.uniforms.t.value = t; dust.material.uniforms.y.value = y * 0.0012;
    composer ? composer.render() : renderer.render(scene, cam);
    if (!canvas.dataset.on) canvas.dataset.on = '1';
  }
  return { frame };
}
