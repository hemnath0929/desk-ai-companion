# AI Desktop Companion

A lightweight, production-quality **Windows desktop companion** powered by your actual uploaded **3D Minecraft Axolotl** (`glTF 2.0`, Blockbench export) with transparent always-on-top rendering, procedural animations, battery-driven moods, manual screen intelligence, persistent SQLite memory, and encrypted AI credentials.

---

## Features

- **Real 3D Axolotl Companion (`axolotl.gltf`)**
  - Fully transparent, frameless, always-on-top floating window (stays visible above Chrome, VS Code, Blender, etc.).
  - Pixel-accurate click-through via Three.js raycasting + OS-level cursor polling — clicks pass through empty space straight to your desktop.
  - **Controls:**
    - **1 Left Click:** Cycles **5 cute emote animations** (`CLICK_REACTION`, `EMOTE_SPIN`, `EMOTE_WAVE`, `EMOTE_FLIP`, `EMOTE_BOOP`) with pixel particle bursts.
    - **1 Left Click + Drag:** Moves/repositions the pet anywhere (clamped to display bounds and saved across restarts).
    - **Double-Click & Hold + Drag:** Smoothly rotates the 3D Axolotl horizontally (starts at a **45°** angle and saves your custom angle).
    - **1 Right Click:** Opens/toggles the compact **Floating Home Menu**.
  - Crisp `64×64` nearest-neighbor pixel-art rendering with **5 switchable skins** extracted from your uploaded zip (`Lucy`, `Blue`, `Cyan`, `Gold`, `Wild`).
  - Stationary position + **full-screen 3D head-look** cursor tracking by default (also supports `Full Mouse Follow` and `Completely Stationary`).
  - Subtle pixel-art mood particles (hearts, sparkles, Zzz, tears, charging bolts, confetti).

- **Procedural Animation State Machine (16 States)**
  - Mood & activity states: `IDLE`, `SLEEPING`, `HAPPY`, `THINKING`, `SAD`, `MILD_SAD`, `VERY_SAD`, `TALKING`, `CURIOUS`, `CHARGING`, `CELEBRATION`.
  - Left-click emotes: `CLICK_REACTION`, `EMOTE_SPIN`, `EMOTE_WAVE`, `EMOTE_FLIP`, `EMOTE_BOOP`.
  - Drives the real hierarchical pivot nodes (`bodyb`, `head`, `bone`/`bone2`/`bone3` gills, `tail`, `tail2`, `leg0`–`leg3`).

