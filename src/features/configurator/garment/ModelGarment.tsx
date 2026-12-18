// Capo da modello 3D reale (GLB) con le grafiche proiettate fronte/retro.
//
// I pannelli del configuratore (fronte e retro, disegnati su canvas nelle coordinate
// della sagoma 2D) vengono proiettati sul modello: le facce rivolte in avanti leggono il
// pannello fronte, quelle all'indietro il retro, con una sfumatura sui fianchi. Non serve
// la mappatura UV del modello, quindi funziona con qualunque maglia in formato GLB.
// Dove il pannello è trasparente (fuori dalla sagoma 2D) si usa il colore base.
//
// Ricostruzione dai pezzi: per i modelli preparati con scripts/models/piece_uv.mjs (mesh nominate
// front, back, sleeve_left, sleeve_right con UV normalizzate sul pezzo) e un prodotto con il
// cartamodello, ogni mesh mostra il pezzo corrispondente disegnato come nel file di produzione.

import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { ModelShape } from '@/types/db'
import { getShape } from './shapes'
import { MODEL_OUTLINES } from './outlines'
import { SIDE_PANELS } from './sidePanels'
import { FIT_ROWS, fitTable, fitUv, LEG_MODEL_CROTCH, type PieceShapes } from './pieces'
import { MODEL_PIECES } from './pieceModels'

export interface GarmentModel {
  url: string
  /**
   * Riferimento delle maniche nel modello normalizzato: sommità della manica (x = minAbsX, y = topY),
   * asse fronte-retro della spalla (z) e direzione del braccio sinistro nel piano frontale (dir).
   * Assente per i capi senza maniche (pantaloncino, pantalone).
   */
  sleeve?: { topY: number; z: number; minAbsX: number; dir: [number, number] }
  /** Unità del modello per millimetro reale (il modello normalizzato è alto 1; valore indicativo, taglia M). */
  unitPerMm: number
  /** Capi in coppia (calze): distanza dell'asse di ogni pezzo dal centro; la stessa grafica va su entrambi. */
  pair?: number
  /**
   * false = nessuna ombra di cavità: serve per i capi con un rientro aperto e non un interno (la caviglia
   * della calza, dietro il dorso del piede), che altrimenti risulterebbe in ombra e senza grafica.
   */
  cavity?: boolean
}

const fromOutline = (url: string, o: { unitPerMm: number; sleeve?: GarmentModel['sleeve']; pair?: number }): GarmentModel => ({
  url,
  unitPerMm: o.unitPerMm,
  sleeve: o.sleeve,
  pair: o.pair,
})

/**
 * Modelli disponibili per sagoma (altezza normalizzata a 1, fronte verso +z, sinistra di chi indossa
 * verso +x). Fonti e licenze in public/models/CREDITS.md.
 */
export const GARMENT_MODELS: Partial<Record<ModelShape, GarmentModel>> = {
  // maglia CLO alta 706 mm; spalla misurata sul modello originale
  tshirt: { url: '/models/jersey.glb', sleeve: { topY: 0.376, z: -0.047, minAbsX: 0.25, dir: [0, -1] }, unitPerMm: 1 / 706 },
  // canotta: la maglia ritagliata sulla dima della canotta (scripts/models/tank_cut.mjs), stessa scala
  tank: { url: '/models/tank.glb', unitPerMm: 1 / 706 },
  // maglia con manichine (volley femminile): la maglia ritagliata sulla sua dima e stretta di 0,858 in
  // larghezza e profondità (scripts/models/cap_sleeve_cut.mjs), stessa scala; spalla come la maglia
  cap_sleeve: { url: '/models/cap_sleeve.glb', sleeve: { topY: 0.376, z: -0.0403, minAbsX: 0.2145, dir: [0, -1] }, unitPerMm: 1 / 706 },
  longsleeve: fromOutline('/models/longsleeve.glb', MODEL_OUTLINES.longsleeve),
  polo: fromOutline('/models/polo.glb', MODEL_OUTLINES.polo),
  hoodie: fromOutline('/models/hoodie.glb', MODEL_OUTLINES.hoodie),
  track_jacket: fromOutline('/models/track_jacket.glb', MODEL_OUTLINES.track_jacket),
  track_pants: fromOutline('/models/track_pants.glb', MODEL_OUTLINES.track_pants),
  jacket: fromOutline('/models/jacket.glb', MODEL_OUTLINES.jacket),
  puffer: fromOutline('/models/puffer.glb', MODEL_OUTLINES.puffer),
  shorts: fromOutline('/models/shorts.glb', MODEL_OUTLINES.shorts),
  // pantaloncino corto: il pantaloncino accorciato e stretto sulla sua dima (scripts/models/shorts_cut.mjs);
  // le gambe di entrambi sono ricostruite come griglia regolare e simmetrica (scripts/models/shorts_rebuild.mjs)
  short_shorts: fromOutline('/models/short_shorts.glb', MODEL_OUTLINES.short_shorts),
  leggings: fromOutline('/models/leggings.glb', MODEL_OUTLINES.leggings),
  skirt: fromOutline('/models/skirt.glb', MODEL_OUTLINES.skirt),
  // zaino: i laterali usano la proiezione delle maniche, con l'asse verticale (garment/sidePanels.ts)
  backpack: { ...fromOutline('/models/backpack.glb', MODEL_OUTLINES.backpack), sleeve: { ...SIDE_PANELS.backpack!, dir: [0, -1] } },
  socks: { ...fromOutline('/models/socks.glb', MODEL_OUTLINES.socks), cavity: false },
}

