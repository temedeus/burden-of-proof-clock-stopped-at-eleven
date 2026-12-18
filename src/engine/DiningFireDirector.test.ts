import { describe, expect, it, vi } from "vitest";

// No Web Audio under vitest
vi.mock("../audio/ScareSounds", () => ({ scareSounds: { playArgh: () => {} } }));
import { Player } from "../entities/Player";
import type { NPC } from "../entities/NPC";
import type { Room } from "../world/Room";
import { createRoomFromConfig } from "../world/Rooms";
import { spawnRoomNpcs } from "../world/npcSpawn";
import { TILE_SIZE } from "../world/constants";
import { loadGameContent } from "../content/loadGameContent";
import { getMurdererNpcId } from "../content/applyStoryToGame";
import { resolveActiveStory } from "../content/loadStoryContent";
import { getFireplaceHazardBounds } from "../systems/DiningFireCutscene";
import { DialogController } from "./DialogController";
import { DINING_FIRE_STAGE, DiningFireDirector, type DiningFireHost } from "./DiningFireDirector";

function setup() {
    const content = loadGameContent();
    const rooms: Record<string, Room> = {};
    for (const [id, config] of Object.entries(content.rooms)) {
        rooms[id] = createRoomFromConfig(config, undefined, undefined, content.rooms);
    }
    for (const [id, config] of Object.entries(content.rooms)) {
        spawnRoomNpcs(rooms[id], config, content.npcs);
    }
    const murdererId = getMurdererNpcId(resolveActiveStory()?.casePacket ?? null);
    const findNpc = (id: string): { npc: NPC; room: Room } | null => {
        for (const room of Object.values(rooms)) {
            const npc = room.npcs.find((n) => n.id === id);
            if (npc) return { npc, room };
        }
        return null;
    };

    const dining = rooms[DINING_FIRE_STAGE.roomId];
    const hearth = getFireplaceHazardBounds(dining)!;
    const player = new Player("player", hearth.x, hearth.y + hearth.h + TILE_SIZE);
    const murderer = findNpc(murdererId)!.npc;
    const rescuerHome = findNpc(DINING_FIRE_STAGE.rescuerNpcId)!.room;
    const dialog = new DialogController({
        canvas: { width: 800, height: 600 },
        font: "",
        measureText: (text: string) => ({ width: text.length * 8 })
    } as unknown as CanvasRenderingContext2D);
    const calls = { dragFinished: 0, finished: 0 };
    let current = dining;

    const host: DiningFireHost = {
        player: () => player,
        rooms: () => rooms,
        currentRoom: () => current,
        cutToRoom: (room) => {
            current = room;
        },
        getMurderer: () => findNpc(murdererId)?.npc ?? null,
        murdererNpcId: () => murdererId,
        murdererName: () => "Ytte",
        getNPCById: (id) => findNpc(id)?.npc ?? null,
        getRoomContainingNPC: (id) => findNpc(id)?.room ?? null,
        moveNPCToRoom: (npc, room, x, y) => {
            const from = findNpc(npc.id)?.room;
            if (from) from.npcs.splice(from.npcs.indexOf(npc), 1);
            npc.x = x;
            npc.y = y;
            room.npcs.push(npc);
        },
        actionPressed: () => true,
        dialog: () => dialog,
        setDialogPages: (text) => dialog.setPages(text, () => null),
        openCutsceneDialog: (text) => dialog.setPages(text, () => null),
        onDragFinished: () => calls.dragFinished++,
        onFinished: () => calls.finished++,
        animTime: () => 0
    };
    return { director: new DiningFireDirector(host), murderer, rescuerHome, calls, current: () => current, findNpc };
}

describe("DiningFireDirector", () => {
    it("plays the whole cutscene and returns the rescuer home", () => {
        const { director, murderer, rescuerHome, calls, current, findNpc } = setup();
        director.begin(murderer);
        expect(director.active).toBe(true);

        for (let i = 0; i < 60 * 120 && calls.finished === 0; i++) director.update(1 / 60);

        expect(calls.finished).toBe(1);
        expect(calls.dragFinished).toBe(1);
        expect(director.resolved).toBe(true);
        expect(director.active).toBe(false);
        expect(current().id).toBe(DINING_FIRE_STAGE.wakeRoomId);
        expect(findNpc(DINING_FIRE_STAGE.rescuerNpcId)?.room).toBe(rescuerHome);
    });

    it("draws nothing before the fire", () => {
        const { director } = setup();
        expect(director.worldActors()).toEqual([]);
        expect(director.overheadActors()).toEqual([]);
    });
});
