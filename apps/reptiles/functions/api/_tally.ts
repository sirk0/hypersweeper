import { handleTally as collect, type AnalyticsDataset } from "@tiling/tally";
import { DATASET_BLOBS, DATASET_DOUBLES, parseEvent } from "../../src/analyticsEvent";

export type { AnalyticsDataset };

// Rep-tiles' collector, in standard web types only — a `Request` in, a
// `Response` out — so `tests/unit/collector.test.ts` drives the whole request
// path under vitest's node environment. `tally.ts` is the Cloudflare wrapper,
// and a leading underscore keeps this file out of Pages routing.
//
// The gates — POST only, same-origin only, the size cap, 204 for junk and
// success alike, nothing about the request stored — are every game's:
// `handleTally` in `@tiling/tally`. What is Rep-tiles' is the contract and the
// row: `DATASET_BLOBS` and `DATASET_DOUBLES` in src/analyticsEvent.ts are the
// column layout of `reptiles_game_events`, and the write maps over them, so a
// column's position and its meaning cannot drift apart. **Append only, never
// renumber** — the dashboards read them by number (docs/agents/metrics.md).

export function handleTally(
  request: Request,
  dataset: AnalyticsDataset | undefined,
): Promise<Response> {
  return collect(request, dataset, {
    parse: parseEvent,
    row: (event) => ({
      // The level key: the index, so Analytics Engine samples per level and a
      // level nobody plays keeps its fidelity while a popular one is sampled.
      indexes: [event.level],
      blobs: DATASET_BLOBS.map((column) => column.get(event)),
      doubles: DATASET_DOUBLES.map((column) => column.get(event)),
    }),
  });
}