/** Manica per l'anteprima: canvas con i soli elementi e riquadro/riferimento del pezzo in mm. */
export interface SleeveTexture { texture: THREE.Texture; rect: [number, number, number, number]; anchor: [number, number]; full?: boolean }

const EMPTY = (() => {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
  t.needsUpdate = true
  return t
})()

const cache = new Map<string, Promise<THREE.BufferGeometry[]>>()

/** Carica il modello una sola volta e restituisce le geometrie dei pezzi (fronte, retro, maniche, colletto). */
export function loadModel(url: string) {
  let p = cache.get(url)
  if (!p) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    p = loader.loadAsync(url).then((gltf) => {
      gltf.scene.updateMatrixWorld(true)
      const geos: THREE.BufferGeometry[] = []
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
        if (!g.attributes.normal) g.computeVertexNormals()
        // pezzo del cartamodello (modelli ricostruiti dai pezzi); il loader aggiunge _1, _2… alle
        // primitive delle mesh composte e ai nomi ripetuti
        g.userData.piece = mesh.name.replace(/_\d+$/, '')
        geos.push(g)
      })
      return geos
    })
    p.catch(() => cache.delete(url))
    cache.set(url, p)
  }
  return p
}

/** Pre-carica i modelli delle sagome indicate (es. dalla pagina prodotto, prima di aprire il configuratore). */
export function preloadGarmentModels(shapes: ModelShape[]) {
  for (const s of new Set(shapes)) {
    const url = GARMENT_MODELS[s]?.url
    if (url) void loadModel(url).catch(() => undefined)
  }
}

export function useGarmentModel(shape: ModelShape) {
  const url = GARMENT_MODELS[shape]?.url
  const [state, setState] = useState<{ url?: string; geos?: THREE.BufferGeometry[]; failed?: boolean }>({})
  useEffect(() => {
    if (!url) return
    let alive = true
    loadModel(url).then(
      (geos) => { if (alive) setState({ url, geos }) },
      () => { if (alive) setState({ url, failed: true }) },
    )
    return () => { alive = false }
  }, [url])
  if (!url) return { status: 'none' as const }
  if (state.url !== url) return { status: 'loading' as const }
  return state.failed ? { status: 'failed' as const } : { status: 'ready' as const, geos: state.geos! }
}

const DEPTH_N = 256
const depthCache = new WeakMap<THREE.BufferGeometry[], { tex: THREE.DataTexture; box: THREE.Vector4; texel: number }>()

