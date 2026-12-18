import { Room, type DoorExit } from "../world/Room";
import { createRoomFromConfig } from "../world/Rooms";
import type { DevTeleportMoment } from "./devTeleport";
import type { Facing } from "../entities/Player";
import { renderRoomScene } from "../render/roomScene";
import { spawnRoomNpcs, resolveNpcPlacementTile } from "../world/npcSpawn";
import { Input } from "./Input";
import { Player, PlayerSpriteName } from "../entities/Player";
import { DEFAULT_PLAYER_SPRITE } from "@cse/content-schema";
import { NPC } from "../entities/NPC";
import { TILE_SIZE, roomViewportOffset } from "../world/constants";
import { HUMANOID_NATIVE_H, HUMANOID_NATIVE_W } from "../assets/procedural/characterAnimation";
import { InteractionSystem } from "../systems/InteractionSystem";
import { ClueSystem } from "../systems/ClueSystem";
import { RoomTransitionService } from "../systems/RoomTransitionService";
import { DIFFICULTY_CONFIG, type Difficulty } from "../systems/MurdererChaseController";
import { ChaseField } from "../world/pathfinding";
import { DiningFireDirector, DINING_FIRE_STAGE } from "./DiningFireDirector";
import { CASE_STAGE } from "./caseStage";
import { AtticWindowDirector } from "./AtticWindowDirector";
import { FistFightDirector } from "./FistFightDirector";
import { FinaleChaseDirector } from "./FinaleChaseDirector";
import { StruggleDirector, type StruggleFinisher } from "./StruggleDirector";
import { RoomScareDirector } from "./RoomScareDirector";
import { VictoryDirector } from "./VictoryDirector";
import { scareSounds } from "../audio/ScareSounds";
import { furnitureActorFromInteractable, type DepthActor } from "../render/roomScene";
import { crateKeyActors } from "../render/crateKeyDraw";
import { SecretPassagePuzzle } from "../puzzles/SecretPassagePuzzle";
import { CELLAR_SECRET, STUDY_SECRET } from "../puzzles/secretPassages";
import { isExitUnlocked, isTransitionConfirm, runPuzzleConfirm, targetRoomFromTransitionConfirm } from "../puzzles/registry";
import { spriteLoader } from "../assets/SpriteLoader";
import { isDebugMode, renderDebugOverlay } from "./DebugOverlay";
import { InventoryPanel } from "./InventoryPanel";
import { MapScreen } from "../render/MapScreen";
import { renderClueNotification } from "./ClueNotification";
import { loadGameContent } from "../content/loadGameContent";
import { applyStoryToRooms, getMurdererNpcId, getRequiredClueIds } from "../content/applyStoryToGame";
import { buildClueCatalog, getInventoryClueIds, type ClueCatalog } from "../content/clueCatalog";
import { formatInvestigationLeads, getInvestigationLeads } from "../content/investigationLeads";
import { applyStoryDialogOverrides, resolveActiveStory, type ActiveStory } from "../content/loadStoryContent";
import { fireplaceAmbience } from "../audio/FireplaceAmbience";
import { gardenAmbience } from "../audio/GardenAmbience";
import { kitchenAmbience } from "../audio/KitchenAmbience";
import { huntTension } from "../audio/HuntTension";
import { atticMice } from "../systems/AtticMiceController";
import { courtyardSeagull } from "../systems/CourtyardSeagullController";
import { clueSounds } from "../audio/ClueSounds";
import { pianoSounds } from "../audio/PianoSounds";
import { harpSounds } from "../audio/HarpSounds";
import { mooseSounds } from "../audio/MooseSounds";
import { armorSounds } from "../audio/ArmorSounds";
import { doorSounds } from "../audio/DoorSounds";
import { ballroomSounds } from "../audio/BallroomSounds";
import {
    BallroomEasterEggs,
    CHANDELIER_TREMBLE,
    WINDOW_LOOK_TEXT
} from "../systems/BallroomEasterEggs";
import { getBrokenChandelier } from "../world/ballroomChandeliers";
import {
    applyArmorCollapsedToRooms,
    isArmorCollapsed,
    setArmorCollapsed,
    startArmorCollapse,
    tickArmorCollapse
} from "../world/armorCollapse";
import { MooseLickGag } from "../systems/MooseLickGag";
import { STOVE_STRUGGLE_TITLE } from "../systems/KitchenPanSplash";
import { drawMooseTongue, stuffedMooseMouth, STUFFED_MOOSE_H, STUFFED_MOOSE_W } from "../assets/procedural/stuffed_moose";
import { extractSpokenLine, inferVoiceGender, talkSounds } from "../audio/TalkSounds";
import {
    createRoomTitleBanner,
    drawAccusationBlink,
    drawActionHint,
    drawMessageBox,
    drawRoomTitleBanner,
    tickRoomTitleBanner,
    type RoomTitleBanner
} from "../render/GameHud";
import type { NPCConfig, NPCDialogConfig } from "@cse/content-schema";
import { shouldShowTouchControls } from "./platform";
import {
    SAVE_CONTENT_REVISION,
    SAVE_FORMAT_VERSION,
    saveGame,
    type GameSaveV1
} from "./SaveGame";
import {
    getBrokenAtticWindowIds,
    setBrokenAtticWindows
} from "../world/atticWindows";
import { resetSessionWorldState } from "./resetSessionWorldState";
import type { GameOverSceneInfo } from "../render/gameOverScene";
import { CHANDELIER_GAME_OVER_CRASH_AT } from "../render/chandelierGameOverScene";
import { GAME_OVER_STAB_AT } from "../render/gameOverScene";
import {
    cluesForRetry,
    SCENE_IDS,
    scenesTriggeredBy,
    type SceneId,
    type SceneTriggers
} from "../systems/scriptedScenes";
import { drawDialogBubble, drawPanicBubble } from "../render/speechBubble";
import { PLAYER_SPEAKER } from "../systems/dialogSpeakers";
import { DialogController } from "./DialogController";
import { CUTSCENE_TEXT } from "../content/cutsceneText";

type GameState =
    | "playing"
    | "interacting"
    | "confirming"
    | "inventory"
    | "map"
    | "victory"
    | "struggling"
    | "cutscene"
    | "moose_lick"
    | "armor_collapse"
    | "window_scare"
    | "chandelier_trap"
    | "pan_splash"
    | "barring_door"
    | "fist_fight";



export type { Difficulty };

export class Game {
    private input: Input;
    private rooms: Record<string, Room>;
    private currentRoom: Room;
    private npcDialogs: Record<string, NPCDialogConfig> = {};
    private activeStory: ActiveStory | null = null;
    private clueCatalog: ClueCatalog = buildClueCatalog();

