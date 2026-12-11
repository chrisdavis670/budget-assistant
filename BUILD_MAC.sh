#!/bin/bash
echo "============================================"
echo " Budget Assistant - Desktop App Builder (Mac)"
echo "============================================"
echo ""

if ! command -v node &> /dev/null; then
  echo "ERROR: Node.js not found."
  echo "Install from https://nodejs.org then re-run."
  exit 1
fi

echo "[1/3] Installing dependencies..."
npm install || { echo "Install failed."; exit 1; }

echo ""
echo "[2/3] Building app..."
npm run build || { echo "Build failed."; exit 1; }

echo ""
echo "[3/3] Packaging .app / .dmg..."
npm run dist:mac || { echo "Packaging failed."; exit 1; }

echo ""
echo "============================================"
echo " SUCCESS! Your app is in the 'release' folder."
echo " Look for 'Budget Assistant.dmg'"
echo "============================================"
