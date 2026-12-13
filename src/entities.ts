import * as THREE from 'three';
import { ITEMS } from './blocks';
import { sound } from './audio';
import { GameMode, ItemId, PetSpecies, PetSummary, SharedPetData } from './types';
import { SEA_LEVEL, VoxelWorld } from './world';

const PET_DEFAULT_NAMES: Record<PetSpecies, string[]> = {
  dog: ['豆豆', '旺财', '布丁', '可乐', '柴柴'],
  cat: ['咪咪', '汤圆', '奶糖', '橘座', '麻薯'],
  fox: ['小橘', '阿狸', '红豆', '栗子', '枫叶'],
  rabbit: ['雪球', '团子', '糯米', '年糕', '棉花'],
};

const COLLAR_COLORS = ['#ff4d6d', '#38bdf8', '#facc15', '#a855f7', '#4ade80'];

export interface FloatingParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export interface PetEntity {
  id: string;
  species: PetSpecies;
  name: string;
  tamed: boolean;
  sitting: boolean;
  hearts: number;
  collarColor: string;
  mesh: THREE.Group;
  collarMesh: THREE.Mesh;
  legs: THREE.Mesh[];
  tail: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  wanderTimer: number;
  wanderDir: THREE.Vector2;
  animTime: number;
  ownerId?: string;
  ownerName?: string;
  isRemote?: boolean;
  targetPos?: THREE.Vector3;
  targetYaw?: number;
}

interface SeaCreature {
  kind: 'fish' | 'turtle' | 'dolphin';
  mesh: THREE.Group;
  tail: THREE.Mesh;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  turnTimer: number;
  animTime: number;
  targetY: number;
}

interface LandMob {
  id: string;
  kind: 'sheep' | 'zombie';
  mesh: THREE.Group;
  legs: THREE.Mesh[];
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  hurtTimer: number;
  isHurtFlashing: boolean;
  attackCooldown: number;
  wanderTimer: number;
  wanderDir: THREE.Vector2;
  animTime: number;
  ownerId?: string;
  ownerName?: string;
  isRemote?: boolean;
  targetPos?: THREE.Vector3;
  targetYaw?: number;
}

const SHARED_UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const SHARED_LAMBERT_MATERIALS = new Map<string, THREE.MeshLambertMaterial>();
const SHARED_PARTICLE_MATERIALS = new Map<string, THREE.MeshBasicMaterial>();
const SHARED_MATERIAL_SET = new Set<THREE.Material>();

const _tmpCenter = new THREE.Vector3();
const _tmpToTarget = new THREE.Vector3();

function getSharedLambertMaterial(color: string | number): THREE.MeshLambertMaterial {
  const key = String(color);
  let mat = SHARED_LAMBERT_MATERIALS.get(key);
  if (!mat) {
    mat = new THREE.MeshLambertMaterial({ color });
    SHARED_LAMBERT_MATERIALS.set(key, mat);
    SHARED_MATERIAL_SET.add(mat);
  }
  return mat;
}

function getSharedParticleMaterial(color: string | number): THREE.MeshBasicMaterial {
  const key = String(color);
  let mat = SHARED_PARTICLE_MATERIALS.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color });
    SHARED_PARTICLE_MATERIALS.set(key, mat);
    SHARED_MATERIAL_SET.add(mat);
  }
  return mat;
}

function disposeObject3D(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      if (child.geometry !== SHARED_UNIT_BOX) {
        child.geometry.dispose();
      }
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => {
          if (!SHARED_MATERIAL_SET.has(m)) m.dispose();
        });
      } else if (!SHARED_MATERIAL_SET.has(child.material)) {
        child.material.dispose();
      }
    }
  });
}

function setMeshHurtTint(root: THREE.Group, hurt: boolean) {
  const hex = hurt ? 0x991111 : 0x000000;
  root.traverse((child) => {
    if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshLambertMaterial) {
      child.material.emissive.setHex(hex);
    }
  });
}

function makeBox(w: number, h: number, d: number, color: string | number, uniqueMaterial = false): THREE.Mesh {
  const mat = uniqueMaterial ? new THREE.MeshLambertMaterial({ color }) : getSharedLambertMaterial(color);
  const mesh = new THREE.Mesh(SHARED_UNIT_BOX, mat);
  mesh.scale.set(w, h, d);
  return mesh;
}

