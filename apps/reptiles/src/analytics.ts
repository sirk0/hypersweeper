import { createReporter } from "@tiling/tally";
import { payloadFor, type GameFacts } from "./analyticsEvent";

// Anonymous play counts: which levels get opened, finished and left, and for
// how long. Up to three events a board (`analyticsEvent.ts` says what each
// is), posted to a Pages Function on the site's own origin — the shared site's
// `/rep-tiles/api/tally`, functions/api/tally.ts — which writes one row each
// to Cloudflare Workers Analytics Engine. No third-party script, no cookie, no
// identifier of any kind, and nothing here ever reads a response.
//
// The wire, the Settings switch and the device and shell facts are
// `@tiling/tally`'s, shared with Hypersweeper (packages/tally/src/client.ts,
// which says how a failing post is kept from ever reaching a move). The
// reporter is absent from every build with nowhere to report to:
// `__APP_ANALYTICS__` is a build-time constant (vite.config.ts), so in the
// packaged apps, a PR preview and `npm run dev` the endpoint below folds to
// `null` and the string never reaches the bundle —
// scripts/check-offline-assets.mjs asserts it for the packaged builds.

const reporter = createReporter(__APP_ANALYTICS__ ? `${import.meta.env.BASE_URL}api/tally` : null);

/** Turn reporting on or off (Settings › Privacy); live, so it stops the board
 * in play too. */
export function setAnalyticsEnabled(on: boolean): void {
  reporter.setEnabled(on);
}

/** Whether this build carries the counter at all — what decides whether
 * Settings shows its switch. */
export const ANALYTICS_BUILD = __APP_ANALYTICS__;

/** Report a board's event. Fire and forget: returns at once, never throws,
 * never retries. */
export function trackPlay(facts: GameFacts): void {
  if (!reporter.enabled()) return;
  reporter.send(payloadFor({ ...facts, ...reporter.facts(), version: __APP_VERSION__ }));
}
