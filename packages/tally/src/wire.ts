// What every game's event contract is built from: the two client facts every
// event carries, and the small total validators a contract checks each field
// with. Pure — no globals, no storage, no network — so a game's contract that
// is built on it still compiles for a Worker, which has no DOM at all.
//
// A game's own contract (`apps/<game>/src/analyticsEvent.ts`) decides what an
// event *is*; this file only decides what any field of one may be.

/** The device class, coarsely enough that it is not an identifier. `unknown`
 * is a real answer — a current build looked and could not tell — and is not
 * the empty string, which means an older build never looked. */
export type DeviceClass = "phone" | "tablet" | "desktop" | "unknown";

/** A browser tab, or a home-screen/installed launch. The macOS and iPhone apps
 * do not report at all, so there is no native value here. */
export type ShellKind = "browser" | "standalone";

export const DEVICES: ReadonlySet<string> = new Set<DeviceClass>([
  "phone",
  "tablet",
  "desktop",
  "unknown",
]);
export const SHELLS: ReadonlySet<string> = new Set<ShellKind>(["browser", "standalone"]);

/** Longest a clock is believed, in seconds. Ten hours is past any real game and
 * keeps a hand-posted number from dragging a mean around. */
export const MAX_SECONDS = 36_000;

/** Longest version string accepted. `0.2.83` is six. */
const MAX_VERSION_LENGTH = 16;
const VERSION_SHAPE = /^\d+\.\d+\.\d+$/;

/** Whole seconds from milliseconds, clamped into a range worth believing. */
export function seconds(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.min(MAX_SECONDS, Math.max(0, Math.round(ms / 1000)));
}

/** A count as it goes on the wire: a whole number in `[0, max]`. Junk becomes
 * 0 rather than rejecting the event — losing a game over a bad move counter
 * would be the wrong trade. */
export function count(value: unknown, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.round(value)));
}

/** One of a closed set, or the empty string. Never `in` or a record lookup:
 * these values arrive over the network, and `constructor` is not a device. */
export function oneOf<T extends string>(value: unknown, allowed: ReadonlySet<string>): T | "" {
  return typeof value === "string" && allowed.has(value) ? (value as T) : "";
}

/** A build version (`0.4.81`), or `""` for anything not shaped like one. */
export function versionOf(value: unknown): string {
  return typeof value === "string" &&
    value.length <= MAX_VERSION_LENGTH &&
    VERSION_SHAPE.test(value)
    ? value
    : "";
}

/** One stored column of a game's dataset: where it sits is its position in the
 * game's array, what it means is `note`, and what goes in it is `get`. **Append
 * only, never renumber** — dashboards read the columns by number. */
export interface DatasetColumn<E, T> {
  name: string;
  note: string;
  get: (event: E) => T;
}
