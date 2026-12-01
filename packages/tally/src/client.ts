// The browser half of the play counter: a fire-and-forget post to the game's
// own Pages Function. A game names its events in its own contract
// (`apps/<game>/src/analyticsEvent.ts`, which shapes a payload) and hands the
// payload here; this file is the wire, the Settings switch, and the client
// facts every event carries.
//
// Three properties the code below is arranged to keep:
//
//   - It cannot break a move. Every global is reached defensively, the whole
//     post is wrapped, nothing is awaited and no failure is surfaced. A 404
//     (a host with no Pages Function), a blocked request (an adblocker) and a
//     204 are all the same to the game.
//   - It is absent, not merely idle, from every build that has nowhere to
//     report to. A game builds its reporter with `endpoint` behind its
//     build-time constant (`__APP_ANALYTICS__ ? "…/api/tally" : null`), so in
//     the packaged apps and under `npm run dev` the endpoint string folds away
//     and never reaches the output — which scripts/check-offline-assets.mjs
//     asserts for the packaged case. A post to a host with no Pages Function
//     404s, and the *browser* logs that to the console, which no care taken
//     here can swallow: a build with no collector must not carry a client for
//     one.
//   - The switch is live. `enabled` is read on every event, so turning it off
//     in Settings stops the game already in progress rather than the next one.
//
// The endpoint is called `tally` rather than `event`, `track` or `collect`,
// because those are the words filter lists match on and a blocked request is a
// lost count.
import { deviceClass, shellKind } from "./device";
import type { DeviceClass, ShellKind } from "./wire";

/** The two facts about the client every event carries. */
export interface ClientFacts {
  device: DeviceClass;
  shell: ShellKind;
}

export interface Reporter {
  /** Turn reporting on or off (Settings › Privacy). */
  setEnabled(on: boolean): void;
  /** Whether anything would be sent — the setting *and* the build. */
  enabled(): boolean;
  /** The device class (worked out once: a rotation does not turn a phone into
   * a tablet, because it reads the screen's shorter edge) and the shell (read
   * every time: iOS settles `display-mode` late on a cold standalone start). */
  facts(): ClientFacts;
  /** Post one event. Does nothing for `null` (an event the contract refused to
   * shape), while switched off, or in a build with no endpoint. Returns
   * immediately, never throws, never retries. */
  send(payload: object | null): void;
}

interface WireGlobals {
  navigator?: { sendBeacon?: (url: string, data: unknown) => boolean };
  fetch?: (url: string, init: Record<string, unknown>) => Promise<unknown>;
  Blob?: new (parts: string[], options: { type: string }) => unknown;
}

/** A reporter posting to `endpoint`, same-origin and base-aware — or, given
 * `null`, one that never posts at all. */
export function createReporter(endpoint: string | null): Reporter {
  let on = true;
  let device: DeviceClass | null = null;
  return {
    setEnabled: (value) => {
      on = value;
    },
    enabled: () => endpoint !== null && on,
    facts: () => {
      device ??= deviceClass();
      return { device, shell: shellKind() };
    },
    send: (payload) => {
      if (endpoint === null || !on || payload === null) return;
      post(endpoint, JSON.stringify(payload));
    },
  };
}

function post(endpoint: string, body: string): void {
  try {
    const g = globalThis as unknown as WireGlobals;
    // sendBeacon first: it survives the page going away, so an event fired by
    // the move that also closes the tab still lands. It answers false when its
    // queue is full, which falls through to fetch rather than dropping the
    // event.
    if (
      g.Blob &&
      g.navigator?.sendBeacon?.(endpoint, new g.Blob([body], { type: "application/json" }))
    ) {
      return;
    }
    if (typeof g.fetch !== "function") return;
    // `keepalive` gives fetch the same survive-the-unload property. The result
    // is never read and a rejection is swallowed: there is nothing the game
    // would do differently either way.
    void g
      .fetch(endpoint, {
        method: "POST",
        body,
        keepalive: true,
        credentials: "omit",
        mode: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
      })
      .catch(() => {});
  } catch {
    /* no navigator, no fetch, a CSP, an extension that replaced either */
  }
}
