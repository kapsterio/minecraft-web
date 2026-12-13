import * as THREE from 'three';

const TILE_SIZE = 16;
const ATLAS_COLS = 8;
const ATLAS_ROWS = 4;

export const TEXTURE_NAMES = [
  'grass_top',
  'grass_side',
  'dirt',
  'stone',
  'cobble',
  'log_top',
  'log_side',
  'planks',
  'leaves',
  'sand',
  'water',
  'glass',
  'coal_ore',
  'iron_ore',
  'gold_ore',
  'diamond_ore',
  'craft_top',
  'craft_side',
  'furnace_side',
  'brick',
  'snow',
  'bedrock',
  'coral_pink',
  'coral_blue',
  'seagrass',
  'torch',
  'wool_white',
  'wool_red',
  'flower_red',
  'flower_yellow',
  'sandstone',
  'air',
] as const;

export type TextureName = (typeof TEXTURE_NAMES)[number];

export interface TextureAtlas {
  texture: THREE.CanvasTexture;
  getUV: (name: string) => { u0: number; v0: number; u1: number; v1: number };
  getTileDataUrl: (name: string) => string;
}

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function fillNoisy(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  base: [number, number, number],
  variance: number,
  seed: number,
  alpha = 1
) {
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const n = (hash2(x, y, seed) - 0.5) * 2 * variance;
      const r = Math.max(0, Math.min(255, Math.round(base[0] + n)));
      const g = Math.max(0, Math.min(255, Math.round(base[1] + n)));
      const b = Math.max(0, Math.min(255, Math.round(base[2] + n)));
      ctx.fillStyle = alpha < 1 ? `rgba(${r},${g},${b},${alpha})` : `rgb(${r},${g},${b})`;
      ctx.fillRect(ox + x, oy + y, 1, 1);
    }
  }
}