- **Compact Floating Home Menu (Right-Click)**
  - Header with skin dot, companion name, active mood, **real CPU temperature (`°C`) pill**, and **Battery (`%`) pill**.
  - Quick Chat bar + **2×2 Live Status Bento Grid** (`Local Time`, `Battery`, `CPU`, `Memory` with live progress bars).
  - **`Settings`** + **1-Click Screenshot (`Shot`)** button (saves PNG to `Pictures\AI Desktop Companion\` and copies to Windows Clipboard) + quick feature icons (`Chat`, `Screen Analysis`, `Memory`, `Desktop Status`).
  - Toggle bar: `Always On`, `Focus`, `Hide`, `Panic Hide`, plus `Close Menu` & `Quit App`.

- **Battery-Based Emotional System** (with ±2% hysteresis)
  - `90–100%` → **HAPPY** (triggers `CELEBRATION` upon reaching 100%)
  - `60–89%` → **NEUTRAL (`IDLE`)**
  - `40–59%` → **MILD_SAD**
  - `20–39%` → **SAD**
  - `0–19%` → **VERY_SAD / SLEEPY**
  - Plugged in / charging → **CHARGING** animation & bolt particles
  - Low (`<20%`) and critical (`<10%`) battery warnings (throttled to prevent spam)
  - Temporary activity states (`THINKING`, `TALKING`, `CURIOUS`, `CLICK_REACTION`, etc.) layer cleanly over the base battery mood.

- **Screen Intelligence (Privacy-First)**
  - **Entire Screen** capture mode & **Selected Screen Area** rectangular crop overlay (`Ctrl+Shift+S`).
  - Manual trigger only — never captures or uploads screenshots in the background.
  - Preview + explicit confirmation before sending to the vision model.
  - Visible capture indicator badge while capturing.
  - Screenshots live in memory only and are **never auto-saved to disk or SQLite**.

- **AI Brain (Secure & Multi-Provider)**
  - Default provider: **Google Gemini** (also supports OpenAI, Anthropic Claude, and any OpenAI-compatible/local endpoint such as Ollama).
  - Live model fetcher (`Fetch Models`) + `Test Connection` inside Settings.
  - Real SSE streaming responses, stop/abort button, retry on error, markdown + code copy buttons.
  - Optional separate model for Screen Analysis vs normal chat.
  - Friendly & cute personality that **auto-matches English / Tanglish**.
  - **Windows DPAPI encryption** via Electron `safeStorage` — API keys are never stored in plaintext, never hardcoded, never logged, and never exposed to the renderer process.
  - Offline features (3D character, animations, battery moods, status monitor, memory viewer) work fully **without an API key**.

- **Persistent SQLite Memory & Desktop Awareness**
  - Real SQLite database (`sql.js` WebAssembly) stored in `%APPDATA%/ai-desktop-companion/companion.sqlite`.
  - Manage conversations, memories (`preference`, `project`, `fact`, `context`), search, edit, delete individually, or clear all.
  - Live real system monitoring: Local time/date, Battery % & charging status, CPU % (with sparkline), RAM usage & available GB, uptime, OS details.

- **Shortcuts & Windows Integration**
  - `Ctrl+Shift+H` — Emergency Hide / Show
  - `Ctrl+Shift+C` — Quick Chat
  - `Ctrl+Shift+S` — Region Screen Capture
  - System Tray icon for quick access, restoration, Focus Mode, Always On Display, and position reset.
  - Optional Windows Startup Auto-Launch (OFF by default; toggle in Settings).
  - Sound effects (muted by default; toggle in Settings).

---

## Setup & Entering Your API Key

1. Launch **AI Desktop Companion** (`AI-Desktop-Companion-Portable-1.0.0.exe` or via `npm start`).
2. **Right-click** the floating **Axolotl** → **Settings** (or right-click the **System Tray `^`** icon → **Settings**).
3. Under **AI Provider & Secure API Key**:
   - Confirm provider is **Google Gemini** (default).
   - Paste your API key into the masked password box and click **Save Key**. It is immediately encrypted with **Windows DPAPI**.
   - Click **Fetch Models** to load active vision-capable Gemini models (default: `gemini-flash-latest`).
   - Click **Test Connection** to verify live streaming works.

> **Security Note:** Never paste your API key into source files, `.env` files committed to Git, or chats.

---

## Development & Build Commands

```bash
# Install dependencies
npm install

# Run in development mode (Vite HMR + Electron)
npm run dev

# Type-check both renderer & Electron main process
npm run typecheck

# Production build (renderer + compiled Electron JS)
npm run build

# Launch built production app locally
npm start

# Package Windows Portable .exe and NSIS Installer (outputs to ./release/)
npm run dist
```

---

## Architecture Overview

```text
├── electron/
│   ├── main/
│   │   ├── index.ts          # App lifecycle, IPC, shortcuts, tray, proactive check-ins
│   │   ├── windows.ts        # Transparent companion, menu, panel & capture overlay windows
│   │   ├── database.ts       # Real SQLite (sql.js) persistence & memory relevance retrieval
│   │   ├── credentials.ts    # Windows DPAPI encrypted credential vault (safeStorage)
│   │   ├── batteryMood.ts    # Battery-based emotional state machine (±2% hysteresis)
│   │   ├── systemMonitor.ts  # Real CPU delta, RAM & Win32_Battery monitoring
│   │   ├── screenCapture.ts  # Explicit manual full-screen & region crop capture
│   │   ├── aiService.ts      # Gemini / OpenAI / Anthropic / Custom SSE + vision adapters
│   │   ├── personality.ts    # Cute/friendly prompt builder + auto-match Tanglish/English
│   │   └── tray.ts           # Windows System Tray integration
│   └── preload/
│       └── index.ts          # Strict contextBridge IPC API
├── public/
│   ├── models/
│   │   ├── axolotl.gltf      # Uploaded 3D character model (Blockbench glTF 2.0)
│   │   └── skins/            # 5 texture variants (lucy, blue, cyan, gold, wild)
│   └── tray.png              # 32x32 pixel-art Axolotl tray icon
├── src/
│   ├── companion/            # Three.js renderer, procedural 12-state rig controller, particles, SFX
│   ├── menu/                 # Compact Floating Home Menu popover
│   ├── panel/                # Chat, Screen Analysis, Desktop Status, Memory & Settings UI
│   ├── capture/              # Fullscreen crosshair rectangular selection overlay
│   ├── shared/               # Shared types & constants
│   └── styles/app.css        # Minimal monochrome dark design system
├── build/                    # icon.png & multi-size icon.ico
└── model/                    # Original untouched uploaded model & textures
```

---

## Notes & Known Behaviour

- **Windows Startup Auto-Launch** applies when running the packaged executable (`.exe` / installer).
- **No Voice Mode:** Built as lightweight text-chat-only per configuration.
- **No Embedded Model Animations:** Your uploaded `axolotl.gltf` has zero embedded clips or morph targets, so all 12 states are driven procedurally on its hierarchical pivot nodes plus pixel-art mood particles.