    private player: Player;
    private clueSystem = new ClueSystem();
    private interaction = new InteractionSystem(this.clueSystem, (id) => this.sceneComplete(id));
    private roomTransitions = new RoomTransitionService();
    private finale!: FinaleChaseDirector;
    private scares!: RoomScareDirector;
    private diningFire = new DiningFireDirector({
        player: () => this.player,
        rooms: () => this.rooms,
        currentRoom: () => this.currentRoom,
        cutToRoom: (room, banner) => {
            this.currentRoom = room;
            this.syncRoomAmbience();
            if (banner) this.roomTitleBanner = createRoomTitleBanner(this.getRoomDisplayTitle(room.id));
        },
        getMurderer: () => this.getMurderer(),
        murdererNpcId: () => this.getMurdererNpcId(),
        murdererName: () => this.getMurdererName(),
        getNPCById: (id) => this.getNPCById(id),
        getRoomContainingNPC: (id) => this.getRoomContainingNPC(id),
        moveNPCToRoom: (npc, room, x, y) => this.moveNPCToRoom(npc, room, x, y),
        actionPressed: () => this.input.actionPressed(),
        dialog: () => this.dialog,
        setDialogPages: (text) => this.setDialogPages(text),
        openCutsceneDialog: (text, speakerId) => this.openCutsceneDialog(text, speakerId),
        onDragFinished: (murderer) => {
            this.scares.ledger.markComplete();
            this.hideCookAfterDiningScare(murderer);
        },
        onFinished: () => {
            this.state = "playing";
            this.autosave();
        },
        animTime: () => this.decorAnimTime
    });
    /** Set by dev teleport: this session never writes saves. */
    private devStaged = false;
    private atticWindow = new AtticWindowDirector({
        getMurderer: () => this.getMurderer(),
        murdererNpcId: () => this.getMurdererNpcId(),
        dialog: () => this.dialog,
        openCutsceneDialog: (text, speakerId) => this.openCutsceneDialog(text, speakerId),
        stashMurderer: (murderer) => this.hideCookAfterDiningScare(murderer),
        onFinished: (murderer) => {
            if (murderer) {
                this.scares.attic.resolveScare(murderer);
                this.placeCookInKitchen(murderer);
            } else {
                this.scares.attic.markComplete();
            }
            this.cookHiddenAfterDiningScare = null;
            this.state = "playing";
            this.autosave();
        }
    });
    private struggle!: StruggleDirector;
    private fistFight: FistFightDirector;
    /** Chef Ytte is removed from the map after the dining scare until the attic scare ends. */
    private cookHiddenAfterDiningScare: NPC | null = null;
    private lockedDoorHintUntil = 0;
    /** Hint for a story-locked door the player is at (e.g. the wine cellar). */
    private lockedExitHint: string | null = null;
    /** Edge-trigger for the rattle so it plays once per approach, not every frame. */
    private atLockedDoor = false;
    private victory = new VictoryDirector({
        currentRoom: () => this.currentRoom,
        getMurderer: () => this.getMurderer(),
        murdererNpcId: () => this.getMurdererNpcId(),
        getNPCById: (id) => this.getNPCById(id),
        getRoomContainingNPC: (id) => this.getRoomContainingNPC(id),
        moveNPCToRoom: (npc, room, x, y) => this.moveNPCToRoom(npc, room, x, y),
        npcRole: (id) => this.content.npcs[id]?.role,
        dialog: () => this.dialog,
        onBegin: () => {
            this.state = "victory";
        }
    });
    private studySecret = new SecretPassagePuzzle(STUDY_SECRET, (id) => this.rooms[id]);
    private cellarSecret = new SecretPassagePuzzle(CELLAR_SECRET, (id) => this.rooms[id]);
    private readonly secretPassages = [this.studySecret, this.cellarSecret];

    private state: GameState = "playing";
    private ballroomEggs = new BallroomEasterEggs();
    private mooseLick = new MooseLickGag();
    /** Distance field toward the player that chasers route along. */
    private chaseField: ChaseField;
    private mooseRect: { x: number; y: number; w: number; h: number } | null = null;
    private dialog: DialogController;
    private clueNotification: { clueId: string } | null = null;
    private debugMode = false;
    private onMenuRequest?: () => void;
    private onGameOver?: () => void;
    /** Which game over vignette to show. */
    private gameOverCause: NonNullable<GameOverSceneInfo["cause"]> = "stabbed";
    private onVictoryComplete?: () => void;
    private readonly content = loadGameContent();
    private readonly difficulty: Difficulty;

    private roomTitleBanner: RoomTitleBanner | null = null;
    private decorAnimTime = 0;
    private inventoryPanel = new InventoryPanel();
    private mapScreen = new MapScreen();
    private visitedRooms = new Set<string>();

    constructor(
        private ctx: CanvasRenderingContext2D,
        options?: {
            difficulty?: Difficulty;
            onMenuRequest?: () => void;
            onGameOver?: () => void;
            onVictoryComplete?: () => void;
            input?: Input;
            playerSprite?: PlayerSpriteName;
            /** When continuing a save, pin the story id from the save. */
            storyId?: string | null;
        }
    ) {
        resetSessionWorldState();
        this.dialog = new DialogController(ctx);
        const difficulty = options?.difficulty ?? "medium";
        this.difficulty = difficulty;
        this.chaseField = new ChaseField(DIFFICULTY_CONFIG[difficulty].chaseRepathSeconds);
        this.scares = new RoomScareDirector(difficulty, {
            player: () => this.player,
            rooms: () => this.rooms,
            currentRoom: () => this.currentRoom,
            getMurderer: () => this.getMurderer(),
            murdererNpcId: () => this.getMurdererNpcId(),
            getRoomContainingNPC: (id) => this.getRoomContainingNPC(id),
            moveNPCToRoom: (npc, room, x, y) => this.moveNPCToRoom(npc, room, x, y),
            unhideMurderer: (murderer) => {
                if (this.cookHiddenAfterDiningScare !== murderer) return false;
                this.cookHiddenAfterDiningScare = null;
                return true;
            },
            returnMurdererFromAttic: (npc, room, x, y) => {
                // After the dining fire he was hidden; leaving the attic returns him to the kitchen.
                if (this.diningFire.resolved) {
                    this.placeCookInKitchen(npc);
                    return;
                }
                this.moveNPCToRoom(npc, room, x, y);
            },
            openDialog: (text) => this.openDialog(text),
            dialog: () => this.dialog,
            onMonologueEnded: () => {
                this.state = "playing";
            }
        });
        this.struggle = new StruggleDirector(difficulty, {
            player: () => this.player,
            currentRoom: () => this.currentRoom,
            getMurderer: () => this.getMurderer(),
            actionPressed: () => this.input.actionPressed(),
            finishers: () => this.struggleFinishers,
            onBegin: () => {
                this.finale.barricade.cancelPry();
                this.state = "struggling";
            },
            onLost: () => {
                this.gameOverCause = "stabbed";
                // The vignette starts now; the knife lands GAME_OVER_STAB_AT seconds in
                scareSounds.playStab(GAME_OVER_STAB_AT);
                this.onGameOver?.();
            },
            onShovedOff: () => {
                this.state = "playing";
            }
        });
        this.fistFight = new FistFightDirector(difficulty, {
            player: () => this.player,
            currentRoom: () => this.currentRoom,
            getMurderer: () => this.getMurderer(),
            actionPressed: () => this.input.actionPressed(),
            dialog: () => this.dialog,
            murdererSays: (text) => this.murdererSays(text),
            onFightStarted: () => {
                this.state = "fist_fight";
            },
            onLost: () => {
                // Out on the floor — Ytte reaches for the knife after all
                this.gameOverCause = "stabbed";
                scareSounds.playStab(GAME_OVER_STAB_AT);
                this.onGameOver?.();
            },
            onWon: (knockoutText) => {
                this.state = "playing";
                if (this.getMurderer()) this.struggle.meter.beginCatchCooldown();
                this.openDialog(knockoutText);
            }
        });
        this.onMenuRequest = options?.onMenuRequest;
        this.onGameOver = options?.onGameOver;
        this.onVictoryComplete = options?.onVictoryComplete;
        this.input = options?.input ?? new Input();
        this.player = new Player("player", 64, 64, options?.playerSprite ?? DEFAULT_PLAYER_SPRITE);
        this.debugMode = isDebugMode();

        this.rooms = Object.fromEntries(
            Object.entries(this.content.rooms).map(([id, config]) => [
                id,
                createRoomFromConfig(config, undefined, undefined, this.content.rooms)
            ])
        );

        const resolved = resolveActiveStory(options?.storyId);
        if (resolved) {
            this.activeStory = resolved;
            this.clueCatalog = buildClueCatalog(this.activeStory.casePacket.generatedClues);
            applyStoryToRooms(this.rooms, this.activeStory.casePacket, {
                hasClue: (id) => this.clueSystem.hasClue(id)
            });
        }

        this.finale = new FinaleChaseDirector(difficulty, this.activeStory?.casePacket.culpritConfrontationMonologue, {
            player: () => this.player,
            rooms: () => this.rooms,
            currentRoom: () => this.currentRoom,
            getMurderer: () => this.getMurderer(),
            actionHeld: () => this.input.actionHeld(),
            struggle: () => this.struggle.meter,
            dialog: () => this.dialog,
            openDialog: (text) => this.openDialog(text),
            murdererSays: (text) => this.murdererSays(text),
            moveNPCToRoom: (npc, room, x, y) => this.moveNPCToRoom(npc, room, x, y),
            setMode: (mode) => {
                this.state = mode;
            },
            beginStruggle: (murderer) => this.struggle.begin(murderer),
            tryBrawl: (murderer) => {
                if (!this.fistFight.wantsBrawlIn(this.currentRoom.id)) return false;
                this.fistFight.taunt(murderer);
                return true;
            },
            animTime: () => this.decorAnimTime
        });

        this.loadNPCs();
        for (const passage of this.secretPassages) passage.applyDoorState();

        spriteLoader.load().catch((err) => console.error("Failed to load spritesheet:", err));

        this.currentRoom = this.rooms[CASE_STAGE.startRoomId];
        this.syncRoomAmbience();
        const hallCx = Math.floor(this.currentRoom.map.width / 2);
        const hallCy = Math.floor(this.currentRoom.map.height / 2);
        this.player.x = (hallCx - 1) * TILE_SIZE;
        this.player.y = (hallCy - 1) * TILE_SIZE;
        this.roomTransitions.clampPlayerInsideRoom(this.player, this.currentRoom);
        if (this.activeStory) {
            this.roomTitleBanner = createRoomTitleBanner(this.activeStory.title);
        } else {
            this.roomTitleBanner = createRoomTitleBanner(this.getRoomDisplayTitle(CASE_STAGE.startRoomId));
        }
    }

