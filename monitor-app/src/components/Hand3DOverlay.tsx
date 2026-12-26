import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { FingerCode } from '../typing/fingerMap';
import type { HandMaterialId } from '../types';

export interface Hand3DOverlayProps {
  /** Keyboard SVG coordinate space width/height */
  svgWidth: number;
  svgHeight: number;
  /** Resting/target key coordinates in SVG units for active finger (null if hidden) */
  activeFinger: FingerCode | null;
  targetCoord: { x: number; y: number } | null;
  shiftFinger: FingerCode | null;
  shiftCoord: { x: number; y: number } | null;
  /** Press strike feedback */
  lastPressed?: { finger: FingerCode; correct: boolean; seq: number } | null;
  theme: 'light' | 'dark';
  /** Equipped translucent glass material preset from Rewards Vault. */
  handMaterial?: HandMaterialId | string;
  /** When false (e.g. inactive tab), pauses rAF loop without destroying WebGL context. */
  active?: boolean;
  activeHandOnly?: boolean;
  /** Invoked when WebGL cannot initialize or both hand GLBs fail to load. */
  onUnavailable?: () => void;
}

type HandSide = 'left' | 'right';
type FingerSlot = 'pinky' | 'ring' | 'middle' | 'index' | 'thumb';

interface FingerJointAngles {
  metaX: number;
  metaY: number;
  proxX: number;
  proxY: number;
  interX: number;
  distX: number;
}

interface HandPoseState {
  rootX: number;
  rootY: number;
  rootZ: number;
  wristX: number;
  wristY: number;
  wristZ: number;
  fingers: Record<FingerSlot, FingerJointAngles>;
  glow: Record<FingerSlot, number>;
}

interface FingerRig {
  slot: FingerSlot;
  meta: THREE.Bone;
  prox: THREE.Bone;
  inter: THREE.Bone | null;
  dist: THREE.Bone;
  tip: THREE.Bone;
  restMetaQ: THREE.Quaternion;
  restProxQ: THREE.Quaternion;
  restInterQ: THREE.Quaternion | null;
  restDistQ: THREE.Quaternion;
}

interface HandGlassUniforms {
  uPresence: { value: number };
  uActiveWeights0: { value: THREE.Vector4 };
  uActiveWeights1: { value: number };
  uActiveColor: { value: THREE.Color };
  uActiveTintStrength: { value: number };
  uActiveEmissive: { value: number };
  uActiveAlphaBoost: { value: number };
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uRimAlphaBoost: { value: number };
  uRimIsDark: { value: number };
  uFadeTopY: { value: number };
  uFadeBottomY: { value: number };
  uWristFadeLo: { value: number };
  uWristFadeHi: { value: number };
}

interface LoadedHandRig {
  side: HandSide;
  sFactor: number;
  scaleGroup: THREE.Group;
  wrist: THREE.Bone;
  restWristQ: THREE.Quaternion;
  fingers: Record<FingerSlot, FingerRig>;
  material: THREE.MeshPhysicalMaterial;
  depthMaterial: THREE.MeshBasicMaterial;
  uniforms: HandGlassUniforms;
  homeRoot: THREE.Vector3;
  homeTipsSvg: Record<FingerSlot, { x: number; y: number }>;
  current: HandPoseState;
  target: HandPoseState;
  homePose: HandPoseState;
  poseCache: Map<string, HandPoseState>;
  halo: THREE.Sprite;
  haloMat: THREE.SpriteMaterial;
  presence: number;
  haloOpacity: number;
  haloColor: THREE.Color;
  haloPos: THREE.Vector3;
  haloScale: number;
  strike: {
    slot: FingerSlot;
    correct: boolean;
    elapsed: number;
  } | null;
}

const FINGER_SLOTS: readonly FingerSlot[] = ['pinky', 'ring', 'middle', 'index', 'thumb'];

const SLOT_PREFIX: Record<FingerSlot, string> = {
  pinky: 'pinky-finger',
  ring: 'ring-finger',
  middle: 'middle-finger',
  index: 'index-finger',
  thumb: 'thumb'
};

const FINGER_TO_HAND_SLOT: Record<FingerCode, { side: HandSide; slot: FingerSlot }> = {
  '左1': { side: 'left', slot: 'pinky' },
  '左2': { side: 'left', slot: 'ring' },
  '左3': { side: 'left', slot: 'middle' },
  '左4': { side: 'left', slot: 'index' },
  '左5': { side: 'left', slot: 'thumb' },
  '右1': { side: 'right', slot: 'thumb' },
  '右2': { side: 'right', slot: 'index' },
  '右3': { side: 'right', slot: 'middle' },
  '右4': { side: 'right', slot: 'ring' },
  '右5': { side: 'right', slot: 'pinky' }
};

// Uniform anatomical scale: matches real WebXR hand span (~7.1cm splayed, ~5.7cm typing)
// to the 760-unit keyboard coordinate space (50 SVG units per ANSI key pitch).
const HAND_SCALE = 2220;
const MAX_POSE_CACHE_ENTRIES = 160;

// Module-level GLB buffer cache so tab switches and hand toggles never re-fetch over IPC/HTTP.
const glbBufferCache = new Map<string, Promise<ArrayBuffer>>();

