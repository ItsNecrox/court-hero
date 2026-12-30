import * as THREE from 'three';
import type { ArenaStyle } from '../types/game.ts';
import hardwoodMapleUrl from '../assets/textures/hardwood_maple.jpg';
import arenaCrowdUrl from '../assets/textures/arena_crowd.jpg';
import gymBleachersUrl from '../assets/textures/gym_bleachers.jpg';
import basketballLeatherUrl from '../assets/textures/basketball_leather.jpg';

/**
 * Photorealistic PBR Texture Engine for Court Hero 3D:
 * - Real photographic varnished maple hardwood composited at 2048x2048 with court lines,
 *   semi-transparent stained paint (wood grain clearly gleaming underneath), scuffs, roughness & bump maps
 * - Real photographic pebbled composite leather basketball + recessed rubber seams & pebble bump map
 * - Real photographic darkened stadium crowd & local gym bleachers backdrop loaders
 * - Live 3D glowing digital LED shot clock & stitched vinyl hydraulic stanchion padding
 * - Animated scrolling courtside LED ribbon boards & dynamic overhead Jumbotron
 */

let cachedHardwoodImg: HTMLImageElement | null = null;
let hardwoodLoadStarted = false;
const hardwoodWaiters: Array<(img: HTMLImageElement) => void> = [];

function ensureHardwoodImage(onReady: (img: HTMLImageElement) => void): void {
  if (cachedHardwoodImg) {
    onReady(cachedHardwoodImg);
    return;
  }
  hardwoodWaiters.push(onReady);
  if (hardwoodLoadStarted) return;
  hardwoodLoadStarted = true;

  const img = new Image();
  img.onload = () => {
    cachedHardwoodImg = img;
    while (hardwoodWaiters.length > 0) {
      hardwoodWaiters.shift()?.(img);
    }
  };
  img.src = hardwoodMapleUrl;
}

let cachedBasketballImg: HTMLImageElement | null = null;
let basketballLoadStarted = false;
const basketballWaiters: Array<(img: HTMLImageElement) => void> = [];

function ensureBasketballLeatherImage(onReady: (img: HTMLImageElement) => void): void {
  if (cachedBasketballImg) {
    onReady(cachedBasketballImg);
    return;
  }
  basketballWaiters.push(onReady);
  if (basketballLoadStarted) return;
  basketballLoadStarted = true;

  const img = new Image();
  img.onload = () => {
    cachedBasketballImg = img;
    while (basketballWaiters.length > 0) {
      basketballWaiters.shift()?.(img);
    }
  };
  img.src = basketballLeatherUrl;
}

const backdropTexCache = new Map<string, THREE.Texture>();

export function getArenaBackdropTexture(style: ArenaStyle): THREE.Texture {
  const url = style === 'neighborhood' ? gymBleachersUrl : arenaCrowdUrl;
  const existing = backdropTexCache.get(url);
  if (existing) return existing;

  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('');
  const tex = loader.load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  backdropTexCache.set(url, tex);
  return tex;
}