    getActiveStoryId(): string | null {
        return this.activeStory?.id ?? null;
    }

    getActiveStoryTitle(): string | null {
        return this.activeStory?.title ?? null;
    }

    /** True when mid-cutscene / struggle / victory — do not checkpoint. */
    /** Runtime hooks for each scripted scene in `SCENE_IDS`. */
    private readonly scenes: Record<
        SceneId,
        { isComplete(): boolean; isActive(): boolean; setComplete(done: boolean): void; start(): void }
    > = {
        ledger_scare: {
            isComplete: () => this.scares.ledger.complete,
            isActive: () => this.scares.ledger.active,
            setComplete: (done) => {
                this.scares.ledger.complete = done;
            },
            start: () => this.scares.ledger.armAfterDialog()
        },
        attic_scare: {
            isComplete: () => this.scares.attic.complete,
            isActive: () => this.scares.attic.active,
            setComplete: (done) => {
                this.scares.attic.complete = done;
            },
            start: () => this.scares.attic.armAfterDialog()
        },
        confrontation: {
            isComplete: () => this.finale.confrontation.complete,
            isActive: () => this.finale.confrontation.active,
            setComplete: (done) => {
                this.finale.confrontation.complete = done;
                this.finale.confrontation.active = false;
            },
            start: () => this.startMurdererConfrontation()
        }
    };

    /** Trigger clue per scripted scene, from the active story. */
    private get sceneTriggers(): SceneTriggers {
        return this.activeStory?.casePacket.sceneTriggers ?? {};
    }

    private sceneComplete(id: SceneId): boolean {
        return this.scenes[id].isComplete();
    }

    /** Start every unfinished scene triggered by these new clues; returns those started. */
    private triggerScenes(clueIds: readonly string[]): SceneId[] {
        const started = scenesTriggeredBy(this.sceneTriggers, clueIds).filter(
            (id) => !this.scenes[id].isComplete() && !this.scenes[id].isActive()
        );
        for (const id of started) this.scenes[id].start();
        return started;
    }

    canAutosave(): boolean {
        // Mid-scene saves would resume outside the scene; keep the save from the clue pickup.
        if (SCENE_IDS.some((id) => this.scenes[id].isActive())) return false;
        // Same for the finale chase: Continue replays the confrontation from the weapon pickup.
        if (this.finale.loose) return false;
        return (
            this.state === "playing" ||
            this.state === "interacting" ||
            this.state === "confirming" ||
            this.state === "inventory" ||
            this.state === "map"
        );
    }

    snapshotSave(): GameSaveV1 | null {
        const storyId = this.activeStory?.id;
        if (!storyId) return null;
        return {
            version: SAVE_FORMAT_VERSION,
            contentRevision: SAVE_CONTENT_REVISION,
            savedAt: Date.now(),
            storyId,
            difficulty: this.difficulty,
            playerSprite: this.player.getSpriteName(),
            roomId: this.currentRoom.id,
            player: {
                x: this.player.x,
                y: this.player.y,
                facing: this.player.facing
            },
            discoveredClueIds: this.clueSystem.getAllClues(),
            studySecretRevealed: this.studySecret.revealed,
            cellarSecretRevealed: this.cellarSecret.revealed,
            diningFireResolved: this.diningFire.resolved,
            completedScenes: SCENE_IDS.filter((id) => this.sceneComplete(id)),
            accusedMurderer: this.finale.loose,
            cookHiddenAfterDiningScare: this.cookHiddenAfterDiningScare != null,
            brokenAtticWindowIds: getBrokenAtticWindowIds(),
            armorCollapsed: isArmorCollapsed(),
            ballroomWindowScareDone: this.ballroomEggs.windowScareDone,
            chandelierTrapArmed: this.ballroomEggs.chandelierArmed,
            brokenChandelier: getBrokenChandelier(),
            visitedRoomIds: [...this.visitedRooms, this.currentRoom.id]
        };
    }

    /** Persist progress if not mid-cutscene / struggle / victory. */
    autosave(): void {
        if (this.devStaged || !this.canAutosave()) return;
        const snap = this.snapshotSave();
        if (snap) saveGame(snap);
    }

    /** Force-write current snapshot when quitting from a durable state. */
    saveCheckpoint(): void {
        if (this.devStaged || !this.canAutosave()) return;
        const snap = this.snapshotSave();
        if (snap) saveGame(snap);
    }

    /**
     * Dev teleport: stage the story state just before a key scene and put the
     * player beside its trigger (left for you to activate). Never autosaves.
     */
    stageDevMoment(moment: DevTeleportMoment): boolean {
        const base = this.snapshotSave();
        if (!base || !this.rooms[moment.roomId]) return false;
        this.devStaged = true;
        const f = moment.flags;
        this.applySave({
            ...base,
            roomId: moment.roomId,
            discoveredClueIds: [...moment.clues],
            studySecretRevealed: !!f.studySecretRevealed,
            cellarSecretRevealed: !!f.cellarSecretRevealed,
            diningFireResolved: !!f.diningFireResolved,
            completedScenes: [...(f.completedScenes ?? [])],
            accusedMurderer: false,
            cookHiddenAfterDiningScare: !!f.cookHiddenAfterDiningScare,
            brokenAtticWindowIds: [],
            player: { x: 0, y: 0, facing: "down" }
        });
        // Saves never resume mid-chase, so the hunt is switched on after loading
        if (f.finaleChase) this.finale.chase.accusedMurderer = true;
        if (moment.enterFrom) return this.placePlayerEnteringFrom(moment.enterFrom);
        return moment.trigger ? this.placePlayerAtTrigger(moment.trigger) : false;
    }

    /** As if the detective just came through the door from `fromRoomId` (a chasing Ytte follows). */
    private placePlayerEnteringFrom(fromRoomId: string): boolean {
        const exit = this.rooms[fromRoomId]?.exits.find((e) => e.targetRoom === this.currentRoom.id);
        if (!exit) return false;
        this.roomTransitions.placePlayerAfterRoomTransition(
            this.player,
            fromRoomId,
            this.currentRoom,
            exit.spawnX,
            exit.spawnY
        );
        // Ytte will come through the door the detective entered by — not already be waiting here
        const murderer = this.getMurderer();
        const fromRoom = this.rooms[fromRoomId];
        if (murderer && fromRoom && this.currentRoom.npcs.includes(murderer)) {
            this.moveNPCToRoom(murderer, fromRoom, exit.x * TILE_SIZE, exit.y * TILE_SIZE);
        }
        this.handleMurdererAfterRoomChange();
        // A few steps in from the door, so the pursuer arrives behind the detective rather than on top of them
        const { map } = this.currentRoom;
        const cx = (map.width * TILE_SIZE) / 2 - this.player.width / 2;
        const cy = (map.height * TILE_SIZE) / 2 - this.player.height / 2;
        const len = Math.hypot(cx - this.player.x, cy - this.player.y);
        if (len > 0) {
            const stepX = ((cx - this.player.x) / len) * 4;
            const stepY = ((cy - this.player.y) / len) * 4;
            for (let i = 0; i < (TILE_SIZE * 3) / 4; i++) {
                const nx = this.player.x + stepX;
                const ny = this.player.y + stepY;
                if (this.player.wouldCollideAt(nx, ny, map, this.currentRoom.npcs)) break;
                this.player.x = nx;
                this.player.y = ny;
            }
        }
        return true;
    }

