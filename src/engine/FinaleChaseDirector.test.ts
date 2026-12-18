import { describe, expect, it, vi } from "vitest";

// No Web Audio under vitest
vi.mock("../audio/DoorSounds", () => ({ doorSounds: { playBarSlam() {}, playBarLifted() {} } }));
import { Player } from "../entities/Player";
import type { NPC } from "../entities/NPC";
import type { Room } from "../world/Room";
import { createRoomFromConfig } from "../world/Rooms";
import { spawnRoomNpcs } from "../world/npcSpawn";
import { TILE_SIZE } from "../world/constants";
import { loadGameContent } from "../content/loadGameContent";
import { getMurdererNpcId } from "../content/applyStoryToGame";
import { resolveActiveStory } from "../content/loadStoryContent";
import { CUTSCENE_TEXT } from "../content/cutsceneText";
import { MurdererStruggle } from "../systems/MurdererStruggle";
import { DialogController } from "./DialogController";
import { FinaleChaseDirector, type FinaleMode } from "./FinaleChaseDirector";

const CONFRONTATION_ROOM = "wine_cellar";

function setup() {
    const content = loadGameContent();
    const story = resolveActiveStory();
    const rooms: Record<string, Room> = {};
    for (const [id, config] of Object.entries(content.rooms)) {
        rooms[id] = createRoomFromConfig(config, undefined, undefined, content.rooms);
    }
    for (const [id, config] of Object.entries(content.rooms)) {
        spawnRoomNpcs(rooms[id], config, content.npcs);
    }
    const murdererId = getMurdererNpcId(story?.casePacket ?? null);
    const findNpc = (id: string): NPC | null => {
        for (const room of Object.values(rooms)) {
            const npc = room.npcs.find((n) => n.id === id);
            if (npc) return npc;
        }
        return null;
    };

    const cellar = rooms[CONFRONTATION_ROOM];
    const player = new Player("player", (cellar.map.width / 2) * TILE_SIZE, (cellar.map.height / 2) * TILE_SIZE);
    const dialog = new DialogController({
        canvas: { width: 800, height: 600 },
        font: "",
        measureText: (text: string) => ({ width: text.length * 8 })
    } as unknown as CanvasRenderingContext2D);
    const log = { said: [] as string[], opened: [] as string[], modes: [] as FinaleMode[] };

    const director = new FinaleChaseDirector("medium", story?.casePacket.culpritConfrontationMonologue, {
        player: () => player,
        rooms: () => rooms,
        currentRoom: () => cellar,
        getMurderer: () => findNpc(murdererId),
        actionHeld: () => false,
        struggle: () => new MurdererStruggle("medium"),
        dialog: () => dialog,
        openDialog: (text) => log.opened.push(text),
        murdererSays: (text) => log.said.push(text),
        moveNPCToRoom: (npc, room, x, y) => {
            for (const r of Object.values(rooms)) {
                const i = r.npcs.indexOf(npc);
                if (i >= 0) r.npcs.splice(i, 1);
            }
            npc.x = x;
            npc.y = y;
            room.npcs.push(npc);
        },
        setMode: (mode) => log.modes.push(mode),
        beginStruggle: () => {},
        tryBrawl: () => false,
        animTime: () => 0
    });
    return { director, cellar, log, lines: story?.casePacket.culpritConfrontationMonologue ?? [] };
}

describe("FinaleChaseDirector", () => {
    it("confesses, bars the door, then lets the chase loose", () => {
        const { director, cellar, log, lines } = setup();
        expect(lines.length).toBeGreaterThan(0);

        director.startConfrontation();
        expect(director.confrontation.active).toBe(true);
        for (let i = 0; i < lines.length; i++) director.advanceConfrontation();
        expect(log.said).toEqual(lines);
        expect(log.modes).toEqual(["barring_door"]);
        expect(director.loose).toBe(false);

        for (let i = 0; i < 60 * 30 && log.modes.length < 2; i++) director.updateBarringDoor(1 / 60);
        expect(log.modes).toEqual(["barring_door", "playing"]);
        expect(director.loose).toBe(true);
        expect(log.opened).toEqual([CUTSCENE_TEXT.finale.chaseStart]);

        const barred = cellar.exits.find((e) => !e.interactionOnly)!;
        expect(director.isExitBarred(cellar.id, barred)).toBe(true);
    });

    it("no pan splash outside the finale", () => {
        const { director } = setup();
        expect(director.stoveInReach()).toBeNull();
    });
});