function fetchGlbArrayBuffer(url: string): Promise<ArrayBuffer> {
  let cached = glbBufferCache.get(url);
  if (!cached) {
    cached = fetch(url)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to fetch GLB (${res.status})`);
        }
        return res.arrayBuffer();
      })
      .catch((err) => {
        glbBufferCache.delete(url);
        throw err;
      });
    glbBufferCache.set(url, cached);
  }
  return cached;
}

// Base rigid rotations mapping WebXR GLB coordinates into camera space:
// +X = right, +Y = up (toward number row), +Z = out of keyboard (dorsal toward camera).
// Both matrices have determinant +1 (pure rotations, no mirroring).
const ORIENT_LEFT_MAT = new THREE.Matrix4().set(
  0, 0, -1, 0,
  0, -1, 0, 0,
  -1, 0, 0, 0,
  0, 0, 0, 1
);
const ORIENT_RIGHT_MAT = new THREE.Matrix4().set(
  0, 0, 1, 0,
  0, -1, 0, 0,
  1, 0, 0, 0,
  0, 0, 0, 1
);

// Keyboard home-row coordinates scaled relative to canonical 760x388 SVG layout.
const BASE_SVG_W = 760;
const BASE_SVG_H = 388;
const BASE_HOME_KEYS: Record<HandSide, Record<FingerSlot, { x: number; y: number }>> = {
  left: {
    pinky: { x: 117.5, y: 123 },
    ring: { x: 167.5, y: 123 },
    middle: { x: 217.5, y: 123 },
    index: { x: 267.5, y: 123 },
    thumb: { x: 326, y: 217 }
  },
  right: {
    thumb: { x: 378, y: 217 },
    index: { x: 417.5, y: 123 },
    middle: { x: 467.5, y: 123 },
    ring: { x: 517.5, y: 123 },
    pinky: { x: 567.5, y: 123 }
  }
};

// Base arched touch-typing posture (negative rx curls fingertip down toward keyboard).
function makeHomeAngles(side: HandSide): {
  wrist: [number, number, number];
  fingers: Record<FingerSlot, FingerJointAngles>;
} {
  const s = side === 'right' ? 1 : -1;
  return {
    wrist: [-0.06, s * 0.16, s * -0.04],
    fingers: {
      pinky: { metaX: 0, metaY: 0, proxX: -0.22, proxY: s * -0.03, interX: -0.34, distX: -0.18 },
      ring: { metaX: 0, metaY: 0, proxX: -0.39, proxY: 0, interX: -0.56, distX: -0.32 },
      middle: { metaX: 0, metaY: 0, proxX: -0.48, proxY: s * 0.04, interX: -0.7, distX: -0.39 },
      index: { metaX: 0, metaY: 0, proxX: -0.44, proxY: s * 0.09, interX: -0.61, distX: -0.34 },
      thumb: { metaX: -0.1, metaY: s * -0.18, proxX: -0.18, proxY: 0, interX: 0, distX: -0.12 }
    }
  };
}

interface JointLimits {
  metaX: [number, number];
  metaY: [number, number];
  proxX: [number, number];
  proxY: [number, number];
  interX: [number, number];
  distX: [number, number];
}

function getJointLimits(slot: FingerSlot, side: HandSide): JointLimits {
  const s = side === 'right' ? 1 : -1;
  if (slot === 'thumb') {
    return {
      metaX: [-0.52, 0.34],
      metaY: s > 0 ? [-0.58, 0.32] : [-0.32, 0.58],
      proxX: [-0.58, 0.22],
      proxY: [-0.24, 0.24],
      interX: [0, 0],
      distX: [-0.52, 0.14]
    };
  }
  return {
    metaX: [-0.12, 0.14],
    metaY: [-0.08, 0.08],
    proxX: [-0.95, 0.22],
    proxY: [-0.38, 0.38],
    interX: [-1.12, -0.04],
    distX: [-0.74, -0.04]
  };
}

const STRIKE_DOWN_S = 0.045;
const STRIKE_UP_S = 0.115;
const STRIKE_TOTAL_S = STRIKE_DOWN_S + STRIKE_UP_S;

const TMP_EULER = new THREE.Euler(0, 0, 0, 'XYZ');
const TMP_QUAT = new THREE.Quaternion();
const TMP_VEC = new THREE.Vector3();
const COLOR_TARGET_LIGHT = new THREE.Color('#ff5c12');
const COLOR_TARGET_DARK = new THREE.Color('#ff7937');
const COLOR_ERR_LIGHT = new THREE.Color('#ff3b30');
const COLOR_ERR_DARK = new THREE.Color('#ff453a');

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function cloneFingerAngles(a: FingerJointAngles): FingerJointAngles {
  return {
    metaX: a.metaX,
    metaY: a.metaY,
    proxX: a.proxX,
    proxY: a.proxY,
    interX: a.interX,
    distX: a.distX
  };
}

function clonePose(p: HandPoseState): HandPoseState {
  return {
    rootX: p.rootX,
    rootY: p.rootY,
    rootZ: p.rootZ,
    wristX: p.wristX,
    wristY: p.wristY,
    wristZ: p.wristZ,
    fingers: {
      pinky: cloneFingerAngles(p.fingers.pinky),
      ring: cloneFingerAngles(p.fingers.ring),
      middle: cloneFingerAngles(p.fingers.middle),
      index: cloneFingerAngles(p.fingers.index),
      thumb: cloneFingerAngles(p.fingers.thumb)
    },
    glow: { ...p.glow }
  };
}

function applyBoneEuler(
  bone: THREE.Bone,
  restQ: THREE.Quaternion,
  rx: number,
  ry = 0,
  rz = 0
): void {
  TMP_EULER.set(rx, ry, rz, 'XYZ');
  TMP_QUAT.setFromEuler(TMP_EULER);
  bone.quaternion.copy(restQ).multiply(TMP_QUAT);
}

/**
 * Updates only the single 2..5 bone finger chain instead of traversing the entire 30-bone hand skeleton.
 */
function updateFingerChainWorld(fr: FingerRig, startAt: 'meta' | 'prox' | 'inter' | 'dist'): void {
  const stepBone = (bone: THREE.Bone) => {
    bone.updateMatrix();
    if (bone.parent) {
      bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix);
    } else {
      bone.matrixWorld.copy(bone.matrix);
    }
  };
  if (startAt === 'meta') stepBone(fr.meta);
  if (startAt === 'meta' || startAt === 'prox') stepBone(fr.prox);
  if (fr.inter && (startAt === 'meta' || startAt === 'prox' || startAt === 'inter')) {
    stepBone(fr.inter);
  }
  stepBone(fr.dist);
  stepBone(fr.tip);
}

function syncWristFadeUniforms(rig: LoadedHandRig): void {
  TMP_VEC.setFromMatrixPosition(rig.wrist.matrixWorld);
  rig.uniforms.uWristFadeLo.value = TMP_VEC.y - 8 * rig.sFactor;
  rig.uniforms.uWristFadeHi.value = TMP_VEC.y + 105 * rig.sFactor;
}

function applyPoseToRig(
  rig: LoadedHandRig,
  pose: HandPoseState,
  strikeInfo: { slot: FingerSlot; strength: number } | null
): void {
  let rootZOffset = 0;
  let wristStrikeX = 0;
  if (strikeInfo && strikeInfo.strength > 0) {
    rootZOffset = -6.5 * rig.sFactor * strikeInfo.strength;
    wristStrikeX = -0.012 * strikeInfo.strength;
  }

  rig.scaleGroup.position.set(pose.rootX, pose.rootY, pose.rootZ + rootZOffset);
  applyBoneEuler(
    rig.wrist,
    rig.restWristQ,
    pose.wristX + wristStrikeX,
    pose.wristY,
    pose.wristZ
  );

  for (const slot of FINGER_SLOTS) {
    const fr = rig.fingers[slot];
    const ang = pose.fingers[slot];
    const strikeK = strikeInfo && strikeInfo.slot === slot ? strikeInfo.strength : 0;
    const isThumb = slot === 'thumb';

    const proxStrike = strikeK * (isThumb ? -0.06 : -0.07);
    const interStrike = strikeK * (isThumb ? 0 : -0.052);
    const distStrike = strikeK * (isThumb ? -0.05 : -0.035);

    applyBoneEuler(fr.meta, fr.restMetaQ, ang.metaX, ang.metaY, 0);
    applyBoneEuler(fr.prox, fr.restProxQ, ang.proxX + proxStrike, ang.proxY, 0);
    if (fr.inter && fr.restInterQ) {
      applyBoneEuler(fr.inter, fr.restInterQ, ang.interX + interStrike, 0, 0);
    }
    applyBoneEuler(fr.dist, fr.restDistQ, ang.distX + distStrike, 0, 0);
  }

  rig.scaleGroup.updateMatrixWorld(true);
  syncWristFadeUniforms(rig);
}

function disposeMaterialWithMaps(mat: THREE.Material | null | undefined): void {
  if (!mat) return;
  const record = mat as unknown as Record<string, unknown>;
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
    const tex = record[key];
    if (tex && typeof (tex as THREE.Texture).dispose === 'function') {
      (tex as THREE.Texture).dispose();
    }
  }
  mat.dispose();
}

function disposeLoadedScene(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const skeletons = new Set<THREE.Skeleton>();

  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh && obj.skeleton) {
      skeletons.add(obj.skeleton);
    }
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geometries.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m) materials.add(m);
      }
    }
  });

  for (const skel of skeletons) {
    skel.dispose();
  }
  for (const geom of geometries) {
    geom.dispose();
  }
  for (const mat of materials) {
    disposeMaterialWithMaps(mat);
  }
}

function createHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const c = size / 2;
    const g = ctx.createRadialGradient(c, c, 2, c, c, c);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
    g.addColorStop(0.24, 'rgba(255, 255, 255, 0.62)');
    g.addColorStop(0.55, 'rgba(255, 255, 255, 0.16)');
    g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Adds per-vertex finger bone influence attributes (`aFingerW0`, `aFingerW1`) so the
 * active finger smoothly glows warm orange right inside the sculpted frosted-glass mesh.
 */
function attachFingerWeightAttributes(skinned: THREE.SkinnedMesh): void {
  const geom = skinned.geometry;
  const skinIndex = geom.getAttribute('skinIndex');
  const skinWeight = geom.getAttribute('skinWeight');
  const pos = geom.getAttribute('position');
  if (!skinIndex || !skinWeight || !pos) return;

  const bones = skinned.skeleton.bones;
  const boneMeta: Array<{ slotIdx: number; scale: number }> = bones.map((b) => {
    const n = b.name;
    let slotIdx = -1;
    if (n.startsWith('thumb-')) slotIdx = 0;
    else if (n.startsWith('index-finger-')) slotIdx = 1;
    else if (n.startsWith('middle-finger-')) slotIdx = 2;
    else if (n.startsWith('ring-finger-')) slotIdx = 3;
    else if (n.startsWith('pinky-finger-')) slotIdx = 4;
    // Fade glow softly toward the palm instead of lighting the entire metacarpal slab.
    let scale = 1.0;
    if (n.endsWith('-metacarpal')) {
      scale = slotIdx === 0 ? 0.36 : 0.14;
    } else if (n.endsWith('-phalanx-proximal')) {
      scale = 0.66;
    }
    return { slotIdx, scale };
  });

  const count = pos.count;
  const w0 = new Float32Array(count * 4);
  const w1 = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const idx = [skinIndex.getX(i), skinIndex.getY(i), skinIndex.getZ(i), skinIndex.getW(i)];
    const wt = [skinWeight.getX(i), skinWeight.getY(i), skinWeight.getZ(i), skinWeight.getW(i)];
    let acc0 = 0;
    let acc1 = 0;
    let acc2 = 0;
    let acc3 = 0;
    let acc4 = 0;
    for (let k = 0; k < 4; k++) {
      const bi = Math.round(idx[k]);
      const meta = boneMeta[bi];
      if (!meta || meta.slotIdx < 0) continue;
      const contrib = wt[k] * meta.scale;
      if (meta.slotIdx === 0) acc0 += contrib;
      else if (meta.slotIdx === 1) acc1 += contrib;
      else if (meta.slotIdx === 2) acc2 += contrib;
      else if (meta.slotIdx === 3) acc3 += contrib;
      else acc4 += contrib;
    }
    w0[i * 4] = Math.min(1, acc0);
    w0[i * 4 + 1] = Math.min(1, acc1);
    w0[i * 4 + 2] = Math.min(1, acc2);
    w0[i * 4 + 3] = Math.min(1, acc3);
    w1[i] = Math.min(1, acc4);
  }

  geom.setAttribute('aFingerW0', new THREE.BufferAttribute(w0, 4));
  geom.setAttribute('aFingerW1', new THREE.BufferAttribute(w1, 1));
}

interface HandMaterialLook {
  baseColor: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  opacity: number;
  activeColor: string;
  activeTintStrength: number;
  activeEmissive: number;
  activeAlphaBoost: number;
  rimColor: string;
  rimStrength: number;
  rimAlphaBoost: number;
  rimEmissive: boolean;
}

function normalizeHandMaterial(id: HandMaterialId | string | undefined): HandMaterialId {
  if (
    id === 'aurora' ||
    id === 'ember' ||
    id === 'obsidian_gold' ||
    id === 'jade_glass' ||
    id === 'rose_quartz' ||
    id === 'cobalt_neon' ||
    id === 'frost'
  ) {
    return id;
  }
  return 'frost';
}

function getHandMaterialLook(
  theme: 'light' | 'dark',
  materialId: HandMaterialId | string | undefined
): HandMaterialLook {
  const mat = normalizeHandMaterial(materialId);
  const isDark = theme === 'dark';

  if (mat === 'aurora') {
    return isDark
      ? {
          baseColor: '#56b8b0',
          roughness: 0.22,
          metalness: 0.16,
          clearcoat: 0.78,
          clearcoatRoughness: 0.16,
          opacity: 0.3,
          activeColor: '#ff7d47',
          activeTintStrength: 0.82,
          activeEmissive: 0.44,
          activeAlphaBoost: 0.34,
          rimColor: '#86f6ea',
          rimStrength: 0.78,
          rimAlphaBoost: 0.4,
          rimEmissive: true
        }
      : {
          baseColor: '#7bc8c4',
          roughness: 0.25,
          metalness: 0.08,
          clearcoat: 0.72,
          clearcoatRoughness: 0.18,
          opacity: 0.28,
          activeColor: '#ff5c12',
          activeTintStrength: 0.84,
          activeEmissive: 0.2,
          activeAlphaBoost: 0.34,
          rimColor: '#0e746c',
          rimStrength: 0.72,
          rimAlphaBoost: 0.36,
          rimEmissive: false
        };
  }

  if (mat === 'ember') {
    return isDark
      ? {
          baseColor: '#c9764d',
          roughness: 0.28,
          metalness: 0.16,
          clearcoat: 0.66,
          clearcoatRoughness: 0.22,
          opacity: 0.31,
          activeColor: '#ff8b4a',
          activeTintStrength: 0.88,
          activeEmissive: 0.52,
          activeAlphaBoost: 0.35,
          rimColor: '#ffc299',
          rimStrength: 0.74,
          rimAlphaBoost: 0.38,
          rimEmissive: true
        }
      : {
          baseColor: '#d99573',
          roughness: 0.32,
          metalness: 0.06,
          clearcoat: 0.62,
          clearcoatRoughness: 0.24,
          opacity: 0.28,
          activeColor: '#f04a0c',
          activeTintStrength: 0.88,
          activeEmissive: 0.22,
          activeAlphaBoost: 0.34,
          rimColor: '#8f310c',
          rimStrength: 0.7,
          rimAlphaBoost: 0.35,
          rimEmissive: false
        };
  }

  if (mat === 'jade_glass') {
    return isDark
      ? {
          baseColor: '#2f9e75',
          roughness: 0.2,
          metalness: 0.14,
          clearcoat: 0.86,
          clearcoatRoughness: 0.14,
          opacity: 0.34,
          activeColor: '#56e39f',
          activeTintStrength: 0.82,
          activeEmissive: 0.42,
          activeAlphaBoost: 0.34,
          rimColor: '#a7f3d0',
          rimStrength: 0.8,
          rimAlphaBoost: 0.38,
          rimEmissive: true
        }
      : {
          baseColor: '#69c29f',
          roughness: 0.22,
          metalness: 0.06,
          clearcoat: 0.8,
          clearcoatRoughness: 0.16,
          opacity: 0.3,
          activeColor: '#10b981',
          activeTintStrength: 0.84,
          activeEmissive: 0.18,
          activeAlphaBoost: 0.34,
          rimColor: '#047857',
          rimStrength: 0.72,
          rimAlphaBoost: 0.36,
          rimEmissive: false
        };
  }

  if (mat === 'rose_quartz') {
    return isDark
      ? {
          baseColor: '#d98fa8',
          roughness: 0.24,
          metalness: 0.12,
          clearcoat: 0.82,
          clearcoatRoughness: 0.15,
          opacity: 0.32,
          activeColor: '#ff79b0',
          activeTintStrength: 0.85,
          activeEmissive: 0.46,
          activeAlphaBoost: 0.35,
          rimColor: '#fbcfe8',
          rimStrength: 0.78,
          rimAlphaBoost: 0.38,
          rimEmissive: true
        }
      : {
          baseColor: '#e6a8be',
          roughness: 0.26,
          metalness: 0.05,
          clearcoat: 0.76,
          clearcoatRoughness: 0.18,
          opacity: 0.29,
          activeColor: '#e11d74',
          activeTintStrength: 0.84,
          activeEmissive: 0.2,
          activeAlphaBoost: 0.34,
          rimColor: '#9d174d',
          rimStrength: 0.7,
          rimAlphaBoost: 0.35,
          rimEmissive: false
        };
  }

  if (mat === 'cobalt_neon') {
    return isDark
      ? {
          baseColor: '#2563eb',
          roughness: 0.18,
          metalness: 0.3,
          clearcoat: 0.92,
          clearcoatRoughness: 0.12,
          opacity: 0.36,
          activeColor: '#38bdf8',
          activeTintStrength: 0.88,
          activeEmissive: 0.56,
          activeAlphaBoost: 0.36,
          rimColor: '#7dd3fc',
          rimStrength: 0.9,
          rimAlphaBoost: 0.42,
          rimEmissive: true
        }
      : {
          baseColor: '#4f7de0',
          roughness: 0.22,
          metalness: 0.2,
          clearcoat: 0.85,
          clearcoatRoughness: 0.15,
          opacity: 0.31,
          activeColor: '#0284c7',
          activeTintStrength: 0.86,
          activeEmissive: 0.22,
          activeAlphaBoost: 0.34,
          rimColor: '#1d4ed8',
          rimStrength: 0.78,
          rimAlphaBoost: 0.38,
          rimEmissive: false
        };
  }

  if (mat === 'obsidian_gold') {
    return isDark
      ? {
          baseColor: '#2d323d',
          roughness: 0.2,
          metalness: 0.34,
          clearcoat: 0.9,
          clearcoatRoughness: 0.14,
          opacity: 0.38,
          activeColor: '#ff9a3c',
          activeTintStrength: 0.86,
          activeEmissive: 0.54,
          activeAlphaBoost: 0.36,
          rimColor: '#ffd166',
          rimStrength: 0.88,
          rimAlphaBoost: 0.42,
          rimEmissive: true
        }
      : {
          baseColor: '#484d58',
          roughness: 0.24,
          metalness: 0.28,
          clearcoat: 0.85,
          clearcoatRoughness: 0.16,
          opacity: 0.32,
          activeColor: '#ff632a',
          activeTintStrength: 0.86,
          activeEmissive: 0.24,
          activeAlphaBoost: 0.35,
          rimColor: '#c48a18',
          rimStrength: 0.84,
          rimAlphaBoost: 0.38,
          rimEmissive: true
        };
  }

  // Default 'frost': crisp frosted pearl / ice glass
  return isDark
    ? {
        baseColor: '#a4adb8',
        roughness: 0.36,
        metalness: 0.14,
        clearcoat: 0.45,
        clearcoatRoughness: 0.28,
        opacity: 0.31,
        activeColor: '#ff7937',
        activeTintStrength: 0.84,
        activeEmissive: 0.38,
        activeAlphaBoost: 0.32,
        rimColor: '#e8edf3',
        rimStrength: 0.64,
        rimAlphaBoost: 0.37,
        rimEmissive: true
      }
    : {
        baseColor: '#b0bac4',
        roughness: 0.42,
        metalness: 0.04,
        clearcoat: 0.45,
        clearcoatRoughness: 0.28,
        opacity: 0.29,
        activeColor: '#ff5c12',
        activeTintStrength: 0.86,
        activeEmissive: 0.16,
        activeAlphaBoost: 0.33,
        rimColor: '#28323e',
        rimStrength: 0.68,
        rimAlphaBoost: 0.34,
        rimEmissive: false
      };
}

function createGlassMaterial(
  svgHeight: number,
  theme: 'light' | 'dark',
  handMaterial: HandMaterialId | string = 'frost'
): { material: THREE.MeshPhysicalMaterial; uniforms: HandGlassUniforms } {
  const look = getHandMaterialLook(theme, handMaterial);
  const uniforms: HandGlassUniforms = {
    uPresence: { value: 1 },
    uActiveWeights0: { value: new THREE.Vector4(0, 0, 0, 0) },
    uActiveWeights1: { value: 0 },
    uActiveColor: { value: new THREE.Color(look.activeColor) },
    uActiveTintStrength: { value: look.activeTintStrength },
    uActiveEmissive: { value: look.activeEmissive },
    uActiveAlphaBoost: { value: look.activeAlphaBoost },
    uRimColor: { value: new THREE.Color(look.rimColor) },
    uRimStrength: { value: look.rimStrength },
    uRimAlphaBoost: { value: look.rimAlphaBoost },
    uRimIsDark: { value: look.rimEmissive ? 1.0 : 0.0 },
    uFadeTopY: { value: svgHeight * 0.24 },
    uFadeBottomY: { value: svgHeight * 0.025 },
    uWristFadeLo: { value: 0 },
    uWristFadeHi: { value: svgHeight * 0.18 }
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(look.baseColor),
    roughness: look.roughness,
    metalness: look.metalness,
    clearcoat: look.clearcoat,
    clearcoatRoughness: look.clearcoatRoughness,
    transparent: true,
    opacity: look.opacity,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    side: THREE.FrontSide
  });

  material.customProgramCacheKey = () => 'st-hand-contour-v3';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aFingerW0;
attribute float aFingerW1;
uniform vec4 uActiveWeights0;
uniform float uActiveWeights1;
varying float vFingerActive;
varying vec3 vHandWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 stHandWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  stHandWp = instanceMatrix * stHandWp;
#endif
stHandWp = modelMatrix * stHandWp;
vHandWorldPos = stHandWp.xyz;
vFingerActive = clamp( dot( aFingerW0, uActiveWeights0 ) + aFingerW1 * uActiveWeights1, 0.0, 1.0 );`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uPresence;
uniform vec3 uActiveColor;
uniform float uActiveTintStrength;
uniform float uActiveEmissive;
uniform float uActiveAlphaBoost;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uRimAlphaBoost;
uniform float uRimIsDark;
uniform float uFadeTopY;
uniform float uFadeBottomY;
uniform float uWristFadeLo;
uniform float uWristFadeHi;
varying float vFingerActive;
varying vec3 vHandWorldPos;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
float stFingerGlow = smoothstep( 0.24, 0.97, vFingerActive );
vec3 stViewDir = normalize( vViewPosition );
float stFresnel = pow( 1.0 - clamp( abs( dot( normalize( normal ), stViewDir ) ), 0.0, 1.0 ), 1.55 );
diffuseColor.rgb = mix( diffuseColor.rgb, uActiveColor, stFingerGlow * uActiveTintStrength );
if ( uRimIsDark > 0.5 ) {
  totalEmissiveRadiance += uRimColor * stFresnel * uRimStrength;
} else {
  diffuseColor.rgb = mix( diffuseColor.rgb, uRimColor, stFresnel * uRimStrength );
}
totalEmissiveRadiance += uActiveColor * stFingerGlow * uActiveEmissive;
float stBottomFade = smoothstep( uFadeBottomY, uFadeTopY, vHandWorldPos.y );
float stWristLocalFade = smoothstep( uWristFadeLo, uWristFadeHi, vHandWorldPos.y );
float stWristFade = min( stBottomFade, stWristLocalFade );
diffuseColor.a = clamp( diffuseColor.a + stFresnel * uRimAlphaBoost + stFingerGlow * uActiveAlphaBoost, 0.0, 0.88 ) * stWristFade * uPresence;`
      );
  };

  return { material, uniforms };
}

function applyThemeToHand(
  rig: LoadedHandRig,
  theme: 'light' | 'dark',
  handMaterial: HandMaterialId | string = 'frost'
): void {
  const isDark = theme === 'dark';
  const look = getHandMaterialLook(theme, handMaterial);
  rig.material.color.set(look.baseColor);
  rig.material.roughness = look.roughness;
  rig.material.metalness = look.metalness;
  rig.material.clearcoat = look.clearcoat;
  rig.material.clearcoatRoughness = look.clearcoatRoughness;
  rig.material.opacity = look.opacity;
  rig.uniforms.uActiveColor.value.set(look.activeColor);
  rig.uniforms.uActiveTintStrength.value = look.activeTintStrength;
  rig.uniforms.uActiveEmissive.value = look.activeEmissive;
  rig.uniforms.uActiveAlphaBoost.value = look.activeAlphaBoost;
  rig.uniforms.uRimColor.value.set(look.rimColor);
  rig.uniforms.uRimStrength.value = look.rimStrength;
  rig.uniforms.uRimAlphaBoost.value = look.rimAlphaBoost;
  rig.haloMat.blending = isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
  rig.haloMat.needsUpdate = true;
  rig.uniforms.uRimIsDark.value = look.rimEmissive ? 1.0 : 0.0;
}

/**
 * Rotation-only clamped coordinate-descent IK solver for a single finger chain.
 * Never modifies bone positions or scales — finger lengths remain 100% constant.
 * Only updates the active 2..5 bone chain during iterations for minimal CPU cost.
 */
function solveFingerToSvgTarget(
  rig: LoadedHandRig,
  pose: HandPoseState,
  slot: FingerSlot,
  targetWorldX: number,
  targetWorldY: number,
  svgHeight: number,
  iterations: number
): void {
  const fr = rig.fingers[slot];
  const ang = pose.fingers[slot];
  const baseAng = rig.homePose.fingers[slot];
  const limits = getJointLimits(slot, rig.side);
  const isThumb = slot === 'thumb';

  // Ensure hand root & wrist matrices are current once before iterating on this finger chain.
  rig.scaleGroup.position.set(pose.rootX, pose.rootY, pose.rootZ);
  applyBoneEuler(rig.wrist, rig.restWristQ, pose.wristX, pose.wristY, pose.wristZ);
  applyBoneEuler(fr.meta, fr.restMetaQ, ang.metaX, ang.metaY, 0);
  applyBoneEuler(fr.prox, fr.restProxQ, ang.proxX, ang.proxY, 0);
  if (fr.inter && fr.restInterQ) {
    applyBoneEuler(fr.inter, fr.restInterQ, ang.interX, 0, 0);
  }
  applyBoneEuler(fr.dist, fr.restDistQ, ang.distX, 0, 0);
  rig.scaleGroup.updateMatrixWorld(true);

  const evalCost = (): number => {
    TMP_VEC.setFromMatrixPosition(fr.tip.matrixWorld);
    const dx = TMP_VEC.x - targetWorldX;
    const dy = TMP_VEC.y - targetWorldY;
    const dMetaX = ang.metaX - baseAng.metaX;
    const dMetaY = ang.metaY - baseAng.metaY;
    const dProxX = ang.proxX - baseAng.proxX;
    const dProxY = ang.proxY - baseAng.proxY;
    const dInterX = ang.interX - baseAng.interX;
    const dDistX = ang.distX - baseAng.distX;
    const reg =
      (dMetaX * dMetaX + dMetaY * dMetaY) * 2600 +
      dProxY * dProxY * 420 +
      dProxX * dProxX * 120 +
      (isThumb ? 0 : dInterX * dInterX * 170 + dDistX * dDistX * 180) +
      (isThumb ? dDistX * dDistX * 140 : 0);
    const highPenalty = TMP_VEC.y > svgHeight * 1.15 ? 4000 : 0;
    return dx * dx + dy * dy + reg + highPenalty;
  };

  type Key = keyof FingerJointAngles;
  const keys: Key[] = isThumb
    ? ['metaX', 'metaY', 'proxX', 'distX']
    : ['proxY', 'proxX', 'interX', 'distX', 'metaX', 'metaY'];

  const applyOne = (key: Key) => {
    if (key === 'metaX' || key === 'metaY') {
      applyBoneEuler(fr.meta, fr.restMetaQ, ang.metaX, ang.metaY, 0);
      updateFingerChainWorld(fr, 'meta');
    } else if (key === 'proxX' || key === 'proxY') {
      applyBoneEuler(fr.prox, fr.restProxQ, ang.proxX, ang.proxY, 0);
      updateFingerChainWorld(fr, 'prox');
    } else if (key === 'interX' && fr.inter && fr.restInterQ) {
      applyBoneEuler(fr.inter, fr.restInterQ, ang.interX, 0, 0);
      updateFingerChainWorld(fr, 'inter');
    } else if (key === 'distX') {
      applyBoneEuler(fr.dist, fr.restDistQ, ang.distX, 0, 0);
      updateFingerChainWorld(fr, 'dist');
    }
  };

  let bestCost = evalCost();
  for (let iter = 0; iter < iterations; iter++) {
    const step = iter < 3 ? 0.09 : iter < 7 ? 0.04 : 0.015;
    for (const key of keys) {
      const [lo, hi] = limits[key];
      if (lo === hi) continue;
      const orig = ang[key];
      let improved = false;

      const plus = clamp(orig + step, lo, hi);
      if (plus !== orig) {
        ang[key] = plus;
        applyOne(key);
        const c = evalCost();
        if (c < bestCost) {
          bestCost = c;
          improved = true;
        }
      }

      if (!improved) {
        const minus = clamp(orig - step, lo, hi);
        if (minus !== orig) {
          ang[key] = minus;
          applyOne(key);
          const c = evalCost();
          if (c < bestCost) {
            bestCost = c;
            improved = true;
          }
        }
      }

      if (!improved) {
        ang[key] = orig;
        applyOne(key);
      }
    }
  }
}

function buildHandRig(
  side: HandSide,
  gltfScene: THREE.Group,
  svgWidth: number,
  svgHeight: number,
  theme: 'light' | 'dark',
  handMaterial: HandMaterialId | string,
  haloTex: THREE.CanvasTexture
): LoadedHandRig | null {
  let skinned: THREE.SkinnedMesh | null = null;
  gltfScene.traverse((obj) => {
    if (!skinned && obj instanceof THREE.SkinnedMesh) {
      skinned = obj;
    }
  });
  if (!skinned) return null;
  const mesh: THREE.SkinnedMesh = skinned;

  // Ensure world transforms are fresh before reparenting flat WebXR joints.
  gltfScene.updateMatrixWorld(true);

  const byName = new Map<string, THREE.Bone>();
  for (const bone of mesh.skeleton.bones) {
    byName.set(bone.name, bone);
  }
  const wrist = byName.get('wrist');
  if (!wrist) return null;

  const reparent = (parentName: string, childName: string) => {
    const p = byName.get(parentName);
    const c = byName.get(childName);
    if (p && c && c.parent !== p) {
      p.attach(c);
    }
  };

  for (const slot of ['pinky', 'ring', 'middle', 'index'] as const) {
    const prefix = SLOT_PREFIX[slot];
    reparent('wrist', `${prefix}-metacarpal`);
    reparent(`${prefix}-metacarpal`, `${prefix}-phalanx-proximal`);
    reparent(`${prefix}-phalanx-proximal`, `${prefix}-phalanx-intermediate`);
    reparent(`${prefix}-phalanx-intermediate`, `${prefix}-phalanx-distal`);
    reparent(`${prefix}-phalanx-distal`, `${prefix}-tip`);
  }
  reparent('wrist', 'thumb-metacarpal');
  reparent('thumb-metacarpal', 'thumb-phalanx-proximal');
  reparent('thumb-phalanx-proximal', 'thumb-phalanx-distal');
  reparent('thumb-phalanx-distal', 'thumb-tip');
  gltfScene.updateMatrixWorld(true);

  // Build oriented container (pure rigid rotation, determinant +1).
  const orient = new THREE.Group();
  orient.quaternion.setFromRotationMatrix(side === 'right' ? ORIENT_RIGHT_MAT : ORIENT_LEFT_MAT);
  orient.add(gltfScene);

  const scaleGroup = new THREE.Group();
  const sFactor = Math.min(svgWidth / BASE_SVG_W, svgHeight / BASE_SVG_H);
  scaleGroup.scale.setScalar(HAND_SCALE * sFactor);
  scaleGroup.add(orient);
  scaleGroup.updateMatrixWorld(true);

  const restWristQ = wrist.quaternion.clone();
  const fingers = {} as Record<FingerSlot, FingerRig>;
  for (const slot of FINGER_SLOTS) {
    const prefix = SLOT_PREFIX[slot];
    const meta = byName.get(`${prefix}-metacarpal`);
    const prox = byName.get(`${prefix}-phalanx-proximal`);
    const inter = slot === 'thumb' ? null : (byName.get(`${prefix}-phalanx-intermediate`) ?? null);
    const dist = byName.get(`${prefix}-phalanx-distal`);
    const tip = byName.get(`${prefix}-tip`);
    if (!meta || !prox || !dist || !tip) return null;
    fingers[slot] = {
      slot,
      meta,
      prox,
      inter,
      dist,
      tip,
      restMetaQ: meta.quaternion.clone(),
      restProxQ: prox.quaternion.clone(),
      restInterQ: inter ? inter.quaternion.clone() : null,
      restDistQ: dist.quaternion.clone()
    };
  }

  // Dispose the original GLB material before swapping to our frosted-glass material.
  const prevMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const pm of prevMats) {
    disposeMaterialWithMaps(pm);
  }

  attachFingerWeightAttributes(mesh);
  const { material, uniforms } = createGlassMaterial(svgHeight, theme, handMaterial);
  mesh.material = material;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  // Depth-only prepass eliminates internal double-alpha self-overlap on curled translucent fingers.
  const depthMaterial = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.FrontSide
  });
  const depthMesh = new THREE.SkinnedMesh(mesh.geometry, depthMaterial);
  depthMesh.bind(mesh.skeleton, mesh.bindMatrix);
  depthMesh.frustumCulled = false;
  depthMesh.renderOrder = 0;
  if (mesh.parent) {
    mesh.parent.add(depthMesh);
  }

  // Soft fingertip target halo sprite.
  const haloMat = new THREE.SpriteMaterial({
    map: haloTex,
    color: (theme === 'dark' ? COLOR_TARGET_DARK : COLOR_TARGET_LIGHT).clone(),
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    blending: theme === 'dark' ? THREE.AdditiveBlending : THREE.NormalBlending
  });
  const halo = new THREE.Sprite(haloMat);
  halo.renderOrder = 2;
  halo.scale.set(52 * sFactor, 52 * sFactor, 1);

  const sx = svgWidth / BASE_SVG_W;
  const sy = svgHeight / BASE_SVG_H;
  const homeTipsSvg = {} as Record<FingerSlot, { x: number; y: number }>;
  for (const slot of FINGER_SLOTS) {
    homeTipsSvg[slot] = {
      x: BASE_HOME_KEYS[side][slot].x * sx,
      y: BASE_HOME_KEYS[side][slot].y * sy
    };
  }

  const base = makeHomeAngles(side);
  const initialPose: HandPoseState = {
    rootX: 0,
    rootY: 0,
    rootZ: 120 * sFactor,
    wristX: base.wrist[0],
    wristY: base.wrist[1],
    wristZ: base.wrist[2],
    fingers: {
      pinky: cloneFingerAngles(base.fingers.pinky),
      ring: cloneFingerAngles(base.fingers.ring),
      middle: cloneFingerAngles(base.fingers.middle),
      index: cloneFingerAngles(base.fingers.index),
      thumb: cloneFingerAngles(base.fingers.thumb)
    },
    glow: { pinky: 0, ring: 0, middle: 0, index: 0, thumb: 0 }
  };

  const rig: LoadedHandRig = {
    side,
    sFactor,
    scaleGroup,
    wrist,
    restWristQ,
    fingers,
    material,
    depthMaterial,
    uniforms,
    homeRoot: new THREE.Vector3(0, 0, 120 * sFactor),
    homeTipsSvg,
    current: clonePose(initialPose),
    target: clonePose(initialPose),
    homePose: clonePose(initialPose),
    poseCache: new Map<string, HandPoseState>(),
    halo,
    haloMat,
    presence: 1,
    haloOpacity: 0,
    haloColor: (theme === 'dark' ? COLOR_TARGET_DARK : COLOR_TARGET_LIGHT).clone(),
    haloPos: new THREE.Vector3(),
    haloScale: 52 * sFactor,
    strike: null
  };

  // Lock middle fingertip accurately onto its home key (D for left, K for right).
  applyPoseToRig(rig, initialPose, null);
  TMP_VEC.setFromMatrixPosition(fingers.middle.tip.matrixWorld);
  const midTargetWorldX = homeTipsSvg.middle.x;
  const midTargetWorldY = svgHeight - homeTipsSvg.middle.y;
  rig.homeRoot.set(
    midTargetWorldX - TMP_VEC.x,
    midTargetWorldY - TMP_VEC.y,
    120 * sFactor
  );
  rig.homePose.rootX = rig.homeRoot.x;
  rig.homePose.rootY = rig.homeRoot.y;
  rig.homePose.rootZ = rig.homeRoot.z;

  // Fine-tune every resting finger slightly with rotation-only CCD so all 5 rest cleanly over home keys.
  for (const slot of FINGER_SLOTS) {
    const ht = homeTipsSvg[slot];
    solveFingerToSvgTarget(rig, rig.homePose, slot, ht.x, svgHeight - ht.y, svgHeight, 10);
  }
  rig.current = clonePose(rig.homePose);
  rig.target = clonePose(rig.homePose);
  applyPoseToRig(rig, rig.current, null);

  return rig;
}

function updateHandTargetPose(
  rig: LoadedHandRig,
  requests: Array<{ slot: FingerSlot; coord: { x: number; y: number }; glowStrength: number }>,
  svgWidth: number,
  svgHeight: number
): void {
  if (requests.length === 0) {
    rig.target = clonePose(rig.homePose);
    return;
  }

  const cacheKey = requests
    .map(
      (r) =>
        `${r.slot}@${Math.round(r.coord.x * 2)},${Math.round(r.coord.y * 2)}:${Math.round(r.glowStrength * 100)}`
    )
    .join('|');

  const cached = rig.poseCache.get(cacheKey);
  if (cached) {
    rig.target = clonePose(cached);
    return;
  }

  const next = clonePose(rig.homePose);
  const sFactor = Math.min(svgWidth / BASE_SVG_W, svgHeight / BASE_SVG_H);
  const primary = requests[0];
  const home = rig.homeTipsSvg[primary.slot];
  const dxSvg = primary.coord.x - home.x;
  const dySvg = primary.coord.y - home.y;

  // Whole-hand glide: wrist travels further horizontally/upward for row-0 and far-pinky keys
  // (e.g. Backspace, =, 0, `, 1, \) so fingers stay anatomically proportioned with zero stretching.
  const isPinkyFar = primary.slot === 'pinky' && Math.hypot(dxSvg, dySvg) > 70 * sFactor;
  const glideXRatio = isPinkyFar ? 0.72 : 0.56;
  const glideYUpRatio = isPinkyFar || dySvg < -70 * sFactor ? 0.78 : 0.58;
  const shiftX = clamp(dxSvg * glideXRatio, -108 * sFactor, 108 * sFactor);
  const shiftYWorld = clamp(
    -dySvg * (dySvg < 0 ? glideYUpRatio : 0.42),
    -42 * sFactor,
    98 * sFactor
  );
  next.rootX = rig.homePose.rootX + shiftX;
  next.rootY = rig.homePose.rootY + shiftYWorld;
  next.rootZ = rig.homePose.rootZ + (dySvg < 0 ? -6 * sFactor : 2 * sFactor);

  // Subtle wrist yaw and forward pitch follow the reach naturally.
  next.wristY = rig.homePose.wristY + clamp(-dxSvg * 0.002, -0.24, 0.24);
  next.wristX = rig.homePose.wristX + clamp(dySvg * 0.0012, -0.12, 0.08);

  const activeSlots = new Set(requests.map(r => r.slot));

  for (const req of requests) {
    next.glow[req.slot] = req.glowStrength;
    solveFingerToSvgTarget(
      rig,
      next,
      req.slot,
      req.coord.x,
      svgHeight - req.coord.y,
      svgHeight,
      12
    );
  }

  // Correct residual reach on far keys with wrist travel, never by stretching bones.
  const tip = rig.fingers[primary.slot].tip;
  TMP_VEC.setFromMatrixPosition(tip.matrixWorld);
  next.rootX += clamp(primary.coord.x - TMP_VEC.x, -24 * sFactor, 24 * sFactor);
  next.rootY += clamp(svgHeight - primary.coord.y - TMP_VEC.y, -22 * sFactor, 22 * sFactor);

  // Let the other fingers follow only part of the reach. The thumb stays near
  // the spacebar, and the fingers curl as the wrist glides up to the number row.
  const travelX = next.rootX - rig.homePose.rootX;
  const travelY = next.rootY - rig.homePose.rootY;
  if (Math.hypot(travelX, travelY) > 4 * sFactor) {
    for (const slot of FINGER_SLOTS) {
      if (activeSlots.has(slot)) continue;
      const rest = rig.homeTipsSvg[slot];
      const adjacent = Math.abs(FINGER_SLOTS.indexOf(primary.slot) - FINGER_SLOTS.indexOf(slot)) === 1;
      const follow = slot === 'thumb' ? 0.22 : adjacent ? 0.74 : 0.54;
      solveFingerToSvgTarget(rig, next, slot,
        rest.x + travelX * follow,
        svgHeight - rest.y + travelY * follow,
        svgHeight, 6);
    }
  }

  // Restore exact live current pose on the bones so the spring loop interpolates smoothly.
  applyPoseToRig(rig, rig.current, null);

  if (rig.poseCache.size >= MAX_POSE_CACHE_ENTRIES) {
    const oldestKey = rig.poseCache.keys().next().value;
    if (oldestKey !== undefined) {
      rig.poseCache.delete(oldestKey);
    }
  }
  rig.poseCache.set(cacheKey, clonePose(next));
  rig.target = next;
}

