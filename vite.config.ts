import { defineConfig, type Plugin } from 'vite';
import { attachMultiplayerServer, getLanUrls } from './server/multiplayerServer.mjs';

function lanMultiplayerPlugin(): Plugin {
  const attach = (httpServer: NonNullable<Parameters<NonNullable<Plugin['configureServer']>>[0]['httpServer']>, middlewares: Parameters<NonNullable<Plugin['configureServer']>>[0]['middlewares']) => {
    attachMultiplayerServer(httpServer, middlewares);
    httpServer.once('listening', () => {
      const addr = httpServer.address();
      const port = addr && typeof addr === 'object' ? addr.port : 5173;
      const lanUrls = getLanUrls(port);
      console.log('\n🌐 局域网多人联机服务已开启（同一 Wi-Fi 设备打开以下地址即可一起玩）：');
      if (lanUrls.length > 0) {
        for (const url of lanUrls) {
          console.log(`   ➜  ${url}`);
        }
      } else {
        console.log(`   ➜  http://localhost:${port}`);
      }
      console.log('');
    });
  };

  return {
    name: 'lan-multiplayer-server',
    configureServer(server) {
      if (!server.httpServer) return;
      attach(server.httpServer, server.middlewares);
    },
    configurePreviewServer(server) {
      if (!server.httpServer) return;
      attach(server.httpServer as Parameters<typeof attach>[0], server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [lanMultiplayerPlugin()],
  server: {
    host: true,
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
  },
});
