// The old address's page: hypersweeper.pages.dev, after the game moved to
// tiling-games.pages.dev/hypersweeper/. `scripts/build-site.mjs moved` publishes
// this folder there (packaging.json `web.movedFrom`), at `/`, `/index.html` and
// as the 404 page, so every path the old site answered hands the player over.
//
// What it hands over is the record: everything a player has earned lives in
// this origin's localStorage, which the new address cannot read. So the page
// reads the four keys and sends the player on with them in the fragment —
//
//   <new address>?<query>#migrate=<token>   the record, as src/migration.ts reads it
//   <new address>?<query>#migrate           nothing stored here: a redirect only
//
// — where the game imports it at boot, once per browser, and counts the
// arrival. The query is carried over, so a shared board link (?mode=…&seed=…)
// opens its board. The fragment reaches no server.
//
// The payload is the stored records themselves, in the shape each module wrote
// them, and the token is `z` + deflate-raw or `j` + the JSON, base64url either
// way: the format is src/migration.ts's, and tests/unit/handoff.test.ts decodes
// what this writes with that module's own decoder.
//
// A module script, so that test can import it: it runs only in a page. Kept
// free of everything else — no dependency, no build, nothing remote.

/** The keys the record lives under, by the payload field each goes in. */
export const RECORD_KEYS = {
  scores: "ms:scores",
  achievements: "ms:achievements",
  favourites: "ms:favourites",
  settings: "ms:settings",
};

/** The payload for what `storage` holds, or `null` when it holds none of it. A
 * key that does not parse is left out: the game validates every part anyway. */
export function payloadFrom(storage) {
  const payload = { v: 1 };
  let any = false;
  for (const [field, key] of Object.entries(RECORD_KEYS)) {
    let raw = null;
    try {
      raw = storage ? storage.getItem(key) : null;
    } catch {
      raw = null;
    }
    if (raw == null) continue;
    try {
      payload[field] = JSON.parse(raw);
      any = true;
    } catch {
      /* unreadable: not moved */
    }
  }
  return any ? payload : null;
}

function base64url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The token for `payload`: deflated where this browser can (the game, in the
 * same browser, then can too), else plain JSON. */
export async function tokenFor(payload) {
  const json = new TextEncoder().encode(JSON.stringify(payload));
  if (typeof CompressionStream === "function") {
    try {
      const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      const deflated = new Uint8Array(await new Response(stream).arrayBuffer());
      return `z${base64url(deflated)}`;
    } catch {
      /* fall through to plain JSON */
    }
  }
  return `j${base64url(json)}`;
}

/** Where to send the player: the new address, this page's query, and the
 * fragment carrying `token` (`""` for a redirect with nothing to move). */
export function targetFor(newAddress, search, token) {
  return `${newAddress}${search}#migrate${token ? `=${token}` : ""}`;
}

async function handOff() {
  const to = document.querySelector('link[rel="canonical"]').href;
  let token = "";
  try {
    let storage = null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null; // storage blocked: there is nothing to read
    }
    const payload = payloadFrom(storage);
    if (payload) token = await tokenFor(payload);
  } catch {
    token = ""; // never stop a player here: go on without the record
  }
  window.location.replace(targetFor(to, window.location.search, token));
}

if (typeof window !== "undefined" && typeof document !== "undefined") void handOff();
