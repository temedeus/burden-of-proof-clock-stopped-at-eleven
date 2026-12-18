import { describe, expect, it } from "vitest";
import { Player } from "../entities/Player";
import { NPC } from "../entities/NPC";
import { createRoomFromConfig } from "../world/Rooms";
import { TILE_SIZE } from "../world/constants";
import { loadGameContent } from "../content/loadGameContent";
import { StruggleDirector, type StruggleFinisher } from "./StruggleDirector";

function setup(mash: boolean, finishers: StruggleFinisher[] = []) {
    const content = loadGameContent();
    const room = createRoomFromConfig(content.rooms.hall, undefined, undefined, content.rooms);
    // Open floor in the middle of the hall, murderer just right of the detective
    const cx = Math.floor(room.map.width / 2) * TILE_SIZE;
    const cy = Math.floor(room.map.height / 2) * TILE_SIZE;
    const player = new Player("player", cx, cy);
    const murderer = new NPC("cook", cx + TILE_SIZE / 2, cy, "Ytte", "Cook", "worker_man_grin");
    const calls = { begun: 0, lost: 0, shovedOff: 0 };
    const director = new StruggleDirector("medium", {
        player: () => player,
        currentRoom: () => room,
        getMurderer: () => murderer,
        actionPressed: () => mash,
        finishers: () => finishers,
        onBegin: () => calls.begun++,
        onLost: () => calls.lost++,
        onShovedOff: () => calls.shovedOff++
    });
    const run = () => {
        director.begin(murderer);
        for (let i = 0; i < 60 * 10 && calls.lost + calls.shovedOff === 0; i++) director.update(1 / 60);
    };
    return { director, murderer, calls, run, startX: murderer.x };
}

describe("StruggleDirector", () => {
    it("loses when the detective doesn't fight back", () => {
        const { calls, run } = setup(false);
        run();
        expect(calls.begun).toBe(1);
        expect(calls.lost).toBe(1);
        expect(calls.shovedOff).toBe(0);
    });

    it("mashing shoves him off, stuns him and starts the catch cooldown", () => {
        const { director, murderer, calls, run, startX } = setup(true);
        run();
        expect(calls.shovedOff).toBe(1);
        expect(murderer.isStunned()).toBe(true);
        expect(murderer.x).toBeGreaterThan(startX);
        expect(director.canCatch()).toBe(false);
    });

    it("a special finish replaces the shove", () => {
        const signs: number[] = [];
        const { murderer, calls, run, startX } = setup(true, [
            {
                title: "Into the fire!",
                applies: () => true,
                run: (_m, fallSign) => {
                    signs.push(fallSign);
                    return true;
                }
            }
        ]);
        run();
        expect(signs).toEqual([0]);
        expect(calls.shovedOff).toBe(0);
        expect(calls.lost).toBe(0);
        expect(murderer.x).toBe(startX);
        expect(murderer.isStunned()).toBe(false);
    });

    it("a shove-first finish that declines falls back to a plain shove", () => {
        const signs: number[] = [];
        const { murderer, calls, run } = setup(true, [
            {
                title: "Grab the boiling pan!",
                applies: () => true,
                shoveFirst: true,
                run: (_m, fallSign) => {
                    signs.push(fallSign);
                    return false;
                }
            }
        ]);
        run();
        expect(signs).toEqual([1]);
        expect(calls.shovedOff).toBe(1);
        expect(murderer.isStunned()).toBe(true);
    });
});
