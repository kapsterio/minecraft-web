import {
  AntiAddictionManager,
  AntiAddictionSettings,
  AntiAddictionStatus,
  formatDurationMMSS,
  formatMinutesCN,
  generateMathChallenge,
  MathChallenge,
} from './antiAddiction';
import { BLOCKS, ITEMS } from './blocks';
import { HOTBAR_SIZE, Inventory, RECIPES } from './crafting';
import { TextureAtlas } from './textures';
import { TutorialManager } from './tutorial';
import {
  BiomeType,
  ChatMessage,
  GameMode,
  ItemId,
  PetSpecies,
  PetSummary,
  RemotePlayerData,
  ServerInfo,
  WorldSummary,
} from './types';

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
  onStartMultiplayer: (mode: GameMode, playerName: string, worldId: string) => void;
  onCreateLanWorld: (name: string, seed: string) => Promise<void>;
  onDeleteLanWorld: (worldId: string) => Promise<void>;
  onSwitchLanWorld: (worldId: string) => void;
  onResume: () => void;
  onCraft: (recipeId: string) => void;
  onSelectHotbar: (index: number) => void;
  onSwapSlots: (a: number, b: number) => void;
  onToggleMode: () => void;
  onSaveGame: () => void;
  onRenamePet: (id: string, name: string) => void;
  onTogglePetSit: (id: string) => void;
  onTeleportPet: (id: string) => void;
  onSendChat: (text: string) => void;
  onCloseChat: () => void;
  onTeleportToPlayer: (playerId: string) => void;
  onResetSharedWorld: () => void;
  onCloseModal: () => void;
  onOpenInventory: () => void;
  onOpenPets: () => void;
  onOpenPlayers: () => void;
  onOpenGuide: () => void;
  onOpenPause: () => void;
  onOpenAntiAddiction: () => void;
  onAntiAddictionUnlocked: () => void;
  onToggleFullscreen: () => void;
}

export class GameUI {
  private root: HTMLElement;
  private atlas: TextureAtlas;
  private inventory: Inventory;
  private tutorial: TutorialManager;
  private antiAddiction: AntiAddictionManager;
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
  private pauseFsBtn!: HTMLButtonElement;
  private aaBadgeEl!: HTMLButtonElement;
  private startAaSummaryEl!: HTMLElement;
  private aaModal!: HTMLElement;
  private aaStatsEl!: HTMLElement;
  private aaGateBoxEl!: HTMLElement;
  private aaGatePromptEl!: HTMLElement;
  private aaGateInputEl!: HTMLInputElement;
  private aaGateErrorEl!: HTMLElement;
  private aaSettingsFormEl!: HTMLElement;
  private aaLockModal!: HTMLElement;
  private aaLockIconEl!: HTMLElement;
  private aaLockTitleEl!: HTMLElement;
  private aaLockDescEl!: HTMLElement;
  private aaLockTimerWrapEl!: HTMLElement;
  private aaLockTimerEl!: HTMLElement;
  private aaLockProgressFillEl!: HTMLElement;
  private aaLockTipsEl!: HTMLElement;
  private aaLockSummaryEl!: HTMLElement;
  private aaLockParentPanelEl!: HTMLElement;
  private aaLockParentPromptEl!: HTMLElement;
  private aaLockParentInputEl!: HTMLInputElement;
  private aaLockParentErrorEl!: HTMLElement;
  private aaLockParentActionsEl!: HTMLElement;
  private aaLockUnlockToggleBtn!: HTMLButtonElement;
  private aaParentUnlocked = false;
  private aaLockParentUnlocked = false;
  private aaMathChallenge: MathChallenge = generateMathChallenge();
  private aaLockMathChallenge: MathChallenge = generateMathChallenge();

  private playerNameInput!: HTMLInputElement;
  private lanStatusBadge!: HTMLElement;
  private lanUrlRow!: HTMLElement;
  private lanUrlText!: HTMLElement;
  private btnCopyLanUrl!: HTMLButtonElement;
  private lanWorldsWrap!: HTMLElement;
  private lanWorldListEl!: HTMLElement;
  private lanNewWorldNameInput!: HTMLInputElement;
  private lanNewWorldSeedInput!: HTMLInputElement;
  private btnCreateLanWorld!: HTMLButtonElement;
  private joinLanSurvivalBtn!: HTMLButtonElement;
  private joinLanCreativeBtn!: HTMLButtonElement;
  private mpBadgeEl!: HTMLButtonElement;
  private chatBoxEl!: HTMLElement;
  private chatMessagesEl!: HTMLElement;
  private chatInputWrapEl!: HTMLElement;
  private chatInputEl!: HTMLInputElement;
  private playersModal!: HTMLElement;
  private playersWorldBannerEl!: HTMLElement;
  private playersLanListEl!: HTMLElement;
  private playerListEl!: HTMLElement;
  private playersOtherWorldsWrap!: HTMLElement;
  private playersOtherWorldsList!: HTMLElement;
  private resetSharedWorldBtn!: HTMLButtonElement;
  private resetSharedConfirmTimer: number | null = null;
  private resetSharedPendingConfirm = false;
  private primaryLanUrl = '';
  private selectedWorldId = '';
  private selectedWorldName = '主世界';
  private pendingDeleteWorldId: string | null = null;
  private pendingDeleteTimer: number | null = null;
  private chatFocusTimer: number | null = null;
  private lastServerInfo: ServerInfo | null = null;

  public joystickZoneEl!: HTMLElement;
  public joystickKnobEl!: HTMLElement;
  public joystickSprintRingEl!: HTMLElement;
  public joystickSprintTagEl!: HTMLElement;
  public touchActionRingEl!: HTMLElement;
  public touchJumpBtn!: HTMLElement;
  public touchPlaceBtn!: HTMLElement;
  public touchDownBtn!: HTMLElement;

  private selectedSwapSlot: number | null = null;
  private lastVitalsHtml = '';
  private lastStatusText = '';
  private lastOceanVisible: boolean | null = null;
  private lastTargetPrompt: string | null | undefined = undefined;
  private lastMiningPct = -2;
  private lastUnderwater: boolean | null = null;
  private lastAaBadgeText = '';
  private lastAaBadgeTone = '';
  private lastStartAaSummary = '';
  public activeModal:
    | 'none'
    | 'start'
    | 'inventory'
    | 'pets'
    | 'players'
    | 'guide'
    | 'pause'
    | 'antiAddiction'
    | 'antiAddictionLock' = 'start';

