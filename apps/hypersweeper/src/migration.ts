import { loadRecord, parseStored, replaceRecord, seedFromBoards, earned } from "./achievements";
import type { Progress, Stored } from "./achievements";
import type { MigrationOutcome } from "./analyticsEvent";
import { mergeStars, parseStars, replaceStars, storedStars, type Stars } from "./favourites";
import {
  mergeBoards,
  parseEntries,
  replaceBoards,
  storedBoards,
  type ScoreEntry,
} from "./leaderboard";
import { hasStoredSettings, saveSettings, settingsFromRecord, type Settings } from "./settings";
import { storage } from "@tiling/platform";

// Arriving from the game's old address, with the record it kept there.
//
// Everything a player has earned lives in `localStorage` — the best times, the
// achievement record, the starred boards and the settings — and storage belongs
// to one origin. When the game moves to a new address the new origin starts
// empty, so the old one does not answer with a bare redirect: its page reads
// the record and sends the player here with it in the fragment.
//
//   <the game's new address>#migrate              a redirect, nothing to move
//   <the game's new address>#migrate=<token>      a redirect carrying the record
//
// The fragment never reaches a server, so the record is in no request and no
// log. This reads it at boot, before the app reads storage (`main.ts`), takes
// it out of the address, and reports what happened (`trackMigration`) so the
// dashboard can tell redirects from records actually moved. Nothing is shown to
// the player: the game simply opens with their record in it.
//
// **A record moves at most once per browser.** The first one imported sets
// `ms:migrated` here; any record that arrives after it is ignored and reported
// as a `repeat`. When the `moved` count has been zero for long enough, every
// player who was going to come back has, and the old address can be left a
// plain redirect.
//
// **The payload is the stored records themselves**, under the names below, in
// exactly the shape each module writes to its key:
//
//   { v: 1, scores: <ms:scores>, achievements: <ms:achievements>,
//     favourites: <ms:favourites>, settings: <ms:settings> }
//
// so the old address's page can write one with none of this code — it reads
// four keys — and every part is validated here by the same parser that reads
// the key. A part may be missing; it is then simply not moved.
//
// **Importing merges; it never overwrites.** The player may have played at the
// new address already. The fastest three times of both (`mergeBoards`, as the
// iCloud sync does), the larger of each win count, the union of the shapes, the
// earliest date for each unlock, the later change to each star. Settings are
// adopted whole, and only where this browser has never saved any.
//
// **The token** is `z` and the payload deflated (deflate-raw), or `j` and the
// payload as it is, base64url either way.
//
// Not in the App Store builds: they are served from the app, never from an
// address anyone redirects to, and they keep the record through iCloud.

export const MIGRATION_VERSION = 1;

/** The fragment parameter a redirect from the old address carries. */
export const MIGRATION_PARAM = "migrate";

/** Where this browser remembers that a record has been moved into it. */
const MIGRATED_KEY = "ms:migrated";

/** A token longer than this is refused unread, and so is one that inflates
 * past `MAX_JSON`: a full record (every board at every difficulty) is tens of
 * kilobytes, so these only ever stop a token that is not one. */
const MAX_TOKEN = 1_000_000;
const MAX_JSON = 4_000_000;

/** The parts of a record a redirect carries, validated. */
export interface MovedRecord {
  boards: Record<string, ScoreEntry[]>;
  /** `null` when none came (one is seeded from the times on import, as a
   * browser seeds its own). */
  record: Stored | null;
  stars: Stars;
  /** `null` when none came. */
  settings: Settings | null;
}

/** This browser's side of an import. */
export interface LocalRecord {
  boards: Record<string, unknown>;
  record: Stored;
  stars: Stars;
  hasSettings: boolean;
}

export interface MigrationMerge {
  boards: Record<string, ScoreEntry[]>;
  record: Stored;
  stars: Stars;
  /** The settings to save, or `null` to leave them. */
  settings: Settings | null;
  changed: { boards: boolean; record: boolean; stars: boolean };
}

// -- the payload (pure) ------------------------------------------------------

