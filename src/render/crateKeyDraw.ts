import { BLOOD_CRATE_H, BLOOD_CRATE_W, drawCrateKey } from "../assets/procedural/bloodCrate";
import type { Room } from "../world/Room";
import { furnitureActorFromInteractable, type DepthActor } from "./roomScene";

/** The glinting key on the blood-stained crate (with `crateId`), until it is taken. */
export function crateKeyActors(room: Room, crateId: string, time: number): DepthActor[] {
    const crate = room.interactables.find((o) => o.id === crateId);
    if (!crate) return [];
    const size = { width: room.map.width, height: room.map.height };
    const actor = furnitureActorFromInteractable(crate, () => 0, size);
    const rect = actor.drawRect;
    const sx = rect.w / BLOOD_CRATE_W;
    const sy = rect.h / BLOOD_CRATE_H;
    return [
        {
            y: actor.y + actor.height + 0.5,
            height: 0,
            render: (c) => {
                c.save();
                c.translate(rect.x, rect.y);
                c.scale(sx, sy);
                drawCrateKey(c, 0, 0, Math.sin(time * 1.3) * 0.8, time % 5 < 0.25);
                c.restore();
            }
        }
    ];
}