    private placePlayerAtTrigger(trigger: NonNullable<DevTeleportMoment["trigger"]>): boolean {
        const room = this.currentRoom;
        const { confirmId, clueId } = trigger;
        const target = room.interactables.find(
            (obj) =>
                (confirmId && obj.confirmId === confirmId) ||
                (clueId &&
                    (obj.clues?.includes(clueId) || obj.collectibleClues?.some((c) => c.clueId === clueId)))
        );
        if (!target) return false;
        const tiles = target.interactionTiles?.length ? target.interactionTiles : target.tiles;
        if (!tiles.length) return false;
        const cx = tiles.reduce((a, t) => a + t.x, 0) / tiles.length;
        const cy = tiles.reduce((a, t) => a + t.y, 0) / tiles.length;
        let best: { x: number; y: number; facing: Facing; d: number } | null = null;
        const facings: Facing[] = ["up", "down", "left", "right"];
        for (let ty = Math.floor(cy) - 5; ty <= Math.ceil(cy) + 5; ty++) {
            for (let tx = Math.floor(cx) - 5; tx <= Math.ceil(cx) + 5; tx++) {
                const x = tx * TILE_SIZE;
                const y = ty * TILE_SIZE;
                if (this.player.wouldCollideAt(x, y, room.map, room.npcs)) continue;
                for (const facing of facings) {
                    this.player.x = x;
                    this.player.y = y;
                    this.player.facing = facing;
                    if (!this.interaction.wouldTarget(this.player, target)) continue;
                    const d = Math.hypot(tx + 1 - cx, ty + 1 - cy) + (facing === "up" ? 0 : 0.01);
                    if (!best || d < best.d) best = { x, y, facing, d };
                }
            }
        }
        if (!best) return false;
        this.player.x = best.x;
        this.player.y = best.y;
        this.player.facing = best.facing;
        return true;
    }

    applySave(save: GameSaveV1): void {
        // Older saves could land mid-finale-chase with Ytte on top of the player.
        // Roll those back to just before picking up the confrontation's trigger clue.
        const rollBackFinale = save.accusedMurderer;
        if (rollBackFinale) {
            save = {
                ...save,
                accusedMurderer: false,
                completedScenes: save.completedScenes.filter((id) => id !== "confrontation")
            };
        }
        const completed = new Set(save.completedScenes);
        this.clueSystem.restoreClues(cluesForRetry(this.sceneTriggers, save.discoveredClueIds, completed));
        this.refreshStoryState();

        if (save.studySecretRevealed) {
            this.studySecret.applyRevealedFromSave();
        }
        if (save.cellarSecretRevealed) {
            this.cellarSecret.applyRevealedFromSave();
        }

        this.diningFire.resolved = save.diningFireResolved;
        for (const id of SCENE_IDS) this.scenes[id].setComplete(completed.has(id));

        setBrokenAtticWindows(save.brokenAtticWindowIds);
        setArmorCollapsed(save.armorCollapsed ?? false);
        if (save.armorCollapsed) applyArmorCollapsedToRooms(this.rooms);
        this.ballroomEggs.restore(
            save.ballroomWindowScareDone ?? false,
            save.chandelierTrapArmed ?? false,
            save.brokenChandelier ?? null
        );

        const confrontationClue = this.sceneTriggers.confrontation;
        const finaleRoom = rollBackFinale && confrontationClue ? this.findRoomWithClue(confrontationClue) : null;
        const room = finaleRoom ?? this.rooms[save.roomId];
        if (!room) return;
        this.visitedRooms = new Set(save.visitedRoomIds ?? []);
        this.currentRoom = room;
        this.placePlayerFromSave(room, save.player.x, save.player.y, save.player.facing);
        if (finaleRoom && confrontationClue) this.placePlayerAtTrigger({ clueId: confrontationClue });
        this.syncRoomAmbience();
        this.roomTitleBanner = createRoomTitleBanner(this.getRoomDisplayTitle(room.id));

        const murderer = this.getMurderer();
        if (save.cookHiddenAfterDiningScare && murderer) {
            this.hideCookAfterDiningScare(murderer);
        } else if (
            save.diningFireResolved &&
            murderer &&
            !save.accusedMurderer &&
            !completed.has("confrontation")
        ) {
            // After dining scare Ytte is either hidden or back in kitchen (post attic).
            if (completed.has("attic_scare")) {
                this.placeCookInKitchen(murderer);
            }
        } else if (completed.has("attic_scare") && murderer && !save.accusedMurderer) {
            this.placeCookInKitchen(murderer);
        }

        this.state = "playing";
        this.refreshStoryState();
    }

    private placePlayerFromSave(
        room: Room,
        x: number,
        y: number,
        facing: "up" | "down" | "left" | "right"
    ): void {
        this.player.x = x;
        this.player.y = y;
        this.player.facing = facing;
        this.roomTransitions.clampPlayerInsideRoom(this.player, room);
        if (!this.player.wouldCollideAt(this.player.x, this.player.y, room.map, room.npcs)) return;

        // Nearest free tile-aligned spot, searched in growing rings around the save position
        const ox = Math.round(this.player.x / TILE_SIZE);
        const oy = Math.round(this.player.y / TILE_SIZE);
        const maxR = Math.max(room.map.width, room.map.height);
        for (let r = 1; r <= maxR; r++) {
            let best: { x: number; y: number; d: number } | null = null;
            for (let ty = oy - r; ty <= oy + r; ty++) {
                for (let tx = ox - r; tx <= ox + r; tx++) {
                    if (Math.max(Math.abs(tx - ox), Math.abs(ty - oy)) !== r) continue;
                    const px = tx * TILE_SIZE;
                    const py = ty * TILE_SIZE;
                    if (px < 0 || py < 0) continue;
                    if (px + this.player.width > room.map.width * TILE_SIZE) continue;
                    if (py + this.player.height > room.map.height * TILE_SIZE) continue;
                    if (this.player.wouldCollideAt(px, py, room.map, room.npcs)) continue;
                    const d = Math.hypot(tx - ox, ty - oy);
                    if (!best || d < best.d) best = { x: px, y: py, d };
                }
            }
            if (best) {
                this.player.x = best.x;
                this.player.y = best.y;
                return;
            }
        }
    }

    private findRoomWithClue(clueId: string): Room | null {
        return (
            Object.values(this.rooms).find((room) =>
                room.interactables.some(
                    (obj) => obj.clues?.includes(clueId) || obj.collectibleClues?.some((c) => c.clueId === clueId)
                )
            ) ?? null
        );
    }

    private getMurdererNpcId(): string {
        return getMurdererNpcId(this.activeStory?.casePacket ?? null);
    }

    /** Officers can end the finale chase and keep calm while the murderer hunts. */
    /** Murderer's display name, restored after hooded disguises. */
    private getMurdererName(): string {
        return this.content.npcs[this.getMurdererNpcId()]?.name ?? "???";
    }

    private getRequiredClueIds(): string[] {
        return getRequiredClueIds(this.activeStory?.casePacket ?? null);
    }

    private getUnlockedIds(): Set<string> {
        const ids = new Set<string>();
        if (this.studySecret.revealed) ids.add("study_secret");
        if (this.cellarSecret.revealed) ids.add("cellar_secret");
        if (this.clueSystem.hasClue(CASE_STAGE.cellarEvidenceClueId)) ids.add(CASE_STAGE.cellarDoorUnlockId);
        return ids;
    }

    private getRoomDisplayTitle(roomId: string): string {
        return this.content.rooms[roomId]?.title ?? roomId.charAt(0).toUpperCase() + roomId.slice(1);
    }

    /** "Current lead" lines for the inventory: where the next clues can be found. */
    private getLeadLines(): string[] {
        if (!this.activeStory) return [];
        const unlocked = this.getUnlockedIds();
        const leads = getInvestigationLeads(
            this.activeStory.casePacket,
            (id) => this.clueSystem.hasClue(id),
            {
                rooms: this.rooms,
                startRoomId: this.currentRoom.id,
                isUnlocked: (id) => isExitUnlocked(id, unlocked)
            },
            this.content.npcs
        );
        return formatInvestigationLeads(leads, (roomId) => this.getRoomDisplayTitle(roomId));
    }

    private refreshStoryState(): void {
        if (!this.activeStory) return;
        applyStoryToRooms(this.rooms, this.activeStory.casePacket, {
            hasClue: (id) => this.clueSystem.hasClue(id)
        });
    }

    private openDialog(text: string): void {
        this.setDialogPages(text);
        this.state = "interacting";
        // Nobody freezes mid-scratch or mid-stride while the dialog is up
        for (const npc of this.currentRoom.npcs) npc.interruptIdle();
    }

    private setDialogPages(text: string): void {
        this.dialog.setPages(text, (name) => this.currentRoom.npcs.find((npc) => npc.name === name)?.id ?? null);
    }

