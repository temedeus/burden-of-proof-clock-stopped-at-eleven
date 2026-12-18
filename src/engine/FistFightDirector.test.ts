import { describe, expect, it, vi } from "vitest";

// No Web Audio under vitest
vi.mock("../audio/FightSounds", () => ({
    fightSounds: { playWhoosh() {}, playPunch() {}, playSlowMoGroan() {}, playBlock() {}, playThud() {} }
}));
import { NPC } from "../entities/NPC";
import { Player } from "../entities/Player";
import type { Room } from "../world/Room";
import { DialogController } from "./DialogController";
import { FistFightDirector } from "./FistFightDirector";

function setup(roomId: string, press: () => boolean) {
    const player = new Player("player", 100, 100);
    const murderer = new NPC("cook", 140, 100, "Ytte", "Cook", "worker_man_grin");
    const dialog = new DialogController({} as CanvasRenderingContext2D);
    const calls = { said: [] as string[], started: 0, lost: 0, won: [] as string[] };
    const director = new FistFightDirector("medium", {
        player: () => player,
        currentRoom: () => ({ id: roomId }) as Room,
        getMurderer: () => murderer,
        actionPressed: press,
        dialog: () => dialog,
        murdererSays: (text) => calls.said.push(text),
        onFightStarted: () => calls.started++,
        onLost: () => calls.lost++,
        onWon: (text) => calls.won.push(text)
    });
    return { director, murderer, dialog, calls };
}

describe("FistFightDirector", () => {
    it("only brawls in listed rooms", () => {
        expect(setup("secret_tunnel", () => false).director.wantsBrawlIn("secret_tunnel")).toBe(true);
        expect(setup("hall", () => false).director.wantsBrawlIn("hall")).toBe(false);
    });

    it("taunts, then starts the fight when the taunt closes", () => {
        const { director, murderer, dialog, calls } = setup("secret_tunnel", () => false);
        director.taunt(murderer);
        expect(calls.said).toHaveLength(1);
        expect(murderer.getFacing()).toBe("left");
        expect(calls.started).toBe(0);
        dialog.runCloseCallbacks();
        expect(calls.started).toBe(1);
    });

    it("ducking every swing knocks him out and spends the room's brawl", () => {
        let director!: FistFightDirector;
        const ctx = setup("secret_tunnel", () => director.fight.duckWindowOpen);
        director = ctx.director;
        const { murderer, dialog, calls } = ctx;
        director.taunt(murderer);
        dialog.runCloseCallbacks();
        director.fight.tutorial = false;
        for (let i = 0; i < 60 * 300 && calls.won.length === 0 && calls.lost === 0; i++) director.update(1 / 60);
        expect(calls.lost).toBe(0);
        expect(calls.won).toHaveLength(1);
        expect(murderer.isStunned()).toBe(true);
        expect(director.wantsBrawlIn("secret_tunnel")).toBe(false);
    });
});
