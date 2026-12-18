# Procedural art — agent instructions

Sprites are generated in code under `src/assets/procedural/`. Shared utilities: `pixel.ts`, `palette.ts`, `types.ts`.

## Two paths

### 1. Registry bake (static sprites)

For sprites that don't need per-frame context at draw time.

1. Add definition to the appropriate module (`tiles.ts`, `characters.ts`, `furniture.ts`, `garden.ts`, `exterior.ts`, `animals.ts`, etc.).
2. Ensure it is included in `ALL_DEFS` via [`registry.ts`](registry.ts).
3. Register name in [`packages/content-schema/src/sprites.ts`](../../../packages/content-schema/src/sprites.ts).
4. Add furniture entry in `src/data/furniture/*.json` if placeable.
5. Run `pnpm validate`.

Sprites are baked at load by `SpriteLoader` via `generateAllSprites()`.

### 2. Runtime custom draw (animated / contextual)

For sprites needing animation, wall-side detection, or draw-time state.

1. Create a draw module (e.g. `oil_lamp.ts`, `fireplace.ts`, `fountain.ts`).
2. Register sprite name in `packages/content-schema/src/sprites.ts` (for furniture reference).
3. Wire the draw call in [`src/render/roomScene.ts`](../../render/roomScene.ts).
4. Add furniture entry and place in room JSON.

`oil_lamp` is in `sprites.ts` but drawn at runtime, not baked in `registry.ts`. To list every runtime-drawn module, check the `../assets/procedural/` imports at the top of `roomScene.ts`.

### Finding a sprite's module

Search for the sprite name in `registry.ts` or `sprites.ts`. Things that aren't obvious:

- `furnitureKit.ts` has shared helpers (wood/stone/iron ramps, panels, legs, shadows, `line`, `ellipse`). Use these before writing new ones.
- `doors.ts` and `staircase.ts` sprites are chosen by `roomScene.ts` based on the wall side and floor tile, not by room JSON.
- `armorStand.ts` and `stuffed_moose.ts` are baked, but they also have runtime poses for easter eggs (state in `world/armorCollapse.ts` and `systems/MooseLickGag.ts`).
- `hoodedFigure.ts` is the masked murderer. The knife is drawn in `src/render/knifeDraw.ts` and fire in `src/render/fireEffects.ts`.

## Conventions

- Match existing palette colors from `palette.ts`.
- Use `bakeSprite()` and `ProceduralSpriteDef` for registry sprites.
- Keep sprite dimensions consistent with tile grid (see existing definitions).
- **Integer, uniform scale only:** native size × 1 (tile detail) or × 2 (character detail) must equal the draw box from the furniture JSON (`drawWidth`/`drawHeight`, or footprint). Never let a sprite stretch non-uniformly or by a fraction — it drops/duplicates pixel rows. Custom-draw modules (`fireplace.ts`, `fountain.ts`, `kitchen_stove.ts`) follow the same rule via their native constants.
- Use the crisp helpers (`rrCrisp`, `discCrisp`, `triCrisp`, kit `ellipse`/`line`) rather than canvas paths, which anti-alias.
- After adding a new sprite name, run `pnpm validate`.

## Do not

- Add sprites only to room JSON without registering in `sprites.ts`.
- Assume all sprites go through `registry.ts` — check if custom draw is needed first.
