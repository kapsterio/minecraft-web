import * as THREE from 'three';
import { sound } from './audio';
import { BLOCKS, ITEMS } from './blocks';
import { HOTBAR_SIZE, Inventory, RECIPES } from './crafting';
import { EntityManager } from './entities';
import { createTextureAtlas, TextureAtlas } from './textures';
import { TutorialManager } from './tutorial';
import { BlockType, GameMode, ItemId } from './types';
import { GameUI } from './ui';
import { SEA_LEVEL, VoxelWorld } from './world';

const SAVE_KEY = 'minecraft_mac_save_v1';

export class MinecraftGame {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private atlas: TextureAtlas;
  private world: VoxelWorld;
  private entities: EntityManager;
  private inventory: Inventory;
  private tutorial: TutorialManager;
  private ui: GameUI;

  // Lighting & Sky
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private sunMesh: THREE.Mesh;
  private moonMesh: THREE.Mesh;
  private highlightBox: THREE.LineSegments;

  // Player state
  private playerPos = new THREE.Vector3(0.5, 28, 0.5);
  private playerVel = new THREE.Vector3();
  private yaw = -Math.PI * 0.35; // face toward the scenic trees & ocean bay!
  private pitch = -0.12;
  private onGround = false;
  private isFlying = false;
  private lastSpaceTime = 0;
  private hp = 10;
  private hunger = 10;
  private oxygen = 10;
  private mode: GameMode = 'survival';
  private moveAccum = 0;
  private stepAccum = 0;
  private wasInWater = false;

  // Input state
  private keys = new Set<string>();
  private isLocked = false;
  private pointerLookFallback = false;
  private fallbackDragLook = false;
  private fallbackDragDist = 0;
  private fallbackLastPos = { x: 0, y: 0 };
  private isTouchDevice = false;
  private leftMouseDown = false;
  private miningTargetKey: string | null = null;
  private miningProgress = 0;
  private mineSoundTimer = 0;

  // Touch state
  private joyTouchId: number | null = null;
  private joyVec = { x: 0, y: 0 };
  private lookTouchId: number | null = null;
  private lookLastPos = { x: 0, y: 0 };
  private touchJumping = false;
  private touchDescending = false;
  private lastTouchJumpTime = 0;

  // World clock (starts in bright morning)
  private timeOfDay = 0.25; // 0..1 (0.25 = morning, 0.5 = noon, 0.75 = sunset, 0.9 = night)
  private lastFrameTime = performance.now();
  private saveTimer = 0;
  private uiTickTimer = 0;
  private started = false;

  constructor(container: HTMLElement, uiRoot: HTMLElement) {
    this.container = container;
    this.atlas = createTextureAtlas();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.container.appendChild(this.renderer.domElement);

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#87ceeb');
    this.scene.fog = new THREE.Fog('#87ceeb', 34, 72);

    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 140);