    /** Sprite box of whoever speaks the current page, if they are on screen. */
    private dialogSpeakerBox(speakerId: string): { x: number; y: number; w: number; h: number; labelGap: number } | null {
        if (speakerId === PLAYER_SPEAKER) {
            const h = Math.round(HUMANOID_NATIVE_H * (this.player.width / HUMANOID_NATIVE_W));
            return { x: this.player.x, y: this.player.y + this.player.height - h, w: this.player.width, h, labelGap: 2 };
        }
        const npc = this.currentRoom.npcs.find((n) => n.id === speakerId);
        if (!npc || npc.cutsceneAlpha <= 0.01) return null;
        return { ...npc.getSpriteBox(), labelGap: npc.getShowNameLabel() ? 20 : 2 };
    }

    private updateArmorCollapse(dt: number): void {
        const tick = tickArmorCollapse(dt);
        for (let i = 0; i < Math.min(tick.impacts, 2); i++) armorSounds.playClank();
        if (tick.done) {
            applyArmorCollapsedToRooms(this.rooms);
            this.openDialog(
                "CRASH! The suit of armor comes apart and clatters across the floorboards in pieces.\n\nYou: ...I'm sure it was like that when I got here."
            );
            this.autosave();
        }
    }

    private startMooseLick(): void {
        const mooses = this.currentRoom.interactables.filter((o) => o.spriteName === "stuffed_moose");
        const moose = mooses.find((o) => this.interaction.wouldTarget(this.player, o)) ?? mooses[0];
        if (!moose) return;
        const map = this.currentRoom.map;
        this.mooseRect = furnitureActorFromInteractable(moose, () => 0, {
            width: map.width,
            height: map.height,
            tileAt: (x, y) => map.getTile(x, y)
        }).drawRect;
        this.mooseLick.start(this.player, moose, map, this.currentRoom.npcs);
        this.state = "moose_lick";
    }

    private updateMooseLick(dt: number): void {
        const tick = this.mooseLick.update(dt, this.player);
        if (tick.playLick) mooseSounds.playLick();
        if (tick.done) {
            this.mooseRect = null;
            this.openDialog(CUTSCENE_TEXT.study.mooseLick);
        }
    }

    /** Tongue from the tilted moose's mouth to the player's face, drawn above the player. */
    /** "Eek!" bubbles over bystanders panicking during the murderer chase. */
    private panicBubbleActors(): DepthActor[] {
        const roomW = this.currentRoom.map.width * TILE_SIZE;
        const actors: DepthActor[] = [];
        for (const npc of this.currentRoom.npcs) {
            const shout = npc.isPanicking() ? npc.getPanicShout() : null;
            if (!shout) continue;
            const box = npc.getSpriteBox();
            // Clear the name label when it is shown; clamped so the bubble stays inside the room's top edge
            const tipY = Math.max(30, box.y - (npc.getShowNameLabel() ? 20 : 2));
            actors.push({
                y: box.y,
                height: box.h,
                render: (c) => drawPanicBubble(c, shout, box.x + box.w / 2, tipY, npc.getPanicTime(), 2, roomW - 2)
            });
        }
        return actors;
    }

    private mooseTongueActors(): DepthActor[] {
        const rect = this.mooseRect;
        const ext = this.mooseLick.tongueExtension;
        if (!rect || ext <= 0) return [];
        const sx = rect.w / STUFFED_MOOSE_W;
        const sy = rect.h / STUFFED_MOOSE_H;
        const mouth = stuffedMooseMouth(this.mooseLick.tiltAngle);
        const startX = rect.x + mouth.x * sx;
        const startY = rect.y + mouth.y * sy;
        // Tongue tip slides up the player's cheek from chin to brow
        const face = this.player.getFacePoint(7 - 6 * this.mooseLick.slurp);
        const endX = startX + (face.x - startX) * ext;
        const endY = startY + (face.y - startY) * ext;
        return [{ y: 0, height: 0, render: (ctx) => drawMooseTongue(ctx, startX, startY, endX, endY, sx) }];
    }

    private advanceOrCloseDialog(): void {
        if (this.dialog.nextPage()) return;
        talkSounds.stopDialogue();
        this.dialog.clear();
        this.clueNotification = null;
        this.state = "playing";
        this.dialog.runCloseCallbacks();
        // A queued follow-up (moose lick, brawl) took over the screen
        if (this.state !== "playing") return;
        this.scares.beginArmed();
    }

    /** Finale chase persists across rooms; attic scare ends when you leave. Dining scare cannot be escaped. */
    private handleMurdererAfterRoomChange(): void {
        this.finale.leaveRoom();
        this.chaseField.reset();
        const murderer = this.getMurderer();
        if (!murderer) return;
        murderer.renderOffsetX = 0;
        murderer.renderOffsetY = 0;

        if (this.scares.leaveRoom(murderer)) {
            this.cookHiddenAfterDiningScare = null;
            return;
        }

        this.finale.followIntoRoom(murderer);
    }

    private getClueAssignmentHint(clueId: string): string {
        const assignment = this.activeStory?.casePacket.clueAssignments.find(
            (entry) => entry.clueId === clueId
        );
        return assignment?.hint ?? "You found something important.";
    }

    private grantConfirmClue(clueId: string): void {
        if (this.clueSystem.hasClue(clueId)) {
            this.openDialog(this.getClueAssignmentHint(clueId));
            return;
        }
        this.clueSystem.addClue(clueId);
        this.refreshStoryState();
        if (clueId === CASE_STAGE.safeClueId) {
            this.restoreCookAfterSafeOpened();
        }
        clueSounds.playFound();
        this.clueNotification = { clueId };
        this.openDialog(this.getClueAssignmentHint(clueId));
        this.autosave();
        this.triggerScenes([clueId]);
    }

    private loadNPCs(): void {
        const npcConfigs: Record<string, NPCConfig> = this.content.npcs;
        const baseDialogs = Object.fromEntries(
            Object.entries(npcConfigs).map(([id, config]) => [id, config.dialog])
        );
        this.npcDialogs = this.activeStory
            ? applyStoryDialogOverrides(baseDialogs, this.activeStory.casePacket)
            : baseDialogs;

        for (const [roomId, config] of Object.entries(this.content.rooms)) {
            const room = this.rooms[roomId];
            if (room) spawnRoomNpcs(room, config, npcConfigs);
        }
    }

    private getMurderer(): NPC | null {
        for (const room of Object.values(this.rooms)) {
            const found = room.npcs.find((n) => n.id === this.getMurdererNpcId());
            if (found) return found;
        }
        // Still available while stashed after the dining fire (needed for attic scare).
        if (this.cookHiddenAfterDiningScare?.id === this.getMurdererNpcId()) {
            return this.cookHiddenAfterDiningScare;
        }
        return null;
    }

    private getRoomContainingNPC(npcId: string): Room | null {
        for (const room of Object.values(this.rooms)) {
            if (room.npcs.some((n) => n.id === npcId)) return room;
        }
        return null;
    }

    private getNPCById(npcId: string): NPC | null {
        const room = this.getRoomContainingNPC(npcId);
        return room ? (room.npcs.find((n) => n.id === npcId) ?? null) : null;
    }

    private moveNPCToRoom(npc: NPC, targetRoom: Room, atX: number, atY: number): void {
        for (const room of Object.values(this.rooms)) {
            const idx = room.npcs.indexOf(npc);
            if (idx >= 0) {
                room.npcs.splice(idx, 1);
                break;
            }
        }
        npc.x = atX;
        npc.y = atY;
        targetRoom.npcs.push(npc);
    }

    /** After the dining ledger scare, Ytte vanishes until the attic scare ends. */
    private hideCookAfterDiningScare(murderer: NPC): void {
        for (const room of Object.values(this.rooms)) {
            const idx = room.npcs.indexOf(murderer);
            if (idx >= 0) {
                room.npcs.splice(idx, 1);
                break;
            }
        }
        murderer.clearStun();
        murderer.setChasing(false);
        murderer.setFleeing(false);
        murderer.setSwingingKnife(false);
        this.cookHiddenAfterDiningScare = murderer;
    }

    private placeCookInKitchen(cook: NPC): void {
        const kitchen = this.rooms[CASE_STAGE.kitchenRoomId];
        if (!kitchen) return;
        const placement = this.content.rooms[CASE_STAGE.kitchenRoomId]?.npcs?.find((n) => n.npcId === cook.id);
        const x = (placement ? resolveNpcPlacementTile(placement.x, kitchen.map.width) : 8) * TILE_SIZE;
        const y = (placement ? resolveNpcPlacementTile(placement.y, kitchen.map.height) : 7) * TILE_SIZE;
        cook.clearStun();
        cook.setChasing(false);
        cook.setFleeing(false);
        cook.setSwingingKnife(false);
        cook.setSpriteName(this.scares.attic.complete ? CASE_STAGE.cookBandagedSprite : CASE_STAGE.cookSprite);
        cook.setName(this.getMurdererName());
        cook.setShowNameLabel(true);
        this.moveNPCToRoom(cook, kitchen, x, y);
    }

