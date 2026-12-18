import { describe, expect, it, vi } from "vitest";

// No Web Audio under vitest
vi.mock("../audio/TalkSounds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../audio/TalkSounds")>()),
    talkSounds: { startDialogue() {}, stopDialogue() {} }
}));
import { Player } from "../entities/Player";
import type { NPC } from "../entities/NPC";
import type { Room } from "../world/Room";
import { createRoomFromConfig } from "../world/Rooms";
import { spawnRoomNpcs } from "../world/npcSpawn";
import { TILE_SIZE } from "../world/constants";
import { loadGameContent } from "../content/loadGameContent";
import { getMurdererNpcId } from "../content/applyStoryToGame";
import { resolveActiveStory } from "../content/loadStoryContent";
import { DialogController } from "./DialogController";
import { RoomScareDirector } from "./RoomScareDirector";
import { CASE_STAGE } from "./caseStage";

function setup(startRoomId: string) {
    const content = loadGameContent();
    const rooms: Record<string, Room> = {};
    for (const [id, config] of Object.entries(content.rooms)) {
        rooms[id] = createRoomFromConfig(config, undefined, undefined, content.rooms);
    }
    for (const [id, config] of Object.entries(content.rooms)) {
        spawnRoomNpcs(rooms[id], config, content.npcs);
    }
    const murdererId = getMurdererNpcId(resolveActiveStory()?.casePacket ?? null);
    const roomOf = (npc: NPC) => Object.values(rooms).find((r) => r.npcs.includes(npc)) ?? null;
    const findNpc = (id: string) => Object.values(rooms).flatMap((r) => r.npcs).find((n) => n.id === id) ?? null;
    const move = (npc: NPC, room: Room, x: number, y: number) => {
        const from = roomOf(npc);
        if (from) from.npcs.splice(from.npcs.indexOf(npc), 1);
        npc.x = x;
        npc.y = y;
        room.npcs.push(npc);
    };

    const current = rooms[startRoomId];
    const player = new Player("player", (current.map.width / 2) * TILE_SIZE, (current.map.height / 2) * TILE_SIZE);
    const dialog = new DialogController({
        canvas: { width: 800, height: 600 },
        font: "",
        measureText: (text: string) => ({ width: text.length * 8 })
    } as unknown as CanvasRenderingContext2D);
    const log = { said: [] as string[], monologueEnded: 0, returned: [] as string[] };

    const scares = new RoomScareDirector("medium", {
        player: () => player,
        rooms: () => rooms,
        currentRoom: () => current,
        getMurderer: () => findNpc(murdererId),
        murdererNpcId: () => murdererId,
        getRoomContainingNPC: (id) => {
            const npc = findNpc(id);
            return npc ? roomOf(npc) : null;
        },
        moveNPCToRoom: move,
        unhideMurderer: () => false,
        returnMurdererFromAttic: (npc, room, x, y) => {
            log.returned.push(room.id);
            move(npc, room, x, y);
        },
        openDialog: (text) => log.said.push(text),
        dialog: () => dialog,
        onMonologueEnded: () => log.monologueEnded++
    });
    return { scares, murderer: () => findNpc(murdererId)!, home: () => roomOf(findNpc(murdererId)!)!, current, log };
}

describe("RoomScareDirector", () => {
    it("attic scare: appears, talks, seals the room, hunts, and ends when you leave", () => {
        const { scares, murderer, home, current, log } = setup(CASE_STAGE.atticScareRoomId);
        const homeId = home().id;

        scares.attic.armAfterDialog();
        scares.beginArmed();
        expect(scares.attic.active).toBe(true);
        expect(scares.locksCurrentRoom()).toBe(true);
        expect(home()).toBe(current);

        while (scares.monologueActive) scares.advanceMonologue();
        expect(log.said.length).toBeGreaterThan(0);
        expect(log.monologueEnded).toBe(1);
        expect(scares.hunting).toBe(true);
        expect(scares.advanceMonologue()).toBe(false);

        for (let i = 0; i < 60 * 30 && !murderer().isChasing(); i++) scares.tick(1 / 60);
        expect(murderer().isChasing()).toBe(true);

        expect(scares.leaveRoom(murderer())).toBe(true);
        expect(scares.attic.complete).toBe(true);
        expect(scares.active).toBe(false);
        expect(log.returned).toEqual([homeId]);
    });

    it("an armed scare fizzles if the detective is elsewhere", () => {
        const { scares, log } = setup(CASE_STAGE.startRoomId);
        scares.attic.armAfterDialog();
        scares.beginArmed();
        expect(scares.attic.active).toBe(false);
        expect(scares.attic.armed).toBe(false);
        expect(log.said).toEqual([]);
        expect(scares.leaveRoom(null as unknown as NPC)).toBe(false);
    });
});
