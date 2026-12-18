import { describe, expect, it, vi } from "vitest";

// No Web Audio under vitest
const cuffClicks = vi.hoisted(() => ({ count: 0 }));
vi.mock("../audio/ArmorSounds", () => ({ armorSounds: { playCuffClick: () => cuffClicks.count++ } }));
vi.mock("../audio/HuntTension", () => ({ huntTension: { stop() {} } }));
import type { NPC } from "../entities/NPC";
import type { Room } from "../world/Room";
import { createRoomFromConfig } from "../world/Rooms";
import { spawnRoomNpcs } from "../world/npcSpawn";
import { loadGameContent } from "../content/loadGameContent";
import { getMurdererNpcId } from "../content/applyStoryToGame";
import { resolveActiveStory } from "../content/loadStoryContent";
import { CUFF_CLICK_TIMES } from "../render/arrestScene";
import { DialogController } from "./DialogController";
import { VictoryDirector } from "./VictoryDirector";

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
    const roomOf = (npc: NPC) => Object.values(rooms).find((r) => r.npcs.includes(npc)) ?? null;
    const findNpc = (id: string) => Object.values(rooms).flatMap((r) => r.npcs).find((n) => n.id === id) ?? null;
    const policeId = Object.keys(content.npcs).find((id) => content.npcs[id].role === "Police")!;
    const police = findNpc(policeId)!;
    const room = roomOf(police)!;
    let begun = 0;

    const victory = new VictoryDirector({
        currentRoom: () => room,
        getMurderer: () => findNpc(murdererId),
        murdererNpcId: () => murdererId,
        getNPCById: findNpc,
        getRoomContainingNPC: (id) => {
            const npc = findNpc(id);
            return npc ? roomOf(npc) : null;
        },
        moveNPCToRoom: (npc, to, x, y) => {
            const from = roomOf(npc);
            if (from) from.npcs.splice(from.npcs.indexOf(npc), 1);
            npc.x = x;
            npc.y = y;
            to.npcs.push(npc);
        },
        npcRole: (id) => content.npcs[id]?.role,
        dialog: () => new DialogController({} as CanvasRenderingContext2D),
        onBegin: () => begun++
    });
    return { victory, policeId, murdererId, begun: () => begun };
}

describe("VictoryDirector", () => {
    it("only an officer, during the chase, makes the arrest", () => {
        const { victory, policeId, murdererId, begun } = setup();
        expect(victory.isPolice(policeId)).toBe(true);
        expect(victory.isPolice(murdererId)).toBe(false);
        expect(victory.tryArrest(policeId, false)).toBe(false);
        expect(victory.tryArrest(murdererId, true)).toBe(false);
        expect(victory.tryArrest(undefined, true)).toBe(false);
        expect(begun()).toBe(0);
    });

    it("cuffs him and waits on the victory card", () => {
        const { victory, policeId, begun } = setup();
        cuffClicks.count = 0;
        expect(victory.tryArrest(policeId, true)).toBe(true);
        expect(begun()).toBe(1);
        expect(victory.active).toBe(true);
        for (let i = 0; i < 60 * 60 && !victory.isWaitingForInput(); i++) victory.update(1 / 60);
        expect(victory.isWaitingForInput()).toBe(true);
        expect(cuffClicks.count).toBe(CUFF_CLICK_TIMES.length);
    });
});
