#!/bin/bash
cd "$(dirname "$0")"
echo "🎮 正在启动《我的世界 · Mac 萌宠海洋版》..."
echo "🌐 已开启局域网多人联机，其他设备连接同一 Wi-Fi 打开界面显示的局域网地址即可一起玩！"
(sleep 2 && open "http://localhost:5173") &
npm run dev
