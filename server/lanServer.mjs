import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachMultiplayerServer, getLanUrls } from './multiplayerServer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const lanPort = Number(process.env.PORT) || 5173;
const publicPortRaw = process.env.PUBLIC_PORT;
const publicPort = publicPortRaw === undefined ? 5174 : Number(publicPortRaw);
const SESSION_COOKIE_NAME = 'mc_invite_session';
const SESSION_TTL_SECONDS = Math.max(300, Number(process.env.INVITE_SESSION_TTL_SECONDS) || 7 * 24 * 3600);
const AUTH_MAX_ATTEMPTS = 5;
const AUTH_WINDOW_MS = 10 * 60 * 1000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
};

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('❌ 未找到 dist/index.html，请先运行 npm run build 构建前端资源。');
  process.exit(1);
}

function generateReadableInviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[bytes[i] % alphabet.length];
    if (i === 3) out += '-';
  }
  return out;
}

function loadInviteCodes() {
  const raw = process.env.INVITE_CODES || process.env.INVITE_CODE || '';
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (list.length > 0) {
    return { codes: [...new Set(list)], generated: false };
  }
  return { codes: [generateReadableInviteCode()], generated: true };
}

const { codes: inviteCodes, generated: inviteCodeGenerated } = loadInviteCodes();
const inviteCodeHashes = inviteCodes.map((c) => crypto.createHash('sha256').update(c).digest());
const sessionSigningKey = crypto
  .createHash('sha256')
  .update(`mc-invite-session-v1:${[...inviteCodes].sort().join('\n')}`)
  .digest();

function verifyInviteCode(candidate) {
  if (typeof candidate !== 'string') return false;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 128) return false;
  const candidateHash = crypto.createHash('sha256').update(trimmed).digest();
  let matched = false;
  for (const expected of inviteCodeHashes) {
    if (crypto.timingSafeEqual(candidateHash, expected)) {
      matched = true;
    }
  }
  return matched;
}

function createSessionToken() {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = String(expiresAt);
  const sig = crypto.createHmac('sha256', sessionSigningKey).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d+$/.test(payload) || !/^[a-f0-9]{64}$/.test(sig)) return false;
  const expiresAt = Number(payload);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expectedSig = crypto.createHmac('sha256', sessionSigningKey).update(payload).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expectedSig, 'hex'));
}

function parseCookies(cookieHeader) {
  const map = new Map();
  if (typeof cookieHeader !== 'string' || !cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map.set(k, v);
  }
  return map;
}

function hasValidInviteSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies.get(SESSION_COOKIE_NAME);
  return verifySessionToken(token);
}

function getPublicClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

const authFailures = new Map(); // ip -> { count, resetAt }

function isAuthRateLimited(ip) {
  const now = Date.now();
  const entry = authFailures.get(ip);
  if (!entry) return false;
  if (now >= entry.resetAt) {
    authFailures.delete(ip);
    return false;
  }
  return entry.count >= AUTH_MAX_ATTEMPTS;
}

function recordAuthFailure(ip) {
  const now = Date.now();
  let entry = authFailures.get(ip);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + AUTH_WINDOW_MS };
    authFailures.set(ip, entry);
  }
  entry.count += 1;
}

function clearAuthFailure(ip) {
  authFailures.delete(ip);
}

