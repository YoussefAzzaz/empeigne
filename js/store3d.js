// Boutique Empeigne en 3D : une seule scène, un seul contexte WebGL,
// trois points de vue (parcours, cabine, atelier). Les animations
// sont pilotées depuis main.js (GSAP) via l'objet `state`.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Les reflets spéculaires très fins peuvent dépasser la limite du half-float
// (Inf) : le bloom les étale alors en grandes zones noires. On borne avant.
const ClampShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */`varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      bool bad = any(isnan(c.rgb)) || any(isinf(c.rgb)) || c.r != c.r || c.g != c.g || c.b != c.b;
      vec3 rgb = bad ? vec3(0.0) : min(max(c.rgb, vec3(0.0)), vec3(24.0));
      gl_FragColor = vec4(rgb, 1.0);
    }`,
};

const MODEL_URLS = [
  'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/MaterialsVariantsShoe/glTF/MaterialsVariantsShoe.gltf',
  'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/MaterialsVariantsShoe/glTF/MaterialsVariantsShoe.gltf',
];

const WARM = new THREE.Color('#ffd9b0');
const ORANGE = new THREE.Color('#ff5a1f');
const COOL = new THREE.Color('#9fb6ff');
const smooth = THREE.MathUtils.smoothstep;
const clamp = THREE.MathUtils.clamp;

/* ------------------------------------------------------------------
   Recoloration de la texture d'origine en trois zones :
   tige (maille saturée), renforts/lacets (gris sombres), semelle (clairs)
------------------------------------------------------------------- */
const RECOLOR = /* glsl */`
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  vec3 src = sampledDiffuseColor.rgb;
  float mx = max( src.r, max( src.g, src.b ) );
  float mn = min( src.r, min( src.g, src.b ) );
  float sat = ( mx - mn ) / max( mx, 1e-4 );
  float lum = dot( src, vec3( 0.2126, 0.7152, 0.0722 ) );
  float mU = smoothstep( 0.30, 0.60, sat );
  float lite = smoothstep( 0.12, 0.30, lum );
  float mS = ( 1.0 - mU ) * lite;
  float mA = ( 1.0 - mU ) * ( 1.0 - lite );
  float dU = clamp( lum / 0.16, 0.0, 2.0 );
  float dA = clamp( lum / 0.035, 0.0, 2.5 );
  float dS = clamp( lum / 0.70, 0.0, 1.3 );
  vec3 rec = rcU * mix( 1.0, dU, 0.85 ) * mU + rcA * mix( 1.0, dA, 0.6 ) * mA + rcS * mix( 1.0, dS, 0.9 ) * mS;
  diffuseColor.rgb *= rec * rcGlow;
  diffuseColor.a *= sampledDiffuseColor.a;
#endif`;

function shoeMaterial(base) {
  const m = base.clone();
  const u = {
    uUpper: { value: new THREE.Color('#e9e5dd') },
    uAccent: { value: new THREE.Color('#ff5a1f') },
    uSole: { value: new THREE.Color('#f4f1ec') },
    uGlow: { value: 1 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uUpper; uniform vec3 uAccent; uniform vec3 uSole; uniform float uGlow;
#define rcU uUpper
#define rcA uAccent
#define rcS uSole
#define rcGlow uGlow`)
      .replace('#include <map_fragment>', RECOLOR);
  };
  m.customProgramCacheKey = () => 'shoe-uniform';
  m.userData.u = u;
  return m;
}

function instancedShoeMaterial(base) {
  const m = base.clone();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aUpper; attribute vec3 aAccent; attribute vec3 aSole; attribute float aGlow;
varying vec3 vUpper; varying vec3 vAccent; varying vec3 vSole; varying float vGlow;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vUpper = aUpper; vAccent = aAccent; vSole = aSole; vGlow = aGlow;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vUpper; varying vec3 vAccent; varying vec3 vSole; varying float vGlow;
#define rcU vUpper
#define rcA vAccent
#define rcS vSole
#define rcGlow vGlow`)
      .replace('#include <map_fragment>', RECOLOR);
  };
  m.customProgramCacheKey = () => 'shoe-instanced';
  return m;
}

export function setShoeColors(mat, cols) {
  const u = mat.userData.u;
  u.uUpper.value.set(cols[0]);
  u.uAccent.value.set(cols[1]);
  u.uSole.value.set(cols[2]);
}

/* ------------------------------------------------------------------
   Textures dessinées au canvas
------------------------------------------------------------------- */
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function seeded(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function slabTex(seed = 7) {
  const rnd = seeded(seed);
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 360; i++) {
      const x = rnd() * w, y = rnd() * h, r = 4 + rnd() * 38, a = rnd() * 0.05;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.fillStyle = 'rgba(0,0,0,.55)';
    [0, h / 2].forEach((y) => g.fillRect(0, y, w, 2));
    [0, w / 2].forEach((x) => g.fillRect(x, 0, 2, h));
    g.fillStyle = 'rgba(255,255,255,.35)';
    [2, h / 2 + 2].forEach((y) => g.fillRect(0, y, w, 1));
  });
}

function panelTex() {
  return canvasTex(256, 256, (g, w, h) => {
    const lg = g.createLinearGradient(0, 0, 0, h);
    lg.addColorStop(0, '#ffffff'); lg.addColorStop(0.5, '#d8cec3'); lg.addColorStop(1, '#7d7369');
    g.fillStyle = lg; g.fillRect(0, 0, w, h);
    const rg = g.createRadialGradient(w / 2, h * 0.15, 8, w / 2, h * 0.45, w * 0.8);
    rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(1, 'rgba(0,0,0,.45)');
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
  });
}

function blobTex() {
  return canvasTex(128, 128, (g, w, h) => {
    const rg = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    rg.addColorStop(0, 'rgba(0,0,0,.75)'); rg.addColorStop(0.45, 'rgba(0,0,0,.35)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
  }, false);
}

function setStretch(g, v) { try { g.fontStretch = v; } catch (e) { /* non pris en charge */ } }

function neonTex(text) {
  return canvasTex(1024, 256, (g, w, h) => {
    g.font = '800 150px Archivo, sans-serif';
    setStretch(g, 'expanded');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.shadowColor = 'rgba(255,255,255,.95)';
    g.shadowBlur = 26;
    g.strokeStyle = '#ffffff'; g.lineWidth = 7;
    g.strokeText(text, w / 2, h / 2 + 8);
    g.shadowBlur = 6;
    g.fillStyle = 'rgba(255,255,255,.55)';
    g.fillText(text, w / 2, h / 2 + 8);
    g.strokeText(text, w / 2, h / 2 + 8);
  });
}

function signTex(num, label) {
  return canvasTex(768, 192, (g, w, h) => {
    g.fillStyle = '#16130f'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,240,220,.16)'; g.lineWidth = 4; g.strokeRect(10, 10, w - 20, h - 20);
    g.textBaseline = 'middle';
    g.fillStyle = '#ff6a33';
    g.font = '500 54px "Geist Mono", monospace';
    g.fillText(num, 52, h / 2 + 2);
    g.fillStyle = '#f6efe4';
    g.font = '700 80px Archivo, sans-serif';
    setStretch(g, 'semi-expanded');
    g.fillText(label, 186, h / 2 + 4);
  });
}

