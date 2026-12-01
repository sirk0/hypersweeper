import { createReporter } from "@tiling/tally";
import {
  migrationPayload,
  payloadFor,
  type GameFacts,
  type MigrationOutcome,
} from "./analyticsEvent";

// Anonymous play counts: which boards get opened, and how often they get won.
// The whole feature is two events per game (a `start` when a board opens, an
// `end` when it finishes) posted to a Pages Function on this app's own origin,
// which writes one row per event to Cloudflare Workers Analytics Engine. There
// is no third-party script, no cookie, no identifier of any kind, and nothing
// here ever reads a response.
//
// The wire itself — the beacon, the fetch fallback, the Settings switch, the
// device and shell facts — is shared with the other games: `@tiling/tally`
// (packages/tally/src/client.ts), which says how it keeps a failing post from
// ever reaching a move. What is Hypersweeper's is the contract
// (`analyticsEvent.ts`, the pure half that decides what an event *is*) and the
// two call sites in main.ts, which name events, never requests.
//
// The reporter is absent, not merely idle, from every build that has nowhere
// to report to: `__APP_ANALYTICS__` is a build-time constant (vite.config.ts),
// so in the packaged apps and under `npm run dev` the endpoint below folds to
// `null` and the string never reaches the output — which
// scripts/check-offline-assets.mjs asserts for the packaged case.

/** Same-origin and base-aware — the Pages Function is served from the same
 * origin as the app, whatever path that app is mounted at. */
const reporter = createReporter(__APP_ANALYTICS__ ? `${import.meta.env.BASE_URL}api/tally` : null);

/** Turn reporting on or off (Settings › Privacy). Validated by the caller —
 * this is a plain boolean preference, like the haptics flag. */
export function setAnalyticsEnabled(on: boolean): void {
  reporter.setEnabled(on);
}

/** Whether anything would be sent — the setting *and* the build. */
export function analyticsEnabled(): boolean {
  return reporter.enabled();
}

/** Report a game event. Fire and forget: returns immediately, never throws,
 * never retries.
 *
 * The caller names the game; the client facts are added here, because they
 * need `navigator`, `window` and a build-time define, none of which the pure
 * half is allowed to touch. */
export function trackGame(facts: GameFacts): void {
  if (!reporter.enabled()) return;
  reporter.send(payloadFor({ ...facts, ...reporter.facts(), version: __APP_VERSION__ }));
}

/** Report an arrival from the game's old address (src/migration.ts): what it
 * did, and nothing about the record it carried. Gated like a game: the build,
 * and the Privacy switch — which, on a record that has just moved in, is the
 * player's own choice from the old address. */
export function trackMigration(outcome: MigrationOutcome): void {
  if (!reporter.enabled()) return;
  reporter.send(migrationPayload(outcome, { ...reporter.facts(), version: __APP_VERSION__ }));
}
