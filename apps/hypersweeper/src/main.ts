import { Vector2, Vector3 } from "three";
import "./ui/styles.css";
import {
  ACHIEVEMENTS,
  ACHIEVEMENTS_BY_ID,
  loadProgress,
  measureOf,
  recordWin,
  unlockedAt,
  wonModes,
  type Achievement,
} from "./achievements";
import { setAnalyticsEnabled, trackGame, trackMigration } from "./analytics";
import { clipBoard, tellClip } from "./appClip";
import { cloudRecordSupported, startCloudRecord, syncCloudRecord } from "./cloudRecord";
import { migrationIn, takeMigration } from "./migration";
import { CUSTOM_DIFFICULTY, type MigrationOutcome } from "./analyticsEvent";
import { subscribeFavourites } from "./favourites";
import type { PreviousState, StartTrigger } from "./analyticsEvent";
import { applyWebAppIcon, nativeAppIcon, setAppIcon, type AppIconKey } from "./appIcon";
import {
  playSound,
  setSoundPreset,
  setSoundScale,
  setSoundVolume,
  soundChoice,
  soundScale,
  soundVolume,
  unlockAudio,
} from "./audio/sound";
import { isBoard3D, pansHyperbolically, type CellId, type SymmetryId } from "@tiling/geometry";
import { fairnessOf, modeFairness } from "./modes/fairness";
import { gameCenterSupported, reportUnlocks, startGameCenter } from "./gameCenter";
import { hasMode } from "./modes/presets";
import { isRandomKind, randomKindOf, randomMode } from "./modes/randomBoard";
import { hasDifficulty } from "./config/screens";
import { haptic, setHapticsEnabled } from "./haptics";
import { boardLinkQuery, parseBoardLink } from "./link";
import { setMenuBarDifficulty, startMenuBar } from "./menuBar";
import { GameSession } from "./session";
import { noteWinForReview } from "./review";
import { shareBoard } from "./share";
import { attachControls, blockBrowserZoom } from "./input/controls";
import { effectsOn, type QualityPref } from "./render/quality";
import { clampHoldMs } from "./input/hold";
import { BoardRenderer, initialOrientation, KEY_ROTATE_STEP } from "./render/renderer";
import { bestTimes, recordTime, type ScoreEntry } from "./leaderboard";
import { boardFacts } from "./ui/boardFacts";
import { BoardInfo } from "./ui/boardInfo";
import { openCustomDialog } from "./ui/customDialog";
import { openInfoDialog } from "./ui/infoDialog";
import { symmetryPictures } from "./ui/symmetryIcon";
import { boardConditions, Hud } from "./ui/hud";
import { Menu } from "./ui/menu";
import type { ModalHandle } from "./ui/modal";
import { openScoreDialog } from "./ui/scoreDialog";
import { customSetup, presetOf, type CustomSetup } from "./modes/custom";
import type { SettingsHost } from "./ui/settings";
import { boardStyleKey, cellStyle } from "./render/cellStyle";
import { applyTheme, onSchemeChange, theme, type SchemePref } from "./ui/theme";
import { setIconPalette } from "./ui/icons";
import {
  animationsEnabled,
  loadSettings,
  saveSettings,
  subscribeSettings,
  type Settings,
} from "./settings";
import { installTestHook } from "./testHook";

/** The settings, with the icon the iOS app actually wears in place of the
 * stored one: there the OS is the record of it, and a reinstall or a restored
 * backup can leave the two apart. Everywhere else, the stored one is all there
 * is. */
function withShellIcon(settings: Settings): Settings {
  const icon = nativeAppIcon();
  return icon ? { ...settings, appIcon: icon } : settings;
}

/** Zoom step for one press of the +/- keys. */
const ZOOM_KEY_STEP = 1.3;
/** How far one press of an arrow key or a pan arrow drags a hyperbolic board,
 * in CSS pixels at the centre of the view — a little under half the central
 * cell on a phone. */
const KEY_PAN_STEP = 40;

/** How long the record dialog waits after a win, so the board's win wave and
 * the flags cascading in are seen before a card covers them. Skipped when
 * animations are off — there is then nothing to wait for, and e2e runs with
 * them off. */
const RECORD_DIALOG_DELAY_MS = 1100;

/** The test seam's cut-off for a cell that faces the camera: the cosine
 * between the face normal and the direction to the camera must be above
 * this (about 0.3° from edge-on). See `cellScreenXY`. */
const EDGE_ON_COS = 0.005;

