# AGENTS.md

Guidance for AI coding agents working in this repository (`minecraft-mac-edition` / 《我的世界 · Mac 萌宠海洋版》).

## Project Overview

A 3D voxel sandbox game inspired by Minecraft, built with **TypeScript + Vite + Three.js (WebGL)** for macOS desktop (keyboard/mouse/trackpad) and LAN-accessible mobile/tablet browsers (multi-touch controls).

### Core Product Invariants (Must Preserve)

1. **Monster-Free Oceans (海里面没有怪物)**
   - Hostile mobs (`zombie` or any future hostile mob) must **never** spawn in `ocean` or `beach` biomes or inside `BlockType.Water`.
   - Hostile mobs must actively avoid entering water/ocean blocks during movement AI.
   - Ocean biomes should only contain peaceful sea life (`fish`, `turtle`, `dolphin`) and scenic blocks (`CoralPink`, `CoralBlue`, `Seagrass`).
2. **Adoptable Pets (领养小宠物)**
   - Wild friendly pets (`dog`, `cat`, `fox`, `rabbit`) spawn near the player's starting area and can be tamed/adopted using `PetTreat` or species-favorite food.
   - Tamed pets wear a collar, support renaming, Sit/Follow toggling, teleport-to-owner via the Pet Panel (`P`), and persist in `localStorage`.
   - Tamed dogs deter nearby nighttime land zombies.
3. **In-Game Help Guide (操作指南)**
   - Keep the full help modal (`H`) and starter kit working so new players (including Mac trackpad and tablet users) can easily discover all controls and mechanics.
4. **Mac Trackpad & Mobile/Tablet Accessibility**
   - Every right-click interaction (place block, feed/adopt pet, eat food, open crafting table) must also work via the **`F` key** (for MacBook trackpads) and via the **touch action button** (for tablets/phones).
   - Touch devices (`body.is-touch`) must never require Pointer Lock (`requestPointerLock`).
5. **Anti-Addiction & Parental Eye-Care Guardian (防沉迷与家长护眼守护)**
   - Preserve the daily playtime limit, periodic eye-care rest countdown, nighttime curfew, and parent PIN / math-challenge verification in `src/antiAddiction.ts`.

## Commands

- **Install dependencies**: `npm install`
- **Start local + LAN dev server** (`http://localhost:5173` & `http://<LAN_IP>:5173`): `npm run dev`
- **Type-check & production build**: `npm run build` (runs `tsc && vite build`)
- **Preview production build**: `npm run preview`
- **Start standalone LAN multiplayer server** (serves `dist/` + WebSocket): `npm run lan`
- **macOS double-click launcher**: `./start.command`

Always run `npm run build` after code changes to verify there are no TypeScript or bundling errors.

## Architecture & File Map

