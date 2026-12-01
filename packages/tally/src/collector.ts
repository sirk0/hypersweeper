// The server half of the play counter: what a game's Pages Function does with
// a POST, in standard web types only — a `Request` in, a `Response` out, and
// one hand-written interface for the Analytics Engine binding. A game's
// `functions/api/tally.ts` is the thin Cloudflare wrapper around it, passing
// its own contract's `parse` and the columns it writes.
//
// The behaviour is deliberately dull:
//
//   - It stores nothing about the request. No IP, no country, no colo, no user
//     agent, no referrer, none of `request.cf`. A rare board plus a country is
//     an identifier, and not being one is the entire promise of this feature.
//   - Anything that is not a well-formed event the game's contract knows about
//     is dropped. Junk and success both answer 204 with an empty body, so the
//     endpoint is no oracle for what the validator accepts.
//   - It has no CORS headers, because same-origin is all it is for. (A missing
//     Access-Control-Allow-Origin would not stop a cross-site POST anyway —
//     the Sec-Fetch-Site check below is what declines one.)

/** The one method used off Cloudflare's `AnalyticsEngineDataset`. Written out
 * here so this file needs no Worker types, and so the shape the collector
 * depends on is stated rather than inherited. */
export interface AnalyticsDataset {
  writeDataPoint(point: DataPoint): void;
}

/** One row: at most one index (96 bytes), and the game's blobs and doubles in
 * its column order. */
export interface DataPoint {
  indexes?: string[];
  blobs?: string[];
  doubles?: number[];
}

/** Longest body worth reading. The widest real event of any game is a few
 * hundred bytes; the headroom is for the next field, not for a body worth
 * parsing. */
export const MAX_BODY = 1024;

const NO_CONTENT: ResponseInit = {
  status: 204,
  headers: { "cache-control": "no-store" },
};

/** A game's side of the collector: its contract's validator, and the row a
 * validated event becomes. */
export interface Collector<E> {
  parse: (body: unknown) => E | null;
  row: (event: E) => DataPoint;
}

export async function handleTally<E>(
  request: Request,
  dataset: AnalyticsDataset | undefined,
  game: Collector<E>,
): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, {
      status: 405,
      headers: { allow: "POST", "cache-control": "no-store" },
    });
  }
  // A cross-site POST has no use for this endpoint. Browsers that send the
  // header get declined; ones that do not are let through rather than losing
  // their events, since the header is advisory either way.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return new Response(null, NO_CONTENT);
  }
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY) {
    return new Response(null, NO_CONTENT);
  }

  let event: E | null = null;
  try {
    const text = await request.text();
    // The declared length is a claim; this is the measurement.
    if (text.length > MAX_BODY) return new Response(null, NO_CONTENT);
    event = game.parse(JSON.parse(text) as unknown);
  } catch {
    return new Response(null, NO_CONTENT);
  }
  if (event === null) return new Response(null, NO_CONTENT);

  try {
    dataset?.writeDataPoint(game.row(event));
  } catch {
    // A missing or misbehaving binding must not become a 500 in the player's
    // console. If a report stays empty, the binding is the first thing to
    // check — see "Analytics" in apps/hypersweeper/docs/deploy.md.
  }
  return new Response(null, NO_CONTENT);
}