function drawTile(ctx: CanvasRenderingContext2D, name: string, ox: number, oy: number) {
  switch (name) {
    case 'grass_top':
      fillNoisy(ctx, ox, oy, [93, 168, 62], 18, 1);
      break;
    case 'dirt':
      fillNoisy(ctx, ox, oy, [139, 94, 60], 18, 2);
      break;
    case 'grass_side':
      fillNoisy(ctx, ox, oy, [139, 94, 60], 16, 3);
      for (let x = 0; x < TILE_SIZE; x++) {
        const depth = 3 + Math.floor(hash2(x, 0, 4) * 3);
        for (let y = 0; y < depth; y++) {
          const n = (hash2(x, y, 5) - 0.5) * 22;
          ctx.fillStyle = `rgb(${Math.round(92 + n)},${Math.round(164 + n)},${Math.round(60 + n)})`;
          ctx.fillRect(ox + x, oy + y, 1, 1);
        }
      }
      break;
    case 'stone':
      fillNoisy(ctx, ox, oy, [126, 126, 126], 16, 6);
      break;
    case 'cobble':
      fillNoisy(ctx, ox, oy, [115, 115, 115], 24, 7);
      ctx.fillStyle = 'rgba(55,55,55,0.6)';
      for (let y = 0; y < TILE_SIZE; y += 4) {
        ctx.fillRect(ox, oy + y, TILE_SIZE, 1);
      }
      for (let x = 0; x < TILE_SIZE; x += 5) {
        ctx.fillRect(ox + x, oy, 1, TILE_SIZE);
      }
      break;
    case 'log_side':
      fillNoisy(ctx, ox, oy, [108, 76, 46], 14, 8);
      for (let x = 0; x < TILE_SIZE; x += 3) {
        ctx.fillStyle = 'rgba(65,42,22,0.55)';
        ctx.fillRect(ox + x, oy, 1, TILE_SIZE);
      }
      break;
    case 'log_top':
      fillNoisy(ctx, ox, oy, [168, 132, 86], 10, 9);
      ctx.strokeStyle = '#6c4c2e';
      ctx.lineWidth = 2;
      ctx.strokeRect(ox + 1, oy + 1, TILE_SIZE - 2, TILE_SIZE - 2);
      ctx.strokeStyle = '#9a7144';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + 4, oy + 4, TILE_SIZE - 8, TILE_SIZE - 8);
      break;
    case 'planks':
      fillNoisy(ctx, ox, oy, [185, 142, 84], 12, 10);
      ctx.fillStyle = 'rgba(110,75,38,0.5)';
      for (let y = 0; y < TILE_SIZE; y += 4) {
        ctx.fillRect(ox, oy + y, TILE_SIZE, 1);
      }
      ctx.fillRect(ox + 7, oy, 1, 4);
      ctx.fillRect(ox + 12, oy + 4, 1, 4);
      ctx.fillRect(ox + 4, oy + 8, 1, 4);
      ctx.fillRect(ox + 10, oy + 12, 1, 4);
      break;
    case 'leaves':
      fillNoisy(ctx, ox, oy, [54, 128, 44], 24, 11);
      for (let y = 0; y < TILE_SIZE; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          if (hash2(x, y, 12) > 0.8) {
            ctx.fillStyle = '#24591c';
            ctx.fillRect(ox + x, oy + y, 1, 1);
          }
        }
      }
      break;
    case 'sand':
      fillNoisy(ctx, ox, oy, [224, 210, 155], 14, 13);
      break;
    case 'water':
      fillNoisy(ctx, ox, oy, [44, 145, 224], 12, 14, 0.82);
      ctx.fillStyle = 'rgba(160, 220, 255, 0.35)';
      ctx.fillRect(ox + 2, oy + 3, 5, 1);
      ctx.fillRect(ox + 8, oy + 10, 6, 1);
      break;
    case 'glass':
      ctx.fillStyle = 'rgba(205, 238, 255, 0.32)';
      ctx.fillRect(ox, oy, TILE_SIZE, TILE_SIZE);
      ctx.strokeStyle = 'rgba(235, 248, 255, 0.9)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + 0.5, oy + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(ox + 3, oy + 3, 2, 1);
      ctx.fillRect(ox + 4, oy + 4, 2, 1);
      ctx.fillRect(ox + 10, oy + 11, 2, 1);
      break;
    case 'coal_ore':
    case 'iron_ore':
    case 'gold_ore':
    case 'diamond_ore': {
      fillNoisy(ctx, ox, oy, [126, 126, 126], 16, 15);
      const colorMap: Record<string, string> = {
        coal_ore: '#222222',
        iron_ore: '#d8b698',
        gold_ore: '#f5cc2c',
        diamond_ore: '#48f0f0',
      };
      ctx.fillStyle = colorMap[name];
      const spots = [
        [3, 3, 3, 2],
        [9, 5, 3, 3],
        [4, 10, 3, 2],
        [11, 11, 2, 2],
      ];
      for (const [sx, sy, sw, sh] of spots) {
        ctx.fillRect(ox + sx, oy + sy, sw, sh);
      }
      break;
    }
    case 'craft_top':
      fillNoisy(ctx, ox, oy, [166, 116, 62], 10, 16);
      ctx.fillStyle = '#5c3b1e';
      for (let i = 0; i <= 15; i += 5) {
        ctx.fillRect(ox + i, oy, 1, TILE_SIZE);
        ctx.fillRect(ox, oy + i, TILE_SIZE, 1);
      }
      break;
    case 'craft_side':
      fillNoisy(ctx, ox, oy, [168, 120, 68], 10, 17);
      ctx.fillStyle = '#5c3b1e';
      ctx.fillRect(ox, oy, TILE_SIZE, 2);
      ctx.fillStyle = '#3d3d3d';
      ctx.fillRect(ox + 3, oy + 4, 4, 8);
      ctx.fillStyle = '#c4c4c4';
      ctx.fillRect(ox + 9, oy + 5, 4, 7);
      break;
    case 'furnace_side':
      fillNoisy(ctx, ox, oy, [110, 110, 110], 14, 18);
      ctx.fillStyle = '#222222';
      ctx.fillRect(ox + 3, oy + 3, 10, 4);
      ctx.fillRect(ox + 4, oy + 9, 8, 5);
      ctx.fillStyle = '#ff7b29';
      ctx.fillRect(ox + 5, oy + 11, 6, 2);
      break;
    case 'brick':
      fillNoisy(ctx, ox, oy, [162, 74, 56], 14, 19);
      ctx.fillStyle = '#d8cfc4';
      for (let y = 0; y < TILE_SIZE; y += 4) {
        ctx.fillRect(ox, oy + y, TILE_SIZE, 1);
      }
      ctx.fillRect(ox + 4, oy, 1, 4);
      ctx.fillRect(ox + 12, oy, 1, 4);
      ctx.fillRect(ox + 8, oy + 4, 1, 4);
      ctx.fillRect(ox + 4, oy + 8, 1, 4);
      ctx.fillRect(ox + 12, oy + 8, 1, 4);
      ctx.fillRect(ox + 8, oy + 12, 1, 4);
      break;
    case 'snow':
      fillNoisy(ctx, ox, oy, [238, 247, 255], 8, 20);
      break;
    case 'bedrock':
      fillNoisy(ctx, ox, oy, [48, 48, 48], 26, 21);
      break;
    case 'coral_pink':
      fillNoisy(ctx, ox, oy, [240, 105, 165], 24, 22);
      break;
    case 'coral_blue':
      fillNoisy(ctx, ox, oy, [68, 168, 245], 24, 23);
      break;
    case 'seagrass':
      ctx.clearRect(ox, oy, TILE_SIZE, TILE_SIZE);
      ctx.fillStyle = '#26a662';
      ctx.fillRect(ox + 3, oy + 4, 2, 12);
      ctx.fillRect(ox + 7, oy + 2, 2, 14);
      ctx.fillRect(ox + 11, oy + 5, 2, 11);
      ctx.fillStyle = '#4ad184';
      ctx.fillRect(ox + 5, oy + 6, 2, 10);
      break;
    case 'torch':
      ctx.clearRect(ox, oy, TILE_SIZE, TILE_SIZE);
      ctx.fillStyle = '#7d5228';
      ctx.fillRect(ox + 7, oy + 6, 2, 10);
      ctx.fillStyle = '#ff9c1a';
      ctx.fillRect(ox + 6, oy + 3, 4, 4);
      ctx.fillStyle = '#fff08a';
      ctx.fillRect(ox + 7, oy + 4, 2, 2);
      break;
    case 'wool_white':
      fillNoisy(ctx, ox, oy, [240, 240, 238], 10, 24);
      break;
    case 'wool_red':
      fillNoisy(ctx, ox, oy, [198, 52, 52], 14, 25);
      break;
    case 'flower_red':
      ctx.clearRect(ox, oy, TILE_SIZE, TILE_SIZE);
      ctx.fillStyle = '#2e8c32';
      ctx.fillRect(ox + 7, oy + 8, 2, 8);
      ctx.fillStyle = '#e83535';
      ctx.fillRect(ox + 5, oy + 4, 6, 5);
      ctx.fillStyle = '#ff8a8a';
      ctx.fillRect(ox + 7, oy + 5, 2, 2);
      break;
    case 'flower_yellow':
      ctx.clearRect(ox, oy, TILE_SIZE, TILE_SIZE);
      ctx.fillStyle = '#2e8c32';
      ctx.fillRect(ox + 7, oy + 8, 2, 8);
      ctx.fillStyle = '#ffd933';
      ctx.fillRect(ox + 5, oy + 4, 6, 5);
      ctx.fillStyle = '#fff59d';
      ctx.fillRect(ox + 7, oy + 5, 2, 2);
      break;
    case 'sandstone':
      fillNoisy(ctx, ox, oy, [214, 196, 136], 12, 26);
      ctx.fillStyle = 'rgba(165, 144, 88, 0.45)';
      ctx.fillRect(ox, oy + 4, TILE_SIZE, 1);
      ctx.fillRect(ox, oy + 11, TILE_SIZE, 1);
      break;
    default:
      break;
  }
}

