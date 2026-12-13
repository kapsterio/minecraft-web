import {
  BlockType,
  ChatMessage,
  GameMode,
  ItemId,
  RemotePlayerData,
  ServerInfo,
  SharedPetData,
  WorldSummary,
} from './types';

const CLIENT_TOKEN_STORAGE_KEY = 'minecraft_mac_client_token_v1';
let memoryFallbackToken: string | null = null;

function generateRandomToken(): string {
  if (typeof crypto !== 'undefined') {
    if (typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '');
    }
    if (typeof crypto.getRandomValues === 'function') {
      const buf = new Uint8Array(16);
      crypto.getRandomValues(buf);
      return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
    }
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`.slice(0, 32);
}

export function getOrCreateClientToken(): string {
  try {
    const existing = localStorage.getItem(CLIENT_TOKEN_STORAGE_KEY);
    if (existing && existing.length >= 16) return existing;
    const token = generateRandomToken();
    localStorage.setItem(CLIENT_TOKEN_STORAGE_KEY, token);
    return token;
  } catch {
    if (!memoryFallbackToken) {
      memoryFallbackToken = generateRandomToken();
    }
    return memoryFallbackToken;
  }
}

export interface WelcomePayload {
  playerId: string;
  clientId?: string | null;
  player: RemotePlayerData;
  worldId: string;
  worldName: string;
  worldCreatorId?: string | null;
  worldCreatorName?: string | null;
  seed: number;
  timeOfDay: number;
  diffs: Record<string, number>;
  players: RemotePlayerData[];
  pets: SharedPetData[];
  serverInfo: ServerInfo;
}

export interface MultiplayerCallbacks {
  onConnected?: () => void;
  onDisconnected?: () => void;
  onWelcome?: (payload: WelcomePayload) => void;
  onPlayerJoin?: (player: RemotePlayerData) => void;
  onPlayerLeave?: (playerId: string, name: string) => void;
  onPlayerState?: (state: Omit<RemotePlayerData, 'name' | 'color'>) => void;
  onPlayerAction?: (playerId: string, action: 'swing') => void;
  onBlockUpdate?: (x: number, y: number, z: number, block: BlockType, playerId: string) => void;
  onChat?: (msg: ChatMessage) => void;
  onPetSync?: (
    payload:
      | { action: 'upsert'; pet: SharedPetData }
      | { action: 'remove'; ownerId: string; petId: string }
  ) => void;
  onPetPositions?: (
    ownerId: string,
    updates: { id: string; x: number; y: number; z: number; yaw: number; sitting: boolean }[]
  ) => void;
  onTimeSync?: (timeOfDay: number) => void;
  onWorldReset?: (seed: number, timeOfDay: number, resetBy: string) => void;
  onError?: (message: string, code?: string) => void;
}

export async function fetchServerInfo(): Promise<ServerInfo | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch('/api/server-info', {
      cache: 'no-store',
      headers: { 'X-Client-Token': getOrCreateClientToken() },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as ServerInfo;
    return data && data.online ? data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function createLanWorld(
  name: string,
  seed?: string,
  creatorName?: string
): Promise<{ world: WorldSummary; serverInfo: ServerInfo }> {
  const res = await fetch('/api/worlds', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Token': getOrCreateClientToken(),
    },
    body: JSON.stringify({ name, seed, creatorName }),
  });
  const data = (await res.json()) as { world?: WorldSummary; serverInfo?: ServerInfo; error?: string };
  if (!res.ok || !data.world || !data.serverInfo) {
    throw new Error(data.error || '创建世界失败');
  }
  return { world: data.world, serverInfo: data.serverInfo };
}

export async function deleteLanWorld(worldId: string): Promise<{ ok: boolean; serverInfo: ServerInfo }> {
  const res = await fetch(`/api/worlds/${encodeURIComponent(worldId)}`, {
    method: 'DELETE',
    headers: { 'X-Client-Token': getOrCreateClientToken() },
  });
  const data = (await res.json()) as { ok?: boolean; serverInfo?: ServerInfo; error?: string };
  if (!res.ok || !data.serverInfo) {
    throw new Error(data.error || '删除世界失败');
  }
  return { ok: Boolean(data.ok), serverInfo: data.serverInfo };
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: MultiplayerCallbacks = {};
  private playerName = '冒险家';
  private playerMode: GameMode = 'survival';
  private worldId = 'default';
  private manualDisconnect = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;

  public connected = false;
  public playerId: string | null = null;
  public clientId: string | null = null;
  public playerColor = '#38bdf8';
  public serverInfo: ServerInfo | null = null;

  private lastStateSentAt = 0;
  private lastSentState: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    mode: GameMode;
    heldItemId: ItemId | null;
    inWater: boolean;
    isFlying: boolean;
  } | null = null;

  public connect(name: string, mode: GameMode, worldId: string, callbacks: MultiplayerCallbacks) {
    this.disconnect();
    this.manualDisconnect = false;
    this.playerName = name.trim().slice(0, 12) || '冒险家';
    this.playerMode = mode;
    this.worldId = worldId || 'default';
    this.callbacks = callbacks;
    this.reconnectAttempt = 0;
    this.openSocket();
  }

  private openSocket() {
    if (this.manualDisconnect) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.addEventListener('open', () => {
        if (this.ws !== ws) return;
        this.connected = true;
        this.reconnectAttempt = 0;
        this.lastSentState = null;
        this.callbacks.onConnected?.();
        this.sendRaw({
          type: 'join',
          name: this.playerName,
          mode: this.playerMode,
          worldId: this.worldId,
          clientToken: getOrCreateClientToken(),
        });
      });

      ws.addEventListener('message', (event) => {
        if (this.ws !== ws || typeof event.data !== 'string') return;
        this.handleMessage(event.data);
      });

      ws.addEventListener('close', () => {
        if (this.ws !== ws) return;
        const wasConnected = this.connected;
        this.ws = null;
        this.connected = false;
        if (wasConnected) {
          this.callbacks.onDisconnected?.();
        }
        if (!this.manualDisconnect) {
          this.scheduleReconnect();
        }
      });

      ws.addEventListener('error', () => {
        // close event handles reconnect cleanly
      });
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.manualDisconnect || this.reconnectTimer !== null) return;
    const delays = [1000, 2000, 4000, 5000];
    const delay = delays[Math.min(this.reconnectAttempt, delays.length - 1)];
    this.reconnectAttempt++;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private handleMessage(raw: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'welcome': {
        const payload = msg as unknown as WelcomePayload;
        this.playerId = payload.playerId;
        this.clientId = payload.clientId ?? payload.serverInfo?.clientId ?? null;
        this.playerColor = payload.player.color;
        this.serverInfo = payload.serverInfo;
        this.callbacks.onWelcome?.(payload);
        break;
      }
      case 'player_join': {
        this.callbacks.onPlayerJoin?.(msg.player as RemotePlayerData);
        break;
      }
      case 'player_leave': {
        this.callbacks.onPlayerLeave?.(String(msg.playerId || ''), String(msg.name || '玩家'));
        break;
      }
      case 'player_state': {
        this.callbacks.onPlayerState?.({
          id: String(msg.playerId || ''),
          x: Number(msg.x),
          y: Number(msg.y),
          z: Number(msg.z),
          yaw: Number(msg.yaw),
          pitch: Number(msg.pitch),
          mode: msg.mode === 'creative' ? 'creative' : 'survival',
          heldItemId: (msg.heldItemId as ItemId | null) ?? null,
          inWater: Boolean(msg.inWater),
          isFlying: Boolean(msg.isFlying),
        });
        break;
      }
      case 'player_action': {
        if (msg.action === 'swing') {
          this.callbacks.onPlayerAction?.(String(msg.playerId || ''), 'swing');
        }
        break;
      }
      case 'block_update': {
        this.callbacks.onBlockUpdate?.(
          Number(msg.x),
          Number(msg.y),
          Number(msg.z),
          Number(msg.block) as BlockType,
          String(msg.playerId || '')
        );
        break;
      }
      case 'chat': {
        this.callbacks.onChat?.({
          playerId: String(msg.playerId || ''),
          name: String(msg.name || ''),
          color: String(msg.color || '#38bdf8'),
          text: String(msg.text || ''),
          ts: Number(msg.ts) || Date.now(),
        });
        break;
      }
      case 'pet_sync': {
        if (msg.action === 'upsert') {
          this.callbacks.onPetSync?.({ action: 'upsert', pet: msg.pet as SharedPetData });
        } else if (msg.action === 'remove') {
          this.callbacks.onPetSync?.({
            action: 'remove',
            ownerId: String(msg.ownerId || ''),
            petId: String(msg.petId || ''),
          });
        }
        break;
      }
      case 'pet_positions': {
        this.callbacks.onPetPositions?.(
          String(msg.ownerId || ''),
          (msg.updates as { id: string; x: number; y: number; z: number; yaw: number; sitting: boolean }[]) || []
        );
        break;
      }
      case 'time_sync': {
        this.callbacks.onTimeSync?.(Number(msg.timeOfDay));
        break;
      }
      case 'world_reset': {
        this.callbacks.onWorldReset?.(
          Number(msg.seed),
          Number(msg.timeOfDay),
          String(msg.resetBy || '玩家')
        );
        break;
      }
      case 'error': {
        this.callbacks.onError?.(
          String(msg.message || '操作失败'),
          typeof msg.code === 'string' ? msg.code : undefined
        );
        break;
      }
    }
  }

  private sendRaw(payload: unknown) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(payload));
    } catch {
      // ignore closed socket error
    }
  }

  public sendPlayerState(state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    mode: GameMode;
    heldItemId: ItemId | null;
    inWater: boolean;
    isFlying: boolean;
  }) {
    if (!this.connected || !this.playerId) return;
    this.playerMode = state.mode;
    const now = performance.now();
    if (now - this.lastStateSentAt < 55) return;

    const prev = this.lastSentState;
    const changed =
      !prev ||
      Math.abs(prev.x - state.x) > 0.015 ||
      Math.abs(prev.y - state.y) > 0.015 ||
      Math.abs(prev.z - state.z) > 0.015 ||
      Math.abs(prev.yaw - state.yaw) > 0.02 ||
      Math.abs(prev.pitch - state.pitch) > 0.02 ||
      prev.mode !== state.mode ||
      prev.heldItemId !== state.heldItemId ||
      prev.inWater !== state.inWater ||
      prev.isFlying !== state.isFlying;

    if (!changed && now - this.lastStateSentAt < 1000) return;

    this.lastStateSentAt = now;
    this.lastSentState = { ...state };
    this.sendRaw({
      type: 'player_state',
      x: Math.round(state.x * 1000) / 1000,
      y: Math.round(state.y * 1000) / 1000,
      z: Math.round(state.z * 1000) / 1000,
      yaw: Math.round(state.yaw * 1000) / 1000,
      pitch: Math.round(state.pitch * 1000) / 1000,
      mode: state.mode,
      heldItemId: state.heldItemId,
      inWater: state.inWater,
      isFlying: state.isFlying,
    });
  }

  public sendPlayerAction(action: 'swing') {
    if (!this.connected) return;
    this.sendRaw({ type: 'player_action', action });
  }

  public sendBlockUpdate(x: number, y: number, z: number, block: BlockType) {
    if (!this.connected) return;
    this.sendRaw({ type: 'block_update', x, y, z, block });
  }

  public sendChat(text: string) {
    if (!this.connected) return;
    this.sendRaw({ type: 'chat', text });
  }

  public sendPetUpsert(pet: SharedPetData) {
    if (!this.connected) return;
    this.sendRaw({ type: 'pet_sync', action: 'upsert', pet });
  }

  public sendPetRemove(petId: string) {
    if (!this.connected) return;
    this.sendRaw({ type: 'pet_sync', action: 'remove', petId });
  }

  public sendPetPositions(
    updates: { id: string; x: number; y: number; z: number; yaw: number; sitting: boolean }[]
  ) {
    if (!this.connected || updates.length === 0) return;
    this.sendRaw({ type: 'pet_positions', updates });
  }

  public sendWorldReset() {
    if (!this.connected) return;
    this.sendRaw({ type: 'world_reset' });
  }

  public disconnect() {
    this.manualDisconnect = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.connected = false;
    this.playerId = null;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