function buildPetMesh(species: PetSpecies, collarColor: string) {
  const root = new THREE.Group();
  const legs: THREE.Mesh[] = [];
  let tail: THREE.Mesh;
  let collarMesh: THREE.Mesh;

  if (species === 'dog') {
    const body = makeBox(0.5, 0.36, 0.78, '#d4a373');
    body.position.set(0, 0.42, 0);
    root.add(body);

    const head = makeBox(0.42, 0.38, 0.42, '#deb887');
    head.position.set(0, 0.62, 0.45);
    root.add(head);

    const snout = makeBox(0.22, 0.16, 0.16, '#f5e1c8');
    snout.position.set(0, 0.56, 0.68);
    root.add(snout);

    const nose = makeBox(0.08, 0.06, 0.04, '#222222');
    nose.position.set(0, 0.6, 0.76);
    root.add(nose);

    const eyeL = makeBox(0.06, 0.06, 0.03, '#1a1a1a');
    eyeL.position.set(0.11, 0.67, 0.66);
    const eyeR = eyeL.clone();
    eyeR.position.x = -0.11;
    root.add(eyeL, eyeR);

    const earL = makeBox(0.12, 0.18, 0.12, '#8b5e34');
    earL.position.set(0.18, 0.78, 0.42);
    const earR = earL.clone();
    earR.position.x = -0.18;
    root.add(earL, earR);

    collarMesh = makeBox(0.44, 0.1, 0.12, collarColor);
    collarMesh.position.set(0, 0.5, 0.32);
    collarMesh.visible = false;
    root.add(collarMesh);

    tail = makeBox(0.12, 0.12, 0.34, '#c28b59');
    tail.position.set(0, 0.52, -0.48);
    tail.rotation.x = 0.5;
    root.add(tail);

    const legCoords = [
      [0.15, 0.16, 0.25],
      [-0.15, 0.16, 0.25],
      [0.15, 0.16, -0.25],
      [-0.15, 0.16, -0.25],
    ];
    for (const [lx, ly, lz] of legCoords) {
      const leg = makeBox(0.13, 0.32, 0.13, '#b88655');
      leg.position.set(lx, ly, lz);
      root.add(leg);
      legs.push(leg);
    }
  } else if (species === 'cat') {
    const body = makeBox(0.38, 0.28, 0.68, '#f4a261');
    body.position.set(0, 0.34, 0);
    root.add(body);

    const head = makeBox(0.36, 0.32, 0.34, '#f6b278');
    head.position.set(0, 0.48, 0.4);
    root.add(head);

    const eyeL = makeBox(0.07, 0.06, 0.03, '#22c55e');
    eyeL.position.set(0.09, 0.51, 0.57);
    const eyeR = eyeL.clone();
    eyeR.position.x = -0.09;
    root.add(eyeL, eyeR);

    const nose = makeBox(0.07, 0.05, 0.03, '#ff8fab');
    nose.position.set(0, 0.45, 0.58);
    root.add(nose);

    const earL = makeBox(0.1, 0.14, 0.08, '#e76f51');
    earL.position.set(0.13, 0.68, 0.38);
    const earR = earL.clone();
    earR.position.x = -0.13;
    root.add(earL, earR);

    collarMesh = makeBox(0.38, 0.08, 0.1, collarColor);
    collarMesh.position.set(0, 0.4, 0.28);
    collarMesh.visible = false;
    root.add(collarMesh);

    tail = makeBox(0.08, 0.08, 0.44, '#e76f51');
    tail.position.set(0, 0.44, -0.46);
    tail.rotation.x = 0.7;
    root.add(tail);

    const legCoords = [
      [0.12, 0.13, 0.22],
      [-0.12, 0.13, 0.22],
      [0.12, 0.13, -0.22],
      [-0.12, 0.13, -0.22],
    ];
    for (const [lx, ly, lz] of legCoords) {
      const leg = makeBox(0.1, 0.26, 0.1, '#ffffff');
      leg.position.set(lx, ly, lz);
      root.add(leg);
      legs.push(leg);
    }
  } else if (species === 'fox') {
    const body = makeBox(0.42, 0.3, 0.72, '#e85d04');
    body.position.set(0, 0.34, 0);
    root.add(body);

    const head = makeBox(0.38, 0.32, 0.36, '#f48c06');
    head.position.set(0, 0.46, 0.42);
    root.add(head);

    const snout = makeBox(0.18, 0.12, 0.18, '#ffffff');
    snout.position.set(0, 0.4, 0.64);
    root.add(snout);

    const nose = makeBox(0.06, 0.05, 0.03, '#111111');
    nose.position.set(0, 0.43, 0.73);
    root.add(nose);

    const eyeL = makeBox(0.06, 0.06, 0.03, '#111111');
    eyeL.position.set(0.1, 0.5, 0.6);
    const eyeR = eyeL.clone();
    eyeR.position.x = -0.1;
    root.add(eyeL, eyeR);

    const earL = makeBox(0.1, 0.16, 0.08, '#9d0208');
    earL.position.set(0.14, 0.68, 0.38);
    const earR = earL.clone();
    earR.position.x = -0.14;
    root.add(earL, earR);

    collarMesh = makeBox(0.4, 0.08, 0.1, collarColor);
    collarMesh.position.set(0, 0.4, 0.29);
    collarMesh.visible = false;
    root.add(collarMesh);

    tail = makeBox(0.18, 0.18, 0.46, '#ffffff');
    tail.position.set(0, 0.36, -0.52);
    root.add(tail);

    const legCoords = [
      [0.13, 0.13, 0.22],
      [-0.13, 0.13, 0.22],
      [0.13, 0.13, -0.22],
      [-0.13, 0.13, -0.22],
    ];
    for (const [lx, ly, lz] of legCoords) {
      const leg = makeBox(0.1, 0.26, 0.1, '#2b2d42');
      leg.position.set(lx, ly, lz);
      root.add(leg);
      legs.push(leg);
    }
  } else {
    // rabbit
    const body = makeBox(0.36, 0.3, 0.46, '#f8fafc');
    body.position.set(0, 0.24, 0);
    root.add(body);

    const head = makeBox(0.3, 0.28, 0.3, '#ffffff');
    head.position.set(0, 0.42, 0.24);
    root.add(head);

    const earL = makeBox(0.08, 0.28, 0.08, '#fbcfe8');
    earL.position.set(0.08, 0.66, 0.22);
    const earR = earL.clone();
    earR.position.x = -0.08;
    root.add(earL, earR);

    const eyeL = makeBox(0.05, 0.05, 0.03, '#ef4444');
    eyeL.position.set(0.08, 0.45, 0.39);
    const eyeR = eyeL.clone();
    eyeR.position.x = -0.08;
    root.add(eyeL, eyeR);

    collarMesh = makeBox(0.32, 0.07, 0.1, collarColor);
    collarMesh.position.set(0, 0.34, 0.18);
    collarMesh.visible = false;
    root.add(collarMesh);

    tail = makeBox(0.14, 0.14, 0.14, '#ffffff');
    tail.position.set(0, 0.24, -0.27);
    root.add(tail);

    const legCoords = [
      [0.11, 0.08, 0.14],
      [-0.11, 0.08, 0.14],
      [0.11, 0.08, -0.14],
      [-0.11, 0.08, -0.14],
    ];
    for (const [lx, ly, lz] of legCoords) {
      const leg = makeBox(0.09, 0.16, 0.12, '#e2e8f0');
      leg.position.set(lx, ly, lz);
      root.add(leg);
      legs.push(leg);
    }
  }

  return { root, collarMesh, legs, tail };
}