// App bootstrap: menu launches a ported board; deep links start one directly;
// input drives reveal/flag/chord (and, on 3D boards, drag/arrow-key rotation)
// through the GameSession; the HUD and menu render from the shared UI-screen
// config; the test seam is exposed.
class App {
  private readonly renderer: BoardRenderer;
  private readonly hud: Hud;
  private readonly menu: Menu;
  private readonly boardInfo: BoardInfo;
  private session: GameSession | null = null;
  private screen: "menu" | "game" = "menu";
  private flagMode = false;
  private hovered: CellId | null = null;
  /** The record window, while it is up. */
  private scoreDialog: ModalHandle | null = null;
  /** The info window (what this board is), while it is up. */
  private infoDialog: ModalHandle | null = null;
  /** The window a board opens while the difficulty row is on Custom. */
  private customDialog: ModalHandle | null = null;
  /** Its pending open (the delay that lets the win animation play), so a
   * restart or a walk back to the menu during that window cancels it rather
   * than popping a card over the next board. */
  private scoreDialogTimer = 0;
  /** Whether this game's outcome has been through the leaderboard. One win is
   * one record: `afterMove` runs on every move, and the timer tick and any
   * further clicks on a finished board must not file it again. */
  private scored = false;
  /** Whether this game's ending has been reported (analytics.ts). Its own
   * guard rather than `scored`: that one is the leaderboard's and a *loss*
   * must not consume it — a loss is reported here and files no record. */
  private tracked = false;
  /** Whether this game's win has been through the achievements record. Its own
   * guard for the same reason `tracked` is: one game earns its unlocks once,
   * whatever else clicks or ticks afterwards. */
  private counted = false;
  /** What the win that is being reported just unlocked, for the card
   * `checkRecord` puts up a moment later. */
  private unlocked: Achievement[] = [];
  /** Whether the board on screen was *dealt* rather than chosen — the home
   * page's Flat, 3D and Hyperbolic rows, the header's die, the win window's
   * New board. It is what that window highlights on (ui/scoreDialog.ts): a
   * board the player picked is one they came for, a dealt one is a step in a
   * wander through the catalogue. It sticks to the board, so replaying a dealt board with Play
   * again or the smiley does not turn it into a chosen one — the highlight
   * would otherwise move between two wins on the same board. */
  private dealtAtRandom = false;
  /** How the board on screen was dealt, and what the board before it was doing
   * at the time — set by `startGame` and repeated on the `end` event, so a win
   * rate can be read per start reason (docs/agents/metrics.md).
   *
   * Deliberately *not* `dealtAtRandom`, which answers a different question and
   * would give the wrong answer to this one: that flag sticks to the board so
   * the win card highlights consistently, where this records the move actually
   * made — replaying a dealt board is `again`, not `random`. */
  private trigger: StartTrigger = "menu";
  private from: PreviousState = "";
  /** Stored preferences (theme, difficulty, animations, cell style) — the
   * app's only persisted state. */
  private settings: Settings = withShellIcon(loadSettings());
  /** The one board an App Clip plays, or `null` in the app proper (appClip.ts).
   * A clip has no menu, no way home and no other board: it opens this, and
   * every route that would leave it is closed. */
  private readonly clip: string | null = clipBoard();
  // Board animations honour the OS reduced-motion setting unless the settings
  // screen overrides it; the `window.__ms.animations(false)` test seam overrides
  // both for deterministic e2e.
  private animationsEnabled = animationsEnabled(this.settings.animations);
  /** An offscreen element kept at the height of the top safe-area inset
   * (`--safe-top`), the one CSS length `resolveHeight` has to read back. */
  private readonly insetProbe: HTMLElement;
  /** True for a home-screen/standalone launch, the only place the status-bar
   * shortfall `resolveHeight` corrects can happen. An ordinary browser tab is
   * left alone: there a viewport shorter than the screen is just the toolbar,
   * genuinely covering that strip — `tests/e2e/layout.spec.ts` pins the board
   * sitting above it. */
  private readonly standalone: boolean =
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ui: HTMLElement,
  ) {
    this.paintTheme(); // before anything measures or paints
    applyWebAppIcon(this.settings.appIcon);
    setSoundPreset(this.settings.sound);
    setSoundScale(this.settings.soundScale);
    setSoundVolume(this.settings.volume);
    setHapticsEnabled(this.settings.haptics);
    setAnalyticsEnabled(this.settings.analytics);
    // A browser will not let audio start outside a user gesture, so the
    // context is built on the player's first click or key — whatever it is.
    unlockAudio();
    this.insetProbe = document.createElement("div");
    this.insetProbe.setAttribute(
      "style",
      "position:fixed; top:0; left:0; width:0; height:var(--safe-top); " +
        "visibility:hidden; pointer-events:none;",
    );
    document.body.append(this.insetProbe);
    this.syncViewport(); // size the layout box before anything measures it
    this.renderer = new BoardRenderer(canvas);
    this.syncMotion(); // before the menu's first page rises in
    this.hud = new Hud(
      (action) => this.onAction(action),
      // Neither leads anywhere in a clip; their slots are held open as space.
      this.clip ? new Set(["back", "random"]) : undefined,
    );
    // The menu glyphs are baked strings. Before `new Menu` below, because an icon is
    // a string of SVG with its colours baked in and the menu asks for them as it
    // renders.
    setIconPalette(theme(this.settings.theme).icons);
    this.menu = new Menu(
      // Flat and 3D deal a board; every other row names one.
      (sel) => {
        if (sel.custom) {
          this.showCustomDialog(sel.mode, sel.difficulty);
          return;
        }
        this.startGame(sel.mode, sel.difficulty, {
          trigger: sel.random ? "random" : "menu",
          ...(sel.random ? { dealtAtRandom: true } : {}),
        });
      },
      this.settingsHost(),
    );
    this.boardInfo = new BoardInfo((action) => this.onAction(action));
    // Caption after the header in the flex column (it reads as part of the
    // header block, and the board is framed below both); the hint is positioned
    // over the board, so its place in the column does not matter.
    ui.append(this.hud.root, this.boardInfo.caption, this.menu.root, this.boardInfo.hint);
    // The board's name goes *behind* the canvas rather than in the `#ui`
    // column: both are fixed layers with no z-index, so tree order decides, and
    // the canvas is transparent. That is the whole mechanism — a board zoomed
    // over the name simply covers it, and the name costs the board no height.
    canvas.before(this.boardInfo.nameLayer);
    this.hud.root.hidden = true;

    window.addEventListener("resize", () => this.onResize());
    window.addEventListener("orientationchange", () => this.onResize());
    // A mobile browser grows and shrinks its own chrome without ever resizing
    // the window; the visual viewport is what reports it (see syncViewport).
    // Both of its events matter: `resize` is the chrome changing size, `scroll`
    // is the visible viewport moving *within* the layout one — which is what
    // the toolbars sliding in and out does, and what `--app-top` tracks.
    window.visualViewport?.addEventListener("resize", () => this.onResize());
    window.visualViewport?.addEventListener("scroll", () => this.onResize());
    // The header can change height with no resize at all: in a WKWebView the
    // safe-area inset it pads itself by (`env(safe-area-inset-top)`) arrives
    // after the first layout, so a board opened at boot — the App Clip's —
    // was framed, and its name placed, as if the header had no notch to clear.
    // `onResize` touches neither the header nor the caption's size, so this
    // cannot feed itself. The border box, because that inset is *padding*: the
    // default content box does not change when it lands, and nothing fires.
    new ResizeObserver(() => {
      if (this.screen === "game") this.onResize();
    }).observe(this.hud.root, { box: "border-box" });
    window.addEventListener("keydown", (e) => this.onKey(e));
    window.addEventListener("hypersweeper:command", (e) =>
      this.onCommand((e as CustomEvent<unknown>).detail),
    );
    attachControls(canvas, {
      pick: (ndc) => this.renderer.pick(ndc),
      onTap: (cell) => this.onTap(cell),
      // A long press is only ever armed for a touch or a pen (see
      // controls.ts), so this is the one flag the player cannot see land — and
      // the hold that placed it is how long its landing then takes.
      onLongPress: (cell) => this.flag(cell, this.settings.holdToFlagMs),
      holdMs: () => this.settings.holdToFlagMs,
      onSecondary: (cell) => this.flag(cell),
      onHover: (cell) => this.hover(cell),
      rotates: () => this.screen === "game" && (this.session?.is3d ?? false),
      onRotate: (dx, dy) => this.rotate(dx, dy),
      // A zoomed-in flat board is dragged around, and a hyperbolic one at any
      // zoom (it moves by an isometry of the disc or the half-plane, which
      // needs no overhang); a 3D one is rotated instead (two fingers still pan
      // it).
      pans: () =>
        this.screen === "game" &&
        !(this.session?.is3d ?? false) &&
        (this.renderer.zoom > 1 || this.renderer.hyperbolicPans),
      onPan: (dx, dy, x, y) => this.pan(dx, dy, x, y),
      onZoom: (factor, x, y) => this.zoom(factor, x, y),
      // The wheel walks the ring; with shift held it rolls round the tube, on
      // the boards that have one.
      scrolls: (id) => this.screen === "game" && (this.session?.has(id) ?? false),
      onScroll: (id, direction) => this.move(id, direction),
      onPress: (cell) => {
        if (this.screen !== "game" || this.flagMode) cell = null;
        this.session?.press(cell);
        this.renderer.markDirty();
      },
      onRotateStart: () => this.renderer.beginDrag(),
      onRotateEnd: () => this.renderer.endDrag(),
      onFling: (vx, vy) => {
        if (this.screen === "game" && this.session?.is3d) this.renderer.flingBy(vx, vy);
      },
    });
    // The board has its own bounded zoom, so the browser's page zoom is only
    // ever a trap here (see blockBrowserZoom).
    blockBrowserZoom();
    subscribeSettings((s) => this.adoptSettings(s));
    // A star set in another tab, or merged in from another device's iCloud
    // record, has to show on the menu (its Favourites section and the stars).
    subscribeFavourites(() => this.menu.refresh());
    // The colour scheme may be the device's rather than a stored choice, and a
    // phone switches itself at dusk. Nothing else notices, so the page would sit
    // on the wrong palette until the next reload.
    onSchemeChange(() => {
      if (this.settings.scheme === "auto") this.paintTheme();
    });
    this.syncMotion();
    this.renderer.setEffects(effectsOn(this.settings.quality, this.renderer.capable));
    this.renderer.start();
    window.setInterval(() => this.tickTimer(), 250);

    this.installSeam();
    // Sign in to Game Center and catch it up with the record. Only the app
    // proper carries the plugin, so this is a no-op everywhere else.
    startGameCenter();
    // Merge the record with iCloud's, where the App Store builds keep it in
    // step across devices and through a reinstall. Also the app's alone.
    startCloudRecord();
    // The board and difficulty items of the Mac and iPad menu bar. The app's
    // alone too: the clip opens one board and leads nowhere else.
    if (!this.clip) startMenuBar(this.settings.difficulty);
    if (this.clip) this.startGame(this.clip, this.settings.difficulty, { trigger: "link" });
    else if (!this.startFromDeepLink()) this.showMenu();
    requestAnimationFrame(() => document.body.setAttribute("data-ready", "1"));
  }

  // -- settings --------------------------------------------------------------

  /** The live view of the preferences the settings page reads and writes.
   * Getters rather than a snapshot, so a page re-render after a change sees the
   * new value. */
  private settingsHost(): SettingsHost {
    const app = this;
    return {
      get theme() {
        return app.settings.theme;
      },
      get shape() {
        return app.settings.shape;
      },
      get scheme() {
        return app.settings.scheme;
      },
      get difficulty() {
        return app.settings.difficulty;
      },
      get custom() {
        return app.settings.custom;
      },
      get animations() {
        return app.settings.animations;
      },
      get sound() {
        return app.settings.sound;
      },
      get soundScale() {
        return app.settings.soundScale;
      },
      get volume() {
        return app.settings.volume;
      },
      get haptics() {
        return app.settings.haptics;
      },
      get holdToFlagMs() {
        return app.settings.holdToFlagMs;
      },
      get backgrounds() {
        return app.settings.backgrounds;
      },
      get gloss() {
        return app.settings.gloss;
      },
      get pins() {
        return app.settings.pins;
      },
      get extraControls() {
        return app.settings.extraControls;
      },
      get analytics() {
        return app.settings.analytics;
      },
      get quality() {
        return app.settings.quality;
      },
      get appIcon() {
        return app.settings.appIcon;
      },
      get qualityAuto() {
        return app.renderer.capable;
      },
      setTheme: (key) => this.setTheme(key),
      setShape: (key) => this.setShape(key),
      setScheme: (pref) => this.setScheme(pref),
      setDifficulty: (key) => this.setDifficulty(key),
      setCustom: (on) => this.setCustom(on),
      setAnimations: (pref) => this.setAnimations(pref),
      setSound: (key) => this.setSound(key),
      setSoundScale: (key) => this.setSoundScale(key),
      setVolume: (level) => this.setVolume(level),
      setHaptics: (on) => this.setHaptics(on),
      setHoldToFlag: (ms) => this.setHoldToFlag(ms),
      setBackgrounds: (on) => this.setBackgrounds(on),
      setGloss: (on) => this.setGloss(on),
      setPins: (on) => this.setPins(on),
      setExtraControls: (on) => this.setExtraControls(on),
      setAnalytics: (on) => this.setAnalytics(on),
      setQuality: (pref) => this.setQuality(pref),
      setAppIcon: (key) => this.setAppIcon(key),
    };
  }

  /** Paint the theme for what is on screen. The chrome half is the theme alone;
   * the page half also depends on the board, since under every theme the page
   * follows that board's own tiling (ui/backgroundPattern.ts). Everything that
   * repaints the theme goes through here so the mode is never forgotten — a
   * theme switch or a change synced from another tab has to keep the pattern of
   * the board still on screen. */
  private paintTheme(): void {
    // The pattern is opt-in, so what the setting withholds is the *mode*: with
    // no board named there is nothing for the page to follow, which is the
    // same state the menu is in.
    const following = this.settings.backgrounds && this.screen === "game";
    applyTheme(
      this.settings.theme,
      this.settings.scheme,
      following ? (this.session?.mode ?? null) : null,
    );
  }

  private setTheme(key: string): void {
    this.settings = { ...this.settings, theme: key };
    saveSettings(this.settings);
    // The canvas is transparent, so CSS repaints the field too. The board half
    // of a theme (what its cells are *coloured* in) is baked into a mesh, so
    // that half takes effect on the next board — which is every board from
    // here, since the theme picker is only reachable from the menu.
    this.paintTheme();
    // The menu glyphs are baked strings, so they need repainting and the menu
    // needs re-rendering — the theme picker is itself a menu page, so the rows
    // behind it are on screen while this happens.
    setIconPalette(theme(key).icons);
    this.menu.refresh();
  }

  /** Pick how the board's cells are cut. Nothing on screen has to change: the
   * page and the chrome are the theme's, and a cut is baked into a mesh, so
   * this lands on the next board exactly as a theme's board colours do (the
   * picker page says so). */
  private setShape(key: string): void {
    this.settings = { ...this.settings, shape: key };
    saveSettings(this.settings);
  }

  /** Unlike a theme this lands whole and at once: a scheme is the chrome
   * palette and the page, and the board is not cut differently for it. */
  private setScheme(pref: SchemePref): void {
    this.settings = { ...this.settings, scheme: pref };
    saveSettings(this.settings);
    this.paintTheme();
  }

  private setDifficulty(key: string): void {
    this.settings = { ...this.settings, difficulty: key, custom: false };
    saveSettings(this.settings);
    setMenuBarDifficulty(key);
  }

  /** Put the difficulty row on Custom, or back on the ordinary difficulty it
   * left. */
  private setCustom(on: boolean): void {
    this.settings = { ...this.settings, custom: on };
    saveSettings(this.settings);
  }

  /** Ask for a board's size and mines, then deal it. */
  private showCustomDialog(mode: string, difficulty: string): void {
    this.dismissDialogs();
    this.customDialog = openCustomDialog(this.ui, {
      mode,
      difficulty,
      animate: this.animationsEnabled,
      onPlay: (setup) => this.startGame(mode, setup.difficulty, { custom: setup, trigger: "menu" }),
      onClose: () => {
        this.customDialog = null;
      },
    });
  }

  /** Pick what the game sounds like (a preset, or off). Unlike the cell style
   * this needs no new board: every event reads the preset when it plays, so a
   * change is audible on the very next click. */
  private setSound(key: string): void {
    this.settings = { ...this.settings, sound: key };
    saveSettings(this.settings);
    setSoundPreset(key);
  }

  /** Pick the scale the preset is played in. Heard on the next event, like the
   * preset itself. */
  private setSoundScale(key: string): void {
    this.settings = { ...this.settings, soundScale: key };
    saveSettings(this.settings);
    setSoundScale(key);
  }

  /** Set how loud the game plays. Like the preset, this reaches the graph
   * already running, so the slider is audible while it is dragged; unlike it,
   * the engine has usually been told already (the slider feeds it live) and
   * this call is what makes the level survive a reload. */
  private setVolume(level: number): void {
    setSoundVolume(level);
    this.settings = { ...this.settings, volume: soundVolume() };
    saveSettings(this.settings);
  }

  /** Turn tactile feedback on or off. Like the sound preset and unlike the
   * cell style, this needs no new board: `haptic()` reads the flag on every
   * event, so it applies to the game already in progress. */
  private setHaptics(on: boolean): void {
    this.settings = { ...this.settings, haptics: on };
    saveSettings(this.settings);
    setHapticsEnabled(on);
  }

  /** Set how long a press has to be held before it flags. Like the sound preset
   * it needs no new board: `controls.ts` asks for the number at every press, so
   * the next hold on the board already in play is the new length. */
  private setHoldToFlag(ms: number): void {
    this.settings = { ...this.settings, holdToFlagMs: clampHoldMs(ms) };
    saveSettings(this.settings);
  }

  /** Turn the board's own tiling behind the page on or off. Like the sound
   * preset and unlike the cell style it needs no new board — the page is CSS,
   * so it repaints at once, over the game in progress. */
  private setBackgrounds(on: boolean): void {
    this.settings = { ...this.settings, backgrounds: on };
    saveSettings(this.settings);
    this.paintTheme();
  }

  /** Turn the board's polished finish on or off, and the same for its 3D
   * markers. Unlike the page pattern above, and like the cell style they are
   * part of, these are cut into the mesh — so there is nothing to repaint and
   * they land on the next board (the settings page says so). */
  private setGloss(on: boolean): void {
    this.settings = { ...this.settings, gloss: on };
    saveSettings(this.settings);
  }

  /** Visual effects: unlike the finish, nothing here is cut into the mesh, so
   * it reaches the board already on screen. */
  private setQuality(pref: QualityPref): void {
    this.settings = { ...this.settings, quality: pref };
    saveSettings(this.settings);
    this.renderer.setEffects(effectsOn(pref, this.renderer.capable));
  }

  private setPins(on: boolean): void {
    this.settings = { ...this.settings, pins: on };
    saveSettings(this.settings);
  }

  /** Show every symmetry control a board has, or only the two the Klein bottle
   * cannot be played without. The board bar is HTML, so like the page pattern
   * it re-renders at once over the game in progress. */
  private setExtraControls(on: boolean): void {
    this.settings = { ...this.settings, extraControls: on };
    saveSettings(this.settings);
    this.showBoardControls();
  }

  /** Turn anonymous play counts on or off. Read on every event like the two
   * above, so switching it off mid-board suppresses that board's ending too. */
  private setAnalytics(on: boolean): void {
    this.settings = { ...this.settings, analytics: on };
    saveSettings(this.settings);
    setAnalyticsEnabled(on);
  }

  /** Switch the app icon (src/appIcon.ts). Only stored once the switch has
   * happened: the iOS app may be told "not now", and then the row should go on
   * showing the icon the Home Screen actually has. */
  private async setAppIcon(key: AppIconKey): Promise<void> {
    if (!(await setAppIcon(key))) return;
    this.settings = { ...this.settings, appIcon: key };
    saveSettings(this.settings);
  }

  /** Adopt settings written by another tab. The theme's chrome is applied at
   * once; its board half (the tile relief, and the finish settings that ride on
   * it) and the difficulty are picked up by the next board. A game already in
   * progress keeps the difficulty and the tile relief it was started with. The
   * board's own row is HTML, so that one does land on the game in progress. */
  private adoptSettings(settings: Settings): void {
    this.settings = withShellIcon(settings);
    this.paintTheme();
    applyWebAppIcon(this.settings.appIcon);
    setSoundPreset(settings.sound);
    setSoundScale(settings.soundScale);
    setSoundVolume(settings.volume);
    setHapticsEnabled(settings.haptics);
    setAnalyticsEnabled(settings.analytics);
    this.animationsEnabled = animationsEnabled(settings.animations);
    this.session?.mesh.setAnimationsEnabled(this.animationsEnabled);
    this.syncMotion();
    this.renderer.setEffects(effectsOn(settings.quality, this.renderer.capable));
    this.showBoardControls();
    // The menu glyphs are baked strings, so a theme arriving from another tab
    // has to repaint them exactly as `setTheme` does — `refresh` below draws
    // them, and would draw them in the palette this tab last used.
    setIconPalette(theme(settings.theme).icons);
    this.menu.refresh();
  }

  /** Tell the renderer (the coast and the victory turn) and the stylesheet
   * (`<html data-motion>`, the chrome's motion) whether things may move. */
  private syncMotion(): void {
    this.renderer.motion = this.animationsEnabled;
    document.documentElement.dataset["motion"] = this.animationsEnabled ? "on" : "off";
  }

  private setAnimations(pref: boolean | null): void {
    this.settings = { ...this.settings, animations: pref };
    saveSettings(this.settings);
    this.animationsEnabled = animationsEnabled(pref);
    this.session?.mesh.setAnimationsEnabled(this.animationsEnabled);
    this.syncMotion();
  }

  // -- navigation ------------------------------------------------------------

  /** Open the board a shared link names, if it names one this build has.
   * Every parameter is validated on its own (link.ts), so a link naming a
   * board that does not exist here still contributes its difficulty. */
  private startFromDeepLink(): boolean {
    const link = parseBoardLink(window.location.search);
    // A link's difficulty applies for this session but is never persisted —
    // opening someone else's link must not rewrite your own preference.
    if (link.difficulty !== null) {
      this.settings = { ...this.settings, difficulty: link.difficulty };
    }
    if (link.mode === null) return false;
    // A link can name a board that is in the catalogue but not playable -- the
    // triakis tilings, whose cells all come in indistinguishable pairs. Fall
    // through to the menu rather than opening one; the row there explains why.
    if (fairnessOf(link.mode, this.settings.difficulty) === "blocked") return false;
    this.startGame(link.mode, this.settings.difficulty, {
      ...(link.seed !== null ? { seed: link.seed } : {}),
      custom: customSetup(link.mode, this.settings.difficulty, link.size, link.mines),
      trigger: "link",
    });
    return true;
  }

  /** Keep the address bar on the link that reopens what is on screen, so
   * copying it is all sharing takes. `replaceState`, not `pushState`: this
   * mirrors the current view rather than adding history entries the back
   * button would then have to unwind. */
  private syncLocation(query: string): void {
    try {
      window.history.replaceState(null, "", `${window.location.pathname}${query}`);
    } catch {
      /* a sandboxed frame may refuse; the app is unaffected */
    }
  }

  private startGame(
    mode: string,
    difficulty: string,
    opts: {
      seed?: number;
      mines?: CellId[];
      /** A size and mine count of the player's own (modes/custom.ts). One that
       * is a preset's deals the preset. */
      custom?: CustomSetup | null;
      dealtAtRandom?: boolean;
      trigger?: StartTrigger;
    } = {},
  ): void {
    // A setup that is a preset, mines and all, is dealt as that preset.
    const preset = opts.custom ? presetOf(mode, opts.custom) : null;
    difficulty = preset ?? opts.custom?.difficulty ?? difficulty;
    const custom = preset === null ? (opts.custom ?? null) : null;
    this.dismissDialogs();
    this.scored = false;
    this.tracked = false;
    this.counted = false;
    this.unlocked = [];
    this.dealtAtRandom = opts.dealtAtRandom ?? false;
    // The full-game offer a win put up belongs to the board that was won.
    if (this.clip) tellClip("started");
    // How this board came to be dealt, and what the board before it was doing
    // when it was replaced. Read here, before the old session is dropped,
    // because it is the only moment both are known — and kept on `App` because
    // the `end` event repeats them, so a win rate can be read per start reason.
    // See docs/agents/metrics.md.
    this.trigger = opts.trigger ?? "menu";
    this.from = this.session?.status ?? "";
    // Every ordinary game is dealt from a seed, generated here when the caller
    // has none, so that the board is a thing you can hand to someone else: the
    // address bar and the share button both name *this* layout rather than
    // "another board of this kind". Re-rolling is the smiley (or Play again),
    // which comes back through here with no seed and so deals a new one.
    const seed = opts.mines ? undefined : (opts.seed ?? (Math.random() * 2 ** 32) >>> 0);
    this.session = new GameSession(mode, difficulty, {
      ...(custom ? { custom } : {}),
      ...(seed !== undefined ? { seed } : {}),
      ...(opts.mines ? { minePositions: opts.mines } : {}),
      cellStyle: boardStyleKey(this.settings.shape, this.settings.theme),
      // ...and the two halves of that style the *player* owns rather than the
      // theme (render/cellStyle.ts `finishStyle`). Read here, with the style,
      // because both are cut into the mesh.
      finish: { gloss: this.settings.gloss, pins: this.settings.pins },
      // Sound is panned by where a cell is *on screen*, which only the
      // renderer knows (it holds the camera, the zoom and the board's
      // rotation).
      panOf: (cell) => this.renderer.panFor(cell),
      // ...and so are the effects drawn over the board rather than in it.
      fx: {
        flag: (cell, on) => this.renderer.puff(cell, on),
        blast: (cell) => this.renderer.blast(cell),
        win: (origin) => this.renderer.celebrate(origin),
      },
    });
    // A board built from an explicit mine layout (the test seam) is not
    // reproducible from a link, so it does not claim one.
    if (!opts.mines) this.syncLocation(boardLinkQuery(mode, difficulty, seed, custom));
    this.renderer.setBoard(this.session.mesh);
    this.session.mesh.setAnimationsEnabled(this.animationsEnabled);
    // A new board assembles from its middle out (a no-op with motion off).
    this.session.mesh.assemble();
    if (this.session.is3d) this.renderer.setOrientation(initialOrientation(mode));
    this.screen = "game";
    this.paintTheme(); // the page picks up this board's tiling
    this.menu.hide();
    this.hud.root.hidden = false;
    this.showBoardControls();
    // The first board this browser ever opens gets the gesture hint, once. It
    // is stored before it is shown, so a reload mid-hint does not re-earn it.
    this.boardInfo.dismissHint();
    if (!this.settings.seenHint) {
      this.settings = { ...this.settings, seenHint: true };
      saveSettings(this.settings);
      this.boardInfo.showHint();
    }
    this.hovered = null;
    this.flagMode = false;
    this.syncHud();
    this.onResize();
    // Last, so a mode `buildBoard` rejects throws before it is counted as a
    // play. A HUD restart comes back through here, so it counts as a new one —
    // "boards opened" is the measure, not "distinct players".
    trackGame({
      kind: "start",
      mode,
      difficulty: custom === null ? difficulty : CUSTOM_DIFFICULTY,
      trigger: this.trigger,
      from: this.from,
      cells: this.session.cellCount,
      mines: this.session.mineCount,
    });
  }

  private showMenu(): void {
    this.dismissDialogs();
    this.syncLocation(""); // the menu is not a board; drop the board's link
    this.screen = "menu";
    this.session = null;
    this.paintTheme(); // no board, so the page goes back to the plain field
    this.hud.root.hidden = true;
    this.boardInfo.hide();
    this.renderer.clearBoard();
    this.menu.show();
    this.onResize();
  }

  /** Home, then straight to the achievements page — the win card's link. */
  private showAchievements(): void {
    this.showMenu();
    this.menu.openAchievements();
  }

  /** Lay the app out in the viewport the user can actually see — both how tall
   * it is and *where it is*.
   *
   * Height: iOS Safari's `100vh` is the *large* viewport — the toolbars
   * retracted — so a full-height fixed layer extends underneath the bottom
   * toolbar: the canvas is taller than the visible window and a board centred
   * in it is pushed down, cramped against the toolbar with all the slack above
   * it. `visualViewport.height` is the on-screen height (what the pygame web
   * presenter reads for the same reason); CSS falls back to `100dvh` before
   * this first runs.
   *
   * Position: a `fixed` layer's `top: 0` is the top of the *layout* viewport,
   * and `viewport-fit=cover` (index.html) spans that across the whole screen —
   * the browser's toolbars are drawn *over* it rather than shortening it. With
   * the toolbars out, which is how every page starts, the layout viewport
   * therefore begins behind the top chrome and the app was laid out from up
   * there: on an iPhone 16 Pro with the address bar at the top, the menu's
   * title sat under 112pt of Safari and the app stopped 112pt short of the
   * bottom of the screen, showing a band of bare page under it. That gap is
   * exactly `visualViewport.offsetTop` — where the visible viewport sits
   * inside the layout one — so every fixed layer starts there (`--app-top`)
   * instead of at 0. It is 0 on a desktop browser and in a home-screen launch,
   * where the two viewports are the same box. */
  private syncViewport(): void {
    const vv = window.visualViewport;
    // While the page is pinch-zoomed (scale > 1) the visual viewport is a
    // window onto the layout viewport, so reading its height directly would
    // shrink the app to the zoomed slice and re-frame the board under the
    // player's fingers. Undo the scale to recover the layout height and hold
    // the layout still. Nothing here should reach a phone any more — the app
    // blocks browser zoom (controls.ts, styles.css) — but a stray zoom (iOS
    // accessibility, a desktop ctrl-+) must not scramble the board.
    const h = vv ? vv.height * (vv.scale || 1) : window.innerHeight;
    const style = document.documentElement.style;
    style.setProperty("--app-h", `${Math.round(this.resolveHeight(h))}px`);
    // The offsets are already in the layout viewport's own CSS pixels, so they
    // need no scale correction — they are where to put the box, not how big it
    // is. `offsetLeft` is 0 except when a zoom has panned the page sideways.
    style.setProperty("--app-top", `${Math.round(vv?.offsetTop ?? 0)}px`);
    style.setProperty("--app-left", `${Math.round(vv?.offsetLeft ?? 0)}px`);
  }

  /** The measured viewport height `h`, corrected for the iOS standalone
   * status-bar shortfall.
   *
   * A home-screen launch made while the app still shipped `black-translucent`
   * draws the page from the very top of the screen, under the status bar — and
   * iOS caches that tag with the icon, so those installs keep doing it however
   * the app is served now (index.html). WebKit then sizes the viewport as if
   * the page started *below* the status bar. `visualViewport`,
   * `innerHeight` and `100dvh` alike then come back short by exactly the top
   * safe-area inset (62px of an iPhone 16 Pro's 874), the app stops that far
   * above the bottom of the screen, and WebKit fills the strip below it with
   * the web view's own white — the band the player sees, in every theme.
   *
   * That gives the bug an exact signature: a standalone launch whose shortfall
   * against the screen *is* the top inset. Match on it and lay out in the full
   * screen height; leave every other case on the measured height, since a
   * shortfall generally means something really is covering that strip (a
   * browser toolbar, an iPad PWA sharing the screen in Split View).
   * styles.css grows `html` by the same inset so the strip gets painted. A
   * fresh install sits below an opaque status bar, so its inset is 0 and the
   * first test here returns `h` untouched. */
  private resolveHeight(h: number): number {
    if (!this.standalone) return h;
    const inset = this.insetProbe.getBoundingClientRect().height;
    if (inset <= 0) return h;
    // Whether `screen` swaps its axes on rotation differs by browser and
    // version, so take the one that matches the orientation we are in.
    const { width, height } = window.screen;
    const screenH =
      window.innerHeight >= window.innerWidth ? Math.max(width, height) : Math.min(width, height);
    return Math.abs(screenH - h - inset) <= 1 ? screenH : h;
  }

  /** Re-frame the board on viewport changes, reserving the current header
   * height at the top so the board sits below it (0 in the menu). */
  private onResize(): void {
    this.syncViewport();
    // The header *and* the caption of board controls under it: both sit in the
    // `#ui` column above the board, so the board is framed below the pair.
    // Measured off the caption's bottom rather than summed, so the column's own
    // spacing counts. The board's *name* is not in that column at all — it is
    // drawn behind the board, and reserves nothing.
    const header = this.screen === "game" && !this.hud.root.hidden ? this.hud.root : null;
    // Measured from the top of the canvas, not of the layout viewport: with the
    // browser's chrome out the two are `--app-top` apart (see syncViewport), and
    // what the board is framed below is the header's distance down *its own*
    // layer. Both sit in the same offset box, so one subtraction covers it.
    const top = this.canvas.getBoundingClientRect().top;
    const inset = !header
      ? 0
      : this.boardInfo.caption.hidden
        ? header.getBoundingClientRect().height
        : this.boardInfo.caption.getBoundingClientRect().bottom - top;
    this.renderer.setTopInset(inset);
    // The name sits on the line the board is framed from — the top of the play
    // field, so a board that fills it covers the name and a smaller one leaves
    // it showing above. It is not in the column, so nothing else measures it.
    document.documentElement.style.setProperty("--board-name-top", `${Math.round(inset)}px`);
    this.renderer.resize();
    // A landscape flat board turns a quarter on a portrait viewport, and the
    // mirror line a control draws turns with it (see ui/symmetryIcon.ts).
    if (this.screen === "game") this.boardInfo.drawIcons(this.symmetryPictures());
  }

  /** Hand the caption row this board's name and its controls. Also the one
   * thing `setExtraControls` has to re-run: which controls are shown is a
   * setting as well as a property of the board. */
  private showBoardControls(): void {
    if (!this.session) return;
    this.boardInfo.setBoard(
      this.session.mode,
      this.session.difficulty,
      boardConditions(
        this.session.symmetries,
        this.session.mode,
        !isBoard3D(this.session.board) && pansHyperbolically(this.session.board),
      ),
      this.symmetryPictures(),
      this.settings.extraControls,
    );
  }

  /** What each of this board's controls does, as the view has it. */
  private symmetryPictures() {
    if (!this.session) return new Map();
    return symmetryPictures(this.session.board, this.session.mode, this.renderer.quarterTurned);
  }

  private onAction(action: string): void {
    // A clip's header draws neither, but the guard is what makes that a rule.
    if (this.clip && (action === "menu" || action === "random")) return;
    if (action === "menu") this.showMenu();
    else if (action === "toggle-flag-mode") {
      this.flagMode = !this.flagMode;
      this.hud.setState({ flagMode: this.flagMode });
    } else if (action === "restart" && this.session) {
      // A re-deal of the same board, so it is the same board as far as where it
      // came from goes.
      this.startGame(this.session.mode, this.session.difficulty, {
        custom: this.session.custom,
        dealtAtRandom: this.dealtAtRandom,
        trigger: "again",
      });
    } else if (action.startsWith("symmetry:")) {
      // `symmetry:<id>:<direction>` — one step along one of the board's own
      // symmetries; see data/ui/screens.json boardBar.
      const [, id, direction] = action.split(":");
      this.move(id as SymmetryId, Number(direction));
    } else if (action.startsWith("pan:")) {
      // `pan:<dx>:<dy>` — a hyperbolic board's pan arrows: the board moves the
      // way the arrow points, as the arrow keys and a drag move it.
      const [, dx, dy] = action.split(":");
      this.nudge(Number(dx), Number(dy));
    } else if (action === "info") {
      this.showBoardInfo();
    } else if (action === "random") {
      this.startRandomBoard();
    }
  }

  /** A command from the native menu bar (the Mac app, and the ⌘ shortcuts an
   * iPad shows; apps/hypersweeper/ios/App/App/AppDelegate.swift). New Game re-deals the board
   * in play, as the smiley does. Settings and How to Play are pages of the
   * home screen, so from a game they go home first, which leaves the board the
   * way the header's back arrow does: without asking.
   *
   * The File menu's boards and difficulties (menuBar.ts) start a board from
   * wherever the player is, abandoning the one in progress without asking, as
   * the smiley and the dice do. A blocked board opens its explanation, as its
   * home-menu row does. A difficulty picked mid-game re-deals the board on
   * screen at it, the way Minesweeper's Beginner / Intermediate / Expert
   * always has; on the home screen it moves the pills. */
  private onCommand(name: unknown): void {
    if (typeof name !== "string") return;
    if (name === "new-game") {
      if (this.screen === "game") this.onAction("restart");
      return;
    }
    if (this.clip) return;
    const [verb, arg = ""] = name.split(":", 2);
    if (name === "settings" || name === "help") {
      if (this.screen === "game") this.showMenu();
      this.menu.openPage(name);
    } else if ((verb === "board" || verb === "quick") && hasMode(arg)) {
      if (modeFairness(arg) === "blocked") {
        if (this.screen === "game") this.showMenu();
        this.menu.openBlocked(arg);
      } else {
        this.startGame(arg, this.settings.difficulty, { trigger: "menu" });
      }
    } else if (verb === "random" && isRandomKind(arg)) {
      const mode = randomMode(arg, this.settings.difficulty);
      if (mode) {
        this.startGame(mode, this.settings.difficulty, { dealtAtRandom: true, trigger: "random" });
      }
    } else if (verb === "difficulty" && hasDifficulty(arg)) {
      this.setDifficulty(arg);
      this.menu.syncDifficulty();
      const session = this.session;
      if (
        this.screen === "game" &&
        session &&
        (session.difficulty !== arg || session.custom !== null)
      ) {
        // The same board re-dealt, as the smiley would, only harder or easier.
        this.startGame(session.mode, arg, {
          dealtAtRandom: this.dealtAtRandom,
          trigger: "again",
        });
      }
    }
  }

  /** Deal another board at random, from the pool the one on screen belongs to
   * — flat deals flat, hyperbolic deals hyperbolic, anything off the plane
   * deals another manifold, sphere or polyhedron — at the difficulty being
   * played. The record
   * window's "New board" is the same move (modes/randomBoard.ts, the home
   * page's own pools and fairness weighting); this is it without having to win
   * first, which is what makes the catalogue something to wander through. Like
   * the smiley, it abandons the board in progress without asking. */
  private startRandomBoard(): void {
    const session = this.session;
    if (!session || this.screen !== "game") return;
    const mode = randomMode(randomKindOf(session.mode, session.is3d), session.difficulty);
    if (mode) {
      this.startGame(mode, session.difficulty, {
        dealtAtRandom: true,
        trigger: "random",
      });
    }
  }

  /** What the board on screen is: its family, its surface, its size and what
   * its tiles are (ui/boardFacts.ts). The board stays live behind it — this is
   * a window over the game, not a page instead of it, so a player can open it
   * mid-game and go straight back to the move they were on. */
  private showBoardInfo(): void {
    const session = this.session;
    if (!session || this.screen !== "game") return;
    if (this.infoDialog) {
      this.infoDialog.close();
      return;
    }
    this.infoDialog = openInfoDialog(this.ui, {
      facts: boardFacts(
        session.mode,
        session.difficulty,
        session.board,
        session.game.mineCount,
        session.custom !== null,
      ),
      // A Classic board is gray whatever its tiles are, so it gets no swatches.
      coloured: !cellStyle(session.cellStyle).monochrome,
      animate: this.animationsEnabled,
      onClose: () => {
        this.infoDialog = null;
      },
    });
  }

  // -- gameplay --------------------------------------------------------------

  /** A tap carries the *geometric* face picking hit, not a game cell; the
   * session owns the mapping between the two, so the reveal-or-chord choice is
   * made there. */
  private onTap(cell: CellId): void {
    if (!this.session || this.screen !== "game") return;
    if (this.flagMode) {
      if (this.session.flag(cell)) this.hud.flashFlag();
    } else this.session.tap(cell);
    this.afterMove();
  }

  /** Plant or clear a flag: a right-click, or a press held for `heldMs` (see
   * `input/hold.ts`, which is also how long its landing takes). One that *lands*
   * blinks the header's flag red — the flag button is where flag state already
   * lives, and a held flag is the one move the player cannot see land, since
   * their own finger is over the cell. */
  private flag(cell: CellId, heldMs?: number): void {
    if (!this.session || this.screen !== "game") return;
    if (this.session.flag(cell, heldMs)) this.hud.flashFlag();
    this.afterMove();
  }

  private hover(cell: CellId | null): void {
    if (!this.session || this.screen !== "game") return;
    if (cell === this.hovered) return;
    this.hovered = cell;
    this.session.hover(cell);
    this.renderer.markDirty();
  }

  private rotate(dxPx: number, dyPx: number): void {
    if (!this.session?.is3d || this.screen !== "game") return;
    // One bit for the metrics: on a 3D board, whether the controls were found
    // at all. Recorded here rather than in `controls.ts` because this is where
    // a gesture becomes a view change — a drag the guard above rejects is not
    // one (docs/agents/metrics.md).
    this.session.markViewMoved();
    this.renderer.rotateBy(dxPx, dyPx);
  }

  /** Magnify the board about a point in canvas CSS pixels (a pinch midpoint,
   * the mouse under the wheel). Bounded by the renderer's zoom clamp. */
  private zoom(factor: number, x?: number, y?: number): void {
    if (this.screen !== "game") return;
    this.session?.markViewMoved();
    this.renderer.zoomBy(factor, x, y);
  }

  /** Drag the zoomed (or hyperbolic) board by (dx, dy) CSS pixels, a step
   * that ended at canvas pixel (x, y) when there is a finger behind it. */
  private pan(dxPx: number, dyPx: number, x?: number, y?: number): void {
    if (this.screen !== "game") return;
    this.renderer.panBy(dxPx, dyPx, x, y);
  }

  /** Move the board's contents one step along one of its symmetries (a
   * view-layer permutation); no-op on boards without that one. */
  private move(id: SymmetryId, direction: number): void {
    if (this.screen !== "game") return;
    if (this.session?.move(id, direction)) {
      this.renderer.markDirty();
    }
  }

  /** The keys that step a board along one of its symmetries. Three pairs, one
   * per motion that has a direction; the two mirrors are on the board bar only,
   * since there is no key left that reads as one. */
  private static readonly SYMMETRY_KEYS: Record<string, [SymmetryId, number]> = {
    "[": ["ring", -1],
    "]": ["ring", 1],
    ",": ["tube", -1],
    ".": ["tube", 1],
    ";": ["turn", -1],
    "'": ["turn", 1],
  };

  private onKey(e: KeyboardEvent): void {
    if (this.screen !== "game") return;
    // Zoom from the keyboard on every board: +/- step, 0 frames it again.
    if (e.key === "+" || e.key === "=") this.zoom(ZOOM_KEY_STEP);
    else if (e.key === "-" || e.key === "_") this.zoom(1 / ZOOM_KEY_STEP);
    else if (e.key === "0") this.renderer.resetView();
    else if (Object.hasOwn(App.SYMMETRY_KEYS, e.key)) {
      // On every board, not only a 3D one: a flat board has no ring to walk
      // but it does have its own turn and mirrors.
      const [id, direction] = App.SYMMETRY_KEYS[e.key]!;
      this.move(id, direction);
    } else if (this.renderer.hyperbolicPans && this.onKeyDisc(e)) return;
    else if (!this.session?.is3d) return;
    else {
      this.onKey3d(e);
      return;
    }
    e.preventDefault();
  }

  /** Arrow keys carry a hyperbolic board the way they turn a 3D one: the
   * board moves the way the arrow points, as a drag that way would move it. */
  private onKeyDisc(e: KeyboardEvent): boolean {
    if (e.key === "ArrowLeft") this.nudge(-1, 0);
    else if (e.key === "ArrowRight") this.nudge(1, 0);
    else if (e.key === "ArrowUp") this.nudge(0, -1);
    else if (e.key === "ArrowDown") this.nudge(0, 1);
    else return false;
    e.preventDefault();
    return true;
  }

  /** One step of a hyperbolic board's pan, from a pan arrow or an arrow key:
   * `KEY_PAN_STEP` CSS px the way (dx, dy) points, glided as a drag. */
  private nudge(dx: number, dy: number): void {
    if (this.screen !== "game" || !this.renderer.hyperbolicPans) return;
    this.renderer.nudge(dx * KEY_PAN_STEP, dy * KEY_PAN_STEP);
  }

  private onKey3d(e: KeyboardEvent): void {
    // Arrow keys rotate the board (the symmetry keys are handled above).
    const step = KEY_ROTATE_STEP;
    if (e.key === "ArrowLeft") this.rotate(-step, 0);
    else if (e.key === "ArrowRight") this.rotate(step, 0);
    else if (e.key === "ArrowUp") this.rotate(0, -step);
    else if (e.key === "ArrowDown") this.rotate(0, step);
    else return;
    e.preventDefault();
  }

  private afterMove(): void {
    // The hint has done its job the moment the player makes a move.
    this.boardInfo.dismissHint();
    this.syncHud();
    this.renderer.markDirty();
    // Before the leaderboard: `checkRecord` can open the record window
    // synchronously (animations off), and nothing here should depend on
    // whether it did.
    this.trackFinish();
    // Before `checkRecord`, which is what puts the card up: the unlocks are
    // half of what the card says, and on a win that sets no record they are the
    // whole reason it opens at all.
    this.countWin();
    this.checkRecord();
  }

  /** File a win with the achievements record, and keep what it unlocked for the
   * card. Like `checkRecord` this runs from `afterMove`, the funnel every move
   * goes through, and its own guard makes one game one entry. A loss counts
   * nothing — there is no achievement for losing. */
  private countWin(): void {
    const session = this.session;
    if (!session || this.counted || session.status !== "won") return;
    this.counted = true;
    // A clip earns nothing: it is one board, and its record would be wiped
    // with the clip anyway, never reaching the app it is a taste of.
    // Nor does a custom board: its mine count is the player's own, so a win on
    // it says nothing the lists could compare (modes/custom.ts).
    if (this.clip || session.custom !== null) return;
    const ids = recordWin({
      mode: session.mode,
      difficulty: session.difficulty,
      ms: session.elapsedMs(),
      flagless: session.flagless,
      sides: session.sideCounts(),
    });
    // The App Store app asks for a rating after the third win, at the beat the
    // win card opens on (review.ts). A no-op everywhere else.
    noteWinForReview(RECORD_DIALOG_DELAY_MS);
    this.unlocked = ids
      .map((id) => ACHIEVEMENTS_BY_ID.get(id))
      .filter((a): a is Achievement => a !== undefined);
  }

  /** Report how a game ended, once. Every move funnels through `afterMove`, so
   * this — like `checkRecord` — is the one place a finished game is noticed,
   * however it finished. Unlike `checkRecord` it also sees a **loss**, which
   * the leaderboard never does, and a loss is half of what a success rate is
   * made of. `tickTimer` calls `syncHud` alone, so no clock tick can reach
   * this and no finished board is counted twice. */
  private trackFinish(): void {
    const session = this.session;
    if (!session || this.tracked) return;
    const status = session.status;
    if (status !== "won" && status !== "lost") return;
    this.tracked = true;
    trackGame({
      kind: "end",
      mode: session.mode,
      difficulty: session.custom === null ? session.difficulty : CUSTOM_DIFFICULTY,
      outcome: status,
      ms: session.elapsedMs(),
      trigger: this.trigger,
      from: this.from,
      cells: session.cellCount,
      mines: session.mineCount,
      stats: session.stats(),
    });
  }

  // -- best times ------------------------------------------------------------

  /** File a win with the leaderboard, and put the win card up when it made the
   * board's top three *or* unlocked an achievement. Every move funnels through
   * `afterMove`, so this is the one place a finished game is noticed — however
   * it finished (tap, chord, right-click, the test seam). A loss records
   * nothing. */
  private checkRecord(): void {
    const session = this.session;
    if (!session || this.scored || session.status !== "won") return;
    this.scored = true;
    if (session.custom !== null) return; // see `countWin`
    // A clip files no time and puts up no card. Its storage goes with it, so
    // a "best time" there is one that is never kept, and it earns nothing
    // (`countWin`); the win is only the moment the native side offers the full
    // game, at the beat the card would have opened on. The smiley plays again.
    const placed = this.clip
      ? null
      : recordTime(session.mode, session.difficulty, session.elapsedMs());
    // The win is filed (here and in `countWin`, just before): hand it to
    // iCloud. A no-op outside the app.
    if (!this.clip) syncCloudRecord();
    // Where Game Center is (the App Store builds) the unlocks are its to say,
    // with its own banners, and the card is about the time alone. Everywhere
    // else they are half of what the card says.
    const unlocked = this.unlocked;
    const toGameCenter = gameCenterSupported() && unlocked.length > 0;
    const onCard = gameCenterSupported() ? [] : unlocked;
    // A time that did not place used to end the win in silence. It still does
    // when nothing was unlocked; when something was, that is worth a card of
    // its own — see the note at the top of ui/scoreDialog.ts.
    if (!placed && onCard.length === 0 && !toGameCenter && !this.clip) return;
    const open = (): void => {
      this.scoreDialogTimer = 0;
      // Game Center hears about the unlocks even if the board was left during
      // the delay: they were earned either way.
      if (toGameCenter) this.announceUnlocks(unlocked);
      // The board can have been left or restarted during the delay.
      if (this.screen !== "game" || this.session !== session) return;
      if (this.clip) tellClip("won");
      else if (placed || onCard.length > 0) {
        this.showScoreDialog(session, placed?.rank ?? null, placed?.entries ?? [], onCard);
      }
    };
    if (this.animationsEnabled) {
      this.scoreDialogTimer = window.setTimeout(open, RECORD_DIALOG_DELAY_MS);
    } else {
      open();
    }
  }

  /** Hand a win's unlocks to Game Center, which shows a banner for each, and
   * give them the voice the card would have: banners are silent, and the
   * sound and the buzz are what a player notices first. */
  private announceUnlocks(unlocked: readonly Achievement[]): void {
    haptic("unlock");
    playSound({ kind: "unlock", count: unlocked.length });
    reportUnlocks(unlocked.map((a) => a.id));
  }

  private showScoreDialog(
    session: GameSession,
    rank: number | null,
    entries: ScoreEntry[],
    unlocked: readonly Achievement[],
  ): void {
    this.dismissDialogs();
    // Said as the card arrives rather than when the win is counted: at the
    // moment of counting, the win's own sound and buzz are playing, and this is
    // the card's voice. With animations on, the win figure has finished by the
    // time the card opens; with them off the two land together, which the
    // collection they share makes consonant (audio/sound.ts).
    if (unlocked.length > 0) {
      haptic("unlock");
      playSound({ kind: "unlock", count: unlocked.length });
    }
    this.scoreDialog = openScoreDialog(this.ui, {
      mode: session.mode,
      difficulty: session.difficulty,
      rank,
      entries,
      unlocked,
      animate: this.animationsEnabled,
      // A board the player chose highlights playing it again; one the game
      // dealt them highlights the next one.
      primary: this.dealtAtRandom ? "new-board" : "play-again",
      onPlayAgain: () =>
        this.startGame(session.mode, session.difficulty, {
          dealtAtRandom: this.dealtAtRandom,
          trigger: "again",
        }),
      // The same move the header's die makes, from the card that is up when a
      // board is finished rather than from the row over one being played.
      onNewBoard: () => this.startRandomBoard(),
      // The card is where a player is thinking about achievements, so it is
      // where the way to the whole list belongs. Leaving the board is the same
      // move Menu makes — the card is about a board that is finished.
      onShowAll: () => this.showAchievements(),
      // The win's time goes with the link — the card is about the time, so the
      // message someone receives should say it too. A board with no seed (the
      // test seam) has no link, and gets no button.
      ...(session.seed !== null
        ? {
            onShare: () =>
              shareBoard({
                mode: session.mode,
                difficulty: session.difficulty,
                seed: session.seed,
                elapsedMs: session.elapsedMs(),
              }),
          }
        : {}),
      onClose: () => {
        this.scoreDialog = null;
      },
    });
  }

  /** Take both windows down, and cancel a record window still waiting on the
   * win animation. Called on restart and on the way back to the menu, so
   * neither card outlives the board it is about. */
  private dismissDialogs(): void {
    if (this.scoreDialogTimer) {
      window.clearTimeout(this.scoreDialogTimer);
      this.scoreDialogTimer = 0;
    }
    this.scoreDialog?.close();
    this.scoreDialog = null;
    this.infoDialog?.close();
    this.infoDialog = null;
    this.customDialog?.close();
    this.customDialog = null;
  }

  private tickTimer(): void {
    if (this.session && this.session.status === "playing") this.syncHud();
  }

  private syncHud(): void {
    if (!this.session) return;
    const s = this.session.hud();
    this.hud.setState({
      minesRemaining: s.minesRemaining,
      elapsedSeconds: s.elapsedSeconds,
      status: s.status,
      flagMode: this.flagMode,
      conditions: boardConditions(this.session.symmetries),
    });
  }

  // -- test seam -------------------------------------------------------------

  /** Screen coords of a cell's centre, or null when the cell currently faces
   * away from the camera (3D boards) — tests pick a visible cell instead. */
  private cellScreenXY(cell: CellId): { x: number; y: number } | null {
    if (!this.session) return null;
    const mesh = this.session.mesh;
    // A game cell's contents are painted on its (possibly moved) geometric
    // face; anchor there so the reported position follows the symmetry
    // controls. A cell painted on two faces (the projective plane's antipodal
    // twins) is on screen wherever either of them faces the camera.
    for (const face of this.session.facesFor(cell)) {
      const anchor = mesh.cellAnchor(face);
      if (!anchor) continue;
      mesh.updateWorldMatrix(true, false);
      const world = new Vector3(...anchor.center).applyMatrix4(mesh.matrixWorld);
      const camera = this.renderer.camera;
      const board = this.session.board;
      // A closed solid hides a cell that faces away; a two-sided surface shows
      // its cells from both faces, so it is never culled here. A face seen
      // edge-on counts as facing away too: it covers no pixels to tap, and a
      // ray aimed at its centre grazes the plane, so whether the pick finds it
      // comes down to rounding. Edge-on faces on the silhouette sit at a
      // cosine of 0.003 or less; a face with any visible area is at 0.009 or more.
      if (this.session.is3d && !(isBoard3D(board) && board.twoSided)) {
        const normal = new Vector3(...anchor.normal).transformDirection(mesh.matrixWorld);
        const toCamera = camera.position.clone().sub(world).normalize();
        if (normal.dot(toCamera) <= EDGE_ON_COS) continue; // back-facing or edge-on
      }
      const ndc = world.project(camera);
      const r = this.canvas.getBoundingClientRect();
      return {
        x: r.left + ((ndc.x + 1) / 2) * r.width,
        y: r.top + ((1 - ndc.y) / 2) * r.height,
      };
    }
    return null;
  }

  /** The game cell shown at a point in client coordinates: the same raycast a
   * tap runs, then the face -> game cell mapping the symmetry controls
   * permute. */
  private cellAtScreenXY(x: number, y: number): CellId | null {
    if (!this.session) return null;
    const r = this.canvas.getBoundingClientRect();
    const geom = this.renderer.pick(
      new Vector2(((x - r.left) / r.width) * 2 - 1, -(((y - r.top) / r.height) * 2 - 1)),
    );
    return geom == null ? null : this.session.gameFor(geom);
  }

  private installSeam(): void {
    installTestHook({
      ready: () => true,
      cells: () => (this.session ? this.session.game.cells : []),
      cellScreenXY: (cell) => this.cellScreenXY(cell),
      cellAtScreenXY: (x, y) => this.cellAtScreenXY(x, y),
      startBoard: (mode, difficulty, opts) => {
        const { mineCount = null, size = null, ...rest } = opts ?? {};
        const custom = customSetup(mode, difficulty, size, mineCount);
        this.startGame(mode, difficulty, { ...rest, custom });
      },
      reveal: (cell) => {
        this.session?.reveal(cell);
        this.afterMove();
      },
      flag: (cell) => this.flag(cell),
      chord: (cell) => {
        this.session?.chord(cell);
        this.afterMove();
      },
      rotate: (dxPx, dyPx) => this.rotate(dxPx, dyPx),
      cellState: (cell) => this.session?.game.cellState(cell) ?? null,
      zoom: () => this.renderer.zoom,
      zoomBy: (factor, x, y) => this.zoom(factor, x, y),
      scroll: (direction, id) => this.move(id ?? "ring", direction),
      animations: (enabled) => {
        this.animationsEnabled = enabled;
        this.session?.mesh.setAnimationsEnabled(enabled);
        this.syncMotion();
      },
      effects: (on) => this.renderer.setEffects(on),
      bestTimes: (mode, difficulty) => bestTimes(mode, difficulty),
      achievements: () => {
        const progress = loadProgress();
        const won = wonModes(progress);
        const stamps = unlockedAt();
        return ACHIEVEMENTS.map((a) => ({
          id: a.id,
          unlockedAt: stamps[a.id] ?? null,
          ...measureOf(a, progress, won),
        }));
      },
      state: () => {
        const s = this.session;
        return {
          screen: this.screen,
          mode: s?.mode ?? null,
          difficulty: s?.difficulty ?? null,
          status: s?.status ?? "playing",
          minesRemaining: s ? s.hud().minesRemaining : 0,
          revealed: s ? s.game.revealed : 0,
          cellCount: s ? s.game.cells.length : 0,
          is3d: s?.is3d ?? false,
          dealtAtRandom: s ? this.dealtAtRandom : false,
          cellStyle: s?.cellStyle ?? boardStyleKey(this.settings.shape, this.settings.theme),
          sound: soundChoice(),
          soundScale: soundScale(),
          volume: soundVolume(),
          glow: s?.mesh.markerGlowLevel?.() ?? null,
        };
      },
    });
  }
}