function bladeTex() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#15120f';
    g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,240,220,.35)'; g.lineWidth = 8; g.stroke();
    g.fillStyle = '#ff5a1f';
    g.beginPath(); g.arc(w / 2, h * 0.36, 62, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f6efe4';
    g.beginPath(); g.roundRect(w / 2 - 128, h * 0.53, 256, 34, 17); g.fill();
    g.font = '800 54px Archivo, sans-serif'; setStretch(g, 'expanded');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Empeigne', w / 2, h * 0.72);
  });
}

/* ------------------------------------------------------------------
   Chargement du modèle (avec miroir de secours)
------------------------------------------------------------------- */
function loadModel(manager) {
  const loader = new GLTFLoader(manager);
  return new Promise((resolve, reject) => {
    let i = 0;
    const next = (err) => {
      if (i >= MODEL_URLS.length) { reject(err || new Error('Modèle introuvable')); return; }
      loader.load(MODEL_URLS[i++], resolve, undefined, next);
    };
    next();
  });
}

function prepShoe(gltf) {
  gltf.scene.updateMatrixWorld(true);
  const mesh = gltf.scene.getObjectByProperty('isMesh', true);
  const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const c = bb.getCenter(new THREE.Vector3());
  geo.translate(-c.x, -bb.min.y, -c.z);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const size = geo.boundingBox.getSize(new THREE.Vector3());
  const geoC = geo.clone().translate(0, -size.y / 2, 0);
  geoC.computeBoundingBox();
  geoC.computeBoundingSphere();
  return { geo, geoC, size, base: mesh.material };
}

