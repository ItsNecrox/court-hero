import * as THREE from 'three';

interface FlashSlot {
  idx: number;
  x: number;
  y: number;
  z: number;
  life: number;
  maxLife: number;
}

/**
 * Adds photorealistic stadium crowd energy WITHOUT boxy primitive characters:
 * 1. Dynamic camera flashes sparkling across the stands during dunks, threes & clutch moments
 * 2. Animated team-color rally towels waving along the lower bowl during high crowd excitement & derbies
 * 3. Optional golden-hour sunset dome & chain-link fence for outdoor Streetball 3v3 courts!
 */
export class StadiumAtmosphereFX {
  private readonly group = new THREE.Group();
  private readonly flashGeo: THREE.BufferGeometry;
  private readonly flashPositions: Float32Array;
  private readonly flashMat: THREE.PointsMaterial;
  private readonly flashes: FlashSlot[] = [];
  private readonly towelMesh: THREE.InstancedMesh | null = null;
  private readonly towelAnchors: Array<{ x: number; y: number; z: number; rotY: number; phase: number }> = [];
  private readonly dummy = new THREE.Object3D();
  private flashSpawnTimer = 0;

  constructor(
    scene: THREE.Scene,
    opts: { homeColor: string; awayColor: string; isDerby: boolean; isStreetball: boolean; isGym: boolean },
  ) {
    // 1. Camera Flashes in the Stands (48 sparkling flashes triggered on big moments!)
    const maxFlashes = 48;
    this.flashPositions = new Float32Array(maxFlashes * 3);
    for (let i = 0; i < maxFlashes; i++) {
      this.flashPositions[i * 3] = 0;
      this.flashPositions[i * 3 + 1] = -99;
      this.flashPositions[i * 3 + 2] = 0;
      this.flashes.push({ idx: i, x: 0, y: -99, z: 0, life: 0, maxLife: 0.14 });
    }
    this.flashGeo = new THREE.BufferGeometry();
    this.flashGeo.setAttribute('position', new THREE.BufferAttribute(this.flashPositions, 3));
    this.flashMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.42,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flashPoints = new THREE.Points(this.flashGeo, this.flashMat);
    flashPoints.frustumCulled = false;
    this.group.add(flashPoints);

    // 2. Playoff / Derby Rally Towels along the stands (subtle cloth strips waving in excitement!)
    if (!opts.isStreetball && !opts.isGym) {
      const towelGeo = new THREE.PlaneGeometry(0.28, 0.36);
      const towelMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(opts.homeColor).lerp(new THREE.Color('#ffffff'), 0.25),
        emissive: new THREE.Color(opts.homeColor),
        emissiveIntensity: 0.18,
        roughness: 0.72,
        side: THREE.DoubleSide,
      });

