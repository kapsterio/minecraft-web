import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWebSocketServer } from './wsServer.mjs';

export const WORLD_SEED = 202612;
const WORLD_HEIGHT = 64;
const MAX_BLOCK_ID = 28;
const BEDROCK_BLOCK_ID = 19;
const PET_SPECIES = new Set(['dog', 'cat', 'fox', 'rabbit']);
const PLAYER_COLORS = [
  '#38bdf8',
  '#f472b6',
  '#4ade80',
  '#fbbf24',
  '#c084fc',
  '#fb7185',
  '#2dd4bf',
  '#f97316',
];

function isPrivateLanIpv4(ip) {
  if (ip.startsWith('192.168.') || ip.startsWith('10.')) return true;
  if (ip.startsWith('172.')) {
    const second = Number(ip.split('.')[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

export function getLanUrls(port) {
  const interfaces = os.networkInterfaces();
  const privateIps = [];
  const otherIps = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (isPrivateLanIpv4(entry.address)) {
        privateIps.push(entry.address);
      } else {
        otherIps.push(entry.address);
      }
    }
  }

  const ordered = [...new Set([...privateIps, ...otherIps])];
  return ordered.map((ip) => `http://${ip}:${port}`);
}

function sanitizeName(raw, fallbackNum) {
  if (typeof raw !== 'string') return `冒险家${fallbackNum}`;
  const cleaned = raw.replace(/[\r\n\t]/g, ' ').trim().slice(0, 12);
  return cleaned || `冒险家${fallbackNum}`;
}

function sanitizeMode(raw) {
  return raw === 'creative' ? 'creative' : 'survival';
}

function toFinite(val, fallback = 0) {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export function attachMultiplayerServer(httpServer, middlewares, options = {}) {
  const saveFile = options.saveFile ?? path.join(process.cwd(), '.lan-world-save.json');
  const diffs = new Map();
  let timeOfDay = 0.25;
  let nextPlayerSeq = 1;
  let dirty = false;
  let saveDebounceTimer = null;

  const players = new Map(); // WsClient -> PlayerRecord
  const pets = new Map(); // `${ownerId}:${petId}` -> SharedPetRecord

  function resolvePort() {
    const addr = httpServer.address?.();
    if (addr && typeof addr === 'object' && typeof addr.port === 'number') {
      return addr.port;
    }
    return Number(options.port) || 5173;
  }

  function loadWorldFromDisk() {
    try {
      if (!fs.existsSync(saveFile)) return;
      const raw = fs.readFileSync(saveFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (typeof parsed.timeOfDay === 'number' && Number.isFinite(parsed.timeOfDay)) {
        timeOfDay = ((parsed.timeOfDay % 1) + 1) % 1;
      }
      if (parsed.diffs && typeof parsed.diffs === 'object') {
        for (const [k, v] of Object.entries(parsed.diffs)) {
          const parts = k.split(',');
          if (parts.length !== 3) continue;
          const x = Number(parts[0]);
          const y = Number(parts[1]);
          const z = Number(parts[2]);
          const bt = Number(v);
          if (
            Number.isInteger(x) &&
            Number.isInteger(y) &&
            Number.isInteger(z) &&
            y >= 1 &&
            y <= WORLD_HEIGHT - 2 &&
            Number.isInteger(bt) &&
            bt >= 0 &&
            bt <= MAX_BLOCK_ID &&
            bt !== BEDROCK_BLOCK_ID
          ) {
            diffs.set(`${x},${y},${z}`, bt);
          }
        }
      }
    } catch {
      // ignore corrupted save file and start fresh
    }
  }

  function saveWorldImmediate() {
    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }
    if (!dirty) return;
    dirty = false;
    try {
      const payload = JSON.stringify({
        seed: WORLD_SEED,
        timeOfDay,
        diffs: Object.fromEntries(diffs),
      });
      const tmpFile = `${saveFile}.tmp`;
      fs.writeFileSync(tmpFile, payload, 'utf8');
      fs.renameSync(tmpFile, saveFile);
    } catch {
      dirty = true;
    }
  }

  function scheduleSave() {
    dirty = true;
    if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(() => {
      saveDebounceTimer = null;
      saveWorldImmediate();
    }, 1500);
    saveDebounceTimer.unref?.();
  }

  loadWorldFromDisk();

  function getServerInfo() {
    const port = resolvePort();
    return {
      online: true,
      port,
      lanUrls: getLanUrls(port),
      playerCount: players.size,
      players: Array.from(players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        mode: p.mode,
      })),
      seed: WORLD_SEED,
      modifiedBlockCount: diffs.size,
    };
  }

  function broadcast(payload, excludeClient = null) {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    for (const client of players.keys()) {
      if (client !== excludeClient && client.readyState === 1) {
        client.send(text);
      }
    }
  }

  function handleClientMessage(client, rawText) {
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    const existing = players.get(client);

    if (msg.type === 'join') {
      if (existing) return;
      const seq = nextPlayerSeq++;
      const player = {
        id: `p_${seq}`,
        name: sanitizeName(msg.name, seq),
        color: PLAYER_COLORS[(seq - 1) % PLAYER_COLORS.length],
        x: toFinite(msg.x, 0.5),
        y: toFinite(msg.y, 26),
        z: toFinite(msg.z, 0.5),
        yaw: toFinite(msg.yaw, -Math.PI * 0.35),
        pitch: toFinite(msg.pitch, -0.12),
        mode: sanitizeMode(msg.mode),
        heldItemId: typeof msg.heldItemId === 'number' && Number.isFinite(msg.heldItemId) ? msg.heldItemId : null,
        inWater: Boolean(msg.inWater),
        isFlying: Boolean(msg.isFlying),
      };

      const otherPlayers = Array.from(players.values());
      players.set(client, player);

      client.send(
        JSON.stringify({
          type: 'welcome',
          playerId: player.id,
          player,
          seed: WORLD_SEED,
          timeOfDay,
          diffs: Object.fromEntries(diffs),
          players: otherPlayers,
          pets: Array.from(pets.values()),
          serverInfo: getServerInfo(),
        })
      );

      broadcast(
        {
          type: 'player_join',
          player,
        },
        client
      );
      return;
    }

    if (!existing) return;

    switch (msg.type) {
      case 'player_state': {
        existing.x = toFinite(msg.x, existing.x);
        existing.y = toFinite(msg.y, existing.y);
        existing.z = toFinite(msg.z, existing.z);
        existing.yaw = toFinite(msg.yaw, existing.yaw);
        existing.pitch = toFinite(msg.pitch, existing.pitch);
        existing.mode = sanitizeMode(msg.mode ?? existing.mode);
        existing.heldItemId =
          msg.heldItemId === null
            ? null
            : typeof msg.heldItemId === 'number' && Number.isFinite(msg.heldItemId)
              ? msg.heldItemId
              : existing.heldItemId;
        existing.inWater = Boolean(msg.inWater);
        existing.isFlying = Boolean(msg.isFlying);

        broadcast(
          {
            type: 'player_state',
            playerId: existing.id,
            x: existing.x,
            y: existing.y,
            z: existing.z,
            yaw: existing.yaw,
            pitch: existing.pitch,
            mode: existing.mode,
            heldItemId: existing.heldItemId,
            inWater: existing.inWater,
            isFlying: existing.isFlying,
          },
          client
        );
        break;
      }

      case 'player_action': {
        if (msg.action === 'swing') {
          broadcast(
            {
              type: 'player_action',
              playerId: existing.id,
              action: 'swing',
            },
            client
          );
        }
        break;
      }

      case 'block_update': {
        const x = Number(msg.x);
        const y = Number(msg.y);
        const z = Number(msg.z);
        const block = Number(msg.block);
        if (
          !Number.isInteger(x) ||
          !Number.isInteger(y) ||
          !Number.isInteger(z) ||
          y < 1 ||
          y > WORLD_HEIGHT - 2 ||
          !Number.isInteger(block) ||
          block < 0 ||
          block > MAX_BLOCK_ID ||
          block === BEDROCK_BLOCK_ID
        ) {
          return;
        }
        diffs.set(`${x},${y},${z}`, block);
        scheduleSave();
        broadcast(
          {
            type: 'block_update',
            x,
            y,
            z,
            block,
            playerId: existing.id,
          },
          client
        );
        break;
      }

      case 'chat': {
        if (typeof msg.text !== 'string') return;
        const text = msg.text.replace(/[\r\n\t]/g, ' ').trim().slice(0, 120);
        if (!text) return;
        broadcast({
          type: 'chat',
          playerId: existing.id,
          name: existing.name,
          color: existing.color,
          text,
          ts: Date.now(),
        });
        break;
      }

      case 'pet_sync': {
        if (msg.action === 'remove') {
          const petId = typeof msg.petId === 'string' ? msg.petId.slice(0, 48) : '';
          if (!petId) return;
          const key = `${existing.id}:${petId}`;
          if (pets.delete(key)) {
            broadcast(
              {
                type: 'pet_sync',
                action: 'remove',
                ownerId: existing.id,
                petId,
              },
              client
            );
          }
          return;
        }

        if (msg.action === 'upsert' && msg.pet && typeof msg.pet === 'object') {
          const raw = msg.pet;
          const petId = typeof raw.id === 'string' ? raw.id.slice(0, 48) : '';
          if (!petId || !PET_SPECIES.has(raw.species)) return;
          const pet = {
            id: petId,
            species: raw.species,
            name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 12) : '小宠物',
            ownerId: existing.id,
            ownerName: existing.name,
            collarColor: typeof raw.collarColor === 'string' ? raw.collarColor.slice(0, 24) : '#ff4d6d',
            sitting: Boolean(raw.sitting),
            hearts: Math.max(1, Math.min(10, Math.round(toFinite(raw.hearts, 10)))),
            x: toFinite(raw.x, existing.x),
            y: toFinite(raw.y, existing.y),
            z: toFinite(raw.z, existing.z),
            yaw: toFinite(raw.yaw, 0),
          };
          pets.set(`${existing.id}:${pet.id}`, pet);
          broadcast(
            {
              type: 'pet_sync',
              action: 'upsert',
              pet,
            },
            client
          );
        }
        break;
      }

      case 'pet_positions': {
        if (!Array.isArray(msg.updates) || msg.updates.length === 0) return;
        const cleanUpdates = [];
        for (const u of msg.updates.slice(0, 32)) {
          if (!u || typeof u.id !== 'string') continue;
          const key = `${existing.id}:${u.id}`;
          const stored = pets.get(key);
          if (!stored) continue;
          stored.x = toFinite(u.x, stored.x);
          stored.y = toFinite(u.y, stored.y);
          stored.z = toFinite(u.z, stored.z);
          stored.yaw = toFinite(u.yaw, stored.yaw);
          stored.sitting = Boolean(u.sitting);
          cleanUpdates.push({
            id: stored.id,
            x: stored.x,
            y: stored.y,
            z: stored.z,
            yaw: stored.yaw,
            sitting: stored.sitting,
          });
        }
        if (cleanUpdates.length > 0) {
          broadcast(
            {
              type: 'pet_positions',
              ownerId: existing.id,
              updates: cleanUpdates,
            },
            client
          );
        }
        break;
      }

      case 'world_reset': {
        diffs.clear();
        timeOfDay = 0.25;
        dirty = true;
        saveWorldImmediate();
        broadcast({
          type: 'world_reset',
          seed: WORLD_SEED,
          timeOfDay,
          resetBy: existing.name,
        });
        break;
      }
    }
  }

  function handleClientDisconnect(client) {
    const player = players.get(client);
    if (!player) return;
    players.delete(client);

    for (const [key, pet] of pets.entries()) {
      if (pet.ownerId === player.id) {
        pets.delete(key);
      }
    }

    broadcast({
      type: 'player_leave',
      playerId: player.id,
      name: player.name,
    });
  }

  const wsServer = createWebSocketServer({
    path: '/ws',
    onConnection(client) {
      client.onMessage((text) => handleClientMessage(client, text));
      client.onClose(() => handleClientDisconnect(client));
    },
  });

  httpServer.on('upgrade', wsServer.handleUpgrade);

  function handleApiRequest(req, res) {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      return false;
    }
    if (req.method === 'GET' && pathname === '/api/server-info') {
      const body = JSON.stringify(getServerInfo());
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return true;
    }
    return false;
  }

  if (middlewares) {
    middlewares.use((req, res, next) => {
      if (!handleApiRequest(req, res)) {
        next();
      }
    });
  }

  let clockCounter = 0;
  const clockTimer = setInterval(() => {
    if (players.size === 0) return;
    timeOfDay = (timeOfDay + 1 / 360) % 1;
    clockCounter++;
    if (clockCounter >= 5) {
      clockCounter = 0;
      broadcast({ type: 'time_sync', timeOfDay });
    }
  }, 1000);
  clockTimer.unref?.();

  const periodicSaveTimer = setInterval(() => {
    if (dirty) {
      saveWorldImmediate();
    }
  }, 30000);
  periodicSaveTimer.unref?.();

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(clockTimer);
    clearInterval(periodicSaveTimer);
    if (dirty || diffs.size > 0) {
      saveWorldImmediate();
    }
    wsServer.close();
  }

  httpServer.on('close', close);

  return {
    getServerInfo,
    handleApiRequest,
    close,
  };
}
