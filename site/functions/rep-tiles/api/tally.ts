// /rep-tiles/api/tally on the shared site: Rep-tiles' play-count collector.
// A Pages Function runs only from the deployed project's functions/ folder,
// routed by its path, so each game's function is re-exported here under the
// game's folder; the function itself, and the contract it validates against,
// stay with the game (apps/reptiles/functions/api/tally.ts). Its binding,
// REPTILES_EVENTS, is declared in site/wrangler.toml.
export { onRequest } from "../../../../apps/reptiles/functions/api/tally";
