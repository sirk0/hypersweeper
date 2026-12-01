// What kind of thing a game is being played on, coarsely enough that the
// answer is not an identifier. Two values, four and two wide, reported with
// every game event — see docs/agents/metrics.md for what they are for and the
// line they must not cross.
//
// Nothing here reads the user-agent *string*, and nothing here reports a
// measurement: no screen size, no pixel ratio, no language, no timezone. A
// phone and a tablet are told apart by the shorter screen edge, but only the
// verdict leaves this file.
//
// The browser is reached through `globalThis` with an interface of this file's
// own rather than the DOM lib's `window`, so the package compiles for a Worker
// too (tsconfig.json) and every global may be missing — as it is in node,
// under the unit tests.
import type { DeviceClass, ShellKind } from "./wire";

/** CSS px on the shorter screen edge, below which a coarse-pointer device is a
 * phone. 768 is the long-standing tablet floor: an iPad mini is 744, a Galaxy
 * Tab 800, and the widest phone in portrait is around 480. */
const TABLET_FLOOR = 768;

interface BrowserGlobals {
  window?: unknown;
  navigator?: {
    maxTouchPoints?: number;
    standalone?: boolean;
    userAgentData?: { mobile?: boolean };
  };
  matchMedia?: (query: string) => { matches: boolean };
  screen?: { width?: number; height?: number };
}

const browser = (): BrowserGlobals => globalThis as unknown as BrowserGlobals;

function coarsePointer(g: BrowserGlobals): boolean {
  if ((g.navigator?.maxTouchPoints ?? 0) > 0) return true;
  return g.matchMedia?.("(pointer: coarse)").matches === true;
}

/** The shorter edge of the screen in CSS px, or `null` when there is no screen
 * to ask (node, under the unit tests). */
function shortEdge(g: BrowserGlobals): number | null {
  const width = g.screen?.width;
  const height = g.screen?.height;
  if (!width || !height) return null;
  return Math.min(width, height);
}

/**
 * Phone, tablet or desktop — the question the dashboards actually ask.
 *
 * The order matters. UA-Client-Hints `mobile` is the only *stated* answer and
 * is trusted where it exists, but it says mobile-or-not, not which: Chrome on
 * an Android tablet reports `mobile: false`, so it cannot be the last word
 * either. So the pointer decides whether this is a touch device at all, and the
 * screen's shorter edge splits touch devices into phones and tablets. A hybrid
 * laptop with a touchscreen lands on `tablet`, which is wrong about the
 * hardware and right about how the board is being played.
 *
 * `unknown` is a real answer, not a failure: a browser with no matchMedia and
 * no screen is not a device class worth guessing at.
 */
export function deviceClass(): DeviceClass {
  const g = browser();
  if (g.window === undefined || g.navigator === undefined) return "unknown";
  // Neither a coarse pointer nor a stated `mobile: true` — nothing here is a
  // touch device, so nothing here is a phone or a tablet.
  if (!coarsePointer(g) && g.navigator.userAgentData?.mobile !== true) return "desktop";
  const edge = shortEdge(g);
  if (edge == null) return "unknown";
  return edge >= TABLET_FLOOR ? "tablet" : "phone";
}

/** A browser tab, or a launch from the home screen / an installed PWA. The
 * macOS and iPhone apps are built without the collector entirely, so there is
 * no native value to report — see the build matrix in
 * apps/hypersweeper/docs/deploy.md. */
export function shellKind(): ShellKind {
  const g = browser();
  const standalone =
    (g.window !== undefined && g.matchMedia?.("(display-mode: standalone)").matches === true) ||
    g.navigator?.standalone === true;
  return standalone ? "standalone" : "browser";
}