export function createCourtTextures(params: {
  homeColor: string;
  awayColor: string;
  homeShort: string;
  arenaStyle: ArenaStyle;
}): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 2048;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 1024;
  roughCanvas.height = 1024;
  const rctx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 1024;
  bumpCanvas.height = 1024;
  const bctx = bumpCanvas.getContext('2d')!;

  // Physical mapped dimensions: X in [-9.5, 9.5] (19m), Z in [-1.5, 16.5] (18m)
  const minX = -9.5;
  const maxX = 9.5;
  const minZ = -1.5;
  const maxZ = 16.5;

  const paintCourt = (woodImg: HTMLImageElement | null) => {
    const toU = (x: number, sz = size) => ((x - minX) / (maxX - minX)) * sz;
    const toV = (z: number, sz = size) => ((z - minZ) / (maxZ - minZ)) * sz;
    const scaleX = size / (maxX - minX);
    const scaleZ = size / (maxZ - minZ);

    // Outer court apron in deep architectural charcoal, streetball concrete, or home club color
    const isStreet = params.arenaStyle === 'streetball';
    ctx.fillStyle = isStreet ? '#1e293b' : params.arenaStyle === 'neighborhood' ? '#252c36' : params.homeColor;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = isStreet ? 'rgba(15, 23, 42, 0.35)' : 'rgba(8, 11, 18, 0.56)';
    ctx.fillRect(0, 0, size, size);

    // Subtle courtside baseline typography on the dark apron
    ctx.save();
    ctx.fillStyle = isStreet ? 'rgba(251, 191, 36, 0.28)' : 'rgba(255, 255, 255, 0.16)';
    ctx.font = '800 54px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      isStreet
        ? 'RUCKER SUNSET · STREETBALL 3V3'
        : params.arenaStyle === 'nba'
          ? 'WORLD PRO BASKETBALL'
          : `${params.homeShort} · COURT HERO`,
      toU(0),
      toV(-0.78),
    );
    ctx.restore();

    // Playing surface rectangle: X [-7.5, 7.5], Z [0, 14.5]
    const cx0 = toU(-7.5);
    const cy0 = toV(0);
    const cw = toU(7.5) - cx0;
    const ch = toV(14.5) - cy0;

    ctx.save();
    ctx.beginPath();
    ctx.rect(cx0, cy0, cw, ch);
    ctx.clip();

    if (isStreet) {
      // Weathered urban asphalt surface matching backcourt streetball palette (#334155)
      const streetGrad = ctx.createLinearGradient(cx0, cy0, cx0, cy0 + ch);
      streetGrad.addColorStop(0, '#37465b');
      streetGrad.addColorStop(0.5, '#334155');
      streetGrad.addColorStop(1, '#2d3b4e');
      ctx.fillStyle = streetGrad;
      ctx.fillRect(cx0, cy0, cw, ch);
      for (let i = 0; i < 650; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.048)';
        const gx = cx0 + ((i * 197) % Math.max(1, Math.floor(cw)));
        const gy = cy0 + ((i * 313) % Math.max(1, Math.floor(ch)));
        ctx.fillRect(gx, gy, 24, 18);
      }
    } else if (woodImg) {
      // Tile the real photographic maple hardwood cleanly (3x3 tiles for authentic narrow pro boards)
      const tileW = cw / 3;
      const tileH = ch / 3;
      for (let ty = 0; ty < 3; ty++) {
        for (let tx = 0; tx < 3; tx++) {
          ctx.drawImage(woodImg, cx0 + tx * tileW, cy0 + ty * tileH, tileW + 1, tileH + 1);
        }
      }
      // Subtle arena tone grading on the maple floor
      if (params.arenaStyle === 'neighborhood') {
        ctx.fillStyle = 'rgba(90, 52, 18, 0.14)';
        ctx.fillRect(cx0, cy0, cw, ch);
      } else if (params.arenaStyle === 'nba') {
        ctx.fillStyle = 'rgba(255, 244, 218, 0.08)';
        ctx.fillRect(cx0, cy0, cw, ch);
      }
    } else {
      // Instant synchronous warm maple fallback before image completes loading
      const woodGrad = ctx.createLinearGradient(cx0, cy0, cx0, cy0 + ch);
      woodGrad.addColorStop(0, '#cfa062');
      woodGrad.addColorStop(0.5, '#dfb376');
      woodGrad.addColorStop(1, '#c79555');
      ctx.fillStyle = woodGrad;
      ctx.fillRect(cx0, cy0, cw, ch);

      const plankCols = 48;
      const plankW = cw / plankCols;
      for (let col = 0; col < plankCols; col++) {
        const px = cx0 + col * plankW;
        const rows = 16;
        const offset = (col % 3) * (ch / (rows * 3));
        for (let row = -1; row <= rows; row++) {
          const py = cy0 + row * (ch / rows) + offset;
          const ph = ch / rows;
          const hash = Math.sin(col * 12.9898 + row * 78.233) * 43758.5453;
          const frac = hash - Math.floor(hash);
          const tone = (frac - 0.5) * 18;
          ctx.fillStyle = tone >= 0 ? `rgba(255, 240, 210, ${tone / 180})` : `rgba(85, 48, 16, ${-tone / 160})`;
          ctx.fillRect(px, py, plankW - 1, ph - 1);
        }
      }
    }

    // Painted 3-second key with realistic translucent wood stain (or bold outdoor streetball paint!)
    const kx0 = toU(-2.45);
    const ky0 = toV(0);
    const kw = toU(2.45) - kx0;
    const kh = toV(5.8) - ky0;

    if (isStreet) {
      ctx.save();
      ctx.fillStyle = params.homeColor;
      ctx.globalAlpha = 0.82;
      ctx.fillRect(kx0, ky0, kw, kh);
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = params.homeColor;
      ctx.globalAlpha = 0.58;
      ctx.fillRect(kx0, ky0, kw, kh);
      ctx.restore();

      ctx.save();
      ctx.fillStyle = params.homeColor;
      ctx.globalAlpha = 0.36;
      ctx.fillRect(kx0, ky0, kw, kh);
      ctx.restore();
    }

    // Subtle darker paint border inside key + sneaker scuff marks for lived-in authenticity
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    for (let i = 0; i < 45; i++) {
      const sx = kx0 + ((Math.sin(i * 37.1) * 0.5 + 0.5) * kw);
      const sy = ky0 + ((Math.cos(i * 19.7) * 0.5 + 0.5) * kh);
      ctx.beginPath();
      ctx.ellipse(sx, sy, 14, 3, (i % 6) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Half-court center team logo emblem
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(toU(0), toV(14.5), 1.75 * scaleX, 1.75 * scaleZ, 0, Math.PI, Math.PI * 2);
    ctx.fillStyle = params.homeColor;
    ctx.globalAlpha = 0.42;
    ctx.fill();
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 96px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(params.homeShort, toU(0), toV(13.85));
    ctx.restore();

    // Crisp regulation painted court lines
    ctx.strokeStyle = 'rgba(246, 244, 238, 0.92)';
    ctx.lineWidth = 7.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.strokeRect(cx0 + 4, cy0 + 4, cw - 8, ch - 8);
    ctx.strokeRect(kx0, ky0, kw, kh);

    // Lane rebound hash marks & block
    const hashZ = [1.75, 2.65, 3.55, 4.45];
    for (let i = 0; i < hashZ.length; i++) {
      const vy = toV(hashZ[i]);
      const thickness = i === 0 ? 18 : 7;
      ctx.fillStyle = 'rgba(246, 244, 238, 0.92)';
      ctx.fillRect(kx0 - 18, vy - thickness * 0.5, 18, thickness);
      ctx.fillRect(kx0 + kw, vy - thickness * 0.5, 18, thickness);
    }

    // Free-throw circle (solid top half, dashed lower half inside key like pro FIBA/NBA!)
    ctx.beginPath();
    ctx.ellipse(toU(0), toV(5.8), 1.8 * scaleX, 1.8 * scaleZ, 0, 0, Math.PI);
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([18, 16]);
    ctx.beginPath();
    ctx.ellipse(toU(0), toV(5.8), 1.8 * scaleX, 1.8 * scaleZ, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Restricted area no-charge semicircle
    ctx.beginPath();
    ctx.ellipse(toU(0), toV(1.575), 1.25 * scaleX, 1.25 * scaleZ, 0, 0, Math.PI);
    ctx.stroke();

    // 3-Point Arc (6.75m FIBA / corner straight segments)
    ctx.beginPath();
    const cornerX = 6.6;
    const cornerJoinZ = 1.575 + Math.sqrt(Math.max(0.1, 6.75 * 6.75 - cornerX * cornerX));
    ctx.moveTo(toU(-cornerX), toV(0));
    ctx.lineTo(toU(-cornerX), toV(cornerJoinZ));
    for (let i = 0; i <= 72; i++) {
      const a = Math.PI - (i / 72) * Math.PI;
      const px = Math.cos(a) * 6.75;
      const pz = 1.575 + Math.sin(a) * 6.75;
      if (Math.abs(px) <= cornerX) {
        ctx.lineTo(toU(px), toV(pz));
      }
    }
    ctx.lineTo(toU(cornerX), toV(cornerJoinZ));
    ctx.lineTo(toU(cornerX), toV(0));
    ctx.stroke();

    // Half-court center circle
    ctx.beginPath();
    ctx.ellipse(toU(0), toV(14.5), 1.8 * scaleX, 1.8 * scaleZ, 0, Math.PI, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  };

  // Paint roughness & subtle plank bump maps (1024x1024)
  const rsz = 1024;
  const rToU = (x: number) => ((x - minX) / (maxX - minX)) * rsz;
  const rToV = (z: number) => ((z - minZ) / (maxZ - minZ)) * rsz;
  rctx.fillStyle = '#b4b4b4'; // matte courtside apron
  rctx.fillRect(0, 0, rsz, rsz);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, rsz, rsz);

  const rx0 = rToU(-7.5);
  const ry0 = rToV(0);
  const rw = rToU(7.5) - rx0;
  const rh = rToV(14.5) - ry0;
  if (params.arenaStyle === 'streetball') {
    rctx.fillStyle = '#c4c4c4'; // matte outdoor urban asphalt
    rctx.fillRect(rx0, ry0, rw, rh);
  } else {
    rctx.fillStyle = '#3c3c3c'; // glossy varnished maple
    rctx.fillRect(rx0, ry0, rw, rh);

    const bCols = 64;
    const bPlankW = rw / bCols;
    for (let c = 0; c < bCols; c++) {
      const px = rx0 + c * bPlankW;
      const hVal = Math.sin(c * 23.17) * 0.5 + 0.5;
      const rShade = Math.round(44 + hVal * 26);
      rctx.fillStyle = `rgb(${rShade},${rShade},${rShade})`;
      rctx.fillRect(px, ry0, bPlankW, rh);

      bctx.fillStyle = '#686868';
      bctx.fillRect(px, ry0, 1.2, rh);
    }
  }

  paintCourt(cachedHardwoodImg);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 8;
  roughnessMap.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = 4;
  bumpMap.needsUpdate = true;

  if (!cachedHardwoodImg && params.arenaStyle !== 'streetball') {
    ensureHardwoodImage((img) => {
      paintCourt(img);
      map.needsUpdate = true;
    });
  }

  return { map, roughnessMap, bumpMap };
}

export function createBasketballTexture(isMoneyball = false): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const paintBall = (leatherImg: HTMLImageElement | null) => {
    if (isMoneyball) {
      ctx.fillStyle = '#b91c28';
      ctx.fillRect(0, 0, w / 3, h);
      ctx.fillStyle = '#f2efe8';
      ctx.fillRect(w / 3, 0, w / 3, h);
      ctx.fillStyle = '#173e8a';
      ctx.fillRect((2 * w) / 3, 0, w / 3, h);
      if (leatherImg) {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = 0.28;
        ctx.drawImage(leatherImg, 0, 0, w / 2, h);
        ctx.drawImage(leatherImg, w / 2, 0, w / 2, h);
        ctx.restore();
      }
    } else if (leatherImg) {
      ctx.drawImage(leatherImg, 0, 0, w / 2, h);
      ctx.drawImage(leatherImg, w / 2, 0, w / 2, h);
      // Warm official game-ball orange richness
      ctx.save();
      ctx.fillStyle = 'rgba(218, 92, 24, 0.22)';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#ad4314');
      grad.addColorStop(0.5, '#c9531d');
      grad.addColorStop(1, '#9d390e');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle embossed gold brand emblem on front panel
    ctx.save();
    ctx.fillStyle = isMoneyball ? 'rgba(24, 24, 28, 0.72)' : 'rgba(20, 14, 10, 0.62)';
    ctx.font = '800 28px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OFFICIAL GAME BALL', w * 0.5, h * 0.34);
    ctx.font = '700 18px "Barlow Condensed", sans-serif';
    ctx.fillStyle = 'rgba(240, 198, 90, 0.78)';
    ctx.fillText('COURT HERO PRO', w * 0.5, h * 0.66);
    ctx.restore();

    // Recessed molded black rubber channel seams (with subtle bevel edge!)
    const drawSeams = (color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.5);
      ctx.lineTo(w, h * 0.5);
      ctx.moveTo(w * 0.25, 0);
      ctx.lineTo(w * 0.25, h);
      ctx.moveTo(w * 0.75, 0);
      ctx.lineTo(w * 0.75, h);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, h * 0.18);
      ctx.bezierCurveTo(w * 0.12, h * 0.42, w * 0.38, h * 0.42, w * 0.5, h * 0.18);
      ctx.bezierCurveTo(w * 0.62, h * 0.42, w * 0.88, h * 0.42, w, h * 0.18);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, h * 0.82);
      ctx.bezierCurveTo(w * 0.12, h * 0.58, w * 0.38, h * 0.58, w * 0.5, h * 0.82);
      ctx.bezierCurveTo(w * 0.62, h * 0.58, w * 0.88, h * 0.58, w, h * 0.82);
      ctx.stroke();
    };

    drawSeams('rgba(30, 16, 8, 0.35)', 17);
    drawSeams('#13100d', 12.5);
  };

  paintBall(cachedBasketballImg);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  if (!cachedBasketballImg) {
    ensureBasketballLeatherImage((img) => {
      paintBall(img);
      tex.needsUpdate = true;
    });
  }
  return tex;
}

