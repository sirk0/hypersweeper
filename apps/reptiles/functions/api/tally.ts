import { handleTally } from "./_tally";

// Rep-tiles' collector endpoint: one Analytics Engine data point per play
// event. Everything it does is in `_tally.ts`; this is the Cloudflare shape
// round it.
//
// Rep-tiles has no Pages project of its own — it is a folder of the shared
// site, tiling-games.pages.dev/rep-tiles/ — and a Pages Function runs only
// from the deployed project's own functions/ folder. So this file is reached
// through site/functions/rep-tiles/api/tally.ts, which re-exports it, and the
// binding is declared in site/wrangler.toml. It lives here, with the game,
// because the contract it validates against is the game's.

interface Env {
  /** Declared in site/wrangler.toml. Undefined if the binding did not reach
   * the deployed project, which `handleTally` survives. */
  REPTILES_EVENTS?: AnalyticsEngineDataset;
}

export const onRequest: PagesFunction<Env> = ({ request, env }) =>
  handleTally(request, env.REPTILES_EVENTS);
