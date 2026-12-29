import * as THREE from 'three';
import type { CourtActor } from '../types/game.ts';
import { getFabricBumpTexture, getFaceTexture, getJerseyTexture } from './textures3d.ts';
import {
  areSkinnedHumanAssetsReady,
  createSkinnedPlayerInstance,
  preloadSkinnedHumanAssets,
  updateSkinnedPlayerAnimation,
  type SkinnedPlayerInstance,
} from './skinnedHuman3d.ts';

// Kick off background loading of the CC0 7,399-vertex human GLB + 7 mocap clips immediately!
preloadSkinnedHumanAssets();

export interface PlayerRig3D {
  root: THREE.Group;
  pelvis: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  headband: THREE.Mesh;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  groundRing: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  shadowDisc: THREE.Mesh;
  currentYaw: number;
  styleKey: string;
  skinned: SkinnedPlayerInstance | null;
}

/**
 * Helper to create smooth, organically sculpted anatomical human body parts
 * using multi-point LatheGeometry (zero boxy/Roblox cylinders!).
 */
function makeLathe(profile: Array<[number, number]>, segments = 18): THREE.LatheGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const sz = 128;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(sz / 2, sz / 2, 4, sz / 2, sz / 2, sz / 2);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.26)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, sz, sz);
  return new THREE.CanvasTexture(c);
}

const softShadowTex = createSoftShadowTexture();