/**
 * Profondità del capo viste dal davanti e da dietro (proiezione ortogonale lungo z), rasterizzate
 * una volta per modello: per ogni cella (x, y) la superficie più avanti (R, −1e4 se la cella è vuota)
 * e quella più indietro (G); B e A = la superficie più avanti/indietro nei dintorni (raggio ~6% del
 * capo), per riconoscere le cavità (interno del cappuccio, del collo) e ombreggiarle. Il materiale stampa il pannello fronte solo sulla superficie visibile
 * dal davanti e il retro solo su quella visibile da dietro: così la grafica non finisce su spallacci,
 * fodere o pieghe nascoste, qualunque sia il verso delle normali del modello.
 */
function depthMap(geos: THREE.BufferGeometry[]) {
  const hit = depthCache.get(geos)
  if (hit) return hit
  const box = new THREE.Box3()
  for (const g of geos) { g.computeBoundingBox(); box.union(g.boundingBox!) }
  const pad = 0.01
  const x0 = box.min.x - pad, y0 = box.min.y - pad
  const size = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) + 2 * pad
  const N = DEPTH_N, cell = size / N
  const front = new Float32Array(N * N).fill(-Infinity)
  const back = new Float32Array(N * N).fill(Infinity)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (const g of geos) {
    const pos = g.attributes.position
    const idx = g.index
    const count = idx ? idx.count : pos.count
    for (let i = 0; i + 2 < count; i += 3) {
      a.fromBufferAttribute(pos, idx ? idx.getX(i) : i)
      b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1)
      c.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2)
      const ax = (a.x - x0) / cell, ay = (a.y - y0) / cell, bx = (b.x - x0) / cell, by = (b.y - y0) / cell, cx = (c.x - x0) / cell, cy = (c.y - y0) / cell
      const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
      if (Math.abs(den) < 1e-12) continue
      const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), i1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx, cx)))
      const j0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), j1 = Math.min(N - 1, Math.ceil(Math.max(ay, by, cy)))
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
        const px = k + 0.5, py = j + 0.5
        const wa = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
        const wb = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
        const wc = 1 - wa - wb
        if (wa < 0 || wb < 0 || wc < 0) continue
        const z = wa * a.z + wb * b.z + wc * c.z
        const o = j * N + k
        if (z > front[o]) front[o] = z
        if (z < back[o]) back[o] = z
      }
    }
  }
  // margine di una cella: la superficie più avanti/indietro dei vicini (i bordi restano visibili)
  const data = new Float32Array(N * N * 4)
  for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    let f = Infinity, bk = -Infinity, covered = 0
    for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
      const jj = j + dj, kk = k + dk
      if (jj < 0 || kk < 0 || jj >= N || kk >= N) continue
      const o = jj * N + kk
      if (front[o] === -Infinity) continue
      covered = 1
      f = Math.min(f, front[o]); bk = Math.max(bk, back[o])
    }
    const o = (j * N + k) * 4
    data[o] = covered && front[j * N + k] !== -Infinity ? f : -1e4; data[o + 1] = covered ? bk : 0
  }
  // inviluppo: massimo davanti / minimo dietro in un quadrato di raggio R celle (filtro separabile)
  const R = Math.max(2, Math.round(0.06 / cell))
  const env = (src: Float32Array, better: (a: number, b: number) => number, empty: number) => {
    const tmp = new Float32Array(N * N), dst = new Float32Array(N * N)
    for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
      let v = empty
      for (let d = Math.max(0, k - R); d <= Math.min(N - 1, k + R); d++) v = better(v, src[j * N + d])
      tmp[j * N + k] = v
    }
    for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
      let v = empty
      for (let d = Math.max(0, j - R); d <= Math.min(N - 1, j + R); d++) v = better(v, tmp[d * N + k])
      dst[j * N + k] = v
    }
    return dst
  }
  const envF = env(front, Math.max, -Infinity), envB = env(back, Math.min, Infinity)
  for (let o = 0; o < N * N; o++) {
    data[o * 4 + 2] = Number.isFinite(envF[o]) ? envF[o] : 0
    data[o * 4 + 3] = Number.isFinite(envB[o]) ? envB[o] : 0
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.FloatType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.needsUpdate = true
  const out = { tex, box: new THREE.Vector4(x0, y0, size, size), texel: cell }
  depthCache.set(geos, out)
  return out
}