export function createBasketballBumpTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#929292';
  ctx.fillRect(0, 0, w, h);

  // Fine rubber leather pebble micro-bumps
  for (let y = 0; y < h; y += 3) {
    for (let x = y % 6 === 0 ? 0 : 1; x < w; x += 3) {
      ctx.fillStyle = '#d4d4d4';
      ctx.fillRect(x, y, 2, 2);
      ctx.fillStyle = '#5c5c5c';
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }
  }

  // Deep recessed channel seams
  ctx.strokeStyle = '#181818';
  ctx.lineWidth = 7.5;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.5);
  ctx.lineTo(w, h * 0.5);
  ctx.moveTo(w * 0.25, 0);
  ctx.lineTo(w * 0.25, h);
  ctx.moveTo(w * 0.75, 0);
  ctx.lineTo(w * 0.75, h);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, h * 0.18);
  ctx.bezierCurveTo(w * 0.12, h * 0.42, w * 0.38, h * 0.42, w * 0.5, h * 0.18);
  ctx.bezierCurveTo(w * 0.62, h * 0.42, w * 0.88, h * 0.42, w, h * 0.18);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, h * 0.82);
  ctx.bezierCurveTo(w * 0.12, h * 0.58, w * 0.38, h * 0.58, w * 0.5, h * 0.82);
  ctx.bezierCurveTo(w * 0.62, h * 0.58, w * 0.88, h * 0.58, w, h * 0.82);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