// Shared sculpted anatomical geometries (true ~1.98m 8-head pro basketball proportions!)
const sharedGeo = (() => {
  // 1. Sculpted athletic torso (tapered waist -> broad lats & pectorals -> shoulder trapezius)
  const torso = makeLathe(
    [
      [0.142, 0.0],
      [0.156, 0.08],
      [0.168, 0.2],
      [0.194, 0.36],
      [0.212, 0.48],
      [0.198, 0.55],
      [0.135, 0.59],
      [0.068, 0.61],
    ],
    24,
  );
  // Flatten slightly front-to-back for genuine human athletic chest/back cross-section!
  torso.scale(1.08, 1.0, 0.72);
  torso.computeVertexNormals();

  // 2. Pelvis / basketball shorts waistband + hips
  const pelvisShorts = makeLathe(
    [
      [0.158, -0.11],
      [0.172, -0.04],
      [0.166, 0.04],
      [0.152, 0.09],
    ],
    20,
  );
  pelvisShorts.scale(1.04, 1.0, 0.8);
  pelvisShorts.computeVertexNormals();

  // 3. Baggy flared pro basketball short leg (drapes naturally down to just above the knee!)
  const shortLeg = makeLathe(
    [
      [0.096, -0.34],
      [0.098, -0.24],
      [0.094, -0.12],
      [0.088, 0.02],
    ],
    16,
  );

  // 4. Sculpted anatomical human head (chin -> jawline -> cheeks -> temples -> cranium)
  const head = makeLathe(
    [
      [0.001, -0.105],
      [0.042, -0.098],
      [0.068, -0.065],
      [0.079, -0.015],
      [0.082, 0.04],
      [0.075, 0.09],
      [0.052, 0.122],
      [0.001, 0.132],
    ],
    24,
  );
  head.scale(0.92, 1.0, 1.06);
  head.computeVertexNormals();

  // 5. Realistic athletic neck + trapezius flare
  const neck = makeLathe(
    [
      [0.082, -0.02],
      [0.061, 0.03],
      [0.056, 0.1],
      [0.058, 0.13],
    ],
    14,
  );

  // 6. Sculpted nose bridge, ears, and textured hair crown
  const nose = new THREE.ConeGeometry(0.014, 0.038, 6);
  const ear = new THREE.SphereGeometry(0.018, 8, 8);
  ear.scale(0.45, 1.15, 0.72);

  const hairCrown = new THREE.SphereGeometry(0.084, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
  hairCrown.scale(0.95, 1.02, 1.08);
  const headband = new THREE.TorusGeometry(0.081, 0.014, 8, 22);
  headband.scale(0.95, 1.06, 1.0);

  // 7. Muscular deltoid shoulder cap + sculpted upper arm (bicep/tricep) + forearm + hand
  const deltoid = new THREE.SphereGeometry(0.064, 14, 12);
  deltoid.scale(0.92, 1.12, 0.9);

  const upperArm = makeLathe(
    [
      [0.041, -0.32], // elbow
      [0.046, -0.25],
      [0.056, -0.14], // bicep/tricep swell
      [0.058, -0.04],
      [0.048, 0.01],
    ],
    14,
  );

  const elbowJoint = new THREE.SphereGeometry(0.041, 10, 10);

  const forearm = makeLathe(
    [
      [0.029, -0.29], // wrist
      [0.034, -0.21],
      [0.044, -0.09], // brachioradialis muscle
      [0.042, 0.0],
    ],
    14,
  );

  // Sculpted palm + curved fingers + thumb (NOT a ping-pong ball!)
  const palm = new THREE.BoxGeometry(0.062, 0.085, 0.024);
  const fingers = new THREE.BoxGeometry(0.058, 0.068, 0.018);

  // 8. Muscular thigh (quadriceps) + knee cap + sculpted calf + crew sock + multi-part high-top sneaker
  const thigh = makeLathe(
    [
      [0.054, -0.46], // knee
      [0.065, -0.34],
      [0.082, -0.16], // athletic quad
      [0.086, -0.02],
    ],
    16,
  );

  const kneeJoint = new THREE.SphereGeometry(0.053, 12, 10);
  const kneeSleeve = new THREE.CylinderGeometry(0.058, 0.054, 0.16, 14);

  const calf = makeLathe(
    [
      [0.037, -0.45], // ankle
      [0.042, -0.33],
      [0.059, -0.15], // gastrocnemius calf muscle
      [0.056, -0.04],
      [0.051, 0.0],
    ],
    16,
  );

  const crewSock = makeLathe(
    [
      [0.042, -0.45],
      [0.045, -0.35],
      [0.052, -0.26],
    ],
    14,
  );

  // High-top pro basketball sneaker (upper + cushioned midsole + toe vamp)
  const shoeUpper = new THREE.BoxGeometry(0.094, 0.088, 0.245);
  const shoeMidsole = new THREE.BoxGeometry(0.102, 0.032, 0.262);
  const shoeToe = new THREE.SphereGeometry(0.048, 12, 8);
  shoeToe.scale(0.98, 0.65, 1.35);

  // Sleek NBA 2K / Score! Hero minimal parquet ring (thin high-tech broadcast indicator!)
  const groundRing = new THREE.RingGeometry(0.36, 0.43, 40);
  const shadowDisc = new THREE.PlaneGeometry(0.96, 0.96);

  return {
    torso,
    pelvisShorts,
    shortLeg,
    head,
    neck,
    nose,
    ear,
    hairCrown,
    headband,
    deltoid,
    upperArm,
    elbowJoint,
    forearm,
    palm,
    fingers,
    thigh,
    kneeJoint,
    kneeSleeve,
    calf,
    crewSock,
    shoeUpper,
    shoeMidsole,
    shoeToe,
    groundRing,
    shadowDisc,
  };
})();

/**
 * Builds a realistic, anatomically proportioned 1.98m 3D basketball athlete:
 * - Sculpted organic limbs (LatheGeometry musculature, seamless joints, real hands)
 * - Painted realistic human face + hair fade + optional stubble/beard + ears + nose
 * - Breathable micro-mesh jersey with V-neck collar, dorsal surname & number
 * - Flared baggy basketball shorts, compression sleeves, crew socks & multi-part sneakers
 */
export function createPlayerRig3D(actor: CourtActor): PlayerRig3D {
  const root = new THREE.Group();
  const seed = actor.number * 31 + actor.name.length * 17;

  // Soft radial contact AO shadow on the parquet
  const shadowMat = new THREE.MeshBasicMaterial({
    map: softShadowTex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const shadowDisc = new THREE.Mesh(sharedGeo.shadowDisc, shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.01;
  root.add(shadowDisc);

  // Sleek thin broadcast indicator ring (subtle on defenders, crisp on hero & open teammates)
  const ringMat = new THREE.MeshBasicMaterial({
    color: actor.isHero ? 0xe85d22 : actor.team === 'offense' ? 0x38d9a9 : 0xe54d42,
    transparent: true,
    opacity: actor.isHero ? 0.75 : actor.team === 'offense' ? 0.42 : 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const groundRing = new THREE.Mesh(sharedGeo.groundRing, ringMat);
  groundRing.rotation.x = -Math.PI / 2;
  groundRing.position.y = 0.015;
  root.add(groundRing);

  const skinnedInst = createSkinnedPlayerInstance(actor);
  if (skinnedInst) {
    root.add(skinnedInst.model);
    const dummy = new THREE.Group();
    return {
      root,
      pelvis: dummy,
      torsoGroup: dummy,
      headGroup: dummy,
      headband: new THREE.Mesh(),
      leftShoulder: dummy,
      leftElbow: dummy,
      rightShoulder: dummy,
      rightElbow: dummy,
      leftHip: dummy,
      leftKnee: dummy,
      rightHip: dummy,
      rightKnee: dummy,
      groundRing,
      ringMat,
      shadowDisc,
      currentYaw: Math.PI,
      styleKey: makeStyleKey(actor),
      skinned: skinnedInst,
    };
  }

  const lastName = actor.name.split(' ').slice(-1)[0] || actor.name;
  const fabricBump = getFabricBumpTexture();
  const jerseyTex = getJerseyTexture(actor.jerseyColor, actor.accentColor, actor.number, lastName, actor.skinTone);
  const faceTex = getFaceTexture(actor.skinTone, actor.hairColor, seed);

  // Natural matte-warm athletic skin (NOT glossy toy plastic!)
  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(actor.skinTone),
    roughness: 0.56,
    metalness: 0.02,
    envMapIntensity: 0.75,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: 0.55,
    metalness: 0.02,
    envMapIntensity: 0.72,
  });
  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    bumpMap: fabricBump,
    bumpScale: 0.008,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(actor.jerseyColor),
    bumpMap: fabricBump,
    bumpScale: 0.009,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.5,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(actor.accentColor),
    roughness: 0.78,
    metalness: 0.04,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(actor.hairColor),
    roughness: 0.92,
    metalness: 0.0,
  });
  const sleeveColor = actor.isHero ? '#171b24' : seed % 2 === 0 ? '#f0ede6' : '#171b24';
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: sleeveColor,
    roughness: 0.72,
    metalness: 0.03,
  });
  const sockMat = new THREE.MeshStandardMaterial({
    color: actor.team === 'offense' ? '#f3f1eb' : '#1b1f29',
    roughness: 0.9,
  });
  const shoeUpperMat = new THREE.MeshStandardMaterial({
    color: actor.isHero ? '#f5f2eb' : actor.jerseyColor,
    roughness: 0.42,
    metalness: 0.08,
    envMapIntensity: 0.9,
  });
  const shoeMidsoleMat = new THREE.MeshStandardMaterial({
    color: '#f7f5f0',
    roughness: 0.52,
    metalness: 0.02,
  });
  const headbandMat = new THREE.MeshStandardMaterial({
    color: actor.headbandColor ? new THREE.Color(actor.headbandColor) : new THREE.Color('#f4efe6'),
    roughness: 0.88,
  });

  // Pelvis anchor (sits at ~1.02m off the parquet for realistic ~1.98m pro player!)
  const pelvis = new THREE.Group();
  pelvis.position.y = 1.02;
  root.add(pelvis);

  const pelvisShortsMesh = new THREE.Mesh(sharedGeo.pelvisShorts, shortsMat);
  pelvisShortsMesh.castShadow = true;
  pelvisShortsMesh.receiveShadow = true;
  pelvis.add(pelvisShortsMesh);

  // Subtle athletic waistband stripe
  const waistBand = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.012, 8, 22), trimMat);
  waistBand.rotation.x = Math.PI / 2;
  waistBand.scale.set(1.06, 0.78, 1);
  waistBand.position.y = 0.075;
  pelvis.add(waistBand);

  // Torso group (pivots cleanly at the waist!)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 0.07;
  pelvis.add(torsoGroup);

  const torsoMesh = new THREE.Mesh(sharedGeo.torso, jerseyMat);
  torsoMesh.rotation.y = Math.PI / 2; // Aligns U=0.75 to +Z (front) and U=0.25 to -Z (back)!
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoGroup.add(torsoMesh);

  // Neck + Sculpted Realistic Head
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.61, 0.01);
  torsoGroup.add(headGroup);

  const neckMesh = new THREE.Mesh(sharedGeo.neck, skinMat);
  neckMesh.castShadow = true;
  headGroup.add(neckMesh);

  const headMesh = new THREE.Mesh(sharedGeo.head, faceMat);
  headMesh.position.y = 0.195;
  headMesh.rotation.y = Math.PI / 2; // Aligns painted face (U=0.75) directly to +Z (forward)!
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  // Subtle sculpted 3D nose & ears for authentic side-profile silhouette!
  const noseMesh = new THREE.Mesh(sharedGeo.nose, skinMat);
  noseMesh.position.set(0, 0.185, 0.088);
  noseMesh.rotation.x = 0.42;
  headGroup.add(noseMesh);

  for (const side of [-1, 1]) {
    const earMesh = new THREE.Mesh(sharedGeo.ear, skinMat);
    earMesh.position.set(side * 0.077, 0.195, -0.005);
    headGroup.add(earMesh);
  }

  // Sculpted 3D hair crown
  const hairMesh = new THREE.Mesh(sharedGeo.hairCrown, hairMat);
  hairMesh.position.set(0, 0.215, -0.006);
  hairMesh.castShadow = true;
  headGroup.add(hairMesh);

  const headband = new THREE.Mesh(sharedGeo.headband, headbandMat);
  headband.rotation.x = Math.PI / 2;
  headband.position.set(0, 0.245, 0.002);
  headband.visible = Boolean(actor.headbandColor);
  headGroup.add(headband);

  // Helper for sculpted athletic arm (deltoid + bicep + elbow + forearm + optional shooting sleeve + real hand!)
  const hasShootingSleeve = actor.isHero || seed % 3 === 0;
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.235, 0.51, 0);
    torsoGroup.add(shoulder);

    const deltoid = new THREE.Mesh(sharedGeo.deltoid, skinMat);
    deltoid.position.set(side * -0.005, -0.02, 0);
    deltoid.castShadow = true;
    shoulder.add(deltoid);

    const useSleeve = hasShootingSleeve && side === 1;
    const upper = new THREE.Mesh(sharedGeo.upperArm, useSleeve ? sleeveMat : skinMat);
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    shoulder.add(elbow);

    const elbowCap = new THREE.Mesh(sharedGeo.elbowJoint, useSleeve ? sleeveMat : skinMat);
    elbow.add(elbowCap);

    const fore = new THREE.Mesh(sharedGeo.forearm, useSleeve ? sleeveMat : skinMat);
    fore.castShadow = true;
    elbow.add(fore);

    // Sculpted athletic hand (palm + slightly curved fingers)
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.31, 0.008);
    elbow.add(handGroup);

    const palm = new THREE.Mesh(sharedGeo.palm, skinMat);
    palm.position.y = -0.025;
    handGroup.add(palm);

    const fingers = new THREE.Mesh(sharedGeo.fingers, skinMat);
    fingers.position.set(0, -0.085, 0.012);
    fingers.rotation.x = 0.25;
    handGroup.add(fingers);

    return { shoulder, elbow };
  };

  // Helper for sculpted athletic leg (baggy basketball short-leg + quad + knee/sleeve + calf + crew sock + high-top sneaker!)
  const hasKneeSleeve = actor.isHero || seed % 2 === 1;
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.105, -0.06, 0);
    pelvis.add(hip);

    // Draped baggy short-leg moves with the hip!
    const shortLegMesh = new THREE.Mesh(sharedGeo.shortLeg, shortsMat);
    shortLegMesh.castShadow = true;
    hip.add(shortLegMesh);

    // Vertical athletic side stripe on the shorts
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.31, 0.03), trimMat);
    stripe.position.set(side * 0.092, -0.17, 0);
    hip.add(stripe);

    const thighMesh = new THREE.Mesh(sharedGeo.thigh, skinMat);
    thighMesh.castShadow = true;
    hip.add(thighMesh);

    const knee = new THREE.Group();
    knee.position.y = -0.46;
    hip.add(knee);

    const kneeCap = new THREE.Mesh(sharedGeo.kneeJoint, skinMat);
    knee.add(kneeCap);

    if (hasKneeSleeve && side === -1) {
      const kSleeve = new THREE.Mesh(sharedGeo.kneeSleeve, sleeveMat);
      knee.add(kSleeve);
    }

    const calfMesh = new THREE.Mesh(sharedGeo.calf, skinMat);
    calfMesh.castShadow = true;
    knee.add(calfMesh);

    const sockMesh = new THREE.Mesh(sharedGeo.crewSock, sockMat);
    knee.add(sockMesh);

    // Multi-part sculpted high-top basketball sneaker (grounded cleanly so sole sits at y = 0!)
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.455, 0.042);
    knee.add(shoeGroup);

    const upper = new THREE.Mesh(sharedGeo.shoeUpper, shoeUpperMat);
    upper.position.set(0, 0.015, 0);
    upper.castShadow = true;
    shoeGroup.add(upper);

    const midsole = new THREE.Mesh(sharedGeo.shoeMidsole, shoeMidsoleMat);
    midsole.position.set(0, -0.032, 0.004);
    midsole.castShadow = true;
    shoeGroup.add(midsole);

    const toe = new THREE.Mesh(sharedGeo.shoeToe, shoeUpperMat);
    toe.position.set(0, 0.0, 0.11);
    shoeGroup.add(toe);

    return { hip, knee };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    pelvis,
    torsoGroup,
    headGroup,
    headband,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    groundRing,
    ringMat,
    shadowDisc,
    currentYaw: Math.PI,
    styleKey: makeStyleKey(actor),
    skinned: null,
  };
}

