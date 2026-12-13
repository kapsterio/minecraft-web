#!/bin/bash
cd "$(dirname "$0")"
echo "🎮 正在启动《我的世界 · Mac 萌宠海洋版》..."
echo "🌐 已开启多人联机服务，可在本机或其他设备浏览器打开对应地址一起玩！"
(sleep 2 && open "http://localhost:5173") &
npm run dev
