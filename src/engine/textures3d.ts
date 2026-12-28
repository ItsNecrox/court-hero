import * as THREE from 'three';
import type { ArenaStyle } from '../types/game.ts';

/**
 * Generates high-resolution procedural PBR CanvasTextures for Three.js:
 * - Varnished maple hardwood parquet + court markings + roughness map
 * - Dimpled leather basketball (standard & All-Star Moneyball)
 * - Pro jersey textures with dorsal numbers & side piping
 * - Tempered glass backboard with shooter square & buzzer LED frame
 * - Dynamic hanging jumbotron & courtside LED ribbons
 */

export function createCourtTextures(params: {
  homeColor: string;
  awayColor: string;
  homeShort: string;
  arenaStyle: ArenaStyle;
}): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  // Physical mapped dimensions: X in [-9.5, 9.5] (19m), Z in [-1.5, 16.5] (18m)
  const minX = -9.5;
  const maxX = 9.5;
  const minZ = -1.5;
  const maxZ = 16.5;
  const toU = (x: number) => ((x - minX) / (maxX - minX)) * size;
  const toV = (z: number) => ((z - minZ) / (maxZ - minZ)) * size;
  const scaleX = size / (maxX - minX);
  const scaleZ = size / (maxZ - minZ);

  // Outer apron in home team dark court color
  ctx.fillStyle = params.arenaStyle === 'neighborhood' ? '#2c3645' : params.homeColor;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(10, 14, 22, 0.34)';
  ctx.fillRect(0, 0, size, size);

  rctx.fillStyle = '#888888'; // matte apron
  rctx.fillRect(0, 0, size, size);

  // Playing surface hardwood rectangle: X [-7.5, 7.5], Z [0, 14.5]
  const cx0 = toU(-7.5);
  const cy0 = toV(0);
  const cw = toU(7.5) - cx0;
  const ch = toV(14.5) - cy0;

  ctx.save();
  ctx.beginPath();
  ctx.rect(cx0, cy0, cw, ch);
  ctx.clip();

  // Warm varnished maple base
  const woodGrad = ctx.createLinearGradient(cx0, cy0, cx0, cy0 + ch);
  if (params.arenaStyle === 'neighborhood') {
    woodGrad.addColorStop(0, '#c68d4b');
    woodGrad.addColorStop(0.5, '#d49d5a');
    woodGrad.addColorStop(1, '#bd8240');
  } else if (params.arenaStyle === 'nba') {
    woodGrad.addColorStop(0, '#dbb072');
    woodGrad.addColorStop(0.5, '#e4bc80');
    woodGrad.addColorStop(1, '#cfa062');
  } else {
    woodGrad.addColorStop(0, '#d29e5e');
    woodGrad.addColorStop(0.5, '#dfa968');
    woodGrad.addColorStop(1, '#c6904f');
  }
  ctx.fillStyle = woodGrad;
  ctx.fillRect(cx0, cy0, cw, ch);

  // Staggered maple hardwood planks + subtle roughness variation for realistic specular shine
  rctx.fillStyle = '#363636'; // glossy varnished hardwood
  rctx.fillRect(cx0, cy0, cw, ch);

  const plankCols = 36;
  const plankW = cw / plankCols;
  for (let col = 0; col < plankCols; col++) {
    const px = cx0 + col * plankW;
    const rows = 14;
    const offset = (col % 3) * (ch / (rows * 3));
    for (let row = -1; row <= rows; row++) {
      const py = cy0 + row * (ch / rows) + offset;
      const ph = ch / rows;
      const hash = Math.sin(col * 12.9898 + row * 78.233) * 43758.5453;
      const frac = hash - Math.floor(hash);
      const tone = (frac - 0.5) * 18;
      ctx.fillStyle = tone >= 0 ? `rgba(255, 240, 210, ${tone / 180})` : `rgba(85, 48, 16, ${-tone / 160})`;
      ctx.fillRect(px, py, plankW - 0.8, ph - 0.8);

      // Subtle wood grain lines
      ctx.strokeStyle = 'rgba(110, 66, 26, 0.14)';
      ctx.lineWidth = 0.7;
      ctx.strokeRect(px, py, plankW, ph);

      const roughShade = Math.round(46 + frac * 34);
      rctx.fillStyle = `rgb(${roughShade},${roughShade},${roughShade})`;
      rctx.fillRect(px, py, plankW, ph);
    }
  }

  // Painted 3-second key (X [-2.45, 2.45], Z [0, 5.8])
  const kx0 = toU(-2.45);
  const ky0 = toV(0);
  const kw = toU(2.45) - kx0;
  const kh = toV(5.8) - ky0;
  ctx.fillStyle = params.homeColor;
  ctx.globalAlpha = 0.84;
  ctx.fillRect(kx0, ky0, kw, kh);
  ctx.globalAlpha = 1;

  // Glossy paint coat on key
  rctx.fillStyle = '#2d2d2d';
  rctx.fillRect(kx0, ky0, kw, kh);

  // Subtle team watermarks on half-court logo & paint
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.font = '800 58px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(params.homeShort, toU(0), toV(14.0));
  ctx.restore();

  // Crisp court markings
  ctx.strokeStyle = 'rgba(248, 246, 240, 0.94)';
  ctx.lineWidth = 4.2;

  // Outer boundary
  ctx.strokeRect(cx0 + 2, cy0 + 2, cw - 4, ch - 4);
  // Key outline
  ctx.strokeRect(kx0, ky0, kw, kh);

  // Lane hash marks
  const hashZ = [1.75, 2.65, 3.55, 4.45];
  for (const hz of hashZ) {
    const vy = toV(hz);
    ctx.beginPath();
    ctx.moveTo(kx0 - 10, vy);
    ctx.lineTo(kx0, vy);
    ctx.moveTo(kx0 + kw, vy);
    ctx.lineTo(kx0 + kw + 10, vy);
    ctx.stroke();
  }

  // Free throw circle (center (0, 5.8), r = 1.8m)
  ctx.beginPath();
  ctx.ellipse(toU(0), toV(5.8), 1.8 * scaleX, 1.8 * scaleZ, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Restricted area arc (center (0, 1.575), r = 1.25m)
  ctx.beginPath();
  ctx.ellipse(toU(0), toV(1.575), 1.25 * scaleX, 1.25 * scaleZ, 0, 0, Math.PI);
  ctx.stroke();

  // 3-Point Arc (FIBA 6.75m from hoop (0, 1.575) with corner straight lines at X = ±6.6m)
  ctx.beginPath();
  const cornerX = 6.6;
  const cornerJoinZ = 1.575 + Math.sqrt(Math.max(0.1, 6.75 * 6.75 - cornerX * cornerX));
  ctx.moveTo(toU(-cornerX), toV(0));
  ctx.lineTo(toU(-cornerX), toV(cornerJoinZ));
  for (let i = 0; i <= 60; i++) {
    const a = Math.PI - (i / 60) * Math.PI;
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

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 4;
  roughnessMap.needsUpdate = true;

  return { map, roughnessMap };
}

export function createBasketballTexture(isMoneyball = false): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  if (isMoneyball) {
    // Tricolor All-Star Moneyball
    ctx.fillStyle = '#c81f2a';
    ctx.fillRect(0, 0, w / 3, h);
    ctx.fillStyle = '#f4f2ec';
    ctx.fillRect(w / 3, 0, w / 3, h);
    ctx.fillStyle = '#1b4798';
    ctx.fillRect((2 * w) / 3, 0, w / 3, h);
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#c8521a');
    grad.addColorStop(0.5, '#e26825');
    grad.addColorStop(1, '#b84612');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  // Leather pebble micro-dots
  ctx.fillStyle = 'rgba(40, 18, 6, 0.14)';
  for (let y = 3; y < h; y += 6) {
    for (let x = (y % 12 === 0 ? 0 : 3); x < w; x += 6) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Classic black rubber basketball seams
  ctx.strokeStyle = '#171310';
  ctx.lineWidth = 7;

  // Equator seam
  ctx.beginPath();
  ctx.moveTo(0, h * 0.5);
  ctx.lineTo(w, h * 0.5);
  ctx.stroke();

  // Vertical meridian seams
  ctx.beginPath();
  ctx.moveTo(w * 0.25, 0);
  ctx.lineTo(w * 0.25, h);
  ctx.moveTo(w * 0.75, 0);
  ctx.lineTo(w * 0.75, h);
  ctx.stroke();

  // Curved side ribs
  ctx.lineWidth = 6;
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

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const jerseyCache = new Map<string, THREE.CanvasTexture>();

export function getJerseyTexture(
  jerseyColor: string,
  accentColor: string,
  number: number,
  lastName: string,
): THREE.CanvasTexture {
  const key = `${jerseyColor}|${accentColor}|${number}|${lastName}`;
  const cached = jerseyCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base jersey fabric
  ctx.fillStyle = jerseyColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical jersey mesh sheen
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let x = 0; x < w; x += 8) {
    ctx.fillRect(x, 0, 2, h);
  }

  // Side accent panels (around U=0, 0.5, 1.0)
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 0, 20, h);
  ctx.fillRect(w * 0.5 - 14, 0, 28, h);
  ctx.fillRect(w - 20, 0, 20, h);

  // Collar & waist trim
  ctx.fillRect(0, 0, w, 16);
  ctx.fillRect(0, h - 14, w, 14);

  // Determine legible contrast ink for numbers
  const isLight = isHexLight(jerseyColor);
  const ink = isLight ? '#141923' : '#f7f4ee';
  const strokeInk = isLight ? '#ffffff' : '#0b0e14';

  const drawSide = (cx: number, showName: boolean) => {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (showName && lastName) {
      ctx.font = '800 28px "Barlow Condensed", sans-serif';
      ctx.fillStyle = ink;
      ctx.fillText(lastName.toUpperCase().slice(0, 11), cx, 66);
    }
    ctx.font = '800 104px "Barlow Condensed", sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = strokeInk;
    ctx.strokeText(String(number), cx, showName ? 148 : 132);
    ctx.fillStyle = ink;
    ctx.fillText(String(number), cx, showName ? 148 : 132);
  };

  // Cylinder wraps: 0.25 = front, 0.75 = back (depends on rotation, both look crisp!)
  drawSide(w * 0.25, false);
  drawSide(w * 0.75, true);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (jerseyCache.size > 60) {
    const firstKey = jerseyCache.keys().next().value;
    if (firstKey) {
      jerseyCache.get(firstKey)?.dispose();
      jerseyCache.delete(firstKey);
    }
  }
  jerseyCache.set(key, tex);
  return tex;
}

export function createBackboardTexture(buzzerLit = false): THREE.CanvasTexture {
  const w = 512;
  const h = 320;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Tempered glass tint
  ctx.fillStyle = 'rgba(220, 238, 255, 0.18)';
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal glass reflection
  const shine = ctx.createLinearGradient(0, 0, w, h);
  shine.addColorStop(0, 'rgba(255,255,255,0.22)');
  shine.addColorStop(0.45, 'rgba(255,255,255,0.04)');
  shine.addColorStop(0.6, 'rgba(255,255,255,0.16)');
  shine.addColorStop(1, 'rgba(255,255,255,0.02)');
  ctx.fillStyle = shine;
  ctx.fillRect(0, 0, w, h);

  // Outer perimeter line (turns bright red on buzzer)
  ctx.strokeStyle = buzzerLit ? '#ff3b30' : 'rgba(248, 248, 252, 0.92)';
  ctx.lineWidth = buzzerLit ? 18 : 12;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  // Shooter's inner target rectangle above the rim
  ctx.strokeStyle = 'rgba(248, 248, 252, 0.94)';
  ctx.lineWidth = 10;
  const sqW = 162;
  const sqH = 122;
  ctx.strokeRect((w - sqW) * 0.5, h - sqH - 36, sqW, sqH);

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
  canvas.width = 512;
  canvas.height = 160;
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
  const w = 512;
  const h = 160;
  ctx.fillStyle = '#0a0e16';
  ctx.fillRect(0, 0, w, h);

  // Top color bars
  ctx.fillStyle = data.homeColor;
  ctx.fillRect(0, 0, w * 0.5, 10);
  ctx.fillStyle = data.awayColor;
  ctx.fillRect(w * 0.5, 0, w * 0.5, 10);

  // Border
  ctx.strokeStyle = data.isDerby ? '#e54d42' : '#e6b325';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  // Scoreline
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 50px "Barlow Condensed", sans-serif';
  ctx.fillStyle = '#f5f0e8';
  ctx.fillText(
    `${data.homeShort}  ${data.homeScore}   -   ${data.awayScore}  ${data.awayShort}`,
    w * 0.5,
    66,
  );

  // Quarter & Shot clock
  const sc = Math.max(0, Math.ceil(data.shotClock));
  ctx.font = '700 24px "Inter", sans-serif';
  ctx.fillStyle = sc <= 5 ? '#ff4d40' : '#e6b325';
  ctx.fillText(
    `${data.isDerby ? 'DERBI · ' : ''}Q${data.quarter}  |  ${data.arenaName.toUpperCase().slice(0, 22)}  |  ${sc}s`,
    w * 0.5,
    124,
  );

  texture.needsUpdate = true;
}

function isHexLight(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 175;
}