export function makeStyleKey(actor: CourtActor): string {
  const mode = areSkinnedHumanAssetsReady() ? 'glb' : 'proc';
  return `${mode}|${actor.id}|${actor.jerseyColor}|${actor.accentColor}|${actor.number}|${actor.skinTone}|${actor.hairColor}|${actor.headbandColor ?? ''}`;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Smoothly animates the realistic 3D basketball athlete every frame
 * (driven by real 66-bone CC0 motion-capture clips once loaded!).
 */
export function updatePlayerRig3D(
  rig: PlayerRig3D,
  actor: CourtActor,
  time: number,
  isTargetHighlight: boolean,
  dt = 0.016,
): void {
  rig.root.position.set(actor.pos.x, 0, actor.pos.y);

  const jumpH = Math.max(0, actor.z);
  const shadowScale = Math.max(0.42, 1 - jumpH * 0.24);
  rig.shadowDisc.scale.set(shadowScale, shadowScale, 1);

  // Sleek Score! Hero / NBA 2K parquet indicator ring
  const ringPulse = 1 + Math.sin(time * (actor.isHero ? 5.0 : 3.8)) * 0.05;
  rig.groundRing.scale.set(
    isTargetHighlight ? ringPulse * 1.25 : ringPulse,
    isTargetHighlight ? ringPulse * 1.25 : ringPulse,
    1,
  );
  if (isTargetHighlight) {
    rig.ringMat.color.setHex(0x27c96d);
    rig.ringMat.opacity = 0.92;
  } else if (actor.isHero) {
    rig.ringMat.color.setHex(actor.hasBall ? 0xf59e0b : 0xe6b325);
    rig.ringMat.opacity = 0.8;
  } else if (actor.team === 'offense') {
    rig.ringMat.color.setHex(0x38d9a9);
    rig.ringMat.opacity = 0.45;
  } else {
    rig.ringMat.color.setHex(0xe54d42);
    rig.ringMat.opacity = 0.14;
  }

  // Smooth natural athletic facing toward hoop or movement direction
  const speed = Math.hypot(actor.vel.x, actor.vel.y);
  let targetYaw = Math.atan2(0 - actor.pos.x, 1.575 - actor.pos.y);
  if (actor.team === 'defense' && actor.pose !== 'jump_block') {
    targetYaw = Math.atan2(0 - actor.pos.x, 9.2 - actor.pos.y);
  } else if (speed > 0.7 && !actor.hasBall && actor.pose === 'run') {
    targetYaw = Math.atan2(actor.vel.x, actor.vel.y);
  }
  rig.currentYaw = lerpAngle(rig.currentYaw, targetYaw, 0.22);

  // If real 7,399-vertex SkinnedMesh human is active, run real mocap AnimationMixer!
  if (rig.skinned) {
    rig.skinned.model.rotation.y = rig.currentYaw;
    rig.skinned.model.position.y = jumpH;
    updateSkinnedPlayerAnimation(rig.skinned, actor, dt, speed);
    return;
  }

  rig.pelvis.rotation.y = rig.currentYaw;

  const isMoving = speed > 0.35 && jumpH < 0.05;
  const stride = isMoving ? Math.sin(time * (8.5 + speed * 1.4)) : 0;
  const crouch =
    actor.pose === 'defend'
      ? -0.14
      : actor.pose === 'dribble'
        ? -0.065 + Math.sin(time * 7.5) * 0.02
        : actor.pose === 'screen'
          ? -0.07
          : Math.sin(time * 2.5 + actor.number) * 0.008;

  rig.pelvis.position.y = 1.02 + jumpH + crouch;
  rig.torsoGroup.rotation.x = actor.pose === 'defend' ? 0.24 : actor.pose === 'dribble' ? 0.14 : isMoving ? 0.15 : 0.04;
  rig.headGroup.rotation.x = -rig.torsoGroup.rotation.x * 0.65;

  // Athletic leg kinematics
  if (jumpH > 0.12) {
    rig.leftHip.rotation.set(-0.34, 0, -0.04);
    rig.leftKnee.rotation.x = 0.54;
    rig.rightHip.rotation.set(-0.2, 0, 0.04);
    rig.rightKnee.rotation.x = 0.38;
  } else if (actor.pose === 'defend') {
    rig.leftHip.rotation.set(-0.36, 0, -0.2);
    rig.leftKnee.rotation.x = 0.66;
    rig.rightHip.rotation.set(-0.36, 0, 0.2);
    rig.rightKnee.rotation.x = 0.66;
  } else if (actor.pose === 'dribble' && !isMoving) {
    // Triple-threat / athletic dribble stance
    rig.leftHip.rotation.set(-0.22, 0, -0.09);
    rig.leftKnee.rotation.x = 0.38;
    rig.rightHip.rotation.set(-0.14, 0, 0.09);
    rig.rightKnee.rotation.x = 0.28;
  } else {
    rig.leftHip.rotation.set(stride * 0.62, 0, -0.03);
    rig.leftKnee.rotation.x = Math.max(0.08, -stride * 0.72 + 0.16);
    rig.rightHip.rotation.set(-stride * 0.62, 0, 0.03);
    rig.rightKnee.rotation.x = Math.max(0.08, stride * 0.72 + 0.16);
  }

  // Realistic basketball arm kinematics (+Z abducts right arm outward, -Z abducts left arm outward)
  if (actor.pose === 'shoot') {
    rig.rightShoulder.rotation.set(-2.52, 0, 0.12);
    rig.rightElbow.rotation.set(-0.32, 0, 0);
    rig.leftShoulder.rotation.set(-2.02, 0.18, -0.16);
    rig.leftElbow.rotation.set(-0.5, 0, 0);
  } else if (actor.pose === 'dunk') {
    rig.rightShoulder.rotation.set(-2.85, 0, 0.16);
    rig.rightElbow.rotation.set(-0.1, 0, 0);
    rig.leftShoulder.rotation.set(-2.65, 0, -0.18);
    rig.leftElbow.rotation.set(-0.22, 0, 0);
  } else if (actor.pose === 'pass') {
    rig.rightShoulder.rotation.set(-1.35, 0.1, 0.16);
    rig.rightElbow.rotation.set(-0.18, 0, 0);
    rig.leftShoulder.rotation.set(-1.35, -0.1, -0.16);
    rig.leftElbow.rotation.set(-0.18, 0, 0);
  } else if (actor.pose === 'dribble') {
    const bouncePush = Math.sin(time * 9.5);
    rig.rightShoulder.rotation.set(-0.55 + bouncePush * 0.22, 0, 0.24);
    rig.rightElbow.rotation.set(-0.75 - bouncePush * 0.25, 0, 0);
    rig.leftShoulder.rotation.set(-0.45, 0, -0.32);
    rig.leftElbow.rotation.set(-0.82, 0, 0);
  } else if (actor.pose === 'jump_block') {
    rig.rightShoulder.rotation.set(-2.95, 0, 0.12);
    rig.rightElbow.rotation.set(-0.08, 0, 0);
    rig.leftShoulder.rotation.set(-2.75, 0, -0.14);
    rig.leftElbow.rotation.set(-0.15, 0, 0);
  } else if (actor.pose === 'defend') {
    const sway = Math.sin(time * 5.2) * 0.1;
    rig.rightShoulder.rotation.set(-0.62, 0, 0.78 + sway);
    rig.rightElbow.rotation.set(-0.52, 0, 0);
    rig.leftShoulder.rotation.set(-0.62, 0, -0.78 - sway);
    rig.leftElbow.rotation.set(-0.52, 0, 0);
  } else if (actor.pose === 'celebrate') {
    const pump = Math.sin(time * 11) * 0.25;
    rig.rightShoulder.rotation.set(-2.6 + pump, 0, 0.36);
    rig.rightElbow.rotation.set(-0.4, 0, 0);
    rig.leftShoulder.rotation.set(-2.6 - pump, 0, -0.36);
    rig.leftElbow.rotation.set(-0.4, 0, 0);
  } else if (actor.pose === 'screen') {
    rig.rightShoulder.rotation.set(-0.75, -0.35, -0.36);
    rig.rightElbow.rotation.set(-1.1, 0, 0);
    rig.leftShoulder.rotation.set(-0.75, 0.35, 0.36);
    rig.leftElbow.rotation.set(-1.1, 0, 0);
  } else {
    rig.rightShoulder.rotation.set(-stride * 0.55 - 0.14, 0, 0.18);
    rig.rightElbow.rotation.set(-0.62, 0, 0);
    rig.leftShoulder.rotation.set(stride * 0.55 - 0.14, 0, -0.18);
    rig.leftElbow.rotation.set(-0.62, 0, 0);
  }
}