function buildSeaCreatureMesh(kind: 'fish' | 'turtle' | 'dolphin') {
  const root = new THREE.Group();
  let tail: THREE.Mesh;

  if (kind === 'fish') {
    const isClown = Math.random() > 0.45;
    const body = makeBox(0.16, 0.22, 0.42, isClown ? '#ff7b00' : '#38bdf8');
    root.add(body);
    const stripe = makeBox(0.17, 0.23, 0.1, isClown ? '#ffffff' : '#fde047');
    root.add(stripe);
    tail = makeBox(0.06, 0.22, 0.18, isClown ? '#ff9f1c' : '#0284c7');
    tail.position.set(0, 0, -0.28);
    root.add(tail);
  } else if (kind === 'turtle') {
    const shell = makeBox(0.68, 0.24, 0.78, '#2d6a4f');
    root.add(shell);
    const head = makeBox(0.24, 0.2, 0.26, '#74c69d');
    head.position.set(0, 0, 0.48);
    root.add(head);
    const finL = makeBox(0.36, 0.07, 0.18, '#52b788');
    finL.position.set(0.46, -0.04, 0.15);
    const finR = finL.clone();
    finR.position.x = -0.46;
    root.add(finL, finR);
    tail = makeBox(0.12, 0.08, 0.18, '#52b788');
    tail.position.set(0, -0.04, -0.45);
    root.add(tail);
  } else {
    // dolphin
    const body = makeBox(0.44, 0.38, 1.15, '#90a4ae');
    root.add(body);
    const belly = makeBox(0.36, 0.12, 0.9, '#eceff1');
    belly.position.set(0, -0.16, 0);
    root.add(belly);
    const snout = makeBox(0.2, 0.14, 0.34, '#78909c');
    snout.position.set(0, -0.06, 0.72);
    root.add(snout);
    const dorsal = makeBox(0.08, 0.26, 0.28, '#607d8b');
    dorsal.position.set(0, 0.28, -0.05);
    root.add(dorsal);
    tail = makeBox(0.46, 0.08, 0.28, '#607d8b');
    tail.position.set(0, 0, -0.68);
    root.add(tail);
  }

  return { root, tail };
}

function buildLandMobMesh(kind: 'sheep' | 'zombie') {
  const root = new THREE.Group();
  const legs: THREE.Mesh[] = [];
  if (kind === 'sheep') {
    const body = makeBox(0.75, 0.62, 1.05, '#f8fafc', true);
    body.position.set(0, 0.72, 0);
    root.add(body);
    const head = makeBox(0.44, 0.44, 0.48, '#e7d2c0', true);
    head.position.set(0, 0.92, 0.62);
    root.add(head);
    const woolCap = makeBox(0.48, 0.2, 0.42, '#ffffff', true);
    woolCap.position.set(0, 1.12, 0.56);
    root.add(woolCap);
    const legCoords = [
      [0.22, 0.24, 0.32],
      [-0.22, 0.24, 0.32],
      [0.22, 0.24, -0.32],
      [-0.22, 0.24, -0.32],
    ];
    for (const [lx, ly, lz] of legCoords) {
      const leg = makeBox(0.18, 0.48, 0.18, '#d4b89f', true);
      leg.position.set(lx, ly, lz);
      root.add(leg);
      legs.push(leg);
    }
  } else {
    // Classic green land zombie
    const torso = makeBox(0.54, 0.72, 0.3, '#2a9d8f', true);
    torso.position.set(0, 1.08, 0);
    root.add(torso);
    const head = makeBox(0.48, 0.48, 0.48, '#588157', true);
    head.position.set(0, 1.68, 0);
    root.add(head);
    const eyeL = makeBox(0.08, 0.06, 0.03, '#111111', true);
    eyeL.position.set(0.11, 1.72, 0.24);
    const eyeR = eyeL.clone();
    eyeR.position.x = -0.11;
    root.add(eyeL, eyeR);

    const armL = makeBox(0.2, 0.22, 0.64, '#588157', true);
    armL.position.set(0.37, 1.28, 0.24);
    const armR = armL.clone();
    armR.position.x = -0.37;
    root.add(armL, armR);

    const legL = makeBox(0.22, 0.72, 0.24, '#3a5a8c', true);
    legL.position.set(0.14, 0.36, 0);
    const legR = legL.clone();
    legR.position.x = -0.14;
    root.add(legL, legR);
    legs.push(legL, legR);
  }
  return { root, legs };
}

export class EntityManager {
  public readonly group = new THREE.Group();
  public pets: PetEntity[] = [];
  public seaCreatures: SeaCreature[] = [];
  public landMobs: LandMob[] = [];
  private particles: FloatingParticle[] = [];
  private particlePool: THREE.Mesh[] = [];
  private world: VoxelWorld;
  private idCounter = 1;
  private nightSpawnTimer = 0;

  constructor(world: VoxelWorld) {
    this.world = world;
  }

