import * as THREE from 'three';
import type { CourtActor } from '../types/game.ts';
import { getJerseyTexture } from './textures3d.ts';

/**
 * Procedural 3D articulated basketball player rig built in Three.js.
 * Sculpted athletic proportions (1.92m tall) with jersey dorsal texture,
 * shorts, sneakers, headband, real articulated shoulder/elbow/hip/knee pivots,
 * and Score! Hero glowing ground tactical ring!
 */
export interface PlayerRig3D {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Mesh;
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
  styleKey: string;
}

const sharedGeo = {
  torso: new THREE.CylinderGeometry(0.19, 0.155, 0.54, 14),
  shorts: new THREE.CylinderGeometry(0.165, 0.185, 0.28, 12),
  neck: new THREE.CylinderGeometry(0.055, 0.065, 0.09, 10),
  head: new THREE.SphereGeometry(0.125, 16, 14),
  hair: new THREE.SphereGeometry(0.131, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
  headband: new THREE.TorusGeometry(0.126, 0.017, 8, 20),
  upperArm: new THREE.CapsuleGeometry(0.048, 0.21, 6, 10),
  forearm: new THREE.CapsuleGeometry(0.041, 0.2, 6, 10),
  hand: new THREE.SphereGeometry(0.046, 10, 8),
  thigh: new THREE.CapsuleGeometry(0.068, 0.28, 6, 10),
  calf: new THREE.CapsuleGeometry(0.052, 0.27, 6, 10),
  shoe: new THREE.BoxGeometry(0.11, 0.08, 0.24),
  ring: new THREE.RingGeometry(0.46, 0.58, 32),
  shadow: new THREE.CircleGeometry(0.42, 24),
};

export function createPlayerRig3D(actor: CourtActor): PlayerRig3D {
  const root = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({
    color: actor.skinTone,
    roughness: 0.62,
    metalness: 0.04,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: actor.hairColor,
    roughness: 0.85,
  });
  const lastName = actor.name.split(' ').slice(-1)[0] || actor.name;
  const jerseyTex = getJerseyTexture(actor.jerseyColor, actor.accentColor, actor.number, lastName);
  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    roughness: 0.55,
    metalness: 0.05,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: actor.jerseyColor,
    roughness: 0.62,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: actor.isHero ? '#f5efe6' : actor.accentColor,
    roughness: 0.45,
    metalness: 0.1,
  });
  const headbandMat = new THREE.MeshStandardMaterial({
    color: actor.headbandColor || '#f5efe6',
    roughness: 0.7,
  });

  // Soft contact shadow directly on the parquet
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x05070c,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const shadowDisc = new THREE.Mesh(sharedGeo.shadow, shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.014;
  root.add(shadowDisc);

  // Score! Hero tactical ground ring
  const ringMat = new THREE.MeshBasicMaterial({
    color: actor.isHero ? 0xe6b325 : actor.team === 'offense' ? 0x38d9a9 : 0xe54d42,
    transparent: true,
    opacity: actor.isHero ? 0.9 : actor.team === 'offense' ? 0.68 : 0.25,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const groundRing = new THREE.Mesh(sharedGeo.ring, ringMat);
  groundRing.rotation.x = -Math.PI / 2;
  groundRing.position.y = 0.022;
  root.add(groundRing);

  // Articulated Pelvis root (height ~0.96m)
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.96;
  root.add(pelvis);

  // Shorts
  const shorts = new THREE.Mesh(sharedGeo.shorts, shortsMat);
  shorts.position.y = -0.02;
  shorts.castShadow = true;
  pelvis.add(shorts);

  // Torso (Jersey)
  const torso = new THREE.Mesh(sharedGeo.torso, jerseyMat);
  torso.position.y = 0.34;
  torso.castShadow = true;
  torso.receiveShadow = true;
  pelvis.add(torso);

  // Head + Neck + Hair + Headband
  const headGroup = new THREE.Group();
  headGroup.position.y = 0.66;
  pelvis.add(headGroup);

  const neck = new THREE.Mesh(sharedGeo.neck, skinMat);
  neck.position.y = -0.01;
  headGroup.add(neck);

  const head = new THREE.Mesh(sharedGeo.head, skinMat);
  head.position.y = 0.11;
  head.castShadow = true;
  headGroup.add(head);

  const hair = new THREE.Mesh(sharedGeo.hair, hairMat);
  hair.position.y = 0.12;
  headGroup.add(hair);

  const headband = new THREE.Mesh(sharedGeo.headband, headbandMat);
  headband.rotation.x = Math.PI / 2;
  headband.position.y = 0.155;
  headband.visible = Boolean(actor.headbandColor);
  headGroup.add(headband);

  // Helper for articulated arm
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.24, 0.56, 0);
    pelvis.add(shoulder);

    const upper = new THREE.Mesh(sharedGeo.upperArm, skinMat);
    upper.position.y = -0.14;
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    shoulder.add(elbow);

    const fore = new THREE.Mesh(sharedGeo.forearm, skinMat);
    fore.position.y = -0.13;
    fore.castShadow = true;
    elbow.add(fore);

    const hand = new THREE.Mesh(sharedGeo.hand, skinMat);
    hand.position.y = -0.26;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  // Helper for articulated leg
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.11, -0.08, 0);
    pelvis.add(hip);

    const thigh = new THREE.Mesh(sharedGeo.thigh, skinMat);
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.41;
    hip.add(knee);

    const calf = new THREE.Mesh(sharedGeo.calf, skinMat);
    calf.position.y = -0.2;
    calf.castShadow = true;
    knee.add(calf);

    const shoe = new THREE.Mesh(sharedGeo.shoe, shoeMat);
    shoe.position.set(0, -0.43, 0.045);
    shoe.castShadow = true;
    knee.add(shoe);

    return { hip, knee };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    pelvis,
    torso,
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
    styleKey: makeStyleKey(actor),
  };
}

