// The types of handoff.js, for tests/unit/handoff.test.ts. Not published:
// scripts/build-site.mjs copies the folder without its .d.ts files.

export const RECORD_KEYS: {
  readonly scores: string;
  readonly achievements: string;
  readonly favourites: string;
  readonly settings: string;
};
export function payloadFrom(
  storage: Pick<Storage, "getItem"> | null,
): Record<string, unknown> | null;
export function tokenFor(payload: unknown): Promise<string>;
export function targetFor(newAddress: string, search: string, token: string): string;
