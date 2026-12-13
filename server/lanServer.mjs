import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachMultiplayerServer, getLanUrls } from './multiplayerServer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const port = Number(process.env.PORT) || 5173;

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

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('❌ 未找到 dist/index.html，请先运行 npm run build 构建前端资源。');
  process.exit(1);
}

let mpServer = null;

const server = http.createServer((req, res) => {
  if (mpServer && mpServer.handleApiRequest(req, res)) {
    return;
  }

  let pathname = '/';
  try {
    pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.resolve(distDir, relPath);

  if (!filePath.startsWith(distDir)) {
    res.writeHead(403);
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
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
});

mpServer = attachMultiplayerServer(server, null, { port });

server.listen(port, '0.0.0.0', () => {
  const lanUrls = getLanUrls(port);
  console.log('');
  console.log('🎮 《我的世界 · Mac 萌宠海洋版》局域网联机服务器已启动！');
  console.log(`   本机访问: http://localhost:${port}`);
  if (lanUrls.length > 0) {
    for (const url of lanUrls) {
      console.log(`   局域网访问: ${url}`);
    }
  } else {
    console.log('   局域网访问: 请查看本机 Wi-Fi IP 并访问对应端口');
  }
  console.log('   共享世界存档目录: .lan-worlds/ (支持多世界)');
  console.log('');
});

function shutdown() {
  mpServer?.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