    private restoreCookAfterSafeOpened(): void {
        const cook = this.cookHiddenAfterDiningScare ?? this.getMurderer();
        this.cookHiddenAfterDiningScare = null;
        if (!cook) return;
        // Already back after attic — nothing to do.
        if (this.getRoomContainingNPC(cook.id)?.id === CASE_STAGE.kitchenRoomId) return;
        this.placeCookInKitchen(cook);
    }

    private startMurdererConfrontation(): void {
        const trigger = this.sceneTriggers.confrontation;
        if (!trigger || !this.clueSystem.hasClue(trigger)) return;
        this.finale.startConfrontation();
    }

    /** Open `text` as the murderer's spoken line. */
    private murdererSays(text: string): void {
        this.openDialog(text);
        const npcCfg = this.content.npcs[this.getMurdererNpcId()];
        talkSounds.startDialogue(
            inferVoiceGender(this.getMurdererNpcId(), npcCfg?.spriteName),
            extractSpokenLine(text, this.getMurdererName())
        );
    }

    /** Special ways to win a struggle, checked in order (see `StruggleFinisher`). */
    private readonly struggleFinishers: readonly StruggleFinisher[] = [
        {
            title: "Into the fire!",
            applies: () => this.scares.hearthShoveReady(),
            run: (murderer) => {
                this.diningFire.begin(murderer);
                this.state = "cutscene";
                return true;
            }
        },
        {
            title: "Out the window!",
            applies: () => this.scares.windowShoveReady(),
            run: (murderer) => {
                this.atticWindow.begin(murderer);
                this.state = "cutscene";
                return true;
            }
        },
        {
            title: STOVE_STRUGGLE_TITLE,
            applies: () => this.finale.stoveInReach() !== null,
            shoveFirst: true,
            run: (murderer, fallSign) => this.finale.tryPanSplash(murderer, fallSign)
        }
    ];

    private openCutsceneDialog(text: string, speakerId: string): void {
        this.setDialogPages(text);
        const npcCfg = this.content.npcs[speakerId];
        talkSounds.startDialogue(
            inferVoiceGender(speakerId, npcCfg?.spriteName),
            extractSpokenLine(text, npcCfg?.name ?? CASE_STAGE.fallbackSpeakerName)
        );
    }

    private resumeChaseAfterStun(npc: NPC): void {
        if (this.finale.resumeAfterStun(npc)) return;
        this.scares.resumeAfterStun(npc);
    }

    isWaitingForVictoryInput(): boolean {
        return this.victory.isWaitingForInput();
    }

    isInventoryOpen(): boolean {
        return this.state === "inventory";
    }

    isMapOpen(): boolean {
        return this.state === "map";
    }

    /** Taps on a floor tab switch floors; any other tap closes the map. */
    handleMapPointer(x: number, y: number): void {
        if (this.state === "map" && this.mapScreen.handlePointer(x, y) === "close") {
            this.state = "playing";
        }
    }

    handleInventoryPointer(x: number, y: number): void {
        if (this.state !== "inventory") return;
        const layout = this.inventoryPanel.getLayoutForHitTest(this.ctx, this.clueSystem, this.clueCatalog);
        const hit = this.inventoryPanel.handlePointer(x, y, this.clueSystem, this.clueCatalog, layout);
        if (hit === "backdrop") {
            this.state = "playing";
        }
    }

    /** A visible door still locked by the story (e.g. wine cellar) that the player is standing at. */
    private lockedExitNearPlayer(): DoorExit | null {
        const unlocked = this.getUnlockedIds();
        const pcx = this.player.x + this.player.width / 2;
        const pcy = this.player.y + this.player.height / 2;
        for (const exit of this.currentRoom.exits) {
            if (!exit.requiresUnlock || exit.skipDoorSprite || exit.interactionOnly) continue;
            if (isExitUnlocked(exit.requiresUnlock, unlocked)) continue;
            const dx = pcx - (exit.x + 0.5) * TILE_SIZE;
            const dy = pcy - (exit.y + 0.5) * TILE_SIZE;
            if (Math.hypot(dx, dy) < TILE_SIZE * 1.75) return exit;
        }
        return null;
    }

    /** Cast for the game over vignette (Ytte as they looked when they caught you, or the chandelier). */
    getGameOverSceneInfo(): GameOverSceneInfo {
        return {
            playerSprite: this.player.getSpriteName(),
            murdererSprite: this.getMurderer()?.getSpriteName() ?? CASE_STAGE.unmaskedSprite,
            cause: this.gameOverCause
        };
    }

    returnToMenuFromVictory(): void {
        this.onVictoryComplete?.();
    }

    /** Modes that own the whole frame: no menu, inventory or map keys. */
    private readonly exclusiveModes: Partial<Record<GameState, (dt: number) => void>> = {
        victory: (dt) => this.victory.update(dt),
        moose_lick: (dt) => this.updateMooseLick(dt),
        armor_collapse: (dt) => this.updateArmorCollapse(dt),
        window_scare: (dt) => this.updateWindowScare(dt),
        chandelier_trap: (dt) => this.updateChandelierTrap(dt),
        cutscene: (dt) => this.updateCutscene(dt)
    };

    /** Modes that still let Esc open the menu. */
    private readonly pausableModes: Partial<Record<GameState, (dt: number) => void>> = {
        map: () => this.mapScreen.handleKeys((k) => this.input.wasPressed(k)),
        inventory: () => this.updateInventory(),
        struggling: (dt) => this.struggle.update(dt),
        barring_door: (dt) => this.finale.updateBarringDoor(dt),
        fist_fight: (dt) => this.fistFight.update(dt),
        pan_splash: (dt) => this.finale.updatePanSplash(dt)
    };

    update(dt: number) {
        this.decorAnimTime += dt;
        if (this.state !== "pan_splash") this.finale.tickEffects(dt);
        atticMice.update(dt, this.currentRoom.id);
        courtyardSeagull.update(dt, this.currentRoom.id);
        this.roomTitleBanner = tickRoomTitleBanner(this.roomTitleBanner, dt);
        this.syncHuntAudio();
        this.ballroomEggs.trackRoom(this.currentRoom.id);
        this.ballroomEggs.tickVisuals(dt);

        const exclusive = this.exclusiveModes[this.state];
        if (exclusive) {
            exclusive(dt);
            return;
        }

        this.lockedDoorHintUntil = Math.max(0, this.lockedDoorHintUntil - dt);
        if (this.handleShellKeys()) return;

        const pausable = this.pausableModes[this.state];
        if (pausable) {
            pausable(dt);
            return;
        }

        if (this.state === "playing" && this.updatePlaying(dt)) return;

        for (const passage of this.secretPassages) {
            const message = passage.update(dt);
            if (message) {
                this.openDialog(message);
                this.autosave();
            }
        }

        if (this.state === "confirming") {
            this.updateConfirm();
        } else if (this.state === "interacting") {
            this.updateDialogInput();
        }
    }

    private updateWindowScare(dt: number): void {
        const tick = this.ballroomEggs.updateScare(dt, this.player);
        if (tick.sting) ballroomSounds.playSting();
        if (tick.dialog) {
            this.openDialog(tick.dialog);
            talkSounds.startDialogue("male", extractSpokenLine(tick.dialog, "Groundskeeper"));
            this.dialog.whenClosed(() => {
                this.ballroomEggs.onScareDialogClosed();
                this.autosave();
            });
        }
    }

    private updateChandelierTrap(dt: number): void {
        const dodge = this.input.actionPressed();
        const tick = this.ballroomEggs.updateTrap(dt, this.player, this.currentRoom.map, this.currentRoom.npcs, dodge);
        if (tick.crash) ballroomSounds.playCrash();
        if (tick.fatal) {
            // No autosave: Continue resumes from before the trap, still armed
            this.state = "playing";
            this.gameOverCause = "chandelier";
            window.setTimeout(() => ballroomSounds.playCrash(), CHANDELIER_GAME_OVER_CRASH_AT * 1000);
            this.onGameOver?.();
            return;
        }
        if (tick.dialog) {
            this.openDialog(tick.dialog);
            this.autosave();
        }
    }