  constructor(
    root: HTMLElement,
    atlas: TextureAtlas,
    inventory: Inventory,
    tutorial: TutorialManager,
    antiAddiction: AntiAddictionManager,
    hooks: UIHooks
  ) {
    this.root = root;
    this.atlas = atlas;
    this.inventory = inventory;
    this.tutorial = tutorial;
    this.antiAddiction = antiAddiction;
    this.hooks = hooks;
    this.buildDOM();
    this.renderHotbar();
    this.renderTutorial();
    this.updateAntiAddictionUI();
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
        <button class="aa-badge" id="aa-badge" type="button" title="点击查看防沉迷与家长设置">🛡️ 今日剩 60:00</button>
        <button class="mp-badge mp-only" id="mp-badge" type="button">🌐 联机在线 1 人</button>
        <div class="ocean-safe-badge" id="ocean-safe-badge">🛡️ 安全海洋区域 · 无任何怪物 · 畅游看鱼</div>
        <div class="touch-quick-bar">
          <button class="touch-pill-btn" id="touch-btn-inv">🎒 背包</button>
          <button class="touch-pill-btn" id="touch-btn-pets">🐾 宠物</button>
          <button class="touch-pill-btn mp-only" id="touch-btn-players">🌐 联机</button>
          <button class="touch-pill-btn mp-only" id="touch-btn-chat">💬</button>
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
          <span class="mp-only"><kbd>T</kbd> 聊天</span>
          <span class="mp-only"><kbd>U</kbd> 联机</span>
          <span><kbd>H</kbd> 教程</span>
          <span><kbd>M</kbd> 切换模式</span>
          <span><kbd>V</kbd>/<kbd>F11</kbd> 全屏</span>
          <span><kbd>ESC</kbd> 暂停</span>
        </div>
      </div>

      <div class="chat-box mp-only" id="chat-box">
        <div class="chat-messages" id="chat-messages"></div>
        <div class="chat-input-wrap" id="chat-input-wrap">
          <div class="chat-quick-row">
            <button class="chat-quick-chip" data-quick-chat="👋 大家好" type="button">👋 大家好</button>
            <button class="chat-quick-chip" data-quick-chat="🏗️ 一起建房子" type="button">🏗️ 一起建房子</button>
            <button class="chat-quick-chip" data-quick-chat="🌊 去海里看鱼" type="button">🌊 去海里看鱼</button>
            <button class="chat-quick-chip" data-quick-chat="🐾 看我的宠物" type="button">🐾 看我的宠物</button>
          </div>
          <div class="chat-input-row">
            <input class="chat-input" id="chat-input" type="text" maxlength="120" placeholder="输入消息按 Enter 发送..." />
            <button class="btn btn-green" id="btn-chat-send" type="button">发送</button>
            <button class="btn btn-secondary" id="btn-chat-close" type="button">✕</button>
          </div>
        </div>
      </div>

      <div class="bottom-hud">
        <div class="selected-item-name" id="selected-item-name"></div>
        <div class="vitals-row" id="vitals-row"></div>
        <div class="hotbar" id="hotbar"></div>
      </div>

      <!-- Touch Controls (Mobile / Tablet) -->
      <div class="touch-controls" id="touch-controls">
        <div class="touch-mine-ring" id="touch-mine-ring" aria-hidden="true"></div>
        <div class="joystick-zone joystick-move" id="joystick-zone">
          <div class="joystick-sprint-ring" id="joystick-sprint-ring" aria-hidden="true"></div>
          <div class="joystick-knob" id="joystick-knob"></div>
          <span class="joystick-sprint-tag" id="joystick-sprint-tag">⚡ 蓄力快跑</span>
        </div>
        <div class="right-touch-cluster">
          <button class="touch-btn touch-btn-down" id="touch-btn-down" type="button">
            <span class="t-icon">⬇️</span>
            <span>下降</span>
          </button>
          <button class="touch-btn touch-btn-jump" id="touch-btn-jump" type="button">
            <span class="t-icon">⬆️</span>
            <span>跳跃</span>
          </button>
          <button class="touch-btn touch-btn-place" id="touch-btn-place" type="button">
            <span class="t-icon">🧱</span>
            <span>放置/领养</span>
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
          <div class="lan-panel">
            <div class="lan-panel-header">
              <span class="lan-panel-title">🌐 局域网多人联机（支持多个共享世界）</span>
              <span class="lan-status-badge" id="lan-status-badge">⏳ 检测服务器中...</span>
            </div>
            <div class="lan-name-row">
              <label for="player-name-input">你的昵称：</label>
              <input class="lan-name-input" id="player-name-input" type="text" maxlength="12" placeholder="输入游戏昵称" />
            </div>
            <div class="lan-url-row" id="lan-url-row" style="display:none;">
              <span class="lan-url-label">同 Wi-Fi 设备打开：</span>
              <span class="lan-url-pill" id="lan-url-text"></span>
              <button class="btn btn-secondary btn-copy-url" id="btn-copy-lan-url" type="button">复制地址</button>
            </div>
            <div class="lan-worlds-wrap" id="lan-worlds-wrap" style="display:none;">
              <div class="lan-worlds-label">🌍 选择要进入的共享世界：</div>
              <div class="lan-world-list" id="lan-world-list"></div>
              <div class="lan-create-world-row">
                <input class="lan-name-input" id="lan-new-world-name" type="text" maxlength="16" placeholder="新世界名称（如：海滨城堡）" />
                <input class="lan-name-input lan-seed-input" id="lan-new-world-seed" type="text" maxlength="16" placeholder="种子（留空随机）" />
                <button class="btn btn-secondary btn-create-world" id="btn-create-lan-world" type="button">➕ 新建世界</button>
              </div>
            </div>
            <div class="lan-actions">
              <button class="btn btn-green" id="btn-join-lan-survival" type="button">🌐 加入局域网世界 · 生存</button>
              <button class="btn" id="btn-join-lan-creative" type="button">✨ 加入局域网世界 · 创造</button>
            </div>
          </div>

          <div class="start-divider"><span>或者单人离线游玩</span></div>

          <div class="start-actions">
            <button class="btn btn-secondary" id="btn-start-survival">🌲 单人生存</button>
            <button class="btn btn-secondary" id="btn-start-creative">✨ 单人创造</button>
            <button class="btn btn-secondary" id="btn-reset-world">🔄 重置单人世界</button>
          </div>
          <div class="start-aa-bar" id="start-aa-bar">
            <span class="start-aa-summary" id="start-aa-summary">🛡️ 健康防沉迷已开启 · 今日剩余 60 分钟</span>
            <button class="btn btn-secondary btn-aa-mini" id="btn-start-aa-settings" type="button">⚙️ 家长设置</button>
          </div>
          <div class="start-tip desktop-fs-only">💡 点击开始将自动进入浏览器全屏沉浸模式，随时可按 V 或 F11 切换全屏</div>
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

      <!-- LAN Players Modal -->
      <div class="modal-backdrop" id="players-modal">
        <div class="modal-box">
          <div class="modal-header">
            <div class="modal-title">🌐 局域网联机房间</div>
            <button class="btn btn-secondary" data-close-modal>关闭 (U / ESC)</button>
          </div>
          <div class="players-world-banner" id="players-world-banner"></div>
          <div class="players-room-info">
            <div style="font-size:13px;color:#cbd5e1;margin-bottom:6px;">📱 让同一 Wi-Fi 下的 Mac / iPad / 手机浏览器打开以下地址即可直接加入当前世界：</div>
            <div class="players-lan-list" id="players-lan-list"></div>
          </div>
          <div style="font-size:13px;color:#94a3b8;margin:12px 0 8px;">当前世界在线玩家（点击可传送到队友身边）：</div>
          <div class="player-list" id="player-list"></div>
          <div class="players-other-worlds" id="players-other-worlds-wrap" style="display:none;">
            <div style="font-size:13px;color:#94a3b8;margin:14px 0 8px;">🌍 切换到其他共享世界：</div>
            <div class="players-other-worlds-list" id="players-other-worlds-list"></div>
          </div>
          <div class="players-footer">
            <button class="btn btn-danger" id="btn-reset-shared-world" type="button">🔄 重置当前共享世界</button>
          </div>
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
              <div class="guide-item"><b>V / F11 / Option+Enter</b>：进入或退出浏览器全屏模式</div>
            </div>
          </div>
          <div class="guide-section">
            <h4>🌐 局域网多人联机</h4>
            <p style="font-size:13px;color:#cbd5e1;line-height:1.6;">
              只要多台设备连接同一个 Wi-Fi，用浏览器打开主机显示的局域网地址并选择「加入局域网世界」，就能进入同一个共享方块世界一起建造与探索！按 <b>T</b> 发送聊天消息，按 <b>U</b> 查看在线队友并一键传送到 TA 身边。你领养的小宠物也会同步展示给小伙伴们看哦。
            </p>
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
            <button class="btn mp-only" id="btn-open-players-pause">🌐 联机玩家与房间信息</button>
            <button class="btn desktop-fs-only" id="btn-toggle-fullscreen">🖥️ 进入全屏</button>
            <button class="btn" id="btn-toggle-mode">🔄 切换 生存 / 创造模式</button>
            <button class="btn btn-secondary" id="btn-save-game">💾 立即保存世界与宠物</button>
            <button class="btn btn-secondary" id="btn-open-aa-pause">🛡️ 防沉迷与家长设置</button>
            <button class="btn btn-secondary" id="btn-open-guide-pause">📖 查看新手教程</button>
          </div>
        </div>
      </div>

      <!-- Anti-Addiction & Parental Settings Modal -->
      <div class="modal-backdrop" id="aa-modal">
        <div class="modal-box aa-modal-box">
          <div class="modal-header">
            <div class="modal-title">🛡️ 健康游戏防沉迷与家长设置</div>
            <button class="btn btn-secondary" data-close-modal>关闭 (ESC)</button>
          </div>
          <div class="aa-stats-grid" id="aa-stats-grid"></div>

          <div class="aa-gate-box" id="aa-gate-box">
            <div class="aa-gate-title">🔐 家长验证后可修改防沉迷规则</div>
            <div class="aa-gate-prompt" id="aa-gate-prompt"></div>
            <div class="aa-gate-row">
              <input class="lan-name-input aa-gate-input" id="aa-gate-input" type="password" inputmode="numeric" maxlength="8" placeholder="请输入验证答案" />
              <button class="btn btn-green" id="btn-aa-gate-verify" type="button">验证进入</button>
            </div>
            <div class="aa-gate-error" id="aa-gate-error"></div>
          </div>

          <div class="aa-settings-form" id="aa-settings-form" style="display:none;">
            <div class="aa-section-title">⚙️ 防沉迷规则配置</div>
            <div class="aa-form-row">
              <label for="aa-cfg-enabled">开启健康防沉迷保护</label>
              <input type="checkbox" id="aa-cfg-enabled" class="aa-checkbox" />
            </div>
            <div class="aa-form-row">
              <label for="aa-cfg-daily">每日累计时长上限</label>
              <select id="aa-cfg-daily" class="aa-select">
                <option value="30">30 分钟</option>
                <option value="45">45 分钟</option>
                <option value="60">60 分钟（推荐）</option>
                <option value="90">90 分钟</option>
                <option value="120">120 分钟</option>
                <option value="0">不限时长</option>
              </select>
            </div>
            <div class="aa-form-row">
              <label for="aa-cfg-rest-interval">连续游玩护眼休息间隔</label>
              <select id="aa-cfg-rest-interval" class="aa-select">
                <option value="15">每 15 分钟提醒</option>
                <option value="20">每 20 分钟提醒</option>
                <option value="30">每 30 分钟提醒（推荐）</option>
                <option value="45">每 45 分钟提醒</option>
                <option value="0">关闭护眼提醒</option>
              </select>
            </div>
            <div class="aa-form-row">
              <label for="aa-cfg-rest-duration">每次护眼休息时长</label>
              <select id="aa-cfg-rest-duration" class="aa-select">
                <option value="30">30 秒</option>
                <option value="60">1 分钟（推荐）</option>
                <option value="120">2 分钟</option>
                <option value="180">3 分钟</option>
              </select>
            </div>
            <div class="aa-form-row">
              <label for="aa-cfg-curfew-enabled">开启夜间护眼宵禁</label>
              <input type="checkbox" id="aa-cfg-curfew-enabled" class="aa-checkbox" />
            </div>
            <div class="aa-form-row">
              <label>夜间宵禁时段</label>
              <div class="aa-curfew-range">
                <select id="aa-cfg-curfew-start" class="aa-select">
                  <option value="1230">20:30</option>
                  <option value="1260">21:00</option>
                  <option value="1290">21:30</option>
                  <option value="1320">22:00</option>
                  <option value="1350">22:30</option>
                </select>
                <span>至 次日</span>
                <select id="aa-cfg-curfew-end" class="aa-select">
                  <option value="420">07:00</option>
                  <option value="450">07:30</option>
                  <option value="480">08:00</option>
                  <option value="510">08:30</option>
                </select>
              </div>
            </div>
            <div class="aa-form-row">
              <label for="aa-cfg-pin">家长 4 位数字密码（留空则用算术题）</label>
              <input class="lan-name-input aa-pin-input" id="aa-cfg-pin" type="password" inputmode="numeric" maxlength="4" placeholder="如 1234" />
            </div>

            <div class="aa-quick-actions">
              <button class="btn btn-secondary" id="btn-aa-add-15" type="button">➕ 今日加 15 分钟</button>
              <button class="btn btn-secondary" id="btn-aa-add-30" type="button">➕ 今日加 30 分钟</button>
              <button class="btn btn-secondary" id="btn-aa-reset-today" type="button">🔄 重置今日已玩时长</button>
            </div>
            <div class="aa-save-row">
              <button class="btn btn-green" id="btn-aa-save-settings" type="button">💾 保存防沉迷设置</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Anti-Addiction Lock / Eye-Care Rest Overlay (non-dismissible) -->
      <div class="modal-backdrop aa-lock-backdrop" id="aa-lock-modal">
        <div class="modal-box aa-lock-box">
          <div class="aa-lock-icon" id="aa-lock-icon">👀</div>
          <div class="aa-lock-title" id="aa-lock-title">护眼休息时间到啦</div>
          <div class="aa-lock-desc" id="aa-lock-desc"></div>

          <div class="aa-lock-timer-wrap" id="aa-lock-timer-wrap">
            <div class="aa-lock-timer" id="aa-lock-timer">01:00</div>
            <div class="aa-lock-progress"><div class="aa-lock-progress-fill" id="aa-lock-progress-fill"></div></div>
          </div>

          <div class="aa-lock-tips" id="aa-lock-tips">
            💡 看看 5 米外的远处风景、眨眨眼睛、喝口水伸个懒腰，你的世界与小宠物已经自动安全保存啦！
          </div>
          <div class="aa-lock-summary" id="aa-lock-summary"></div>

          <button class="btn btn-secondary aa-lock-parent-toggle" id="btn-aa-lock-parent-toggle" type="button">
            🔐 家长验证解锁 / 延长时长
          </button>

          <div class="aa-lock-parent-panel" id="aa-lock-parent-panel" style="display:none;">
            <div class="aa-gate-prompt" id="aa-lock-parent-prompt"></div>
            <div class="aa-gate-row">
              <input class="lan-name-input aa-gate-input" id="aa-lock-parent-input" type="password" inputmode="numeric" maxlength="8" placeholder="请输入验证答案" />
              <button class="btn btn-green" id="btn-aa-lock-verify" type="button">验证</button>
            </div>
            <div class="aa-gate-error" id="aa-lock-parent-error"></div>
            <div class="aa-lock-parent-actions" id="aa-lock-parent-actions" style="display:none;">
              <button class="btn btn-green" id="btn-aa-lock-grant-15" type="button">⏰ 延长 15 分钟</button>
              <button class="btn" id="btn-aa-lock-grant-30" type="button">⏰ 延长 30 分钟</button>
              <button class="btn btn-secondary" id="btn-aa-lock-grant-today" type="button">🔓 今日不限时长</button>
            </div>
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
    this.pauseFsBtn = this.root.querySelector('#btn-toggle-fullscreen') as HTMLButtonElement;
    this.aaBadgeEl = this.root.querySelector('#aa-badge') as HTMLButtonElement;
    this.startAaSummaryEl = this.root.querySelector('#start-aa-summary')!;
    this.aaModal = this.root.querySelector('#aa-modal')!;
    this.aaStatsEl = this.root.querySelector('#aa-stats-grid')!;
    this.aaGateBoxEl = this.root.querySelector('#aa-gate-box')!;
    this.aaGatePromptEl = this.root.querySelector('#aa-gate-prompt')!;
    this.aaGateInputEl = this.root.querySelector('#aa-gate-input') as HTMLInputElement;
    this.aaGateErrorEl = this.root.querySelector('#aa-gate-error')!;
    this.aaSettingsFormEl = this.root.querySelector('#aa-settings-form')!;
    this.aaLockModal = this.root.querySelector('#aa-lock-modal')!;
    this.aaLockIconEl = this.root.querySelector('#aa-lock-icon')!;
    this.aaLockTitleEl = this.root.querySelector('#aa-lock-title')!;
    this.aaLockDescEl = this.root.querySelector('#aa-lock-desc')!;
    this.aaLockTimerWrapEl = this.root.querySelector('#aa-lock-timer-wrap')!;
    this.aaLockTimerEl = this.root.querySelector('#aa-lock-timer')!;
    this.aaLockProgressFillEl = this.root.querySelector('#aa-lock-progress-fill')!;
    this.aaLockTipsEl = this.root.querySelector('#aa-lock-tips')!;
    this.aaLockSummaryEl = this.root.querySelector('#aa-lock-summary')!;
    this.aaLockParentPanelEl = this.root.querySelector('#aa-lock-parent-panel')!;
    this.aaLockParentPromptEl = this.root.querySelector('#aa-lock-parent-prompt')!;
    this.aaLockParentInputEl = this.root.querySelector('#aa-lock-parent-input') as HTMLInputElement;
    this.aaLockParentErrorEl = this.root.querySelector('#aa-lock-parent-error')!;
    this.aaLockParentActionsEl = this.root.querySelector('#aa-lock-parent-actions')!;
    this.aaLockUnlockToggleBtn = this.root.querySelector('#btn-aa-lock-parent-toggle') as HTMLButtonElement;

    this.playerNameInput = this.root.querySelector('#player-name-input') as HTMLInputElement;
    this.lanStatusBadge = this.root.querySelector('#lan-status-badge')!;
    this.lanUrlRow = this.root.querySelector('#lan-url-row')!;
    this.lanUrlText = this.root.querySelector('#lan-url-text')!;
    this.btnCopyLanUrl = this.root.querySelector('#btn-copy-lan-url') as HTMLButtonElement;
    this.lanWorldsWrap = this.root.querySelector('#lan-worlds-wrap')!;
    this.lanWorldListEl = this.root.querySelector('#lan-world-list')!;
    this.lanNewWorldNameInput = this.root.querySelector('#lan-new-world-name') as HTMLInputElement;
    this.lanNewWorldSeedInput = this.root.querySelector('#lan-new-world-seed') as HTMLInputElement;
    this.btnCreateLanWorld = this.root.querySelector('#btn-create-lan-world') as HTMLButtonElement;
    this.joinLanSurvivalBtn = this.root.querySelector('#btn-join-lan-survival') as HTMLButtonElement;
    this.joinLanCreativeBtn = this.root.querySelector('#btn-join-lan-creative') as HTMLButtonElement;
    this.mpBadgeEl = this.root.querySelector('#mp-badge') as HTMLButtonElement;
    this.chatBoxEl = this.root.querySelector('#chat-box')!;
    this.chatMessagesEl = this.root.querySelector('#chat-messages')!;
    this.chatInputWrapEl = this.root.querySelector('#chat-input-wrap')!;
    this.chatInputEl = this.root.querySelector('#chat-input') as HTMLInputElement;
    this.playersModal = this.root.querySelector('#players-modal')!;
    this.playersWorldBannerEl = this.root.querySelector('#players-world-banner')!;
    this.playersLanListEl = this.root.querySelector('#players-lan-list')!;
    this.playerListEl = this.root.querySelector('#player-list')!;
    this.playersOtherWorldsWrap = this.root.querySelector('#players-other-worlds-wrap')!;
    this.playersOtherWorldsList = this.root.querySelector('#players-other-worlds-list')!;
    this.resetSharedWorldBtn = this.root.querySelector('#btn-reset-shared-world') as HTMLButtonElement;

    this.joystickZoneEl = this.root.querySelector('#joystick-zone')!;
    this.joystickKnobEl = this.root.querySelector('#joystick-knob')!;
    this.joystickSprintRingEl = this.root.querySelector('#joystick-sprint-ring')!;
    this.joystickSprintTagEl = this.root.querySelector('#joystick-sprint-tag')!;
    this.touchActionRingEl = this.root.querySelector('#touch-mine-ring')!;
    this.touchJumpBtn = this.root.querySelector('#touch-btn-jump')!;
    this.touchPlaceBtn = this.root.querySelector('#touch-btn-place')!;
    this.touchDownBtn = this.root.querySelector('#touch-btn-down')!;

    this.root.querySelector('#touch-btn-inv')!.addEventListener('click', () => this.hooks.onOpenInventory());
    this.root.querySelector('#touch-btn-pets')!.addEventListener('click', () => this.hooks.onOpenPets());
    this.root.querySelector('#touch-btn-players')!.addEventListener('click', () => this.hooks.onOpenPlayers());
    this.root.querySelector('#touch-btn-chat')!.addEventListener('click', () => {
      if (this.isChatOpen()) {
        this.closeChatInput();
        this.hooks.onCloseChat();
      } else {
        this.openChatInput();
      }
    });
    this.root.querySelector('#touch-btn-mode')!.addEventListener('click', () => this.hooks.onToggleMode());
    this.root.querySelector('#touch-btn-guide')!.addEventListener('click', () => this.hooks.onOpenGuide());
    this.root.querySelector('#touch-btn-pause')!.addEventListener('click', () => this.hooks.onOpenPause());
    this.mpBadgeEl.addEventListener('click', () => this.hooks.onOpenPlayers());
    this.aaBadgeEl.addEventListener('click', () => this.hooks.onOpenAntiAddiction());
    this.root.querySelector('#btn-start-aa-settings')!.addEventListener('click', () => {
      this.openAntiAddictionModal();
    });

    this.btnCopyLanUrl.addEventListener('click', () => {
      if (this.primaryLanUrl) {
        const shareUrl = this.selectedWorldId
          ? `${this.primaryLanUrl}/?world=${encodeURIComponent(this.selectedWorldId)}`
          : this.primaryLanUrl;
        void this.copyText(shareUrl);
      }
    });

    const handleCreateWorld = async () => {
      const name = this.lanNewWorldNameInput.value.trim();
      const seed = this.lanNewWorldSeedInput.value.trim();
      this.btnCreateLanWorld.disabled = true;
      try {
        await this.hooks.onCreateLanWorld(name, seed);
        this.lanNewWorldNameInput.value = '';
        this.lanNewWorldSeedInput.value = '';
      } finally {
        this.btnCreateLanWorld.disabled = false;
      }
    };
    this.btnCreateLanWorld.addEventListener('click', () => {
      void handleCreateWorld();
    });
    this.lanNewWorldNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void handleCreateWorld();
      }
    });

    const submitChat = () => {
      const text = this.chatInputEl.value.trim();
      if (text) {
        this.hooks.onSendChat(text);
        this.chatInputEl.value = '';
      }
      this.closeChatInput();
      this.hooks.onCloseChat();
    };

    this.root.querySelector('#btn-chat-send')!.addEventListener('click', submitChat);
    this.root.querySelector('#btn-chat-close')!.addEventListener('click', () => {
      this.closeChatInput();
      this.hooks.onCloseChat();
    });
    this.chatInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        submitChat();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeChatInput();
        this.hooks.onCloseChat();
      }
    });
    this.root.querySelectorAll('[data-quick-chat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = (btn as HTMLElement).dataset.quickChat || '';
        if (text) this.hooks.onSendChat(text);
        this.closeChatInput();
        this.hooks.onCloseChat();
      });
    });

    this.resetSharedWorldBtn.addEventListener('click', () => {
      if (!this.resetSharedPendingConfirm) {
        this.resetSharedPendingConfirm = true;
        this.resetSharedWorldBtn.textContent = '⚠️ 确认清空所有人的建筑？再次点击确认';
        if (this.resetSharedConfirmTimer !== null) clearTimeout(this.resetSharedConfirmTimer);
        this.resetSharedConfirmTimer = window.setTimeout(() => {
          this.resetSharedPendingConfirm = false;
          this.resetSharedWorldBtn.textContent = '🔄 重置共享多人世界';
          this.resetSharedConfirmTimer = null;
        }, 4000);
        return;
      }
      this.resetSharedPendingConfirm = false;
      if (this.resetSharedConfirmTimer !== null) {
        clearTimeout(this.resetSharedConfirmTimer);
        this.resetSharedConfirmTimer = null;
      }
      this.resetSharedWorldBtn.textContent = '🔄 重置共享多人世界';
      this.hooks.onResetSharedWorld();
    });

    this.pauseFsBtn.addEventListener('click', () => {
      this.hooks.onToggleFullscreen();
    });

    // Event bindings
    const guardStart = (action: () => void) => {
      if (this.antiAddiction.isLocked()) {
        this.openAntiAddictionLock(this.antiAddiction.getStatus());
        return;
      }
      this.startScreen.style.display = 'none';
      this.activeModal = 'none';
      action();
    };

    this.joinLanSurvivalBtn.addEventListener('click', () => {
      guardStart(() => {
        this.hooks.onStartMultiplayer('survival', this.getPlayerName(), this.selectedWorldId || 'default');
      });
    });
    this.joinLanCreativeBtn.addEventListener('click', () => {
      guardStart(() => {
        this.hooks.onStartMultiplayer('creative', this.getPlayerName(), this.selectedWorldId || 'default');
      });
    });

    this.root.querySelector('#btn-start-survival')!.addEventListener('click', () => {
      guardStart(() => this.hooks.onStartGame('survival', false));
    });
    this.root.querySelector('#btn-start-creative')!.addEventListener('click', () => {
      guardStart(() => this.hooks.onStartGame('creative', false));
    });
    this.root.querySelector('#btn-reset-world')!.addEventListener('click', () => {
      guardStart(() => this.hooks.onStartGame('survival', true));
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
    this.root.querySelector('#btn-open-aa-pause')!.addEventListener('click', () => {
      this.openAntiAddictionModal();
    });
    this.root.querySelector('#btn-open-guide-pause')!.addEventListener('click', () => {
      this.openModal('guide');
    });
    this.root.querySelector('#btn-open-players-pause')!.addEventListener('click', () => {
      this.hooks.onOpenPlayers();
    });

    this.bindAntiAddictionEvents();

    this.root.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wasStartVisible = this.startScreen.style.display !== 'none';
        this.closeAllModals();
        if (!wasStartVisible) {
          this.hooks.onCloseModal();
        }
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
    let html: string;
    if (mode === 'creative') {
      html = `<span style="color:#38bdf8;font-weight:700;">✨ 创造模式 · 无限方块 · 双击空格飞行</span>`;
    } else {
      const heartCount = Math.max(0, Math.min(5, Math.ceil(hp / 2)));
      const foodCount = Math.max(0, Math.min(5, Math.ceil(hunger / 2)));
      const hearts = '❤️'.repeat(heartCount) + '🖤'.repeat(5 - heartCount);
      const food = '🍗'.repeat(foodCount) + (foodCount < 5 ? `<span style="opacity:0.28">${'🍗'.repeat(5 - foodCount)}</span>` : '');
      const oxy = inWater ? `<span style="color:#7dd3fc;">🫧 ${Math.max(0, Math.ceil(oxygen * 10))}%</span>` : '';
      html = `<span>${hearts}</span> ${oxy} <span>${food}</span>`;
    }
    if (html !== this.lastVitalsHtml) {
      this.lastVitalsHtml = html;
      this.vitalsEl.innerHTML = html;
    }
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
    const nextText = `${timeStr} · ${BIOME_LABEL[biome]} · 🐾 ${petCount} · (${Math.floor(x)}, ${Math.floor(y)}, ${Math.floor(z)})`;
    if (nextText !== this.lastStatusText) {
      this.lastStatusText = nextText;
      this.statusPillEl.textContent = nextText;
    }
    const showOcean = inOcean || biome === 'ocean';
    if (showOcean !== this.lastOceanVisible) {
      this.lastOceanVisible = showOcean;
      this.oceanBadgeEl.style.display = showOcean ? 'block' : 'none';
    }
  }

  public setTargetPrompt(text: string | null) {
    if (text === this.lastTargetPrompt) return;
    this.lastTargetPrompt = text;
    if (text) {
      this.targetPromptEl.textContent = text;
      this.targetPromptEl.style.display = 'block';
    } else {
      this.targetPromptEl.style.display = 'none';
    }
  }

  public setMiningProgress(progress: number) {
    const pct = progress > 0 && progress < 1 ? Math.round(progress * 100) : -1;
    if (pct === this.lastMiningPct) return;
    this.lastMiningPct = pct;
    if (pct >= 0) {
      this.miningBarWrap.style.display = 'block';
      this.miningBarFill.style.width = `${pct}%`;
    } else {
      this.miningBarWrap.style.display = 'none';
    }
  }

  public setUnderwater(under: boolean) {
    if (under === this.lastUnderwater) return;
    this.lastUnderwater = under;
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

  public openModal(which: 'inventory' | 'pets' | 'players' | 'guide' | 'pause' | 'antiAddiction') {
    if (this.activeModal === 'antiAddictionLock') return;
    this.closeAllModals();
    this.activeModal = which;
    if (which === 'inventory') this.invModal.classList.add('open');
    if (which === 'pets') this.petModal.classList.add('open');
    if (which === 'players') this.playersModal.classList.add('open');
    if (which === 'guide') this.guideModal.classList.add('open');
    if (which === 'pause') this.pauseModal.classList.add('open');
    if (which === 'antiAddiction') this.aaModal.classList.add('open');
  }

  public setFlyingTouchVisible(flying: boolean) {
    this.touchDownBtn.classList.toggle('visible', flying);
  }

  public setFullscreenState(isFullscreen: boolean) {
    this.pauseFsBtn.textContent = isFullscreen ? '🗗 退出全屏' : '🖥️ 进入全屏';
  }

  public setInitialPlayerName(name: string) {
    this.playerNameInput.value = name;
  }

  public getPlayerName(): string {
    return this.playerNameInput.value.trim().slice(0, 12) || '冒险家';
  }

  public setMultiplayerUI(enabled: boolean) {
    document.body.classList.toggle('is-multiplayer', enabled);
    if (!enabled) {
      this.closeChatInput();
    }
  }

  public selectStartWorld(worldId: string) {
    this.selectedWorldId = worldId;
    if (this.lastServerInfo) {
      this.updateStartServerInfo(this.lastServerInfo);
    }
  }

  public updateStartServerInfo(info: ServerInfo | null) {
    this.lastServerInfo = info;
    if (!info) {
      this.lanStatusBadge.textContent = '⚪ 未检测到联机服务（可使用单人模式）';
      this.lanStatusBadge.classList.remove('online');
      this.lanUrlRow.style.display = 'none';
      this.lanWorldsWrap.style.display = 'none';
      this.joinLanSurvivalBtn.disabled = true;
      this.joinLanCreativeBtn.disabled = true;
      return;
    }

    const worlds = info.worlds || [];
    this.lanStatusBadge.textContent = `🟢 联机服务器在线 · ${worlds.length} 个世界 · ${info.playerCount} 人`;
    this.lanStatusBadge.classList.add('online');
    this.joinLanSurvivalBtn.disabled = worlds.length === 0;
    this.joinLanCreativeBtn.disabled = worlds.length === 0;

    if (!worlds.some((w) => w.id === this.selectedWorldId)) {
      this.selectedWorldId = info.defaultWorldId || worlds[0]?.id || 'default';
    }
    const currentSelected = worlds.find((w) => w.id === this.selectedWorldId) || worlds[0];
    this.selectedWorldName = currentSelected?.name || '主世界';

    this.joinLanSurvivalBtn.textContent = `🌐 加入「${this.selectedWorldName}」· 生存`;
    this.joinLanCreativeBtn.textContent = `✨ 加入「${this.selectedWorldName}」· 创造`;

    const preferredUrl = info.lanUrls[0] || window.location.origin;
    this.primaryLanUrl = preferredUrl;
    this.lanUrlText.textContent =
      this.selectedWorldId && this.selectedWorldId !== info.defaultWorldId
        ? `${preferredUrl}/?world=${this.selectedWorldId}`
        : preferredUrl;
    this.lanUrlRow.style.display = 'flex';
    this.lanWorldsWrap.style.display = 'flex';

    this.renderStartWorldList(worlds);
  }

  private renderStartWorldList(worlds: WorldSummary[]) {
    this.lanWorldListEl.innerHTML = '';
    for (const w of worlds) {
      const item = document.createElement('div');
      item.className = 'lan-world-item' + (w.id === this.selectedWorldId ? ' active' : '');
      item.addEventListener('click', () => {
        this.selectedWorldId = w.id;
        if (this.lastServerInfo) {
          this.updateStartServerInfo(this.lastServerInfo);
        }
      });

      const main = document.createElement('div');
      main.className = 'lan-world-main';

      const nameRow = document.createElement('div');
      nameRow.className = 'lan-world-name';
      nameRow.textContent = `${w.id === this.selectedWorldId ? '✅ ' : '🌍 '}${w.name}`;

      const meta = document.createElement('div');
      meta.className = 'lan-world-meta';
      meta.textContent = `🌱 种子 ${w.seed} · 🧱 ${w.modifiedBlockCount} 处建造 · 👥 ${w.playerCount} 人在线`;

      main.append(nameRow, meta);
      item.appendChild(main);

      if (worlds.length > 1 && w.playerCount === 0) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-secondary lan-world-del-btn';
        const isConfirming = this.pendingDeleteWorldId === w.id;
        delBtn.textContent = isConfirming ? '确认删除' : '🗑️';
        if (isConfirming) delBtn.classList.add('confirming');
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.pendingDeleteWorldId !== w.id) {
            this.pendingDeleteWorldId = w.id;
            if (this.pendingDeleteTimer !== null) clearTimeout(this.pendingDeleteTimer);
            this.pendingDeleteTimer = window.setTimeout(() => {
              this.pendingDeleteWorldId = null;
              this.pendingDeleteTimer = null;
              if (this.lastServerInfo) this.renderStartWorldList(this.lastServerInfo.worlds);
            }, 3500);
            this.renderStartWorldList(worlds);
            return;
          }
          this.pendingDeleteWorldId = null;
          if (this.pendingDeleteTimer !== null) {
            clearTimeout(this.pendingDeleteTimer);
            this.pendingDeleteTimer = null;
          }
          void this.hooks.onDeleteLanWorld(w.id);
        });
        item.appendChild(delBtn);
      }

      this.lanWorldListEl.appendChild(item);
    }
  }

  public updateMultiplayerBadge(connected: boolean, playerCount: number, worldName?: string) {
    if (connected) {
      const label = worldName ? `${worldName} · ` : '联机在线 ';
      this.mpBadgeEl.textContent = `🌐 ${label}${playerCount} 人`;
      this.mpBadgeEl.classList.remove('disconnected');
    } else {
      this.mpBadgeEl.textContent = '🔴 正在重连服务器...';
      this.mpBadgeEl.classList.add('disconnected');
    }
  }

  public addChatMessage(msg: ChatMessage | { system: true; text: string }) {
    const row = document.createElement('div');
    row.className = 'chat-msg';
    if ('system' in msg) {
      row.classList.add('system');
      row.textContent = msg.text;
    } else {
      const nameSpan = document.createElement('span');
      nameSpan.className = 'chat-author';
      nameSpan.style.color = msg.color;
      nameSpan.textContent = `${msg.name}: `;
      const textSpan = document.createElement('span');
      textSpan.textContent = msg.text;
      row.append(nameSpan, textSpan);
    }
    this.chatMessagesEl.appendChild(row);
    while (this.chatMessagesEl.children.length > 30) {
      this.chatMessagesEl.firstChild?.remove();
    }
    this.chatMessagesEl.scrollTop = this.chatMessagesEl.scrollHeight;
  }

  public openChatInput() {
    this.chatBoxEl.classList.add('input-open');
    this.chatInputWrapEl.style.display = 'block';
    if (this.chatFocusTimer !== null) clearTimeout(this.chatFocusTimer);
    this.chatFocusTimer = window.setTimeout(() => {
      this.chatFocusTimer = null;
      if (this.isChatOpen()) {
        this.chatInputEl.focus();
      }
    }, 10);
  }

  public closeChatInput() {
    if (this.chatFocusTimer !== null) {
      clearTimeout(this.chatFocusTimer);
      this.chatFocusTimer = null;
    }
    this.chatBoxEl.classList.remove('input-open');
    this.chatInputWrapEl.style.display = 'none';
    this.chatInputEl.blur();
  }

  public isChatOpen(): boolean {
    return this.chatBoxEl.classList.contains('input-open');
  }

  public renderPlayersModal(
    lanUrls: string[],
    currentWorld: { id: string; name: string; seed: number },
    allWorlds: WorldSummary[],
    localPlayer: { name: string; color: string; mode: GameMode; x: number; y: number; z: number },
    remotePlayers: RemotePlayerData[]
  ) {
    this.playersWorldBannerEl.textContent = `🌍 当前共享世界：${currentWorld.name}（种子 ${currentWorld.seed}）`;
    this.playersLanListEl.innerHTML = '';
    const baseUrls = lanUrls.length > 0 ? lanUrls : [window.location.origin];
    const querySuffix = currentWorld.id && currentWorld.id !== 'default' ? `/?world=${encodeURIComponent(currentWorld.id)}` : '';
    for (const base of baseUrls) {
      const url = `${base}${querySuffix}`;
      const chip = document.createElement('div');
      chip.className = 'players-lan-item';
      const span = document.createElement('span');
      span.className = 'lan-url-pill';
      span.textContent = url;
      const btn = document.createElement('button');
      btn.className = 'btn btn-secondary';
      btn.type = 'button';
      btn.textContent = '复制';
      btn.addEventListener('click', () => {
        void this.copyText(url);
      });
      chip.append(span, btn);
      this.playersLanListEl.appendChild(chip);
    }

    this.playerListEl.innerHTML = '';

    const makeCard = (
      p: { name: string; color: string; mode: GameMode; x: number; y: number; z: number },
      isSelf: boolean,
      id?: string
    ) => {
      const card = document.createElement('div');
      card.className = 'player-card';
      const top = document.createElement('div');
      top.className = 'player-card-top';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'player-name-wrap';
      const dot = document.createElement('span');
      dot.className = 'player-dot';
      dot.style.background = p.color;
      const nameEl = document.createElement('strong');
      nameEl.textContent = isSelf ? `${p.name}（你自己）` : p.name;
      nameWrap.append(dot, nameEl);

      const modeTag = document.createElement('span');
      modeTag.className = 'player-mode-tag';
      modeTag.textContent = p.mode === 'creative' ? '✨ 创造' : '🌲 生存';
      top.append(nameWrap, modeTag);

      const coords = document.createElement('div');
      coords.className = 'player-coords';
      coords.textContent = `坐标: (${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)})`;
      card.append(top, coords);

      if (!isSelf && id) {
        const tpBtn = document.createElement('button');
        tpBtn.className = 'btn btn-green';
        tpBtn.type = 'button';
        tpBtn.textContent = '🚀 传送到TA身边';
        tpBtn.addEventListener('click', () => this.hooks.onTeleportToPlayer(id));
        card.appendChild(tpBtn);
      }
      return card;
    };

    this.playerListEl.appendChild(makeCard(localPlayer, true));
    for (const rp of remotePlayers) {
      this.playerListEl.appendChild(makeCard(rp, false, rp.id));
    }

    const otherWorlds = allWorlds.filter((w) => w.id !== currentWorld.id);
    if (otherWorlds.length > 0) {
      this.playersOtherWorldsWrap.style.display = 'block';
      this.playersOtherWorldsList.innerHTML = '';
      for (const w of otherWorlds) {
        const row = document.createElement('div');
        row.className = 'players-other-world-item';
        const info = document.createElement('div');
        info.className = 'lan-world-main';
        const title = document.createElement('div');
        title.className = 'lan-world-name';
        title.textContent = `🌍 ${w.name}`;
        const meta = document.createElement('div');
        meta.className = 'lan-world-meta';
        meta.textContent = `🌱 种子 ${w.seed} · 🧱 ${w.modifiedBlockCount} 处建造 · 👥 ${w.playerCount} 人在线`;
        info.append(title, meta);

        const switchBtn = document.createElement('button');
        switchBtn.type = 'button';
        switchBtn.className = 'btn btn-secondary';
        switchBtn.textContent = '切换进入';
        switchBtn.addEventListener('click', () => {
          this.hooks.onSwitchLanWorld(w.id);
        });
        row.append(info, switchBtn);
        this.playersOtherWorldsList.appendChild(row);
      }
    } else {
      this.playersOtherWorldsWrap.style.display = 'none';
    }
  }

  private async copyText(text: string) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        this.showToast(`📋 已复制联机地址：${text}`);
        return;
      }
    } catch {
      // fall through to textarea fallback
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      this.showToast(`📋 已复制联机地址：${text}`);
    } catch {
      this.showToast(`🌐 请手动复制地址：${text}`);
    }
  }

  private bindAntiAddictionEvents() {
    const verifyGate = () => {
      const val = this.aaGateInputEl.value.trim();
      const status = this.antiAddiction.getStatus();
      const ok = status.hasPin
        ? this.antiAddiction.verifyParentPin(val)
        : Number(val) === this.aaMathChallenge.answer;
      if (!ok) {
        this.aaGateErrorEl.textContent = status.hasPin ? '❌ 家长密码不正确，请重试' : '❌ 算术答案不对哦，请再算一下';
        this.aaGateInputEl.value = '';
        this.aaGateInputEl.focus();
        return;
      }
      this.aaParentUnlocked = true;
      this.aaGateErrorEl.textContent = '';
      this.aaGateBoxEl.style.display = 'none';
      this.aaSettingsFormEl.style.display = 'flex';
      this.populateAntiAddictionForm();
    };

    this.root.querySelector('#btn-aa-gate-verify')!.addEventListener('click', verifyGate);
    this.aaGateInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        verifyGate();
      }
    });

    this.root.querySelector('#btn-aa-add-15')!.addEventListener('click', () => {
      this.antiAddiction.grantBonusMinutes(15);
      this.updateAntiAddictionUI();
      this.showToast('⏰ 已为今日增加 15 分钟游戏时长');
    });
    this.root.querySelector('#btn-aa-add-30')!.addEventListener('click', () => {
      this.antiAddiction.grantBonusMinutes(30);
      this.updateAntiAddictionUI();
      this.showToast('⏰ 已为今日增加 30 分钟游戏时长');
    });
    this.root.querySelector('#btn-aa-reset-today')!.addEventListener('click', () => {
      this.antiAddiction.resetTodayUsage();
      this.updateAntiAddictionUI();
      this.showToast('🔄 今日已玩时长已清零');
    });

    this.root.querySelector('#btn-aa-save-settings')!.addEventListener('click', () => {
      const enabled = (this.root.querySelector('#aa-cfg-enabled') as HTMLInputElement).checked;
      const dailyLimitMinutes = Number((this.root.querySelector('#aa-cfg-daily') as HTMLSelectElement).value);
      const restIntervalMinutes = Number((this.root.querySelector('#aa-cfg-rest-interval') as HTMLSelectElement).value);
      const restDurationSeconds = Number((this.root.querySelector('#aa-cfg-rest-duration') as HTMLSelectElement).value);
      const curfewEnabled = (this.root.querySelector('#aa-cfg-curfew-enabled') as HTMLInputElement).checked;
      const curfewStartMinute = Number((this.root.querySelector('#aa-cfg-curfew-start') as HTMLSelectElement).value);
      const curfewEndMinute = Number((this.root.querySelector('#aa-cfg-curfew-end') as HTMLSelectElement).value);
      const pinRaw = (this.root.querySelector('#aa-cfg-pin') as HTMLInputElement).value.replace(/\D/g, '').slice(0, 4);

      if (pinRaw.length > 0 && pinRaw.length < 4) {
        this.showToast('⚠️ 家长密码需要为 4 位数字，或留空使用算术题验证');
        return;
      }

      const patch: Partial<AntiAddictionSettings> = {
        enabled,
        dailyLimitMinutes,
        restIntervalMinutes,
        restDurationSeconds,
        curfewEnabled,
        curfewStartMinute,
        curfewEndMinute,
        parentPin: pinRaw,
      };
      this.antiAddiction.updateSettings(patch);
      this.updateAntiAddictionUI();
      this.showToast('🛡️ 防沉迷设置已保存生效！');
      const wasStartVisible = this.startScreen.style.display !== 'none';
      this.closeAllModals();
      if (!wasStartVisible && !this.antiAddiction.isLocked()) {
        this.hooks.onCloseModal();
      }
    });

    // Lock modal parent unlock
    this.aaLockUnlockToggleBtn.addEventListener('click', () => {
      const isHidden = this.aaLockParentPanelEl.style.display === 'none';
      this.aaLockParentPanelEl.style.display = isHidden ? 'flex' : 'none';
      if (isHidden) {
        this.refreshLockParentPrompt();
        this.aaLockParentInputEl.focus();
      }
    });

    const verifyLockParent = () => {
      const val = this.aaLockParentInputEl.value.trim();
      const status = this.antiAddiction.getStatus();
      const ok = status.hasPin
        ? this.antiAddiction.verifyParentPin(val)
        : Number(val) === this.aaLockMathChallenge.answer;
      if (!ok) {
        this.aaLockParentErrorEl.textContent = status.hasPin ? '❌ 家长密码不正确' : '❌ 算术答案不对哦';
        this.aaLockParentInputEl.value = '';
        this.aaLockParentInputEl.focus();
        return;
      }
      this.aaLockParentUnlocked = true;
      this.aaLockParentErrorEl.textContent = '';
      this.aaLockParentActionsEl.style.display = 'flex';
    };

    this.root.querySelector('#btn-aa-lock-verify')!.addEventListener('click', verifyLockParent);
    this.aaLockParentInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        verifyLockParent();
      }
    });

    const handleParentUnlockAction = (action: () => void, toastMsg: string) => {
      if (!this.aaLockParentUnlocked) return;
      action();
      this.updateAntiAddictionUI();
      if (!this.antiAddiction.isLocked()) {
        this.closeAntiAddictionLock();
        this.showToast(toastMsg);
        this.hooks.onAntiAddictionUnlocked();
      } else {
        this.showToast(toastMsg);
      }
    };

    this.root.querySelector('#btn-aa-lock-grant-15')!.addEventListener('click', () => {
      const reason = this.antiAddiction.getStatus().lockReason;
      handleParentUnlockAction(() => {
        if (reason === 'rest') this.antiAddiction.skipCurrentRestBreak();
        else if (reason === 'curfew') this.antiAddiction.bypassCurfewToday();
        else this.antiAddiction.grantBonusMinutes(15);
      }, reason === 'rest' ? '👀 家长已跳过本次护眼休息' : reason === 'curfew' ? '🌙 家长已临时解除今日夜间宵禁' : '⏰ 家长已延长 15 分钟游戏时间');
    });

    this.root.querySelector('#btn-aa-lock-grant-30')!.addEventListener('click', () => {
      const reason = this.antiAddiction.getStatus().lockReason;
      handleParentUnlockAction(() => {
        if (reason === 'rest') this.antiAddiction.skipCurrentRestBreak();
        if (reason === 'curfew') this.antiAddiction.bypassCurfewToday();
        this.antiAddiction.grantBonusMinutes(30);
      }, '⏰ 家长已延长 30 分钟游戏时间');
    });

    this.root.querySelector('#btn-aa-lock-grant-today')!.addEventListener('click', () => {
      handleParentUnlockAction(() => {
        this.antiAddiction.grantUnlimitedToday();
      }, '🔓 家长已开启今日不限时长');
    });
  }

  private populateAntiAddictionForm() {
    const s = this.antiAddiction.settings;
    (this.root.querySelector('#aa-cfg-enabled') as HTMLInputElement).checked = s.enabled;
    (this.root.querySelector('#aa-cfg-daily') as HTMLSelectElement).value = String(s.dailyLimitMinutes);
    (this.root.querySelector('#aa-cfg-rest-interval') as HTMLSelectElement).value = String(s.restIntervalMinutes);
    (this.root.querySelector('#aa-cfg-rest-duration') as HTMLSelectElement).value = String(s.restDurationSeconds);
    (this.root.querySelector('#aa-cfg-curfew-enabled') as HTMLInputElement).checked = s.curfewEnabled;
    (this.root.querySelector('#aa-cfg-curfew-start') as HTMLSelectElement).value = String(s.curfewStartMinute);
    (this.root.querySelector('#aa-cfg-curfew-end') as HTMLSelectElement).value = String(s.curfewEndMinute);
    (this.root.querySelector('#aa-cfg-pin') as HTMLInputElement).value = s.parentPin;
  }

  private refreshLockParentPrompt() {
    const status = this.antiAddiction.getStatus();
    this.aaLockParentUnlocked = false;
    this.aaLockParentActionsEl.style.display = 'none';
    this.aaLockParentInputEl.value = '';
    this.aaLockParentErrorEl.textContent = '';
    if (status.hasPin) {
      this.aaLockParentPromptEl.textContent = '请输入 4 位家长密码：';
      this.aaLockParentInputEl.type = 'password';
      this.aaLockParentInputEl.placeholder = '输入 4 位密码';
    } else {
      this.aaLockMathChallenge = generateMathChallenge();
      this.aaLockParentPromptEl.textContent = `家长算术验证：${this.aaLockMathChallenge.question}`;
      this.aaLockParentInputEl.type = 'text';
      this.aaLockParentInputEl.placeholder = '输入计算结果';
    }

    const btn15 = this.root.querySelector('#btn-aa-lock-grant-15') as HTMLButtonElement;
    if (status.lockReason === 'rest') {
      btn15.textContent = '👀 跳过本次休息';
    } else if (status.lockReason === 'curfew') {
      btn15.textContent = '🌙 今日解除宵禁';
    } else {
      btn15.textContent = '⏰ 延长 15 分钟';
    }
  }

  public openAntiAddictionModal() {
    if (this.activeModal === 'antiAddictionLock') return;
    this.openModal('antiAddiction');
    this.aaParentUnlocked = false;
    this.aaGateBoxEl.style.display = 'flex';
    this.aaSettingsFormEl.style.display = 'none';
    this.aaGateInputEl.value = '';
    this.aaGateErrorEl.textContent = '';

    const status = this.antiAddiction.getStatus();
    if (status.hasPin) {
      this.aaGatePromptEl.textContent = '请输入已设置的 4 位家长密码：';
      this.aaGateInputEl.type = 'password';
      this.aaGateInputEl.placeholder = '输入 4 位家长密码';
    } else {
      this.aaMathChallenge = generateMathChallenge();
      this.aaGatePromptEl.textContent = `未设置家长密码，请先完成算术验证：${this.aaMathChallenge.question}`;
      this.aaGateInputEl.type = 'text';
      this.aaGateInputEl.placeholder = '输入计算结果';
    }
    this.renderAntiAddictionStats(status);
  }

  private renderAntiAddictionStats(status: AntiAddictionStatus) {
    const remainingText = !status.enabled
      ? '已关闭保护'
      : status.remainingDailySeconds === null
      ? '今日不限时长'
      : formatDurationMMSS(status.remainingDailySeconds);

    const restText = !status.enabled || status.remainingSessionSeconds === null
      ? '已关闭'
      : `${formatDurationMMSS(status.remainingSessionSeconds)} 后休息`;

    const curfewText = !status.enabled || !status.curfewEnabled
      ? '已关闭'
      : status.curfewBypassedToday
      ? '今日已临时解除'
      : status.curfewLabel;

    this.aaStatsEl.innerHTML = `
      <div class="aa-stat-card">
        <div class="aa-stat-label">今日已玩</div>
        <div class="aa-stat-value">${formatMinutesCN(status.todaySeconds)}</div>
      </div>
      <div class="aa-stat-card">
        <div class="aa-stat-label">今日剩余</div>
        <div class="aa-stat-value ${status.warningLevel === 'critical' ? 'danger' : status.warningLevel === 'warn' ? 'warn' : ''}">${remainingText}</div>
      </div>
      <div class="aa-stat-card">
        <div class="aa-stat-label">护眼倒计时</div>
        <div class="aa-stat-value">${restText}</div>
      </div>
      <div class="aa-stat-card">
        <div class="aa-stat-label">夜间宵禁</div>
        <div class="aa-stat-value small">${curfewText}</div>
      </div>
    `;
  }

  public openAntiAddictionLock(status: AntiAddictionStatus) {
    this.closeAllModals(true);
    this.activeModal = 'antiAddictionLock';
    this.aaLockModal.classList.add('open');
    this.aaLockParentPanelEl.style.display = 'none';
    this.aaLockParentUnlocked = false;
    this.aaLockParentActionsEl.style.display = 'none';
    this.renderLockContent(status);
  }

  public closeAntiAddictionLock() {
    this.aaLockModal.classList.remove('open');
    if (this.activeModal === 'antiAddictionLock') {
      this.activeModal = this.startScreen.style.display !== 'none' ? 'start' : 'none';
    }
  }

  private renderLockContent(status: AntiAddictionStatus) {
    const todayStr = formatMinutesCN(status.todaySeconds);
    this.aaLockSummaryEl.textContent = `📊 今日累计游玩：${todayStr}${
      status.dailyLimitSeconds > 0 ? ` / 上限 ${Math.round(status.dailyLimitSeconds / 60)} 分钟` : ''
    }`;

    if (status.lockReason === 'rest') {
      this.aaLockIconEl.textContent = '👀';
      this.aaLockTitleEl.textContent = '护眼休息时间到啦！';
      this.aaLockDescEl.textContent = `你已经连续开心探索了 ${this.antiAddiction.settings.restIntervalMinutes} 分钟，让眼睛和身体稍微放松一下吧~`;
      this.aaLockTimerWrapEl.style.display = 'flex';
      this.aaLockTimerEl.textContent = formatDurationMMSS(status.restCountdownSeconds);
      const total = Math.max(1, this.antiAddiction.settings.restDurationSeconds);
      const pct = Math.max(0, Math.min(100, ((total - status.restCountdownSeconds) / total) * 100));
      this.aaLockProgressFillEl.style.width = `${pct.toFixed(1)}%`;
      this.aaLockTipsEl.textContent = '🌿 远眺窗外 5 米以上的绿色风景，轻轻眨眨眼、喝口温水，倒计时结束后自动回到游戏！';
      this.aaLockUnlockToggleBtn.textContent = '🔐 家长验证跳过休息';
    } else if (status.lockReason === 'curfew') {
      this.aaLockIconEl.textContent = '😴';
      this.aaLockTitleEl.textContent = '夜深啦，进入夜间护眼宵禁';
      this.aaLockDescEl.textContent = `当前处于夜间休息时段（${status.curfewLabel}），小狗、小猫和海豚们都已经盖好被子睡觉啦！`;
      this.aaLockTimerWrapEl.style.display = 'none';
      this.aaLockTipsEl.textContent = '🌙 你的世界建筑和小宠物已经自动安全保存。早睡早起精神好，明天白天再来一起冒险吧！';
      this.aaLockUnlockToggleBtn.textContent = '🔐 家长验证临时解锁';
    } else {
      this.aaLockIconEl.textContent = '🌟';
      this.aaLockTitleEl.textContent = '今日游戏时间已用完啦';
      this.aaLockDescEl.textContent = '今天在方块世界创造了很多精彩回忆！为了保护视力与健康作息，今天先玩到这里吧。';
      this.aaLockTimerWrapEl.style.display = 'none';
      this.aaLockTipsEl.textContent = '💾 你的建筑、背包和小宠物都已自动保存好啦！明天 00:00 将自动重置游戏时长。';
      this.aaLockUnlockToggleBtn.textContent = '🔐 家长验证延长时长';
    }
  }

  public updateAntiAddictionUI() {
    const status = this.antiAddiction.getStatus();

    // Update top-right HUD badge only when text or visual tone actually changed
    let badgeText: string;
    let badgeTone = '';
    if (!status.enabled) {
      badgeText = '🛡️ 防沉迷：已关闭';
      badgeTone = 'off';
    } else if (status.lockReason === 'curfew') {
      badgeText = '🌙 夜间宵禁中';
      badgeTone = 'critical';
    } else if (status.lockReason === 'daily_limit') {
      badgeText = '⏰ 今日时长已满';
      badgeTone = 'critical';
    } else if (status.lockReason === 'rest') {
      badgeText = `👀 护眼休息 ${formatDurationMMSS(status.restCountdownSeconds)}`;
      badgeTone = 'warn';
    } else if (status.remainingDailySeconds !== null) {
      badgeText = `🛡️ 今日剩 ${formatDurationMMSS(status.remainingDailySeconds)}`;
      if (status.warningLevel === 'critical') badgeTone = 'critical';
      else if (status.warningLevel === 'warn') badgeTone = 'warn';
    } else {
      badgeText = `🛡️ 已玩 ${formatDurationMMSS(status.todaySeconds)}`;
    }

    if (badgeText !== this.lastAaBadgeText) {
      this.lastAaBadgeText = badgeText;
      this.aaBadgeEl.textContent = badgeText;
    }
    if (badgeTone !== this.lastAaBadgeTone) {
      this.lastAaBadgeTone = badgeTone;
      this.aaBadgeEl.classList.remove('warn', 'critical', 'off');
      if (badgeTone) this.aaBadgeEl.classList.add(badgeTone);
    }

    // Update start screen bar only while start screen is visible
    if (this.startScreen.style.display !== 'none') {
      let summaryText: string;
      if (!status.enabled) {
        summaryText = '🛡️ 健康防沉迷已关闭（可在家长设置中开启）';
      } else if (status.lockReason === 'curfew') {
        summaryText = `🌙 夜间宵禁中（${status.curfewLabel}）· 暂不可进入游戏`;
      } else if (status.lockReason === 'daily_limit') {
        summaryText = `⏰ 今日已玩 ${formatMinutesCN(status.todaySeconds)} · 时长已用完`;
      } else if (status.remainingDailySeconds !== null) {
        summaryText = `🛡️ 健康防沉迷已开启 · 今日已玩 ${formatMinutesCN(status.todaySeconds)} · 剩余 ${formatMinutesCN(status.remainingDailySeconds)}`;
      } else {
        summaryText = `🛡️ 健康防沉迷已开启 · 今日已玩 ${formatMinutesCN(status.todaySeconds)}（不限时长）`;
      }
      if (summaryText !== this.lastStartAaSummary) {
        this.lastStartAaSummary = summaryText;
        this.startAaSummaryEl.textContent = summaryText;
      }
    }

    // Update modals if open
    if (this.activeModal === 'antiAddiction') {
      this.renderAntiAddictionStats(status);
    }
    if (this.activeModal === 'antiAddictionLock') {
      if (status.lockReason === 'none') {
        this.closeAntiAddictionLock();
        this.hooks.onAntiAddictionUnlocked();
      } else {
        this.renderLockContent(status);
      }
    }
  }

  public closeAllModals(force = false) {
    if (this.activeModal === 'antiAddictionLock' && !force) {
      return;
    }
    this.closeChatInput();
    this.invModal.classList.remove('open');
    this.petModal.classList.remove('open');
    this.playersModal.classList.remove('open');
    this.guideModal.classList.remove('open');
    this.pauseModal.classList.remove('open');
    this.aaModal.classList.remove('open');
    if (force) {
      this.aaLockModal.classList.remove('open');
    }
    this.selectedSwapSlot = null;
    if (this.startScreen.style.display !== 'none') {
      this.activeModal = 'start';
    } else if (this.activeModal !== 'start') {
      this.activeModal = 'none';
    }
  }
}