export function projectionMaterial(shape: ModelShape, front: THREE.Texture, back: THREE.Texture, base: string) {
  const b = getShape(shape).bounds
  const model = GARMENT_MODELS[shape]
  // Altezza del modello (1) = altezza della sagoma; il fondo del capo coincide con il fondo della sagoma
  const scale = b.maxY - b.minY
  const uniforms = {
    // profondità davanti/dietro del modello (vedi depthMap); senza mappa tutto è visibile
    uDepth: { value: EMPTY as THREE.Texture },
    uDepthBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    uDepthOn: { value: 0 },
    uTexel: { value: 0.005 },
    uFront: { value: front },
    uBack: { value: back },
    uBase: { value: new THREE.Color(base) },
    uScale: { value: scale },
    uMinX: { value: b.minX },
    uMinY: { value: b.minY },
    uW: { value: b.maxX - b.minX },
    uH: { value: b.maxY - b.minY },
    uSleeveL: { value: EMPTY as THREE.Texture },
    uSleeveR: { value: EMPTY as THREE.Texture },
    uSL: { value: new THREE.Vector4(0, 0, 1, 1) },
    uSR: { value: new THREE.Vector4(0, 0, 1, 1) },
    uSLA: { value: new THREE.Vector2() },
    uSRA: { value: new THREE.Vector2() },
    // 1 = la manica ha un fondo proprio (all-over, colore della sezione) e copre tutto il braccio
    uSFull: { value: new THREE.Vector2(0, 0) },
    uShoulder: { value: new THREE.Vector3(model?.sleeve?.topY ?? 0, model?.sleeve?.z ?? 0, model?.sleeve?.minAbsX ?? 99) },
    uArm: { value: new THREE.Vector2(...(model?.sleeve?.dir ?? [0, -1])).normalize() },
    uMm: { value: model?.unitPerMm ?? 0.001 },
    uPair: { value: model?.pair ?? 0 },
    uCavity: { value: model?.cavity === false ? 0 : 1 },
  }
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0, side: THREE.DoubleSide })
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vObjNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;\nvObjNormal = normal;')
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vObjPos;
varying vec3 vObjNormal;
uniform sampler2D uFront;
uniform sampler2D uBack;
uniform vec3 uBase;
uniform float uScale, uMinX, uMinY, uW, uH;
uniform sampler2D uSleeveL;
uniform sampler2D uSleeveR;
uniform vec4 uSL, uSR;
uniform vec2 uSLA, uSRA;
uniform vec2 uSFull;
uniform vec3 uShoulder;
uniform vec2 uArm;
uniform float uMm;
uniform float uPair;
uniform float uCavity;
uniform sampler2D uDepth;
uniform vec4 uDepthBox;
uniform float uDepthOn, uTexel;
// elementi della manica: proiezione laterale; dal pezzo (mm) si risale alle coordinate del canvas
vec4 sleeveSample(sampler2D tex, vec4 rect, vec2 anchor, float dxMm, float dyMm) {
  vec2 p = vec2(anchor.x + dxMm, anchor.y - dyMm);
  vec2 uv = (p - rect.xy) / rect.zw;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  vec4 c = texture2D(tex, clamp(uv, 0.0, 1.0));
  c.a *= inside;
  return c;
}
// pannello: dove la superficie 3D esce di poco dalla sagoma piana (orli, risvolti, pieghe) si usa
// il colore più vicino verso l'interno invece di lasciare il colore base scoperto
vec4 panelSample(sampler2D tex, vec2 uv) {
  vec4 c = texture2D(tex, uv);
  for (int i = 1; i <= 4; i++) {
    if (c.a > 0.5) break;
    float k = float(i) * 0.06;
    c = texture2D(tex, clamp(mix(uv, vec2(0.5, 0.55), k), 0.0, 1.0));
  }
  return c;
}`,
      )
      .replace(
        '#include <map_fragment>',
        `// punto del modello -> coordinate della sagoma 2D -> coordinate del pannello