    private updateCutscene(dt: number): void {
        this.lockedDoorHintUntil = Math.max(0, this.lockedDoorHintUntil - dt);
        if (this.atticWindow.active) {
            this.atticWindow.update(dt);
        } else {
            this.diningFire.update(dt);
        }
    }

    /** Esc, inventory and map toggles. Returns true when a key ended the frame. */
    private handleShellKeys(): boolean {
        if (this.state === "map" && this.input.wasPressed("escape")) {
            this.state = "playing";
            return true;
        }

        if (this.input.wasPressed("escape")) {
            if (this.state === "confirming") {
                this.dialog.cancelConfirm();
                this.state = "playing";
                return true;
            }
            talkSounds.stopDialogue();
            this.onMenuRequest?.();
            return true;
        }

        this.visitedRooms.add(this.currentRoom.id);

        if (this.input.wasPressed("i")) {
            if (this.state === "inventory") {
                this.state = "playing";
            } else if (this.state === "playing") {
                this.inventoryPanel.reset();
                this.state = "inventory";
            }
            return true;
        }

        if (this.input.wasPressed("m")) {
            if (this.state === "map") {
                this.state = "playing";
                return true;
            }
            if (this.state === "playing") {
                this.mapScreen.open(this.currentRoom.id, this.visitedRooms);
                this.state = "map";
                return true;
            }
        }
        return false;
    }

    private updateInventory(): void {
        const clues = getInventoryClueIds(this.clueSystem.getAllClues(), this.clueCatalog);
        const layout = this.inventoryPanel.getLayoutForHitTest(this.ctx, this.clueSystem, this.clueCatalog);
        this.inventoryPanel.update(this.input, this.clueSystem, this.clueCatalog, layout.cols, clues.length);
    }

    /** Free roam. Returns true when another mode took over the frame. */
    private updatePlaying(dt: number): boolean {
        this.struggle.meter.tick(dt);
        this.player.update(dt, this.input, this.currentRoom.map, this.currentRoom.npcs, this.currentRoom.interactables);
        this.roomTransitions.tickCooldown(dt);

        if (this.finale.tickChase(dt)) return true;
        this.finale.updateKitchenVault(dt);

        this.scares.tick(dt);

        const bar = this.finale.updateBarricade(dt);

        // At the barred door the action key pries at the bar instead of interacting
        if (this.input.actionPressed() && !bar.inReach && this.handleInteract()) return true;
        if (this.updateRoomNpcs(dt)) return true;

        this.handleRoomTransition();

        if (this.ballroomEggs.checkTrap(this.player, this.currentRoom)) {
            ballroomSounds.playTinkle(CHANDELIER_TREMBLE);
            this.state = "chandelier_trap";
            return true;
        }

        this.updateLockedDoorFeedback(bar.idleAtBar);
        return false;
    }

    /** Returns true when the interaction ended the frame. */
    private handleInteract(): boolean {
        const result = this.interaction.interact(
            this.player,
            this.currentRoom,
            this.npcDialogs,
            this.content.npcs,
            // While Ytte hunts you nobody stops to chat — only the police can end it
            this.finale.loose ? (npc) => this.victory.isPolice(npc.id) : undefined
        );

        if (!result) {
            const windowEgg = this.ballroomEggs.interactWindow(
                this.player,
                this.currentRoom,
                this.currentRoom.map,
                this.currentRoom.npcs
            );
            if (windowEgg === "scare") {
                this.state = "window_scare";
                return true;
            }
            if (windowEgg === "look") {
                this.openDialog(WINDOW_LOOK_TEXT);
                return true;
            }
            return false;
        }

        if (result.confirmation) {
            const confirmHint = shouldShowTouchControls()
                ? "Tap Interact to confirm    Tap Menu to cancel"
                : "E — Yes    Esc — No";
            this.dialog.openConfirm(result.confirmation, confirmHint);
            this.state = "confirming";
            return true;
        }

        // Either officer ends the chase instead of chatting
        if (this.victory.tryArrest(result.speakerId, this.finale.loose)) return true;

        this.openDialog(result.description);
        if (result.interactionSound === "piano") pianoSounds.playChord();
        if (result.interactionSound === "harp") harpSounds.playGlissando();
        if (result.interactionSound === "moose_lick") this.dialog.whenClosed(() => this.startMooseLick());
        if (result.clues.length > 0) {
            clueSounds.playFound();
            this.clueNotification = { clueId: result.clues[0] };
            this.refreshStoryState();
            this.autosave();
            // The confrontation opens its own dialog in place of the clue text
            if (this.triggerScenes(result.clues).includes("confrontation")) return true;
        }
        if (result.speakerId && result.speaker) {
            const npcCfg = this.content.npcs[result.speakerId];
            const spokenLine = extractSpokenLine(result.description, result.speaker);
            talkSounds.startDialogue(inferVoiceGender(result.speakerId, npcCfg?.spriteName), spokenLine);
        }
        return false;
    }

    /** Returns true when a chasing NPC caught the player. */
    private updateRoomNpcs(dt: number): boolean {
        const playerCenterX = this.player.x + this.player.width / 2;
        const playerCenterY = this.player.y + this.player.height / 2;
        const murdererLoose = this.finale.loose;
        const murdererId = this.getMurdererNpcId();
        const { map, npcs } = this.currentRoom;
        if (npcs.some((npc) => npc.isChasing())) {
            this.chaseField.update(dt, map, this.player.x, this.player.y, this.player.width, this.player.height);
        }
        const idleObstacles = [this.player, ...npcs];
        for (const npc of npcs) {
            // Bystanders wave in panic while the murderer hunts you; police keep their composure
            npc.setPanicking(murdererLoose && npc.canPanic() && npc.id !== murdererId && !this.victory.isPolice(npc.id));
            npc.tickPanic(dt);
            // Ytte stays put while a scare or the finale has him on a script
            const scripted = npc.id === murdererId && (murdererLoose || this.scares.active);
            if (
                npc.canIdle() &&
                !scripted &&
                !npc.isPanicking() &&
                !npc.isChasing() &&
                !npc.isFleeing() &&
                !npc.isStunned()
            ) {
                npc.updateIdle(dt, map, idleObstacles);
            } else {
                npc.interruptIdle();
            }
            if (npc.tickStun(dt)) {
                this.resumeChaseAfterStun(npc);
            }
            if (npc.isChasing()) {
                npc.updateChase(dt, playerCenterX, playerCenterY, map, this.chaseField);
                if (this.struggle.canCatch() && this.finale.chase.npcOverlapsPlayer(this.player, npc)) {
                    this.struggle.begin(npc);
                    return true;
                }
            }
        }
        return false;
    }

    /** Rattle once when the player first bumps a locked, barred or scare-sealed door. */
    private updateLockedDoorFeedback(atBarredDoor: boolean): void {
        let atLockedDoor = atBarredDoor;
        const lockedExit = this.lockedExitNearPlayer();
        if (lockedExit) {
            atLockedDoor = true;
            this.lockedDoorHintUntil = 0.5;
            this.lockedExitHint = `The ${this.getRoomDisplayTitle(lockedExit.targetRoom)} door is locked.`;
        }
        if (this.scares.playerAtSealedEdge()) {
            this.lockedDoorHintUntil = 0.5;
            atLockedDoor = true;
        }
        if (atLockedDoor && !this.atLockedDoor) doorSounds.playLockedRattle();
        this.atLockedDoor = atLockedDoor;
    }

    private updateConfirm(): void {
        if (this.input.anyPressed("escape", "n")) {
            this.dialog.cancelConfirm();
            this.state = "playing";
            return;
        }
        if (!this.input.anyPressed("y", "enter", "e", " ") || !this.dialog.advanceConfirm()) return;

        const pending = this.dialog.takeConfirmation();
        if (pending && isTransitionConfirm(pending.id)) {
            this.transitionViaInteractionExit(targetRoomFromTransitionConfirm(pending.id));
            this.state = "playing";
            return;
        }
        const handled = pending
            ? runPuzzleConfirm(pending.id, {
                  study_secret: () => {
                      this.studySecret.startReveal();
                      this.state = "playing";
                  },
                  cellar_secret: () => {
                      this.cellarSecret.startReveal();
                      this.state = "playing";
                  },
                  armor_shake: () => {
                      if (isArmorCollapsed()) {
                          this.state = "playing";
                          return;
                      }
                      startArmorCollapse();
                      armorSounds.playRattle();
                      this.state = "armor_collapse";
                  }
              })
            : false;
        if (!handled && pending?.grantsClueId) {
            // Chests and cabinets: the story put a clue behind this prompt
            this.grantConfirmClue(pending.grantsClueId);
        } else if (!handled) {
            this.state = "playing";
        }
    }

