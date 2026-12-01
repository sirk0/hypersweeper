import { handleTally as collect, type AnalyticsDataset } from "@tiling/tally";
import { DATASET_BLOBS, DATASET_DOUBLES, datasetIndex, parseEvent } from "../../src/analyticsEvent";

export type { AnalyticsDataset };

// The collector's actual logic, in standard web types only — a `Request` in, a
// `Response` out. `tally.ts` is the thin Cloudflare wrapper around it.
//
// Split out for two reasons. A leading underscore keeps a file out of Pages
// routing, so this is a module rather than a second endpoint; and with no
// Cloudflare types in it, `tests/unit/tally.test.ts` can drive the whole
// request path under vitest's node environment, which the `PagesFunction`
// signature would put out of reach.
//
// The gates — POST only, same-origin only, the size cap, 204 for junk and
// success alike, nothing about the request stored — are shared with every
// game's collector: `handleTally` in `@tiling/tally`
// (packages/tally/src/collector.ts). What is Hypersweeper's is the contract it
// is handed and the row it writes.
//
// Dataset schema. It is not written here: `DATASET_BLOBS` and
// `DATASET_DOUBLES` in src/analyticsEvent.ts are the column layout, and the
// write below maps over them, so a column's position and its meaning cannot
// drift apart. The table, the rules and the queries are in
// docs/agents/metrics.md.
//
// The one rule worth repeating where the write happens: **append only, never
// renumber.** Every dashboard and scripts/metrics.mjs read these by number.

export function handleTally(
  request: Request,
  dataset: AnalyticsDataset | undefined,
): Promise<Response> {
  return collect(request, dataset, {
    parse: parseEvent,
    row: (event) => ({
      // At most one index, 96 bytes. The mode: 179 possible values, and
      // indexing on it means Analytics Engine samples per board, so a board
      // nobody plays keeps its fidelity while a popular one is being sampled.
      indexes: [datasetIndex(event)],
      blobs: DATASET_BLOBS.map((column) => column.get(event)),
      doubles: DATASET_DOUBLES.map((column) => column.get(event)),
    }),
  });
}