function stepScalar(curr: number, target: number, factor: number): { v: number; diff: number } {
  const diff = Math.abs(target - curr);
  return { v: curr + (target - curr) * factor, diff };
}

function stepHandRig(
  rig: LoadedHandRig,
  dt: number,
  reducedMotion: boolean,
  theme: 'light' | 'dark'
): boolean {
  // Hold the contact pose through the downstroke before reaching for the next key.
  const wait = rig.strike?.correct ? Math.max(0, STRIKE_DOWN_S - rig.strike.elapsed) : 0;
  const factor = reducedMotion ? 1 : 1 - Math.exp(-24 * Math.max(0, dt - wait));
  const glowFactor = reducedMotion ? 1 : 1 - Math.exp(-22 * dt);
  let maxDiff = 0;

  const upd = (val: number, tgt: number, f = factor) => {
    const r = stepScalar(val, tgt, f);
    if (r.diff > maxDiff) maxDiff = r.diff;
    return r.v;
  };

  const presence = rig.uniforms.uPresence;
  presence.value = upd(presence.value, rig.presence, wait > 0 ? factor : glowFactor);
  rig.scaleGroup.visible = presence.value > 0.005;
  const c = rig.current;
  const t = rig.target;
  c.rootX = upd(c.rootX, t.rootX);
  c.rootY = upd(c.rootY, t.rootY);
  c.rootZ = upd(c.rootZ, t.rootZ);
  c.wristX = upd(c.wristX, t.wristX);
  c.wristY = upd(c.wristY, t.wristY);
  c.wristZ = upd(c.wristZ, t.wristZ);

  for (const slot of FINGER_SLOTS) {
    const cf = c.fingers[slot];
    const tf = t.fingers[slot];
    cf.metaX = upd(cf.metaX, tf.metaX);
    cf.metaY = upd(cf.metaY, tf.metaY);
    cf.proxX = upd(cf.proxX, tf.proxX);
    cf.proxY = upd(cf.proxY, tf.proxY);
    cf.interX = upd(cf.interX, tf.interX);
    cf.distX = upd(cf.distX, tf.distX);
    c.glow[slot] = upd(c.glow[slot], t.glow[slot], glowFactor);
  }

  let strikeInfo: { slot: FingerSlot; strength: number } | null = null;
  let strikeActive = false;
  let strikeErrorPulse = 0;
  let strikeScaleBoost = 0;
  let isErrorStrike = false;

  if (rig.strike) {
    if (reducedMotion) {
      rig.strike = null;
    } else {
      rig.strike.elapsed += dt;
      const e = rig.strike.elapsed;
      if (e >= STRIKE_TOTAL_S) {
        rig.strike = null;
      } else {
        strikeActive = true;
        let strength = 0;
        if (e <= STRIKE_DOWN_S) {
          const p = e / STRIKE_DOWN_S;
          strength = 1 - Math.pow(1 - p, 2);
        } else {
          const p = (e - STRIKE_DOWN_S) / STRIKE_UP_S;
          strength = Math.pow(1 - p, 2.2);
        }
        strikeInfo = { slot: rig.strike.slot, strength };
        strikeScaleBoost = strength * 0.42;
        if (!rig.strike.correct) {
          strikeErrorPulse = strength;
          isErrorStrike = true;
        }
      }
    }
  }

  applyPoseToRig(rig, c, strikeInfo);

  // Push smooth per-finger glow weights into the frosted-glass shader.
  rig.uniforms.uActiveWeights0.value.set(
    c.glow.thumb,
    c.glow.index,
    c.glow.middle,
    c.glow.ring
  );
  rig.uniforms.uActiveWeights1.value = c.glow.pinky;

  // Position & tint the soft fingertip halo.
  // On a wrong-key strike, strictly target the struck wrong finger rather than overwriting with the expected finger.
  let haloSlot: FingerSlot | null = null;
  let bestGlow = 0;
  if (isErrorStrike && strikeInfo) {
    haloSlot = strikeInfo.slot;
    bestGlow = Math.max(0.65, strikeErrorPulse);
  } else {
    haloSlot = strikeInfo ? strikeInfo.slot : null;
    for (const slot of FINGER_SLOTS) {
      if (c.glow[slot] > bestGlow) {
        bestGlow = c.glow[slot];
        if (!haloSlot || c.glow[slot] > 0.25) {
          haloSlot = slot;
        }
      }
    }
  }

  const targetColor = theme === 'dark' ? COLOR_TARGET_DARK : COLOR_TARGET_LIGHT;
  const errColor = theme === 'dark' ? COLOR_ERR_DARK : COLOR_ERR_LIGHT;
  const targetHaloOp =
    haloSlot && (bestGlow > 0.03 || strikeActive)
      ? Math.max(bestGlow * 0.22, strikeActive ? 0.46 : 0)
      : 0;
  rig.haloOpacity = upd(rig.haloOpacity, targetHaloOp, glowFactor);

  if (haloSlot && rig.haloOpacity > 0.01) {
    TMP_VEC.setFromMatrixPosition(rig.fingers[haloSlot].tip.matrixWorld);
    rig.haloPos.copy(TMP_VEC);
    rig.halo.position.set(rig.haloPos.x, rig.haloPos.y, rig.haloPos.z + 24);
    rig.halo.scale.setScalar(rig.haloScale * (1 + strikeScaleBoost));
    rig.haloColor.copy(targetColor).lerp(errColor, strikeErrorPulse);
    rig.haloMat.color.copy(rig.haloColor);
    rig.haloMat.opacity = rig.haloOpacity * presence.value;
    rig.halo.visible = true;
  } else {
    rig.halo.visible = false;
  }

  return maxDiff > 0.0008 || strikeActive;
}

