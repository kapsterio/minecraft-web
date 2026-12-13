import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWebSocketServer } from './wsServer.mjs';

export const WORLD_SEED = 202612;
const DEFAULT_WORLD_ID = 'default';
const DEFAULT_WORLD_NAME = '主世界';
const MAX_WORLDS = 24;
const WORLD_HEIGHT = 64;
const MAX_BLOCK_ID = 28;
const BEDROCK_BLOCK_ID = 19;
const MAX_WORLD_COORD = 2048;
const MAX_DIFFS_PER_WORLD = 100000;
const MAX_PETS_PER_PLAYER = 12;
const PET_SPECIES = new Set(['dog', 'cat', 'fox', 'rabbit']);
const WORLD_ID_RE = /^[a-zA-Z0-9_-]{1,36}$/;
const CREATOR_ID_RE = /^[a-f0-9]{16}$/;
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

function sanitizeWorldName(raw, fallbackName) {
  if (typeof raw !== 'string') return fallbackName;
  const cleaned = raw.replace(/[\r\n\t]/g, ' ').trim().slice(0, 16);
  return cleaned || fallbackName;
}

function sanitizeMode(raw) {
  return raw === 'creative' ? 'creative' : 'survival';
}

function toFinite(val, fallback = 0) {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export function hashClientToken(rawToken) {
  if (typeof rawToken !== 'string') return null;
  const trimmed = rawToken.trim();
  if (trimmed.length < 8 || trimmed.length > 128) return null;
  return crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 16);
}

function getHeaderString(req, name) {
  const val = req?.headers?.[name.toLowerCase()];
  if (Array.isArray(val)) return val[0] || '';
  return typeof val === 'string' ? val : '';
}

function checkRateBucket(buckets, key, maxCount, windowMs) {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count <= maxCount;
}

function parseSeed(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.abs(Math.trunc(raw)) % 2147483647 || 1;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return 100000 + Math.floor(Math.random() * 899999);
    }
    if (/^-?\d+$/.test(trimmed)) {
      const parsed = Math.abs(Number.parseInt(trimmed, 10)) % 2147483647;
      return parsed || 1;
    }
    let hash = 2166136261;
    for (let i = 0; i < trimmed.length; i++) {
      hash ^= trimmed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (Math.abs(hash) % 2147483646) + 1;
  }
  return 100000 + Math.floor(Math.random() * 899999);
}

function loadDiffsIntoMap(rawDiffs, targetMap) {
  if (!rawDiffs || typeof rawDiffs !== 'object') return;
  for (const [k, v] of Object.entries(rawDiffs)) {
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
      targetMap.set(`${x},${y},${z}`, bt);
    }
  }
}

