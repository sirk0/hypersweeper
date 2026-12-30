import sizesData from "@tiling/data/sizes.json";

// The table of sizes a custom board can have (data/sizes.json), and what a size
// is built from. What a size *means* to a player is modes/custom.ts's.

type Arg = number | string | number[] | null;

export interface SizeRow {
  /** Cells at easy, medium and hard. */
  presets: number[];
  steps: [number, Arg[]][];
}

const ROWS = sizesData.modes as unknown as Record<string, SizeRow>;

export function sizeRow(mode: string): SizeRow {
  const row = Object.hasOwn(ROWS, mode) ? ROWS[mode] : undefined;
  if (!row) throw new Error(`no sizes for ${mode}`);
  return row;
}

/** Whether a board's size is a width and a height rather than one count. */
export function hasSides(mode: string): boolean {
  return mode === "square";
}

/** The builder arguments of a size that is not a preset's, for `buildBoard`. */
export function sizeArgs(mode: string, size: string): Arg[] {
  if (hasSides(mode)) {
    const [width, height] = size.split("x").map(Number) as [number, number];
    return [height, width];
  }
  const step = sizeRow(mode).steps.find(([cells]) => String(cells) === size);
  if (!step) throw new Error(`no size ${size} for ${mode}`);
  return step[1];
}
