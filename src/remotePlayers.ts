import * as THREE from 'three';
import { ITEMS } from './blocks';
import { ItemId, RemotePlayerData } from './types';

interface RemoteAvatar {
  data: RemotePlayerData;
  root: THREE.Group;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  heldItemMesh: THREE.Mesh;
  nameSprite: THREE.Sprite;
  pos: THREE.Vector3;
  targetPos: THREE.Vector3;
  yaw: number;
  targetYaw: number;
  pitch: number;
  targetPitch: number;
  animTime: number;
  swingTimer: number;
}

function makeBox(w: number, h: number, d: number, color: string | number): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshLambertMaterial({ color });
  return new THREE.Mesh(geo, mat);
}

function createNameplateSprite(name: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Rounded dark pill background
  const padX = 16;
  const padY = 14;
  const w = canvas.width - padX * 2;
  const h = canvas.height - padY * 2;
  const r = 18;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + w - r, padY);
  ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
  ctx.lineTo(padX + w, padY + h - r);
  ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
  ctx.lineTo(padX + r, padY + h);
  ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
  ctx.lineTo(padX, padY + r);
  ctx.quadraticCurveTo(padX, padY, padX + r, padY);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Player color dot + name
  ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.textBaseline = 'middle';
  const textWidth = Math.min(220, ctx.measureText(name).width);
  const dotRadius = 7;
  const totalWidth = dotRadius * 2 + 12 + textWidth;
  const startX = (canvas.width - totalWidth) / 2;

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(startX + dotRadius, canvas.height / 2, dotRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'left';
  ctx.fillText(name, startX + dotRadius * 2 + 12, canvas.height / 2 + 1, 220);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.6, 0.4, 1);
  sprite.position.set(0, 2.22, 0);
  return sprite;
}

function disposeObject3D(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else {
        child.material.dispose();
      }
    } else if (child instanceof THREE.Sprite) {
      const mat = child.material as THREE.SpriteMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  });
}

function buildAvatar(data: RemotePlayerData): RemoteAvatar {
  const root = new THREE.Group();

  // Head pivot at neck (y = 1.42), facing -Z to match camera yaw convention
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.42, 0);
  const head = makeBox(0.46, 0.46, 0.46, '#f3c9a2');
  head.position.set(0, 0.23, 0);
  headPivot.add(head);

  const hair = makeBox(0.48, 0.14, 0.48, '#3b2f2f');
  hair.position.set(0, 0.42, 0);
  headPivot.add(hair);

  const eyeL = makeBox(0.07, 0.06, 0.03, '#1e293b');
  eyeL.position.set(-0.1, 0.24, -0.23);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.1;
  headPivot.add(eyeL, eyeR);
  root.add(headPivot);

  // Torso
  const torso = makeBox(0.48, 0.68, 0.26, data.color);
  torso.position.set(0, 1.06, 0);
  root.add(torso);

  // Arms (pivoting at shoulder y = 1.38)
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.34, 1.38, 0);
  const leftSleeve = makeBox(0.18, 0.34, 0.18, data.color);
  leftSleeve.position.set(0, -0.17, 0);
  const leftHand = makeBox(0.16, 0.32, 0.16, '#f3c9a2');
  leftHand.position.set(0, -0.48, 0);
  leftArmPivot.add(leftSleeve, leftHand);
  root.add(leftArmPivot);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.34, 1.38, 0);
  const rightSleeve = makeBox(0.18, 0.34, 0.18, data.color);
  rightSleeve.position.set(0, -0.17, 0);
  const rightHand = makeBox(0.16, 0.32, 0.16, '#f3c9a2');
  rightHand.position.set(0, -0.48, 0);
  const heldItemMesh = makeBox(0.22, 0.22, 0.22, '#b98e54');
  heldItemMesh.position.set(0, -0.58, -0.16);
  heldItemMesh.visible = false;
  rightArmPivot.add(rightSleeve, rightHand, heldItemMesh);
  root.add(rightArmPivot);

  // Legs (pivoting at hip y = 0.70)
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.13, 0.7, 0);
  const leftLeg = makeBox(0.21, 0.7, 0.22, '#334155');
  leftLeg.position.set(0, -0.35, 0);
  leftLegPivot.add(leftLeg);
  root.add(leftLegPivot);

  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.13, 0.7, 0);
  const rightLeg = makeBox(0.21, 0.7, 0.22, '#334155');
  rightLeg.position.set(0, -0.35, 0);
  rightLegPivot.add(rightLeg);
  root.add(rightLegPivot);

  const nameSprite = createNameplateSprite(data.name, data.color);
  root.add(nameSprite);

  root.position.set(data.x, data.y, data.z);
  root.rotation.y = data.yaw;

  const avatar: RemoteAvatar = {
    data: { ...data },
    root,
    headPivot,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    heldItemMesh,
    nameSprite,
    pos: new THREE.Vector3(data.x, data.y, data.z),
    targetPos: new THREE.Vector3(data.x, data.y, data.z),
    yaw: data.yaw,
    targetYaw: data.yaw,
    pitch: data.pitch,
    targetPitch: data.pitch,
    animTime: Math.random() * 10,
    swingTimer: 0,
  };
  applyHeldItemVisual(avatar, data.heldItemId);
  return avatar;
}