let cachedFabricBump: THREE.CanvasTexture | null = null;
export function getFabricBumpTexture(): THREE.CanvasTexture {
  if (cachedFabricBump) return cachedFabricBump;
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, sz, sz);
  // Breathable athletic jersey mesh pores
  for (let y = 0; y < sz; y += 4) {
    for (let x = y % 8 === 0 ? 0 : 2; x < sz; x += 4) {
      ctx.fillStyle = '#5c5c5c';
      ctx.fillRect(x, y, 2, 2);
      ctx.fillStyle = '#9a9a9a';
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  cachedFabricBump = tex;
  return tex;
}

const jerseyCache = new Map<string, THREE.CanvasTexture>();

/**
 * Generates a realistic pro basketball jersey texture mapped for LatheGeometry with rotation.y = PI/2:
 * - U = 0.75 is EXACT FRONT (chest wordmark + front number + V-neck collar)
 * - U = 0.25 is EXACT BACK (player surname + bold dorsal number)
 * - U = 0.0 and 0.5 are EXACT SIDES (athletic side gusset panels)
 */
export function getJerseyTexture(
  jerseyColor: string,
  accentColor: string,
  number: number,
  lastName: string,
  skinTone = '#d89d72',
): THREE.CanvasTexture {
  const key = `${jerseyColor}|${accentColor}|${number}|${lastName}|${skinTone}`;
  const cached = jerseyCache.get(key);
  if (cached) return cached;

  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base jersey fabric with subtle athletic vertical shading
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0, jerseyColor);
  baseGrad.addColorStop(0.55, jerseyColor);
  baseGrad.addColorStop(1, shadeHex(jerseyColor, -18));
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle draped fabric folds & jersey micro-mesh texture
  ctx.fillStyle = 'rgba(0, 0, 0, 0.07)';
  for (let i = 0; i < 16; i++) {
    const fx = (i / 16) * w;
    ctx.beginPath();
    ctx.ellipse(fx + 18, h * 0.78, 12, 120, 0.08, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  for (let y = 0; y < h; y += 8) {
    ctx.fillRect(0, y, w, 2);
  }

  // Side accent gusset panels at U = 0.0, 0.5, 1.0
  const panelW = 54;
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 0, panelW * 0.5, h);
  ctx.fillRect(w * 0.5 - panelW * 0.5, 0, panelW, h);
  ctx.fillRect(w - panelW * 0.5, 0, panelW * 0.5, h);

  // Armhole & collar rib-knit trim
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 0, w, 26);
  ctx.fillStyle = '#0e1118';
  ctx.globalAlpha = 0.25;
  ctx.fillRect(0, 26, w, 6);
  ctx.globalAlpha = 1;

  // Exposed athletic collarbone V-neck skin notch on front (U = 0.75) & upper nape scoop on back (U = 0.25)
  const frontX = w * 0.75;
  const backX = w * 0.25;

  // Front V-neck cutout showing player's upper chest/collarbone skin
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(frontX - 76, 0);
  ctx.quadraticCurveTo(frontX, 92, frontX + 76, 0);
  ctx.closePath();
  ctx.fillStyle = skinTone;
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 14;
  ctx.stroke();
  ctx.restore();

  // Back scoop neckline cutout
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(backX - 66, 0);
  ctx.quadraticCurveTo(backX, 54, backX + 66, 0);
  ctx.closePath();
  ctx.fillStyle = skinTone;
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 12;
  ctx.stroke();
  ctx.restore();

  // Contrast legible pro athletic numbering
  const isLight = isHexLight(jerseyColor);
  const ink = isLight ? '#151b26' : '#f7f4ee';
  const strokeInk = isLight ? accentColor : '#0b0e14';

  // Back (U = 0.25): Pro surname arch + large dorsal number
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (lastName) {
    ctx.font = '800 44px "Barlow Condensed", sans-serif';
    ctx.fillStyle = ink;
    ctx.fillText(lastName.toUpperCase().slice(0, 12), backX, 134);
  }
  ctx.font = '800 185px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = strokeInk;
  ctx.strokeText(String(number), backX, 286);
  ctx.fillStyle = ink;
  ctx.fillText(String(number), backX, 286);

  // Front (U = 0.75): Subtle pro club stripe + chest number
  ctx.fillStyle = accentColor;
  ctx.globalAlpha = 0.25;
  ctx.fillRect(frontX - 110, 132, 220, 44);
  ctx.globalAlpha = 1;
  ctx.font = '800 132px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 8;
  ctx.strokeStyle = strokeInk;
  ctx.strokeText(String(number), frontX, 268);
  ctx.fillStyle = ink;
  ctx.fillText(String(number), frontX, 268);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  if (jerseyCache.size > 72) {
    const firstKey = jerseyCache.keys().next().value;
    if (firstKey) {
      jerseyCache.get(firstKey)?.dispose();
      jerseyCache.delete(firstKey);
    }
  }
  jerseyCache.set(key, tex);
  return tex;
}