// capi in coppia: ogni pezzo usa la sagoma di uno solo, centrata sul proprio asse
float px = vObjPos.x - sign(vObjPos.x) * uPair;
vec2 s = vec2(px * uScale, (vObjPos.y + 0.5) * uScale + uMinY);
float u = (s.x - uMinX) / uW;
float v = (s.y - uMinY) / uH;
vec4 f = panelSample(uFront, vec2(u, v));
vec4 bk = panelSample(uBack, vec2(1.0 - u, v)); // il retro è disegnato visto da dietro
vec3 nrm = normalize(vObjNormal);
float wf = smoothstep(-0.28, 0.28, nrm.z);
float vis = 1.0;
float cavity = 0.0;
if (uDepthOn > 0.5) {
  // visibile dal davanti / da dietro? tolleranza più larga dove la superficie è di taglio
  vec4 d = texture2D(uDepth, (vObjPos.xy - uDepthBox.xy) / uDepthBox.zw);
  float slope = min(length(nrm.xy) / max(abs(nrm.z), 0.05), 20.0);
  float tol = 0.008 + 1.5 * uTexel * slope;
  float covered = step(-1000.0, d.r);
  float vf = covered < 0.5 ? 1.0 : step(d.r - tol, vObjPos.z);
  float vb = covered < 0.5 ? 1.0 : step(vObjPos.z, d.g + tol);
  // cavità: superficie in vista ma molto più indietro dei dintorni (interno del cappuccio, del collo),
  // rivolta verso chi guarda: in ombra e senza grafica
  float facing = 1.0 - smoothstep(0.6, 1.4, slope);
  float cf = vf * covered * smoothstep(0.035, 0.09, d.b - vObjPos.z);
  float cb = vb * covered * smoothstep(0.035, 0.09, vObjPos.z - d.a);
  cavity = uCavity * facing * (vf * vb > 0.5 ? min(cf, cb) : max(cf, cb));
  // solo davanti → fronte, solo dietro → retro, entrambi (fianchi, parti sottili) → secondo la normale
  wf = vf * vb > 0.5 ? wf : vf;
  vis = max(vf, vb) * (1.0 - cavity);
}
vec4 tx = mix(bk, f, wf);
vec3 col = mix(uBase, tx.rgb, tx.a * vis);
// maniche: proiezione perpendicolare al braccio. Lungo il braccio (dalla sommità della manica)
// si misura la quota del pezzo; l'asse fronte-retro dà l'ascissa. Il lato esterno del braccio
// è la perpendicolare alla direzione, rivolta verso l'alto/esterno (per un braccio verticale: +x).
if (abs(vObjPos.x) > uShoulder.z) {
  if (vObjPos.x > 0.0) {
    // manica sinistra vista dall'esterno: la destra del pezzo va verso il retro (-z)
    vec2 d = uArm;
    vec2 o = vec2(-d.y, d.x);
    float along = dot(vObjPos.xy - vec2(uShoulder.z, uShoulder.x), d) / uMm;
    vec4 sl = sleeveSample(uSleeveL, uSL, uSLA, (uShoulder.y - vObjPos.z) / uMm, along);
    col = mix(col, sl.rgb, sl.a * max(uSFull.x, smoothstep(0.1, 0.5, dot(nrm.xy, o))));
  } else {
    vec2 d = vec2(-uArm.x, uArm.y);
    vec2 o = vec2(d.y, -d.x);
    float along = dot(vObjPos.xy - vec2(-uShoulder.z, uShoulder.x), d) / uMm;
    vec4 sr = sleeveSample(uSleeveR, uSR, uSRA, (vObjPos.z - uShoulder.y) / uMm, along);
    col = mix(col, sr.rgb, sr.a * max(uSFull.y, smoothstep(0.1, 0.5, dot(nrm.xy, o))));
  }
}
diffuseColor.rgb *= col * (1.0 - 0.55 * cavity);`,
      )
      // luce sul lato che si vede: nei modelli con normali incoerenti (gusci a doppio strato) le facce
      // con la normale girata verso l'interno risulterebbero scure
      .replace(
        '#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\nif (dot(normal, vViewPosition) < 0.0) normal = -normal;',
      )
  }
  return { mat, uniforms }
}

/**
 * Materiale del pezzo. La stampa del cartamodello viene letta con l'adattamento al pezzo calcolato
 * pixel per pixel dalla tabella `fit` (vedi fitTable): con le UV adattate solo ai vertici, dentro
 * ogni triangolo le linee delle grafiche diventerebbero spezzate. Il livello delle fasce usa le UV
 * originali del modello (attributo uvModel), così le righe restano dritte.
 */
function pieceMaterial(map: THREE.Texture, fit: THREE.DataTexture, overlay?: THREE.Texture) {
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.86, metalness: 0, side: THREE.DoubleSide })
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uOverlay = { value: overlay ?? EMPTY }
    sh.uniforms.uFit = { value: fit }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 uvModel;\nvarying vec2 vUvModel;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUvModel = uvModel;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uOverlay;
uniform sampler2D uFit;
varying vec2 vUvModel;
vec4 fitRow(float v) {
  float f = clamp(v, 0.0, 1.0) * ${FIT_ROWS - 1}.0;
  float i0 = floor(f);
  float i1 = min(i0 + 1.0, ${FIT_ROWS - 1}.0);
  vec4 a = texture2D(uFit, vec2((i0 + 0.5) / ${FIT_ROWS}.0, 0.5));
  vec4 b = texture2D(uFit, vec2((i1 + 0.5) / ${FIT_ROWS}.0, 0.5));
  return mix(a, b, f - i0);
}
vec2 fitUv(vec2 m) {
  vec4 r = fitRow(m.y);
  float u = clamp(m.x, -0.05, 1.05);
  return vec2(u < 0.5 ? mix(r.x, r.w, 2.0 * u) : mix(r.w, r.y, 2.0 * u - 1.0), r.z);
}`)
      .replace('#include <map_fragment>', `#ifdef USE_MAP
diffuseColor *= texture2D(map, fitUv(vUvModel));
#endif
vec4 ovl = texture2D(uOverlay, vUvModel);
diffuseColor.rgb = mix(diffuseColor.rgb, ovl.rgb, ovl.a);`)
  }
  mat.customProgramCacheKey = () => 'piece-fit'
  return mat
}

