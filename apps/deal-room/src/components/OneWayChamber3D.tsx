import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface OneWayChamber3DProps {
  /** Armed when hovering/focusing Unlock -> stationary shadowed key awakens & rises to keyhole */
  readonly armed: boolean;
  /** Runs the ~2.05s center-glide -> key insert -> turn 90° -> bolts -> full-screen open */
  readonly unlocking: boolean;
  /** Frame-synced progress (0 -> 1) for the cinema dissolve veil */
  readonly onUnlockProgress?: (progress: number) => void;
  /** Fires once the camera crosses the vault threshold */
  readonly onUnlockCue?: (cue: 'insert' | 'turn' | 'open') => void;
  readonly onUnlockComplete?: () => void;
}

function shortestAngleDelta(current: number, target: number): number {
  return Math.atan2(Math.sin(target - current), Math.cos(target - current));
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function createBrushedMetalTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#484848';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1400; i += 1) {
    const y = Math.random() * size;
    const x = Math.random() * size;
    const len = 30 + Math.random() * 170;
    const shade = 34 + Math.floor(Math.random() * 120);
    ctx.strokeStyle = `rgb(${shade},${shade},${shade})`;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createSatinCarbonTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 42 + Math.floor(Math.random() * 38);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createSeamlessFloorAlphaMap(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.04,
    size / 2,
    size / 2,
    size * 0.42,
  );
  grad.addColorStop(0, '#909090');
  grad.addColorStop(0.45, '#343434');
  grad.addColorStop(0.78, '#0c0c0c');
  grad.addColorStop(1, '#000000');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function createGlassEtchTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#181818';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#323232';
  ctx.lineWidth = 1;
  for (let y = 16; y < size; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Authentic tapered Swiss Gold Bullion Bar geometry (trapezoid cross-section with crisp chamfers) */
/** Crisp laser-engraved Swiss Sovereign bullion hallmark plaque for the crown ingot */
function createBullionHallmarkTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 348;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Matte obsidian recess for crisp zero-glare contrast
  ctx.fillStyle = '#090a0d';
  ctx.fillRect(0, 0, w, h);

  // Clean antique-gold frame
  ctx.strokeStyle = '#e0b052';
  ctx.lineWidth = 8;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  // Minimalist bold engraving: single word + fineness mark (zero clutter)
  ctx.fillStyle = '#fff0c8';
  ctx.font = '600 124px "Geist", -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SOVEREIGN', w / 2, 142);

  ctx.fillStyle = '#e0b052';
  ctx.font = '600 66px "Geist Mono", ui-monospace, monospace';
  ctx.fillText('999.9', w / 2, 250);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function createGoldIngotGeometry(
  bottomWidth: number,
  topWidth: number,
  height: number,
  length: number,
): THREE.ExtrudeGeometry {
  const bw = bottomWidth / 2;
  const tw = topWidth / 2;
  const hh = height / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-bw, -hh);
  shape.lineTo(bw, -hh);
  shape.lineTo(tw, hh);
  shape.lineTo(-tw, hh);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.022,
    bevelThickness: 0.024,
  });
  geom.center();
  return geom;
}

function createSlenderKeyBowGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.24);
  shape.lineTo(0.16, 0.14);
  shape.lineTo(0.21, 0);
  shape.lineTo(0.16, -0.14);
  shape.lineTo(0, -0.24);
  shape.lineTo(-0.16, -0.14);
  shape.lineTo(-0.21, 0);
  shape.lineTo(-0.16, 0.14);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(0, 0.145);
  hole.lineTo(0.11, 0);
  hole.lineTo(0, -0.145);
  hole.lineTo(-0.11, 0);
  hole.closePath();
  shape.holes.push(hole);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.009,
    bevelThickness: 0.009,
  });
  geom.center();
  return geom;
}

function createVaultChassisGeometry(
  outerW: number,
  outerH: number,
  cut: number,
  innerW: number,
  innerH: number,
  innerCut: number,
  depth: number,
): THREE.ExtrudeGeometry {
  const hw = outerW / 2;
  const hh = outerH / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + cut, hh);
  shape.lineTo(hw - cut, hh);
  shape.lineTo(hw, hh - cut);
  shape.lineTo(hw, -hh + cut);
  shape.lineTo(hw - cut, -hh);
  shape.lineTo(-hw + cut, -hh);
  shape.lineTo(-hw, -hh + cut);
  shape.lineTo(-hw, hh - cut);
  shape.closePath();

  const ihw = innerW / 2;
  const ihh = innerH / 2;
  const hole = new THREE.Path();
  hole.moveTo(-ihw + innerCut, ihh);
  hole.lineTo(-ihw, ihh - innerCut);
  hole.lineTo(-ihw, -ihh + innerCut);
  hole.lineTo(-ihw + innerCut, -ihh);
  hole.lineTo(ihw - innerCut, -ihh);
  hole.lineTo(ihw, -ihh + innerCut);
  hole.lineTo(ihw, ihh - innerCut);
  hole.lineTo(ihw - innerCut, ihh);
  hole.closePath();
  shape.holes.push(hole);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 5,
    steps: 1,
    bevelSize: 0.06,
    bevelThickness: 0.065,
  });
  geom.center();
  return geom;
}

function createEscutcheonRingGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 0.27, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.168, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.062,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.014,
    bevelThickness: 0.014,
    curveSegments: 64,
  });
  geom.center();
  return geom;
}

