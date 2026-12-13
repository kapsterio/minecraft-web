import * as THREE from 'three';
import { BLOCKS } from './blocks';
import { Noise2D } from './noise';
import { TextureAtlas } from './textures';
import { BiomeType, BlockType } from './types';

export const CHUNK_SIZE = 16;
export const WORLD_HEIGHT = 64;
export const SEA_LEVEL = 20;

interface ChunkData {
  cx: number;
  cz: number;
  blocks: Uint8Array;
  solidMesh: THREE.Mesh | null;
  waterMesh: THREE.Mesh | null;
  dirty: boolean;
}

export interface RaycastHit {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  block: BlockType;
  distance: number;
}

// Face definitions: normal, 4 vertices (CCW), shade multiplier
const FACES: {
  dir: [number, number, number];
  corners: [number, number, number][];
  faceType: 'top' | 'bottom' | 'side';
  shade: number;
}[] = [
  {
    // +Y top
    dir: [0, 1, 0],
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
    faceType: 'top',
    shade: 1.0,
  },
  {
    // -Y bottom
    dir: [0, -1, 0],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    faceType: 'bottom',
    shade: 0.55,
  },
  {
    // +X right
    dir: [1, 0, 0],
    corners: [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
    faceType: 'side',
    shade: 0.82,
  },
  {
    // -X left
    dir: [-1, 0, 0],
    corners: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
    faceType: 'side',
    shade: 0.82,
  },
  {
    // +Z front
    dir: [0, 0, 1],
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    faceType: 'side',
    shade: 0.9,
  },
  {
    // -Z back
    dir: [0, 0, -1],
    corners: [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    faceType: 'side',
    shade: 0.76,
  },
];

function chunkKey(cx: number, cz: number): number {
  return (cx + 100000) * 200001 + (cz + 100000);
}

function posKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export class VoxelWorld {
  public seed: number;
  public readonly group = new THREE.Group();
  private chunks = new Map<number, ChunkData>();
  private dirtyChunks = new Set<number>();
  private activeKeys = new Set<number>();
  private lastCenterCx: number | null = null;
  private lastCenterCz: number | null = null;
  private lastRenderDistance = -1;
  private cachedChunkCx = NaN;
  private cachedChunkCz = NaN;
  private cachedChunk: ChunkData | null = null;
  private modifiedBlocks = new Map<string, BlockType>();
  private heightNoise: Noise2D;
  private biomeNoise: Noise2D;
  private detailNoise: Noise2D;
  private treeNoise: Noise2D;
  private atlas: TextureAtlas;
  private solidMaterial: THREE.MeshLambertMaterial;
  private waterMaterial: THREE.MeshLambertMaterial;

  constructor(seed: number, atlas: TextureAtlas) {
    this.seed = seed;
    this.atlas = atlas;
    this.heightNoise = new Noise2D(seed);
    this.biomeNoise = new Noise2D(seed + 1013);
    this.detailNoise = new Noise2D(seed + 2027);
    this.treeNoise = new Noise2D(seed + 3037);

    this.solidMaterial = new THREE.MeshLambertMaterial({
      map: atlas.texture,
      vertexColors: true,
      alphaTest: 0.3,
      side: THREE.FrontSide,
    });

    this.waterMaterial = new THREE.MeshLambertMaterial({
      map: atlas.texture,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }

  public getBiomeAt(wx: number, wz: number): BiomeType {
    const h = this.getTerrainHeight(wx, wz);
    if (h < SEA_LEVEL - 1) return 'ocean';
    if (h <= SEA_LEVEL + 1) return 'beach';
    const temp = this.biomeNoise.fbm(wx * 0.008, wz * 0.008, 2);
    if (h > 34 || temp < -0.32) return 'snow';
    if (temp > 0.3) return 'desert';
    if (temp > -0.05) return 'forest';
    return 'plains';
  }

  public getTerrainHeight(wx: number, wz: number): number {
    // Shape spawn area: nice green peninsula around (0,0) and calm ocean to the east (+X > 18)
    const distFromSpawn = Math.hypot(wx, wz);
    const continent = this.heightNoise.fbm(wx * 0.014, wz * 0.014, 4);
    const hills = this.detailNoise.fbm(wx * 0.045, wz * 0.045, 3);

    let h = SEA_LEVEL + 2 + continent * 18 + hills * 5;

    // Guarantee gentle spawn meadow near (0,0) and a gorgeous ocean bay nearby at +X
    if (distFromSpawn < 24) {
      const blend = 1 - distFromSpawn / 24;
      const targetSpawnH = SEA_LEVEL + 4 + hills * 2;
      h = h * (1 - blend) + targetSpawnH * blend;
    }

    const distToBay = Math.hypot(wx - 34, wz - 6);
    if (distToBay < 26) {
      const blend = Math.pow(1 - distToBay / 26, 1.3);
      const bayDepth = SEA_LEVEL - 8 + hills * 2;
      h = h * (1 - blend) + bayDepth * blend;
    }

    return Math.max(4, Math.min(WORLD_HEIGHT - 10, Math.floor(h)));
  }

  private getIndex(lx: number, y: number, lz: number): number {
    return (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
  }

  private ensureChunk(cx: number, cz: number): ChunkData {
    const key = chunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (chunk) return chunk;

    const blocks = new Uint8Array(CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE);
    chunk = { cx, cz, blocks, solidMesh: null, waterMesh: null, dirty: true };
    this.generateChunk(chunk);
    this.chunks.set(key, chunk);
    this.dirtyChunks.add(key);
    if (cx === this.cachedChunkCx && cz === this.cachedChunkCz) {
      this.cachedChunk = chunk;
    }

    // Apply any saved player modifications in this chunk
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let y = 0; y < WORLD_HEIGHT; y++) {
          const mod = this.modifiedBlocks.get(posKey(startX + lx, y, startZ + lz));
          if (mod !== undefined) {
            blocks[this.getIndex(lx, y, lz)] = mod;
          }
        }
      }
    }

    return chunk;
  }

  private generateChunk(chunk: ChunkData) {
    const { cx, cz, blocks } = chunk;
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;

    const treePositions: { lx: number; y: number; lz: number }[] = [];

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = startX + lx;
        const wz = startZ + lz;
        const h = this.getTerrainHeight(wx, wz);
        const biome = this.getBiomeAt(wx, wz);

        for (let y = 0; y < WORLD_HEIGHT; y++) {
          let bt = BlockType.Air;
          if (y === 0) {
            bt = BlockType.Bedrock;
          } else if (y < h - 3) {
            bt = BlockType.Stone;
            // Ores
            const oreHash = Math.abs(Math.sin(wx * 12.9898 + y * 78.233 + wz * 37.719) * 43758.5453) % 1;
            if (y < 14 && oreHash < 0.012) bt = BlockType.DiamondOre;
            else if (y < 20 && oreHash < 0.022) bt = BlockType.GoldOre;
            else if (y < 32 && oreHash < 0.05) bt = BlockType.IronOre;
            else if (oreHash < 0.08) bt = BlockType.CoalOre;
          } else if (y < h) {
            if (biome === 'desert' || biome === 'beach' || biome === 'ocean') {
              bt = y < h - 1 ? BlockType.Sandstone : BlockType.Sand;
            } else {
              bt = BlockType.Dirt;
            }
          } else if (y === h) {
            if (biome === 'ocean' || biome === 'beach' || biome === 'desert') {
              bt = BlockType.Sand;
            } else if (biome === 'snow') {
              bt = BlockType.Snow;
            } else {
              bt = BlockType.Grass;
            }
          } else if (y <= SEA_LEVEL) {
            bt = BlockType.Water;
          }

          blocks[this.getIndex(lx, y, lz)] = bt;
        }

        // Underwater coral & seagrass (peaceful colorful ocean!)
        if (biome === 'ocean' && h < SEA_LEVEL - 2) {
          const seaVal = this.treeNoise.noise(wx * 0.45, wz * 0.45);
          if (seaVal > 0.25) {
            blocks[this.getIndex(lx, h + 1, lz)] = BlockType.CoralPink;
          } else if (seaVal < -0.25) {
            blocks[this.getIndex(lx, h + 1, lz)] = BlockType.CoralBlue;
          } else if (Math.abs(seaVal) < 0.05) {
            blocks[this.getIndex(lx, h + 1, lz)] = BlockType.Seagrass;
          }
        }

        // Trees & flowers on land
        if ((biome === 'forest' || biome === 'plains') && h > SEA_LEVEL + 1 && lx >= 2 && lx <= CHUNK_SIZE - 3 && lz >= 2 && lz <= CHUNK_SIZE - 3) {
          const distSpawn = Math.hypot(wx, wz);
          const tVal = this.treeNoise.noise(wx * 0.55, wz * 0.55);
          const threshold = biome === 'forest' ? 0.24 : 0.34;
          if (tVal > threshold && distSpawn > 3.5) {
            treePositions.push({ lx, y: h + 1, lz });
          } else {
            const fVal = this.detailNoise.noise(wx * 0.9, wz * 0.9);
            if (fVal > 0.32) {
              blocks[this.getIndex(lx, h + 1, lz)] = BlockType.FlowerRed;
            } else if (fVal < -0.32) {
              blocks[this.getIndex(lx, h + 1, lz)] = BlockType.FlowerYellow;
            }
          }
        }
      }
    }

    // Place trees
    for (const tree of treePositions) {
      const trunkH = 4 + ((tree.lx + tree.lz) % 2);
      for (let ty = 0; ty < trunkH; ty++) {
        if (tree.y + ty < WORLD_HEIGHT - 2) {
          blocks[this.getIndex(tree.lx, tree.y + ty, tree.lz)] = BlockType.OakLog;
        }
      }
      const leafBase = tree.y + trunkH - 2;
      for (let dy = 0; dy <= 2; dy++) {
        const radius = dy === 2 ? 1 : 2;
        for (let dx = -radius; dx <= radius; dx++) {
          for (let dz = -radius; dz <= radius; dz++) {
            if (Math.abs(dx) === 2 && Math.abs(dz) === 2 && dy === 1) continue;
            const nx = tree.lx + dx;
            const ny = leafBase + dy;
            const nz = tree.lz + dz;
            if (nx >= 0 && nx < CHUNK_SIZE && nz >= 0 && nz < CHUNK_SIZE && ny < WORLD_HEIGHT) {
              const idx = this.getIndex(nx, ny, nz);
              if (blocks[idx] === BlockType.Air) {
                blocks[idx] = BlockType.OakLeaves;
              }
            }
          }
        }
      }
    }
  }

  public getBlock(wx: number, wy: number, wz: number): BlockType {
    const y = Math.floor(wy);
    if (y < 0 || y >= WORLD_HEIGHT) return BlockType.Air;
    const x = Math.floor(wx);
    const z = Math.floor(wz);
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    let chunk: ChunkData | undefined | null;
    if (cx === this.cachedChunkCx && cz === this.cachedChunkCz) {
      chunk = this.cachedChunk;
    } else {
      chunk = this.chunks.get(chunkKey(cx, cz)) ?? null;
      this.cachedChunkCx = cx;
      this.cachedChunkCz = cz;
      this.cachedChunk = chunk;
    }
    if (!chunk) return BlockType.Air;
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    return chunk.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] as BlockType;
  }

  public setBlock(wx: number, wy: number, wz: number, block: BlockType, recordDiff = true): boolean {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    if (y < 1 || y >= WORLD_HEIGHT - 1) return false;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.ensureChunk(cx, cz);
    const lx = ((x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    chunk.blocks[this.getIndex(lx, y, lz)] = block;
    chunk.dirty = true;
    this.dirtyChunks.add(chunkKey(cx, cz));

    if (recordDiff) {
      this.modifiedBlocks.set(posKey(x, y, z), block);
    }

    // Mark neighbor chunks dirty if on edge
    if (lx === 0) this.markDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.markDirty(cx + 1, cz);
    if (lz === 0) this.markDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.markDirty(cx, cz + 1);
    return true;
  }

  /**
   * Apply a block update received from the multiplayer server without eagerly
   * generating distant unloaded chunks.
   */
  public applyRemoteBlock(wx: number, wy: number, wz: number, block: BlockType): boolean {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    if (y < 1 || y >= WORLD_HEIGHT - 1) return false;

    this.modifiedBlocks.set(posKey(x, y, z), block);

    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (chunk) {
      const lx = ((x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
      const lz = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
      chunk.blocks[this.getIndex(lx, y, lz)] = block;
      chunk.dirty = true;
      this.dirtyChunks.add(chunkKey(cx, cz));
      if (lx === 0) this.markDirty(cx - 1, cz);
      if (lx === CHUNK_SIZE - 1) this.markDirty(cx + 1, cz);
      if (lz === 0) this.markDirty(cx, cz - 1);
      if (lz === CHUNK_SIZE - 1) this.markDirty(cx, cz + 1);
    }
    return true;
  }

  private markDirty(cx: number, cz: number) {
    const key = chunkKey(cx, cz);
    const c = this.chunks.get(key);
    if (c) {
      c.dirty = true;
      this.dirtyChunks.add(key);
    }
  }

  public isSolid(wx: number, wy: number, wz: number): boolean {
    const bt = this.getBlock(wx, wy, wz);
    if (bt === BlockType.Air) return false;
    return !BLOCKS[bt].nonSolid;
  }

  public isWater(wx: number, wy: number, wz: number): boolean {
    return this.getBlock(wx, wy, wz) === BlockType.Water;
  }

  public getSurfaceY(wx: number, wz: number): number {
    const x = Math.floor(wx);
    const z = Math.floor(wz);
    for (let y = WORLD_HEIGHT - 2; y >= 1; y--) {
      const bt = this.getBlock(x, y, z);
      if (bt !== BlockType.Air && !BLOCKS[bt].nonSolid) {
        return y + 1;
      }
    }
    return SEA_LEVEL + 2;
  }

  public updateChunksAround(px: number, pz: number, renderDistance = 4) {
    const pcx = Math.floor(px / CHUNK_SIZE);
    const pcz = Math.floor(pz / CHUNK_SIZE);
    const centerChanged =
      pcx !== this.lastCenterCx ||
      pcz !== this.lastCenterCz ||
      renderDistance !== this.lastRenderDistance;

    // Fast path: player stayed in the same chunk and nothing needs rebuilding
    if (!centerChanged && this.dirtyChunks.size === 0) {
      return;
    }

    if (centerChanged) {
      this.lastCenterCx = pcx;
      this.lastCenterCz = pcz;
      this.lastRenderDistance = renderDistance;
      this.activeKeys.clear();

      const maxDistSq = renderDistance * renderDistance + 2;
      for (let dx = -renderDistance; dx <= renderDistance; dx++) {
        for (let dz = -renderDistance; dz <= renderDistance; dz++) {
          if (dx * dx + dz * dz > maxDistSq) continue;
          const cx = pcx + dx;
          const cz = pcz + dz;
          this.activeKeys.add(chunkKey(cx, cz));
          this.ensureChunk(cx, cz);
        }
      }

      // Hide distant chunks and dispose very far chunks to keep memory bounded (important on iPad)
      const unloadDist = renderDistance + 3;
      const unloadDistSq = unloadDist * unloadDist;
      for (const [key, chunk] of this.chunks.entries()) {
        const visible = this.activeKeys.has(key);
        if (!visible) {
          const dcx = chunk.cx - pcx;
          const dcz = chunk.cz - pcz;
          if (dcx * dcx + dcz * dcz > unloadDistSq) {
            if (chunk.solidMesh) {
              this.group.remove(chunk.solidMesh);
              chunk.solidMesh.geometry.dispose();
              chunk.solidMesh = null;
            }
            if (chunk.waterMesh) {
              this.group.remove(chunk.waterMesh);
              chunk.waterMesh.geometry.dispose();
              chunk.waterMesh = null;
            }
            this.chunks.delete(key);
            this.dirtyChunks.delete(key);
            if (this.cachedChunk === chunk) {
              this.cachedChunkCx = NaN;
              this.cachedChunkCz = NaN;
              this.cachedChunk = null;
            }
            continue;
          }
        }
        if (chunk.solidMesh) chunk.solidMesh.visible = visible;
        if (chunk.waterMesh) chunk.waterMesh.visible = visible;
      }
    }

    // Rebuild at most 3 dirty visible chunks per frame for smooth frame pacing
    if (this.dirtyChunks.size > 0) {
      let built = 0;
      for (const key of this.dirtyChunks) {
        if (!this.activeKeys.has(key)) continue;
        const chunk = this.chunks.get(key);
        if (chunk && chunk.dirty) {
          this.buildChunkMesh(chunk);
          chunk.dirty = false;
          this.dirtyChunks.delete(key);
          built++;
          if (built >= 3) break;
        } else {
          this.dirtyChunks.delete(key);
        }
      }
    }
  }

  public rebuildAllDirtyImmediate() {
    for (const key of Array.from(this.dirtyChunks)) {
      const chunk = this.chunks.get(key);
      if (chunk && chunk.dirty) {
        this.buildChunkMesh(chunk);
        chunk.dirty = false;
      }
      this.dirtyChunks.delete(key);
    }
  }

  private buildChunkMesh(chunk: ChunkData) {
    if (chunk.solidMesh) {
      this.group.remove(chunk.solidMesh);
      chunk.solidMesh.geometry.dispose();
      chunk.solidMesh = null;
    }
    if (chunk.waterMesh) {
      this.group.remove(chunk.waterMesh);
      chunk.waterMesh.geometry.dispose();
      chunk.waterMesh = null;
    }

    const sPos: number[] = [];
    const sNorm: number[] = [];
    const sUv: number[] = [];
    const sCol: number[] = [];
    const sIdx: number[] = [];

    const wPos: number[] = [];
    const wNorm: number[] = [];
    const wUv: number[] = [];
    const wCol: number[] = [];
    const wIdx: number[] = [];

    const startX = chunk.cx * CHUNK_SIZE;
    const startZ = chunk.cz * CHUNK_SIZE;
    const blocks = chunk.blocks;
    const chunkPX = this.chunks.get(chunkKey(chunk.cx + 1, chunk.cz))?.blocks ?? null;
    const chunkNX = this.chunks.get(chunkKey(chunk.cx - 1, chunk.cz))?.blocks ?? null;
    const chunkPZ = this.chunks.get(chunkKey(chunk.cx, chunk.cz + 1))?.blocks ?? null;
    const chunkNZ = this.chunks.get(chunkKey(chunk.cx, chunk.cz - 1))?.blocks ?? null;

    const getFastBlock = (lx: number, y: number, lz: number): BlockType => {
      if (y < 0 || y >= WORLD_HEIGHT) return BlockType.Air;
      if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
        return blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] as BlockType;
      }
      if (lz >= 0 && lz < CHUNK_SIZE) {
        if (lx === CHUNK_SIZE && chunkPX) return chunkPX[(y * CHUNK_SIZE + lz) * CHUNK_SIZE] as BlockType;
        if (lx === -1 && chunkNX) return chunkNX[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + (CHUNK_SIZE - 1)] as BlockType;
      }
      if (lx >= 0 && lx < CHUNK_SIZE) {
        if (lz === CHUNK_SIZE && chunkPZ) return chunkPZ[y * CHUNK_SIZE * CHUNK_SIZE + lx] as BlockType;
        if (lz === -1 && chunkNZ) return chunkNZ[(y * CHUNK_SIZE + (CHUNK_SIZE - 1)) * CHUNK_SIZE + lx] as BlockType;
      }
      return this.getBlock(startX + lx, y, startZ + lz);
    };

    const isFastSolid = (lx: number, y: number, lz: number): boolean => {
      const bt = getFastBlock(lx, y, lz);
      return bt !== BlockType.Air && !BLOCKS[bt].nonSolid;
    };

    const pushCrossPlant = (wx: number, y: number, wz: number, texName: string) => {
      const uv = this.atlas.getUV(texName);
      const quads: [number, number, number][][] = [
        [
          [0.15, 0, 0.15],
          [0.85, 0, 0.85],
          [0.85, 0.9, 0.85],
          [0.15, 0.9, 0.15],
        ],
        [
          [0.85, 0, 0.85],
          [0.15, 0, 0.15],
          [0.15, 0.9, 0.15],
          [0.85, 0.9, 0.85],
        ],
        [
          [0.85, 0, 0.15],
          [0.15, 0, 0.85],
          [0.15, 0.9, 0.85],
          [0.85, 0.9, 0.15],
        ],
        [
          [0.15, 0, 0.85],
          [0.85, 0, 0.15],
          [0.85, 0.9, 0.15],
          [0.15, 0.9, 0.85],
        ],
      ];
      for (const q of quads) {
        const base = sPos.length / 3;
        for (const c of q) {
          sPos.push(wx + c[0], y + c[1], wz + c[2]);
          sNorm.push(0, 1, 0);
          sCol.push(0.95, 0.95, 0.95);
        }
        sUv.push(uv.u0, uv.v0, uv.u1, uv.v0, uv.u1, uv.v1, uv.u0, uv.v1);
        sIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    };

    for (let y = 0; y < WORLD_HEIGHT; y++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const bt = chunk.blocks[this.getIndex(lx, y, lz)] as BlockType;
          if (bt === BlockType.Air) continue;
          const def = BLOCKS[bt];
          const wx = startX + lx;
          const wz = startZ + lz;

          // Cross-shaped non-solid blocks (flowers, seagrass, torch)
          if (
            bt === BlockType.FlowerRed ||
            bt === BlockType.FlowerYellow ||
            bt === BlockType.Seagrass ||
            bt === BlockType.Torch
          ) {
            pushCrossPlant(wx, y, wz, def.textures.side);
            continue;
          }

          const isWater = bt === BlockType.Water;

          for (const face of FACES) {
            const nlx = lx + face.dir[0];
            const ny = y + face.dir[1];
            const nlz = lz + face.dir[2];
            const neighbor = getFastBlock(nlx, ny, nlz);

            if (isWater) {
              if (neighbor === BlockType.Water) continue;
              if (neighbor !== BlockType.Air && !BLOCKS[neighbor].transparent) continue;
            } else {
              if (neighbor !== BlockType.Air) {
                const nDef = BLOCKS[neighbor];
                if (!nDef.transparent) continue;
                if (bt === BlockType.Glass && neighbor === BlockType.Glass) continue;
              }
            }

            const texName = def.textures[face.faceType];
            const uv = this.atlas.getUV(texName);

            const posArr = isWater ? wPos : sPos;
            const normArr = isWater ? wNorm : sNorm;
            const uvArr = isWater ? wUv : sUv;
            const colArr = isWater ? wCol : sCol;
            const idxArr = isWater ? wIdx : sIdx;

            const waterTopOpen = isWater && getFastBlock(lx, y + 1, lz) !== BlockType.Water;
            const base = posArr.length / 3;
            for (const c of face.corners) {
              let cy = c[1];
              if (waterTopOpen && cy === 1) {
                cy = 0.88;
              }
              posArr.push(wx + c[0], y + cy, wz + c[2]);
              normArr.push(face.dir[0], face.dir[1], face.dir[2]);

              // Subtle AO for top/side faces
              let ao = face.shade;
              if (!isWater && face.faceType === 'top') {
                const ox = c[0] === 0 ? -1 : 1;
                const oz = c[2] === 0 ? -1 : 1;
                const s1 = isFastSolid(lx + ox, y + 1, lz) ? 1 : 0;
                const s2 = isFastSolid(lx, y + 1, lz + oz) ? 1 : 0;
                const s3 = isFastSolid(lx + ox, y + 1, lz + oz) ? 1 : 0;
                const occ = s1 && s2 ? 3 : s1 + s2 + s3;
                ao *= 1 - occ * 0.12;
              }
              colArr.push(ao, ao, ao);
            }

            if (face.faceType === 'side') {
              uvArr.push(uv.u0, uv.v0, uv.u1, uv.v0, uv.u1, uv.v1, uv.u0, uv.v1);
            } else {
              uvArr.push(uv.u0, uv.v0, uv.u1, uv.v0, uv.u1, uv.v1, uv.u0, uv.v1);
            }
            idxArr.push(base, base + 1, base + 2, base, base + 2, base + 3);
          }
        }
      }
    }

    if (sPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(sNorm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(sCol, 3));
      geo.setIndex(sIdx);
      const mesh = new THREE.Mesh(geo, this.solidMaterial);
      mesh.frustumCulled = true;
      this.group.add(mesh);
      chunk.solidMesh = mesh;
    }

    if (wPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(wNorm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(wUv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(wCol, 3));
      geo.setIndex(wIdx);
      const mesh = new THREE.Mesh(geo, this.waterMaterial);
      mesh.frustumCulled = true;
      mesh.renderOrder = 2;
      this.group.add(mesh);
      chunk.waterMesh = mesh;
    }
  }

  public raycast(origin: THREE.Vector3, direction: THREE.Vector3, maxDist = 6.5): RaycastHit | null {
    // 3D DDA traversal
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);

    const dx = direction.x;
    const dy = direction.y;
    const dz = direction.z;

    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;

    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : 1e9;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : 1e9;
    const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : 1e9;

    let tMaxX = dx !== 0 ? ((dx > 0 ? x + 1 - origin.x : origin.x - x) * tDeltaX) : 1e9;
    let tMaxY = dy !== 0 ? ((dy > 0 ? y + 1 - origin.y : origin.y - y) * tDeltaY) : 1e9;
    let tMaxZ = dz !== 0 ? ((dz > 0 ? z + 1 - origin.z : origin.z - z) * tDeltaZ) : 1e9;

    let nx = 0;
    let ny = 0;
    let nz = 0;
    let dist = 0;

    for (let i = 0; i < 64; i++) {
      if (dist > maxDist) break;
      const bt = this.getBlock(x, y, z);
      if (bt !== BlockType.Air && bt !== BlockType.Water) {
        return { x, y, z, nx, ny, nz, block: bt, distance: dist };
      }

      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        dist = tMaxX;
        tMaxX += tDeltaX;
        x += stepX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tMaxY < tMaxZ) {
        dist = tMaxY;
        tMaxY += tDeltaY;
        y += stepY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        dist = tMaxZ;
        tMaxZ += tDeltaZ;
        z += stepZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
    return null;
  }

  public serializeDiffs(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, v] of this.modifiedBlocks.entries()) {
      out[k] = v;
    }
    return out;
  }

  public loadDiffs(diffs: Record<string, number>) {
    this.modifiedBlocks.clear();
    for (const [k, v] of Object.entries(diffs)) {
      const parts = k.split(',');
      if (parts.length !== 3) continue;
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      const z = Number(parts[2]);
      if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) continue;
      if (y < 1 || y >= WORLD_HEIGHT - 1) continue;

      const bt = v as BlockType;
      this.modifiedBlocks.set(k, bt);

      const cx = Math.floor(x / CHUNK_SIZE);
      const cz = Math.floor(z / CHUNK_SIZE);
      const chunk = this.chunks.get(chunkKey(cx, cz));
      if (chunk) {
        const lx = ((x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
        const lz = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
        chunk.blocks[this.getIndex(lx, y, lz)] = bt;
        chunk.dirty = true;
        this.dirtyChunks.add(chunkKey(cx, cz));
        if (lx === 0) this.markDirty(cx - 1, cz);
        if (lx === CHUNK_SIZE - 1) this.markDirty(cx + 1, cz);
        if (lz === 0) this.markDirty(cx, cz - 1);
        if (lz === CHUNK_SIZE - 1) this.markDirty(cx, cz + 1);
      }
    }
  }

  public setSeed(newSeed: number) {
    if (this.seed !== newSeed) {
      this.seed = newSeed;
      this.heightNoise = new Noise2D(newSeed);
      this.biomeNoise = new Noise2D(newSeed + 1013);
      this.detailNoise = new Noise2D(newSeed + 2027);
      this.treeNoise = new Noise2D(newSeed + 3037);
    }
    this.resetWorld();
  }

  public resetWorld() {
    this.modifiedBlocks.clear();
    for (const chunk of this.chunks.values()) {
      if (chunk.solidMesh) {
        this.group.remove(chunk.solidMesh);
        chunk.solidMesh.geometry.dispose();
        chunk.solidMesh = null;
      }
      if (chunk.waterMesh) {
        this.group.remove(chunk.waterMesh);
        chunk.waterMesh.geometry.dispose();
        chunk.waterMesh = null;
      }
    }
    this.chunks.clear();
    this.dirtyChunks.clear();
    this.activeKeys.clear();
    this.lastCenterCx = null;
    this.lastCenterCz = null;
    this.lastRenderDistance = -1;
    this.cachedChunkCx = NaN;
    this.cachedChunkCz = NaN;
    this.cachedChunk = null;
  }
}