  public resetAndRespawn(spawnX: number, spawnZ: number) {
    for (const p of this.pets) {
      this.group.remove(p.mesh);
      disposeObject3D(p.mesh);
    }
    this.pets = [];

    for (const sc of this.seaCreatures) {
      this.group.remove(sc.mesh);
      disposeObject3D(sc.mesh);
    }
    this.seaCreatures = [];

    for (const mob of this.landMobs) {
      this.group.remove(mob.mesh);
      disposeObject3D(mob.mesh);
    }
    this.landMobs = [];

    for (const pt of this.particles) {
      pt.mesh.visible = false;
      this.group.remove(pt.mesh);
      if (this.particlePool.length < 48) {
        this.particlePool.push(pt.mesh);
      }
    }
    this.particles = [];

    this.idCounter = 1;
    this.nightSpawnTimer = 0;
    this.spawnInitialEntities(spawnX, spawnZ);
  }

  public spawnInitialEntities(spawnX: number, spawnZ: number) {
    // Spawn adorable wild pets right near spawn so player can immediately see & adopt them!
    const initialPets: { species: PetSpecies; dx: number; dz: number }[] = [
      { species: 'dog', dx: 5, dz: 3 },
      { species: 'cat', dx: -4, dz: 6 },
      { species: 'fox', dx: 7, dz: -5 },
      { species: 'rabbit', dx: -6, dz: -4 },
      { species: 'dog', dx: 11, dz: 8 },
      { species: 'cat', dx: -10, dz: 2 },
    ];
    for (const p of initialPets) {
      const x = spawnX + p.dx;
      const z = spawnZ + p.dz;
      const y = this.world.getSurfaceY(x, z);
      if (y > SEA_LEVEL) {
        this.spawnPet(p.species, x, y, z, false);
      }
    }

    // Spawn peaceful sheep on land
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + 0.5;
      const dist = 10 + i * 3;
      const x = spawnX + Math.cos(angle) * dist;
      const z = spawnZ + Math.sin(angle) * dist;
      const y = this.world.getSurfaceY(x, z);
      if (y > SEA_LEVEL + 1) {
        this.spawnLandMob('sheep', x, y, z);
      }
    }