/** Tabella dell'adattamento come texture (una riga di FIT_ROWS texel [dl, dr, dv, dm]). */
function fitTexture(table: Float32Array) {
  const t = new THREE.DataTexture(table, FIT_ROWS, 1, THREE.RGBAFormat, THREE.FloatType)
  t.minFilter = THREE.NearestFilter
  t.magFilter = THREE.NearestFilter
  t.needsUpdate = true
  return t
}

/** Capo ricostruito dai pezzi: ogni mesh con la texture del suo pezzo, le finiture nel colore dei profili. */

export function PieceGarment({ shape, geos, textures, overlays = {}, shapes, baseColor, trimColor }: {
  shape: ModelShape; geos: THREE.BufferGeometry[]; textures: Partial<Record<string, THREE.Texture>>; overlays?: Partial<Record<string, THREE.Texture>>
  shapes: PieceShapes; baseColor: string; trimColor: string
}) {
  // UV adattate al pezzo del prodotto: le gambe per giro e altezza, busto e maniche con ascella e orlo allineati
  const shapeKey = JSON.stringify(Object.keys(shapes).map((k) => [k, shapes[k as keyof PieceShapes]?.outline.length, shapes[k as keyof PieceShapes]?.anchor]))
  const { fitted, fits } = useMemo(() => {
    const fits = new Map<string, THREE.DataTexture>()
    const fitted = geos.map((g) => {
      const piece = g.userData.piece as string
      const sh = shapes[piece as keyof PieceShapes]
      if (!sh || !g.attributes.uv) return g
      const table = fitTable(sh, piece, MODEL_PIECES[shape]?.[piece], LEG_MODEL_CROTCH[shape])
      if (!fits.has(piece)) fits.set(piece, fitTexture(table))
      const out = g.clone()
      // UV quantizzate (interi normalizzati): lette con getX/getY, che le riportano a 0..1
      const src = g.attributes.uv
      const ts = new Float32Array(src.count * 2)
      for (let i = 0; i < src.count; i++) { ts[i * 2] = src.getX(i); ts[i * 2 + 1] = src.getY(i) }
      // UV adattate ai vertici (le usa solo three per la mappa; il materiale le ricalcola per pixel)
      out.setAttribute('uv', new THREE.BufferAttribute(fitUv(ts, table), 2))
      // UV originali del modello: adattamento pixel per pixel e livello delle fasce
      out.setAttribute('uvModel', new THREE.BufferAttribute(ts, 2))
      return out
    })
    return { fitted, fits }
  }, [geos, shapeKey, shape]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    for (const g of fitted) if (!geos.includes(g)) g.dispose()
    for (const t of fits.values()) t.dispose()
  }, [fitted, fits, geos])
  const mats = useMemo(() => {
    const out = new Map<string, THREE.MeshStandardMaterial>()
    for (const [k, t] of Object.entries(textures)) {
      const fit = fits.get(k)
      if (t && fit) out.set(k, pieceMaterial(t, fit, overlays[k]))
    }
    return out
  }, [textures, overlays, fits])
  const trim = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0, side: THREE.DoubleSide }), [])
  const plain = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0, side: THREE.DoubleSide }), [])
  useEffect(() => { trim.color.set(trimColor); plain.color.set(baseColor) }, [trim, plain, trimColor, baseColor])
  useEffect(() => () => { for (const m of mats.values()) m.dispose() }, [mats])
  useEffect(() => () => { trim.dispose(); plain.dispose() }, [trim, plain])
  const scale = useMemo(() => {
    const box = new THREE.Box3()
    for (const g of geos) { g.computeBoundingBox(); box.union(g.boundingBox!) }
    return Math.min(1.78, 2.3 / Math.max(0.01, box.max.x - box.min.x))
  }, [geos])
  return (
    <group scale={scale} position={[0, 0.02, 0]}>
      {fitted.map((g, i) => {
        const piece = g.userData.piece as string
        return <mesh key={i} geometry={g} material={mats.get(piece) ?? (piece === 'trim' ? trim : plain)} castShadow receiveShadow />
      })}
    </group>
  )
}