const faceCache = new Map<string, THREE.CanvasTexture>();

/**
 * Generates a realistic athletic human head/face texture mapped for LatheGeometry with rotation.y = PI/2:
 * - U = 0.75 is EXACT FRONT (eyes, brows, nose shadow, lips, jawline, optional stubble/beard)
 * - U = 0.25 is EXACT BACK (smooth tapered fade into hair at nape of neck)
 */
export function getFaceTexture(skinTone: string, hairColor: string, seed: number): THREE.CanvasTexture {
  const variant = Math.abs(seed) % 4; // 0 = clean shave, 1 = light stubble, 2 = short athletic beard, 3 = goatee
  const key = `${skinTone}|${hairColor}|${variant}`;
  const cached = faceCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base warm skin with natural vertical light-to-jaw shading
  const skinGrad = ctx.createLinearGradient(0, 0, 0, h);
  skinGrad.addColorStop(0, shadeHex(skinTone, 8));
  skinGrad.addColorStop(0.55, skinTone);
  skinGrad.addColorStop(1, shadeHex(skinTone, -22));
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle realistic hair hairline & fade around top, sides, and back of head (U = 0..0.55 & top)
  const hairGrad = ctx.createLinearGradient(0, 0, 0, h * 0.72);
  hairGrad.addColorStop(0, hairColor);
  hairGrad.addColorStop(0.55, hairColor);
  hairGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hairGrad;
  // Back of head (U = 0.05..0.48)
  ctx.fillRect(0, 0, w * 0.56, h * 0.68);
  ctx.fillRect(w * 0.94, 0, w * 0.06, h * 0.68);
  // Top hairline crown
  ctx.fillStyle = hairColor;
  ctx.fillRect(0, 0, w, h * 0.22);

  // Face center at U = 0.75 -> x = 384
  const fx = w * 0.75;

  // Natural hairline forehead contour
  ctx.fillStyle = skinTone;
  ctx.beginPath();
  ctx.ellipse(fx, h * 0.34, 72, 46, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle cheekbone & eye-socket ambient shading
  const shadowCol = shadeHex(skinTone, -22);
  ctx.fillStyle = shadowCol;
  ctx.globalAlpha = 0.16;
  ctx.beginPath();
  ctx.ellipse(fx - 26, h * 0.48, 14, 7, 0, 0, Math.PI * 2);
  ctx.ellipse(fx + 26, h * 0.48, 14, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  // Nose bridge & nostrils shadow
  ctx.beginPath();
  ctx.ellipse(fx, h * 0.56, 6, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Highlight on nose bridge & forehead
  ctx.fillStyle = shadeHex(skinTone, 24);
  ctx.globalAlpha = 0.24;
  ctx.beginPath();
  ctx.ellipse(fx, h * 0.52, 4, 14, 0, 0, Math.PI * 2);
  ctx.ellipse(fx, h * 0.33, 28, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Realistic athletic eyebrows
  ctx.strokeStyle = hairColor;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(fx - 35, h * 0.435);
  ctx.quadraticCurveTo(fx - 24, h * 0.415, fx - 14, h * 0.438);
  ctx.moveTo(fx + 14, h * 0.438);
  ctx.quadraticCurveTo(fx + 24, h * 0.415, fx + 35, h * 0.435);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Eyes (sclera + dark brown/hazel iris + subtle lash line)
  for (const side of [-1, 1]) {
    const ex = fx + side * 23;
    const ey = h * 0.488;
    ctx.fillStyle = '#ece9e4';
    ctx.beginPath();
    ctx.ellipse(ex, ey, 7.5, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#241811';
    ctx.beginPath();
    ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex + 1.1, ey - 1.0, 1.0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#36261d';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ex - 7.5, ey - 0.8);
    ctx.quadraticCurveTo(ex, ey - 4.2, ex + 7.5, ey - 0.8);
    ctx.stroke();
  }

  // Nostrils
  ctx.fillStyle = shadeHex(skinTone, -58);
  ctx.beginPath();
  ctx.ellipse(fx - 4.5, h * 0.615, 2.5, 1.6, 0, 0, Math.PI * 2);
  ctx.ellipse(fx + 4.5, h * 0.615, 2.5, 1.6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Facial hair / stubble variants (adds massive adult realism!)
  if (variant === 1 || variant === 2) {
    ctx.fillStyle = hairColor;
    ctx.globalAlpha = variant === 2 ? 0.48 : 0.22;
    ctx.beginPath();
    ctx.ellipse(fx, h * 0.77, 46, 28, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillRect(fx - 44, h * 0.62, 10, 22);
    ctx.fillRect(fx + 34, h * 0.62, 10, 22);
    // Mustache
    ctx.beginPath();
    ctx.ellipse(fx, h * 0.67, 17, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (variant === 3) {
    ctx.fillStyle = hairColor;
    ctx.globalAlpha = 0.36;
    ctx.beginPath();
    ctx.ellipse(fx, h * 0.78, 18, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Realistic lips
  ctx.fillStyle = shadeHex(skinTone, -36);
  ctx.beginPath();
  ctx.ellipse(fx, h * 0.715, 15, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = shadeHex(skinTone, -65);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(fx - 14, h * 0.715);
  ctx.lineTo(fx + 14, h * 0.715);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  if (faceCache.size > 40) {
    const firstKey = faceCache.keys().next().value;
    if (firstKey) {
      faceCache.get(firstKey)?.dispose();
      faceCache.delete(firstKey);
    }
  }
  faceCache.set(key, tex);
  return tex;
}

export function createBackboardTexture(buzzerLit = false): THREE.CanvasTexture {
  const w = 512;
  const h = 320;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Tempered crystal glass tint + soft arena reflection streak
  ctx.fillStyle = 'rgba(215, 236, 255, 0.14)';
  ctx.fillRect(0, 0, w, h);

  const shine = ctx.createLinearGradient(0, 0, w, h);
  shine.addColorStop(0, 'rgba(255,255,255,0.22)');
  shine.addColorStop(0.35, 'rgba(255,255,255,0.03)');
  shine.addColorStop(0.55, 'rgba(255,255,255,0.16)');
  shine.addColorStop(1, 'rgba(255,255,255,0.02)');
  ctx.fillStyle = shine;
  ctx.fillRect(0, 0, w, h);

  // Outer perimeter line (lights up intense red when shot clock expires)
  ctx.strokeStyle = buzzerLit ? '#ff2d20' : 'rgba(246, 248, 252, 0.94)';
  ctx.lineWidth = buzzerLit ? 18 : 11;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  // Shooter's inner target rectangle above the rim
  ctx.strokeStyle = 'rgba(248, 248, 252, 0.96)';
  ctx.lineWidth = 10;
  const sqW = 160;
  const sqH = 120;
  ctx.strokeRect((w - sqW) * 0.5, h - sqH - 34, sqW, sqH);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createJumbotronCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 224;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, texture };
}

export function paintJumbotronCanvas(
  ctx: CanvasRenderingContext2D,
  texture: THREE.CanvasTexture,
  data: {
    homeShort: string;
    awayShort: string;
    homeScore: number;
    awayScore: number;
    quarter: number;
    shotClock: number;
    arenaName: string;
    homeColor: string;
    awayColor: string;
    isDerby: boolean;
  },
): void {
  const w = 768;
  const h = 224;
  ctx.fillStyle = '#070a10';
  ctx.fillRect(0, 0, w, h);

  // Team accent bars
  ctx.fillStyle = data.homeColor;
  ctx.fillRect(0, 0, w * 0.5, 16);
  ctx.fillStyle = data.awayColor;
  ctx.fillRect(w * 0.5, 0, w * 0.5, 16);

  // Subtle LED pixel scanline effect
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 18; y < h; y += 6) {
    ctx.fillRect(0, y, w, 2);
  }

  ctx.strokeStyle = data.isDerby ? '#ff4438' : '#e6b325';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 76px "Barlow Condensed", sans-serif';
  ctx.fillStyle = '#f8f5ef';
  ctx.fillText(
    `${data.homeShort}  ${data.homeScore}   -   ${data.awayScore}  ${data.awayShort}`,
    w * 0.5,
    96,
  );

  const sc = Math.max(0, Math.ceil(data.shotClock));
  ctx.font = '700 32px "Inter", sans-serif';
  ctx.fillStyle = sc <= 5 ? '#ff4438' : '#f2c144';
  ctx.fillText(
    `${data.isDerby ? 'DERBI · ' : ''}Q${data.quarter}   |   ${data.arenaName.toUpperCase().slice(0, 24)}   |   ${sc}s`,
    w * 0.5,
    176,
  );

  texture.needsUpdate = true;
}

export function createLedRibbonTexture(homeColor: string, awayColor: string, homeShort: string, arenaName: string): THREE.CanvasTexture {
  const w = 1024;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#0a0e18');
  grad.addColorStop(0.25, homeColor);
  grad.addColorStop(0.5, '#0c101b');
  grad.addColorStop(0.75, awayColor);
  grad.addColorStop(1, '#0a0e18');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Darken slightly so white LED text pops realistically
  ctx.fillStyle = 'rgba(5, 8, 14, 0.45)';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.font = '800 40px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const banner = `${homeShort} LIVE  ●  ${arenaName.toUpperCase().slice(0, 18)}  ●  COURT HERO PRO  ●  `;
  ctx.fillText(banner, w * 0.5, h * 0.52);

  // LED horizontal dot matrix lines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

export function createShotClockCanvas(): {
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  updateShotClockCanvas(ctx, texture, 24);
  return { ctx, texture };
}

export function updateShotClockCanvas(
  ctx: CanvasRenderingContext2D,
  texture: THREE.CanvasTexture,
  seconds: number,
): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  // Dark tinted anti-glare LED glass panel
  ctx.fillStyle = '#07090e';
  ctx.fillRect(0, 0, w, h);

  // Subtle unlit LED matrix dots
  ctx.fillStyle = 'rgba(255, 65, 45, 0.08)';
  for (let y = 10; y < h - 8; y += 8) {
    for (let x = 10; x < w - 8; x += 8) {
      ctx.fillRect(x, y, 3, 3);
    }
  }

  const clamped = Math.max(0, seconds);
  const label = clamped < 5 ? clamped.toFixed(1) : String(Math.ceil(clamped)).padStart(2, '0');
  const urgent = clamped <= 5;
  const ledColor = urgent ? '#ff3324' : '#ff6a1f';

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 84px "JetBrains Mono", "Barlow Condensed", monospace';
  ctx.shadowColor = ledColor;
  ctx.shadowBlur = 18;
  ctx.fillStyle = ledColor;
  ctx.fillText(label, w * 0.5, h * 0.54);
  ctx.shadowBlur = 0;
  ctx.fillStyle = urgent ? '#ffd6d0' : '#ffe3cf';
  ctx.globalAlpha = 0.55;
  ctx.fillText(label, w * 0.5, h * 0.54);
  ctx.restore();

  // Inner metallic bezel trim
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  texture.needsUpdate = true;
}

export function createStanchionPadTexture(homeColor: string, homeShort: string): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Rich padded vinyl gradient
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, shadeHex(homeColor, -34));
  grad.addColorStop(0.22, homeColor);
  grad.addColorStop(0.78, homeColor);
  grad.addColorStop(1, shadeHex(homeColor, -38));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle leather/vinyl grain & horizontal pad stitching seams
  ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
  for (const sy of [120, 260, 400]) {
    ctx.fillRect(0, sy, w, 5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(0, sy + 5, w, 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
  }

  // Edge piping stitching
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 3;
  ctx.setLineDash([7, 5]);
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.setLineDash([]);

  // Pro sponsor/arena graphic badge printed cleanly on front vinyl pad
  const ink = isHexLight(homeColor) ? '#111622' : '#f8f5ef';
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  ctx.font = '800 58px "Barlow Condensed", sans-serif';
  ctx.fillText(homeShort.toUpperCase().slice(0, 5), w * 0.5, 192);
  ctx.font = '700 22px "Barlow Condensed", sans-serif';
  ctx.globalAlpha = 0.72;
  ctx.fillText('ARENA PRO', w * 0.5, 326);
  ctx.fillText('COURT HERO', w * 0.5, 356);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createChampionshipBannerTexture(params: {
  bgColor: string;
  accentColor: string;
  clubShort: string;
  title: string;
  subtitle: string;
  isRetiredJersey?: boolean;
}): THREE.CanvasTexture {
  const w = 256;
  const h = 384;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, shadeHex(params.bgColor, 14));
  grad.addColorStop(1, shadeHex(params.bgColor, -26));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle woven fabric vertical sheen
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let x = 0; x < w; x += 8) {
    ctx.fillRect(x, 0, 3, h);
  }

  // Gold perimeter championship border
  ctx.strokeStyle = params.accentColor;
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  const ink = isHexLight(params.bgColor) ? '#111622' : '#f8f5ef';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Top club header
  ctx.fillStyle = params.accentColor;
  ctx.font = '800 28px "Barlow Condensed", sans-serif';
  ctx.fillText(params.clubShort.toUpperCase().slice(0, 5), w * 0.5, 58);

  if (params.isRetiredJersey) {
    // Retired jersey emblem
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.roundRect(48, 96, w - 96, 176, 16);
    ctx.fill();
    ctx.strokeStyle = params.accentColor;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = ink;
    ctx.font = '800 96px "Barlow Condensed", sans-serif';
    ctx.fillText(params.title, w * 0.5, 182);

    ctx.fillStyle = params.accentColor;
    ctx.font = '800 26px "Barlow Condensed", sans-serif';
    ctx.fillText(params.subtitle.toUpperCase(), w * 0.5, 314);
  } else {
    // Championship trophy star & year
    ctx.fillStyle = params.accentColor;
    ctx.font = '800 44px "Inter", sans-serif';
    ctx.fillText('★', w * 0.5, 118);

    ctx.fillStyle = ink;
    ctx.font = '800 38px "Barlow Condensed", sans-serif';
    ctx.fillText(params.title.toUpperCase(), w * 0.5, 188);

    ctx.fillStyle = params.accentColor;
    ctx.font = '800 58px "Barlow Condensed", sans-serif';
    ctx.fillText(params.subtitle, w * 0.5, 256);

    ctx.fillStyle = ink;
    ctx.globalAlpha = 0.78;
    ctx.font = '700 20px "Barlow Condensed", sans-serif';
    ctx.fillText('WORLD BASKETBALL', w * 0.5, 326);
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createScorersTableTexture(homeColor: string, homeShort: string, arenaName: string): THREE.CanvasTexture {
  const w = 1024;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#0a0f18');
  grad.addColorStop(0.5, shadeHex(homeColor, -18));
  grad.addColorStop(1, '#0a0f18');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#e6b325';
  ctx.fillRect(0, 0, w, 8);
  ctx.fillRect(0, h - 8, w, 8);

  ctx.fillStyle = '#f8f5ef';
  ctx.font = '800 44px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`MESA OFICIAL  •  ${homeShort.toUpperCase()}  •  ${arenaName.toUpperCase().slice(0, 20)}  •  LIVE STATS`, w * 0.5, h * 0.52);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates a realistic alpha-mapped woven diamond-mesh nylon basketball net texture
 * with braided cord thickness and subtle cord knots (replaces bare wireframe geometry!).
 */
export function createWovenNetTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const cols = 12;
  const rows = 5;
  const cellW = w / cols;
  const cellH = h / rows;

  // Top rim attachment loops
  ctx.strokeStyle = 'rgba(248, 248, 244, 0.96)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 5);
  ctx.lineTo(w, 5);
  ctx.stroke();

  // Diagonal braided nylon diamonds
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass === 0 ? 'rgba(20, 24, 32, 0.35)' : 'rgba(248, 248, 242, 0.96)';
    ctx.lineWidth = pass === 0 ? 8.5 : 5.2;
    ctx.beginPath();
    for (let r = 0; r < rows; r++) {
      const y0 = r * cellH + 4;
      const y1 = (r + 1) * cellH;
      const yMid = (y0 + y1) * 0.5;
      for (let col = -1; col <= cols; col++) {
        const xLeft = col * cellW;
        const xMid = xLeft + cellW * 0.5;
        const xRight = xLeft + cellW;
        ctx.moveTo(xMid, y0);
        ctx.lineTo(xRight, yMid);
        ctx.lineTo(xMid, y1);
        ctx.lineTo(xLeft, yMid);
        ctx.closePath();
      }
    }
    ctx.stroke();
  }

  // Braided cord knots at diamond intersections
  ctx.fillStyle = '#ffffff';
  for (let r = 0; r <= rows; r++) {
    const y = r * cellH + (r === 0 ? 5 : 0);
    for (let col = 0; col <= cols; col++) {
      const x = col * cellW + (r % 2 === 0 ? cellW * 0.5 : 0);
      ctx.beginPath();
      ctx.arc(x % w, y, 4.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

function isHexLight(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 175;
}

function shadeHex(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const r = clampByte(parseInt(clean.slice(0, 2), 16) + amount);
  const g = clampByte(parseInt(clean.slice(2, 4), 16) + amount);
  const b = clampByte(parseInt(clean.slice(4, 6), 16) + amount);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}
