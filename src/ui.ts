import { BLOCKS, ITEMS } from './blocks';
import { HOTBAR_SIZE, Inventory, RECIPES } from './crafting';
import { TextureAtlas } from './textures';
import { TutorialManager } from './tutorial';
import { BiomeType, GameMode, ItemId, PetSpecies, PetSummary } from './types';

const SPECIES_LABEL: Record<PetSpecies, string> = {
  dog: '🐶 小狗',
  cat: '🐱 小猫',
  fox: '🦊 小狐狸',
  rabbit: '🐰 小兔子',
};

const BIOME_LABEL: Record<BiomeType, string> = {
  ocean: '🌊 安全海洋（无怪物）',
  beach: '🏖️ 阳光沙滩',
  plains: '🌿 青青草原',
  forest: '🌲 橡木森林',
  desert: '🏜️ 金色沙漠',
  snow: '❄️ 冰雪山坡',
};

export interface UIHooks {
  onStartGame: (mode: GameMode, resetWorld: boolean) => void;
  onResume: () => void;
  onCraft: (recipeId: string) => void;
  onSelectHotbar: (index: number) => void;
  onSwapSlots: (a: number, b: number) => void;
  onToggleMode: () => void;
  onSaveGame: () => void;
  onRenamePet: (id: string, name: string) => void;
  onTogglePetSit: (id: string) => void;
  onTeleportPet: (id: string) => void;
  onCloseModal: () => void;
  onOpenInventory: () => void;
  onOpenPets: () => void;
  onOpenGuide: () => void;
  onOpenPause: () => void;
}

export class GameUI {
  private root: HTMLElement;
  private atlas: TextureAtlas;
  private inventory: Inventory;
  private tutorial: TutorialManager;
  private hooks: UIHooks;

  private startScreen!: HTMLElement;
  private hotbarEl!: HTMLElement;
  private selectedNameEl!: HTMLElement;
  private vitalsEl!: HTMLElement;
  private tutorialCardEl!: HTMLElement;
  private statusPillEl!: HTMLElement;
  private oceanBadgeEl!: HTMLElement;
  private targetPromptEl!: HTMLElement;
  private miningBarWrap!: HTMLElement;
  private miningBarFill!: HTMLElement;
  private underwaterEl!: HTMLElement;
  private hurtEl!: HTMLElement;
  private toastContainer!: HTMLElement;

  private invModal!: HTMLElement;
  private invGridEl!: HTMLElement;
  private recipeListEl!: HTMLElement;
  private petModal!: HTMLElement;
  private petListEl!: HTMLElement;
  private guideModal!: HTMLElement;
  private pauseModal!: HTMLElement;

  public joystickZoneEl!: HTMLElement;
  public joystickKnobEl!: HTMLElement;
  public touchMineBtn!: HTMLElement;
  public touchPlaceBtn!: HTMLElement;
  public touchJumpBtn!: HTMLElement;
  public touchDownBtn!: HTMLElement;

  private selectedSwapSlot: number | null = null;
  public activeModal: 'none' | 'start' | 'inventory' | 'pets' | 'guide' | 'pause' = 'start';

  constructor(
    root: HTMLElement,
    atlas: TextureAtlas,
    inventory: Inventory,
    tutorial: TutorialManager,
    hooks: UIHooks
  ) {
    this.root = root;
    this.atlas = atlas;
    this.inventory = inventory;
    this.tutorial = tutorial;
    this.hooks = hooks;
    this.buildDOM();
    this.renderHotbar();
    this.renderTutorial();
  }

