import { describe, expect, it, vi } from "vitest";

// No Web Audio under vitest
vi.mock("../audio/ScareSounds", () => ({ scareSounds: { playWindowCrash() {}, playArgh() {} } }));
import { NPC } from "../entities/NPC";
import { TILE_SIZE } from "../world/constants";
import { DialogController } from "./DialogController";
import { AtticWindowDirector } from "./AtticWindowDirector";

describe("AtticWindowDirector", () => {
    it("throws the murderer out, stashes him, and finishes", () => {
        const murderer = new NPC("cook", TILE_SIZE * 4, TILE_SIZE * 3, "Ytte", "Cook", "worker_man_grin");
        const dialog = new DialogController({
            canvas: { width: 800, height: 600 },
            font: "",
            measureText: (text: string) => ({ width: text.length * 8 })
        } as unknown as CanvasRenderingContext2D);
        const calls = { stashed: 0, finished: [] as (NPC | null)[] };
        const director = new AtticWindowDirector({
            getMurderer: () => murderer,
            murdererNpcId: () => "cook",
            dialog: () => dialog,
            openCutsceneDialog: (text) => dialog.setPages(text, () => null),
            stashMurderer: () => calls.stashed++,
            onFinished: (npc) => calls.finished.push(npc)
        });

        director.begin(murderer);
        expect(director.active).toBe(true);
        for (let i = 0; i < 60 * 60 && calls.finished.length === 0; i++) director.update(1 / 60);

        expect(calls.stashed).toBe(1);
        expect(calls.finished).toEqual([murderer]);
        expect(director.active).toBe(false);
        expect(dialog.page).toBeNull();
    });
});