function readJsonBody(req, maxBytes = 4096) {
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

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

const INVITE_GATE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>邀请码验证 · 我的世界 Mac 萌宠海洋版</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif;
      background: radial-gradient(circle at top, #1e3a5f 0%, #0f172a 68%);
      color: #f8fafc;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: rgba(15, 23, 42, 0.86);
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 18px;
      padding: 28px 24px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
      backdrop-filter: blur(12px);
    }
    .badge {
      display: inline-block;
      font-size: 12px;
      color: #38bdf8;
      background: rgba(56, 189, 248, 0.12);
      border: 1px solid rgba(56, 189, 248, 0.3);
      border-radius: 999px;
      padding: 4px 10px;
      margin-bottom: 12px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 20px;
      line-height: 1.35;
    }
    p {
      margin: 0 0 20px;
      font-size: 13.5px;
      color: #94a3b8;
      line-height: 1.55;
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    input {
      width: 100%;
      padding: 12px 14px;
      border-radius: 12px;
      border: 1px solid rgba(148, 163, 184, 0.35);
      background: rgba(30, 41, 59, 0.9);
      color: #f8fafc;
      font-size: 16px;
      letter-spacing: 1px;
      outline: none;
    }
    input:focus {
      border-color: #38bdf8;
      box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.2);
    }
    button {
      padding: 12px 16px;
      border: none;
      border-radius: 12px;
      background: linear-gradient(135deg, #22c55e, #16a34a);
      color: #fff;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .err {
      min-height: 20px;
      font-size: 13px;
      color: #fb7185;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">🔐 公网联机验证</div>
    <h1>我的世界 · 萌宠海洋版</h1>
    <p>请输入房主分享的邀请码后进入游戏。验证通过后 7 天内免重复输入。</p>
    <form id="invite-form" autocomplete="off">
      <input id="code-input" type="password" placeholder="请输入邀请码" required autofocus />
      <button id="submit-btn" type="submit">进入游戏</button>
      <div id="err-msg" class="err"></div>
    </form>
  </div>
  <script>
    const form = document.getElementById('invite-form');
    const input = document.getElementById('code-input');
    const btn = document.getElementById('submit-btn');
    const errEl = document.getElementById('err-msg');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errEl.textContent = '';
      btn.disabled = true;
      try {
        const res = await fetch('/api/auth/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: input.value.trim() }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          errEl.textContent = data.error || '邀请码不正确，请重试';
          input.select();
          return;
        }
        window.location.reload();
      } catch {
        errEl.textContent = '网络连接失败，请稍后重试';
      } finally {
        btn.disabled = false;
      }
    });
  </script>
</body>
</html>`;

function serveStaticFile(req, res) {
  let pathname = '/';
  try {
    pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
  } catch {
    res.writeHead(400, SECURITY_HEADERS);
    res.end('Bad Request');
    return;
  }

  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.resolve(distDir, relPath);

  if (filePath !== distDir && !filePath.startsWith(distDir + path.sep)) {
    res.writeHead(403, SECURITY_HEADERS);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distDir, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, SECURITY_HEADERS);
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': contentType,
    });
    res.end(data);
  });
}

let mpServer = null;

// 1. 直连服务器（免邀请码）
const lanServer = http.createServer((req, res) => {
  if (
    mpServer &&
    mpServer.handleApiRequest(req, res, {
      isPublic: false,
      clientIp: req.socket?.remoteAddress || 'unknown',
    })
  ) {
    return;
  }
  serveStaticFile(req, res);
});

mpServer = attachMultiplayerServer(lanServer, null, {
  port: lanPort,
  isPublic: false,
});

// 2. 公网入口服务器（仅监听 127.0.0.1，专供 Tailscale Funnel 转发，强制邀请码校验）
let publicServer = null;
if (Number.isInteger(publicPort) && publicPort > 0 && publicPort !== lanPort) {
  publicServer = http.createServer((req, res) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      res.writeHead(400, SECURITY_HEADERS);
      res.end('Bad Request');
      return;
    }

    const clientIp = getPublicClientIp(req);

    if (req.method === 'POST' && pathname === '/api/auth/verify') {
      if (isAuthRateLimited(clientIp)) {
        sendJson(res, 429, { error: '尝试次数过多，请 10 分钟后再试' });
        return;
      }
      readJsonBody(req)
        .then((body) => {
          if (!verifyInviteCode(body?.code)) {
            recordAuthFailure(clientIp);
            sendJson(res, 401, { error: '邀请码不正确' });
            return;
          }
          clearAuthFailure(clientIp);
          const token = createSessionToken();
          const isHttps = req.headers['x-forwarded-proto'] === 'https';
          const cookieParts = [
            `${SESSION_COOKIE_NAME}=${token}`,
            'HttpOnly',
            'Path=/',
            'SameSite=Lax',
            `Max-Age=${SESSION_TTL_SECONDS}`,
          ];
          if (isHttps) cookieParts.push('Secure');
          sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookieParts.join('; ') });
        })
        .catch(() => {
          sendJson(res, 400, { error: '请求格式不正确' });
        });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      sendJson(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0` }
      );
      return;
    }

    if (!hasValidInviteSession(req)) {
      const ext = path.extname(pathname).toLowerCase();
      if (pathname.startsWith('/api/') || pathname === '/ws' || (ext && ext !== '.html')) {
        sendJson(res, 401, { error: '需要输入邀请码后才能访问' });
        return;
      }
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(INVITE_GATE_HTML);
      return;
    }

    if (
      mpServer &&
      mpServer.handleApiRequest(req, res, {
        isPublic: true,
        clientIp,
      })
    ) {
      return;
    }
    serveStaticFile(req, res);
  });

  mpServer.attachUpgrade(publicServer, {
    isPublic: true,
    getClientIp: getPublicClientIp,
    verifyUpgrade(req) {
      if (!hasValidInviteSession(req)) {
        return { allowed: false, status: 401, statusText: 'Unauthorized' };
      }
      return { allowed: true };
    },
  });
}

lanServer.listen(lanPort, '0.0.0.0', () => {
  const lanUrls = getLanUrls(lanPort);
  console.log('');
  console.log('🎮 《我的世界 · Mac 萌宠海洋版》联机服务器已启动！');
  console.log(`   [直连免密入口] 本机访问: http://localhost:${lanPort}`);
  if (lanUrls.length > 0) {
    for (const url of lanUrls) {
      console.log(`   [直连免密入口] 内网访问: ${url}`);
    }
  } else {
    console.log('   [直连免密入口] 请查看本机 IP 并访问对应端口');
  }
  if (publicServer) {
    console.log(`   [公网邀请码入口] 仅监听本机 127.0.0.1:${publicPort}（请使用: tailscale funnel ${publicPort}）`);
    console.log(
      `   [当前邀请码] ${inviteCodes.join(' / ')}${inviteCodeGenerated ? '（本次随机生成，可用 INVITE_CODE=自定义码 固定）' : ''}`
    );
  }
  console.log('   共享世界存档目录: .lan-worlds/ (支持多世界 · 仅创建者可删除/重置)');
  console.log('');
});

if (publicServer) {
  publicServer.listen(publicPort, '127.0.0.1');
}

function shutdown() {
  mpServer?.close();
  publicServer?.close();
  lanServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
