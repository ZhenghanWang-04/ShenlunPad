#!/usr/bin/env bash
# 一键打包 Windows 单文件 exe
# 用法: bash scripts/build-exe.sh
set -e
cd "$(dirname "$0")/.."

export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/

echo "== 1/4 构建前端 =="
npx vite build

echo "== 2/4 打包目录 =="
rm -rf release
npx electron-builder --win dir --x64

echo "== 3/4 写入图标与版本信息 =="
RC="$LOCALAPPDATA/electron-builder/Cache/winCodeSign"
RCEDIT=$(find "$RC" -name "rcedit-x64.exe" 2>/dev/null | head -1)
if [ -n "$RCEDIT" ]; then
  "$RCEDIT" release/win-unpacked/ShenlunPad.exe \
    --set-icon build/icon.ico \
    --set-version-string ProductName "申论格纸写作台" \
    --set-version-string FileDescription "申论格纸写作台"
else
  echo "!! 找不到 rcedit，跳过图标"
fi

echo "== 4/4 封装成单文件 =="
npx electron-builder --win portable --prepackaged release/win-unpacked
cp release/ShenlunPad.exe "release/申论格纸写作台.exe"

ls -lh release/*.exe
echo "完成：release/申论格纸写作台.exe"
