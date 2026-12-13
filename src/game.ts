import * as THREE from 'three';
import { AntiAddictionManager } from './antiAddiction';
import { sound } from './audio';
import { BLOCKS, ITEMS } from './blocks';
import { HOTBAR_SIZE, Inventory, RECIPES } from './crafting';
import { EntityManager } from './entities';
import { createLanWorld, deleteLanWorld, fetchServerInfo, MultiplayerClient } from './multiplayer';
import { RemotePlayerManager } from './remotePlayers';
import { createTextureAtlas, TextureAtlas } from './textures';
import { BlockType, GameMode, ItemId, ServerInfo } from './types';
import { GameUI } from './ui';
import { SEA_LEVEL, VoxelWorld } from './world';

const SAVE_KEY = 'minecraft_mac_save_v1';
const MP_PLAYER_SAVE_KEY = 'minecraft_mac_mp_player_v1';
const PLAYER_NAME_KEY = 'minecraft_mac_player_name_v1';

interface WebkitFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export class MinecraftGame {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private atlas: TextureAtlas;
  private world: VoxelWorld;
  private entities: EntityManager;
  private inventory: Inventory;
  private antiAddiction: AntiAddictionManager;
  private ui: GameUI;
  private mp: MultiplayerClient;
  private remotePlayers: RemotePlayerManager;

  // Multiplayer state
  private isMultiplayer = false;
  private playerName = '冒险家';
  private currentWorldId = 'default';
  private currentWorldName = '主世界';
  private currentWorldCreatorId: string | null = null;
  private currentWorldCreatorName: string | null = null;
  private serverInfo: ServerInfo | null = null;
  private serverPollTimer: number | null = null;
  private petSyncTimer = 0;

  // Lighting & Sky
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private sunMesh: THREE.Mesh;
  private moonMesh: THREE.Mesh;
  private highlightBox: THREE.LineSegments;
  private readonly daySkyColor = new THREE.Color('#7ec8f8');
  private readonly nightSkyColor = new THREE.Color('#0f172a');
  private readonly currentSkyColor = new THREE.Color('#87ceeb');
  private readonly tmpEyePos = new THREE.Vector3();
  private readonly tmpLookDir = new THREE.Vector3();
  private readonly tmpLookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpMoveDir = new THREE.Vector3();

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
  private userExitedFullscreen = false;
  private leftMouseDown = false;
  private miningTargetKey: string | null = null;
  private miningProgress = 0;
  private mineSoundTimer = 0;

  // Touch state
  private joyTouchId: number | null = null;
  private joyVec = { x: 0, y: 0 };
  private touchJoyFull = false;
  private touchSprintCharge = 0;
  private touchSprinting = false;
  private lookTouchId: number | null = null;
  private lookLastPos = { x: 0, y: 0 };
  private screenTouchStartPos = { x: 0, y: 0 };
  private screenTouchMoved = false;
  private screenTouchLongPress = false;
  private screenTouchHoldTimer: number | null = null;
  private touchRingHideTimer: number | null = null;
  private touchActionCooldown = 0;
  private touchJumping = false;
  private touchJumpBuffer = 0;
  private touchDescending = false;
  private lastTouchJumpTapTime = 0;

  // World clock (starts in bright morning)
  private timeOfDay = 0.25; // 0..1 (0.25 = morning, 0.5 = noon, 0.75 = sunset, 0.9 = night)
  private lastFrameTime = performance.now();
  private lastRenderTime = 0;
  private needsRenderOnce = true;
  private saveTimer = 0;
  private uiTickTimer = 0;
  private started = false;