export function Hand3DOverlay({
  svgWidth,
  svgHeight,
  activeFinger,
  targetCoord,
  shiftFinger,
  shiftCoord,
  lastPressed = null,
  theme,
  handMaterial = 'frost',
  active = true,
  activeHandOnly = false,
  onUnavailable
}: Hand3DOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  const propsRef = useRef({
    svgWidth,
    svgHeight,
    activeFinger,
    targetCoord,
    shiftFinger,
    shiftCoord,
    lastPressed,
    theme,
    handMaterial,
    active,
    activeHandOnly,
    onUnavailable
  });
  propsRef.current = {
    svgWidth,
    svgHeight,
    activeFinger,
    targetCoord,
    shiftFinger,
    shiftCoord,
    lastPressed,
    theme,
    handMaterial,
    active,
    activeHandOnly,
    onUnavailable
  };

  const syncTargetsRef = useRef<(() => void) | null>(null);
  const syncThemeRef = useRef<((nextTheme: 'light' | 'dark', nextMat: HandMaterialId | string) => void) | null>(null);
  const syncActiveRef = useRef<((isActive: boolean) => void) | null>(null);
  const triggerStrikeRef = useRef<
    ((payload: { finger: FingerCode; correct: boolean; seq: number }) => void) | null
  >(null);
  const lastStrikeSeqRef = useRef<number>(-1);

  // Sync WebGL renderer, camera, lights, and GLB hands once per mount / coordinate size.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    setReady(false);
    setUnavailable(false);

    let disposed = false;
    let contextLost = false;
    let hasValidSize = false;
    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'default'
      });
    } catch {
      setUnavailable(true);
      propsRef.current.onUnavailable?.();
      return;
    }

    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(0, svgWidth, svgHeight, 0, -500, 1200);
    camera.position.set(0, 0, 600);
    camera.lookAt(0, 0, 0);

    // Three-point studio lighting so sculpted 3D anatomy reads crisply even at low opacity.
    const hemi = new THREE.HemisphereLight('#f4f7fc', '#66758c', 1.35);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.65);
    keyLight.position.set(-220, 320, 480);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#dbeafe', 1.15);
    rimLight.position.set(360, 190, 140);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight('#c7d5e8', 0.65);
    fillLight.position.set(160, -160, 260);
    scene.add(fillLight);

    const haloTex = createHaloTexture();
    const hands: { left: LoadedHandRig | null; right: LoadedHandRig | null } = {
      left: null,
      right: null
    };

    const motionMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reducedMotion = motionMq ? motionMq.matches : false;
    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };
    motionMq?.addEventListener('change', onMotionChange);

    let rafId: number | null = null;
    let lastTs = 0;

    const canRun = () =>
      !disposed &&
      !contextLost &&
      hasValidSize &&
      propsRef.current.active !== false &&
      (typeof document === 'undefined' || !document.hidden);

    const cancelPendingFrame = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const renderOnce = () => {
      if (disposed || contextLost || !hasValidSize || !renderer) return;
      renderer.render(scene, camera);
    };

    const scheduleFrame = () => {
      if (!canRun() || rafId !== null) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const tick = (now: number) => {
      rafId = null;
      if (!canRun()) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      let stillMoving = false;
      const currTheme = propsRef.current.theme;
      if (hands.left && stepHandRig(hands.left, dt, reducedMotion, currTheme)) {
        stillMoving = true;
      }
      if (hands.right && stepHandRig(hands.right, dt, reducedMotion, currTheme)) {
        stillMoving = true;
      }
      renderOnce();
      if (stillMoving && canRun()) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const syncTargets = () => {
      const p = propsRef.current;
      const leftReqs: Array<{ slot: FingerSlot; coord: { x: number; y: number }; glowStrength: number }> = [];
      const rightReqs: Array<{ slot: FingerSlot; coord: { x: number; y: number }; glowStrength: number }> = [];

      if (p.activeFinger && p.targetCoord) {
        const mapped = FINGER_TO_HAND_SLOT[p.activeFinger];
        (mapped.side === 'left' ? leftReqs : rightReqs).push({
          slot: mapped.slot,
          coord: p.targetCoord,
          glowStrength: 1.0
        });
      }
      if (p.shiftFinger && p.shiftCoord) {
        const mapped = FINGER_TO_HAND_SLOT[p.shiftFinger];
        (mapped.side === 'left' ? leftReqs : rightReqs).push({
          slot: mapped.slot,
          coord: p.shiftCoord,
          glowStrength: 0.85
        });
      }

      for (const [hand, requests] of [[hands.left, leftReqs], [hands.right, rightReqs]] as const) {
        if (!hand) continue;
        hand.presence = requests.length ? 1 : p.activeHandOnly ? 0 : p.activeFinger ? 0.57 : 0.88;
      }
      if (hands.left) updateHandTargetPose(hands.left, leftReqs, p.svgWidth, p.svgHeight);
      if (hands.right) updateHandTargetPose(hands.right, rightReqs, p.svgWidth, p.svgHeight);
      scheduleFrame();
    };

    const syncTheme = (nextTheme: 'light' | 'dark', nextMat: HandMaterialId | string) => {
      const isDark = nextTheme === 'dark';
      const mat = normalizeHandMaterial(nextMat);
      hemi.color.set(isDark ? '#e8f0ff' : '#f7f9fc');
      hemi.groundColor.set(isDark ? '#2c3a4f' : '#7b8b9e');
      hemi.intensity = isDark ? 1.4 : 1.25;
      keyLight.intensity = isDark ? 1.75 : 1.55;
      if (mat === 'obsidian_gold') {
        rimLight.color.set('#ffe4a3');
        rimLight.intensity = isDark ? 1.65 : 1.25;
      } else if (mat === 'cobalt_neon') {
        rimLight.color.set('#7dd3fc');
        rimLight.intensity = isDark ? 1.7 : 1.25;
      } else if (mat === 'jade_glass') {
        rimLight.color.set('#a7f3d0');
        rimLight.intensity = isDark ? 1.58 : 1.16;
      } else if (mat === 'rose_quartz') {
        rimLight.color.set('#fbcfe8');
        rimLight.intensity = isDark ? 1.55 : 1.14;
      } else if (mat === 'aurora') {
        rimLight.color.set('#a8f5ec');
        rimLight.intensity = isDark ? 1.55 : 1.15;
      } else if (mat === 'ember') {
        rimLight.color.set('#ffd2b3');
        rimLight.intensity = isDark ? 1.5 : 1.1;
      } else {
        rimLight.color.set(isDark ? '#c9e0ff' : '#e2ebf5');
        rimLight.intensity = isDark ? 1.35 : 0.95;
      }
      if (hands.left) applyThemeToHand(hands.left, nextTheme, nextMat);
      if (hands.right) applyThemeToHand(hands.right, nextTheme, nextMat);
      scheduleFrame();
    };

    const triggerStrike = (payload: { finger: FingerCode; correct: boolean; seq: number }) => {
      if (payload.seq === lastStrikeSeqRef.current) return;
      lastStrikeSeqRef.current = payload.seq;
      const mapped = FINGER_TO_HAND_SLOT[payload.finger];
      const rig = mapped.side === 'left' ? hands.left : hands.right;
      if (!rig) return;
      rig.strike = {
        slot: mapped.slot,
        correct: payload.correct,
        elapsed: 0
      };
      scheduleFrame();
    };

    let width = 0, height = 0, pixelRatio = 0;
    const resize = () => {
      if (disposed || !renderer) return;
      // The parent may be pitched in CSS. Use the local, unprojected canvas size.
      const rect = { width: container.clientWidth, height: container.clientHeight };
      if (rect.width < 2 || rect.height < 2) {
        hasValidSize = false;
        cancelPendingFrame();
        return;
      }
      hasValidSize = true;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      if (w === width && h === height && ratio === pixelRatio) return;
      width = w;
      height = h;
      pixelRatio = ratio;
      renderer.setDrawingBufferSize(w, h, ratio);
      scheduleFrame();
    };

    const syncActive = (isActive: boolean) => {
      if (!isActive) {
        cancelPendingFrame();
      } else {
        resize();
        scheduleFrame();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelPendingFrame();
      } else {
        scheduleFrame();
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      cancelPendingFrame();
    };

    const onContextRestored = () => {
      contextLost = false;
      resize();
      syncTheme(propsRef.current.theme, propsRef.current.handMaterial);
      syncTargets();
      scheduleFrame();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);

    syncTargetsRef.current = syncTargets;
    syncThemeRef.current = syncTheme;
    syncActiveRef.current = syncActive;
    triggerStrikeRef.current = triggerStrike;

    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();
    syncTheme(propsRef.current.theme, propsRef.current.handMaterial);

    const loader = new GLTFLoader();
    const baseUrl = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';

    let settled = 0;
    let loadedCount = 0;
    const markSettled = (loaded: boolean) => {
      if (disposed) return;
      settled += 1;
      if (loaded) loadedCount += 1;
      if (settled >= 2) {
        if (loadedCount > 0) {
          syncTargets();
          renderOnce();
          setReady(true);
        } else {
          setUnavailable(true);
          propsRef.current.onUnavailable?.();
        }
      }
    };

    const loadSide = (side: HandSide) => {
      const url = `${baseUrl}models/${side}.glb`;
      void fetchGlbArrayBuffer(url)
        .then((buf) => {
          if (disposed) return;
          loader.parse(
            buf.slice(0),
            '',
            (gltf) => {
              if (disposed) {
                disposeLoadedScene(gltf.scene);
                return;
              }
              const rig = buildHandRig(
                side,
                gltf.scene,
                svgWidth,
                svgHeight,
                propsRef.current.theme,
                propsRef.current.handMaterial,
                haloTex
              );
              if (!rig) {
                disposeLoadedScene(gltf.scene);
                markSettled(false);
                return;
              }
              hands[side] = rig;
              scene.add(rig.scaleGroup);
              scene.add(rig.halo);
              markSettled(true);
            },
            () => {
              markSettled(false);
            }
          );
        })
        .catch(() => {
          markSettled(false);
        });
    };

    loadSide('left');
    loadSide('right');

    return () => {
      disposed = true;
      syncTargetsRef.current = null;
      syncThemeRef.current = null;
      syncActiveRef.current = null;
      triggerStrikeRef.current = null;
      cancelPendingFrame();
      ro.disconnect();
      motionMq?.removeEventListener('change', onMotionChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);

      for (const side of ['left', 'right'] as const) {
        const rig = hands[side];
        if (rig) {
          scene.remove(rig.scaleGroup);
          scene.remove(rig.halo);
          disposeLoadedScene(rig.scaleGroup);
          rig.haloMat.dispose();
          rig.poseCache.clear();
          hands[side] = null;
        }
      }
      hemi.dispose();
      keyLight.dispose();
      rimLight.dispose();
      fillLight.dispose();
      haloTex.dispose();
      scene.clear();

      if (renderer) {
        renderer.renderLists.dispose();
        renderer.dispose();
        try {
          renderer.forceContextLoss();
        } catch {
          // Ignore if context was already lost
        }
      }
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, [svgWidth, svgHeight]);

  useEffect(() => {
    syncTargetsRef.current?.();
  }, [activeHandOnly, activeFinger, targetCoord?.x, targetCoord?.y, shiftFinger, shiftCoord?.x, shiftCoord?.y]);

  useEffect(() => {
    syncThemeRef.current?.(theme, handMaterial);
  }, [theme, handMaterial]);

  useEffect(() => {
    syncActiveRef.current?.(active);
  }, [active]);

  useEffect(() => {
    if (lastPressed) {
      triggerStrikeRef.current?.(lastPressed);
    }
  }, [lastPressed?.seq]);

  if (unavailable) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      className={`st-hand-3d-layer${ready ? ' is-ready' : ''}`}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        overflow: 'hidden'
      }}
    />
  );
}