export function createTextureAtlas(): TextureAtlas {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * TILE_SIZE;
  canvas.height = ATLAS_ROWS * TILE_SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const indexMap = new Map<string, { col: number; row: number }>();
  const dataUrlMap = new Map<string, string>();

  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = TILE_SIZE;
  tileCanvas.height = TILE_SIZE;
  const tileCtx = tileCanvas.getContext('2d')!;

  TEXTURE_NAMES.forEach((name, idx) => {
    const col = idx % ATLAS_COLS;
    const row = Math.floor(idx / ATLAS_COLS);
    indexMap.set(name, { col, row });
    drawTile(ctx, name, col * TILE_SIZE, row * TILE_SIZE);

    tileCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    tileCtx.drawImage(canvas, col * TILE_SIZE, row * TILE_SIZE, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
    dataUrlMap.set(name, tileCanvas.toDataURL());
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const eps = 0.001;
  return {
    texture,
    getUV(name: string) {
      const pos = indexMap.get(name) ?? { col: 0, row: 0 };
      const u0 = pos.col / ATLAS_COLS + eps;
      const u1 = (pos.col + 1) / ATLAS_COLS - eps;
      // Three.js V=0 is bottom of canvas, V=1 is top
      const v1 = 1 - pos.row / ATLAS_ROWS - eps;
      const v0 = 1 - (pos.row + 1) / ATLAS_ROWS + eps;
      return { u0, v0, u1, v1 };
    },
    getTileDataUrl(name: string) {
      return dataUrlMap.get(name) ?? '';
    },
  };
}
