import * as THREE from 'three';
import { createWovenNetTexture } from './textures3d.ts';

/**
 * Extends the 3D basketball court into a full 28m x 15m regulation arena (backcourt + second hoop + center court logo)
 * so Broadcast, Courtside, and Behind-the-Backboard Replay cameras see an authentic 360-degree stadium!
 */
export function buildBackcourtFullArena3D(
  scene: THREE.Scene,
  opts: {
    homeColor: string;
    awayColor: string;
    homeShort: string;
    isGym: boolean;
    isStreetball: boolean;
  },
): THREE.Group {
  const group = new THREE.Group();

  // 1. Backcourt Hardwood Extension (z = 16.5 -> 29.5, seamlessly continuing the primary court!)
  const backFloorCanvas = document.createElement('canvas');
  backFloorCanvas.width = 512;
  backFloorCanvas.height = 512;
  const ctx = backFloorCanvas.getContext('2d')!;

  if (opts.isStreetball) {
    // Urban concrete streetball court painted in bold charcoal + team accent key
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect((i * 73) % 512, (i * 119) % 512, 16, 12);
    }
  } else {
    // Warm varnished maple hardwood strips matching primary half-court
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, opts.isGym ? '#c79b63' : '#d2a66d');
    grad.addColorStop(1, opts.isGym ? '#b58850' : '#c09257');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 48; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,244,220,0.06)' : 'rgba(85,48,14,0.05)';
      ctx.fillRect(0, i * 11, 512, 5);
    }
  }

  // Painted backcourt key + 3-point arc + center circle emblem
  ctx.strokeStyle = 'rgba(255,255,255,0.88)';
  ctx.lineWidth = 4;
  // Outer sidelines & south baseline
  ctx.strokeRect(36, 0, 440, 468);
  // Painted key on south end
  ctx.fillStyle = opts.homeColor;
  ctx.globalAlpha = 0.84;
  ctx.fillRect(190, 290, 132, 178);
  ctx.globalAlpha = 1;
  ctx.strokeRect(190, 290, 132, 178);

  // Free throw circle
  ctx.beginPath();
  ctx.arc(256, 290, 52, 0, Math.PI * 2);
  ctx.stroke();

  // South 3-point arc
  ctx.beginPath();
  ctx.arc(256, 422, 188, Math.PI * 1.12, Math.PI * 1.88);
  ctx.stroke();

  // Half-court center circle accent at top edge (z = 14..16.5)
  ctx.fillStyle = opts.homeColor;
  ctx.globalAlpha = 0.28;
  ctx.beginPath();
  ctx.arc(256, 0, 62, 0, Math.PI);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(256, 0, 62, 0, Math.PI);
  ctx.stroke();

  const backTex = new THREE.CanvasTexture(backFloorCanvas);
  backTex.colorSpace = THREE.SRGBColorSpace;
  backTex.anisotropy = 4;

  const backFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(19, 13.5),
    new THREE.MeshPhysicalMaterial({
      map: backTex,
      roughness: opts.isStreetball ? 0.78 : 0.36,
      metalness: 0.02,
      clearcoat: opts.isStreetball ? 0.05 : 0.78,
      clearcoatRoughness: 0.16,
    }),
  );
  backFloor.rotation.x = -Math.PI / 2;
  backFloor.position.set(0, -0.001, 23.25);
  backFloor.receiveShadow = true;
  group.add(backFloor);

  // 2. Opposite (South) Regulation Basketball Hoop at z = 26.425 (facing north toward center court!)
  const southHoop = new THREE.Group();
  southHoop.position.set(0, 0, 28.0);
  southHoop.rotation.y = Math.PI;

  const padMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.homeColor).multiplyScalar(0.82),
    roughness: 0.55,
  });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.35, metalness: 0.75 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.28, metalness: 0.72 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xeef6ff,
    transparent: true,
    opacity: 0.32,
    roughness: 0.06,
    metalness: 0.05,
  });

  // Base stanchion & padded column
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.12, 2.25, 1.45), padMat);
  base.position.set(0, 1.125, -0.45);
  southHoop.add(base);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 1.85), metalMat);
  arm.position.set(0, 3.2, 0.42);
  southHoop.add(arm);

  const backboard = new THREE.Mesh(new THREE.BoxGeometry(1.83, 1.07, 0.045), glassMat);
  backboard.position.set(0, 3.36, 1.24);
  southHoop.add(backboard);

  // Backboard aluminum frame
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.3, metalness: 0.75 });
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.05, 0.06), frameMat);
  topBar.position.set(0, 3.9, 1.24);
  southHoop.add(topBar);
  const botBar = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.05, 0.06), frameMat);
  botBar.position.set(0, 2.82, 1.24);
  southHoop.add(botBar);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.228, 0.014, 10, 28), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 3.05, 1.575);
  southHoop.add(rim);

  const netTex = createWovenNetTexture();
  const net = new THREE.Mesh(
    new THREE.CylinderGeometry(0.225, 0.135, 0.42, 14, 4, true),
    new THREE.MeshStandardMaterial({
      map: netTex,
      alphaMap: netTex,
      transparent: true,
      alphaTest: 0.14,
      roughness: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  net.position.set(0, 2.84, 1.575);
  southHoop.add(net);

  group.add(southHoop);
  scene.add(group);
  return group;
}
