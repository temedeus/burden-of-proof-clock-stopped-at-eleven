import type { NPC } from "../entities/NPC";
import type { Player } from "../entities/Player";
import type { Room } from "../world/Room";
import { FIGHT_OUTRO_SECONDS, FistFight } from "../systems/FistFight";
import type { Difficulty } from "../systems/MurdererChaseController";
import { CUTSCENE_TEXT } from "../content/cutsceneText";
import { fightSounds } from "../audio/FightSounds";
import { drawFistFightScene } from "../render/fistFightScene";
import { DINING_FIRE_STAGE } from "./DiningFireDirector";
import type { DialogController } from "./DialogController";

/** Ytte goads the detective into a fist fight the first time he corners them in a brawl room. */
const FIST_FIGHT_TAUNT = CUTSCENE_TEXT.finale.fistFightTaunt;
/** Rooms where Ytte stops to goad the detective into a brawl (once each), and how he goes down there. */
const FIST_FIGHT_WON_TEXT = CUTSCENE_TEXT.finale.fistFightRooms;
/** How long Ytte stays down after losing the fist fight. */
const FIST_FIGHT_KO_SECONDS = 6;

/** What the director needs from `Game`. */
export interface FistFightHost {
    player(): Player;
    currentRoom(): Room;
    getMurderer(): NPC | null;
    actionPressed(): boolean;
    dialog(): DialogController;
    /** Open `text` as the murderer's spoken line. */
    murdererSays(text: string): void;
    /** The taunt was dismissed: the fight screen takes over. */
    onFightStarted(): void;
    /** Knocked out: Ytte reaches for the knife. */
    onLost(): void;
    /** Ytte is down; show `knockoutText` and resume the chase. */
    onWon(knockoutText: string): void;
}

/**
 * Finale-chase brawls: Ytte stops once per brawl room to taunt the detective,
 * then the fight screen runs until one of them is down.
 */
export class FistFightDirector {
    readonly fight: FistFight;
    /** Rooms whose brawl has been fought this chase. */
    private done = new Set<string>();
    private thudPlayed = false;

    constructor(difficulty: Difficulty, private readonly host: FistFightHost) {
        this.fight = new FistFight(difficulty);
    }

    /** Ytte has a brawl left to pick in `roomId`. */
    wantsBrawlIn(roomId: string): boolean {
        return roomId in FIST_FIGHT_WON_TEXT && !this.done.has(roomId);
    }

    /** Ytte stops to goad the detective; the fight starts when the taunt is dismissed. */
    taunt(murderer: NPC): void {
        const player = this.host.player();
        murderer.setChasing(false);
        murderer.setSwingingKnife(false);
        const dx = player.x - murderer.x;
        const dy = player.y - murderer.y;
        murderer.setFacing(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up");
        this.host.murdererSays(FIST_FIGHT_TAUNT);
        this.host.dialog().whenClosed(() => {
            this.thudPlayed = false;
            this.fight.start();
            this.host.onFightStarted();
        });
    }

    update(dt: number): void {
        const fight = this.fight;
        if (this.host.actionPressed()) {
            const event = fight.press();
            if (event === "dodge" || (event && fight.ducked)) fightSounds.playWhoosh();
            if (event === "hit_ytte") {
                fightSounds.playPunch(fight.result === "won");
                // Knockout blow: the slow-motion "ooaargghhh"
                if (fight.result === "won") fightSounds.playSlowMoGroan();
            } else if (event === "chip_ytte") fightSounds.playBlock();
        }
        for (const event of fight.tick(dt)) {
            if (event === "hit_player") fightSounds.playPunch(true);
            else if (event === "chip_player") fightSounds.playBlock();
        }
        if (fight.result === "ongoing") return;

        if (!this.thudPlayed && fight.outroTime >= FIGHT_OUTRO_SECONDS * 0.4) {
            this.thudPlayed = true;
            fightSounds.playThud();
        }
        if (fight.outroTime < FIGHT_OUTRO_SECONDS) return;

        fight.stop();
        if (fight.result === "lost") {
            this.host.onLost();
            return;
        }

        const roomId = this.host.currentRoom().id;
        this.done.add(roomId);
        const murderer = this.host.getMurderer();
        if (murderer) {
            const player = this.host.player();
            murderer.stun(FIST_FIGHT_KO_SECONDS, murderer.x >= player.x ? 1 : -1);
        }
        // Brawls only start in a listed room; fall back to the first knockout line
        this.host.onWon(FIST_FIGHT_WON_TEXT[roomId] ?? Object.values(FIST_FIGHT_WON_TEXT)[0] ?? "");
    }

    /** The full-screen fight; `fireLit` while the dining hearth still burns. */
    render(ctx: CanvasRenderingContext2D, time: number, fireLit: boolean, touchControls: boolean): void {
        drawFistFightScene(
            ctx,
            this.fight,
            {
                playerSprite: this.host.player().getSpriteName(),
                murdererSprite: this.host.getMurderer()?.getSpriteName() ?? DINING_FIRE_STAGE.unmaskedSprite,
                setting: this.host.currentRoom().id === DINING_FIRE_STAGE.roomId ? "dining" : "tunnel",
                fireLit
            },
            time,
            touchControls
        );
    }
}
