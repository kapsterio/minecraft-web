#!/bin/bash
cd "$(dirname "$0")"
echo "🎮 正在启动《我的世界 · Mac 萌宠海洋版》..."
(sleep 2 && open "http://localhost:5173") &
npm run dev