/** Il modello ha le mesh dei pezzi (front, back...) con le UV per la ricostruzione? */
export const hasPieceMeshes = (geos: THREE.BufferGeometry[], kinds: string[]) =>
  geos.some((g) => g.attributes.uv && kinds.includes(g.userData.piece as string))

export function ModelGarment({ shape, geos, front, back, baseColor, sleeveLeft, sleeveRight }: {
  shape: ModelShape; geos: THREE.BufferGeometry[]; front: THREE.Texture; back: THREE.Texture; baseColor: string
  sleeveLeft?: SleeveTexture | null; sleeveRight?: SleeveTexture | null
}) {
  const { mat, uniforms } = useMemo(() => projectionMaterial(shape, front, back, baseColor), [shape, front, back]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { uniforms.uBase.value.set(baseColor) }, [baseColor, uniforms])
  useEffect(() => {
    uniforms.uSleeveL.value = sleeveLeft?.texture ?? EMPTY
    uniforms.uSleeveR.value = sleeveRight?.texture ?? EMPTY
    if (sleeveLeft) { uniforms.uSL.value.set(...sleeveLeft.rect); uniforms.uSLA.value.set(...sleeveLeft.anchor) }
    if (sleeveRight) { uniforms.uSR.value.set(...sleeveRight.rect); uniforms.uSRA.value.set(...sleeveRight.anchor) }
    uniforms.uSFull.value.set(sleeveLeft?.full ? 1 : 0, sleeveRight?.full ? 1 : 0)
  }, [sleeveLeft, sleeveRight, uniforms])
  useEffect(() => {
    const d = depthMap(geos)
    uniforms.uDepth.value = d.tex
    uniforms.uDepthBox.value.copy(d.box)
    uniforms.uTexel.value = d.texel
    uniforms.uDepthOn.value = 1
  }, [geos, uniforms])
  useEffect(() => () => mat.dispose(), [mat])
  // altezza 1 → 1.78 unità di scena; i modelli con le braccia aperte vengono ridotti per restare nell'inquadratura
  const scale = useMemo(() => {
    const box = new THREE.Box3()
    for (const g of geos) { g.computeBoundingBox(); box.union(g.boundingBox!) }
    return Math.min(1.78, 2.3 / Math.max(0.01, box.max.x - box.min.x))
  }, [geos])
  return (
    <group scale={scale} position={[0, 0.02, 0]}>
      {geos.map((g, i) => <mesh key={i} geometry={g} material={mat} castShadow receiveShadow />)}
    </group>
  )
}