  constructor(container: HTMLElement, uiRoot: HTMLElement) {
    this.container = container;
    this.atlas = createTextureAtlas();

    this.isTouchDevice =
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;
    if (this.isTouchDevice) {
      document.body.classList.add('is-touch');
    }

    // Renderer (capped pixelRatio & default powerPreference to reduce Mac/iPad GPU heat & usage)
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'default' });
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.container.appendChild(this.renderer.domElement);

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.scene.background = this.currentSkyColor;
    this.scene.fog = new THREE.Fog('#87ceeb', 34, 72);

    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 140);
    this.handleResize();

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

    // World, Inventory, Entities
    this.world = new VoxelWorld(202612, this.atlas);
    this.scene.add(this.world.group);

    this.entities = new EntityManager(this.world);
    this.scene.add(this.entities.group);

    this.mp = new MultiplayerClient();
    this.remotePlayers = new RemotePlayerManager();
    this.scene.add(this.remotePlayers.group);

    const savedName = localStorage.getItem(PLAYER_NAME_KEY)?.trim().slice(0, 12);
    if (savedName) {
      this.playerName = savedName;
    }

    this.inventory = new Inventory();
    this.antiAddiction = new AntiAddictionManager();

    this.ui = new GameUI(uiRoot, this.atlas, this.inventory, this.antiAddiction, {
      onStartGame: (mode, resetWorld) => this.startGame(mode, resetWorld),
      onStartMultiplayer: (mode, playerName, worldId) => this.startMultiplayerGame(mode, playerName, worldId),
      onCreateLanWorld: (name, seed) => this.handleCreateLanWorld(name, seed),
      onDeleteLanWorld: (worldId) => this.handleDeleteLanWorld(worldId),
      onSwitchLanWorld: (worldId) => this.switchMultiplayerWorld(worldId),
      onResume: () => {
        if (!this.userExitedFullscreen && !this.isFullscreen()) {
          void this.enterFullscreen(true);
        }
        this.requestLock();
      },
      onCraft: (recipeId) => this.handleCraft(recipeId),
      onSelectHotbar: (idx) => {
        this.inventory.selectedHotbar = idx;
        this.ui.renderHotbar();
      },
      onSwapSlots: (a, b) => this.inventory.swapSlots(a, b),
      onToggleMode: () => this.toggleMode(),
      onSaveGame: () => {
        this.saveGame();
        this.ui.showToast(
          this.isMultiplayer
            ? '💾 个人背包与宠物已保存（共享世界自动保存在服务器）'
            : '💾 世界与宠物已保存到本地！'
        );
      },
      onRenamePet: (id, name) => {
        const trimmed = name.trim().slice(0, 12);
        if (!trimmed) {
          this.ui.renderPets(this.entities.getAdoptedPets());
          this.ui.showToast('⚠️ 宠物名字不能为空哦！');
          return;
        }
        this.entities.renamePet(id, trimmed);
        this.syncSingleOwnedPet(id);
        this.saveGame();
        this.ui.showToast(`🐾 已给宠物改名为「${trimmed}」`);
      },
      onTogglePetSit: (id) => {
        this.entities.togglePetSit(id);
        this.syncSingleOwnedPet(id);
        this.saveGame();
        this.ui.renderPets(this.entities.getAdoptedPets());
      },
      onTeleportPet: (id) => {
        this.entities.teleportPetTo(id, this.playerPos);
        this.syncSingleOwnedPet(id);
        this.saveGame();
        this.ui.renderPets(this.entities.getAdoptedPets());
        this.ui.showToast('✨ 小宠物已传送到你身边！');
      },
      onSendChat: (text) => {
        if (this.isMultiplayer) {
          this.mp.sendChat(text);
        }
      },
      onCloseChat: () => {
        this.requestLock();
      },
      onTeleportToPlayer: (playerId) => this.teleportToPlayer(playerId),
      onResetSharedWorld: () => {
        if (this.isMultiplayer) {
          this.mp.sendWorldReset();
          this.ui.closeAllModals();
          this.requestLock();
        }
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
      onOpenPlayers: () => this.openPlayersModal(),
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
      onOpenAntiAddiction: () => {
        this.clearInputState();
        if (!this.isTouchDevice) document.exitPointerLock?.();
        this.ui.openAntiAddictionModal();
      },
      onAntiAddictionUnlocked: () => {
        if (this.started && this.ui.activeModal === 'none') {
          this.requestLock();
        }
      },
      onToggleFullscreen: () => this.toggleFullscreen(),
      onReturnToMainMenu: () => this.returnToMainMenu(),
    });

    this.antiAddiction.onWarning = (msg) => {
      sound.playRestChime();
      this.ui.showToast(msg);
    };
    this.antiAddiction.onLockStateChange = (reason) => {
      if (reason !== 'none') {
        if (this.started) {
          this.clearInputState();
          if (!this.isTouchDevice) document.exitPointerLock?.();
          this.saveGame();
          sound.playRestChime();
          this.ui.openAntiAddictionLock(this.antiAddiction.getStatus());
        }
      } else if (this.ui.activeModal === 'antiAddictionLock') {
        this.ui.closeAntiAddictionLock();
        if (this.started) {
          this.requestLock();
        }
      }
      this.ui.updateAntiAddictionUI();
    };

    this.ui.setInitialPlayerName(this.playerName);
    const urlWorldId = new URLSearchParams(window.location.search).get('world')?.trim();
    if (urlWorldId) {
      this.ui.selectStartWorld(urlWorldId);
    }
    this.startServerInfoPolling();

    // Pre-generate spawn chunks so background behind start screen is already alive!
    this.world.updateChunksAround(0, 0, 4);
    this.world.rebuildAllDirtyImmediate();
    const spawnY = this.world.getSurfaceY(0.5, 0.5);
    this.playerPos.set(0.5, spawnY + 0.2, 0.5);
    this.entities.spawnInitialEntities(0.5, 0.5);

    this.bindEvents();
    this.handleResize();
    this.syncFullscreenUI();
    this.loop();
  }

  private startServerInfoPolling() {
    const refresh = async () => {
      if (this.started) {
        this.stopServerInfoPolling();
        return;
      }
      const info = await fetchServerInfo();
      this.serverInfo = info;
      this.ui.updateStartServerInfo(info);
    };
    void refresh();
    if (this.serverPollTimer !== null) clearInterval(this.serverPollTimer);
    this.serverPollTimer = window.setInterval(() => {
      void refresh();
    }, 3000);
  }

  private stopServerInfoPolling() {
    if (this.serverPollTimer !== null) {
      clearInterval(this.serverPollTimer);
      this.serverPollTimer = null;
    }
  }

  private async handleCreateLanWorld(name: string, seed: string) {
    try {
      const creatorName = this.ui.getPlayerNameInput() || this.playerName;
      const { world, serverInfo } = await createLanWorld(name, seed, creatorName);
      this.serverInfo = serverInfo;
      this.ui.selectStartWorld(world.id);
      this.ui.updateStartServerInfo(serverInfo);
      this.ui.showToast(`🌍 已创建新共享世界「${world.name}」（种子 ${world.seed}）`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '创建世界失败';
      this.ui.showToast(`⚠️ ${msg}`);
    }
  }

  private async handleDeleteLanWorld(worldId: string) {
    try {
      const { serverInfo } = await deleteLanWorld(worldId);
      this.serverInfo = serverInfo;
      this.ui.updateStartServerInfo(serverInfo);
      this.ui.showToast('🗑️ 已删除共享世界');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '删除世界失败';
      this.ui.showToast(`⚠️ ${msg}`);
    }
  }

  private switchMultiplayerWorld(worldId: string) {
    if (!this.isMultiplayer || worldId === this.currentWorldId) return;
    this.saveGame();
    this.ui.closeAllModals();
    this.startMultiplayerGame(this.mode, this.playerName, worldId);
  }

  private returnToMainMenu() {
    if (!this.started) return;
    this.saveGame();
    this.started = false;
    this.clearInputState();
    this.isFlying = false;
    this.ui.setFlyingTouchVisible(false);
    this.ui.setMiningProgress(0);
    this.ui.setTargetPrompt(null);
    if (this.isMultiplayer) {
      this.mp.disconnect();
      this.isMultiplayer = false;
      this.ui.setMultiplayerUI(false);
      this.remotePlayers.clear();
      this.entities.clearRemotePets();
    }
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    this.ui.showStartScreen();
    this.startServerInfoPolling();
    this.ui.showToast('💾 已保存进度并返回主界面');
  }

  private startGame(mode: GameMode, resetWorld: boolean) {
    this.stopServerInfoPolling();
    this.isMultiplayer = false;
    this.ui.setMultiplayerUI(false);
    this.mp.disconnect();
    this.remotePlayers.clear();
    this.entities.clearRemotePets();
    if (this.world.seed !== 202612) {
      this.world.setSeed(202612);
    }

    this.mode = mode;
    this.clearInputState();
    if (resetWorld) {
      localStorage.removeItem(SAVE_KEY);
      this.inventory.giveStarterKit();
      this.hp = 10;
      this.hunger = 10;
      this.oxygen = 10;
      this.isFlying = false;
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
    this.userExitedFullscreen = false;
    this.ui.renderHotbar();
    void this.enterFullscreen(true);
    this.requestLock();
  }

  private vhProbe: HTMLDivElement | null = null;
  private vpDebugEl: HTMLDivElement | null = null;

  /** Height of a fixed element sized with the given CSS length (e.g. 100lvh / 100vh). */
  private probeCssHeight(cssHeight: string): number {
    if (!this.vhProbe) {
      const el = document.createElement('div');
      el.style.cssText =
        'position:fixed;top:0;left:0;width:1px;visibility:hidden;pointer-events:none;z-index:-1;';
      document.body.appendChild(el);
      this.vhProbe = el;
    }
    this.vhProbe.style.height = cssHeight;
    return Math.round(this.vhProbe.getBoundingClientRect().height);
  }

  private getViewportSize(): { width: number; height: number; expandStandalone: boolean } {
    const width = Math.max(1, Math.round(window.innerWidth || document.documentElement.clientWidth));
    const innerH = Math.max(1, Math.round(window.innerHeight || document.documentElement.clientHeight));
    let height = innerH;
    let expandStandalone = false;

    // iOS / iPadOS Home Screen web apps with a black-translucent status bar report
    // innerHeight / 100% shorter than the real screen (by the status bar height),
    // which leaves a dark strip at the bottom in both orientations.
    if (this.isStandaloneApp()) {
      const sw = Math.round(window.screen.width);
      const sh = Math.round(window.screen.height);
      const isLandscape = width > innerH;
      const screenH = isLandscape ? Math.min(sw, sh) : Math.max(sw, sh);
      const screenW = isLandscape ? Math.max(sw, sh) : Math.min(sw, sh);
      // Only trust the screen size when the app really spans the full screen width
      // (avoids stretching in iPad Split View / Stage Manager windows).
      const fullWidth = Math.abs(width - screenW) <= 4;

      const candidates = [
        innerH,
        Math.round(document.documentElement.clientHeight),
        Math.round(window.visualViewport?.height ?? 0),
        this.probeCssHeight('100vh'),
        CSS.supports?.('height', '100lvh') ? this.probeCssHeight('100lvh') : 0,
        Math.round(window.outerHeight || 0),
        fullWidth ? screenH : 0,
      ];
      const cap = fullWidth ? screenH : innerH + 90;
      const best = Math.min(cap, Math.max(...candidates));
      if (best > innerH) {
        height = best;
        expandStandalone = true;
      }
    }

    return { width, height, expandStandalone };
  }

  private getTargetPixelRatio(): number {
    const dpr = window.devicePixelRatio || 1;
    // Pixel-art voxels stay crisp at 1.25x on iPad/mobile and 1.5x on Retina desktop,
    // cutting GPU fill-rate by ~44%-60% compared to full 2x.
    return Math.min(dpr, this.isTouchDevice ? 1.25 : 1.5);
  }

  private handleResize() {
    const { width, height, expandStandalone } = this.getViewportSize();
    if (width <= 0 || height <= 0) return;
    const root = document.documentElement;
    root.classList.toggle('is-standalone', this.isStandaloneApp());
    if (expandStandalone) {
      root.style.setProperty('--app-height', `${height}px`);
    } else {
      root.style.removeProperty('--app-height');
    }
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(width, height, false);
    this.needsRenderOnce = true;
    this.updateViewportDebug(width, height);
  }

  /** Open the game with ?vpdebug to show viewport metrics (for diagnosing device layout issues). */
  private updateViewportDebug(appW: number, appH: number) {
    if (!new URLSearchParams(location.search).has('vpdebug')) return;
    if (!this.vpDebugEl) {
      const el = document.createElement('div');
      el.style.cssText =
        'position:fixed;left:50%;top:40%;transform:translateX(-50%);z-index:9999;background:rgba(0,0,0,.8);color:#0f0;font:12px/1.4 monospace;padding:8px 10px;border-radius:8px;pointer-events:none;white-space:pre;';
      document.body.appendChild(el);
      this.vpDebugEl = el;
    }
    const cs = getComputedStyle(document.documentElement);
    const rect = this.container.getBoundingClientRect();
    this.vpDebugEl.textContent = [
      `standalone=${this.isStandaloneApp()} dpr=${window.devicePixelRatio}`,
      `inner=${window.innerWidth}x${window.innerHeight}`,
      `outer=${window.outerWidth}x${window.outerHeight}`,
      `screen=${screen.width}x${screen.height}`,
      `clientH=${document.documentElement.clientHeight} vv=${Math.round(window.visualViewport?.height ?? 0)}`,
      `100vh=${this.probeCssHeight('100vh')} 100lvh=${this.probeCssHeight('100lvh')}`,
      `app=${appW}x${appH} --app-height=${cs.getPropertyValue('--app-height') || '-'}`,
      `container top=${Math.round(rect.top)} h=${Math.round(rect.height)}`,
    ].join('\n');
  }

  private isFullscreenSupported(): boolean {
    const doc = document as WebkitFullscreenDocument;
    const el = document.documentElement as WebkitFullscreenElement;
    return Boolean(
      (doc.fullscreenEnabled || doc.webkitFullscreenEnabled) &&
        (el.requestFullscreen || el.webkitRequestFullscreen)
    );
  }

  private isStandaloneApp(): boolean {
    const nav = navigator as Navigator & { standalone?: boolean };
    return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
  }

  private shouldUseBrowserFullscreen(): boolean {
    return !this.isTouchDevice && !this.isStandaloneApp() && this.isFullscreenSupported();
  }

  private isFullscreen(): boolean {
    const doc = document as WebkitFullscreenDocument;
    return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
  }

  private syncFullscreenUI() {
    const fs = this.isFullscreen();
    document.body.classList.toggle('is-fullscreen', fs);
    document.body.classList.toggle('no-fullscreen', !this.shouldUseBrowserFullscreen());
    this.ui.setFullscreenState(fs);
  }

  private async enterFullscreen(silent = false): Promise<boolean> {
    if (this.isFullscreen()) return true;
    if (!this.shouldUseBrowserFullscreen()) {
      return false;
    }
    const el = document.documentElement as WebkitFullscreenElement;
    try {
      if (el.requestFullscreen) {
        try {
          await el.requestFullscreen({ navigationUI: 'hide' });
        } catch {
          await el.requestFullscreen();
        }
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
      this.userExitedFullscreen = false;
      this.syncFullscreenUI();
      this.handleResize();
      return true;
    } catch {
      if (!silent) {
        this.ui.showToast('⚠️ 浏览器阻止了全屏请求，请再次点击「全屏」按钮或按 V 键');
      }
      return false;
    }
  }

  private async exitFullscreen(): Promise<void> {
    if (!this.isFullscreen()) return;
    const doc = document as WebkitFullscreenDocument;
    try {
      if (doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // ignore exit errors
    } finally {
      this.syncFullscreenUI();
      this.handleResize();
    }
  }

  private toggleFullscreen() {
    if (!this.shouldUseBrowserFullscreen()) return;
    if (this.isFullscreen()) {
      this.userExitedFullscreen = true;
      void this.exitFullscreen();
    } else {
      this.userExitedFullscreen = false;
      void this.enterFullscreen(false);
    }
  }

  private showTouchMineRing(x: number, y: number, expanding = false) {
    if (this.touchRingHideTimer !== null) {
      clearTimeout(this.touchRingHideTimer);
      this.touchRingHideTimer = null;
    }
    const ring = this.ui.touchActionRingEl;
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    ring.classList.add('visible');
    ring.classList.toggle('expanding', expanding);
  }

  private hideTouchMineRing(delayMs = 0) {
    if (this.touchRingHideTimer !== null) {
      clearTimeout(this.touchRingHideTimer);
      this.touchRingHideTimer = null;
    }
    const ring = this.ui.touchActionRingEl;
    ring.classList.remove('expanding');
    if (delayMs > 0) {
      this.touchRingHideTimer = window.setTimeout(() => {
        ring.classList.remove('visible');
        this.touchRingHideTimer = null;
      }, delayMs);
    } else {
      ring.classList.remove('visible');
    }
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
    this.touchJumpBuffer = 0;
    this.touchDescending = false;
    this.lastTouchJumpTapTime = 0;
    this.joyTouchId = null;
    this.joyVec.x = 0;
    this.joyVec.y = 0;
    this.touchJoyFull = false;
    this.touchSprintCharge = 0;
    this.touchSprinting = false;
    this.ui.joystickZoneEl.classList.remove('sprinting', 'sprint-charging');
    this.ui.joystickSprintRingEl.style.setProperty('--sprint-progress', '0');
    this.ui.joystickKnobEl.style.transform = 'translate(0px, 0px)';
    this.ui.touchJumpBtn.classList.remove('pressed');
    this.ui.touchPlaceBtn.classList.remove('pressed');
    this.ui.touchDownBtn.classList.remove('pressed');
    if (this.screenTouchHoldTimer !== null) {
      clearTimeout(this.screenTouchHoldTimer);
      this.screenTouchHoldTimer = null;
    }
    this.hideTouchMineRing(0);
    this.lookTouchId = null;
    this.screenTouchMoved = false;
    this.screenTouchLongPress = false;
    this.touchActionCooldown = 0;
  }

  private startMultiplayerGame(mode: GameMode, playerName: string, worldId = 'default') {
    this.stopServerInfoPolling();
    this.isMultiplayer = true;
    this.mode = mode;
    this.playerName = playerName.trim().slice(0, 12) || '冒险家';
    this.currentWorldId = worldId || 'default';
    const knownWorld = this.serverInfo?.worlds.find((w) => w.id === this.currentWorldId);
    this.currentWorldName = knownWorld?.name || '主世界';
    this.currentWorldCreatorId = knownWorld?.creatorId ?? null;
    this.currentWorldCreatorName = knownWorld?.creatorName ?? null;
    const initialSeed = knownWorld?.seed ?? 202612;

    localStorage.setItem(PLAYER_NAME_KEY, this.playerName);
    this.ui.setMultiplayerUI(true);
    this.clearInputState();
    this.remotePlayers.clear();
    this.entities.clearRemotePets();

    if (this.mode === 'survival') {
      this.isFlying = false;
      this.ui.setFlyingTouchVisible(false);
    }

    this.world.setSeed(initialSeed);
    this.world.updateChunksAround(0, 0, 4);
    this.world.rebuildAllDirtyImmediate();
    const sy = this.world.getSurfaceY(0.5, 0.5);
    this.playerPos.set(0.5, sy + 0.2, 0.5);
    this.playerVel.set(0, 0, 0);

    this.entities.resetAndRespawn(0.5, 0.5);
    this.loadMultiplayerPlayerProfile(this.currentWorldId);

    this.ui.updateMultiplayerBadge(false, 1, this.currentWorldName);
    this.started = true;
    this.userExitedFullscreen = false;
    this.ui.renderHotbar();

    this.mp.connect(this.playerName, this.mode, this.currentWorldId, {
      onConnected: () => {
        this.ui.updateMultiplayerBadge(true, 1 + this.remotePlayers.getPlayers().length, this.currentWorldName);
      },
      onDisconnected: () => {
        this.ui.updateMultiplayerBadge(false, 1 + this.remotePlayers.getPlayers().length, this.currentWorldName);
        this.ui.showToast('🔴 与联机服务器断开，正在自动重连...');
      },
      onWelcome: (payload) => {
        this.serverInfo = payload.serverInfo;
        this.currentWorldId = payload.worldId || this.currentWorldId;
        this.currentWorldName = payload.worldName || this.currentWorldName;
        this.currentWorldCreatorId = payload.worldCreatorId ?? null;
        this.currentWorldCreatorName = payload.worldCreatorName ?? null;
        if (this.world.seed !== payload.seed) {
          this.world.setSeed(payload.seed);
          this.world.updateChunksAround(0, 0, 4);
          this.world.rebuildAllDirtyImmediate();
          const newSy = this.world.getSurfaceY(0.5, 0.5);
          this.playerPos.set(0.5, newSy + 0.2, 0.5);
          this.entities.resetAndRespawn(0.5, 0.5);
          this.loadMultiplayerPlayerProfile(this.currentWorldId);
        }
        this.world.loadDiffs(payload.diffs);
        this.timeOfDay = payload.timeOfDay;
        this.world.updateChunksAround(this.playerPos.x, this.playerPos.z, 4);
        this.world.rebuildAllDirtyImmediate();
        this.ensureSafePlayerPosition();

        this.remotePlayers.setPlayers(payload.players);
        this.entities.clearRemotePets();
        for (const pet of payload.pets) {
          this.entities.upsertRemotePet(pet);
        }

        const ownPets = this.entities.getOwnedSharedPets(payload.playerId, payload.player.name);
        for (const pet of ownPets) {
          this.mp.sendPetUpsert(pet);
        }

        const total = 1 + payload.players.length;
        this.ui.updateMultiplayerBadge(true, total, this.currentWorldName);
        this.ui.addChatMessage({
          system: true,
          text: `🌐 已加入共享世界「${this.currentWorldName}」（当前 ${total} 人在线），按 T 聊天、按 U 查看队友或切换世界`,
        });
        this.ui.showToast(`🌐 已加入「${this.currentWorldName}」！当前 ${total} 人在线`);

        if (this.ui.activeModal === 'players') {
          this.refreshPlayersModal();
        }
      },
      onPlayerJoin: (player) => {
        this.remotePlayers.addOrUpdatePlayer(player);
        const total = 1 + this.remotePlayers.getPlayers().length;
        this.ui.updateMultiplayerBadge(true, total, this.currentWorldName);
        this.ui.addChatMessage({ system: true, text: `👋 ${player.name} 加入了世界` });
        this.ui.showToast(`👋 ${player.name} 加入了世界`);
        if (this.ui.activeModal === 'players') {
          this.refreshPlayersModal();
        }
      },
      onPlayerLeave: (playerId, name) => {
        this.remotePlayers.removePlayer(playerId);
        this.entities.removeRemotePetsByOwner(playerId);
        const total = 1 + this.remotePlayers.getPlayers().length;
        this.ui.updateMultiplayerBadge(true, total, this.currentWorldName);
        this.ui.addChatMessage({ system: true, text: `👋 ${name} 离开了世界` });
        if (this.ui.activeModal === 'players') {
          this.refreshPlayersModal();
        }
      },
      onPlayerState: (state) => {
        this.remotePlayers.updatePlayerState(state);
      },
      onPlayerAction: (playerId, action) => {
        if (action === 'swing') {
          this.remotePlayers.triggerSwing(playerId);
        }
      },
      onBlockUpdate: (x, y, z, block) => {
        const prev = this.world.getBlock(x, y, z);
        this.world.applyRemoteBlock(x, y, z, block);
        const dist = Math.hypot(x + 0.5 - this.playerPos.x, y + 0.5 - this.playerPos.y, z + 0.5 - this.playerPos.z);
        if (dist <= 24) {
          if (block === BlockType.Air || block === BlockType.Water) {
            sound.playBlockBreak();
            const color = BLOCKS[prev]?.iconColor || '#cbd5e1';
            this.entities.spawnParticles(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5), color, 6, false);
          } else {
            sound.playBlockPlace();
            const color = BLOCKS[block]?.iconColor || '#cbd5e1';
            this.entities.spawnParticles(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5), color, 4, true);
          }
        }
      },
      onChat: (msg) => {
        this.ui.addChatMessage(msg);
        if (!this.ui.isChatOpen() && msg.playerId !== this.mp.playerId) {
          this.ui.showToast(`💬 ${msg.name}: ${msg.text}`);
        }
      },
      onPetSync: (payload) => {
        if (payload.action === 'upsert') {
          this.entities.upsertRemotePet(payload.pet);
        } else {
          this.entities.removeRemotePetsByOwner(payload.ownerId, payload.petId);
        }
      },
      onPetPositions: (ownerId, updates) => {
        this.entities.updateRemotePetPositions(ownerId, updates);
      },
      onTimeSync: (serverTime) => {
        let diff = serverTime - this.timeOfDay;
        if (diff > 0.5) diff -= 1;
        if (diff < -0.5) diff += 1;
        if (Math.abs(diff) > 0.03) {
          this.timeOfDay = serverTime;
        } else {
          this.timeOfDay = (this.timeOfDay + diff * 0.5 + 1) % 1;
        }
      },
      onWorldReset: (_seed, timeOfDay, resetBy) => {
        this.world.resetWorld();
        this.timeOfDay = timeOfDay;
        this.world.updateChunksAround(0, 0, 4);
        this.world.rebuildAllDirtyImmediate();
        const resetY = this.world.getSurfaceY(0.5, 0.5);
        this.playerPos.set(0.5, resetY + 0.5, 0.5);
        this.playerVel.set(0, 0, 0);
        this.ui.addChatMessage({ system: true, text: `🔄 ${resetBy} 重置了共享多人世界！` });
        this.ui.showToast(`🔄 ${resetBy} 重置了共享多人世界！`);
      },
      onError: (message) => {
        this.ui.showToast(`⚠️ ${message}`);
      },
    });

    void this.enterFullscreen(true);
    this.requestLock();
  }

  private ensureSafePlayerPosition() {
    if (!this.collidesAt(this.playerPos.x, this.playerPos.y, this.playerPos.z)) return;
    for (let dy = 1; dy <= 16; dy++) {
      if (!this.collidesAt(this.playerPos.x, this.playerPos.y + dy, this.playerPos.z)) {
        this.playerPos.y += dy;
        return;
      }
    }
    this.playerPos.y = this.world.getSurfaceY(this.playerPos.x, this.playerPos.z) + 0.5;
  }

  private syncSingleOwnedPet(petId: string) {
    if (!this.isMultiplayer || !this.mp.playerId) return;
    const list = this.entities.getOwnedSharedPets(this.mp.playerId, this.playerName);
    const match = list.find((p) => p.id === petId);
    if (match) {
      this.mp.sendPetUpsert(match);
    }
  }

  private refreshPlayersModal() {
    const allWorlds = this.serverInfo?.worlds ?? [];
    const localClientId = this.mp.clientId ?? this.serverInfo?.clientId ?? null;
    const isCreator = Boolean(
      this.currentWorldCreatorId && localClientId && this.currentWorldCreatorId === localClientId
    );
    this.ui.renderPlayersModal(
      {
        id: this.currentWorldId,
        name: this.currentWorldName,
        seed: this.world.seed,
        creatorName: this.currentWorldCreatorName,
        isCreator,
      },
      allWorlds,
      {
        name: this.playerName,
        color: this.mp.playerColor,
        mode: this.mode,
        x: this.playerPos.x,
        y: this.playerPos.y,
        z: this.playerPos.z,
      },
      this.remotePlayers.getPlayers()
    );
  }

  private openPlayersModal() {
    if (!this.isMultiplayer) return;
    this.clearInputState();
    if (!this.isTouchDevice) document.exitPointerLock?.();
    this.ui.openModal('players');
    this.refreshPlayersModal();
    void fetchServerInfo().then((info) => {
      if (info) {
        this.serverInfo = info;
        if (this.ui.activeModal === 'players') {
          this.refreshPlayersModal();
        }
      }
    });
  }

  private teleportToPlayer(playerId: string) {
    const target = this.remotePlayers.getPlayerPosition(playerId);
    const remote = this.remotePlayers.getPlayers().find((p) => p.id === playerId);
    if (!target || !remote) {
      this.ui.showToast('⚠️ 该玩家已离线');
      return;
    }
    const offsets: [number, number][] = [
      [1.5, 0],
      [-1.5, 0],
      [0, 1.5],
      [0, -1.5],
      [0, 0],
    ];
    let destX = target.x;
    let destZ = target.z;
    let destY = target.y;

    this.world.updateChunksAround(target.x, target.z, 4);
    this.world.rebuildAllDirtyImmediate();

    for (const [ox, oz] of offsets) {
      const cx = target.x + ox;
      const cz = target.z + oz;
      if (!this.collidesAt(cx, target.y, cz)) {
        destX = cx;
        destZ = cz;
        destY = target.y;
        break;
      }
      const sy = this.world.getSurfaceY(cx, cz);
      if (!this.collidesAt(cx, sy + 0.2, cz)) {
        destX = cx;
        destZ = cz;
        destY = sy + 0.2;
        break;
      }
    }

    this.playerPos.set(destX, destY, destZ);
    this.playerVel.set(0, 0, 0);
    this.ui.closeAllModals();
    this.requestLock();
    this.ui.showToast(`🚀 已传送到 ${remote.name} 身边！`);
  }

  private isPlayingActive(): boolean {
    return (
      this.started &&
      this.ui.activeModal === 'none' &&
      !this.ui.isChatOpen() &&
      (this.isTouchDevice || this.isLocked || this.pointerLookFallback)
    );
  }

  private requestLock() {
    if (this.ui.activeModal !== 'none' || this.ui.isChatOpen()) return;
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
        if (!this.isLocked && this.ui.activeModal === 'none' && !this.ui.isChatOpen() && !this.isTouchDevice) {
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
      this.ui.renderHotbar();
      this.ui.renderInventoryAndCrafting(this.hasCraftingTableAvailable());
      this.saveGame();
      this.ui.showToast(`🛠️ 成功合成：${recipe.name}`);
    } else {
      this.ui.showToast('🎒 背包已满，请先清理空位再合成！');
    }
  }

  private bindEvents() {
    const onViewportChange = () => {
      this.handleResize();
    };
    window.addEventListener('resize', onViewportChange);
    window.visualViewport?.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', () => {
      onViewportChange();
      setTimeout(onViewportChange, 150);
      setTimeout(onViewportChange, 350);
    });
    window.addEventListener('pageshow', onViewportChange);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        onViewportChange();
      }
    });

    const onFullscreenChange = () => {
      this.syncFullscreenUI();
      this.handleResize();
      requestAnimationFrame(() => this.handleResize());
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    window.addEventListener('blur', () => {
      this.clearInputState();
    });

    const saveOnLeave = () => {
      this.antiAddiction.save();
      if (this.started) this.saveGame();
      if (this.isMultiplayer) this.mp.disconnect();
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
        if (
          this.started &&
          this.ui.activeModal === 'none' &&
          !this.ui.isChatOpen() &&
          !this.pointerLookFallback &&
          !this.isTouchDevice
        ) {
          this.ui.openModal('pause');
        }
      }
    });

    this.renderer.domElement.addEventListener('click', () => {
      if (this.started && this.ui.activeModal === 'none' && !this.isLocked) {
        if (this.ui.isChatOpen()) {
          this.ui.closeChatInput();
        }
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
        this.touchActionCooldown = 0.28;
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
      // Ignore hotkeys while typing in inputs/selects
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'SELECT' || activeTag === 'TEXTAREA') return;

      const code = e.code;

      if (
        code === 'F11' ||
        (code === 'KeyV' && !e.metaKey && !e.ctrlKey && !e.altKey) ||
        (e.altKey && (code === 'Enter' || code === 'NumpadEnter'))
      ) {
        e.preventDefault();
        if (!e.repeat) {
          this.toggleFullscreen();
        }
        return;
      }

      if (!this.started) {
        if (code === 'Escape' && this.ui.activeModal === 'antiAddiction') {
          this.ui.closeAllModals();
        }
        return;
      }
      if (this.ui.activeModal === 'antiAddictionLock') return;

      if (code === 'Escape') {
        if (this.ui.isChatOpen()) {
          this.ui.closeChatInput();
          this.requestLock();
          return;
        }
        if (this.ui.activeModal !== 'none') {
          this.ui.closeAllModals();
          this.requestLock();
        } else {
          this.clearInputState();
          this.ui.openModal('pause');
        }
        return;
      }

      if (code === 'KeyT' && this.isMultiplayer && this.ui.activeModal === 'none') {
        e.preventDefault();
        this.clearInputState();
        this.ui.openChatInput();
        document.exitPointerLock?.();
        return;
      }

      if (code === 'KeyU' && this.isMultiplayer) {
        e.preventDefault();
        if (this.ui.activeModal === 'players') {
          this.ui.closeAllModals();
          this.requestLock();
        } else {
          this.openPlayersModal();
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
    // Left joystick: movement + pull to full deflection for sprinting
    const joyZone = this.ui.joystickZoneEl;
    const joyKnob = this.ui.joystickKnobEl;
    const updateMoveJoy = (clientX: number, clientY: number) => {
      const rect = joyZone.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxRadius = Math.max(24, (joyZone.clientWidth - joyKnob.clientWidth) / 2);
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      const ratio = Math.min(1, dist / maxRadius);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joyVec.x = dx / maxRadius;
      this.joyVec.y = -dy / maxRadius; // up = +1

      this.touchJoyFull = ratio >= 0.92;
      if (!this.touchJoyFull) {
        this.touchSprintCharge = 0;
        this.touchSprinting = false;
        joyZone.classList.remove('sprint-charging', 'sprinting');
        this.ui.joystickSprintRingEl.style.setProperty('--sprint-progress', '0');
      }
    };

    joyZone.addEventListener(
      'touchstart',
      (e) => {
        if (!this.isPlayingActive()) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.joyTouchId === null && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          this.joyTouchId = t.identifier;
          updateMoveJoy(t.clientX, t.clientY);
        }
      },
      { passive: false }
    );

    joyZone.addEventListener(
      'touchmove',
      (e) => {
        if (this.joyTouchId === null) return;
        e.preventDefault();
        e.stopPropagation();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.joyTouchId) {
            updateMoveJoy(t.clientX, t.clientY);
            break;
          }
        }
      },
      { passive: false }
    );

    const endMoveJoy = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.joyTouchId) {
          this.joyTouchId = null;
          this.joyVec.x = 0;
          this.joyVec.y = 0;
          this.touchJoyFull = false;
          this.touchSprintCharge = 0;
          this.touchSprinting = false;
          joyZone.classList.remove('sprint-charging', 'sprinting');
          this.ui.joystickSprintRingEl.style.setProperty('--sprint-progress', '0');
          joyKnob.style.transform = 'translate(0px, 0px)';
          break;
        }
      }
    };
    joyZone.addEventListener('touchend', endMoveJoy);
    joyZone.addEventListener('touchcancel', endMoveJoy);

    // Drag anywhere on canvas to look around; tap to mine/attack; long-press to continuously mine/attack
    const canvas = this.renderer.domElement;
    const DRAG_THRESHOLD = 10;
    const LONG_PRESS_MS = 160;

    canvas.addEventListener(
      'touchstart',
      (e) => {
        if (!this.isTouchDevice) {
          this.isTouchDevice = true;
          document.body.classList.add('is-touch');
          this.syncFullscreenUI();
        }
        if (!this.isPlayingActive()) return;
        e.preventDefault();
        if (this.lookTouchId === null && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          this.lookTouchId = t.identifier;
          this.screenTouchStartPos.x = t.clientX;
          this.screenTouchStartPos.y = t.clientY;
          this.lookLastPos.x = t.clientX;
          this.lookLastPos.y = t.clientY;
          this.screenTouchMoved = false;
          this.screenTouchLongPress = false;

          // Show circular indicator immediately on touch
          this.showTouchMineRing(t.clientX, t.clientY, false);

          if (this.screenTouchHoldTimer !== null) {
            clearTimeout(this.screenTouchHoldTimer);
          }
          const touchId = t.identifier;
          this.screenTouchHoldTimer = window.setTimeout(() => {
            this.screenTouchHoldTimer = null;
            if (this.lookTouchId === touchId && !this.screenTouchMoved && this.isPlayingActive()) {
              this.screenTouchLongPress = true;
              this.leftMouseDown = true;
              this.touchActionCooldown = 0.28;
              this.showTouchMineRing(this.lookLastPos.x, this.lookLastPos.y, true);
              this.handleLeftClickInstant(false);
            }
          }, LONG_PRESS_MS);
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

            if (!this.screenTouchLongPress) {
              const totalDist = Math.hypot(
                t.clientX - this.screenTouchStartPos.x,
                t.clientY - this.screenTouchStartPos.y
              );
              if (totalDist > DRAG_THRESHOLD) {
                this.screenTouchMoved = true;
                if (this.screenTouchHoldTimer !== null) {
                  clearTimeout(this.screenTouchHoldTimer);
                  this.screenTouchHoldTimer = null;
                }
                this.hideTouchMineRing(0);
              }
              if (this.screenTouchMoved) {
                const sensitivity = 0.0092;
                this.yaw -= dx * sensitivity;
                this.pitch -= dy * sensitivity;
                this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch));
              }
            } else {
              // While long-press mining/attacking, allow smooth aiming & follow finger with ring
              const sensitivity = 0.0078;
              this.yaw -= dx * sensitivity;
              this.pitch -= dy * sensitivity;
              this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch));
              this.ui.touchActionRingEl.style.left = `${t.clientX}px`;
              this.ui.touchActionRingEl.style.top = `${t.clientY}px`;
            }
            break;
          }
        }
      },
      { passive: false }
    );

    const endScreenTouch = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.lookTouchId) {
          if (this.screenTouchHoldTimer !== null) {
            clearTimeout(this.screenTouchHoldTimer);
            this.screenTouchHoldTimer = null;
          }
          if (!this.screenTouchMoved && !this.screenTouchLongPress && this.isPlayingActive()) {
            // Quick tap -> instant mine/attack + brief ring visibility
            this.handleLeftClickInstant(true);
            this.hideTouchMineRing(140);
          } else {
            if (this.screenTouchLongPress) {
              this.leftMouseDown = false;
              this.miningProgress = 0;
              this.miningTargetKey = null;
              this.ui.setMiningProgress(0);
            }
            this.hideTouchMineRing(0);
          }
          this.lookTouchId = null;
          this.screenTouchMoved = false;
          this.screenTouchLongPress = false;
          break;
        }
      }
    };
    canvas.addEventListener('touchend', endScreenTouch);
    canvas.addEventListener('touchcancel', endScreenTouch);

    // Touch Action Buttons
    const jumpBtn = this.ui.touchJumpBtn;
    jumpBtn.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.isPlayingActive()) return;
        jumpBtn.classList.add('pressed');
        this.touchJumping = true;
        this.touchJumpBuffer = 0.14;

        if (this.mode === 'creative') {
          const now = performance.now();
          if (now - this.lastTouchJumpTapTime < 320) {
            this.isFlying = !this.isFlying;
            this.playerVel.y = 0;
            this.ui.setFlyingTouchVisible(this.isFlying);
            this.ui.showToast(this.isFlying ? '🪽 飞行已开启（按住跳跃上升，下降键下降）' : '🪽 飞行已关闭');
            this.lastTouchJumpTapTime = 0;
          } else {
            this.lastTouchJumpTapTime = now;
          }
        }
      },
      { passive: false }
    );
    const stopJump = () => {
      jumpBtn.classList.remove('pressed');
      this.touchJumping = false;
    };
    jumpBtn.addEventListener('touchend', stopJump);
    jumpBtn.addEventListener('touchcancel', stopJump);

    const placeBtn = this.ui.touchPlaceBtn;
    placeBtn.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.isPlayingActive()) return;
        placeBtn.classList.add('pressed');
        this.handleRightClickOrInteract();
      },
      { passive: false }
    );
    placeBtn.addEventListener('touchend', () => placeBtn.classList.remove('pressed'));
    placeBtn.addEventListener('touchcancel', () => placeBtn.classList.remove('pressed'));

    const downBtn = this.ui.touchDownBtn;
    downBtn.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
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
    return this.tmpEyePos.set(this.playerPos.x, this.playerPos.y + 1.55, this.playerPos.z);
  }

  private getLookDirection(): THREE.Vector3 {
    this.tmpLookEuler.set(this.pitch, this.yaw, 0, 'YXZ');
    return this.tmpLookDir.set(0, 0, -1).applyEuler(this.tmpLookEuler).normalize();
  }

  private handleLeftClickInstant(fromTap = false) {
    const eye = this.getEyePosition();
    const dir = this.getLookDirection();

    // Check if attacking a land mob
    const sel = this.inventory.getSelected();
    const dmg = sel ? ITEMS[sel.itemId]?.damage ?? 2 : 2;
    if (this.entities.tryAttackMob(eye, dir, dmg)) {
      if (this.isMultiplayer) this.mp.sendPlayerAction('swing');
      return;
    }

    // Creative mode instant block break
    if (this.mode === 'creative') {
      const hit = this.world.raycast(eye, dir, 6.5);
      if (hit && BLOCKS[hit.block].hardness >= 0) {
        this.breakBlock(hit.x, hit.y, hit.z, hit.block);
      }
      return;
    }

    // Survival quick tap gives crisp hit feedback on a block
    if (fromTap) {
      const hit = this.world.raycast(eye, dir, 6.5);
      if (hit && BLOCKS[hit.block].hardness >= 0) {
        sound.playMineHit();
        if (this.isMultiplayer) this.mp.sendPlayerAction('swing');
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
    const nextBlock = isUnderwaterSlot ? BlockType.Water : BlockType.Air;
    this.world.setBlock(x, y, z, nextBlock);
    if (this.isMultiplayer) {
      this.mp.sendBlockUpdate(x, y, z, nextBlock);
      this.mp.sendPlayerAction('swing');
    }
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
  }

  private handleRightClickOrInteract() {
    const eye = this.getEyePosition();
    const dir = this.getLookDirection();
    const sel = this.inventory.getSelected();
    const heldId = sel ? sel.itemId : null;

    // 1. Try interacting with a Pet first!
    const petRes = this.entities.tryInteractPet(eye, dir, heldId);
    if (petRes) {
      if (petRes.action === 'other_owner') {
        this.ui.showToast(`🐾 这是 ${petRes.pet.ownerName || '队友'} 的小宠物「${petRes.pet.name}」哦！`);
      } else if (petRes.action === 'adopted') {
        if (this.mode === 'survival') this.inventory.consumeSelected(1);
        this.ui.renderHotbar();
        this.syncSingleOwnedPet(petRes.pet.id);
        this.saveGame();
        this.ui.showToast(`🎉 领养成功！${petRes.pet.name} 现在是你的专属小宠物啦！(按 P 管理)`);
      } else if (petRes.action === 'petted') {
        if (this.mode === 'survival') this.inventory.consumeSelected(1);
        this.ui.renderHotbar();
        this.syncSingleOwnedPet(petRes.pet.id);
        this.ui.showToast(`❤️ ${petRes.pet.name} 开心地摇着尾巴！`);
      } else if (petRes.action === 'sit') {
        this.syncSingleOwnedPet(petRes.pet.id);
        this.saveGame();
        this.ui.showToast(`🪑 ${petRes.pet.name} 乖乖坐下了`);
      } else if (petRes.action === 'follow') {
        this.syncSingleOwnedPet(petRes.pet.id);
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

        const overlapsRemote =
          !BLOCKS[def.blockType].nonSolid &&
          this.isMultiplayer &&
          this.remotePlayers.overlapsBlock(px, py, pz);

        if (!overlapsPlayer && !overlapsRemote && this.world.setBlock(px, py, pz, def.blockType)) {
          sound.playBlockPlace();
          if (this.isMultiplayer) {
            this.mp.sendBlockUpdate(px, py, pz, def.blockType);
            this.mp.sendPlayerAction('swing');
          }
          if (this.mode === 'survival') {
            this.inventory.consumeSelected(1);
            this.ui.renderHotbar();
          }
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

    if (this.touchJumpBuffer > 0) {
      this.touchJumpBuffer = Math.max(0, this.touchJumpBuffer - dt);
    }

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const moveDir = this.tmpMoveDir.set(
      -sinY * forward + cosY * right,
      0,
      -cosY * forward - sinY * right
    );
    if (moveDir.lengthSq() > 1) moveDir.normalize();

    // Hold left joystick at full deflection for 0.55s to charge into sprint
    const SPRINT_CHARGE_SECONDS = 0.55;
    if (active && this.touchJoyFull && moveDir.lengthSq() > 0.25) {
      this.touchSprintCharge = Math.min(1, this.touchSprintCharge + dt / SPRINT_CHARGE_SECONDS);
      this.touchSprinting = this.touchSprintCharge >= 1;
      this.ui.joystickSprintRingEl.style.setProperty('--sprint-progress', this.touchSprintCharge.toFixed(3));
      this.ui.joystickZoneEl.classList.toggle('sprint-charging', !this.touchSprinting && this.touchSprintCharge > 0.02);
      this.ui.joystickZoneEl.classList.toggle('sprinting', this.touchSprinting);
      this.ui.joystickSprintTagEl.textContent = this.touchSprinting ? '🔥 快跑中' : '⚡ 蓄力快跑...';
    } else if (this.touchSprintCharge > 0 || this.touchSprinting) {
      this.touchSprintCharge = 0;
      this.touchSprinting = false;
      this.ui.joystickSprintRingEl.style.setProperty('--sprint-progress', '0');
      this.ui.joystickZoneEl.classList.remove('sprint-charging', 'sprinting');
    }

    const isSprinting = active && this.touchSprinting && moveDir.lengthSq() > 0.25;
    const sprintMult = isSprinting ? 1.45 : 1.0 + this.touchSprintCharge * 0.08;
    const baseSpeed = (this.isFlying ? 11.0 : inWater ? 3.8 : 5.6) * sprintMult;
    const targetVx = moveDir.x * baseSpeed;
    const targetVz = moveDir.z * baseSpeed;

    const targetFov = isSprinting ? 79 : 72 + this.touchSprintCharge * 2;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 10));
      this.camera.updateProjectionMatrix();
    }

    this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, targetVx, Math.min(1, dt * 14));
    this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, targetVz, Math.min(1, dt * 14));

    const wantJump = active && (this.keys.has('Space') || this.touchJumping || this.touchJumpBuffer > 0);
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

    // Gentle hunger drain & footstep audio
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (horizSpeed > 0.8) {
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
      if (pet.isRemote) {
        this.ui.setTargetPrompt(`❤️ ${pet.ownerName || '队友'} 的宠物：${pet.name}`);
      } else if (!pet.tamed) {
        this.ui.setTargetPrompt(`🐾 发现野生的${pet.name}！拿起 2 号「万能宠物零食」按 F 或右键领养`);
      } else {
        this.ui.setTargetPrompt(`❤️ ${pet.name} (${pet.sitting ? '坐下中' : '跟随中'}) · 按 F / 右键切换状态或喂食`);
      }
    } else {
      this.ui.setTargetPrompt(null);
    }

    this.touchActionCooldown = Math.max(0, this.touchActionCooldown - dt);

    const hit = this.world.raycast(eye, dir, 6.5);

    if (this.leftMouseDown && this.isPlayingActive() && this.touchActionCooldown <= 0) {
      const sel = this.inventory.getSelected();
      const dmg = sel ? ITEMS[sel.itemId]?.damage ?? 2 : 2;
      if (this.entities.tryAttackMob(eye, dir, dmg)) {
        if (this.isMultiplayer) this.mp.sendPlayerAction('swing');
        this.touchActionCooldown = 0.35;
      } else if (this.mode === 'creative' && hit && BLOCKS[hit.block].hardness >= 0) {
        this.breakBlock(hit.x, hit.y, hit.z, hit.block);
        this.touchActionCooldown = 0.24;
      }
    }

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

    this.currentSkyColor.copy(this.nightSkyColor).lerp(this.daySkyColor, dayFactor);
    (this.scene.fog as THREE.Fog).color.copy(this.currentSkyColor);

    this.sunLight.intensity = 0.15 + dayFactor * 0.85;
    this.hemiLight.intensity = 0.28 + dayFactor * 0.62;
  }

  private saveGame() {
    try {
      if (this.isMultiplayer) {
        const mpData = {
          pos: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
          hp: this.hp,
          hunger: this.hunger,
          inventory: this.inventory.serialize(),
          pets: this.entities.serializePets(),
        };
        localStorage.setItem(`${MP_PLAYER_SAVE_KEY}_${this.currentWorldId}`, JSON.stringify(mpData));
        return;
      }
      const data = {
        pos: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
        mode: this.mode,
        hp: this.hp,
        hunger: this.hunger,
        inventory: this.inventory.serialize(),
        diffs: this.world.serializeDiffs(),
        pets: this.entities.serializePets(),
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch {
      // ignore storage quota errors
    }
  }

  private loadMultiplayerPlayerProfile(worldId: string) {
    try {
      const worldKey = `${MP_PLAYER_SAVE_KEY}_${worldId}`;
      const raw = localStorage.getItem(worldKey) ?? (worldId === 'default' ? localStorage.getItem(MP_PLAYER_SAVE_KEY) : null);
      if (!raw) {
        this.inventory.giveStarterKit();
        this.hp = 10;
        this.hunger = 10;
        this.oxygen = 10;
        return;
      }
      const data = JSON.parse(raw);
      if (Array.isArray(data.pos) && data.pos.length === 3) {
        this.playerPos.set(data.pos[0], data.pos[1], data.pos[2]);
      }
      this.hp = typeof data.hp === 'number' ? data.hp : 10;
      this.hunger = typeof data.hunger === 'number' ? data.hunger : 10;
      this.oxygen = 10;
      if (data.inventory) this.inventory.load(data.inventory);
      else this.inventory.giveStarterKit();
      if (Array.isArray(data.pets)) {
        for (const p of data.pets) {
          this.entities.spawnPet(p.species, this.playerPos.x + 1.5, this.playerPos.y, this.playerPos.z + 1.5, true, p.name, p.collarColor, p.sitting);
        }
      }
    } catch {
      this.inventory.giveStarterKit();
    }
  }

  private loadGame() {
    this.world.resetWorld();
    this.entities.resetAndRespawn(0.5, 0.5);
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) {
        this.inventory.giveStarterKit();
        this.hp = 10;
        this.hunger = 10;
        this.oxygen = 10;
        this.world.updateChunksAround(0, 0, 4);
        this.world.rebuildAllDirtyImmediate();
        const sy = this.world.getSurfaceY(0.5, 0.5);
        this.playerPos.set(0.5, sy + 0.2, 0.5);
        this.playerVel.set(0, 0, 0);
        return;
      }
      const data = JSON.parse(raw);
      if (Array.isArray(data.pos) && data.pos.length === 3) {
        this.playerPos.set(data.pos[0], data.pos[1], data.pos[2]);
      }
      this.playerVel.set(0, 0, 0);
      if (typeof data.hp === 'number') this.hp = data.hp;
      if (typeof data.hunger === 'number') this.hunger = data.hunger;
      if (data.inventory) this.inventory.load(data.inventory);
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

    // Pause all 3D simulation & rendering when tab/app is backgrounded
    if (document.hidden) {
      this.lastFrameTime = now;
      return;
    }

    const modalOpen = this.started && this.ui.activeModal !== 'none';

    // Single-player modal open (pause / inventory / pets / guide / rest lock):
    // freeze 3D rendering to drop GPU/CPU near 0% while keeping anti-addiction timer accurate.
    if (modalOpen && !this.isMultiplayer) {
      if (this.needsRenderOnce) {
        this.needsRenderOnce = false;
        this.renderer.render(this.scene, this.camera);
      }
      const idleElapsed = now - this.lastRenderTime;
      if (idleElapsed < 250) {
        return;
      }
      const idleDt = Math.min(0.5, idleElapsed / 1000);
      this.lastRenderTime = now;
      this.lastFrameTime = now;
      this.antiAddiction.tick(idleDt, false);
      this.ui.updateAntiAddictionUI();
      return;
    }

    // Frame pacing:
    // - Playing: 12ms floor caps 120Hz ProMotion (MacBook Pro / iPad Pro) cleanly at 60fps without skipping 60Hz frames
    // - Start screen background: ~30fps
    // - Multiplayer modal open: ~15fps
    const minFrameMs = !this.started ? 32 : modalOpen ? 64 : 12;
    if (!this.needsRenderOnce && now - this.lastRenderTime < minFrameMs) {
      return;
    }
    this.needsRenderOnce = false;
    this.lastRenderTime = now;

    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    this.updateSky(dt);
    this.world.updateChunksAround(this.playerPos.x, this.playerPos.z, 4);

    const isNight = Math.sin(this.timeOfDay * Math.PI * 2 - Math.PI / 2) < -0.1;

    if (this.started && this.ui.activeModal === 'none' && !this.ui.isChatOpen()) {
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

    this.remotePlayers.update(dt);

    if (this.isMultiplayer && this.started) {
      const sel = this.inventory.getSelected();
      const inWater = this.world.isWater(this.playerPos.x, this.playerPos.y + 0.5, this.playerPos.z);
      this.mp.sendPlayerState({
        x: this.playerPos.x,
        y: this.playerPos.y,
        z: this.playerPos.z,
        yaw: this.yaw,
        pitch: this.pitch,
        mode: this.mode,
        heldItemId: sel ? sel.itemId : null,
        inWater,
        isFlying: this.isFlying,
      });

      this.petSyncTimer += dt;
      if (this.petSyncTimer >= 0.2) {
        this.petSyncTimer = 0;
        const posUpdates = this.entities.getOwnedPetPositions();
        if (posUpdates.length > 0) {
          this.mp.sendPetPositions(posUpdates);
        }
      }
    }

    const isActivelyPlaying = this.started && !document.hidden && this.ui.activeModal === 'none';
    this.antiAddiction.tick(dt, isActivelyPlaying);

    this.entities.update(dt, this.playerPos, isNight, this.mode, (dmg) => {
      if (this.mode !== 'survival' || this.ui.activeModal === 'antiAddictionLock') return;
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
      this.ui.updateAntiAddictionUI();
      if (this.isMultiplayer && this.ui.activeModal === 'players') {
        this.refreshPlayersModal();
      }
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