function readJsonBody(req, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export function attachMultiplayerServer(httpServer, middlewares, options = {}) {
  const worldsDir = options.worldsDir ?? path.join(process.cwd(), '.lan-worlds');
  const legacySaveFile = options.saveFile ?? path.join(process.cwd(), '.lan-world-save.json');

  const worlds = new Map(); // worldId -> WorldRecord
  const clientWorld = new Map(); // WsClient -> WorldRecord
  const clientRateLimits = new Map(); // WsClient -> Map<bucketName, { count, resetAt }>
  const worldCreateRateLimits = new Map(); // ip -> { count, resetAt }
  let nextPlayerSeq = 1;

  function allowClientAction(client, action, maxCount, windowMs) {
    let map = clientRateLimits.get(client);
    if (!map) {
      map = new Map();
      clientRateLimits.set(client, map);
    }
    return checkRateBucket(map, action, maxCount, windowMs);
  }

  function ensureWorldsDir() {
    if (!fs.existsSync(worldsDir)) {
      fs.mkdirSync(worldsDir, { recursive: true });
    }
  }

  function worldFilePath(worldId) {
    return path.join(worldsDir, `${worldId}.json`);
  }

  function createWorldRecord({
    id,
    name,
    seed,
    timeOfDay = 0.25,
    createdAt,
    updatedAt,
    creatorId = null,
    creatorName = null,
    diffs,
  }) {
    const now = Date.now();
    const validCreatorId = typeof creatorId === 'string' && CREATOR_ID_RE.test(creatorId) ? creatorId : null;
    const validCreatorName =
      validCreatorId && typeof creatorName === 'string' && creatorName.trim()
        ? sanitizeName(creatorName, 1)
        : null;
    const record = {
      id,
      name,
      seed: parseSeed(seed),
      timeOfDay: typeof timeOfDay === 'number' && Number.isFinite(timeOfDay) ? ((timeOfDay % 1) + 1) % 1 : 0.25,
      createdAt: typeof createdAt === 'number' && Number.isFinite(createdAt) ? createdAt : now,
      updatedAt: typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? updatedAt : now,
      creatorId: validCreatorId,
      creatorName: validCreatorName,
      diffs: new Map(),
      players: new Map(), // WsClient -> PlayerRecord
      pets: new Map(), // `${ownerId}:${petId}` -> SharedPetRecord
      dirty: false,
      saveDebounceTimer: null,
      clockCounter: 0,
    };
    loadDiffsIntoMap(diffs, record.diffs);
    return record;
  }

  function saveWorldImmediate(world, force = false) {
    if (world.saveDebounceTimer) {
      clearTimeout(world.saveDebounceTimer);
      world.saveDebounceTimer = null;
    }
    if (!world.dirty && !force) return;
    world.dirty = false;
    world.updatedAt = Date.now();
    try {
      ensureWorldsDir();
      const targetFile = worldFilePath(world.id);
      const payload = JSON.stringify({
        id: world.id,
        name: world.name,
        seed: world.seed,
        timeOfDay: world.timeOfDay,
        createdAt: world.createdAt,
        updatedAt: world.updatedAt,
        creatorId: world.creatorId,
        creatorName: world.creatorName,
        diffs: Object.fromEntries(world.diffs),
      });
      const tmpFile = `${targetFile}.tmp`;
      fs.writeFileSync(tmpFile, payload, 'utf8');
      fs.renameSync(tmpFile, targetFile);
    } catch {
      world.dirty = true;
    }
  }

  function scheduleSave(world) {
    world.dirty = true;
    if (world.saveDebounceTimer) clearTimeout(world.saveDebounceTimer);
    world.saveDebounceTimer = setTimeout(() => {
      world.saveDebounceTimer = null;
      saveWorldImmediate(world);
    }, 1500);
    world.saveDebounceTimer.unref?.();
  }

  function loadWorldsFromDisk() {
    ensureWorldsDir();
    try {
      const files = fs.readdirSync(worldsDir).filter((f) => f.endsWith('.json'));
      for (const file of files) {
        const idFromFile = file.slice(0, -5);
        if (!WORLD_ID_RE.test(idFromFile)) continue;
        try {
          const raw = fs.readFileSync(path.join(worldsDir, file), 'utf8');
          const parsed = JSON.parse(raw);
          const id = typeof parsed.id === 'string' && WORLD_ID_RE.test(parsed.id) ? parsed.id : idFromFile;
          const name = sanitizeWorldName(parsed.name, id === DEFAULT_WORLD_ID ? DEFAULT_WORLD_NAME : id);
          const record = createWorldRecord({
            id,
            name,
            seed: typeof parsed.seed === 'number' ? parsed.seed : WORLD_SEED,
            timeOfDay: parsed.timeOfDay,
            createdAt: parsed.createdAt,
            updatedAt: parsed.updatedAt,
            creatorId: parsed.creatorId ?? null,
            creatorName: parsed.creatorName ?? null,
            diffs: parsed.diffs,
          });
          worlds.set(id, record);
        } catch {
          // skip corrupted world file
        }
      }
    } catch {
      // ignore read errors
    }

    if (worlds.size === 0) {
      let migrated = null;
      try {
        if (fs.existsSync(legacySaveFile)) {
          const raw = fs.readFileSync(legacySaveFile, 'utf8');
          const parsed = JSON.parse(raw);
          migrated = createWorldRecord({
            id: DEFAULT_WORLD_ID,
            name: DEFAULT_WORLD_NAME,
            seed: typeof parsed.seed === 'number' ? parsed.seed : WORLD_SEED,
            timeOfDay: parsed.timeOfDay,
            diffs: parsed.diffs,
          });
        }
      } catch {
        migrated = null;
      }

      const defaultWorld =
        migrated ??
        createWorldRecord({
          id: DEFAULT_WORLD_ID,
          name: DEFAULT_WORLD_NAME,
          seed: WORLD_SEED,
          timeOfDay: 0.25,
        });
      worlds.set(defaultWorld.id, defaultWorld);
      saveWorldImmediate(defaultWorld, true);
    }
  }

  loadWorldsFromDisk();

  function getDefaultWorld() {
    return worlds.get(DEFAULT_WORLD_ID) ?? worlds.values().next().value;
  }

  function resolvePort() {
    const addr = httpServer.address?.();
    if (addr && typeof addr === 'object' && typeof addr.port === 'number') {
      return addr.port;
    }
    return Number(options.port) || 5173;
  }

  function summarizeWorld(world) {
    return {
      id: world.id,
      name: world.name,
      seed: world.seed,
      creatorId: world.creatorId,
      creatorName: world.creatorName,
      playerCount: world.players.size,
      players: Array.from(world.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        mode: p.mode,
      })),
      modifiedBlockCount: world.diffs.size,
      createdAt: world.createdAt,
      updatedAt: world.updatedAt,
    };
  }

  function getServerInfo({ isPublic = false, clientId = null } = {}) {
    const port = resolvePort();
    const sortedWorlds = Array.from(worlds.values())
      .sort((a, b) => {
        if (a.id === DEFAULT_WORLD_ID) return -1;
        if (b.id === DEFAULT_WORLD_ID) return 1;
        return a.createdAt - b.createdAt;
      })
      .map(summarizeWorld);

    let totalPlayers = 0;
    for (const w of sortedWorlds) {
      totalPlayers += w.playerCount;
    }

    const defaultWorld = getDefaultWorld();
    return {
      online: true,
      port,
      lanUrls: isPublic ? [] : getLanUrls(port),
      playerCount: totalPlayers,
      defaultWorldId: defaultWorld ? defaultWorld.id : DEFAULT_WORLD_ID,
      clientId,
      worlds: sortedWorlds,
    };
  }

  function publicPlayerView(player) {
    return {
      id: player.id,
      name: player.name,
      color: player.color,
      x: player.x,
      y: player.y,
      z: player.z,
      yaw: player.yaw,
      pitch: player.pitch,
      mode: player.mode,
      heldItemId: player.heldItemId,
      inWater: player.inWater,
      isFlying: player.isFlying,
    };
  }

  function broadcastToWorld(world, payload, excludeClient = null) {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    for (const client of world.players.keys()) {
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

    const currentWorld = clientWorld.get(client);
    const existing = currentWorld?.players.get(client);

    if (msg.type === 'join') {
      if (existing) return;
      const requestedId = typeof msg.worldId === 'string' && WORLD_ID_RE.test(msg.worldId) ? msg.worldId : null;
      const world = (requestedId && worlds.get(requestedId)) || getDefaultWorld();
      if (!world) return;

      const seq = nextPlayerSeq++;
      const clientId = hashClientToken(msg.clientToken);
      const player = {
        id: `p_${seq}`,
        clientId,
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

      const otherPlayers = Array.from(world.players.values()).map(publicPlayerView);
      const selfPublic = publicPlayerView(player);
      world.players.set(client, player);
      clientWorld.set(client, world);

      client.send(
        JSON.stringify({
          type: 'welcome',
          playerId: player.id,
          clientId,
          player: selfPublic,
          worldId: world.id,
          worldName: world.name,
          worldCreatorId: world.creatorId,
          worldCreatorName: world.creatorName,
          seed: world.seed,
          timeOfDay: world.timeOfDay,
          diffs: Object.fromEntries(world.diffs),
          players: otherPlayers,
          pets: Array.from(world.pets.values()),
          serverInfo: getServerInfo({ isPublic: Boolean(client.isPublic), clientId }),
        })
      );

      broadcastToWorld(
        world,
        {
          type: 'player_join',
          player: selfPublic,
        },
        client
      );
      return;
    }

    if (!currentWorld || !existing) return;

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

        broadcastToWorld(
          currentWorld,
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
        if (!allowClientAction(client, 'player_action', 15, 1000)) return;
        if (msg.action === 'swing') {
          broadcastToWorld(
            currentWorld,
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
        if (!allowClientAction(client, 'block_update', 40, 1000)) return;
        const x = Number(msg.x);
        const y = Number(msg.y);
        const z = Number(msg.z);
        const block = Number(msg.block);
        if (
          !Number.isInteger(x) ||
          !Number.isInteger(y) ||
          !Number.isInteger(z) ||
          Math.abs(x) > MAX_WORLD_COORD ||
          Math.abs(z) > MAX_WORLD_COORD ||
          y < 1 ||
          y > WORLD_HEIGHT - 2 ||
          !Number.isInteger(block) ||
          block < 0 ||
          block > MAX_BLOCK_ID ||
          block === BEDROCK_BLOCK_ID
        ) {
          return;
        }
        const key = `${x},${y},${z}`;
        if (!currentWorld.diffs.has(key) && currentWorld.diffs.size >= MAX_DIFFS_PER_WORLD) {
          return;
        }
        currentWorld.diffs.set(key, block);
        scheduleSave(currentWorld);
        broadcastToWorld(
          currentWorld,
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
        if (!allowClientAction(client, 'chat', 5, 5000)) return;
        if (typeof msg.text !== 'string') return;
        const text = msg.text.replace(/[\r\n\t]/g, ' ').trim().slice(0, 120);
        if (!text) return;
        broadcastToWorld(currentWorld, {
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
          if (currentWorld.pets.delete(key)) {
            broadcastToWorld(
              currentWorld,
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
          const petKey = `${existing.id}:${petId}`;
          if (!currentWorld.pets.has(petKey)) {
            let ownedCount = 0;
            for (const p of currentWorld.pets.values()) {
              if (p.ownerId === existing.id) ownedCount++;
            }
            if (ownedCount >= MAX_PETS_PER_PLAYER) return;
          }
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
          currentWorld.pets.set(petKey, pet);
          broadcastToWorld(
            currentWorld,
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
          const stored = currentWorld.pets.get(key);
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
          broadcastToWorld(
            currentWorld,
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
        if (!currentWorld.creatorId || existing.clientId !== currentWorld.creatorId) {
          client.send(
            JSON.stringify({
              type: 'error',
              code: 'NOT_CREATOR',
              message: '只有该世界的创建者才能重置此世界',
            })
          );
          return;
        }
        currentWorld.diffs.clear();
        currentWorld.timeOfDay = 0.25;
        currentWorld.dirty = true;
        saveWorldImmediate(currentWorld, true);
        broadcastToWorld(currentWorld, {
          type: 'world_reset',
          worldId: currentWorld.id,
          seed: currentWorld.seed,
          timeOfDay: currentWorld.timeOfDay,
          resetBy: existing.name,
        });
        break;
      }
    }
  }

  function handleClientDisconnect(client) {
    clientRateLimits.delete(client);
    const world = clientWorld.get(client);
    if (!world) return;
    clientWorld.delete(client);
    const player = world.players.get(client);
    if (!player) return;
    world.players.delete(client);

    for (const [key, pet] of world.pets.entries()) {
      if (pet.ownerId === player.id) {
        world.pets.delete(key);
      }
    }

    broadcastToWorld(world, {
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

  function attachUpgrade(targetHttpServer, { isPublic = false, verifyUpgrade = null, getClientIp = null } = {}) {
    targetHttpServer.on('upgrade', (req, socket, head) => {
      if (typeof verifyUpgrade === 'function') {
        const verdict = verifyUpgrade(req);
        if (verdict && verdict.allowed === false) {
          const status = verdict.status || 401;
          const statusText = verdict.statusText || 'Unauthorized';
          socket.write(`HTTP/1.1 ${status} ${statusText}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
          socket.destroy();
          return;
        }
      }
      const clientIp = typeof getClientIp === 'function' ? getClientIp(req) : req.socket?.remoteAddress || 'unknown';
      wsServer.handleUpgrade(req, socket, head, { isPublic, clientIp });
    });
  }

  attachUpgrade(httpServer, {
    isPublic: Boolean(options.isPublic),
    verifyUpgrade: options.verifyUpgrade ?? null,
    getClientIp: options.getClientIp ?? null,
  });

  function handleApiRequest(req, res, requestMeta = {}) {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      return false;
    }

    const isPublic = Boolean(requestMeta.isPublic);
    const clientIp = requestMeta.clientIp || req.socket?.remoteAddress || 'unknown';
    const requesterId = hashClientToken(getHeaderString(req, 'x-client-token'));

    if (req.method === 'GET' && pathname === '/api/server-info') {
      sendJson(res, 200, getServerInfo({ isPublic, clientId: requesterId }));
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/worlds') {
      if (!checkRateBucket(worldCreateRateLimits, clientIp, 5, 10 * 60 * 1000)) {
        sendJson(res, 429, { error: '创建世界过于频繁，请稍后再试' });
        return true;
      }
      readJsonBody(req)
        .then((body) => {
          if (worlds.size >= MAX_WORLDS) {
            sendJson(res, 400, { error: `最多支持创建 ${MAX_WORLDS} 个共享世界` });
            return;
          }
          const creatorId = requesterId || hashClientToken(body?.clientToken);
          if (!creatorId) {
            sendJson(res, 400, { error: '缺少客户端身份标识，请刷新页面后重试' });
            return;
          }
          const creatorName = sanitizeName(body?.creatorName, 1);
          const name = sanitizeWorldName(body?.name, `世界 ${worlds.size + 1}`);
          const seed = parseSeed(body?.seed);
          const id = `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
          const record = createWorldRecord({
            id,
            name,
            seed,
            timeOfDay: 0.25,
            creatorId,
            creatorName,
          });
          worlds.set(id, record);
          saveWorldImmediate(record, true);
          sendJson(res, 201, {
            world: summarizeWorld(record),
            serverInfo: getServerInfo({ isPublic, clientId: creatorId }),
          });
        })
        .catch(() => {
          sendJson(res, 400, { error: '请求格式不正确' });
        });
      return true;
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/worlds/')) {
      let worldId = '';
      try {
        worldId = decodeURIComponent(pathname.slice('/api/worlds/'.length));
      } catch {
        sendJson(res, 400, { error: '无效的世界 ID' });
        return true;
      }
      if (!WORLD_ID_RE.test(worldId)) {
        sendJson(res, 400, { error: '无效的世界 ID' });
        return true;
      }
      const world = worlds.get(worldId);
      if (!world) {
        sendJson(res, 404, { error: '世界不存在' });
        return true;
      }
      if (!world.creatorId || !requesterId || world.creatorId !== requesterId) {
        sendJson(res, 403, { error: '只有该世界的创建者才能删除此世界' });
        return true;
      }
      if (worlds.size <= 1) {
        sendJson(res, 400, { error: '至少保留一个共享世界' });
        return true;
      }
      if (world.players.size > 0) {
        sendJson(res, 409, { error: '该世界当前有玩家在线，请先离开后再删除' });
        return true;
      }
      if (world.saveDebounceTimer) {
        clearTimeout(world.saveDebounceTimer);
        world.saveDebounceTimer = null;
      }
      worlds.delete(worldId);
      try {
        const fp = worldFilePath(worldId);
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      } catch {
        // ignore unlink errors
      }
      sendJson(res, 200, { ok: true, serverInfo: getServerInfo({ isPublic, clientId: requesterId }) });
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

  const clockTimer = setInterval(() => {
    for (const world of worlds.values()) {
      if (world.players.size === 0) continue;
      world.timeOfDay = (world.timeOfDay + 1 / 360) % 1;
      world.clockCounter++;
      if (world.clockCounter >= 5) {
        world.clockCounter = 0;
        broadcastToWorld(world, { type: 'time_sync', timeOfDay: world.timeOfDay });
      }
    }
  }, 1000);
  clockTimer.unref?.();

  const periodicSaveTimer = setInterval(() => {
    for (const world of worlds.values()) {
      if (world.dirty) {
        saveWorldImmediate(world);
      }
    }
  }, 30000);
  periodicSaveTimer.unref?.();

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(clockTimer);
    clearInterval(periodicSaveTimer);
    for (const world of worlds.values()) {
      if (world.dirty || world.diffs.size > 0) {
        saveWorldImmediate(world);
      }
    }
    wsServer.close();
  }

  httpServer.on('close', close);

  return {
    getServerInfo,
    handleApiRequest,
    attachUpgrade,
    close,
  };
}