function asObject(raw: unknown): Record<string, unknown> | null {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

/** A payload, validated part by part — or `null` when it is not one this
 * build reads (not an object, or another version). A part that is unreadable
 * costs that part alone. */
export function parseMigration(raw: unknown): MovedRecord | null {
  const payload = asObject(raw);
  if (!payload || payload["v"] !== MIGRATION_VERSION) return null;
  const boardsRaw = asObject(asObject(payload["scores"])?.["boards"]) ?? {};
  const boards: Record<string, ScoreEntry[]> = {};
  for (const [key, list] of Object.entries(boardsRaw)) {
    const entries = parseEntries(list);
    if (entries.length > 0) boards[key] = entries;
  }
  const achievements = asObject(payload["achievements"]);
  const settings = asObject(payload["settings"]);
  return {
    boards,
    record: achievements ? parseStored(achievements) : null,
    stars: parseStars(asObject(payload["favourites"])?.["modes"]),
    settings: settings ? settingsFromRecord(settings) : null,
  };
}

/** JSON with object keys sorted, so "has this changed" is a string compare. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return v;
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) sorted[k] = (v as Record<string, unknown>)[k];
    return sorted;
  });
}

/** Both records' progress, each count the larger of the two. Not the sum: a
 * player who won on both addresses is under-counted, which is the safe way
 * round for a merge that must never inflate a record. */
export function maxProgress(a: Progress, b: Progress): Progress {
  const wins: Record<string, Record<string, number>> = {};
  for (const side of [a.wins, b.wins]) {
    for (const [mode, byDifficulty] of Object.entries(side)) {
      const into = (wins[mode] ??= {});
      for (const [difficulty, n] of Object.entries(byDifficulty)) {
        into[difficulty] = Math.max(into[difficulty] ?? 0, n);
      }
    }
  }
  return {
    wins,
    flagless: Math.max(a.flagless, b.flagless),
    shapes: [...new Set([...a.shapes, ...b.shapes])].sort((x, y) => x - y),
  };
}

/** Unlock dates from both: the earliest known for each, a 0 ("not known")
 * giving way to a real date. */
function earliest(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out = { ...a };
  for (const [id, at] of Object.entries(b)) {
    const have = out[id];
    if (have === undefined || have === 0 || (at > 0 && at < have)) out[id] = at;
  }
  return out;
}

/** This browser's record and the moved one, merged. Pure. */
export function mergeMigration(
  local: LocalRecord,
  incoming: MovedRecord,
  now: number = Date.now(),
): MigrationMerge {
  const before = mergeBoards([local.boards]);
  const boards = mergeBoards([local.boards, incoming.boards]);

  const theirs = incoming.record ?? {
    progress: seedFromBoards(Object.entries(incoming.boards)),
    unlocked: {},
  };
  const progress = maxProgress(local.record.progress, theirs.progress);
  const unlocked = earliest(local.record.unlocked, theirs.unlocked);
  // What the merged progress earns that neither side had marked: dated now,
  // as a browser dates what its own record already earns (`loadStored`).
  const at = Number.isFinite(now) && now > 0 ? Math.floor(now) : 0;
  for (const id of earned(progress)) if (unlocked[id] === undefined) unlocked[id] = at;
  const record: Stored = { progress, unlocked };

  const stars = mergeStars(local.stars, incoming.stars);
  return {
    boards,
    record,
    stars,
    settings: local.hasSettings ? null : incoming.settings,
    changed: {
      boards: stable(boards) !== stable(before),
      record: stable(record) !== stable(local.record),
      stars: stable(stars) !== stable(local.stars),
    },
  };
}

// -- the token ---------------------------------------------------------------

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** All of a stream, or `null` past `limit` bytes. */
async function readAll(
  stream: ReadableStream<Uint8Array>,
  limit: number,
): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** A token's payload, or `null` when it is not a readable one. Never throws. */
export async function decodeMigration(token: string): Promise<unknown> {
  if (token.length < 2 || token.length > MAX_TOKEN) return null;
  const bytes = fromBase64Url(token.slice(1));
  if (!bytes) return null;
  let json: Uint8Array | null;
  try {
    if (token[0] === "j") {
      json = bytes.length <= MAX_JSON ? bytes : null;
    } else if (token[0] === "z" && typeof DecompressionStream === "function") {
      const stream = new Blob([bytes as BlobPart])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw")) as ReadableStream<Uint8Array>;
      json = await readAll(stream, MAX_JSON);
    } else {
      return null;
    }
  } catch {
    return null; // not deflate data
  }
  if (!json) return null;
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json)) as unknown;
  } catch {
    return null;
  }
}

/** What a fragment says: `null` when it is no redirect from the old address,
 * `""` for a redirect carrying nothing, else the token it carries. */
export function migrationIn(hash: string): string | null {
  const match = new RegExp(`^#${MIGRATION_PARAM}(?:=([^&]*))?$`).exec(hash);
  if (!match) return null;
  return match[1] ?? "";
}

// -- this browser ------------------------------------------------------------

/** Whether a record has already been moved into this browser. */
export function alreadyMigrated(): boolean {
  try {
    return storage()?.getItem(MIGRATED_KEY) != null;
  } catch {
    return false;
  }
}

function markMigrated(now: number): void {
  try {
    storage()?.setItem(MIGRATED_KEY, String(Math.floor(now)));
  } catch {
    /* quota exceeded, or storage disabled mid-session */
  }
}

/** Merge a moved record into this browser's, and remember that it came. */
export function importRecord(incoming: MovedRecord, now: number = Date.now()): void {
  // The achievement record first: reading it seeds it from *this* browser's
  // times when there is none, and that must happen before the moved ones land.
  const local: LocalRecord = {
    record: loadRecord(),
    boards: storedBoards(),
    stars: storedStars(),
    hasSettings: hasStoredSettings(),
  };
  const merged = mergeMigration(local, incoming, now);
  // Written whenever the times are, as the iCloud sync does: a missing record
  // would re-seed from the merged times on the next read.
  if (merged.changed.record || merged.changed.boards) replaceRecord(merged.record);
  if (merged.changed.boards) replaceBoards(merged.boards);
  if (merged.changed.stars) replaceStars(merged.stars);
  if (merged.settings) saveSettings(merged.settings);
  markMigrated(now);
}

/** Act on a redirect from the old address, if this page's address is one, and
 * take the fragment out of the address either way — so a reload, a bookmark or
 * the board link the app writes next carries no copy of it. `null` when the
 * address is no such redirect. Runs before the app reads storage (`main.ts`).
 *
 * - `redirect`: the old address had nothing to send.
 * - `moved`:    a record came, and this browser had none moved in before.
 * - `repeat`:   a record came, and one already had — left unread.
 * - `failed`:   a record came that could not be read.
 */
export async function takeMigration(): Promise<MigrationOutcome | null> {
  const token = migrationIn(window.location.hash);
  if (token === null) return null;
  try {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  } catch {
    /* a sandboxed frame may refuse; the import still runs */
  }
  if (token === "") return "redirect";
  if (alreadyMigrated()) return "repeat";
  const incoming = parseMigration(await decodeMigration(token));
  if (!incoming) return "failed";
  importRecord(incoming);
  return "moved";
}
