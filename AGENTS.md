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
3. **Interactive Guided Tutorial (引导教程)**
   - Keep the 6-step live tutorial HUD (`src/tutorial.ts`) working and synced with gameplay events (`move`, `mine`, `place`, `craft`, `adopt`, `ocean`), plus the full help modal (`H`).
4. **Mac Trackpad & Mobile/Tablet Accessibility**
   - Every right-click interaction (place block, feed/adopt pet, eat food, open crafting table) must also work via the **`F` key** (for MacBook trackpads) and via the **touch action button** (for tablets/phones).
   - Touch devices (`body.is-touch`) must never require Pointer Lock (`requestPointerLock`).

## Commands

- **Install dependencies**: `npm install`
- **Start local + LAN dev server** (`http://localhost:5173` & `http://<LAN_IP>:5173`): `npm run dev`
- **Type-check & production build**: `npm run build` (runs `tsc && vite build`)
- **Preview production build**: `npm run preview`
- **macOS double-click launcher**: `./start.command`

Always run `npm run build` after code changes to verify there are no TypeScript or bundling errors.

## Architecture & File Map

- `index.html` — App shell & mobile/iOS viewport configuration.
- `vite.config.ts` — Vite config with `server.host = true` for LAN mobile/tablet play.
- `src/main.ts` — Entry point mounting `MinecraftGame`.
- `src/types.ts` — Core enums and interfaces (`BlockType`, `ItemId`, `GameMode`, `Recipe`, `PetSpecies`, `BiomeType`, `TutorialStep`).
- `src/blocks.ts` — Block definitions (`BLOCKS`: hardness, transparency, drops, tool preferences, textures) and item/tool/food definitions (`ITEMS`).
- `src/textures.ts` — Procedural 16×16 pixel-art texture atlas (`CanvasTexture` with `NearestFilter`) and per-tile data URLs for HUD/inventory icons.
- `src/noise.ts` — Deterministic seeded PRNG (`SeededRandom`) and 2D FBM noise (`Noise2D`).
- `src/world.ts` — Chunked voxel engine (`CHUNK_SIZE = 16`, `WORLD_HEIGHT = 64`, `SEA_LEVEL = 20`), biome/terrain/tree/coral generator, face-culled solid & translucent water mesh builders with vertex AO, 3D DDA raycasting, and block diff serialization.
- `src/crafting.ts` — Crafting recipes (`RECIPES`) and 27-slot `Inventory` (first 9 slots = hotbar, includes starter kit).
- `src/audio.ts` — Procedural Web Audio API sound effects (`sound`).
- `src/entities.ts` — Voxel entity models, AI, and particle system (`EntityManager`) for pets, peaceful sea creatures, and land mobs.
- `src/tutorial.ts` — Step-by-step interactive tutorial state (`TutorialManager`).
- `src/ui.ts` — DOM-based HUD, Start Screen, Inventory & Crafting modal (`E`), Pet Panel (`P`), Guide modal (`H`), Pause menu, and touch control widgets (`GameUI`).
- `src/game.ts` — Main Three.js game loop, sky/day-night cycle, AABB physics (walk, jump, swim, creative fly), pointer lock + keyboard + multi-touch input handling, mining/placing, and `localStorage` auto-save (`minecraft_mac_save_v1`).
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
- **Persistence**: World edits, inventory, player position, tutorial progress, and tamed pets are stored in `localStorage` under `minecraft_mac_save_v1`. Keep deserialization backwards-compatible when adding new saved fields.
- **UI language**: All user-facing strings, item names, tooltips, and tutorial prompts are in Simplified Chinese (`zh-CN`).