  private buildDOM() {
    this.root.innerHTML = `
      <div class="underwater-overlay" id="underwater-overlay"></div>
      <div class="hurt-overlay" id="hurt-overlay"></div>
      <div class="crosshair"></div>
      <div class="target-prompt" id="target-prompt"></div>
      <div class="mining-bar-wrap" id="mining-bar-wrap"><div class="mining-bar-fill" id="mining-bar-fill"></div></div>
      <div class="toast-container" id="toast-container"></div>

      <div class="tutorial-card" id="tutorial-card"></div>

      <div class="top-right-hud">
        <div class="status-pill" id="status-pill">☀️ 白天 · 🌿 青青草原</div>
        <div class="ocean-safe-badge" id="ocean-safe-badge">🛡️ 安全海洋区域 · 无任何怪物 · 畅游看鱼</div>
        <div class="touch-quick-bar">
          <button class="touch-pill-btn" id="touch-btn-inv">🎒 背包</button>
          <button class="touch-pill-btn" id="touch-btn-pets">🐾 宠物</button>
          <button class="touch-pill-btn" id="touch-btn-mode">✨ 模式</button>
          <button class="touch-pill-btn" id="touch-btn-guide">📖</button>
          <button class="touch-pill-btn" id="touch-btn-pause">⏸️</button>
        </div>
        <div class="shortcut-bar">
          <span><kbd>WASD</kbd> 移动</span>
          <span><kbd>左键</kbd> 挖掘</span>
          <span><kbd>右键/F</kbd> 放置/领养</span>
          <span><kbd>E</kbd> 背包合成</span>
          <span><kbd>P</kbd> 宠物</span>
          <span><kbd>H</kbd> 教程</span>
          <span><kbd>M</kbd> 切换模式</span>
          <span><kbd>ESC</kbd> 暂停</span>
        </div>
      </div>

      <div class="bottom-hud">
        <div class="selected-item-name" id="selected-item-name"></div>
        <div class="vitals-row" id="vitals-row"></div>
        <div class="hotbar" id="hotbar"></div>
      </div>

      <!-- Touch Controls (Mobile / Tablet) -->
      <div class="touch-controls" id="touch-controls">
        <div class="joystick-zone" id="joystick-zone">
          <div class="joystick-knob" id="joystick-knob"></div>
        </div>
        <div class="touch-actions">
          <button class="touch-btn touch-btn-mine" id="touch-btn-mine">
            <span class="t-icon">⛏️</span>
            <span>挖掘</span>
          </button>
          <button class="touch-btn touch-btn-place" id="touch-btn-place">
            <span class="t-icon">🧱</span>
            <span>放置/领养</span>
          </button>
          <button class="touch-btn touch-btn-down" id="touch-btn-down">
            <span class="t-icon">⬇️</span>
            <span>下降</span>
          </button>
          <button class="touch-btn touch-btn-jump" id="touch-btn-jump">
            <span class="t-icon">⬆️</span>
            <span>跳跃</span>
          </button>
        </div>
      </div>

      <!-- Start Screen -->
      <div class="start-screen" id="start-screen">
        <div class="start-card">
          <div class="game-logo">我的世界 · Mac 萌宠海洋版</div>
          <div class="game-subtitle">经典 3D 沙盒建造与生存体验 · 专为 Mac 触控板与键鼠优化</div>
          <div class="feature-grid">
            <div class="feature-item">
              <h4>🧭 交互式新手引导</h4>
              <p>内置 6 步实时任务引导，从采集、合成到建房一步步上手，随时按 H 查看指南。</p>
            </div>
            <div class="feature-item">
              <h4>🌊 无怪物安全海洋</h4>
              <p>大海里绝对不会刷新怪物！只有五彩珊瑚、海草、热带鱼、海龟和可爱海豚陪伴畅游。</p>
            </div>
            <div class="feature-item">
              <h4>🐾 领养可爱小宠物</h4>
              <p>用万能宠物零食喂食小狗、小猫、小狐狸、小兔子即可领养，支持改名、跟随、坐下与护主！</p>
            </div>
          </div>
          <div class="start-actions">
            <button class="btn btn-green" id="btn-start-survival">🌲 开始生存模式</button>
            <button class="btn" id="btn-start-creative">✨ 开始创造模式（可飞行）</button>
            <button class="btn btn-secondary" id="btn-reset-world">🔄 新建全新世界</button>
          </div>
        </div>
      </div>

      <!-- Inventory & Crafting Modal -->
      <div class="modal-backdrop" id="inv-modal">
        <div class="modal-box">
          <div class="modal-header">
            <div class="modal-title">🎒 背包与合成台</div>
            <button class="btn btn-secondary" data-close-modal>关闭 (E / ESC)</button>
          </div>
          <div class="inv-layout">
            <div>
              <div style="font-size:13px;color:#94a3b8;margin-bottom:6px;">点击两个格子可交换物品位置（前 9 格为快捷栏）</div>
              <div class="inv-grid" id="inv-grid"></div>
            </div>
            <div>
              <div style="font-size:13px;color:#94a3b8;margin-bottom:6px;">一键合成配方（拥有工作台解锁全部工具）</div>
              <div class="recipe-list" id="recipe-list"></div>
            </div>
          </div>
        </div>
      </div>

      <!-- Pet Management Modal -->
      <div class="modal-backdrop" id="pet-modal">
        <div class="modal-box">
          <div class="modal-header">
            <div class="modal-title">🐾 我的小宠物之家</div>
            <button class="btn btn-secondary" data-close-modal>关闭 (P / ESC)</button>
          </div>
          <p style="font-size:13px;color:#cbd5e1;margin-bottom:14px;">
            💡 小贴士：拿起快捷栏 2 号位的「万能宠物零食」，对准野外的小狗/小猫/小狐狸/小兔子按 <b>右键</b> 或 <b>F</b> 键即可领养！领养后的小狗会在夜晚帮你赶走陆地僵尸哦。
          </p>
          <div class="pet-list" id="pet-list"></div>
        </div>
      </div>

      <!-- Help Guide Modal -->
      <div class="modal-backdrop" id="guide-modal">
        <div class="modal-box">
          <div class="modal-header">
            <div class="modal-title">📖 新手教程与 Mac 操作指南</div>
            <button class="btn btn-secondary" data-close-modal>关闭 (H / ESC)</button>
          </div>
          <div class="guide-section">
            <h4>⌨️ Mac 键鼠 / 触控板操作</h4>
            <div class="guide-grid">
              <div class="guide-item"><b>W / A / S / D</b>：前后左右移动</div>
              <div class="guide-item"><b>空格 Space</b>：跳跃 / 水中上浮（创造模式双击飞行）</div>
              <div class="guide-item"><b>鼠标左键（按住）</b>：挖掘方块 / 攻击陆地怪物</div>
              <div class="guide-item"><b>鼠标右键 或 F 键</b>：放置方块 / 喂食领养宠物 / 吃食物（Mac 触控板强烈推荐按 F！）</div>
              <div class="guide-item"><b>数字键 1 ~ 9 或滚轮</b>：切换快捷栏物品</div>
              <div class="guide-item"><b>E / P / H / M</b>：背包合成 / 宠物管理 / 教程指南 / 切换生存与创造模式</div>
            </div>
          </div>
          <div class="guide-section">
            <h4>🌊 安全海洋特色</h4>
            <p style="font-size:13px;color:#cbd5e1;line-height:1.6;">
              往东边（+X 方向）走不远就是阳光沙滩与清澈大海。本世界的海洋区域<b>完全没有怪物</b>，你可以安心潜水欣赏粉蓝珊瑚、海草、热带鱼、海龟和海豚。如果夜晚陆地上出现僵尸，跳进海里或让你的小狗陪伴都能保证安全！
            </p>
          </div>
          <div class="guide-section">
            <h4>🐾 宠物领养攻略</h4>
            <p style="font-size:13px;color:#cbd5e1;line-height:1.6;">
              出生点附近就有小狗、小猫、小狐狸和小兔子。用「万能宠物零食」（快捷栏第 2 格，也可随时在背包用木板合成）对准它们按 <b>F</b> 或 <b>右键</b> 即可领养。领养后它们会戴上彩色项圈并跟随你，随时按 <b>P</b> 键可改名、召唤到身边或让它们原地坐下休息。
            </p>
          </div>
        </div>
      </div>

      <!-- Pause Modal -->
      <div class="modal-backdrop" id="pause-modal">
        <div class="modal-box" style="max-width:420px;text-align:center;">
          <div class="modal-title" style="margin-bottom:14px;">⏸️ 游戏已暂停</div>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <button class="btn btn-green" id="btn-resume">▶️ 继续游戏</button>
            <button class="btn" id="btn-toggle-mode">🔄 切换 生存 / 创造模式</button>
            <button class="btn btn-secondary" id="btn-save-game">💾 立即保存世界与宠物</button>
            <button class="btn btn-secondary" id="btn-open-guide-pause">📖 查看新手教程</button>
          </div>
        </div>
      </div>
    `;

    this.startScreen = this.root.querySelector('#start-screen')!;
    this.hotbarEl = this.root.querySelector('#hotbar')!;
    this.selectedNameEl = this.root.querySelector('#selected-item-name')!;
    this.vitalsEl = this.root.querySelector('#vitals-row')!;
    this.tutorialCardEl = this.root.querySelector('#tutorial-card')!;
    this.statusPillEl = this.root.querySelector('#status-pill')!;
    this.oceanBadgeEl = this.root.querySelector('#ocean-safe-badge')!;
    this.targetPromptEl = this.root.querySelector('#target-prompt')!;
    this.miningBarWrap = this.root.querySelector('#mining-bar-wrap')!;
    this.miningBarFill = this.root.querySelector('#mining-bar-fill')!;
    this.underwaterEl = this.root.querySelector('#underwater-overlay')!;
    this.hurtEl = this.root.querySelector('#hurt-overlay')!;
    this.toastContainer = this.root.querySelector('#toast-container')!;

    this.invModal = this.root.querySelector('#inv-modal')!;
    this.invGridEl = this.root.querySelector('#inv-grid')!;
    this.recipeListEl = this.root.querySelector('#recipe-list')!;
    this.petModal = this.root.querySelector('#pet-modal')!;
    this.petListEl = this.root.querySelector('#pet-list')!;
    this.guideModal = this.root.querySelector('#guide-modal')!;
    this.pauseModal = this.root.querySelector('#pause-modal')!;

    this.joystickZoneEl = this.root.querySelector('#joystick-zone')!;
    this.joystickKnobEl = this.root.querySelector('#joystick-knob')!;
    this.touchMineBtn = this.root.querySelector('#touch-btn-mine')!;
    this.touchPlaceBtn = this.root.querySelector('#touch-btn-place')!;
    this.touchJumpBtn = this.root.querySelector('#touch-btn-jump')!;
    this.touchDownBtn = this.root.querySelector('#touch-btn-down')!;

    this.root.querySelector('#touch-btn-inv')!.addEventListener('click', () => this.hooks.onOpenInventory());
    this.root.querySelector('#touch-btn-pets')!.addEventListener('click', () => this.hooks.onOpenPets());
    this.root.querySelector('#touch-btn-mode')!.addEventListener('click', () => this.hooks.onToggleMode());
    this.root.querySelector('#touch-btn-guide')!.addEventListener('click', () => this.hooks.onOpenGuide());
    this.root.querySelector('#touch-btn-pause')!.addEventListener('click', () => this.hooks.onOpenPause());

    // Event bindings
    this.root.querySelector('#btn-start-survival')!.addEventListener('click', () => {
      this.startScreen.style.display = 'none';
      this.activeModal = 'none';
      this.hooks.onStartGame('survival', false);
    });
    this.root.querySelector('#btn-start-creative')!.addEventListener('click', () => {
      this.startScreen.style.display = 'none';
      this.activeModal = 'none';
      this.hooks.onStartGame('creative', false);
    });
    this.root.querySelector('#btn-reset-world')!.addEventListener('click', () => {
      this.startScreen.style.display = 'none';
      this.activeModal = 'none';
      this.hooks.onStartGame('survival', true);
    });

    this.root.querySelector('#btn-resume')!.addEventListener('click', () => {
      this.closeAllModals();
      this.hooks.onResume();
    });
    this.root.querySelector('#btn-toggle-mode')!.addEventListener('click', () => {
      this.hooks.onToggleMode();
      this.closeAllModals();
      this.hooks.onResume();
    });
    this.root.querySelector('#btn-save-game')!.addEventListener('click', () => {
      this.hooks.onSaveGame();
    });
    this.root.querySelector('#btn-open-guide-pause')!.addEventListener('click', () => {
      this.openModal('guide');
    });

    this.root.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.closeAllModals();
        this.hooks.onCloseModal();
      });
    });
  }

  private renderSlotContent(itemId: ItemId): string {
    const def = ITEMS[itemId];
    if (!def) return '';
    if (def.isBlock && def.blockType !== undefined) {
      const b = BLOCKS[def.blockType];
      const url = this.atlas.getTileDataUrl(b.textures.side !== 'air' ? b.textures.side : b.textures.top);
      return `<img class="slot-icon-img" src="${url}" alt="${def.name}" />`;
    }
    return `<span class="slot-icon-emoji">${def.icon}</span>`;
  }

  public renderHotbar() {
    this.hotbarEl.innerHTML = '';
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const slot = this.inventory.slots[i];
      const el = document.createElement('div');
      el.className = `slot ${i === this.inventory.selectedHotbar ? 'active' : ''}`;
      el.innerHTML = `
        <span class="slot-key">${i + 1}</span>
        ${slot ? this.renderSlotContent(slot.itemId) : ''}
        ${slot && slot.count > 1 ? `<span class="slot-count">${slot.count}</span>` : ''}
      `;
      el.addEventListener('click', () => this.hooks.onSelectHotbar(i));
      this.hotbarEl.appendChild(el);
    }

    const sel = this.inventory.getSelected();
    this.selectedNameEl.textContent = sel ? ITEMS[sel.itemId]?.name ?? '' : '';
  }

  public renderInventoryAndCrafting(hasCraftingTable: boolean) {
    this.invGridEl.innerHTML = '';
    for (let i = 0; i < this.inventory.slots.length; i++) {
      const slot = this.inventory.slots[i];
      const el = document.createElement('div');
      el.className = `slot ${this.selectedSwapSlot === i ? 'active' : ''}`;
      el.title = slot ? ITEMS[slot.itemId]?.name ?? '' : '空槽位';
      el.innerHTML = `
        ${i < HOTBAR_SIZE ? `<span class="slot-key">${i + 1}</span>` : ''}
        ${slot ? this.renderSlotContent(slot.itemId) : ''}
        ${slot && slot.count > 1 ? `<span class="slot-count">${slot.count}</span>` : ''}
      `;
      el.addEventListener('click', () => {
        if (this.selectedSwapSlot === null) {
          this.selectedSwapSlot = i;
        } else {
          if (this.selectedSwapSlot !== i) {
            this.hooks.onSwapSlots(this.selectedSwapSlot, i);
          }
          this.selectedSwapSlot = null;
        }
        this.renderInventoryAndCrafting(hasCraftingTable);
        this.renderHotbar();
      });
      this.invGridEl.appendChild(el);
    }

    this.recipeListEl.innerHTML = '';
    for (const r of RECIPES) {
      const can = this.inventory.canCraft(r, hasCraftingTable);
      const ingText = r.ingredients
        .map((ing) => `${ITEMS[ing.itemId].name}×${ing.count} (已有${this.inventory.countItem(ing.itemId)})`)
        .join(' + ');
      const row = document.createElement('div');
      row.className = 'recipe-row';
      row.innerHTML = `
        <div class="recipe-info">
          <h5>${r.name} ${r.requiresTable && !hasCraftingTable ? '<span style="color:#f59e0b;font-size:11px;">(需工作台)</span>' : ''}</h5>
          <p>${r.description}</p>
          <div class="recipe-ing">材料：${ingText}</div>
        </div>
        <button class="btn ${can ? 'btn-green' : 'btn-secondary'}" ${can ? '' : 'disabled'}>合成</button>
      `;
      row.querySelector('button')!.addEventListener('click', () => {
        this.hooks.onCraft(r.id);
      });
      this.recipeListEl.appendChild(row);
    }
  }

  public renderPets(pets: PetSummary[]) {
    this.petListEl.innerHTML = '';
    if (pets.length === 0) {
      this.petListEl.innerHTML = `
        <div style="grid-column:1/-1;text-align:center;padding:28px;color:#94a3b8;">
          还没有领养小宠物哦！<br/>快去出生点附近找一只可爱的小狗、小猫、小狐狸或小兔子，拿出「万能宠物零食」按 <b>F</b> 领养它吧 🐾
        </div>
      `;
      return;
    }
    for (const p of pets) {
      const card = document.createElement('div');
      card.className = 'pet-card';
      card.innerHTML = `
        <div class="pet-card-top">
          <span style="font-size:15px;font-weight:700;">${SPECIES_LABEL[p.species]}</span>
          <span style="font-size:12px;color:#fda4af;">❤️ ${p.hearts}/10</span>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <span style="font-size:12px;color:#94a3b8;">名字:</span>
          <input class="pet-name-input" maxlength="12" />
        </div>
        <div style="font-size:11.5px;color:#94a3b8;">状态：${p.sitting ? '🪑 坐下休息' : '🏃 跟随主人'} · 坐标 (${p.x}, ${p.y}, ${p.z})</div>
        <div class="pet-card-actions">
          <button class="btn btn-secondary btn-sit">${p.sitting ? '起身跟随' : '原地坐下'}</button>
          <button class="btn btn-tp">召唤到身边</button>
        </div>
      `;
      const input = card.querySelector('.pet-name-input') as HTMLInputElement;
      input.value = p.name;
      input.addEventListener('change', () => this.hooks.onRenamePet(p.id, input.value));
      card.querySelector('.btn-sit')!.addEventListener('click', () => this.hooks.onTogglePetSit(p.id));
      card.querySelector('.btn-tp')!.addEventListener('click', () => this.hooks.onTeleportPet(p.id));
      this.petListEl.appendChild(card);
    }
  }

  public renderTutorial() {
    const step = this.tutorial.getCurrentStep();
    const prog = this.tutorial.getProgress();
    const collapsed = this.tutorial.collapsed;
    const toggleBtn = `<button class="tutorial-toggle" id="tutorial-toggle-btn" title="${collapsed ? '展开引导' : '收起引导'}">${collapsed ? '展开' : '收起'}</button>`;

    if (!step) {
      this.tutorialCardEl.innerHTML = `
        <div class="tutorial-header">
          <div class="tutorial-badge">🎉 新手引导全部完成！</div>
          <div class="tutorial-header-right">
            <span class="tutorial-progress">${prog.done}/${prog.total}</span>
            ${toggleBtn}
          </div>
        </div>
        ${collapsed ? '' : '<div class="tutorial-desc">你已经掌握了挖掘、建造、合成、领养宠物和探索安全海洋！随时按 <b>H</b> 查看指南或按 <b>P</b> 管理宠物。</div>'}
      `;
    } else {
      this.tutorialCardEl.innerHTML = `
        <div class="tutorial-header">
          <div class="tutorial-badge">🧭 新手引导任务</div>
          <div class="tutorial-header-right">
            <span class="tutorial-progress">${prog.done}/${prog.total}</span>
            ${toggleBtn}
          </div>
        </div>
        ${
          collapsed
            ? ''
            : `
          <div class="tutorial-title">${step.title}</div>
          <div class="tutorial-desc">${step.description}</div>
          <div class="tutorial-hint">👉 ${step.hint}</div>
        `
        }
      `;
    }

    this.tutorialCardEl.querySelector('#tutorial-toggle-btn')?.addEventListener('click', () => {
      this.tutorial.collapsed = !this.tutorial.collapsed;
      this.renderTutorial();
    });
  }

  public updateVitals(hp: number, hunger: number, oxygen: number, mode: GameMode, inWater: boolean) {
    if (mode === 'creative') {
      this.vitalsEl.innerHTML = `<span style="color:#38bdf8;font-weight:700;">✨ 创造模式 · 无限方块 · 双击空格飞行</span>`;
      return;
    }
    const heartCount = Math.max(0, Math.min(5, Math.ceil(hp / 2)));
    const foodCount = Math.max(0, Math.min(5, Math.ceil(hunger / 2)));
    const hearts = '❤️'.repeat(heartCount) + '🖤'.repeat(5 - heartCount);
    const food = '🍗'.repeat(foodCount) + (foodCount < 5 ? `<span style="opacity:0.28">${'🍗'.repeat(5 - foodCount)}</span>` : '');
    const oxy = inWater ? `<span style="color:#7dd3fc;">🫧 ${Math.max(0, Math.ceil(oxygen * 10))}%</span>` : '';
    this.vitalsEl.innerHTML = `<span>${hearts}</span> ${oxy} <span>${food}</span>`;
  }

  public updateStatus(
    isNight: boolean,
    biome: BiomeType,
    x: number,
    y: number,
    z: number,
    petCount: number,
    inOcean: boolean
  ) {
    const timeStr = isNight ? '🌙 夜晚' : '☀️ 白天';
    this.statusPillEl.textContent = `${timeStr} · ${BIOME_LABEL[biome]} · 🐾 ${petCount} · (${Math.floor(x)}, ${Math.floor(y)}, ${Math.floor(z)})`;
    this.oceanBadgeEl.style.display = inOcean || biome === 'ocean' ? 'block' : 'none';
  }

  public setTargetPrompt(text: string | null) {
    if (text) {
      this.targetPromptEl.textContent = text;
      this.targetPromptEl.style.display = 'block';
    } else {
      this.targetPromptEl.style.display = 'none';
    }
  }

  public setMiningProgress(progress: number) {
    if (progress > 0 && progress < 1) {
      this.miningBarWrap.style.display = 'block';
      this.miningBarFill.style.width = `${Math.round(progress * 100)}%`;
    } else {
      this.miningBarWrap.style.display = 'none';
    }
  }

  public setUnderwater(under: boolean) {
    this.underwaterEl.style.display = under ? 'block' : 'none';
  }

  public flashHurt() {
    this.hurtEl.style.opacity = '1';
    setTimeout(() => {
      this.hurtEl.style.opacity = '0';
    }, 220);
  }

  public showToast(msg: string) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    this.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.3s';
      setTimeout(() => el.remove(), 320);
    }, 3200);
  }

  public openModal(which: 'inventory' | 'pets' | 'guide' | 'pause') {
    this.closeAllModals();
    this.activeModal = which;
    if (which === 'inventory') this.invModal.classList.add('open');
    if (which === 'pets') this.petModal.classList.add('open');
    if (which === 'guide') this.guideModal.classList.add('open');
    if (which === 'pause') this.pauseModal.classList.add('open');
  }

  public setFlyingTouchVisible(flying: boolean) {
    this.touchDownBtn.classList.toggle('visible', flying);
  }

  public closeAllModals() {
    this.invModal.classList.remove('open');
    this.petModal.classList.remove('open');
    this.guideModal.classList.remove('open');
    this.pauseModal.classList.remove('open');
    this.selectedSwapSlot = null;
    if (this.activeModal !== 'start') {
      this.activeModal = 'none';
    }
  }
}