      const anchors: Array<{ x: number; y: number; z: number; rotY: number; phase: number }> = [];
      // North stands behind hoop
      for (let i = 0; i < 24; i++) {
        const x = -11.5 + i * 1.0 + (Math.sin(i * 3.1) * 0.22);
        const row = i % 3;
        anchors.push({
          x,
          y: 2.35 + row * 1.15,
          z: -3.4 - row * 1.35,
          rotY: 0,
          phase: i * 0.73,
        });
      }
      // Left & right sideline stands
      for (const side of [-1, 1] as const) {
        for (let i = 0; i < 12; i++) {
          const z = 1.2 + i * 1.25;
          const row = i % 2;
          anchors.push({
            x: side * (11.2 + row * 1.35),
            y: 2.4 + row * 1.15,
            z,
            rotY: side === -1 ? Math.PI / 2 : -Math.PI / 2,
            phase: i * 0.91 + side,
          });
        }
      }
      this.towelAnchors = anchors;
      this.towelMesh = new THREE.InstancedMesh(towelGeo, towelMat, anchors.length);
      this.towelMesh.frustumCulled = false;
      this.group.add(this.towelMesh);
    }

    // 3. Streetball 3v3 Outdoor Sunset Skybox, Chain-Link Urban Fences & Street Floodlight Poles!
    if (opts.isStreetball) {
      this.buildStreetballEnvironment(opts.homeColor);
    }

    scene.add(this.group);
  }

  private buildStreetballEnvironment(accentHex: string): void {
    // Warm golden-hour sunset sky dome
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 512;
    skyCanvas.height = 256;
    const ctx = skyCanvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#172554');
    grad.addColorStop(0.35, '#4c1d95');
    grad.addColorStop(0.62, '#c2410c');
    grad.addColorStop(0.84, '#f59e0b');
    grad.addColorStop(1.0, '#fde68a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    // Glowing setting sun on the horizon
    const sunGrad = ctx.createRadialGradient(256, 198, 6, 256, 198, 68);
    sunGrad.addColorStop(0, 'rgba(255,250,220,0.98)');
    sunGrad.addColorStop(0.35, 'rgba(251,146,60,0.72)');
    sunGrad.addColorStop(1, 'rgba(251,146,60,0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, 512, 256);

    // Urban skyline silhouette
    ctx.fillStyle = 'rgba(15, 18, 30, 0.72)';
    for (let i = 0; i < 34; i++) {
      const bw = 10 + ((i * 19) % 22);
      const bh = 18 + ((i * 37) % 48);
      ctx.fillRect(i * 15, 256 - bh, bw, bh);
    }

    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(52, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
    );
    this.group.add(skyDome);

    // Chain-link metal urban park fence around the court
    const fenceCanvas = document.createElement('canvas');
    fenceCanvas.width = 128;
    fenceCanvas.height = 128;
    const fctx = fenceCanvas.getContext('2d')!;
    fctx.clearRect(0, 0, 128, 128);
    fctx.strokeStyle = 'rgba(210, 220, 232, 0.78)';
    fctx.lineWidth = 3;
    for (let i = -128; i < 256; i += 22) {
      fctx.beginPath();
      fctx.moveTo(i, 0);
      fctx.lineTo(i + 128, 128);
      fctx.stroke();
      fctx.beginPath();
      fctx.moveTo(i + 128, 0);
      fctx.lineTo(i, 128);
      fctx.stroke();
    }
    const fenceTex = new THREE.CanvasTexture(fenceCanvas);
    fenceTex.wrapS = THREE.RepeatWrapping;
    fenceTex.wrapT = THREE.RepeatWrapping;
    fenceTex.repeat.set(16, 3);

    const fenceMat = new THREE.MeshStandardMaterial({
      map: fenceTex,
      alphaMap: fenceTex,
      transparent: true,
      alphaTest: 0.12,
      roughness: 0.45,
      metalness: 0.7,
      side: THREE.DoubleSide,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.8 });

    const backFence = new THREE.Mesh(new THREE.PlaneGeometry(24, 4.2), fenceMat);
    backFence.position.set(0, 2.1, -2.1);
    this.group.add(backFence);

    for (const side of [-1, 1] as const) {
      const sideFence = new THREE.Mesh(new THREE.PlaneGeometry(30, 4.2), fenceMat);
      sideFence.position.set(side * 9.8, 2.1, 13.0);
      sideFence.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
      this.group.add(sideFence);

      // Urban streetlamp floodlight towers
      for (const pz of [1.5, 13.5, 25.0]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 9.2, 8), poleMat);
        pole.position.set(side * 10.2, 4.6, pz);
        this.group.add(pole);

        const lampHead = new THREE.Mesh(
          new THREE.BoxGeometry(0.75, 0.22, 0.42),
          new THREE.MeshBasicMaterial({ color: 0xfff3d6 }),
        );
        lampHead.position.set(side * 9.6, 9.1, pz);
        this.group.add(lampHead);
      }
    }

    // Street mural banner on the baseline fence
    const muralMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex),
      roughness: 0.85,
    });
    const mural = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 1.3), muralMat);
    mural.position.set(0, 0.72, -2.02);
    this.group.add(mural);
  }

  public burstFlashes(count = 16): void {
    let spawned = 0;
    for (const f of this.flashes) {
      if (f.life > 0 || spawned >= count) continue;
      this.spawnFlash(f);
      spawned++;
    }
  }

  private spawnFlash(f: FlashSlot): void {
    const zone = Math.random();
    if (zone < 0.56) {
      // North stands behind hoop
      f.x = (Math.random() * 2 - 1) * 14.5;
      f.y = 2.0 + Math.random() * 6.8;
      f.z = -3.0 - Math.random() * 7.2;
    } else {
      // Left or right stands
      const side = Math.random() < 0.5 ? -1 : 1;
      f.x = side * (10.8 + Math.random() * 6.2);
      f.y = 2.2 + Math.random() * 6.4;
      f.z = -1.0 + Math.random() * 18.0;
    }
    f.maxLife = 0.08 + Math.random() * 0.12;
    f.life = f.maxLife;
  }

  public update(dt: number, time: number, crowdExcitement: number, isDerby: boolean): void {
    // 1. Update camera flashes (more frequent during high excitement & clutch moments!)
    const flashRate = 0.55 - Math.min(0.45, crowdExcitement * 0.42);
    this.flashSpawnTimer += dt;
    if (this.flashSpawnTimer >= flashRate) {
      this.flashSpawnTimer = 0;
      const free = this.flashes.find((f) => f.life <= 0);
      if (free) this.spawnFlash(free);
    }

    let dirty = false;
    for (const f of this.flashes) {
      if (f.life > 0) {
        f.life -= dt;
        const i3 = f.idx * 3;
        if (f.life <= 0) {
          this.flashPositions[i3 + 1] = -99;
        } else {
          this.flashPositions[i3] = f.x;
          this.flashPositions[i3 + 1] = f.y;
          this.flashPositions[i3 + 2] = f.z;
        }
        dirty = true;
      }
    }
    if (dirty) {
      (this.flashGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }

    // 2. Animate Playoff/Derby rally towels waving vigorously when excitement is high!
    if (this.towelMesh) {
      const active = crowdExcitement > 0.48 || isDerby;
      this.towelMesh.visible = active;
      if (active) {
        const waveAmp = 0.35 + crowdExcitement * 0.85;
        const waveSpeed = 6.0 + crowdExcitement * 6.5;
        for (let i = 0; i < this.towelAnchors.length; i++) {
          const a = this.towelAnchors[i];
          const s = Math.sin(time * waveSpeed + a.phase);
          const c = Math.cos(time * waveSpeed * 0.8 + a.phase);
          this.dummy.position.set(a.x, a.y + Math.abs(s) * 0.24 * waveAmp, a.z);
          this.dummy.rotation.set(c * 0.45 * waveAmp, a.rotY, s * 0.65 * waveAmp);
          const sc = 0.72 + crowdExcitement * 0.42;
          this.dummy.scale.set(sc, sc, 1);
          this.dummy.updateMatrix();
          this.towelMesh.setMatrixAt(i, this.dummy.matrix);
        }
        this.towelMesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    this.flashGeo.dispose();
    this.flashMat.dispose();
    if (this.towelMesh) {
      this.towelMesh.geometry.dispose();
      (this.towelMesh.material as THREE.Material).dispose();
    }
  }
}
