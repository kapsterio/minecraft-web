import crypto from 'node:crypto';

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD_BYTES = 64 * 1024; // 64 KB safety limit
const MAX_BUFFER_BYTES = 128 * 1024; // 128 KB pending frame buffer cap
const DEFAULT_MAX_CONNECTIONS = 40;
const DEFAULT_MAX_CONNECTIONS_PER_IP = 6;

function rejectUpgrade(socket, statusCode, statusText) {
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
  );
  socket.destroy();
}

function isOriginAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host.toLowerCase() === String(host).toLowerCase();
  } catch {
    return false;
  }
}

function encodeFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

/**
 * Create a lightweight zero-dependency RFC 6455 WebSocket server suitable
 * for attaching to Vite's HTTP server or a standalone Node HTTP server.
 */
export function createWebSocketServer({
  path = '/ws',
  onConnection,
  maxConnections = DEFAULT_MAX_CONNECTIONS,
  maxConnectionsPerIp = DEFAULT_MAX_CONNECTIONS_PER_IP,
  checkOrigin = true,
  verifyUpgrade = null,
  getClientIp = null,
}) {
  const clients = new Set();
  const ipCounts = new Map();

  const resolveIp = (req) => {
    if (typeof getClientIp === 'function') {
      return getClientIp(req) || 'unknown';
    }
    return req.socket?.remoteAddress || 'unknown';
  };

  const heartbeatTimer = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        client.terminate();
        continue;
      }
      client.alive = false;
      client.ping();
    }
  }, 25000);
  heartbeatTimer.unref?.();

  function handleUpgrade(req, socket, head, upgradeMeta = {}) {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      return;
    }
    if (pathname !== path) return;

    const protocol = req.headers['sec-websocket-protocol'];
    if (protocol === 'vite-hmr' || protocol === 'vite-ping') {
      return;
    }

    if (checkOrigin && !isOriginAllowed(req)) {
      rejectUpgrade(socket, 403, 'Forbidden');
      return;
    }

    if (typeof verifyUpgrade === 'function') {
      const verdict = verifyUpgrade(req, upgradeMeta);
      if (verdict && verdict.allowed === false) {
        rejectUpgrade(socket, verdict.status || 401, verdict.statusText || 'Unauthorized');
        return;
      }
    }

    const clientIp = upgradeMeta.clientIp || resolveIp(req);
    if (clients.size >= maxConnections) {
      rejectUpgrade(socket, 503, 'Service Unavailable');
      return;
    }
    const currentIpCount = ipCounts.get(clientIp) || 0;
    if (currentIpCount >= maxConnectionsPerIp) {
      rejectUpgrade(socket, 429, 'Too Many Requests');
      return;
    }

    const wsKey = req.headers['sec-websocket-key'];
    if (!wsKey || typeof wsKey !== 'string') {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(wsKey + WS_MAGIC_GUID)
      .digest('base64');

    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n');

    socket.setNoDelay(true);
    socket.write(responseHeaders);

    let buffer = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
    let closed = false;
    let fragOpcode = null;
    let fragChunks = [];
    let fragBytes = 0;

    const messageHandlers = [];
    const closeHandlers = [];

    const client = {
      alive: true,
      ip: clientIp,
      isPublic: Boolean(upgradeMeta.isPublic),
      get readyState() {
        return closed || socket.destroyed ? 3 : 1;
      },
      send(text) {
        if (closed || socket.destroyed || !socket.writable) return false;
        try {
          const payload = Buffer.from(String(text), 'utf8');
          socket.write(encodeFrame(0x1, payload));
          return true;
        } catch {
          return false;
        }
      },
      ping() {
        if (closed || socket.destroyed || !socket.writable) return;
        try {
          socket.write(Buffer.from([0x89, 0x00]));
        } catch {
          // ignore write errors on closing sockets
        }
      },
      close(code = 1000) {
        if (closed) return;
        closed = true;
        if (!socket.destroyed && socket.writable) {
          try {
            const payload = Buffer.allocUnsafe(2);
            payload.writeUInt16BE(code, 0);
            socket.write(encodeFrame(0x8, payload));
          } catch {
            // ignore
          }
          socket.end();
        }
      },
      terminate() {
        closed = true;
        if (!socket.destroyed) {
          socket.destroy();
        }
      },
      onMessage(fn) {
        messageHandlers.push(fn);
      },
      onClose(fn) {
        closeHandlers.push(fn);
      },
    };

    const cleanup = () => {
      if (!clients.has(client)) return;
      closed = true;
      clients.delete(client);
      const count = (ipCounts.get(clientIp) || 1) - 1;
      if (count <= 0) {
        ipCounts.delete(clientIp);
      } else {
        ipCounts.set(clientIp, count);
      }
      buffer = Buffer.alloc(0);
      fragChunks = [];
      for (const fn of closeHandlers) {
        try {
          fn();
        } catch {
          // ignore handler errors
        }
      }
    };

    const sendPong = (payload) => {
      if (closed || socket.destroyed || !socket.writable) return;
      try {
        socket.write(encodeFrame(0xA, payload));
      } catch {
        // ignore
      }
    };

    const dispatchText = (payload) => {
      const text = payload.toString('utf8');
      for (const fn of messageHandlers) {
        try {
          fn(text);
        } catch {
          // keep socket alive if a message handler throws
        }
      }
    };

    const processFrames = () => {
      while (buffer.length >= 2) {
        const b0 = buffer[0];
        const b1 = buffer[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (buffer.length < 4) return;
          payloadLen = buffer.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (buffer.length < 10) return;
          const bigLen = buffer.readBigUInt64BE(2);
          if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
            client.close(1009);
            return;
          }
          payloadLen = Number(bigLen);
          offset = 10;
        }

        if (payloadLen > MAX_PAYLOAD_BYTES) {
          client.close(1009);
          return;
        }

        const maskLen = masked ? 4 : 0;
        const totalLen = offset + maskLen + payloadLen;
        if (buffer.length < totalLen) return;

        let payload = buffer.subarray(offset + maskLen, totalLen);
        if (masked) {
          const maskKey = buffer.subarray(offset, offset + 4);
          const unmasked = Buffer.allocUnsafe(payloadLen);
          for (let i = 0; i < payloadLen; i++) {
            unmasked[i] = payload[i] ^ maskKey[i & 3];
          }
          payload = unmasked;
        }

        buffer = buffer.subarray(totalLen);
        client.alive = true;

        if (opcode === 0x8) {
          client.close(1000);
          return;
        }
        if (opcode === 0x9) {
          sendPong(payload);
          continue;
        }
        if (opcode === 0xA) {
          continue;
        }

        if (opcode === 0x1 || opcode === 0x2) {
          if (fin) {
            if (opcode === 0x1) dispatchText(payload);
          } else {
            fragOpcode = opcode;
            fragChunks = [payload];
            fragBytes = payload.length;
          }
        } else if (opcode === 0x0 && fragOpcode !== null) {
          fragBytes += payload.length;
          if (fragBytes > MAX_PAYLOAD_BYTES) {
            client.close(1009);
            return;
          }
          fragChunks.push(payload);
          if (fin) {
            const full = Buffer.concat(fragChunks);
            const completedOpcode = fragOpcode;
            fragOpcode = null;
            fragChunks = [];
            fragBytes = 0;
            if (completedOpcode === 0x1) dispatchText(full);
          }
        }
      }
    };

    clients.add(client);
    ipCounts.set(clientIp, currentIpCount + 1);

    socket.on('data', (chunk) => {
      if (closed) return;
      if (buffer.length + chunk.length > MAX_BUFFER_BYTES) {
        client.close(1009);
        client.terminate();
        return;
      }
      buffer = buffer.length > 0 ? Buffer.concat([buffer, chunk]) : chunk;
      processFrames();
    });

    socket.on('close', cleanup);
    socket.on('end', cleanup);
    socket.on('error', () => {
      cleanup();
    });

    onConnection?.(client, req);

    if (buffer.length > 0) {
      processFrames();
    }
  }

  return {
    handleUpgrade,
    clients,
    close() {
      clearInterval(heartbeatTimer);
      for (const client of Array.from(clients)) {
        client.close(1001);
      }
      clients.clear();
    },
  };
}