export function OneWayChamber3D({
  armed,
  unlocking,
  onUnlockProgress,
  onUnlockCue,
  onUnlockComplete,
}: OneWayChamber3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const armedRef = useRef(armed);
  const unlockingRef = useRef(unlocking);
  const onProgressRef = useRef(onUnlockProgress);
  const onCueRef = useRef(onUnlockCue);
  const onCompleteRef = useRef(onUnlockComplete);

  armedRef.current = armed;
  unlockingRef.current = unlocking;
  onProgressRef.current = onUnlockProgress;
  onCueRef.current = onUnlockCue;
  onCompleteRef.current = onUnlockComplete;

  const [webglFailed, setWebglFailed] = useState(false);

  // If WebGL is unavailable (e.g. headless browser without GPU), still allow clean unlock.
  useEffect(() => {
    if (!webglFailed || !unlocking) return;
    onProgressRef.current?.(1);
    onCompleteRef.current?.();
  }, [webglFailed, unlocking]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    let isNarrowMobile = window.innerWidth < 768;
    const applyPixelRatio = () => {
      const cap = window.innerWidth < 768 ? 1.75 : 2;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    };
    applyPixelRatio();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.16;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    const BASE_CAM_X = 0;
    const BASE_CAM_Y = 0.12;
    const BASE_CAM_Z = 9.05;
    let restCamZ = BASE_CAM_Z;
    let mobileHeroScaleCap = 1.06;
    camera.position.set(BASE_CAM_X, BASE_CAM_Y, BASE_CAM_Z);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.05);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Sculptural directional lighting (controlled top glare so vault stays sleek & obsidian)
    const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
    keyLight.position.set(-4.6, 3.2, 5.8);
    scene.add(keyLight);

    const coolRim = new THREE.DirectionalLight(0xcbd5e1, 1.85);
    coolRim.position.set(5.4, 2.2, -4.4);
    scene.add(coolRim);

    const brushedTex = createBrushedMetalTexture();
    const carbonTex = createSatinCarbonTexture();
    const floorAlphaTex = createSeamlessFloorAlphaMap();
    const glassEtchTex = createGlassEtchTexture();

    // ============================================================
    // Unified Obsidian, Titanium & Swiss Bullion Gold Materials
    // ============================================================
    const matObsidianArmor = new THREE.MeshStandardMaterial({
      color: 0x090b0f,
      metalness: 0.88,
      roughness: 0.34,
      roughnessMap: carbonTex,
      bumpMap: carbonTex,
      bumpScale: 0.009,
      envMapIntensity: 1.1,
    });

    const matBrushedTitanium = new THREE.MeshStandardMaterial({
      color: 0x171b23,
      metalness: 0.94,
      roughness: 0.28,
      roughnessMap: brushedTex,
      bumpMap: brushedTex,
      bumpScale: 0.015,
      envMapIntensity: 1.4,
    });

    const matDeepChamber = new THREE.MeshStandardMaterial({
      color: 0x050608,
      metalness: 0.18,
      roughness: 0.92,
      envMapIntensity: 0.15,
    });

    const matPlinthObsidian = new THREE.MeshStandardMaterial({
      color: 0x0c0f15,
      metalness: 0.84,
      roughness: 0.24,
      envMapIntensity: 1.1,
    });

    const matSteelBolt = new THREE.MeshStandardMaterial({
      color: 0x525a68,
      metalness: 0.95,
      roughness: 0.2,
      envMapIntensity: 1.55,
    });

    // Authentic 999.9 Fine Burnished Swiss Gold Bullion Material
    const matSwissGoldBullion = new THREE.MeshStandardMaterial({
      color: 0xd49d35,
      emissive: 0x5e3b08,
      emissiveIntensity: 0.42,
      metalness: 0.96,
      roughness: 0.19,
      roughnessMap: brushedTex,
      bumpMap: brushedTex,
      bumpScale: 0.006,
      envMapIntensity: 1.75,
    });

    // Slightly warmer brushed inlay accent on top bullion crown
    const matBullionCrownSeal = new THREE.MeshStandardMaterial({
      color: 0xe6b858,
      emissive: 0x9c6512,
      emissiveIntensity: 0.65,
      metalness: 0.94,
      roughness: 0.14,
      envMapIntensity: 1.9,
    });

    // Restrained antique bronze-gold key at rest -> gleaming sovereign gold on hover
    const matAntiqueKeyGold = new THREE.MeshStandardMaterial({
      color: 0x5c4014,
      emissive: 0x2a1803,
      emissiveIntensity: 0.02,
      metalness: 0.92,
      roughness: 0.42,
      roughnessMap: brushedTex,
      bumpMap: brushedTex,
      bumpScale: 0.008,
      envMapIntensity: 0.36,
    });

    const matKeyholeGoldRim = new THREE.MeshStandardMaterial({
      color: 0xb58129,
      emissive: 0x3d2405,
      emissiveIntensity: 0.22,
      metalness: 0.95,
      roughness: 0.24,
      envMapIntensity: 1.35,
    });

    const matKeyholeSlot = new THREE.MeshStandardMaterial({
      color: 0x07080a,
      emissive: 0xc88e28,
      emissiveIntensity: 0.16,
      metalness: 0.5,
      roughness: 0.35,
    });

    const matSmokedGlass = new THREE.MeshPhysicalMaterial({
      color: 0x080a0f,
      metalness: 0.14,
      roughness: 0.08,
      roughnessMap: glassEtchTex,
      transparent: true,
      opacity: 0.38,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.35,
      depthWrite: false,
    });

    const matSeamPulse = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 0,
      transparent: true,
      opacity: 0,
    });

    const matSeamlessDarkFloor = new THREE.MeshStandardMaterial({
      color: 0x050608,
      metalness: 0.22,
      roughness: 0.78,
      alphaMap: floorAlphaTex,
      transparent: true,
      opacity: 0.86,
      envMapIntensity: 0.14,
    });

    // ============================================================
    // STAGE HIERARCHY (Balanced Visual Center — Zero Protruding Ears!)
    // ============================================================
    const VAULT_CENTER_Y = 0.02;
    const FLOOR_Y = -1.48;

    const vaultStageGroup = new THREE.Group();
    scene.add(vaultStageGroup);

    const floorGeo = new THREE.PlaneGeometry(8.2, 8.2);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMesh = new THREE.Mesh(floorGeo, matSeamlessDarkFloor);
    floorMesh.position.y = FLOOR_Y;
    vaultStageGroup.add(floorMesh);

    const orbitRoot = new THREE.Group();
    orbitRoot.position.y = VAULT_CENTER_Y;
    orbitRoot.rotation.set(0.05, -0.34, 0);
    vaultStageGroup.add(orbitRoot);

    // ============================================================
    // 1) Clean Monolithic Chamfered Octagonal Armored Vault (Zero Clamps Sticking Out!)
    // ============================================================
    const chassisGeo = createVaultChassisGeometry(2.88, 2.88, 0.54, 2.08, 2.08, 0.34, 1.48);
    const chassisMesh = new THREE.Mesh(chassisGeo, matObsidianArmor);
    orbitRoot.add(chassisMesh);

    const collarGeo = createVaultChassisGeometry(2.6, 2.6, 0.46, 2.06, 2.06, 0.33, 0.14);
    const frontCollar = new THREE.Mesh(collarGeo, matBrushedTitanium);
    frontCollar.position.z = 0.75;
    orbitRoot.add(frontCollar);

    const rearCollar = new THREE.Mesh(collarGeo, matBrushedTitanium);
    rearCollar.position.z = -0.75;
    orbitRoot.add(rearCollar);

    const backWallGeo = createVaultChassisGeometry(2.56, 2.56, 0.45, 0.01, 0.01, 0.001, 0.24);
    const backWall = new THREE.Mesh(backWallGeo, matObsidianArmor);
    backWall.position.z = -0.63;
    orbitRoot.add(backWall);

    const innerBackGeo = new THREE.PlaneGeometry(2.12, 2.12);
    const innerBack = new THREE.Mesh(innerBackGeo, matDeepChamber);
    innerBack.position.z = -0.47;
    orbitRoot.add(innerBack);

    // Flush machined corner bolts seated cleanly inside the front titanium bezel (no protruding ears!)
    const cornerBoltGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.05, 16);
    cornerBoltGeo.rotateX(Math.PI / 2);
    for (const [bx, by] of [
      [-1.08, 1.08],
      [1.08, 1.08],
      [-1.08, -1.08],
      [1.08, -1.08],
    ] as const) {
      const bolt = new THREE.Mesh(cornerBoltGeo, matSteelBolt);
      bolt.position.set(bx, by, 0.81);
      orbitRoot.add(bolt);
    }

    // ============================================================
    // 2) SOVEREIGN GOLD RESERVE INSIDE (6 Stacked Beveled Swiss Gold Bullion Bars!)
    //    Strictly enclosed deep inside the vault bay (z ∈ [-0.42, +0.38]) — ZERO glass clipping!
    // ============================================================
    const reserveGroup = new THREE.Group();
    reserveGroup.position.set(0, -0.1, -0.02);
    orbitRoot.add(reserveGroup);

    // Machined obsidian bullion plinth resting solidly on the vault interior floor
    const plinthGeo = new RoundedBoxGeometry(1.74, 0.16, 0.96, 3, 0.025);
    const plinthMesh = new THREE.Mesh(plinthGeo, matPlinthObsidian);
    plinthMesh.position.set(0, -0.82, 0);
    reserveGroup.add(plinthMesh);

    // Subtle warm golden floor trim strip inlaid along the front edge of the plinth
    const plinthTrimGeo = new THREE.BoxGeometry(1.56, 0.018, 0.02);
    const plinthTrim = new THREE.Mesh(plinthTrimGeo, matBullionCrownSeal);
    plinthTrim.position.set(0, -0.745, 0.47);
    reserveGroup.add(plinthTrim);

    // 6-Bar Pyramid of Sculpted Swiss Antique-Gold Bullion Ingots (3 -> 2 -> 1)
    const ingotGeo = createGoldIngotGeometry(0.45, 0.34, 0.22, 0.76);
    const ingotSpecs: readonly { readonly x: number; readonly y: number; readonly z: number }[] = [
      // Bottom row (3 heavy ingots)
      { x: -0.49, y: -0.61, z: 0.0 },
      { x: 0.0, y: -0.61, z: 0.0 },
      { x: 0.49, y: -0.61, z: 0.0 },
      // Middle row (2 heavy ingots)
      { x: -0.245, y: -0.35, z: 0.0 },
      { x: 0.245, y: -0.35, z: 0.0 },
      // Crown sovereign ingot (1 gleaming bar at apex)
      { x: 0.0, y: -0.09, z: 0.0 },
    ];

    for (let i = 0; i < ingotSpecs.length; i += 1) {
      const spec = ingotSpecs[i]!;
      const bar = new THREE.Mesh(
        ingotGeo,
        i === ingotSpecs.length - 1 ? matBullionCrownSeal : matSwissGoldBullion,
      );
      bar.position.set(spec.x, spec.y, spec.z);
      reserveGroup.add(bar);
    }

    // Crisp minimalist Swiss hallmark plaque inlaid on crown ingot front face
    const hallmarkTex = createBullionHallmarkTexture();
    const matHallmarkPlaque = new THREE.MeshStandardMaterial({
      map: hallmarkTex,
      emissiveMap: hallmarkTex,
      emissive: new THREE.Color(0xf2c972),
      emissiveIntensity: 0.72,
      metalness: 0.16,
      roughness: 0.78,
      envMapIntensity: 0.35,
    });
    const sealCrestGeo = new THREE.BoxGeometry(0.31, 0.105, 0.016);
    const sealCrest = new THREE.Mesh(sealCrestGeo, matHallmarkPlaque);
    sealCrest.position.set(0, -0.09, 0.402);
    reserveGroup.add(sealCrest);

    // Warm vault museum lighting illuminating the gold bullion from above & front-inside
    const vaultTopLight = new THREE.PointLight(0xf2c25c, 5.4, 4.8, 1.5);
    vaultTopLight.position.set(0, 0.86, 0.24);
    orbitRoot.add(vaultTopLight);

    const vaultShimmerLight = new THREE.PointLight(0xd99b32, 3.2, 4.2, 1.7);
    vaultShimmerLight.position.set(-0.45, 0.25, 0.42);
    orbitRoot.add(vaultShimmerLight);

    // ============================================================
    // 3) Twin Smoked-Glass Armored Vault Doors (z = 0.64 — clean clearance ahead of bullion!)
    // ============================================================
    const leftDoorGroup = new THREE.Group();
    const rightDoorGroup = new THREE.Group();
    orbitRoot.add(leftDoorGroup);
    orbitRoot.add(rightDoorGroup);

    const glassPaneGeo = new THREE.BoxGeometry(0.99, 2.02, 0.05);
    const leftGlass = new THREE.Mesh(glassPaneGeo, matSmokedGlass);
    leftGlass.position.set(-0.505, 0, 0.64);
    leftGlass.renderOrder = 2;
    leftDoorGroup.add(leftGlass);

    const rightGlass = new THREE.Mesh(glassPaneGeo, matSmokedGlass);
    rightGlass.position.set(0.505, 0, 0.64);
    rightGlass.renderOrder = 2;
    rightDoorGroup.add(rightGlass);

    const doorRailVGeo = new RoundedBoxGeometry(0.12, 2.08, 0.13, 3, 0.02);
    const lOuterRail = new THREE.Mesh(doorRailVGeo, matBrushedTitanium);
    lOuterRail.position.set(-0.98, 0, 0.65);
    leftDoorGroup.add(lOuterRail);

    const rOuterRail = new THREE.Mesh(doorRailVGeo, matBrushedTitanium);
    rOuterRail.position.set(0.98, 0, 0.65);
    rightDoorGroup.add(rOuterRail);

    const doorCenterRailGeo = new RoundedBoxGeometry(0.06, 2.08, 0.13, 3, 0.014);
    const lCenterRail = new THREE.Mesh(doorCenterRailGeo, matBrushedTitanium);
    lCenterRail.position.set(-0.036, 0, 0.65);
    leftDoorGroup.add(lCenterRail);

    const rCenterRail = new THREE.Mesh(doorCenterRailGeo, matBrushedTitanium);
    rCenterRail.position.set(0.036, 0, 0.65);
    rightDoorGroup.add(rCenterRail);

    const doorRailHGeo = new RoundedBoxGeometry(1.02, 0.11, 0.13, 3, 0.02);
    for (const yOff of [-0.99, 0.99]) {
      const lh = new THREE.Mesh(doorRailHGeo, matBrushedTitanium);
      lh.position.set(-0.51, yOff, 0.65);
      leftDoorGroup.add(lh);

      const rh = new THREE.Mesh(doorRailHGeo, matBrushedTitanium);
      rh.position.set(0.51, yOff, 0.65);
      rightDoorGroup.add(rh);
    }

    const lockBoltGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.24, 18);
    lockBoltGeo.rotateZ(Math.PI / 2);
    const leftBolts: THREE.Mesh[] = [];
    const rightBolts: THREE.Mesh[] = [];
    for (const by of [-0.68, 0.68]) {
      const lb = new THREE.Mesh(lockBoltGeo, matSteelBolt);
      lb.position.set(-0.02, by, 0.65);
      leftDoorGroup.add(lb);
      leftBolts.push(lb);

      const rb = new THREE.Mesh(lockBoltGeo, matSteelBolt);
      rb.position.set(0.02, by, 0.65);
      rightDoorGroup.add(rb);
      rightBolts.push(rb);
    }

    const seamLightGeo = new THREE.BoxGeometry(0.022, 2.02, 0.04);
    const seamPulseMesh = new THREE.Mesh(seamLightGeo, matSeamPulse);
    seamPulseMesh.position.set(0, 0, 0.72);
    orbitRoot.add(seamPulseMesh);

    // ============================================================
    // 4) Precision Lock Escutcheon & Keyhole (Elevated slightly so bullion pyramid shows cleanly below!)
    // ============================================================
    const KEYHOLE_LOCAL_Y = 0.22;
    const escutcheonGroup = new THREE.Group();
    escutcheonGroup.position.set(0, KEYHOLE_LOCAL_Y, 0.74);
    orbitRoot.add(escutcheonGroup);

    const escutcheonRingGeo = createEscutcheonRingGeometry();
    const escutcheonRing = new THREE.Mesh(escutcheonRingGeo, matBrushedTitanium);
    escutcheonGroup.add(escutcheonRing);

    const goldRimGeo = new THREE.TorusGeometry(0.188, 0.013, 16, 64);
    const goldRim = new THREE.Mesh(goldRimGeo, matKeyholeGoldRim);
    goldRim.position.z = 0.036;
    escutcheonGroup.add(goldRim);

    const lockCylinderGroup = new THREE.Group();
    escutcheonGroup.add(lockCylinderGroup);

    const cylDiskGeo = new THREE.CylinderGeometry(0.165, 0.165, 0.065, 48);
    cylDiskGeo.rotateX(Math.PI / 2);
    const cylDisk = new THREE.Mesh(cylDiskGeo, matObsidianArmor);
    lockCylinderGroup.add(cylDisk);

    const keyholeTopGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.075, 24);
    keyholeTopGeo.rotateX(Math.PI / 2);
    const keyholeTop = new THREE.Mesh(keyholeTopGeo, matKeyholeSlot);
    keyholeTop.position.set(0, 0.034, 0.008);
    lockCylinderGroup.add(keyholeTop);

    const keyholeSlotGeo = new THREE.BoxGeometry(0.034, 0.1, 0.075);
    const keyholeSlot = new THREE.Mesh(keyholeSlotGeo, matKeyholeSlot);
    keyholeSlot.position.set(0, -0.034, 0.008);
    lockCylinderGroup.add(keyholeSlot);

    const keyholeLight = new THREE.PointLight(0xd49b35, 0.35, 2.0, 2);
    keyholeLight.position.set(0, KEYHOLE_LOCAL_Y, 0.98);
    orbitRoot.add(keyholeLight);

    // ============================================================
    // 5) STATIONARY INDEPENDENT KEY — Set Clearly Out in Open Space to the Left!
    // ============================================================
    const goldenKeyGroup = new THREE.Group();

    const keyBowGeo = createSlenderKeyBowGeometry();
    keyBowGeo.rotateY(Math.PI / 2);
    const keyBow = new THREE.Mesh(keyBowGeo, matAntiqueKeyGold);
    keyBow.position.set(0, 0, 0.3);
    goldenKeyGroup.add(keyBow);

    const keyInnerRingGeo = new THREE.TorusGeometry(0.075, 0.01, 12, 32);
    keyInnerRingGeo.rotateY(Math.PI / 2);
    const keyInnerRing = new THREE.Mesh(keyInnerRingGeo, matAntiqueKeyGold);
    keyInnerRing.position.set(0, 0, 0.3);
    goldenKeyGroup.add(keyInnerRing);

    const keyCollarGeo = new THREE.CylinderGeometry(0.052, 0.062, 0.07, 24);
    keyCollarGeo.rotateX(Math.PI / 2);
    const keyCollar = new THREE.Mesh(keyCollarGeo, matAntiqueKeyGold);
    keyCollar.position.set(0, 0, 0.06);
    goldenKeyGroup.add(keyCollar);

    const keyShaftGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.72, 24);
    keyShaftGeo.rotateX(Math.PI / 2);
    const keyShaft = new THREE.Mesh(keyShaftGeo, matAntiqueKeyGold);
    keyShaft.position.set(0, 0, -0.32);
    goldenKeyGroup.add(keyShaft);

    const tooth1Geo = new RoundedBoxGeometry(0.026, 0.115, 0.052, 2, 0.005);
    const tooth1 = new THREE.Mesh(tooth1Geo, matAntiqueKeyGold);
    tooth1.position.set(0, -0.068, -0.6);
    goldenKeyGroup.add(tooth1);

    const tooth2Geo = new RoundedBoxGeometry(0.026, 0.082, 0.044, 2, 0.005);
    const tooth2 = new THREE.Mesh(tooth2Geo, matAntiqueKeyGold);
    tooth2.position.set(0, -0.052, -0.51);
    goldenKeyGroup.add(tooth2);

    const tooth3Geo = new RoundedBoxGeometry(0.026, 0.105, 0.04, 2, 0.005);
    const tooth3 = new THREE.Mesh(tooth3Geo, matAntiqueKeyGold);
    tooth3.position.set(0, -0.064, -0.42);
    goldenKeyGroup.add(tooth3);

    const tooth4Geo = new RoundedBoxGeometry(0.026, 0.065, 0.036, 2, 0.005);
    const tooth4 = new THREE.Mesh(tooth4Geo, matAntiqueKeyGold);
    tooth4.position.set(0, -0.042, -0.34);
    goldenKeyGroup.add(tooth4);

    // Positioned clearly out in the open negative space to the left of the vault (responsive)
    const KEY_REST_POS = new THREE.Vector3(-2.52, FLOOR_Y + 0.06, 0.18);
    const KEY_REST_QUAT = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, 0.36, Math.PI / 2),
    );

    const KEY_POISED_POS = new THREE.Vector3(0, VAULT_CENTER_Y + KEYHOLE_LOCAL_Y + 0.03, 1.68);
    const KEY_POISED_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0));

    const KEY_INSERTED_POS = new THREE.Vector3(0, VAULT_CENTER_Y + KEYHOLE_LOCAL_Y + 0.03, 1.07);
    const KEY_TURNED_QUAT = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, 0, -Math.PI / 2),
    );

    const REST_GOLD_COLOR = new THREE.Color(0x5c4014);
    const AWAKE_GOLD_COLOR = new THREE.Color(0xd69f38);
    const tempGoldColor = new THREE.Color();

    goldenKeyGroup.position.copy(KEY_REST_POS);
    goldenKeyGroup.quaternion.copy(KEY_REST_QUAT);
    vaultStageGroup.add(goldenKeyGroup);

    const keyAwakenLight = new THREE.PointLight(0xd69f38, 0.14, 3.2, 2.2);
    keyAwakenLight.position.set(KEY_REST_POS.x, KEY_REST_POS.y + 0.45, KEY_REST_POS.z + 0.5);
    vaultStageGroup.add(keyAwakenLight);

    // ============================================================
    // 6) Responsive Layout & Smooth 360° Drag
    // ============================================================
    let restStageX = 2.02;
    let restStageY = 0.0;
    let restStageScale = 1.0;

    const computeResponsiveLayout = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      const aspect = w / h;
      isNarrowMobile = w < 768;
      applyPixelRatio();
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);

      restCamZ = isNarrowMobile && aspect < 0.85 ? 10.6 : BASE_CAM_Z;
      const halfH = Math.tan(THREE.MathUtils.degToRad(34 / 2)) * restCamZ;
      const halfW = halfH * aspect;

      if (w >= 1024) {
        restStageX = Math.min(2.14, Math.max(1.42, halfW * 0.43));
        restStageY = 0.0;
        restStageScale = Math.min(1.0, Math.max(0.84, halfW / 4.25));
        mobileHeroScaleCap = 1.06;
        KEY_REST_POS.set(-2.52, FLOOR_Y + 0.06, 0.18);
      } else {
        // Mobile & tablet live inside a dedicated unobstructed stage box below the CTA
        restCamZ = BASE_CAM_Z;
        const boxHalfH = Math.tan(THREE.MathUtils.degToRad(34 / 2)) * restCamZ;
        const boxHalfW = boxHalfH * aspect;
        restStageX = 0;
        restStageY = 0.04;
        restStageScale = Math.min(0.86, Math.max(0.56, Math.min(boxHalfW / 2.25, boxHalfH / 1.92)));
        mobileHeroScaleCap = Math.min(1.06, Math.max(restStageScale, (boxHalfW * 0.86) / 1.44));
        KEY_REST_POS.set(-2.05, FLOOR_Y + 0.08, 0.45);
      }

      if (!unlockingRef.current) {
        vaultStageGroup.position.set(restStageX, restStageY, 0);
        vaultStageGroup.scale.setScalar(restStageScale);
        camera.position.z = restCamZ;
      }
    };
    computeResponsiveLayout();
    const ro = new ResizeObserver(computeResponsiveLayout);
    ro.observe(container);

    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let velY = 0;
    let velX = 0;
    let targetCamX = BASE_CAM_X;
    let targetCamY = BASE_CAM_Y;

    const onPointerDown = (e: PointerEvent) => {
      if (unlockingRef.current) return;
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      try {
        container.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (unlockingRef.current) return;
      const rect = container.getBoundingClientRect();
      if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;

        const sens = 0.01;
        orbitRoot.rotation.y += dx * sens;
        orbitRoot.rotation.x = Math.max(-0.45, Math.min(0.58, orbitRoot.rotation.x + dy * sens));
        velY = dx * sens * 0.72;
        velX = dy * sens * 0.45;
      } else if (rect.width > 0 && rect.height > 0) {
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        targetCamX = BASE_CAM_X + Math.max(-1, Math.min(1, nx)) * 0.26;
        targetCamY = BASE_CAM_Y - Math.max(-1, Math.min(1, ny)) * 0.16;
      }
    };

    const endDrag = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      try {
        container.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };

    const onPointerLeave = () => {
      targetCamX = BASE_CAM_X;
      targetCamY = BASE_CAM_Y;
    };

    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerup', endDrag);
    container.addEventListener('pointercancel', endDrag);
    container.addEventListener('pointerleave', onPointerLeave);

    // ============================================================
    // 7) Real-Time Loop: Heavy Gleaming Bullion + Spaced Key + Full-Screen Unlock
    // ============================================================
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tempPos = new THREE.Vector3();
    const tempQuat = new THREE.Quaternion();
    const unlockStartKeyPos = new THREE.Vector3();
    const unlockStartKeyQuat = new THREE.Quaternion();
    const unlockStartStagePos = new THREE.Vector3();
    let unlockStartStageScale = 1.0;
    let unlockStarted = false;
    let unlockStartMs = 0;

    let animId = 0;
    let elapsed = 0;
    let lastTime = performance.now();
    let armedBlend = 0;
    let unlockProgress = 0;
    let firedComplete = false;
    let firedCueInsert = false;
    let firedCueTurn = false;
    let firedCueOpen = false;
    const UNLOCK_DURATION_SEC = 2.28;

    const animate = (now: number) => {
      animId = window.requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!reducedMotion) {
        elapsed += dt;
        // Subtle museum shimmer sweeping gently across the stacked gold bullion chamfers
        vaultShimmerLight.position.x = Math.sin(elapsed * 0.75) * 0.62;
        vaultShimmerLight.position.y = 0.22 + Math.cos(elapsed * 0.55) * 0.16;
      }

      if (unlockingRef.current) {
        if (!unlockStarted) {
          unlockStarted = true;
          unlockStartMs = now;
          unlockStartKeyPos.copy(goldenKeyGroup.position);
          unlockStartKeyQuat.copy(goldenKeyGroup.quaternion);
          unlockStartStagePos.copy(vaultStageGroup.position);
          unlockStartStageScale = vaultStageGroup.scale.x;
        }

        // Wall-clock unlock progress keeps choreography exactly 2.28s across fast GPUs and slow/software WebGL
        unlockProgress = Math.min(1, Math.max(0, (now - unlockStartMs) / (UNLOCK_DURATION_SEC * 1000)));
        if (!firedComplete) {
          onProgressRef.current?.(unlockProgress);
        }

        // Dynamic glide to dead-center of the entire unclipped viewport
        const tSec = unlockProgress * UNLOCK_DURATION_SEC;
        const centerT = smoothstep(0.0, 0.86, tSec);
        vaultStageGroup.position.set(
          unlockStartStagePos.x * (1 - centerT),
          unlockStartStagePos.y * (1 - centerT),
          0,
        );
        const targetHeroScale = isNarrowMobile
          ? mobileHeroScaleCap
          : Math.max(unlockStartStageScale, 1.06);
        vaultStageGroup.scale.setScalar(
          unlockStartStageScale + (targetHeroScale - unlockStartStageScale) * centerT,
        );

        orbitRoot.rotation.y += shortestAngleDelta(orbitRoot.rotation.y, 0) * Math.min(1, dt * 7);
        orbitRoot.rotation.x += shortestAngleDelta(orbitRoot.rotation.x, 0) * Math.min(1, dt * 7);
        orbitRoot.rotation.z += shortestAngleDelta(orbitRoot.rotation.z, 0) * Math.min(1, dt * 7);

        const insertT = smoothstep(0.0, 0.54, tSec);
        const turnT = smoothstep(0.59, 1.05, tSec);
        const openT = smoothstep(1.10, 1.84, tSec);
        const diveT = smoothstep(1.22, 2.02, tSec);

        if (!firedCueInsert && tSec >= 0.51) {
          firedCueInsert = true;
          onCueRef.current?.('insert');
        }
        if (!firedCueTurn && tSec >= 0.59) {
          firedCueTurn = true;
          onCueRef.current?.('turn');
        }
        if (!firedCueOpen && tSec >= 1.10) {
          firedCueOpen = true;
          onCueRef.current?.('open');
        }

        matAntiqueKeyGold.color.copy(AWAKE_GOLD_COLOR);
        matAntiqueKeyGold.roughness = 0.2;
        matAntiqueKeyGold.emissiveIntensity = 0.44 + turnT * 0.35;
        matAntiqueKeyGold.envMapIntensity = 1.55;

        tempPos.copy(unlockStartKeyPos).lerp(KEY_INSERTED_POS, insertT);
        const escutcheonSlide = openT * 1.28;
        goldenKeyGroup.position.set(tempPos.x + escutcheonSlide, tempPos.y, tempPos.z);
        escutcheonGroup.position.x = escutcheonSlide;

        keyAwakenLight.position.set(
          goldenKeyGroup.position.x,
          goldenKeyGroup.position.y + 0.3,
          goldenKeyGroup.position.z + 0.55,
        );
        keyAwakenLight.intensity = 2.1 * (1 - openT * 0.65);

        if (tSec < 0.59) {
          tempQuat.copy(unlockStartKeyQuat).slerp(KEY_POISED_QUAT, insertT);
        } else {
          tempQuat.copy(KEY_POISED_QUAT).slerp(KEY_TURNED_QUAT, turnT);
        }
        goldenKeyGroup.quaternion.copy(tempQuat);
        lockCylinderGroup.rotation.z = -turnT * (Math.PI / 2);

        for (const lb of leftBolts) lb.position.x = -0.02 - turnT * 0.24;
        for (const rb of rightBolts) rb.position.x = 0.02 + turnT * 0.24;

        const pulseArc = Math.sin(clamp01((tSec - 1.02) / 0.42) * Math.PI);
        matSeamPulse.opacity = pulseArc * 0.85;
        matSeamPulse.emissiveIntensity = pulseArc * 3.2;
        matKeyholeSlot.emissiveIntensity = 0.85 + turnT * 1.4;
        keyholeLight.intensity = 1.3 + turnT * 1.5;

        leftDoorGroup.position.x = -openT * 1.18;
        rightDoorGroup.position.x = openT * 1.18;

        // Warm opulent sanctuary illumination rises cleanly across the gold bullion stack
        matSwissGoldBullion.emissiveIntensity = 0.42 + openT * 0.65 + diveT * 0.9;
        matBullionCrownSeal.emissiveIntensity = 0.52 + openT * 0.42 + diveT * 0.35;
        matHallmarkPlaque.emissiveIntensity = 0.82 + openT * 0.22;
        vaultTopLight.intensity = 4.8 + openT * 2.4 + diveT * 1.1;
        vaultShimmerLight.intensity = 2.6 + openT * 2.2;
        renderer.toneMappingExposure = 1.16 + diveT * 0.24;

        // Camera approaches SOVEREIGN / 999.9 smoothly as doors open; trimmed tail pause (~0.24s)
        const approachRaw = clamp01((tSec - 1.16) / 0.88);
        const approachT = 1 - Math.pow(1 - approachRaw, 2.15);
        const holdCreepT = smoothstep(2.02, 2.28, tSec);
        const camZ = restCamZ - insertT * 0.58 - approachT * (restCamZ - 0.58 - 2.48) - holdCreepT * 0.06;
        const plaqueWorldY = (VAULT_CENTER_Y - 0.188) * targetHeroScale;
        const yBlend = smoothstep(0.42, 1.55, tSec);
        const camY = BASE_CAM_Y * (1 - yBlend) + plaqueWorldY * yBlend;
        camera.position.x += (0 - camera.position.x) * Math.min(1, dt * 7);
        camera.position.y += (camY - camera.position.y) * Math.min(1, dt * 7);
        camera.position.z = camZ;
        camera.lookAt(0, plaqueWorldY * yBlend, 0.36 * targetHeroScale * yBlend);

        if (unlockProgress >= 0.99 && !firedComplete) {
          firedComplete = true;
          onCompleteRef.current?.();
        }
      } else {
        if (unlockProgress > 0 || unlockStarted) {
          unlockProgress = 0;
          unlockStarted = false;
          unlockStartMs = 0;
          firedComplete = false;
          firedCueInsert = false;
          firedCueTurn = false;
          firedCueOpen = false;
          onProgressRef.current?.(0);

          vaultStageGroup.position.set(restStageX, restStageY, 0);
          vaultStageGroup.scale.setScalar(restStageScale);
          camera.position.set(BASE_CAM_X, BASE_CAM_Y, restCamZ);

          leftDoorGroup.position.x = 0;
          rightDoorGroup.position.x = 0;
          escutcheonGroup.position.x = 0;
          lockCylinderGroup.rotation.z = 0;
          for (const lb of leftBolts) lb.position.x = -0.02;
          for (const rb of rightBolts) rb.position.x = 0.02;
          matSeamPulse.opacity = 0;
          matSeamPulse.emissiveIntensity = 0;
          matSwissGoldBullion.emissiveIntensity = 0.42;
          matBullionCrownSeal.emissiveIntensity = 0.65;
          matHallmarkPlaque.emissiveIntensity = 0.72;
          vaultTopLight.intensity = 5.4;
          vaultShimmerLight.intensity = 3.2;
          renderer.toneMappingExposure = 1.16;
        }

        const targetArmed = armedRef.current ? 1 : 0;
        armedBlend += (targetArmed - armedBlend) * Math.min(1, dt * 4.5);
        const easedArm = smoothstep(0, 1, armedBlend);

        if (armedRef.current && !isDragging) {
          orbitRoot.rotation.y +=
            shortestAngleDelta(orbitRoot.rotation.y, -0.14) * Math.min(1, dt * 4.2);
          orbitRoot.rotation.x +=
            shortestAngleDelta(orbitRoot.rotation.x, 0.03) * Math.min(1, dt * 4.2);
          velY *= 0.84;
          velX *= 0.84;
        } else if (!isDragging) {
          orbitRoot.rotation.y += velY;
          orbitRoot.rotation.x = Math.max(-0.45, Math.min(0.58, orbitRoot.rotation.x + velX));
          velY *= 0.93;
          velX *= 0.9;
        }

        // Key rests quietly out in open left space, then arcs up to align with keyhole on hover
        tempPos.copy(KEY_REST_POS).lerp(KEY_POISED_POS, easedArm);
        tempPos.y += Math.sin(easedArm * Math.PI) * 0.34;
        if (!reducedMotion && easedArm > 0.05) {
          tempPos.y += Math.sin(elapsed * 2.4) * 0.02 * easedArm;
          tempPos.z += Math.cos(elapsed * 2.0) * 0.018 * easedArm;
        }
        goldenKeyGroup.position.copy(tempPos);

        tempQuat.copy(KEY_REST_QUAT).slerp(KEY_POISED_QUAT, easedArm);
        goldenKeyGroup.quaternion.copy(tempQuat);

        tempGoldColor.copy(REST_GOLD_COLOR).lerp(AWAKE_GOLD_COLOR, easedArm);
        matAntiqueKeyGold.color.copy(tempGoldColor);
        matAntiqueKeyGold.roughness = 0.42 - easedArm * 0.22;
        matAntiqueKeyGold.emissiveIntensity = 0.02 + easedArm * 0.48;
        matAntiqueKeyGold.envMapIntensity = 0.36 + easedArm * 1.18;

        keyAwakenLight.position.set(tempPos.x, tempPos.y + 0.42, tempPos.z + 0.52);
        keyAwakenLight.intensity = 0.14 + easedArm * 2.15;

        matKeyholeSlot.emissiveIntensity = 0.14 + easedArm * 1.15;
        keyholeLight.intensity = 0.32 + easedArm * 1.85;
        const pulse = reducedMotion ? 0 : Math.sin(elapsed * 1.5) * 0.38;
        vaultTopLight.intensity = 5.4 + pulse + easedArm * 2.2;

        camera.position.x += (targetCamX - camera.position.x) * 0.05;
        camera.position.y += (targetCamY - camera.position.y) * 0.05;
        const armedCamZ = restCamZ - easedArm * 0.36;
        camera.position.z += (armedCamZ - camera.position.z) * 0.07;
        camera.lookAt(0, 0, 0);
      }

      renderer.render(scene, camera);
    };

    animId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animId);
      ro.disconnect();
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerup', endDrag);
      container.removeEventListener('pointercancel', endDrag);
      container.removeEventListener('pointerleave', onPointerLeave);

      floorGeo.dispose();
      chassisGeo.dispose();
      collarGeo.dispose();
      backWallGeo.dispose();
      innerBackGeo.dispose();
      cornerBoltGeo.dispose();
      plinthGeo.dispose();
      plinthTrimGeo.dispose();
      ingotGeo.dispose();
      sealCrestGeo.dispose();
      glassPaneGeo.dispose();
      doorRailVGeo.dispose();
      doorCenterRailGeo.dispose();
      doorRailHGeo.dispose();
      lockBoltGeo.dispose();
      seamLightGeo.dispose();
      escutcheonRingGeo.dispose();
      goldRimGeo.dispose();
      cylDiskGeo.dispose();
      keyholeTopGeo.dispose();
      keyholeSlotGeo.dispose();
      keyBowGeo.dispose();
      keyInnerRingGeo.dispose();
      keyCollarGeo.dispose();
      keyShaftGeo.dispose();
      tooth1Geo.dispose();
      tooth2Geo.dispose();
      tooth3Geo.dispose();
      tooth4Geo.dispose();

      matObsidianArmor.dispose();
      matBrushedTitanium.dispose();
      matDeepChamber.dispose();
      matPlinthObsidian.dispose();
      matSteelBolt.dispose();
      matSwissGoldBullion.dispose();
      matBullionCrownSeal.dispose();
      matHallmarkPlaque.dispose();
      hallmarkTex.dispose();
      matAntiqueKeyGold.dispose();
      matKeyholeGoldRim.dispose();
      matKeyholeSlot.dispose();
      matSmokedGlass.dispose();
      matSeamPulse.dispose();
      matSeamlessDarkFloor.dispose();
      brushedTex.dispose();
      carbonTex.dispose();
      floorAlphaTex.dispose();
      glassEtchTex.dispose();
      envRT.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglFailed) {
    return (
      <div className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center text-xs text-zinc-500">
        Hardware-accelerated 3D Vault unavailable in this browser.
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="Interactive Full-Viewport 3D Sovereign Vault with Stacked Swiss Gold Bullion and Stationary Key"
      className="h-full w-full touch-none cursor-grab select-none active:cursor-grabbing"
    />
  );
}