    // Lights
    this.hemiLight = new THREE.HemisphereLight('#dff6ff', '#4b5d4e', 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff8e7', 0.9);
    this.sunLight.position.set(30, 50, 20);
    this.scene.add(this.sunLight);

    // Sun & Moon
    this.sunMesh = new THREE.Mesh(
      new THREE.BoxGeometry(6, 6, 6),
      new THREE.MeshBasicMaterial({ color: '#fff3a1', fog: false })
    );
    this.moonMesh = new THREE.Mesh(
      new THREE.BoxGeometry(4.5, 4.5, 4.5),
      new THREE.MeshBasicMaterial({ color: '#e2e8f0', fog: false })
    );
    this.scene.add(this.sunMesh, this.moonMesh);

    // Block highlight wireframe
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.01, 1.01, 1.01));
    this.highlightBox = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: '#111111' })
    );
    this.highlightBox.visible = false;
    this.scene.add(this.highlightBox);

    // World, Inventory, Entities, Tutorial
    this.world = new VoxelWorld(202612, this.atlas);
    this.scene.add(this.world.group);

    this.entities = new EntityManager(this.world);
    this.scene.add(this.entities.group);

    this.inventory = new Inventory();
    this.tutorial = new TutorialManager();

    this.ui = new GameUI(uiRoot, this.atlas, this.inventory, this.tutorial, {
      onStartGame: (mode, resetWorld) => this.startGame(mode, resetWorld),
      onResume: () => this.requestLock(),
      onCraft: (recipeId) => this.handleCraft(recipeId),
      onSelectHotbar: (idx) => {
        this.inventory.selectedHotbar = idx;
        this.ui.renderHotbar();
      },
      onSwapSlots: (a, b) => this.inventory.swapSlots(a, b),
      onToggleMode: () => this.toggleMode(),
      onSaveGame: () => {
        this.saveGame();
        this.ui.showToast('💾 世界与宠物已保存到本地！');
      },
      onRenamePet: (id, name) => {
        const trimmed = name.trim().slice(0, 12);
        if (!trimmed) {
          this.ui.renderPets(this.entities.getAdoptedPets());
          this.ui.showToast('⚠️ 宠物名字不能为空哦！');
          return;
        }
        this.entities.renamePet(id, trimmed);
        this.saveGame();
        this.ui.showToast(`🐾 已给宠物改名为「${trimmed}」`);
      },
      onTogglePetSit: (id) => {
        this.entities.togglePetSit(id);
        this.saveGame();
        this.ui.renderPets(this.entities.getAdoptedPets());
      },
      onTeleportPet: (id) => {
        this.entities.teleportPetTo(id, this.playerPos);
        this.saveGame();
        this.ui.renderPets(this.entities.getAdoptedPets());
        this.ui.showToast('✨ 小宠物已传送到你身边！');
      },
      onCloseModal: () => this.requestLock(),
      onOpenInventory: () => {
        this.clearInputState();
        if (!this.isTouchDevice) document.exitPointerLock?.();
        this.ui.openModal('inventory');
        this.ui.renderInventoryAndCrafting(this.hasCraftingTableAvailable());
      },
      onOpenPets: () => {
        this.clearInputState();
        if (!this.isTouchDevice) document.exitPointerLock?.();
        this.ui.openModal('pets');
        this.ui.renderPets(this.entities.getAdoptedPets());
      },
      onOpenGuide: () => {
        this.clearInputState();
        if (!this.isTouchDevice) document.exitPointerLock?.();
        this.ui.openModal('guide');
      },
      onOpenPause: () => {
        this.clearInputState();
        if (!this.isTouchDevice) document.exitPointerLock?.();
        this.ui.openModal('pause');
      },
    });

    this.isTouchDevice =
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;
    if (this.isTouchDevice) {
      document.body.classList.add('is-touch');
    }

    this.tutorial.onStepCompleted = (step) => {
      this.ui.renderTutorial();
      this.ui.showToast(`🎉 完成引导：${step.title}`);
    };

    // Pre-generate spawn chunks so background behind start screen is already alive!
    this.world.updateChunksAround(0, 0, 4);
    this.world.rebuildAllDirtyImmediate();
    const spawnY = this.world.getSurfaceY(0.5, 0.5);
    this.playerPos.set(0.5, spawnY + 0.2, 0.5);
    this.entities.spawnInitialEntities(0.5, 0.5);

    this.bindEvents();
    this.loop();
  }

  private startGame(mode: GameMode, resetWorld: boolean) {
    this.mode = mode;
    this.clearInputState();
    if (resetWorld) {
      localStorage.removeItem(SAVE_KEY);
      this.inventory.giveStarterKit();
      this.tutorial.load([]);
      this.hp = 10;
      this.hunger = 10;
      this.oxygen = 10;
      this.isFlying = false;
      this.moveAccum = 0;
      this.stepAccum = 0;
      this.wasInWater = false;
      this.ui.setFlyingTouchVisible(false);
      this.world.resetWorld();
      this.world.updateChunksAround(0, 0, 4);
      this.world.rebuildAllDirtyImmediate();
      const sy = this.world.getSurfaceY(0.5, 0.5);
      this.playerPos.set(0.5, sy + 0.2, 0.5);
      this.playerVel.set(0, 0, 0);
      this.entities.resetAndRespawn(0.5, 0.5);
      this.ui.showToast('✨ 已创建全新世界！');
    } else {
      this.loadGame();
      if (this.mode === 'survival') {
        this.isFlying = false;
        this.ui.setFlyingTouchVisible(false);
      }
    }
    this.started = true;
    this.ui.renderHotbar();
    this.ui.renderTutorial();
    this.requestLock();
  }

  private clearInputState() {
    this.keys.clear();
    this.leftMouseDown = false;
    this.fallbackDragLook = false;
    this.fallbackDragDist = 0;
    this.miningProgress = 0;
    this.miningTargetKey = null;
    this.ui.setMiningProgress(0);
    this.touchJumping = false;
    this.touchDescending = false;
    this.joyTouchId = null;
    this.joyVec.x = 0;
    this.joyVec.y = 0;
    this.ui.joystickKnobEl.style.transform = 'translate(0px, 0px)';
  }

  private isPlayingActive(): boolean {
    return this.started && this.ui.activeModal === 'none' && (this.isTouchDevice || this.isLocked || this.pointerLookFallback);
  }

  private requestLock() {
    if (this.ui.activeModal !== 'none') return;
    if (this.isTouchDevice) return;
    try {
      const maybePromise = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          this.pointerLookFallback = true;
        });
      } else if (!this.renderer.domElement.requestPointerLock) {
        this.pointerLookFallback = true;
      }
      setTimeout(() => {
        if (!this.isLocked && this.ui.activeModal === 'none' && !this.isTouchDevice) {
          this.pointerLookFallback = true;
        }
      }, 120);
    } catch {
      this.pointerLookFallback = true;
    }
  }

  private toggleMode() {
    this.mode = this.mode === 'survival' ? 'creative' : 'survival';
    if (this.mode === 'survival') {
      this.isFlying = false;
      this.ui.setFlyingTouchVisible(false);
    }
    this.ui.showToast(this.mode === 'creative' ? '✨ 已切换到创造模式（双击跳跃飞行）' : '🌲 已切换到生存模式');
  }

  private hasCraftingTableAvailable(): boolean {
    if (this.inventory.countItem(ItemId.CraftingTable) > 0) return true;
    // Also check if a crafting table is placed nearby (within 6 blocks)
    const px = Math.floor(this.playerPos.x);
    const py = Math.floor(this.playerPos.y);
    const pz = Math.floor(this.playerPos.z);
    for (let dx = -5; dx <= 5; dx++) {
      for (let dy = -3; dy <= 3; dy++) {
        for (let dz = -5; dz <= 5; dz++) {
          if (this.world.getBlock(px + dx, py + dy, pz + dz) === BlockType.CraftingTable) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private handleCraft(recipeId: string) {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return;
    const hasTable = this.hasCraftingTableAvailable();
    const canCraft = this.inventory.canCraft(recipe, hasTable);
    if (!canCraft) return;
    if (this.inventory.craft(recipe, hasTable)) {
      sound.playCraft();
      this.tutorial.complete('craft');
      this.ui.renderHotbar();
      this.ui.renderInventoryAndCrafting(this.hasCraftingTableAvailable());
      this.saveGame();
      this.ui.showToast(`🛠️ 成功合成：${recipe.name}`);
    } else {
      this.ui.showToast('🎒 背包已满，请先清理空位再合成！');
    }
  }

  private bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('blur', () => {
      this.clearInputState();
    });

    const saveOnLeave = () => {
      if (this.started) this.saveGame();
    };
    window.addEventListener('beforeunload', saveOnLeave);
    window.addEventListener('pagehide', saveOnLeave);

    document.addEventListener('pointerlockerror', () => {
      this.pointerLookFallback = true;
    });

    document.addEventListener('pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === this.renderer.domElement;
      if (this.isLocked) {
        this.pointerLookFallback = false;
      } else {
        this.clearInputState();
        if (this.started && this.ui.activeModal === 'none' && !this.pointerLookFallback && !this.isTouchDevice) {
          this.ui.openModal('pause');
        }
      }
    });

    this.renderer.domElement.addEventListener('click', () => {
      if (this.started && this.ui.activeModal === 'none' && !this.isLocked) {
        this.requestLock();
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.isLocked) {
        const sensitivity = 0.0022;
        this.yaw -= e.movementX * sensitivity;
        this.pitch -= e.movementY * sensitivity;
        this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch));
      } else if (this.fallbackDragLook && this.isPlayingActive()) {
        const dx = e.clientX - this.fallbackLastPos.x;
        const dy = e.clientY - this.fallbackLastPos.y;
        this.fallbackLastPos.x = e.clientX;
        this.fallbackLastPos.y = e.clientY;
        this.fallbackDragDist += Math.hypot(dx, dy);
        const sensitivity = 0.0042;
        this.yaw -= dx * sensitivity;
        this.pitch -= dy * sensitivity;
        this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch));
        if (this.fallbackDragDist > 8 && this.leftMouseDown) {
          this.leftMouseDown = false;
          this.miningProgress = 0;
          this.miningTargetKey = null;
          this.ui.setMiningProgress(0);
        }
      }
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.isPlayingActive() || this.ui.activeModal !== 'none') return;
      if (!this.isLocked && e.target !== this.renderer.domElement) return;
      if (!this.isLocked) {
        this.fallbackDragLook = true;
        this.fallbackDragDist = 0;
        this.fallbackLastPos.x = e.clientX;
        this.fallbackLastPos.y = e.clientY;
      }
      if (e.button === 0) {
        this.leftMouseDown = true;
        this.handleLeftClickInstant();
      } else if (e.button === 2) {
        this.handleRightClickOrInteract();
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (!this.isLocked) {
        this.fallbackDragLook = false;
      }
      if (e.button === 0) {
        this.leftMouseDown = false;
        this.miningProgress = 0;
        this.miningTargetKey = null;
        this.ui.setMiningProgress(0);
      }
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('wheel', (e) => {
      if (!this.isPlayingActive()) return;
      const dir = e.deltaY > 0 ? 1 : -1;
      this.inventory.selectedHotbar = (this.inventory.selectedHotbar + dir + HOTBAR_SIZE) % HOTBAR_SIZE;
      this.ui.renderHotbar();
    });

    window.addEventListener('keydown', (e) => {
      if (!this.started) return;

      // Ignore hotkeys while typing pet name
      if (document.activeElement?.tagName === 'INPUT') return;

      const code = e.code;

      if (code === 'Escape') {
        if (this.ui.activeModal !== 'none') {
          this.ui.closeAllModals();
          this.requestLock();
        } else {
          this.clearInputState();
          this.ui.openModal('pause');
        }
        return;
      }

      if (code === 'KeyE') {
        e.preventDefault();
        if (this.ui.activeModal === 'inventory') {
          this.ui.closeAllModals();
          this.requestLock();
        } else {
          this.clearInputState();
          document.exitPointerLock?.();
          this.ui.openModal('inventory');
          this.ui.renderInventoryAndCrafting(this.hasCraftingTableAvailable());
        }
        return;
      }

      if (code === 'KeyP') {
        e.preventDefault();
        if (this.ui.activeModal === 'pets') {
          this.ui.closeAllModals();
          this.requestLock();
        } else {
          this.clearInputState();
          document.exitPointerLock?.();
          this.ui.openModal('pets');
          this.ui.renderPets(this.entities.getAdoptedPets());
        }
        return;
      }

      if (code === 'KeyH') {
        e.preventDefault();
        if (this.ui.activeModal === 'guide') {
          this.ui.closeAllModals();
          this.requestLock();
        } else {
          this.clearInputState();
          document.exitPointerLock?.();
          this.ui.openModal('guide');
        }
        return;
      }

      if (this.ui.activeModal !== 'none') return;

      if (code === 'KeyM') {
        this.toggleMode();
        return;
      }

      if (code === 'KeyF') {
        // Mac trackpad friendly right-click / interact / place / adopt pet!
        this.handleRightClickOrInteract();
        return;
      }

      // Hotbar 1-9
      if (code.startsWith('Digit')) {
        const num = parseInt(code.replace('Digit', ''), 10);
        if (num >= 1 && num <= 9) {
          this.inventory.selectedHotbar = num - 1;
          this.ui.renderHotbar();
        }
      }

      // Double-space fly in creative mode
      if (code === 'Space' && !this.keys.has('Space') && this.mode === 'creative') {
        const now = performance.now();
        if (now - this.lastSpaceTime < 300) {
          this.isFlying = !this.isFlying;
          this.playerVel.y = 0;
          this.ui.setFlyingTouchVisible(this.isFlying);
          this.ui.showToast(this.isFlying ? '🪽 飞行已开启（空格上升，Shift下降）' : '🪽 飞行已关闭');
        }
        this.lastSpaceTime = now;
      }

      this.keys.add(code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    this.bindTouchEvents();
  }

  private bindTouchEvents() {
    const joyZone = this.ui.joystickZoneEl;
    const joyKnob = this.ui.joystickKnobEl;
    const maxRadius = 42;

    const updateJoy = (clientX: number, clientY: number) => {
      const rect = joyZone.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joyVec.x = dx / maxRadius;
      this.joyVec.y = -dy / maxRadius; // up = forward (+1)
    };

    joyZone.addEventListener(
      'touchstart',
      (e) => {
        if (!this.isPlayingActive()) return;
        e.preventDefault();
        if (this.joyTouchId === null && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          this.joyTouchId = t.identifier;
          updateJoy(t.clientX, t.clientY);
        }
      },
      { passive: false }
    );

    joyZone.addEventListener(
      'touchmove',
      (e) => {
        if (this.joyTouchId === null) return;
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.joyTouchId) {
            updateJoy(t.clientX, t.clientY);
            break;
          }
        }
      },
      { passive: false }
    );

    const endJoy = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.joyTouchId) {
          this.joyTouchId = null;
          this.joyVec.x = 0;
          this.joyVec.y = 0;
          joyKnob.style.transform = 'translate(0px, 0px)';
          break;
        }
      }
    };
    joyZone.addEventListener('touchend', endJoy);
    joyZone.addEventListener('touchcancel', endJoy);

    // Drag on canvas to look around
    const canvas = this.renderer.domElement;
    canvas.addEventListener(
      'touchstart',
      (e) => {
        if (!this.isTouchDevice) {
          this.isTouchDevice = true;
          document.body.classList.add('is-touch');
        }
        if (!this.isPlayingActive()) return;
        e.preventDefault();
        if (this.lookTouchId === null && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          this.lookTouchId = t.identifier;
          this.lookLastPos.x = t.clientX;
          this.lookLastPos.y = t.clientY;
        }
      },
      { passive: false }
    );

    canvas.addEventListener(
      'touchmove',
      (e) => {
        if (this.lookTouchId === null || !this.isPlayingActive()) return;
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.lookTouchId) {
            const dx = t.clientX - this.lookLastPos.x;
            const dy = t.clientY - this.lookLastPos.y;
            this.lookLastPos.x = t.clientX;
            this.lookLastPos.y = t.clientY;
            const sensitivity = 0.0052;
            this.yaw -= dx * sensitivity;
            this.pitch -= dy * sensitivity;
            this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch));
            break;
          }
        }
      },
      { passive: false }
    );

    const endLook = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.lookTouchId) {
          this.lookTouchId = null;
          break;
        }
      }
    };
    canvas.addEventListener('touchend', endLook);
    canvas.addEventListener('touchcancel', endLook);

    // Touch Action Buttons
    const mineBtn = this.ui.touchMineBtn;
    mineBtn.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        if (!this.isPlayingActive()) return;
        mineBtn.classList.add('pressed');
        this.leftMouseDown = true;
        this.handleLeftClickInstant();
      },
      { passive: false }
    );
    const stopMine = () => {
      mineBtn.classList.remove('pressed');
      this.leftMouseDown = false;
      this.miningProgress = 0;
      this.miningTargetKey = null;
      this.ui.setMiningProgress(0);
    };
    mineBtn.addEventListener('touchend', stopMine);
    mineBtn.addEventListener('touchcancel', stopMine);

    const placeBtn = this.ui.touchPlaceBtn;
    placeBtn.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        if (!this.isPlayingActive()) return;
        placeBtn.classList.add('pressed');
        this.handleRightClickOrInteract();
      },
      { passive: false }
    );
    placeBtn.addEventListener('touchend', () => placeBtn.classList.remove('pressed'));
    placeBtn.addEventListener('touchcancel', () => placeBtn.classList.remove('pressed'));

    const jumpBtn = this.ui.touchJumpBtn;
    jumpBtn.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        if (!this.isPlayingActive()) return;
        jumpBtn.classList.add('pressed');
        if (this.mode === 'creative') {
          const now = performance.now();
          if (now - this.lastTouchJumpTime < 320) {
            this.isFlying = !this.isFlying;
            this.playerVel.y = 0;
            this.ui.setFlyingTouchVisible(this.isFlying);
            this.ui.showToast(this.isFlying ? '🪽 飞行已开启（按住跳跃上升，下降键下降）' : '🪽 飞行已关闭');
          }
          this.lastTouchJumpTime = now;
        }
        this.touchJumping = true;
      },
      { passive: false }
    );
    const stopJump = () => {
      jumpBtn.classList.remove('pressed');
      this.touchJumping = false;
    };
    jumpBtn.addEventListener('touchend', stopJump);
    jumpBtn.addEventListener('touchcancel', stopJump);

    const downBtn = this.ui.touchDownBtn;
    downBtn.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        if (!this.isPlayingActive()) return;
        downBtn.classList.add('pressed');
        this.touchDescending = true;
      },
      { passive: false }
    );
    const stopDown = () => {
      downBtn.classList.remove('pressed');
      this.touchDescending = false;
    };
    downBtn.addEventListener('touchend', stopDown);
    downBtn.addEventListener('touchcancel', stopDown);
  }

  private getEyePosition(): THREE.Vector3 {
    return new THREE.Vector3(this.playerPos.x, this.playerPos.y + 1.55, this.playerPos.z);
  }

  private getLookDirection(): THREE.Vector3 {
    const dir = new THREE.Vector3(0, 0, -1);
    const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    dir.applyEuler(euler);
    return dir.normalize();
  }

  private handleLeftClickInstant() {
    const eye = this.getEyePosition();
    const dir = this.getLookDirection();

    // Check if attacking a land mob
    const sel = this.inventory.getSelected();
    const dmg = sel ? ITEMS[sel.itemId]?.damage ?? 2 : 2;
    if (this.entities.tryAttackMob(eye, dir, dmg)) {
      return;
    }

    // Creative mode instant block break
    if (this.mode === 'creative') {
      const hit = this.world.raycast(eye, dir, 6.5);
      if (hit && BLOCKS[hit.block].hardness >= 0) {
        this.breakBlock(hit.x, hit.y, hit.z, hit.block);
      }
    }
  }

  private breakBlock(x: number, y: number, z: number, bt: BlockType) {
    const isUnderwaterSlot =
      y <= SEA_LEVEL &&
      (this.world.isWater(x + 1, y, z) ||
        this.world.isWater(x - 1, y, z) ||
        this.world.isWater(x, y, z + 1) ||
        this.world.isWater(x, y, z - 1) ||
        this.world.isWater(x, y + 1, z));
    this.world.setBlock(x, y, z, isUnderwaterSlot ? BlockType.Water : BlockType.Air);
    sound.playBlockBreak();
    const def = BLOCKS[bt];
    this.entities.spawnParticles(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5), def.iconColor, 8, false);
    if (this.mode === 'survival') {
      this.hunger = Math.max(2, this.hunger - 0.08);
      if (def.drops) {
        this.inventory.addItem(def.drops, 1);
        this.ui.renderHotbar();
      }
    }
    this.tutorial.complete('mine');
  }

  private handleRightClickOrInteract() {
    const eye = this.getEyePosition();
    const dir = this.getLookDirection();
    const sel = this.inventory.getSelected();
    const heldId = sel ? sel.itemId : null;

    // 1. Try interacting with a Pet first!
    const petRes = this.entities.tryInteractPet(eye, dir, heldId);
    if (petRes) {
      if (petRes.action === 'adopted') {
        if (this.mode === 'survival') this.inventory.consumeSelected(1);
        this.ui.renderHotbar();
        this.tutorial.complete('adopt');
        this.saveGame();
        this.ui.showToast(`🎉 领养成功！${petRes.pet.name} 现在是你的专属小宠物啦！(按 P 管理)`);
      } else if (petRes.action === 'petted') {
        if (this.mode === 'survival') this.inventory.consumeSelected(1);
        this.ui.renderHotbar();
        this.ui.showToast(`❤️ ${petRes.pet.name} 开心地摇着尾巴！`);
      } else if (petRes.action === 'sit') {
        this.saveGame();
        this.ui.showToast(`🪑 ${petRes.pet.name} 乖乖坐下了`);
      } else if (petRes.action === 'follow') {
        this.saveGame();
        this.ui.showToast(`🐾 ${petRes.pet.name} 开始跟着你啦`);
      } else if (petRes.action === 'need_food') {
        this.ui.showToast(`🦴 请按数字键 2 拿出「万能宠物零食」再按 F 领养它！`);
      }
      return;
    }

    // 2. Check if interacting with a Crafting Table in the world
    const hit = this.world.raycast(eye, dir, 6.5);
    if (hit && hit.block === BlockType.CraftingTable) {
      this.clearInputState();
      document.exitPointerLock?.();
      this.ui.openModal('inventory');
      this.ui.renderInventoryAndCrafting(true);
      return;
    }

    // 3. Eat food if holding edible food
    if (sel && this.mode === 'survival') {
      const def = ITEMS[sel.itemId];
      if (def?.foodValue && (this.hunger < 10 || this.hp < 10)) {
        this.hunger = Math.min(10, this.hunger + def.foodValue);
        this.hp = Math.min(10, this.hp + 2);
        this.inventory.consumeSelected(1);
        sound.playEat();
        this.ui.renderHotbar();
        this.ui.showToast(`🍎 吃掉了 ${def.name}，恢复了体力！`);
        return;
      }
      if (def?.foodValue && !def.isBlock) {
        this.ui.showToast('😋 体力与饱食度都满啦！');
        return;
      }
    }

    // 4. Place block
    if (hit && sel && (hit.nx !== 0 || hit.ny !== 0 || hit.nz !== 0)) {
      const def = ITEMS[sel.itemId];
      if (def?.isBlock && def.blockType !== undefined) {
        const px = hit.x + hit.nx;
        const py = hit.y + hit.ny;
        const pz = hit.z + hit.nz;

        // Prevent placing solid block inside player AABB
        const overlapsPlayer =
          !BLOCKS[def.blockType].nonSolid &&
          px + 1 > this.playerPos.x - 0.3 &&
          px < this.playerPos.x + 0.3 &&
          py + 1 > this.playerPos.y &&
          py < this.playerPos.y + 1.75 &&
          pz + 1 > this.playerPos.z - 0.3 &&
          pz < this.playerPos.z + 0.3;

        if (!overlapsPlayer && this.world.setBlock(px, py, pz, def.blockType)) {
          sound.playBlockPlace();
          if (this.mode === 'survival') {
            this.inventory.consumeSelected(1);
            this.ui.renderHotbar();
          }
          this.tutorial.complete('place');
        }
      }
    }
  }

  private collidesAt(x: number, y: number, z: number): boolean {
    const hw = 0.28;
    const h = 1.72;
    const minX = Math.floor(x - hw);
    const maxX = Math.floor(x + hw);
    const minY = Math.floor(y);
    const maxY = Math.floor(y + h);
    const minZ = Math.floor(z - hw);
    const maxZ = Math.floor(z + hw);

    for (let bx = minX; bx <= maxX; bx++) {
      for (let by = minY; by <= maxY; by++) {
        for (let bz = minZ; bz <= maxZ; bz++) {
          if (this.world.isSolid(bx, by, bz)) return true;
        }
      }
    }
    return false;
  }

  private updatePlayer(dt: number) {
    const inWater = this.world.isWater(this.playerPos.x, this.playerPos.y + 0.5, this.playerPos.z);
    const headInWater = this.world.isWater(this.playerPos.x, this.playerPos.y + 1.5, this.playerPos.z);
    this.ui.setUnderwater(headInWater);

    if (inWater && !this.wasInWater) {
      sound.playSplash();
      this.tutorial.complete('ocean');
    }
    this.wasInWater = inWater;

    // Movement & fallback Arrow look
    let forward = 0;
    let right = 0;
    const active = this.isPlayingActive();
    if (active) {
      if (this.keys.has('KeyW')) forward += 1;
      if (this.keys.has('KeyS')) forward -= 1;
      if (this.keys.has('KeyD')) right += 1;
      if (this.keys.has('KeyA')) right -= 1;
      forward += this.joyVec.y;
      right += this.joyVec.x;

      const lookSpeed = 2.0;
      if (this.keys.has('ArrowLeft')) this.yaw += lookSpeed * dt;
      if (this.keys.has('ArrowRight')) this.yaw -= lookSpeed * dt;
      if (this.keys.has('ArrowUp')) this.pitch = Math.min(Math.PI / 2 - 0.01, this.pitch + lookSpeed * dt);
      if (this.keys.has('ArrowDown')) this.pitch = Math.max(-Math.PI / 2 + 0.01, this.pitch - lookSpeed * dt);
    }

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const moveDir = new THREE.Vector3(
      -sinY * forward + cosY * right,
      0,
      -cosY * forward - sinY * right
    );
    if (moveDir.lengthSq() > 1) moveDir.normalize();

    const baseSpeed = this.isFlying ? 11.0 : inWater ? 3.8 : 5.6;
    const targetVx = moveDir.x * baseSpeed;
    const targetVz = moveDir.z * baseSpeed;

    this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, targetVx, Math.min(1, dt * 14));
    this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, targetVz, Math.min(1, dt * 14));

    const wantJump = active && (this.keys.has('Space') || this.touchJumping);
    const wantDescend = active && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchDescending);

    if (this.isFlying) {
      let vy = 0;
      if (wantJump) vy += 8;
      if (wantDescend) vy -= 8;
      this.playerVel.y = vy;
    } else if (inWater) {
      this.playerVel.y -= 6.5 * dt;
      this.playerVel.y *= 0.92;
      if (wantJump) {
        this.playerVel.y = headInWater ? 4.5 : 7.4;
      }
    } else {
      this.playerVel.y -= 23.0 * dt;
      if (wantJump && this.onGround) {
        this.playerVel.y = 8.4;
        this.onGround = false;
      }
    }

    // Move & resolve axis by axis
    const nx = this.playerPos.x + this.playerVel.x * dt;
    if (!this.collidesAt(nx, this.playerPos.y, this.playerPos.z)) {
      this.playerPos.x = nx;
    } else {
      this.playerVel.x = 0;
    }

    const nz = this.playerPos.z + this.playerVel.z * dt;
    if (!this.collidesAt(this.playerPos.x, this.playerPos.y, nz)) {
      this.playerPos.z = nz;
    } else {
      this.playerVel.z = 0;
    }

    const ny = this.playerPos.y + this.playerVel.y * dt;
    if (!this.collidesAt(this.playerPos.x, ny, this.playerPos.z)) {
      this.playerPos.y = ny;
      this.onGround = false;
    } else {
      if (this.playerVel.y < 0) {
        this.onGround = true;
      }
      this.playerVel.y = 0;
    }

    // Void safety clamp
    if (this.playerPos.y < -8) {
      const sy = this.world.getSurfaceY(this.playerPos.x, this.playerPos.z);
      this.playerPos.y = sy + 0.5;
      this.playerVel.set(0, 0, 0);
    }

    // Track tutorial movement, gentle hunger drain & footstep audio
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (horizSpeed > 0.8) {
      this.moveAccum += horizSpeed * dt;
      if (this.moveAccum > 3.5) {
        this.tutorial.complete('move');
      }
      if (this.mode === 'survival') {
        this.hunger = Math.max(2, this.hunger - horizSpeed * dt * 0.015);
      }
      if (this.onGround || inWater) {
        this.stepAccum += horizSpeed * dt;
        if (this.stepAccum > 2.2) {
          this.stepAccum = 0;
          sound.playStep(inWater);
        }
      }
    }

    // Oxygen underwater (friendly slow drain, quick recovery)
    if (headInWater && this.mode === 'survival') {
      this.oxygen = Math.max(0, this.oxygen - dt * 0.45);
    } else {
      this.oxygen = Math.min(10, this.oxygen + dt * 3.5);
    }

    // Sync camera
    this.camera.position.copy(this.getEyePosition());
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }

  private updateMiningAndCrosshair(dt: number) {
    const eye = this.getEyePosition();
    const dir = this.getLookDirection();

    // Check if aiming at a pet for helpful prompt
    const pet = this.entities.findLookedAtPet(eye, dir);
    if (pet) {
      if (!pet.tamed) {
        this.ui.setTargetPrompt(`🐾 发现野生的${pet.name}！拿起 2 号「万能宠物零食」按 F 或右键领养`);
      } else {
        this.ui.setTargetPrompt(`❤️ ${pet.name} (${pet.sitting ? '坐下中' : '跟随中'}) · 按 F / 右键切换状态或喂食`);
      }
    } else {
      this.ui.setTargetPrompt(null);
    }

    const hit = this.world.raycast(eye, dir, 6.5);
    if (hit) {
      this.highlightBox.visible = true;
      this.highlightBox.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);

      if (this.leftMouseDown && this.mode === 'survival' && this.isPlayingActive()) {
        const key = `${hit.x},${hit.y},${hit.z}`;
        if (key !== this.miningTargetKey) {
          this.miningTargetKey = key;
          this.miningProgress = 0;
        }
        const def = BLOCKS[hit.block];
        if (def.hardness >= 0) {
          const sel = this.inventory.getSelected();
          const tool = sel ? ITEMS[sel.itemId] : null;
          let speedMult = 1.0;
          if (tool?.miningSpeed && tool.toolType === def.toolPreference) {
            speedMult = tool.miningSpeed;
          }
          const duration = Math.max(0.12, def.hardness / speedMult);
          this.miningProgress += dt / duration;
          this.ui.setMiningProgress(this.miningProgress);

          this.mineSoundTimer -= dt;
          if (this.mineSoundTimer <= 0) {
            this.mineSoundTimer = 0.22;
            sound.playMineHit();
          }

          if (this.miningProgress >= 1) {
            this.breakBlock(hit.x, hit.y, hit.z, hit.block);
            this.miningProgress = 0;
            this.miningTargetKey = null;
            this.ui.setMiningProgress(0);
          }
        }
      } else {
        this.miningProgress = 0;
        this.ui.setMiningProgress(0);
      }
    } else {
      this.highlightBox.visible = false;
      this.miningProgress = 0;
      this.ui.setMiningProgress(0);
    }
  }

  private updateSky(dt: number) {
    // Full day-night cycle = 360 seconds (6 minutes)
    this.timeOfDay = (this.timeOfDay + dt / 360) % 1;
    const angle = this.timeOfDay * Math.PI * 2 - Math.PI / 2;
    const sunY = Math.sin(angle);
    const sunX = Math.cos(angle);

    const dist = 75;
    this.sunMesh.position.set(this.playerPos.x + sunX * dist, this.playerPos.y + sunY * dist, this.playerPos.z - 18);
    this.moonMesh.position.set(this.playerPos.x - sunX * dist, this.playerPos.y - sunY * dist, this.playerPos.z + 18);

    this.sunLight.position.set(sunX * 40, Math.max(8, sunY * 50), 20);
    const dayFactor = THREE.MathUtils.clamp((sunY + 0.2) / 0.6, 0, 1);

    const daySky = new THREE.Color('#7ec8f8');
    const nightSky = new THREE.Color('#0f172a');
    const skyColor = nightSky.clone().lerp(daySky, dayFactor);
    this.scene.background = skyColor;
    (this.scene.fog as THREE.Fog).color.copy(skyColor);

    this.sunLight.intensity = 0.15 + dayFactor * 0.85;
    this.hemiLight.intensity = 0.28 + dayFactor * 0.62;
  }

  private saveGame() {
    try {
      const data = {
        pos: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
        mode: this.mode,
        hp: this.hp,
        hunger: this.hunger,
        inventory: this.inventory.serialize(),
        tutorial: this.tutorial.serialize(),
        diffs: this.world.serializeDiffs(),
        pets: this.entities.serializePets(),
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch {
      // ignore storage quota errors
    }
  }

  private loadGame() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (Array.isArray(data.pos) && data.pos.length === 3) {
        this.playerPos.set(data.pos[0], data.pos[1], data.pos[2]);
      }
      if (typeof data.hp === 'number') this.hp = data.hp;
      if (typeof data.hunger === 'number') this.hunger = data.hunger;
      if (data.inventory) this.inventory.load(data.inventory);
      if (data.tutorial) this.tutorial.load(data.tutorial);
      if (data.diffs) {
        this.world.loadDiffs(data.diffs);
      }
      this.world.updateChunksAround(this.playerPos.x, this.playerPos.z, 4);
      this.world.rebuildAllDirtyImmediate();
      if (Array.isArray(data.pets)) {
        for (const p of data.pets) {
          this.entities.spawnPet(p.species, p.x, p.y, p.z, true, p.name, p.collarColor, p.sitting);
        }
      }
    } catch {
      // ignore corrupted save
    }
  }

  private loop = () => {
    requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    this.updateSky(dt);
    this.world.updateChunksAround(this.playerPos.x, this.playerPos.z, 4);

    const isNight = Math.sin(this.timeOfDay * Math.PI * 2 - Math.PI / 2) < -0.1;

    if (this.started && this.ui.activeModal === 'none') {
      this.updatePlayer(dt);
      this.updateMiningAndCrosshair(dt);
    } else if (!this.started) {
      // Gentle scenic camera pan behind start screen
      this.yaw += dt * 0.12;
      this.camera.position.set(this.playerPos.x, this.playerPos.y + 4, this.playerPos.z);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = this.yaw;
      this.camera.rotation.x = -0.2;
    }

    this.entities.update(dt, this.playerPos, isNight, this.mode, (dmg) => {
      if (this.mode !== 'survival') return;
      this.hp = Math.max(0, this.hp - dmg);
      sound.playHurt();
      this.ui.flashHurt();
      if (this.hp <= 0) {
        this.hp = 10;
        this.hunger = 10;
        const sy = this.world.getSurfaceY(0.5, 0.5);
        this.playerPos.set(0.5, sy + 0.5, 0.5);
        this.ui.showToast('💫 你回到了安全的出生点！');
      }
    });

    // Periodic HUD & auto-save updates
    this.uiTickTimer += dt;
    if (this.uiTickTimer >= 0.2) {
      this.uiTickTimer = 0;
      const biome = this.world.getBiomeAt(this.playerPos.x, this.playerPos.z);
      const inWater = this.world.isWater(this.playerPos.x, this.playerPos.y + 0.5, this.playerPos.z);
      this.ui.updateVitals(this.hp, this.hunger, this.oxygen, this.mode, inWater);
      this.ui.updateStatus(
        isNight,
        biome,
        this.playerPos.x,
        this.playerPos.y,
        this.playerPos.z,
        this.entities.getAdoptedPets().length,
        inWater || biome === 'ocean'
      );
    }

    if (this.started) {
      this.saveTimer += dt;
      if (this.saveTimer >= 20) {
        this.saveTimer = 0;
        this.saveGame();
      }
    }

    this.renderer.render(this.scene, this.camera);
  };
}
