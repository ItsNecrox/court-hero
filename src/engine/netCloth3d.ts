import * as THREE from 'three';

interface NetParticle {
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  pinned: boolean;
}

interface NetConstraint {
  a: number;
  b: number;
  rest: number;
  stiffness: number;
}

/**
 * Real-time 3D Verlet/XPBD Cloth Simulation for the basketball nylon net.
 * 14 radial columns x 6 vertical rings = 84 interconnected cord nodes pinned to the rim hooks.
 * Collides physically with the 3D basketball sphere so clean swishes produce an authentic
 * upward "swish whip" and rim bounces ripple realistically through the braided diamond cord!
 */
export class VerletBasketballNet3D {
  public readonly mesh: THREE.Mesh;
  private readonly cols = 14;
  private readonly rows = 6;
  private readonly particles: NetParticle[] = [];
  private readonly constraints: NetConstraint[] = [];
  private readonly geometry: THREE.BufferGeometry;
  private readonly positions: Float32Array;
  private readonly topRadius = 0.225;
  private readonly bottomRadius = 0.132;
  private readonly netHeight = 0.44;
  private readonly rimLocalCenter = new THREE.Vector3(0, 0, 0.315);
  private lastWaveImpulse = 0;

  constructor(netTexture: THREE.CanvasTexture) {
    // 1. Create cylindrical particle grid hanging below rimLocalCenter (y=0 -> y=-netHeight)
    for (let r = 0; r < this.rows; r++) {
      const v = r / (this.rows - 1);
      // Slight graceful hourglass taper like authentic NBA heavy-duty 12-loop nylon nets
      const taper = Math.pow(v, 0.85);
      const radius = THREE.MathUtils.lerp(this.topRadius, this.bottomRadius, taper);
      const y = -v * this.netHeight;

      for (let c = 0; c < this.cols; c++) {
        const theta = (c / this.cols) * Math.PI * 2;
        const x = this.rimLocalCenter.x + Math.cos(theta) * radius;
        const z = this.rimLocalCenter.z + Math.sin(theta) * radius;
        this.particles.push({
          x,
          y,
          z,
          px: x,
          py: y,
          pz: z,
          pinned: r === 0,
        });
      }
    }

    const idx = (r: number, c: number) => r * this.cols + ((c + this.cols) % this.cols);
    const addConstraint = (a: number, b: number, stiffness = 0.92) => {
      const pa = this.particles[a];
      const pb = this.particles[b];
      const rest = Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z);
      this.constraints.push({ a, b, rest, stiffness });
    };