    // Spawn peaceful ocean life in the calm bay (+X side) — ZERO monsters in ocean!
    const kinds: ('fish' | 'turtle' | 'dolphin')[] = [
      'fish', 'fish', 'fish', 'fish', 'fish', 'fish',
      'turtle', 'turtle', 'dolphin', 'dolphin',
    ];
    for (let i = 0; i < kinds.length; i++) {
      const x = 24 + (Math.random() - 0.5) * 26;
      const z = 6 + (Math.random() - 0.5) * 26;
      if (this.world.isWater(x, SEA_LEVEL - 1, z)) {
        this.spawnSeaCreature(kinds[i], x, SEA_LEVEL - 2 - Math.random() * 2, z);
      }
    }
  }

  public spawnPet(
    species: PetSpecies,
    x: number,
    y: number,
    z: number,
    tamed = false,
    customName?: string,
    collarColor?: string,
    sitting = false
  ): PetEntity {
    const color = collarColor ?? COLLAR_COLORS[this.idCounter % COLLAR_COLORS.length];
    const names = PET_DEFAULT_NAMES[species];
    const name = customName ?? names[this.idCounter % names.length];
    const { root, collarMesh, legs, tail } = buildPetMesh(species, color);
    collarMesh.visible = tamed;
    root.position.set(x, y, z);
    this.group.add(root);

    const pet: PetEntity = {
      id: `pet_${this.idCounter++}`,
      species,
      name,
      tamed,
      sitting,
      hearts: tamed ? 10 : 5,
      collarColor: color,
      mesh: root,
      collarMesh,
      legs,
      tail,
      pos: new THREE.Vector3(x, y, z),
      vel: new THREE.Vector3(),
      yaw: Math.random() * Math.PI * 2,
      wanderTimer: Math.random() * 3,
      wanderDir: new THREE.Vector2(1, 0),
      animTime: Math.random() * 10,
    };
    this.pets.push(pet);
    return pet;
  }

  private spawnSeaCreature(kind: 'fish' | 'turtle' | 'dolphin', x: number, y: number, z: number) {
    const { root, tail } = buildSeaCreatureMesh(kind);
    root.position.set(x, y, z);
    this.group.add(root);
    this.seaCreatures.push({
      kind,
      mesh: root,
      tail,
      pos: new THREE.Vector3(x, y, z),
      yaw: Math.random() * Math.PI * 2,
      speed: kind === 'dolphin' ? 3.2 : kind === 'fish' ? 1.8 : 1.1,
      turnTimer: 2 + Math.random() * 4,
      animTime: Math.random() * 10,
      targetY: y,
    });
  }

  private spawnLandMob(kind: 'sheep' | 'zombie', x: number, y: number, z: number) {
    const { root, legs } = buildLandMobMesh(kind);
    root.position.set(x, y, z);
    this.group.add(root);
    this.landMobs.push({
      id: `mob_${this.idCounter++}`,
      kind,
      mesh: root,
      legs,
      pos: new THREE.Vector3(x, y, z),
      vel: new THREE.Vector3(),
      yaw: Math.random() * Math.PI * 2,
      hp: kind === 'zombie' ? 14 : 8,
      maxHp: kind === 'zombie' ? 14 : 8,
      hurtTimer: 0,
      isHurtFlashing: false,
      attackCooldown: 0,
      wanderTimer: 2,
      wanderDir: new THREE.Vector2(1, 0),
      animTime: Math.random() * 10,
    });
  }

  public spawnParticles(pos: THREE.Vector3, color: string | number, count = 8, rise = true) {
    const mat = getSharedParticleMaterial(color);
    for (let i = 0; i < count; i++) {
      let m = this.particlePool.pop();
      if (m) {
        m.material = mat;
        m.visible = true;
      } else {
        m = new THREE.Mesh(SHARED_UNIT_BOX, mat);
      }
      m.scale.setScalar(0.14);
      m.position.set(
        pos.x + (Math.random() - 0.5) * 0.6,
        pos.y + Math.random() * 0.5,
        pos.z + (Math.random() - 0.5) * 0.6
      );
      this.group.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 2.4,
          rise ? 1.8 + Math.random() * 2.2 : (Math.random() - 0.3) * 3.0,
          (Math.random() - 0.5) * 2.4
        ),
        life: 0,
        maxLife: 0.7 + Math.random() * 0.5,
      });
    }
  }

  public findLookedAtPet(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 5.2): PetEntity | null {
    let best: PetEntity | null = null;
    let bestDist = maxDist;
    for (const pet of this.pets) {
      _tmpCenter.set(pet.pos.x, pet.pos.y + 0.45, pet.pos.z);
      _tmpToTarget.subVectors(_tmpCenter, origin);
      const dist = _tmpToTarget.length();
      if (dist > bestDist || dist === 0) continue;
      const dot = _tmpToTarget.divideScalar(dist).dot(dir);
      if (dot > 0.92) {
        best = pet;
        bestDist = dist;
      }
    }
    return best;
  }

  public tryInteractPet(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    heldItemId: ItemId | null
  ): { action: 'adopted' | 'sit' | 'follow' | 'petted' | 'need_food' | 'other_owner'; pet: PetEntity } | null {
    const pet = this.findLookedAtPet(origin, dir);
    if (!pet) return null;

    if (pet.isRemote) {
      return { action: 'other_owner', pet };
    }

    const itemDef = heldItemId ? ITEMS[heldItemId] : null;
    const isLikedFood =
      itemDef?.isPetFood && (!itemDef.favoriteOf || itemDef.favoriteOf.includes(pet.species));

    if (!pet.tamed) {
      if (isLikedFood) {
        pet.tamed = true;
        pet.sitting = false;
        pet.collarMesh.visible = true;
        pet.hearts = 10;
        this.spawnParticles(pet.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), '#ff4d6d', 14, true);
        sound.playAdoptPet();
        return { action: 'adopted', pet };
      } else {
        return { action: 'need_food', pet };
      }
    } else {
      if (isLikedFood) {
        pet.hearts = Math.min(10, pet.hearts + 2);
        this.spawnParticles(pet.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), '#ff6b81', 10, true);
        sound.playPetHappy(pet.species);
        return { action: 'petted', pet };
      }
      pet.sitting = !pet.sitting;
      sound.playPetHappy(pet.species);
      this.spawnParticles(pet.pos.clone().add(new THREE.Vector3(0, 0.7, 0)), '#ffd166', 5, true);
      return { action: pet.sitting ? 'sit' : 'follow', pet };
    }
  }

  public tryAttackMob(origin: THREE.Vector3, dir: THREE.Vector3, damage: number): boolean {
    for (let i = this.landMobs.length - 1; i >= 0; i--) {
      const mob = this.landMobs[i];
      _tmpCenter.set(mob.pos.x, mob.pos.y + 0.9, mob.pos.z);
      _tmpToTarget.subVectors(_tmpCenter, origin);
      const dist = _tmpToTarget.length();
      if (dist > 4.2 || dist === 0) continue;
      if (_tmpToTarget.divideScalar(dist).dot(dir) > 0.9) {
        mob.hp -= damage;
        mob.hurtTimer = 0.25;
        mob.vel.y = 4.5;
        mob.vel.x += dir.x * 5;
        mob.vel.z += dir.z * 5;
        sound.playHurt();
        this.spawnParticles(mob.pos.clone().add(new THREE.Vector3(0, 1, 0)), '#ef4444', 6, false);
        if (mob.hp <= 0) {
          this.group.remove(mob.mesh);
          disposeObject3D(mob.mesh);
          this.landMobs.splice(i, 1);
        }
        return true;
      }
    }
    return false;
  }

  public getAdoptedPets(): PetSummary[] {
    return this.pets
      .filter((p) => p.tamed && !p.isRemote)
      .map((p) => ({
        id: p.id,
        species: p.species,
        name: p.name,
        sitting: p.sitting,
        hearts: p.hearts,
        collarColor: p.collarColor,
        x: Math.round(p.pos.x),
        y: Math.round(p.pos.y),
        z: Math.round(p.pos.z),
      }));
  }

  public getOwnedSharedPets(ownerId: string, ownerName: string): SharedPetData[] {
    return this.pets
      .filter((p) => p.tamed && !p.isRemote)
      .map((p) => ({
        id: p.id,
        species: p.species,
        name: p.name,
        ownerId,
        ownerName,
        collarColor: p.collarColor,
        sitting: p.sitting,
        hearts: p.hearts,
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        yaw: p.yaw,
      }));
  }

  public getOwnedPetPositions(): { id: string; x: number; y: number; z: number; yaw: number; sitting: boolean }[] {
    return this.pets
      .filter((p) => p.tamed && !p.isRemote)
      .map((p) => ({
        id: p.id,
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        yaw: p.yaw,
        sitting: p.sitting,
      }));
  }

  public upsertRemotePet(data: SharedPetData): PetEntity {
    const fullId = `${data.ownerId}:${data.id}`;
    const existing = this.pets.find((p) => p.isRemote && p.id === fullId);
    if (existing) {
      existing.name = data.name;
      existing.sitting = data.sitting;
      existing.hearts = data.hearts;
      existing.ownerName = data.ownerName;
      if (existing.targetPos) {
        existing.targetPos.set(data.x, data.y, data.z);
      } else {
        existing.targetPos = new THREE.Vector3(data.x, data.y, data.z);
      }
      existing.targetYaw = data.yaw;
      return existing;
    }

    const { root, collarMesh, legs, tail } = buildPetMesh(data.species, data.collarColor);
    collarMesh.visible = true;
    root.position.set(data.x, data.y, data.z);
    this.group.add(root);

    const pet: PetEntity = {
      id: fullId,
      species: data.species,
      name: data.name,
      tamed: true,
      sitting: data.sitting,
      hearts: data.hearts,
      collarColor: data.collarColor,
      mesh: root,
      collarMesh,
      legs,
      tail,
      pos: new THREE.Vector3(data.x, data.y, data.z),
      vel: new THREE.Vector3(),
      yaw: data.yaw,
      wanderTimer: 0,
      wanderDir: new THREE.Vector2(1, 0),
      animTime: Math.random() * 10,
      ownerId: data.ownerId,
      ownerName: data.ownerName,
      isRemote: true,
      targetPos: new THREE.Vector3(data.x, data.y, data.z),
      targetYaw: data.yaw,
    };
    this.pets.push(pet);
    return pet;
  }

  public updateRemotePetPositions(
    ownerId: string,
    updates: { id: string; x: number; y: number; z: number; yaw: number; sitting: boolean }[]
  ) {
    for (const u of updates) {
      const fullId = `${ownerId}:${u.id}`;
      const pet = this.pets.find((p) => p.isRemote && p.id === fullId);
      if (!pet) continue;
      if (!pet.targetPos) pet.targetPos = new THREE.Vector3(u.x, u.y, u.z);
      else pet.targetPos.set(u.x, u.y, u.z);
      pet.targetYaw = u.yaw;
      pet.sitting = u.sitting;
    }
  }

  public removeRemotePetsByOwner(ownerId: string, specificPetId?: string) {
    for (let i = this.pets.length - 1; i >= 0; i--) {
      const p = this.pets[i];
      if (!p.isRemote || p.ownerId !== ownerId) continue;
      if (specificPetId && p.id !== `${ownerId}:${specificPetId}`) continue;
      this.group.remove(p.mesh);
      disposeObject3D(p.mesh);
      this.pets.splice(i, 1);
    }
  }

  public clearRemotePets() {
    for (let i = this.pets.length - 1; i >= 0; i--) {
      const p = this.pets[i];
      if (!p.isRemote) continue;
      this.group.remove(p.mesh);
      disposeObject3D(p.mesh);
      this.pets.splice(i, 1);
    }
  }

  public renamePet(id: string, newName: string) {
    const p = this.pets.find((x) => x.id === id);
    if (p && newName.trim()) {
      p.name = newName.trim().slice(0, 12);
    }
  }

  public togglePetSit(id: string) {
    const p = this.pets.find((x) => x.id === id);
    if (p) {
      p.sitting = !p.sitting;
      sound.playPetHappy(p.species);
    }
  }

  public teleportPetTo(id: string, playerPos: THREE.Vector3) {
    const p = this.pets.find((x) => x.id === id);
    if (p) {
      const tx = playerPos.x + (Math.random() - 0.5) * 2.5;
      const tz = playerPos.z + (Math.random() - 0.5) * 2.5;
      let targetY: number | null = null;
      const basePlayerY = Math.floor(playerPos.y);
      for (let dy = -2; dy <= 2; dy++) {
        const y = basePlayerY + dy;
        if (
          y >= 2 &&
          this.world.isSolid(tx, y - 1, tz) &&
          !this.world.isSolid(tx, y, tz) &&
          !this.world.isSolid(tx, y + 1, tz) &&
          !this.world.isWater(tx, y, tz)
        ) {
          targetY = y;
          break;
        }
      }
      if (targetY === null) {
        targetY = this.world.getSurfaceY(tx, tz);
      }
      p.pos.set(tx, targetY, tz);
      p.vel.set(0, 0, 0);
      p.sitting = false;
      this.spawnParticles(p.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), '#38bdf8', 10, true);
      sound.playPetHappy(p.species);
    }
  }

  public serializePets() {
    return this.pets
      .filter((p) => p.tamed && !p.isRemote)
      .map((p) => ({
        species: p.species,
        name: p.name,
        collarColor: p.collarColor,
        sitting: p.sitting,
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
      }));
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    isNight: boolean,
    mode: GameMode,
    onPlayerHurt: (dmg: number) => void
  ) {
    // 1. Update Pets
    for (const pet of this.pets) {
      pet.animTime += dt;

      if (pet.isRemote) {
        let moving = false;
        if (pet.targetPos) {
          const dist = pet.pos.distanceTo(pet.targetPos);
          if (dist > 12) {
            pet.pos.copy(pet.targetPos);
          } else {
            const alpha = 1 - Math.exp(-dt * 10);
            pet.pos.lerp(pet.targetPos, alpha);
            moving = dist > 0.06;
          }
        }
        if (pet.targetYaw !== undefined) {
          let diff = pet.targetYaw - pet.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          pet.yaw += diff * (1 - Math.exp(-dt * 12));
        }
        pet.mesh.position.copy(pet.pos);
        if (pet.sitting) {
          pet.mesh.position.y -= 0.14;
        }
        pet.mesh.rotation.y = pet.yaw;
        pet.tail.rotation.y = Math.sin(pet.animTime * 9) * 0.45;
        pet.legs.forEach((leg, i) => {
          leg.rotation.x = moving ? Math.sin(pet.animTime * 10 + (i % 2 === 0 ? 0 : Math.PI)) * 0.55 : 0;
        });
        continue;
      }

      let moveX = 0;
      let moveZ = 0;
      const speed = pet.tamed ? 4.4 : 1.7;

      if (pet.tamed && !pet.sitting) {
        const dx = playerPos.x - pet.pos.x;
        const dz = playerPos.z - pet.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 26) {
          // Teleport near player safely
          const ty = this.world.getSurfaceY(playerPos.x + 1.5, playerPos.z + 1.5);
          pet.pos.set(playerPos.x + 1.5, Math.max(ty, SEA_LEVEL + 1), playerPos.z + 1.5);
        } else if (dist > 2.8) {
          moveX = (dx / dist) * speed;
          moveZ = (dz / dist) * speed;
          pet.yaw = Math.atan2(dx, dz);
        }
      } else if (!pet.tamed) {
        pet.wanderTimer -= dt;
        if (pet.wanderTimer <= 0) {
          pet.wanderTimer = 2 + Math.random() * 4;
          if (Math.random() < 0.45) {
            pet.wanderDir.set(0, 0);
          } else {
            const ang = Math.random() * Math.PI * 2;
            pet.wanderDir.set(Math.sin(ang), Math.cos(ang));
            pet.yaw = ang;
          }
        }
        moveX = pet.wanderDir.x * speed;
        moveZ = pet.wanderDir.y * speed;
      }

      // Apply gravity & simple collision
      const inWater = this.world.isWater(pet.pos.x, pet.pos.y + 0.2, pet.pos.z);
      if (inWater) {
        pet.vel.y = Math.min(2.5, pet.vel.y + 10 * dt);
      } else {
        pet.vel.y -= 20 * dt;
      }

      const nextX = pet.pos.x + moveX * dt;
      const nextZ = pet.pos.z + moveZ * dt;
      if (!this.world.isSolid(nextX, pet.pos.y + 0.3, pet.pos.z)) {
        pet.pos.x = nextX;
      } else if (!this.world.isSolid(nextX, pet.pos.y + 1.2, pet.pos.z)) {
        pet.vel.y = 6.2; // hop up 1 block
      }
      if (!this.world.isSolid(pet.pos.x, pet.pos.y + 0.3, nextZ)) {
        pet.pos.z = nextZ;
      } else if (!this.world.isSolid(pet.pos.x, pet.pos.y + 1.2, nextZ)) {
        pet.vel.y = 6.2;
      }

      pet.pos.y += pet.vel.y * dt;
      if (pet.vel.y <= 0 && this.world.isSolid(pet.pos.x, pet.pos.y, pet.pos.z)) {
        pet.pos.y = Math.floor(pet.pos.y) + 1;
        pet.vel.y = 0;
      } else if (pet.vel.y > 0 && this.world.isSolid(pet.pos.x, pet.pos.y + 0.8, pet.pos.z)) {
        pet.pos.y = Math.floor(pet.pos.y + 0.8) - 0.85;
        pet.vel.y = 0;
      }
      if (pet.pos.y < 1) {
        pet.pos.y = this.world.getSurfaceY(pet.pos.x, pet.pos.z);
        pet.vel.y = 0;
      }

      // Animate legs & wagging tail
      const moving = Math.hypot(moveX, moveZ) > 0.2;
      pet.mesh.position.copy(pet.pos);
      if (pet.sitting) {
        pet.mesh.position.y -= 0.14;
      }
      pet.mesh.rotation.y = pet.yaw;
      pet.tail.rotation.y = Math.sin(pet.animTime * (pet.tamed ? 9 : 4)) * 0.45;
      pet.legs.forEach((leg, i) => {
        leg.rotation.x = moving ? Math.sin(pet.animTime * 10 + (i % 2 === 0 ? 0 : Math.PI)) * 0.55 : 0;
      });
    }

    // 2. Update Peaceful Ocean Creatures (strictly stay inside ocean water!)
    for (const sc of this.seaCreatures) {
      sc.animTime += dt;
      sc.turnTimer -= dt;
      if (sc.turnTimer <= 0) {
        sc.turnTimer = 2.5 + Math.random() * 4;
        sc.yaw += (Math.random() - 0.5) * 1.6;
        sc.targetY = SEA_LEVEL - 1.2 - Math.random() * 3.0;
      }
      const nx = sc.pos.x + Math.sin(sc.yaw) * sc.speed * dt;
      const nz = sc.pos.z + Math.cos(sc.yaw) * sc.speed * dt;
      if (this.world.isWater(nx, sc.pos.y, nz) && !this.world.isSolid(nx, sc.pos.y, nz)) {
        sc.pos.x = nx;
        sc.pos.z = nz;
      } else {
        sc.yaw += Math.PI * 0.75;
      }
      const ny = sc.pos.y + (sc.targetY - sc.pos.y) * Math.min(1, dt * 1.5);
      if (this.world.isWater(sc.pos.x, ny, sc.pos.z) && ny < SEA_LEVEL - 0.4) {
        sc.pos.y = ny;
      }
      sc.mesh.position.copy(sc.pos);
      sc.mesh.rotation.y = sc.yaw;
      sc.tail.rotation.y = Math.sin(sc.animTime * 8) * 0.5;
    }

    // 3. Nighttime Land Monsters (STRICTLY NO MONSTERS IN THE OCEAN OR WATER!)
    if (isNight && mode === 'survival') {
      this.nightSpawnTimer -= dt;
      const zombieCount = this.landMobs.filter((m) => m.kind === 'zombie').length;
      if (this.nightSpawnTimer <= 0 && zombieCount < 4) {
        this.nightSpawnTimer = 8;
        const ang = Math.random() * Math.PI * 2;
        const dist = 18 + Math.random() * 12;
        const sx = playerPos.x + Math.cos(ang) * dist;
        const sz = playerPos.z + Math.sin(ang) * dist;
        const biome = this.world.getBiomeAt(sx, sz);
        const sy = this.world.getSurfaceY(sx, sz);
        // Never spawn in ocean, beach, or water!
        if (
          biome !== 'ocean' &&
          biome !== 'beach' &&
          sy > SEA_LEVEL + 2 &&
          !this.world.isWater(sx, sy, sz) &&
          !this.world.isWater(sx, sy - 1, sz)
        ) {
          this.spawnLandMob('zombie', sx, sy, sz);
        }
      }
    } else {
      // Remove zombies when daytime arrives
      for (let i = this.landMobs.length - 1; i >= 0; i--) {
        if (this.landMobs[i].kind === 'zombie') {
          this.group.remove(this.landMobs[i].mesh);
          disposeObject3D(this.landMobs[i].mesh);
          this.landMobs.splice(i, 1);
        }
      }
    }

    // 4. Update Land Mobs
    for (let i = this.landMobs.length - 1; i >= 0; i--) {
      const mob = this.landMobs[i];
      mob.animTime += dt;
      if (mob.hurtTimer > 0) {
        mob.hurtTimer -= dt;
        if (!mob.isHurtFlashing) {
          mob.isHurtFlashing = true;
          setMeshHurtTint(mob.mesh, true);
        }
      } else if (mob.isHurtFlashing) {
        mob.isHurtFlashing = false;
        setMeshHurtTint(mob.mesh, false);
      }
      if (mob.attackCooldown > 0) mob.attackCooldown -= dt;

      let moveX = 0;
      let moveZ = 0;

      if (mob.kind === 'zombie' && mode === 'survival') {
        const playerInWater =
          this.world.isWater(playerPos.x, playerPos.y, playerPos.z) ||
          this.world.isWater(playerPos.x, playerPos.y + 0.5, playerPos.z);
        const dx = playerPos.x - mob.pos.x;
        const dz = playerPos.z - mob.pos.z;
        const dist = Math.hypot(dx, dz);

        // Check if an adopted dog is nearby — dogs scare zombies away!
        const nearbyDog = this.pets.find(
          (p) => p.tamed && p.species === 'dog' && p.pos.distanceTo(mob.pos) < 6
        );

        if (nearbyDog) {
          const awayX = mob.pos.x - nearbyDog.pos.x;
          const awayZ = mob.pos.z - nearbyDog.pos.z;
          const d = Math.max(0.1, Math.hypot(awayX, awayZ));
          moveX = (awayX / d) * 3.0;
          moveZ = (awayZ / d) * 3.0;
          mob.yaw = Math.atan2(awayX, awayZ);
        } else if (!playerInWater && dist < 18 && dist > 1.3) {
          moveX = (dx / dist) * 2.4;
          moveZ = (dz / dist) * 2.4;
          mob.yaw = Math.atan2(dx, dz);
        } else if (!playerInWater && dist <= 1.5 && mob.attackCooldown <= 0) {
          mob.attackCooldown = 1.2;
          onPlayerHurt(2);
        }
      } else {
        mob.wanderTimer -= dt;
        if (mob.wanderTimer <= 0) {
          mob.wanderTimer = 2.5 + Math.random() * 4;
          const ang = Math.random() * Math.PI * 2;
          mob.wanderDir.set(Math.sin(ang), Math.cos(ang));
          mob.yaw = ang;
        }
        moveX = mob.wanderDir.x * 1.2;
        moveZ = mob.wanderDir.y * 1.2;
      }

      // Zombies strictly REFUSE to enter water or ocean!
      const nextX = mob.pos.x + (moveX + mob.vel.x) * dt;
      const nextZ = mob.pos.z + (moveZ + mob.vel.z) * dt;
      mob.vel.x *= 0.85;
      mob.vel.z *= 0.85;
      mob.vel.y -= 20 * dt;

      const nextBiome = mob.kind === 'zombie' ? this.world.getBiomeAt(nextX, nextZ) : 'plains';
      const blockedByWater =
        mob.kind === 'zombie' &&
        (this.world.isWater(nextX, mob.pos.y, nextZ) ||
          this.world.isWater(nextX, mob.pos.y - 1, nextZ) ||
          this.world.isWater(nextX, SEA_LEVEL, nextZ) ||
          nextBiome === 'ocean' ||
          nextBiome === 'beach');

      if (!blockedByWater) {
        if (!this.world.isSolid(nextX, mob.pos.y + 0.3, mob.pos.z)) {
          mob.pos.x = nextX;
        } else if (!this.world.isSolid(nextX, mob.pos.y + 1.2, mob.pos.z)) {
          mob.vel.y = 6.2;
        }
        if (!this.world.isSolid(mob.pos.x, mob.pos.y + 0.3, nextZ)) {
          mob.pos.z = nextZ;
        } else if (!this.world.isSolid(mob.pos.x, mob.pos.y + 1.2, nextZ)) {
          mob.vel.y = 6.2;
        }
      }

      mob.pos.y += mob.vel.y * dt;
      if (this.world.isSolid(mob.pos.x, mob.pos.y, mob.pos.z)) {
        mob.pos.y = Math.floor(mob.pos.y) + 1;
        mob.vel.y = 0;
      }

      mob.mesh.position.copy(mob.pos);
      mob.mesh.rotation.y = mob.yaw;
      const moving = Math.hypot(moveX, moveZ) > 0.2;
      mob.legs.forEach((leg, idx) => {
        leg.rotation.x = moving ? Math.sin(mob.animTime * 7 + (idx % 2 === 0 ? 0 : Math.PI)) * 0.5 : 0;
      });
    }

    // 5. Update Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.vel.y -= 3.2 * dt;
      const s = Math.max(0.01, (1 - pt.life / pt.maxLife) * 0.14);
      pt.mesh.scale.setScalar(s);
      if (pt.life >= pt.maxLife) {
        pt.mesh.visible = false;
        this.group.remove(pt.mesh);
        if (this.particlePool.length < 48) {
          this.particlePool.push(pt.mesh);
        }
        this.particles.splice(i, 1);
      }
    }
  }
}