function applyHeldItemVisual(avatar: RemoteAvatar, itemId: ItemId | null) {
  if (itemId && ITEMS[itemId]) {
    avatar.heldItemMesh.visible = true;
    (avatar.heldItemMesh.material as THREE.MeshLambertMaterial).color.set(ITEMS[itemId].color);
  } else {
    avatar.heldItemMesh.visible = false;
  }
}

export class RemotePlayerManager {
  public readonly group = new THREE.Group();
  private avatars = new Map<string, RemoteAvatar>();

  public setPlayers(list: RemotePlayerData[]) {
    this.clear();
    for (const p of list) {
      this.addOrUpdatePlayer(p);
    }
  }

  public addOrUpdatePlayer(data: RemotePlayerData) {
    const existing = this.avatars.get(data.id);
    if (existing) {
      existing.data = { ...data };
      existing.targetPos.set(data.x, data.y, data.z);
      existing.targetYaw = data.yaw;
      existing.targetPitch = data.pitch;
      applyHeldItemVisual(existing, data.heldItemId);
      return;
    }
    const avatar = buildAvatar(data);
    this.avatars.set(data.id, avatar);
    this.group.add(avatar.root);
  }

  public updatePlayerState(state: Omit<RemotePlayerData, 'name' | 'color'>) {
    const avatar = this.avatars.get(state.id);
    if (!avatar) return;
    avatar.data = {
      ...avatar.data,
      ...state,
    };
    avatar.targetPos.set(state.x, state.y, state.z);
    avatar.targetYaw = state.yaw;
    avatar.targetPitch = state.pitch;
    applyHeldItemVisual(avatar, state.heldItemId);
  }

  public triggerSwing(playerId: string) {
    const avatar = this.avatars.get(playerId);
    if (avatar) {
      avatar.swingTimer = 0.26;
    }
  }

  public removePlayer(playerId: string) {
    const avatar = this.avatars.get(playerId);
    if (!avatar) return;
    this.group.remove(avatar.root);
    disposeObject3D(avatar.root);
    this.avatars.delete(playerId);
  }

  public clear() {
    for (const avatar of this.avatars.values()) {
      this.group.remove(avatar.root);
      disposeObject3D(avatar.root);
    }
    this.avatars.clear();
  }

  public getPlayers(): RemotePlayerData[] {
    return Array.from(this.avatars.values()).map((a) => ({ ...a.data }));
  }

  public getPlayerPosition(playerId: string): THREE.Vector3 | null {
    const avatar = this.avatars.get(playerId);
    return avatar ? avatar.pos.clone() : null;
  }

  public overlapsBlock(bx: number, by: number, bz: number): boolean {
    for (const avatar of this.avatars.values()) {
      const p = avatar.pos;
      if (
        bx + 1 > p.x - 0.3 &&
        bx < p.x + 0.3 &&
        by + 1 > p.y &&
        by < p.y + 1.75 &&
        bz + 1 > p.z - 0.3 &&
        bz < p.z + 0.3
      ) {
        return true;
      }
    }
    return false;
  }

  public update(dt: number) {
    for (const avatar of this.avatars.values()) {
      avatar.animTime += dt;

      const prevX = avatar.pos.x;
      const prevZ = avatar.pos.z;
      const dist = avatar.pos.distanceTo(avatar.targetPos);
      if (dist > 16) {
        avatar.pos.copy(avatar.targetPos);
      } else {
        const alpha = 1 - Math.exp(-dt * 12);
        avatar.pos.lerp(avatar.targetPos, alpha);
      }

      const horizSpeed = Math.hypot(avatar.pos.x - prevX, avatar.pos.z - prevZ) / Math.max(0.001, dt);
      const moving = horizSpeed > 0.35;

      let yawDiff = avatar.targetYaw - avatar.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      const rotAlpha = 1 - Math.exp(-dt * 14);
      avatar.yaw += yawDiff * rotAlpha;
      avatar.pitch += (avatar.targetPitch - avatar.pitch) * rotAlpha;

      avatar.root.position.copy(avatar.pos);
      avatar.root.rotation.y = avatar.yaw;
      avatar.headPivot.rotation.x = avatar.pitch;

      const stride = moving ? Math.sin(avatar.animTime * 11) * 0.6 : 0;
      avatar.leftLegPivot.rotation.x = stride;
      avatar.rightLegPivot.rotation.x = -stride;
      avatar.leftArmPivot.rotation.x = -stride * 0.75;

      if (avatar.swingTimer > 0) {
        avatar.swingTimer = Math.max(0, avatar.swingTimer - dt);
        const phase = 1 - avatar.swingTimer / 0.26;
        avatar.rightArmPivot.rotation.x = -Math.sin(phase * Math.PI) * 1.35;
      } else {
        avatar.rightArmPivot.rotation.x = stride * 0.75;
      }
    }
  }
}
