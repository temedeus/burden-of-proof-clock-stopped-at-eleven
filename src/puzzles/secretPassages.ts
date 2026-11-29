import { spriteLoader } from "../assets/SpriteLoader";
import { CUTSCENE_TEXT } from "../content/cutsceneText";
import { drawWineBarrelsAtAnchors, wineBarrelDrawY, WINE_BARREL_DRAW_PX } from "../render/wineBarrelDraw";
import { TILE_SIZE } from "../world/constants";
import type { SecretPassageConfig } from "./SecretPassagePuzzle";

/** Bookshelf tiles sliding apart: [from, to]. */
const SHELF_SLIDES: [number, number][] = [
    [8, 6],
    [9, 7],
    [10, 11]
];
/** Starts fading in once the slide is this far along. */
const SHELF_FADE_FROM = 0.3;

export const STUDY_SECRET: SecretPassageConfig = {
    roomId: "study",
    otherRoomId: "hidden_room",
    triggerIds: { room: "secret_bookshelf", other: "study_passage_switch" },
    message: CUTSCENE_TEXT.secretPassages.study,
    restingFurniture: [6, 7, 11, 12].map((x) => ({ furnitureId: "bookshelves", x, y: 0 })),
    drawNudge(ctx, nudgePx) {
        spriteLoader.drawSprite(ctx, "secret_bookshelf", 8 * TILE_SIZE - nudgePx, 0, TILE_SIZE * 3, TILE_SIZE * 2);
    },
    drawSlide(ctx, t) {
        for (const [from, to] of SHELF_SLIDES) {
            const x = (from + (to - from) * t) * TILE_SIZE;
            spriteLoader.drawSprite(ctx, "bookshelf", x, 0, TILE_SIZE, TILE_SIZE * 2);
        }
        if (t > SHELF_FADE_FROM) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, (t - SHELF_FADE_FROM) / (1 - SHELF_FADE_FROM));
            spriteLoader.drawSprite(ctx, "bookshelf", 12 * TILE_SIZE, 0, TILE_SIZE, TILE_SIZE * 2);
            ctx.restore();
        }
    }
};

/** Clustered barrel anchors before the passage opens (tiles 10–13). */
const BARREL_START_X = [10, 11, 12, 13] as const;
/** Left pair west of the door; right pair east. */
const BARREL_END_X = [8, 9, 14, 15] as const;
const BARREL_Y = 15;

export const CELLAR_SECRET: SecretPassageConfig = {
    roomId: "cellar_storage",
    otherRoomId: "secret_tunnel",
    triggerIds: { room: "secret_cellar_barrels", other: "cellar_passage_switch" },
    message: CUTSCENE_TEXT.secretPassages.cellar,
    restingFurniture: BARREL_END_X.map((x) => ({ furnitureId: "wine_barrel", x, y: BARREL_Y })),
    drawNudge(ctx, nudgePx) {
        drawWineBarrelsAtAnchors(ctx, BARREL_START_X, BARREL_Y, -nudgePx);
    },
    drawSlide(ctx, t) {
        const drawY = wineBarrelDrawY(BARREL_Y);
        BARREL_START_X.forEach((from, i) => {
            const x = (from + (BARREL_END_X[i] - from) * t) * TILE_SIZE;
            spriteLoader.drawSprite(ctx, "wine_barrel", x, drawY, WINE_BARREL_DRAW_PX, WINE_BARREL_DRAW_PX);
        });
    }
};
