import type { NPC } from "../entities/NPC";
import { AtticWindowCutscene, nearestAtticWindowLanding } from "../systems/AtticWindowCutscene";
import { DINING_FIRE_PANIC_LINE } from "../systems/DiningFireCutscene";
import { scareSounds } from "../audio/ScareSounds";
import { talkSounds } from "../audio/TalkSounds";
import type { DialogController } from "./DialogController";

/** What the director needs from `Game`. */
export interface AtticWindowHost {
    getMurderer(): NPC | null;
    murdererNpcId(): string;
    dialog(): DialogController;
    openCutsceneDialog(text: string, speakerId: string): void;
    /** Take the murderer off the map while he is out the window. */
    stashMurderer(murderer: NPC): void;
    /** Cutscene over: settle the attic scare and return to free roam. */
    onFinished(murderer: NPC | null): void;
}

/**
 * Runs the attic window cutscene (the murderer shoved through the glass)
 * against the live game. Timing and poses live in `AtticWindowCutscene`.
 */
export class AtticWindowDirector {
    readonly cutscene = new AtticWindowCutscene();

    constructor(private readonly host: AtticWindowHost) {}

    get active(): boolean {
        return this.cutscene.active;
    }

    /** The detective shoved the murderer at the attic window. */
    begin(murderer: NPC): void {
        talkSounds.stopDialogue();
        murderer.clearStun();
        murderer.clearCutscenePose();
        murderer.setChasing(false);
        murderer.setFleeing(false);
        murderer.setSwingingKnife(false);
        murderer.setShowNameLabel(false);

        const landing = nearestAtticWindowLanding(murderer.x, murderer.y, murderer.width, murderer.height);
        const fallSign = landing.x + murderer.width / 2 >= murderer.x + murderer.width / 2 ? 1 : -1;

        this.cutscene.start(murderer.x, murderer.y, landing.x, landing.y, landing.tileX, fallSign);
        this.host.dialog().clear();
    }

    update(dt: number): void {
        const murderer = this.host.getMurderer();
        if (murderer && this.cutscene.phase === "throw") {
            const pose = this.cutscene.throwPose();
            murderer.x = pose.x;
            murderer.y = pose.y;
            murderer.cutsceneScale = pose.scale;
            murderer.cutsceneAlpha = pose.alpha;
            murderer.cutsceneTilt = pose.tilt;
        }

        const tick = this.cutscene.tick(dt);
        if (tick.playCrash) {
            scareSounds.playWindowCrash();
            scareSounds.playArgh();
        }
        if (tick.hideMurderer && murderer) {
            murderer.clearCutscenePose();
            this.host.stashMurderer(murderer);
        }
        if (tick.openCry) {
            this.host.openCutsceneDialog(DINING_FIRE_PANIC_LINE, this.host.murdererNpcId());
        }
        if (tick.clearCry) {
            talkSounds.stopDialogue();
            this.host.dialog().clear();
        }
        if (tick.finished) {
            this.cutscene.reset();
            talkSounds.stopDialogue();
            this.host.dialog().clear();
            this.host.onFinished(this.host.getMurderer());
        }
    }
}