    // 2. Structural (vertical + ring) + diagonal shear constraints (diamond nylon weave!)
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        // Horizontal ring cord
        addConstraint(idx(r, c), idx(r, c + 1), r === this.rows - 1 ? 0.78 : 0.88);
        if (r < this.rows - 1) {
          // Vertical cord
          addConstraint(idx(r, c), idx(r + 1, c), 0.96);
          // Diamond diagonals
          addConstraint(idx(r, c), idx(r + 1, c + 1), 0.72);
          addConstraint(idx(r, c + 1), idx(r + 1, c), 0.72);
        }
      }
    }

    // 3. Build BufferGeometry with (cols + 1) columns to wrap UVs cleanly without seam tearing
    const vertCols = this.cols + 1;
    const vertCount = this.rows * vertCols;
    this.positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let r = 0; r < this.rows; r++) {
      const v = r / (this.rows - 1);
      for (let c = 0; c < vertCols; c++) {
        const vi = r * vertCols + c;
        uvs[vi * 2] = c / this.cols;
        uvs[vi * 2 + 1] = 1 - v;
      }
    }
    for (let r = 0; r < this.rows - 1; r++) {
      for (let c = 0; c < this.cols; c++) {
        const a = r * vertCols + c;
        const b = r * vertCols + c + 1;
        const d = (r + 1) * vertCols + c;
        const e = (r + 1) * vertCols + c + 1;
        indices.push(a, d, b, b, d, e);
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);
    this.syncGeometry();

    const mat = new THREE.MeshStandardMaterial({
      map: netTexture,
      alphaMap: netTexture,
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0.04,
      transparent: true,
      alphaTest: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(this.geometry, mat);
    this.mesh.frustumCulled = false;
  }

  /**
   * Steps the Verlet cloth physics and collides every net node against the ball position
   * expressed in the rimPivotGroup's local coordinate frame!
   */
  public step(
    dt: number,
    ballLocalPos: THREE.Vector3,
    ballVel: THREE.Vector3,
    netWave: number,
    rimRattle: number,
  ): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.032);
    const dtSq = safeDt * safeDt;
    const gravity = -9.81;
    const damping = 0.965;

    // Trigger authentic upward/outward "swish whip" impulse when netWave spikes!
    const waveDelta = Math.abs(netWave) - this.lastWaveImpulse;
    this.lastWaveImpulse = Math.abs(netWave);
    const swishWhip = waveDelta > 0.12 ? Math.min(0.055, waveDelta * 0.065) : 0;

    // 1. Verlet integration
    for (let r = 0; r < this.rows; r++) {
      const rowNorm = r / (this.rows - 1);
      for (let c = 0; c < this.cols; c++) {
        const p = this.particles[r * this.cols + c];
        if (p.pinned) continue;

        const vx = (p.x - p.px) * damping;
        const vy = (p.y - p.py) * damping;
        const vz = (p.z - p.pz) * damping;

        p.px = p.x;
        p.py = p.y;
        p.pz = p.z;

        // Subtle rim rattle transfer + swish whip lift on lower rings
        let extraX = 0;
        let extraY = 0;
        let extraZ = 0;
        if (swishWhip > 0 && r >= 2) {
          const dx = p.x - this.rimLocalCenter.x;
          const dz = p.z - this.rimLocalCenter.z;
          const len = Math.max(0.04, Math.hypot(dx, dz));
          extraX += (dx / len) * swishWhip * rowNorm * 1.4;
          extraZ += (dz / len) * swishWhip * rowNorm * 1.4;
          extraY += swishWhip * (0.8 + rowNorm * 1.35);
        }
        if (rimRattle > 0.05) {
          const shake = Math.sin(performance.now() * 0.045 + c * 1.7) * rimRattle * 0.004 * rowNorm;
          extraX += shake;
          extraZ += shake * 0.8;
        }

        p.x += vx + extraX;
        p.y += vy + gravity * dtSq + extraY;
        p.z += vz + extraZ;
      }
    }

    // 2. Real-time Ball Sphere <-> Net Particle collision!
    const ballRadius = 0.145; // slightly padded for visual cord thickness
    const ballDistToCenter = Math.hypot(
      ballLocalPos.x - this.rimLocalCenter.x,
      ballLocalPos.y + this.netHeight * 0.5,
      ballLocalPos.z - this.rimLocalCenter.z,
    );
    const ballNearNet = ballDistToCenter < 0.72;

    // 3. Relax constraints (4 iterations gives crisp, non-stretchy nylon cords)
    const iterations = 4;
    for (let iter = 0; iter < iterations; iter++) {
      for (let i = 0; i < this.constraints.length; i++) {
        const c = this.constraints[i];
        const a = this.particles[c.a];
        const b = this.particles[c.b];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dy, dz) || 1e-5;
        const diff = ((dist - c.rest) / dist) * c.stiffness;

        if (a.pinned && b.pinned) continue;
        if (a.pinned) {
          b.x -= dx * diff;
          b.y -= dy * diff;
          b.z -= dz * diff;
        } else if (b.pinned) {
          a.x += dx * diff;
          a.y += dy * diff;
          a.z += dz * diff;
        } else {
          const half = diff * 0.5;
          a.x += dx * half;
          a.y += dy * half;
          a.z += dz * half;
          b.x -= dx * half;
          b.y -= dy * half;
          b.z -= dz * half;
        }
      }

      if (ballNearNet) {
        for (let i = this.cols; i < this.particles.length; i++) {
          const p = this.particles[i];
          const dx = p.x - ballLocalPos.x;
          const dy = p.y - ballLocalPos.y;
          const dz = p.z - ballLocalPos.z;
          const d = Math.hypot(dx, dy, dz);
          if (d < ballRadius && d > 1e-4) {
            const push = (ballRadius - d) / d;
            p.x += dx * push + ballVel.x * safeDt * 0.12;
            p.y += dy * push + ballVel.y * safeDt * 0.10;
            p.z += dz * push + ballVel.z * safeDt * 0.12;
          }
        }
      }
    }

    this.syncGeometry();
  }

  public reset(): void {
    for (let r = 0; r < this.rows; r++) {
      const v = r / (this.rows - 1);
      const radius = THREE.MathUtils.lerp(this.topRadius, this.bottomRadius, Math.pow(v, 0.85));
      const y = -v * this.netHeight;
      for (let c = 0; c < this.cols; c++) {
        const theta = (c / this.cols) * Math.PI * 2;
        const p = this.particles[r * this.cols + c];
        p.x = p.px = this.rimLocalCenter.x + Math.cos(theta) * radius;
        p.y = p.py = y;
        p.z = p.pz = this.rimLocalCenter.z + Math.sin(theta) * radius;
      }
    }
    this.syncGeometry();
  }

  private syncGeometry(): void {
    const vertCols = this.cols + 1;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < vertCols; c++) {
        const p = this.particles[r * this.cols + (c % this.cols)];
        const vi = (r * vertCols + c) * 3;
        this.positions[vi] = p.x;
        this.positions[vi + 1] = p.y;
        this.positions[vi + 2] = p.z;
      }
    }
    const attr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  public dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
