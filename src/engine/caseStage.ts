import { DINING_FIRE_STAGE } from "./DiningFireDirector";

/**
 * Ids this case's hand-built set pieces depend on. Swapping `active.json` for
 * another case means checking these (and `DINING_FIRE_STAGE`) still exist.
 */
export const CASE_STAGE = {
    startRoomId: "hall",
    atticScareRoomId: "attic",
    ledgerScareRoomId: DINING_FIRE_STAGE.roomId,
    /** Ytte's home: cook placement, table vault and pan splash. */
    kitchenRoomId: "kitchen",
    /** Holding it unbars the wine cellar and hides the key on the crate. */
    cellarEvidenceClueId: "cellar_evidence",
    cellarDoorUnlockId: "wine_cellar_door",
    bloodCrateId: "blood_crate",
    /** Opening the safe brings Ytte back to the kitchen. */
    safeClueId: "smuggling_documents",
    cookSprite: "worker_man",
    cookBandagedSprite: "worker_man_bandaged",
    unmaskedSprite: DINING_FIRE_STAGE.unmaskedSprite,
    fallbackSpeakerName: "Lady von Virtanen"
} as const;