/* ------------------------------------------------------------------
   Création de la boutique
------------------------------------------------------------------- */
export async function createStore({ canvas, products = [], quality = 'high', onProgress = () => {} } = {}) {
  const low = quality === 'low';

  // Polices pour les enseignes (sans bloquer plus de 2,5 s)
  await Promise.race([
    Promise.all([
      document.fonts.load('800 150px Archivo'),
      document.fonts.load('700 80px Archivo'),
      document.fonts.load('500 54px "Geist Mono"'),
    ]).catch(() => {}),
    new Promise((r) => setTimeout(r, 2500)),
  ]);

  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: low, alpha: true, powerPreference: 'high-performance', stencil: false,
  });
  const dpr = Math.min(window.devicePixelRatio || 1, low ? 1 : 1.25);
  renderer.setPixelRatio(dpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);

  const manager = new THREE.LoadingManager();
  manager.onProgress = (_url, loaded, total) => onProgress(total ? loaded / total : 0);
  const gltf = await loadModel(manager);
  const shoe = prepShoe(gltf);
  const SH = shoe.size.y;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b0a09');
  scene.fog = new THREE.FogExp2('#0b0a09', 0.03);
  const world = new THREE.Group();
  scene.add(world);

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitPlane = new THREE.PlaneGeometry(1, 1);
  const tmpC = new THREE.Color();

  /* ---------- matériaux ---------- */
  const slab = slabTex(7);
  const floorMap = slab.clone(); floorMap.wrapS = floorMap.wrapT = THREE.RepeatWrapping; floorMap.repeat.set(8 / 2.4, 22 / 2.4);
  const walkMap = slab.clone(); walkMap.wrapS = walkMap.wrapT = THREE.RepeatWrapping; walkMap.repeat.set(30 / 2.4, 7 / 2.4);

  const M = {
    floor: new THREE.MeshStandardMaterial({ color: '#2b2723', roughness: 0.3, metalness: 0, map: floorMap }),
    wall: new THREE.MeshStandardMaterial({ color: '#2b2723', roughness: 0.9 }),
    ceil: new THREE.MeshStandardMaterial({ color: '#0d0c0b', roughness: 1 }),
    facade: new THREE.MeshStandardMaterial({ color: '#1b1917', roughness: 0.8 }),
    sidewalk: new THREE.MeshStandardMaterial({ color: '#232220', roughness: 0.62, map: walkMap }),
    road: new THREE.MeshStandardMaterial({ color: '#0f1012', roughness: 0.45 }),
    frame: new THREE.MeshStandardMaterial({ color: '#121110', roughness: 0.6 }),
    oak: new THREE.MeshStandardMaterial({ color: '#a07b51', roughness: 0.55 }),
    oakLight: new THREE.MeshStandardMaterial({ color: '#b99872', roughness: 0.5 }),
    plinth: new THREE.MeshStandardMaterial({ color: '#b5ab9e', roughness: 0.6 }),
    concrete: new THREE.MeshStandardMaterial({ color: '#3a3632', roughness: 0.85 }),
    metal: new THREE.MeshStandardMaterial({ color: '#2a2725', roughness: 0.32, metalness: 0.85 }),
    leather: new THREE.MeshStandardMaterial({ color: '#3b2a21', roughness: 0.55 }),
    glass: new THREE.MeshStandardMaterial({
      color: '#b8c8d0', roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.1, depthWrite: false, envMapIntensity: 2,
    }),
    led: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    panel: new THREE.MeshBasicMaterial({ color: 0xffffff, map: panelTex() }),
    blob: new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, color: 0xffffff }),
    curtain: new THREE.MeshStandardMaterial({ color: '#5c2112', roughness: 0.78 }),
    bulb: new THREE.MeshBasicMaterial({ color: WARM.clone().multiplyScalar(4) }),
  };
  M.blob.polygonOffset = true; M.blob.polygonOffsetFactor = -2;

  const add = (mesh, parent = world) => { parent.add(mesh); return mesh; };
  const box = (w, h, d, mat, x, y, z, parent) => {
    const m = new THREE.Mesh(unitBox, mat);
    m.scale.set(w, h, d); m.position.set(x, y, z);
    return add(m, parent);
  };

  /* ---------- sol, murs, plafond ---------- */
  const floor = add(new THREE.Mesh(new THREE.PlaneGeometry(8, 22), M.floor));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -5); floor.receiveShadow = true;
  const wallL = add(new THREE.Mesh(new THREE.PlaneGeometry(22, 3.6), M.wall));
  wallL.rotation.y = Math.PI / 2; wallL.position.set(-4, 1.8, -5);
  const wallR = add(new THREE.Mesh(new THREE.PlaneGeometry(22, 3.6), M.wall));
  wallR.rotation.y = -Math.PI / 2; wallR.position.set(4, 1.8, -5);
  const wallB = add(new THREE.Mesh(new THREE.PlaneGeometry(8, 3.6), M.wall));
  wallB.position.set(0, 1.8, -16);
  const ceil = add(new THREE.Mesh(new THREE.PlaneGeometry(8, 22), M.ceil));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 3.6, -5);
  // plinthes lumineuses au ras du sol (lignes de LED)
  const baseLedMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  box(0.02, 0.012, 21.6, baseLedMat, -3.985, 0.04, -5);
  box(0.02, 0.012, 21.6, baseLedMat, 3.985, 0.04, -5);

  /* ---------- rue et façade ---------- */
  const sidewalk = add(new THREE.Mesh(new THREE.PlaneGeometry(30, 7), M.sidewalk));
  sidewalk.rotation.x = -Math.PI / 2; sidewalk.position.set(0, 0, 9.8);
  const road = add(new THREE.Mesh(new THREE.PlaneGeometry(60, 30), M.road));
  road.rotation.x = -Math.PI / 2; road.position.set(0, -0.12, 28.3);
  box(30, 0.12, 0.25, M.concrete, 0, -0.06, 13.3);

  const FZ = 6.15; // centre de l'épaisseur de façade (6.0 → 6.3)
  const fx = (x0, x1, y0, y1) => box(x1 - x0, y1 - y0, 0.3, M.facade, (x0 + x1) / 2, (y0 + y1) / 2, FZ);
  fx(-12, -1.15, 0, 5.4);   // gauche
  fx(-1.15, 1.15, 2.7, 5.4); // linteau de porte
  fx(1.15, 1.65, 0, 5.4);   // trumeau
  fx(1.65, 3.7, 0, 0.5);    // allège vitrine
  fx(1.65, 3.7, 2.55, 5.4); // dessus vitrine
  fx(3.7, 12, 0, 5.4);      // droite
  // bandeau d'enseigne
  box(6.4, 0.86, 0.08, M.frame, 0.6, 3.25, 6.34);
  // encadrements métal
  box(2.42, 0.06, 0.34, M.metal, 0, 2.73, FZ);
  box(0.06, 2.7, 0.34, M.metal, -1.18, 1.35, FZ);
  box(0.06, 2.7, 0.34, M.metal, 1.18, 1.35, FZ);
  box(2.17, 0.05, 0.34, M.metal, 2.675, 2.575, FZ);
  box(2.17, 0.05, 0.34, M.metal, 2.675, 0.475, FZ);
  // vitre de vitrine
  const shopWindow = add(new THREE.Mesh(unitPlane, M.glass));
  shopWindow.scale.set(2.05, 2.05, 1); shopWindow.position.set(2.675, 1.525, 6.12);
  shopWindow.renderOrder = 2;

  // portes coulissantes
  const doorGeo = new THREE.BoxGeometry(1.15, 2.68, 0.025);
  const mkDoor = (x) => {
    const g = new THREE.Group(); g.position.set(x, 1.34, 5.95);
    const pane = new THREE.Mesh(doorGeo, M.glass); pane.renderOrder = 2; g.add(pane);
    box(1.15, 0.05, 0.04, M.metal, 0, 1.315, 0, g);
    box(1.15, 0.05, 0.04, M.metal, 0, -1.315, 0, g);
    const hx = x < 0 ? 0.47 : -0.47;
    box(0.025, 0.9, 0.05, M.metal, hx, 0, 0.04, g);
    return add(g);
  };
  const doorL = mkDoor(-0.575);
  const doorR = mkDoor(0.575);

  // lumière rasante sur la façade (fausse projection additive) + petits projecteurs au sol
  const washTex = canvasTex(128, 256, (g, w, h) => {
    const lg = g.createLinearGradient(0, h, 0, 0);
    lg.addColorStop(0, 'rgba(255,255,255,.95)'); lg.addColorStop(0.3, 'rgba(255,255,255,.4)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg; g.fillRect(0, 0, w, h);
    const hg = g.createLinearGradient(0, 0, w, 0);
    hg.addColorStop(0, 'rgba(0,0,0,1)'); hg.addColorStop(0.5, 'rgba(0,0,0,0)'); hg.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = hg; g.fillRect(0, 0, w, h);
  });
  const washMat = new THREE.MeshBasicMaterial({ map: washTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0x000000 });
  [[-1.95, 1.3], [1.4, 0.62], [4.35, 1.3], [-5.2, 1.3]].forEach(([x, w]) => {
    const wash = add(new THREE.Mesh(unitPlane, washMat));
    wash.scale.set(w, 3.1, 1); wash.position.set(x, 1.55, 6.305);
    box(0.14, 0.05, 0.09, M.metal, x, 0.025, 6.37);
  });

  // enseigne néon
  const neonTexture = neonTex('Empeigne');
  const neonMat = new THREE.MeshBasicMaterial({
    map: neonTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0x000000,
  });
  const neonFront = add(new THREE.Mesh(unitPlane, neonMat));
  neonFront.scale.set(3.6, 0.9, 1); neonFront.position.set(0.6, 3.25, 6.39);

  // enseigne drapeau
  const blade = add(new THREE.Group());
  blade.position.set(-2.75, 3.25, 6.3);
  box(0.035, 0.035, 0.8, M.metal, 0, 0.44, 0.4, blade);
  const bladeMap = bladeTex();
  bladeMap.center.set(0.5, 0.5);
  bladeMap.rotation = Math.PI / 2;
  const bladeFace = new THREE.MeshBasicMaterial({ map: bladeMap, color: 0x000000 });
  const bladeDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 48), [M.frame, bladeFace, bladeFace]);
  bladeDisc.position.set(0, 0, 0.62);
  bladeDisc.rotation.set(Math.PI / 2, 0, 0);
  bladeDisc.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), 0.4);
  blade.add(bladeDisc);

  // lampadaire
  const lamp = add(new THREE.Group());
  lamp.position.set(-7.4, 0, 10.6);
  box(0.12, 5.2, 0.12, M.metal, 0, 2.6, 0, lamp);
  box(0.9, 0.08, 0.1, M.metal, 0.45, 5.15, 0, lamp);
  const lampHead = box(0.5, 0.06, 0.24, new THREE.MeshBasicMaterial({ color: COOL.clone().multiplyScalar(3) }), 0.85, 5.08, 0, lamp);
  const streetLight = new THREE.SpotLight(COOL, 0, 0, 0.6, 1, 1.25);
  streetLight.position.set(-4.6, 6.4, 11.2);
  streetLight.target.position.set(-1.2, 0, 8.4);
  world.add(streetLight, streetLight.target);
  lampHead.userData.base = 3;

  /* ---------- vitrine : sneaker géante ---------- */
  box(1.5, 0.5, 0.9, M.plinth, 2.675, 0.25, 5.35).receiveShadow = true;
  const vitrineBack = add(new THREE.Mesh(unitPlane, new THREE.MeshBasicMaterial({ map: panelTex(), color: 0x000000 })));
  vitrineBack.scale.set(2.1, 2.1, 1); vitrineBack.position.set(2.675, 1.53, 4.72);
  const vitrineMat = shoeMaterial(shoe.base);
  setShoeColors(vitrineMat, ['#e9e5dd', '#ff5a1f', '#f4f1ec']);
  const vitrineTurn = add(new THREE.Group());
  vitrineTurn.position.set(2.675, 0.5, 5.35);
  const vitrineShoe = new THREE.Mesh(shoe.geo, vitrineMat);
  vitrineShoe.scale.setScalar(4.4);
  vitrineShoe.castShadow = true;
  vitrineTurn.add(vitrineShoe);
  const vitrinePick = add(new THREE.Mesh(unitBox, new THREE.MeshBasicMaterial()));
  vitrinePick.visible = false;
  const vw = Math.max(shoe.size.x, shoe.size.z) * 4.5;
  vitrinePick.scale.set(vw, SH * 4.5, vw);
  vitrinePick.position.set(2.675, 0.5 + SH * 2.2, 5.35);

  /* ---------- rayons et niches ---------- */
  const nicheDefs = [];
  const bays = [
    { side: -1, cols: [0.35, -0.55, -1.45, -2.35], cat: 'classiques' },
    { side: 1, cols: [-2.25, -3.15, -4.05, -4.95], cat: 'saison' },
    { side: -1, cols: [-5.05, -5.95, -6.85, -7.75], cat: 'editions' },
  ];
  const rowsY = low ? [1.32] : [1.02, 1.62];
  return buildRest();

  // La suite est isolée dans une fonction pour garder la lecture linéaire.
  async function buildRest() {
    const catalog = products;
    bays.forEach((b, bi) => {
      const items = catalog.filter((p) => p.cat === b.cat);
      b.cols.forEach((z, ci) => {
        rowsY.forEach((y, ri) => {
          const p = items[(ci + ri * 2) % Math.max(items.length, 1)];
          nicheDefs.push({
            pos: new THREE.Vector3(b.side * 4, y, z),
            normal: new THREE.Vector3(-b.side, 0, 0),
            bay: bi, product: p ? p.id : null, cols: p ? p.cols : ['#ccc', '#999', '#eee'],
            tilt: ri ? 0.35 : -0.12,
          });
        });
      });
    });
    // le mur du fond : les 12 coloris
    catalog.forEach((p, i) => {
      const col = i % 4, row = 2 - Math.floor(i / 4);
      nicheDefs.push({
        pos: new THREE.Vector3(-1.5 + col, 0.86 + row * 0.6, -16),
        normal: new THREE.Vector3(0, 0, 1), bay: 3, product: p.id, cols: p.cols, tilt: 0,
      });
    });

    const N = nicheDefs.length;
    const frames = new THREE.InstancedMesh(unitBox, M.frame, N * 4);
    const shelves = new THREE.InstancedMesh(unitBox, M.oak, N);
    const panels = new THREE.InstancedMesh(unitPlane, M.panel, N);
    const leds = new THREE.InstancedMesh(unitBox, M.led, N);
    const blobs = new THREE.InstancedMesh(unitPlane, M.blob, N);
    const picks = new THREE.InstancedMesh(unitBox, new THREE.MeshBasicMaterial(), N);
    picks.visible = false;

    const iGeo = new THREE.BufferGeometry();
    iGeo.setAttribute('position', shoe.geo.attributes.position);
    iGeo.setAttribute('normal', shoe.geo.attributes.normal);
    iGeo.setAttribute('uv', shoe.geo.attributes.uv);
    iGeo.setIndex(shoe.geo.index);
    iGeo.boundingBox = shoe.geo.boundingBox; iGeo.boundingSphere = shoe.geo.boundingSphere;
    const aU = new Float32Array(N * 3), aA = new Float32Array(N * 3), aS = new Float32Array(N * 3), aG = new Float32Array(N).fill(1);
    iGeo.setAttribute('aUpper', new THREE.InstancedBufferAttribute(aU, 3));
    iGeo.setAttribute('aAccent', new THREE.InstancedBufferAttribute(aA, 3));
    iGeo.setAttribute('aSole', new THREE.InstancedBufferAttribute(aS, 3));
    iGeo.setAttribute('aGlow', new THREE.InstancedBufferAttribute(aG, 1));
    const shoes = new THREE.InstancedMesh(iGeo, instancedShoeMaterial(shoe.base), N);

    const W = 0.82, H = 0.46, D = 0.3, T = 0.025;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qa = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0), tg = new THREE.Vector3(), basis = new THREE.Matrix4();
    const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    nicheDefs.forEach((d, i) => {
      tg.crossVectors(up, d.normal);
      basis.makeBasis(tg, up, d.normal);
      q.setFromRotationMatrix(basis);
      const place = (mesh, idx, lx, ly, lz, sx, sy, sz, rot = q) => {
        p.copy(d.pos).addScaledVector(tg, lx).addScaledVector(up, ly).addScaledVector(d.normal, lz);
        m4.compose(p, rot, s.set(sx, sy, sz));
        mesh.setMatrixAt(idx, m4);
      };
      place(panels, i, 0, 0, 0.012, W, H, 1);
      place(frames, i * 4, 0, H / 2 + T / 2, D / 2, W + 2 * T, T, D);
      place(frames, i * 4 + 1, 0, -H / 2 - T / 2, D / 2, W + 2 * T, T, D);
      place(frames, i * 4 + 2, -W / 2 - T / 2, 0, D / 2, T, H, D);
      place(frames, i * 4 + 3, W / 2 + T / 2, 0, D / 2, T, H, D);
      place(shelves, i, 0, -H / 2 + 0.01, D / 2, W, 0.02, D);
      place(leds, i, 0, H / 2 - 0.006, D - 0.03, W * 0.94, 0.008, 0.012);
      qa.copy(q).multiply(flat);
      place(blobs, i, 0, -H / 2 + 0.0215, D * 0.5, 0.42, 0.2, 1, qa);
      // chaussure : côté propre (local -z) tourné vers l'allée
      qa.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(up, Math.PI + d.tilt));
      place(shoes, i, 0, -H / 2 + 0.02, D * 0.5, 1.2, 1.2, 1.2, qa);
      place(picks, i, 0, -H / 2 + 0.02 + SH * 0.6, D * 0.5, 0.42, SH * 1.3, 0.24);
      tmpC.set(d.cols[0]); aU.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
      tmpC.set(d.cols[1]); aA.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
      tmpC.set(d.cols[2]); aS.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
      panels.setColorAt(i, tmpC.setRGB(0, 0, 0));
      leds.setColorAt(i, tmpC.setRGB(0, 0, 0));
    });
    [frames, shelves, panels, leds, blobs, shoes, picks].forEach((m) => { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); world.add(m); });
    blobs.renderOrder = 1;

    /* ---------- enseignes suspendues ---------- */
    const signDefs = [
      { num: '01', label: 'Classiques', x: -3.05, z: 1.2 },
      { num: '02', label: 'Saison', x: 3.05, z: -1.35 },
      { num: '03', label: 'Éditions', x: -3.05, z: -4.2 },
    ];
    const signMats = [];
    signDefs.forEach((sd) => {
      const tex = signTex(sd.num, sd.label);
      const face = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000 });
      signMats.push(face);
      const sign = new THREE.Mesh(unitBox, [M.frame, M.frame, M.frame, M.frame, face, face]);
      sign.scale.set(1.5, 0.375, 0.045); sign.position.set(sd.x, 2.92, sd.z);
      world.add(sign);
      box(0.008, 0.5, 0.008, M.metal, sd.x - 0.6, 3.36, sd.z);
      box(0.008, 0.5, 0.008, M.metal, sd.x + 0.6, 3.36, sd.z);
    });

    /* ---------- bandes LED au plafond (segments allumés en séquence) ---------- */
    const SEG = 11;
    const ledSegs = new THREE.InstancedMesh(unitBox, new THREE.MeshBasicMaterial({ color: 0xffffff }), SEG * 2);
    for (let i = 0; i < SEG; i++) {
      const z = 5.4 - i * 1.96 - 0.98;
      [-1.7, 1.7].forEach((x, k) => {
        m4.compose(p.set(x, 3.585, z), q.identity(), s.set(0.06, 0.02, 1.9));
        ledSegs.setMatrixAt(i * 2 + k, m4);
        ledSegs.setColorAt(i * 2 + k, tmpC.setRGB(0, 0, 0));
      });
    }
    ledSegs.instanceMatrix.needsUpdate = true;
    world.add(ledSegs);

    /* ---------- néon du mur du fond ---------- */
    const neonBack = add(new THREE.Mesh(unitPlane, neonMat));
    neonBack.scale.set(2.8, 0.7, 1); neonBack.position.set(0, 2.98, -15.97);

    /* ---------- cabine d'essayage ---------- */
    const curtainGeo = new THREE.PlaneGeometry(3.1, 3.05, 48, 1);
    const cp = curtainGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i);
      cp.setZ(i, 0.055 * Math.sin(x * 19.0) + 0.018 * Math.sin(x * 47.0 + 1.3));
    }
    curtainGeo.computeVertexNormals();
    const curtain = add(new THREE.Mesh(curtainGeo, M.curtain));
    curtain.rotation.y = Math.PI / 2; curtain.position.set(-3.86, 1.58, -12.2);
    box(0.03, 0.03, 3.3, M.metal, -3.8, 3.12, -12.2);
    const STAGE = new THREE.Vector3(-2.45, 0, -12.2);
    const platform = add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.06, 64), M.oakLight));
    platform.position.set(STAGE.x, 0.03, STAGE.z); platform.receiveShadow = true;
    const plinth = add(new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.25, 1.0, 64), M.plinth));
    plinth.position.set(STAGE.x, 0.56, STAGE.z); plinth.receiveShadow = true;
    const PL_TOP = 1.06;
    box(1.6, 0.42, 0.44, M.leather, -3.55, 0.21, -10.15);

    const stage = { orbit: { yaw: 0, pitch: 0.07, dist: 0.95, lookY: 0 }, spin: 0, auto: true, dragging: false, sole: 0, lift: 0, drop: 0 };
    stage.group = add(new THREE.Group()); stage.group.position.set(STAGE.x, PL_TOP, STAGE.z);
    stage.turn = new THREE.Group(); stage.group.add(stage.turn);
    stage.tilt = new THREE.Group(); stage.turn.add(stage.tilt);
    stage.mat = shoeMaterial(shoe.base);
    stage.shoe = new THREE.Mesh(shoe.geoC, stage.mat); stage.shoe.castShadow = true;
    stage.tilt.add(stage.shoe);
    stage.center = new THREE.Vector3(STAGE.x, PL_TOP + SH / 2, STAGE.z);

    /* ---------- atelier ---------- */
    const BENCH = new THREE.Vector3(3.3, 0.9, -12.2);
    box(0.95, 0.05, 2.1, M.oak, BENCH.x, BENCH.y, BENCH.z);
    [[-0.4, -0.95], [0.4, -0.95], [-0.4, 0.95], [0.4, 0.95]].forEach(([dx, dz]) => box(0.05, 0.88, 0.05, M.metal, BENCH.x + dx, 0.44, BENCH.z + dz));
    const turntable = add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.025, 48), M.metal));
    turntable.position.set(3.15, 0.9375, BENCH.z);
    const spoolCols = ['#ff5a1f', '#e9e5dd', '#2347b8', '#8a9a7b', '#c58b2c', '#7d1f2c', '#d7ff3a'];
    spoolCols.forEach((c, i) => {
      const sp = add(new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.06, 20), new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 })));
      sp.position.set(3.62, 0.955, BENCH.z + 0.62 + i * 0.075);
    });
    ['#5c3a24', '#a5432a', '#d8c3a5', '#1b2a4a', '#8a9a7b'].forEach((c, i) => {
      const sw = box(0.16, 0.006, 0.11, new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }), 3.48, 0.93 + i * 0.007, BENCH.z - 0.72);
      sw.rotation.y = i * 0.22;
    });
    box(0.02, 1.3, 2.1, new THREE.MeshStandardMaterial({ color: '#2a2521', roughness: 0.85 }), 3.985, 1.85, BENCH.z);
    ['#ff5a1f', '#e9e5dd', '#a5432a', '#2347b8', '#d8c3a5', '#8a9a7b', '#1b2a4a', '#c58b2c'].forEach((c, i) => {
      box(0.012, 0.24, 0.17, new THREE.MeshStandardMaterial({ color: c, roughness: 0.65 }), 3.97, 1.45 + (i % 2) * 0.42 + 0.1, BENCH.z - 0.75 + Math.floor(i / 2) * 0.5);
    });
    const shade = add(new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.22, 40, 1, true), new THREE.MeshStandardMaterial({ color: '#1a1816', roughness: 0.4, metalness: 0.6, side: THREE.DoubleSide })));
    shade.position.set(3.15, 2.08, BENCH.z);
    const bulb = add(new THREE.Mesh(new THREE.SphereGeometry(0.04, 20, 12), M.bulb));
    bulb.position.set(3.15, 1.98, BENCH.z);
    box(0.006, 1.4, 0.006, M.metal, 3.15, 2.9, BENCH.z);

    const atelier = { orbit: { yaw: 0.42, pitch: 0.24, dist: 0.8, lookY: 0 }, spin: 0, auto: true, dragging: false };
    atelier.group = add(new THREE.Group()); atelier.group.position.set(3.15, 0.95, BENCH.z);
    atelier.turn = new THREE.Group(); atelier.group.add(atelier.turn);
    atelier.tilt = new THREE.Group(); atelier.turn.add(atelier.tilt);
    atelier.tilt.position.y = SH / 2;
    atelier.mat = shoeMaterial(shoe.base);
    atelier.shoe = new THREE.Mesh(shoe.geoC, atelier.mat);
    atelier.tilt.add(atelier.shoe);
    const aBlob = add(new THREE.Mesh(unitPlane, M.blob)); aBlob.rotation.x = -Math.PI / 2; aBlob.scale.set(0.42, 0.42, 1); aBlob.position.set(3.15, 0.952, BENCH.z);
    atelier.center = new THREE.Vector3(3.15, 0.95 + SH / 2, BENCH.z);

    /* ---------- lumières ---------- */
    const hemi = new THREE.HemisphereLight('#5d5a62', '#17110c', 0.85);
    world.add(hemi);
    const bayLights = [
      new THREE.Vector3(-2.75, 2.2, -1.0), new THREE.Vector3(2.75, 2.2, -3.6), new THREE.Vector3(-2.75, 2.2, -6.4), new THREE.Vector3(0, 2.2, -14.2),
    ].map((pos) => {
      const l = new THREE.PointLight(WARM, 0, 0, 2);
      l.position.copy(pos); world.add(l);
      return l;
    });
    const BAY_I = low ? [16, 16, 16, 20] : [13, 13, 13, 17];
    const mkSpot = (pos, target, intensity, angle, shadow) => {
      const l = new THREE.SpotLight(WARM, 0, 0, angle, 0.65, 2);
      l.position.copy(pos); l.target.position.copy(target);
      if (shadow && !low) {
        l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.0004; l.shadow.normalBias = 0.02;
        l.shadow.camera.near = 0.5; l.shadow.camera.far = 6;
      }
      world.add(l, l.target);
      l.userData.base = intensity;
      return l;
    };
    const spots = [
      mkSpot(new THREE.Vector3(2.675, 2.45, 5.75), new THREE.Vector3(2.675, 0.6, 5.3), 26, 0.62, true),
      mkSpot(new THREE.Vector3(-1.75, 3.4, -11.8), new THREE.Vector3(STAGE.x, PL_TOP, STAGE.z), 24, 0.3, true),
      mkSpot(new THREE.Vector3(3.15, 1.97, BENCH.z), new THREE.Vector3(3.15, 0.9, BENCH.z), 5, 0.85, false),
    ];
    const entryLight = new THREE.PointLight(WARM, 0, 0, 2);
    entryLight.position.set(0, 3.0, 3.6); world.add(entryLight);

    /* ---------- faisceaux et poussière ---------- */
    const coneMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uColor: { value: WARM.clone() }, uOpacity: { value: 0 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ float edge = pow(abs(dot(vN, vV)), 1.6); float a = pow(vUv.y, 1.3) * edge * uOpacity; gl_FragColor = vec4(uColor * a, a); }`,
    });
    const cone = (apex, base, radius) => {
      const h = apex.distanceTo(base);
      const g = new THREE.ConeGeometry(radius, h, 40, 1, true);
      const mesh = new THREE.Mesh(g, coneMat);
      mesh.position.copy(apex).add(base).multiplyScalar(0.5);
      mesh.lookAt(apex); mesh.rotateX(Math.PI / 2);
      mesh.renderOrder = 3;
      return add(mesh);
    };
    cone(new THREE.Vector3(2.675, 2.45, 5.75), new THREE.Vector3(2.675, 0.5, 5.3), 0.75);
    cone(new THREE.Vector3(-1.75, 3.4, -11.8), new THREE.Vector3(STAGE.x, 0.05, STAGE.z), 0.95);
    cone(new THREE.Vector3(3.15, 1.97, BENCH.z), new THREE.Vector3(3.15, 0.93, BENCH.z), 0.62);

    const DUST = low ? 150 : 350;
    const dPos = new Float32Array(DUST * 3), dSeed = new Float32Array(DUST);
    const rnd = seeded(42);
    const zones = [
      [1.9, 3.5, 0.5, 2.5, 4.85, 5.95, 0.22],
      [-3.0, -1.6, 0.6, 3.3, -12.9, -11.4, 0.2],
      [2.6, 3.7, 0.95, 2.0, -12.8, -11.6, 0.12],
      [-3.6, 3.6, 0.2, 3.4, -15.5, 5.5, 0.46],
    ];
    for (let i = 0; i < DUST; i++) {
      let r = rnd(), zi = 0, acc = 0;
      for (; zi < zones.length; zi++) { acc += zones[zi][6]; if (r <= acc) break; }
      const zz = zones[Math.min(zi, zones.length - 1)];
      dPos[i * 3] = zz[0] + rnd() * (zz[1] - zz[0]);
      dPos[i * 3 + 1] = zz[2] + rnd() * (zz[3] - zz[2]);
      dPos[i * 3 + 2] = zz[4] + rnd() * (zz[5] - zz[4]);
      dSeed[i] = rnd();
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    dGeo.setAttribute('aSeed', new THREE.BufferAttribute(dSeed, 1));
    const dustMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPR: { value: dpr }, uOpacity: { value: 0 } },
      vertexShader: `attribute float aSeed; uniform float uTime; uniform float uPR; varying float vA;
        void main(){ vec3 p = position;
          p.x += sin(uTime*0.13 + aSeed*6.28)*0.07; p.y += sin(uTime*0.09 + aSeed*9.1)*0.09; p.z += cos(uTime*0.11 + aSeed*4.3)*0.07;
          vec4 mv = modelViewMatrix * vec4(p,1.0);
          gl_PointSize = (2.0 + aSeed*3.0) * uPR * (6.0 / -mv.z);
          vA = 0.35 + 0.65*fract(aSeed*13.7);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uOpacity; varying float vA;
        void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA * uOpacity; gl_FragColor = vec4(vec3(1.0,0.88,0.72)*a, a); }`,
    });
    const dust = add(new THREE.Points(dGeo, dustMat));
    dust.frustumCulled = false;

    /* ---------- environnement : la boutique se reflète en elle-même ---------- */
    const pmrem = new THREE.PMREMGenerator(renderer);
    const transient = [shopWindow, doorL, doorR, dust, neonFront, neonBack];
    transient.forEach((o) => { o.visible = false; });
    nicheDefs.forEach((_, i) => {
      panels.setColorAt(i, tmpC.copy(WARM).multiplyScalar(1.2));
      leds.setColorAt(i, tmpC.copy(WARM).multiplyScalar(3));
    });
    panels.instanceColor.needsUpdate = true; leds.instanceColor.needsUpdate = true;
    for (let i = 0; i < SEG * 2; i++) ledSegs.setColorAt(i, tmpC.copy(WARM).multiplyScalar(2.6));
    ledSegs.instanceColor.needsUpdate = true;
    baseLedMat.color.copy(WARM).multiplyScalar(1.5);
    signMats.forEach((m) => m.color.setRGB(1, 1, 1));
    bayLights.forEach((l, i) => { l.intensity = BAY_I[i]; });
    world.position.set(0, -1.7, 4);
    const envRT = pmrem.fromScene(scene, 0.035, 0.1, 60);
    world.position.set(0, 0, 0);
    transient.forEach((o) => { o.visible = true; });
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.85;
    // matériaux qui reflètent moins
    M.wall.envMapIntensity = 0.35; M.ceil.envMapIntensity = 0.2; M.facade.envMapIntensity = 0.4;

    const studio = new THREE.Scene();
    const roomEnv = new RoomEnvironment();
    studio.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmrem.dispose();
    studio.environmentIntensity = 0.9;
    const key = new THREE.DirectionalLight('#fff1e2', 1.8); key.position.set(-1.2, 2.2, 1.8); studio.add(key);
    const rim = new THREE.DirectionalLight('#ffd2ad', 1.2); rim.position.set(1.5, 1.0, -1.6); studio.add(rim);
    const studioMat = shoeMaterial(shoe.base);
    const studioShoe = new THREE.Mesh(shoe.geo, studioMat);
    studioShoe.rotation.y = Math.PI + 0.36;
    studio.add(studioShoe);
    const studioBlob = new THREE.Mesh(unitPlane, M.blob);
    studioBlob.rotation.x = -Math.PI / 2; studioBlob.scale.set(0.42, 0.2, 1); studioBlob.position.y = 0.001;
    studio.add(studioBlob);
    const studioCam = new THREE.PerspectiveCamera(22, 4 / 3, 0.01, 10);
    studioCam.position.set(0, 0.16, 0.8);
    studioCam.lookAt(0, 0.074, 0);

    /* ---------- caméras et chemin du parcours ---------- */
    const walkCam = new THREE.PerspectiveCamera(48, 1, 0.05, 90);
    const stageCam = new THREE.PerspectiveCamera(28, 1, 0.02, 40);
    const atelierCam = new THREE.PerspectiveCamera(30, 1, 0.02, 40);
    const cams = { walk: walkCam, stage: stageCam, atelier: atelierCam };

    const KEYS = {
      landscape: [
        { p: [-0.7, 1.6, 12.2], t: [0.95, 1.72, 6.0] },
        { p: [0, 1.6, 8.3], t: [0, 1.45, 0] },
        { p: [1.15, 1.55, 1.25], t: [-4, 1.3, -1.0] },
        { p: [-1.1, 1.55, -1.55], t: [4, 1.3, -3.6] },
        { p: [1.15, 1.55, -4.35], t: [-4, 1.3, -6.4] },
        { p: [0.15, 1.62, -8.7], t: [3.2, 1.0, -12.2] },
        { p: [0, 1.6, -10.3], t: [0, 1.62, -16] },
      ],
      portrait: [
        { p: [0.75, 1.55, 15.6], t: [0.9, 1.75, 6.0] },
        { p: [0, 1.6, 8.6], t: [0, 1.45, 0] },
        { p: [1.3, 1.55, 0.6], t: [-4, 1.3, -1.0] },
        { p: [-1.3, 1.55, -2.1], t: [4, 1.3, -3.6] },
        { p: [1.3, 1.55, -5.0], t: [-4, 1.3, -6.4] },
        { p: [0.3, 1.62, -9.2], t: [3.2, 1.0, -12.2] },
        { p: [0, 1.6, -10.0], t: [0, 1.62, -16] },
      ],
    };
    let orient = '';
    let posCurve, tgtCurve;
    const setOrient = (o) => {
      if (o === orient) return;
      orient = o;
      posCurve = new THREE.CatmullRomCurve3(KEYS[o].map((k) => new THREE.Vector3(...k.p)), false, 'centripetal');
      tgtCurve = new THREE.CatmullRomCurve3(KEYS[o].map((k) => new THREE.Vector3(...k.t)), false, 'centripetal');
    };
    setOrient('landscape');
    const STOPS = KEYS.landscape.map((_, i) => i / (KEYS.landscape.length - 1));

    /* ---------- état piloté par GSAP ---------- */
    const state = {
      walkT: 0, doors: 0, neon: 0, led: 0, settle: 0, spots: 0, street: 0,
      shiftX: 0, shiftY: 0, // décentrement optique de la vitrine (place pour le texte)
      bays: [0, 1, 2, 3].map(() => ({ base: 0, boost: 0 })),
      look: { x: 0, y: 0 },
    };
    const look = { x: 0, y: 0 };

    /* ---------- composer (bloom) ---------- */
    let composer = null, renderPass = null, bloom = null;
    if (!low) {
      try {
        const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: dpr <= 1 ? 2 : 0 });
        composer = new EffectComposer(renderer, rt);
        renderPass = new RenderPass(scene, walkCam);
        bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.62, 0.5, 0.86);
        composer.addPass(renderPass);
        composer.addPass(new ShaderPass(ClampShader));
        composer.addPass(bloom);
        composer.addPass(new OutputPass());
      } catch (e) {
        composer = null;
      }
    }

    /* ---------- vues ---------- */
    let active = 'walk';
    let viewW = 2, viewH = 2;
    let running = false, raf = 0, time = 0, last = performance.now();
    let hoverIdx = -1;
    const ro = new ResizeObserver(() => resize());

    function resize() {
      const el = canvas.parentElement;
      if (!el) return;
      const w = Math.max(2, Math.round(el.clientWidth));
      const h = Math.max(2, Math.round(el.clientHeight));
      viewW = w; viewH = h;
      renderer.setSize(w, h, false);
      if (composer) composer.setSize(w, h);
      const cam = cams[active];
      cam.aspect = w / h;
      if (active === 'walk') {
        const portrait = w / h < 0.85;
        cam.fov = portrait ? 64 : 48;
        setOrient(portrait ? 'portrait' : 'landscape');
      }
      if (active === 'stage') cam.fov = w / h < 1 ? 36 : 28;
      cam.updateProjectionMatrix();
    }

    function setView(name, el) {
      active = name;
      if (canvas.parentElement !== el) {
        if (canvas.parentElement) ro.unobserve(canvas.parentElement);
        el.prepend(canvas);
        ro.observe(el);
      }
      if (renderPass) renderPass.camera = cams[name];
      resize();
      play();
    }

    function play() {
      if (running) return;
      running = true; last = performance.now();
      raf = requestAnimationFrame(loop);
    }
    function pause() { running = false; cancelAnimationFrame(raf); }

    /* ---------- mise à jour par image ---------- */
    const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3();
    let level = 0;
    const prevL = {
      active: '', nearV: null, nearE: null, nearS: null, nearA: null, hover: -99, level: -1,
      neon: -1, led: -1, spots: -1, street: -1, doors: -1,
      bays: [0, 1, 2, 3].map(() => ({ base: -1, boost: -1 })),
    };
    const diff = (a, b) => Math.abs(a - b) > 1e-4;
    function updateLights(force = false) {
      const nearV = active === 'walk' && state.walkT < 0.38;
      const nearE = active === 'walk' && state.walkT < 0.52;
      const nearS = active === 'stage' || (active === 'walk' && state.walkT > 0.62);
      const nearA = active === 'atelier' || (active === 'walk' && state.walkT > 0.52);
      let bayChanged = force;
      for (let i = 0; i < 4; i++) {
        if (diff(state.bays[i].base, prevL.bays[i].base) || diff(state.bays[i].boost, prevL.bays[i].boost)) {
          bayChanged = true; break;
        }
      }
      const viewChanged = force || active !== prevL.active || nearV !== prevL.nearV || nearE !== prevL.nearE
        || nearS !== prevL.nearS || nearA !== prevL.nearA || level !== prevL.level;
      const stateChanged = viewChanged || bayChanged || hoverIdx !== prevL.hover
        || diff(state.neon, prevL.neon) || diff(state.led, prevL.led)
        || diff(state.spots, prevL.spots) || diff(state.street, prevL.street) || diff(state.doors, prevL.doors);
      if (!stateChanged) return;

      const ledChanged = force || diff(state.led, prevL.led);
      const nicheChanged = bayChanged || hoverIdx !== prevL.hover;

      prevL.active = active; prevL.nearV = nearV; prevL.nearE = nearE; prevL.nearS = nearS; prevL.nearA = nearA;
      prevL.hover = hoverIdx; prevL.level = level;
      prevL.neon = state.neon; prevL.led = state.led; prevL.spots = state.spots; prevL.street = state.street; prevL.doors = state.doors;
      for (let i = 0; i < 4; i++) { prevL.bays[i].base = state.bays[i].base; prevL.bays[i].boost = state.bays[i].boost; }

      neonMat.color.copy(ORANGE).multiplyScalar(state.neon * 3.4);
      bladeFace.color.setScalar(0.06 + 0.9 * state.neon);
      if (ledChanged) {
        for (let i = 0; i < SEG; i++) {
          const k = clamp((state.led * 1.25 - i / SEG) * 5, 0, 1);
          tmpC.copy(WARM).multiplyScalar(0.015 + k * 2.4);
          ledSegs.setColorAt(i * 2, tmpC); ledSegs.setColorAt(i * 2 + 1, tmpC);
        }
        ledSegs.instanceColor.needsUpdate = true;
        baseLedMat.color.copy(WARM).multiplyScalar(0.02 + state.led * 1.3);
      }
      const kb = state.bays.map((b) => b.base * (0.42 + 0.58 * b.boost));
      if (nicheChanged) {
        nicheDefs.forEach((d, i) => {
          const k = kb[d.bay] * (i === hoverIdx ? 1.45 : 1);
          panels.setColorAt(i, tmpC.copy(WARM).multiplyScalar(0.02 + k * 1.1));
          leds.setColorAt(i, tmpC.copy(WARM).multiplyScalar(0.03 + k * 3.2));
        });
        panels.instanceColor.needsUpdate = true; leds.instanceColor.needsUpdate = true;
        signMats.forEach((m, i) => m.color.setScalar(0.08 + kb[i] * 0.95));
      }

      const shadowsOn = !low && level === 0 && renderer.shadowMap.enabled;
      if (active === 'walk') {
        bayLights.forEach((l, i) => { l.intensity = BAY_I[i] * kb[i]; });
        entryLight.intensity = nearE ? 5 * state.led : 0;
        streetLight.intensity = nearV ? 55 * state.street : 0;
        spots[0].intensity = nearV ? spots[0].userData.base * state.spots : 0;
        spots[0].castShadow = shadowsOn && nearV;
        spots[1].intensity = nearS ? spots[1].userData.base * state.spots : 0;
        spots[1].castShadow = shadowsOn && nearS;
        spots[2].intensity = nearA ? spots[2].userData.base * state.spots : 0;
      } else if (active === 'stage') {
        bayLights[0].intensity = bayLights[1].intensity = bayLights[2].intensity = 0;
        bayLights[3].intensity = BAY_I[3] * kb[3];
        entryLight.intensity = 0;
        streetLight.intensity = 0;
        spots[0].intensity = 0; spots[0].castShadow = false;
        spots[1].intensity = spots[1].userData.base * state.spots;
        spots[1].castShadow = shadowsOn;
        spots[2].intensity = 0;
      } else {
        bayLights[0].intensity = bayLights[1].intensity = bayLights[2].intensity = 0;
        bayLights[3].intensity = BAY_I[3] * kb[3];
        entryLight.intensity = 0;
        streetLight.intensity = 0;
        spots[0].intensity = 0; spots[0].castShadow = false;
        spots[1].intensity = 0; spots[1].castShadow = false;
        spots[2].intensity = spots[2].userData.base * state.spots;
      }

      coneMat.uniforms.uOpacity.value = 0.11 * state.spots;
      dustMat.uniforms.uOpacity.value = 0.55 * state.spots;
      vitrineBack.material.color.setScalar(0.04 + 0.55 * state.spots);
      M.bulb.color.copy(WARM).multiplyScalar(0.3 + 4 * state.spots);
      washMat.color.copy(WARM).multiplyScalar(0.2 * state.street);
      lampHead.material.color.copy(COOL).multiplyScalar(0.2 + 3 * state.street);
      doorL.position.x = -0.575 - state.doors * 1.12;
      doorR.position.x = 0.575 + state.doors * 1.12;
    }

    function updateWalk(dt) {
      const t = clamp(state.walkT, 0, 1);
      posCurve.getPoint(t, _p);
      tgtCurve.getPoint(t, _t);
      if (state.settle > 0) { _d.subVectors(_p, _t).normalize(); _p.addScaledVector(_d, state.settle * 1.4); }
      const idle = 1 - smooth(t, 0, 0.05);
      _p.y += Math.sin(time * 0.7) * 0.012 * idle;
      _p.x += Math.sin(time * 0.37) * 0.035 * idle;
      look.x += (state.look.x - look.x) * Math.min(1, dt * 2.5);
      look.y += (state.look.y - look.y) * Math.min(1, dt * 2.5);
      walkCam.position.copy(_p);
      walkCam.lookAt(_t);
      walkCam.rotateY(-look.x * 0.07);
      walkCam.rotateX(-look.y * 0.04);
      // objectif décentré (comme un objectif à bascule) au début du parcours
      const k = 1 - smooth(t, 0.015, 0.11);
      const sx = state.shiftX * k, sy = state.shiftY * k;
      if (sx > 0.002 || sy > 0.002) walkCam.setViewOffset(viewW * (1 + sx), viewH * (1 + sy), 0, 0, viewW, viewH);
      else if (walkCam.view && walkCam.view.enabled) walkCam.clearViewOffset();
    }

    function orbitCam(cam, o, c, sign) {
      const cp2 = Math.cos(o.pitch);
      cam.position.set(c.x + sign * o.dist * cp2 * Math.cos(o.yaw), c.y + o.dist * Math.sin(o.pitch), c.z + o.dist * cp2 * Math.sin(o.yaw));
      cam.lookAt(c.x, c.y + o.lookY, c.z);
    }

    function updateStage(dt) {
      if (stage.auto && !stage.dragging) stage.spin += dt * 0.32;
      stage.turn.rotation.y = -Math.PI / 2 + stage.spin;
      stage.tilt.rotation.x = stage.sole * Math.PI / 2;
      stage.tilt.position.y = SH / 2 + stage.lift * 0.14 + stage.drop;
      _p.copy(stage.center); _p.y += stage.lift * 0.14;
      orbitCam(stageCam, stage.orbit, _p, 1);
    }

    function updateAtelier(dt) {
      if (atelier.auto && !atelier.dragging) atelier.spin += dt * 0.25;
      atelier.turn.rotation.y = Math.PI / 2 + atelier.spin;
      orbitCam(atelierCam, atelier.orbit, atelier.center, -1);
    }

    // Qualité adaptative : si la machine peine (images régulières mais lentes),
    // on baisse la résolution et les ombres, puis on coupe le bloom.
    const deltas = [];
    function adapt(deltaMs) {
      if (level >= 2 || document.hidden) return;
      if (deltaMs < 6 || deltaMs > 250) return; // fenêtre masquée ou onglet ralenti : on ignore
      deltas.push(deltaMs);
      if (deltas.length < 36) return;
      const sorted = deltas.slice().sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      deltas.length = 0;
      if (median < 22) return;
      level += 1;
      if (level === 1) {
        renderer.setPixelRatio(Math.min(1, renderer.getPixelRatio()));
        dustMat.uniforms.uPR.value = renderer.getPixelRatio();
        renderer.shadowMap.enabled = false;
        spots[0].castShadow = false; spots[1].castShadow = false;
      } else {
        composer = null;
      }
      updateLights(true);
      resize();
    }

    function loop(now) {
      if (!running) return;
      raf = requestAnimationFrame(loop);
      adapt(now - last);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now; time += dt;
      dust.visible = active !== 'stage';
      if (dust.visible) dustMat.uniforms.uTime.value = time;
      if (active === 'walk' && state.walkT < 0.45) vitrineTurn.rotation.y = Math.PI + Math.sin(time * 0.32) * 0.6;
      updateLights();
      if (active === 'walk') updateWalk(dt);
      else if (active === 'stage') updateStage(dt);
      else updateAtelier(dt);
      draw();
    }

    function draw() {
      const cam = cams[active];
      if (composer) composer.render();
      else renderer.render(scene, cam);
    }

    /* ---------- vignettes produit (studio, fond transparent) ---------- */
    function renderThumb(cols, { w = 480, h = 360, restore = true } = {}) {
      setShoeColors(studioMat, cols);
      const prevPR = renderer.getPixelRatio();
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      renderer.setRenderTarget(null);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(studio, studioCam);
      const url = canvas.toDataURL('image/webp', 0.85);
      renderer.setPixelRatio(prevPR);
      if (restore) {
        resize();
        if (running) { updateLights(true); draw(); }
      }
      return url;
    }

    /* ---------- sélection d'une paire dans la boutique ---------- */
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    function pick(clientX, clientY) {
      if (active !== 'walk') return null;
      const r = canvas.getBoundingClientRect();
      ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, walkCam);
      const hits = ray.intersectObject(picks, false);
      const vHit = ray.intersectObject(vitrinePick, false);
      const h = hits[0];
      if (vHit[0] && (!h || vHit[0].distance < h.distance) && vHit[0].distance < 14) return { id: 'signal', index: -2 };
      if (h && h.distance < 9) {
        const d = nicheDefs[h.instanceId];
        return d.product ? { id: d.product, index: h.instanceId } : null;
      }
      return null;
    }
    function setHover(index) {
      if (index === hoverIdx) return;
      if (hoverIdx >= 0) aG[hoverIdx] = 1;
      hoverIdx = index;
      if (hoverIdx >= 0) aG[hoverIdx] = 1.22;
      shoes.geometry.attributes.aGlow.needsUpdate = true;
    }

    function cameraInfo() {
      walkCam.getWorldDirection(_d);
      return { x: walkCam.position.x, z: walkCam.position.z, yaw: Math.atan2(_d.x, -_d.z) };
    }

    // pré-compilation des shaders pendant que le rideau est baissé
    resize();
    try { await renderer.compileAsync(scene, walkCam); } catch (e) { /* facultatif */ }
    updateLights();

    return {
      renderer, scene, state, cams,
      walk: { stops: STOPS, cameraInfo },
      stage, atelier,
      setView, pause, play, resize, renderThumb, pick, setHover,
      setColors: setShoeColors,
      color: (hex) => new THREE.Color(hex),
      get active() { return active; },
      get running() { return running; },
      dispose() { pause(); ro.disconnect(); renderer.dispose(); },
    };
  }
}