- `index.html` — App shell & mobile/iOS viewport configuration.
- `vite.config.ts` — Vite config with `server.host = true` and embedded LAN multiplayer middleware plugin.
- `README.md` — Project overview, quick-start instructions, controls, and directory layout.
- `docs/GAME_MECHANICS.md` — Authoritative game mechanics, numeric parameters, protocols, and persistence specification.
- `server/lanServer.mjs` — Standalone production HTTP + LAN multiplayer server (`npm run lan`).
- `server/multiplayerServer.mjs` — Multi-world management (`.lan-worlds/`), REST APIs (`/api/server-info`, `/api/worlds`), WebSocket state/block/chat/pet synchronization, and world persistence.
- `server/wsServer.mjs` — Zero-dependency RFC 6455 WebSocket server implementation.
- `src/main.ts` — Entry point mounting `MinecraftGame`.
- `src/types.ts` — Core enums and interfaces (`BlockType`, `ItemId`, `GameMode`, `Recipe`, `PetSpecies`, `BiomeType`, multiplayer & world types).
- `src/blocks.ts` — Block definitions (`BLOCKS`: hardness, transparency, drops, tool preferences, textures) and item/tool/food definitions (`ITEMS`).
- `src/textures.ts` — Procedural 16×16 pixel-art texture atlas (`CanvasTexture` with `NearestFilter`) and per-tile data URLs for HUD/inventory icons.
- `src/noise.ts` — Deterministic seeded PRNG (`SeededRandom`) and 2D FBM noise (`Noise2D`).
- `src/world.ts` — Chunked voxel engine (`CHUNK_SIZE = 16`, `WORLD_HEIGHT = 64`, `SEA_LEVEL = 20`), biome/terrain/tree/coral generator, face-culled solid & translucent water mesh builders with vertex AO, distant chunk unloading, 3D DDA raycasting, and block diff serialization.
- `src/crafting.ts` — Crafting recipes (`RECIPES`) and 27-slot `Inventory` (first 9 slots = hotbar, includes starter kit).
- `src/audio.ts` — Procedural Web Audio API sound effects (`sound`).
- `src/entities.ts` — Voxel entity models, AI, and particle system (`EntityManager`) for pets, peaceful sea creatures, and land mobs.
- `src/multiplayer.ts` — LAN multiplayer WebSocket client and world REST helpers.
- `src/remotePlayers.ts` — 3D voxel avatars, name tags, and smooth interpolation for remote players (`RemotePlayerManager`).
- `src/antiAddiction.ts` — Daily playtime limits, eye-care rest breaks, nighttime curfew, and parental verification (`AntiAddictionManager`).
- `src/ui.ts` — DOM-based HUD, Start Screen (single-player + LAN multi-world lobby), Inventory & Crafting modal (`E`), Pet Panel (`P`), Guide modal (`H`), Online Players modal (`U`), Chat (`T`), Anti-Addiction modals, Pause menu, and touch control widgets (`GameUI`).
- `src/game.ts` — Main Three.js game loop, sky/day-night cycle, AABB physics (walk, touch sprint, jump, swim, creative fly), pointer lock + keyboard + multi-touch input handling, mining/placing, multiplayer sync, and `localStorage` auto-save (`minecraft_mac_save_v1`, `minecraft_mac_mp_player_v1_<worldId>`).
- `src/style.css` — Desktop and responsive mobile/tablet styles (`body.is-touch` and `@media (max-width: 900px)`).

## Development Guidelines

- **Adding a new block**:
  1. Add enum entry to `BlockType` and `ItemId` (matching numeric ID `1..99`) in `src/types.ts`.
  2. Add definition in `BLOCKS` (`src/blocks.ts`).
  3. Add texture name to `TEXTURE_NAMES` and procedural pixel drawing in `drawTile()` (`src/textures.ts`). Note: if exceeding `ATLAS_COLS * ATLAS_ROWS` (currently 8×4 = 32 tiles), increase `ATLAS_ROWS`.
- **Adding a new pet species**:
  1. Extend `PetSpecies` in `src/types.ts`.
  2. Add voxel model in `buildPetMesh()`, default names in `PET_DEFAULT_NAMES`, and happy SFX in `src/audio.ts`.
  3. Add species label in `SPECIES_LABEL` (`src/ui.ts`) and favorite food mapping in `src/blocks.ts`.
- **Persistence**: Single-player world edits, inventory, player position, and tamed pets are stored in `localStorage` under `minecraft_mac_save_v1`; multiplayer per-world player profiles under `minecraft_mac_mp_player_v1_<worldId>`; anti-addiction settings/usage under `minecraft_mac_anti_addiction_v1`; shared LAN worlds under `.lan-worlds/<worldId>.json`. Keep deserialization backwards-compatible when adding new saved fields.
- **UI language**: All user-facing strings, item names, tooltips, and help prompts are in Simplified Chinese (`zh-CN`).
- **Documentation Sync (文档同步约束)**: Whenever modifying code that changes gameplay mechanics, numeric parameters, controls/keybindings, blocks/items/recipes, entities/AI, UI/modals, multiplayer protocols, persistence schemas, startup commands, or file structure, you **must** synchronously update the corresponding documentation as part of the same task:
  - `docs/GAME_MECHANICS.md` — Update whenever gameplay rules, numeric constants, controls, systems, protocols, or save formats change.
  - `README.md` — Update whenever user-facing features, startup scripts, keybindings, or top-level project structure change.
  - `AGENTS.md` — Update whenever core product invariants, commands, architecture/file map, or development workflows change.
  - Purely internal refactors or bug fixes that do not alter documented behavior do not require unnecessary doc edits.