const canvas = document.getElementById("board") as HTMLCanvasElement;
const ui = document.getElementById("ui") as HTMLElement;

// Preload the bundled fonts (Rubik for UI + board digits, DSEG7 for counters,
// Space Grotesk and Caprasimo for the Sand theme) before constructing the app,
// so the glyph atlas bakes with its face ready instead of silently falling back
// to sans-serif. Space Grotesk is in this list for exactly that reason: it is
// the Sand board's digit face (`CellStyle.digitFont`), and an atlas is baked in
// a canvas at board-build time, where an unloaded family fails silently rather
// than swapping in later the way CSS text does. Bounded so a slow/failed font
// load never blocks boot.
async function boot(): Promise<void> {
  if (document.fonts?.load) {
    try {
      await Promise.race([
        Promise.all([
          document.fonts.load('700 16px "Rubik"'),
          document.fonts.load('700 16px "DSEG7 Classic"'),
          document.fonts.load('700 16px "Space Grotesk"'),
          document.fonts.load('400 16px "Caprasimo"'),
        ]),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    } catch {
      /* fall back to system fonts */
    }
  }
  // Arriving from the game's old address: its record goes into storage before
  // anything reads it (src/migration.ts). The App Store builds are served from
  // the app itself, never from an address anyone redirects to.
  let migration: MigrationOutcome | null = null;
  if (!cloudRecordSupported()) {
    try {
      migration = await takeMigration();
    } catch {
      /* storage refused mid-import; boot on what there is */
    }
  }
  new App(canvas, ui);
  // After the App, which has applied the Privacy switch — a record that just
  // moved in brings the player's own choice with it.
  if (migration) trackMigration(migration);
  // A redirect into a tab already showing the game changes only the fragment,
  // which loads nothing: reload, so the import above sees it.
  window.addEventListener("hashchange", () => {
    if (migrationIn(window.location.hash) !== null) window.location.reload();
  });
}
void boot();