    private updateDialogInput(): void {
        if (!this.input.actionPressed()) return;
        if (this.dialog.hasMorePages) {
            this.advanceOrCloseDialog();
            return;
        }
        if (this.finale.confrontation.active) {
            this.finale.advanceConfrontation();
            return;
        }
        if (this.scares.advanceMonologue()) return;
        this.advanceOrCloseDialog();
    }

    private transitionViaInteractionExit(targetRoomId: string): void {
        const exit = this.currentRoom.exits.find((e) => e.interactionOnly && e.targetRoom === targetRoomId);
        const nextRoom = this.rooms[targetRoomId];
        if (!exit || !nextRoom) return;
        this.roomTransitions.roomTransitionCooldown = 0.65;
        this.enterRoom(nextRoom, exit.spawnX, exit.spawnY);
    }

    private handleRoomTransition(): void {
        const unlocked = this.getUnlockedIds();
        const roomId = this.currentRoom.id;
        const transition = this.roomTransitions.checkTransition(
            this.player,
            this.currentRoom,
            this.rooms,
            (exit) =>
                this.secretPassages.some((p) => p.isExitBlocked(roomId, exit.targetRoom)) ||
                this.scares.locksCurrentRoom() ||
                this.finale.isExitBarred(roomId, exit) ||
                !isExitUnlocked(exit.requiresUnlock, unlocked)
        );
        if (transition) this.enterRoom(transition.nextRoom, transition.spawnX, transition.spawnY);
    }

    private enterRoom(nextRoom: Room, spawnX: number, spawnY: number): void {
        const fromRoomId = this.currentRoom.id;
        this.currentRoom = nextRoom;
        this.syncRoomAmbience();
        this.roomTransitions.placePlayerAfterRoomTransition(this.player, fromRoomId, nextRoom, spawnX, spawnY);
        this.roomTitleBanner = createRoomTitleBanner(this.getRoomDisplayTitle(nextRoom.id));
        this.handleMurdererAfterRoomChange();
        this.autosave();
    }

    private syncRoomAmbience(): void {
        // The dining fireplace stays cold after the fire
        fireplaceAmbience.syncForRoom(
            this.currentRoom,
            !(this.currentRoom.id === DINING_FIRE_STAGE.roomId && this.diningFire.resolved)
        );
        gardenAmbience.syncForRoom(this.currentRoom);
        kitchenAmbience.syncForRoom(this.currentRoom);
        atticMice.syncForRoom(this.currentRoom.id);
        courtyardSeagull.syncForRoom(this.currentRoom.id);
        this.syncHuntAudio();
    }

    /** Psycho tension bed while the murderer is hunting (finale or scare chase). */
    private syncHuntAudio(): void {
        huntTension.sync(this.isKillerHunting());
    }

    private isKillerHunting(): boolean {
        if (this.state === "victory" || this.state === "cutscene") return false;
        // Entire finale after accusation (head-start, chase, stun, struggle).
        if (this.finale.loose) return true;
        // Room scares: hunting once monologue ends (chase imminent or active).
        if (this.scares.hunting) return true;
        const murderer = this.getMurderer();
        return murderer?.isChasing() === true;
    }

    render(ctx: CanvasRenderingContext2D) {
        if (this.state === "fist_fight") {
            this.fistFight.render(ctx, this.decorAnimTime, !this.diningFire.resolved, shouldShowTouchControls());
            return;
        }
        if (this.state === "map") {
            this.visitedRooms.add(this.currentRoom.id);
            this.mapScreen.render(
                ctx,
                this.rooms,
                this.visitedRooms,
                this.currentRoom.id,
                (id) => this.getRoomDisplayTitle(id),
                this.decorAnimTime
            );
            return;
        }
        if (this.state === "inventory") {
            this.inventoryPanel.render(ctx, this.clueSystem, this.clueCatalog, this.getLeadLines());
            return;
        }

        const roomPixelW = this.currentRoom.map.width * TILE_SIZE;
        const roomPixelH = this.currentRoom.map.height * TILE_SIZE;
        const needsCentering =
            roomPixelW < ctx.canvas.width || roomPixelH < ctx.canvas.height;

        ctx.fillStyle = "#222";
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

        const offset = needsCentering
            ? roomViewportOffset(
                  ctx.canvas.width,
                  ctx.canvas.height,
                  this.currentRoom.map.width,
                  this.currentRoom.map.height
              )
            : { x: 0, y: 0 };
        ctx.save();
        ctx.translate(offset.x, offset.y);

        const crateKey = this.clueSystem.hasClue(CASE_STAGE.cellarEvidenceClueId)
            ? []
            : crateKeyActors(this.currentRoom, CASE_STAGE.bloodCrateId, this.decorAnimTime);

        renderRoomScene(ctx, this.currentRoom, {
            getAnimTime: () => this.decorAnimTime,
            getMooseTilt: () => this.mooseLick.tiltAngle,
            wallOverlay: (c) => this.ballroomEggs.renderWindow(c, this.currentRoom),
            floorDecals: (c) => {
                this.diningFire.drawFloor(c);
                this.ballroomEggs.drawFloor(c, this.currentRoom);
            },
            extraActors: [this.player, ...this.finale.worldActors(), ...this.diningFire.worldActors(), ...crateKey],
            extraOverheadActors: [
                ...atticMice.getActors(() => this.decorAnimTime),
                ...courtyardSeagull.getActors(),
                ...this.diningFire.overheadActors(),
                ...this.mooseTongueActors(),
                ...this.ballroomEggs.overheadActors(this.player),
                ...this.panicBubbleActors(),
                ...this.finale.overheadActors()
            ],
            skipClear: needsCentering
        });

        for (const passage of this.secretPassages) passage.render(ctx, this.currentRoom.id);

        if (this.debugMode) {
            renderDebugOverlay(ctx, this.player, this.currentRoom, this.clueSystem);
        }

        ctx.restore();

        this.diningFire.drawOverlay(ctx);

        const page = this.dialog.page;
        if (page) {
            const segment = this.dialog.segment;
            const box = segment?.speakerId ? this.dialogSpeakerBox(segment.speakerId) : null;
            if (box) {
                drawDialogBubble(ctx, page.split("\n"), {
                    cx: offset.x + box.x + box.w / 2,
                    aboveY: offset.y + box.y - box.labelGap,
                    belowY: offset.y + box.y + box.h + 2,
                    showContinue: this.dialog.hasMorePages,
                    time: this.decorAnimTime
                });
            } else {
                // Speaker off screen (or narration): classic box, name restored
                const text = segment?.speakerId && segment.speakerName
                    ? `${segment.speakerName}: ${page}`
                    : page;
                drawMessageBox(ctx, text, {
                    pageIndex: this.dialog.pageIndex,
                    pageCount: this.dialog.pageCount
                });
            }
        }

        const confirmPage = this.dialog.confirmPage;
        if (this.state === "confirming" && confirmPage) {
            drawMessageBox(ctx, confirmPage, {
                pageIndex: this.dialog.confirmPageIndex,
                pageCount: this.dialog.confirmPageCount
            });
        }

        if (this.clueNotification) {
            renderClueNotification(ctx, this.clueNotification.clueId, this.clueCatalog);
        }

        if (this.roomTitleBanner) {
            drawRoomTitleBanner(ctx, this.roomTitleBanner);
        }

        drawAccusationBlink(
            ctx,
            Math.max(
                this.finale.chase.redBlinkRemaining,
                this.scares.redBlinkRemaining
            )
        );

        if (this.state === "chandelier_trap" && this.ballroomEggs.dodgeWindowOpen) {
            drawActionHint(ctx, shouldShowTouchControls() ? "The chandelier! Tap Interact to dodge!" : "The chandelier! Press E to dodge!");
        }

        if (this.state === "struggling") this.struggle.drawHud(ctx);

        if (this.state === "playing") this.finale.drawHud(ctx);

        if (this.state === "playing" && this.lockedExitHint && this.lockedDoorHintUntil > 0) {
            drawActionHint(ctx, this.lockedExitHint);
        } else if (this.lockedDoorHintUntil <= 0) {
            this.lockedExitHint = null;
        }

        if (this.state === "playing") this.scares.drawHud(ctx, this.lockedDoorHintUntil > 0);

        this.victory.drawOverlay(ctx);
    }
}