export function makeStyleKey(actor: CourtActor): string {
  return `${actor.id}|${actor.jerseyColor}|${actor.accentColor}|${actor.number}|${actor.skinTone}|${actor.hairColor}|${actor.headbandColor ?? ''}`;
}

/**
 * Animates the 3D articulated basketball player rig every frame based on
 * physical velocity, pose (dribble, run, pass, shoot, dunk, defend, jump_block, celebrate, screen),
 * and facing toward the hoop or movement direction!
 */
export function updatePlayerRig3D(
  rig: PlayerRig3D,
  actor: CourtActor,
  time: number,
  isTargetHighlight: boolean,
): void {
  // Logical (x, y, z) -> Three.js (x, z, y)
  rig.root.position.set(actor.pos.x, 0, actor.pos.y);

  // Smooth ground shadow shrinks slightly as player jumps
  const jumpH = Math.max(0, actor.z);
  const shadowScale = Math.max(0.45, 1 - jumpH * 0.25);
  rig.shadowDisc.scale.set(shadowScale, shadowScale, 1);

  // Ground ring pulse (Score! Hero signature highlight!)
  const ringPulse = 1 + Math.sin(time * (actor.isHero ? 5.5 : 4.2)) * 0.07;
  rig.groundRing.scale.set(
    isTargetHighlight ? ringPulse * 1.25 : ringPulse,
    isTargetHighlight ? ringPulse * 1.25 : ringPulse,
    1,
  );
  if (isTargetHighlight) {
    rig.ringMat.color.setHex(0x27c96d);
    rig.ringMat.opacity = 0.95;
  } else if (actor.isHero) {
    rig.ringMat.color.setHex(actor.hasBall ? 0xe85d22 : 0xe6b325);
    rig.ringMat.opacity = 0.9;
  } else if (actor.team === 'offense') {
    rig.ringMat.color.setHex(0x38d9a9);
    rig.ringMat.opacity = 0.65;
  } else {
    rig.ringMat.color.setHex(0xe54d42);
    rig.ringMat.opacity = 0.24;
  }

  // Face toward hoop (0, 1.575) when shooting/dribbling/defending, or movement direction when sprinting
  const speed = Math.hypot(actor.vel.x, actor.vel.y);
  let targetYaw = Math.atan2(0 - actor.pos.x, 1.575 - actor.pos.y);
  if (actor.team === 'defense' && actor.pose !== 'jump_block') {
    // Defenders face slightly back toward the perimeter/offense
    targetYaw = Math.atan2(0 - actor.pos.x, 9.5 - actor.pos.y);
  } else if (speed > 0.7 && !actor.hasBall && actor.pose === 'run') {
    targetYaw = Math.atan2(actor.vel.x, actor.vel.y);
  }
  rig.pelvis.rotation.y = targetYaw;

  // Athletic crouch & stride phase
  const isMoving = speed > 0.35 && jumpH < 0.05;
  const stride = isMoving ? Math.sin(time * (8.5 + speed * 1.4)) : 0;
  const crouch =
    actor.pose === 'defend'
      ? -0.14
      : actor.pose === 'dribble'
        ? -0.07 + Math.sin(time * 7.5) * 0.025
        : actor.pose === 'screen'
          ? -0.08
          : 0;

  rig.pelvis.position.y = 0.96 + jumpH + crouch;
  rig.torso.rotation.x = actor.pose === 'defend' ? 0.22 : isMoving ? 0.14 : 0.05;

  // Legs
  if (jumpH > 0.12) {
    // Airborne athletic tuck
    rig.leftHip.rotation.x = -0.35;
    rig.leftKnee.rotation.x = 0.55;
    rig.rightHip.rotation.x = -0.22;
    rig.rightKnee.rotation.x = 0.4;
  } else if (actor.pose === 'defend') {
    // Wide defensive stance
    rig.leftHip.rotation.set(-0.35, 0, -0.22);
    rig.leftKnee.rotation.x = 0.62;
    rig.rightHip.rotation.set(-0.35, 0, 0.22);
    rig.rightKnee.rotation.x = 0.62;
  } else {
    rig.leftHip.rotation.set(stride * 0.65, 0, 0);
    rig.leftKnee.rotation.x = Math.max(0.06, -stride * 0.75 + 0.15);
    rig.rightHip.rotation.set(-stride * 0.65, 0, 0);
    rig.rightKnee.rotation.x = Math.max(0.06, stride * 0.75 + 0.15);
  }

  // Arms by Basketball Pose (Note: +Z abducts right arm outward; -Z abducts left arm outward!)
  if (actor.pose === 'shoot') {
    // Classic high jump-shot form + goose-neck follow-through
    rig.rightShoulder.rotation.set(-2.55, 0, 0.12);
    rig.rightElbow.rotation.set(-0.32, 0, 0);
    rig.leftShoulder.rotation.set(-2.05, 0.18, -0.18);
    rig.leftElbow.rotation.set(-0.5, 0, 0);
  } else if (actor.pose === 'dunk') {
    // Explosive tomahawk / two-hand slam reach
    rig.rightShoulder.rotation.set(-2.85, 0, 0.16);
    rig.rightElbow.rotation.set(-0.12, 0, 0);
    rig.leftShoulder.rotation.set(-2.65, 0, -0.18);
    rig.leftElbow.rotation.set(-0.22, 0, 0);
  } else if (actor.pose === 'pass') {
    // Extended chest/bounce pass follow-through
    rig.rightShoulder.rotation.set(-1.35, 0.1, 0.16);
    rig.rightElbow.rotation.set(-0.18, 0, 0);
    rig.leftShoulder.rotation.set(-1.35, -0.1, -0.16);
    rig.leftElbow.rotation.set(-0.18, 0, 0);
  } else if (actor.pose === 'dribble') {
    const bouncePush = Math.sin(time * 9.5);
    rig.rightShoulder.rotation.set(-0.55 + bouncePush * 0.22, 0, 0.24);
    rig.rightElbow.rotation.set(-0.75 - bouncePush * 0.25, 0, 0);
    rig.leftShoulder.rotation.set(-0.45, 0, -0.34);
    rig.leftElbow.rotation.set(-0.82, 0, 0);
  } else if (actor.pose === 'jump_block') {
    // Full vertical shot contest!
    rig.rightShoulder.rotation.set(-2.95, 0, 0.12);
    rig.rightElbow.rotation.set(-0.08, 0, 0);
    rig.leftShoulder.rotation.set(-2.75, 0, -0.14);
    rig.leftElbow.rotation.set(-0.15, 0, 0);
  } else if (actor.pose === 'defend') {
    // Authentic wide basketball defensive stance with active hands
    const sway = Math.sin(time * 5.2) * 0.12;
    rig.rightShoulder.rotation.set(-0.65, 0, 0.82 + sway);
    rig.rightElbow.rotation.set(-0.55, 0, 0);
    rig.leftShoulder.rotation.set(-0.65, 0, -0.82 - sway);
    rig.leftElbow.rotation.set(-0.55, 0, 0);
  } else if (actor.pose === 'celebrate') {
    const pump = Math.sin(time * 11) * 0.25;
    rig.rightShoulder.rotation.set(-2.6 + pump, 0, 0.38);
    rig.rightElbow.rotation.set(-0.4, 0, 0);
    rig.leftShoulder.rotation.set(-2.6 - pump, 0, -0.38);
    rig.leftElbow.rotation.set(-0.4, 0, 0);
  } else if (actor.pose === 'screen') {
    // Solid pick-and-roll screen stance
    rig.rightShoulder.rotation.set(-0.75, -0.35, -0.38);
    rig.rightElbow.rotation.set(-1.1, 0, 0);
    rig.leftShoulder.rotation.set(-0.75, 0.35, 0.38);
    rig.leftElbow.rotation.set(-1.1, 0, 0);
  } else {
    // Natural running / ready arms
    rig.rightShoulder.rotation.set(-stride * 0.55 - 0.15, 0, 0.18);
    rig.rightElbow.rotation.set(-0.65, 0, 0);
    rig.leftShoulder.rotation.set(stride * 0.55 - 0.15, 0, -0.18);
    rig.leftElbow.rotation.set(-0.65, 0, 0);
  }
}
