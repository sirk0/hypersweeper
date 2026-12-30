import type { SoundPreset } from "./presets";

// The scales a preset can be played in. A preset is a character — timbre,
// envelopes, loudness — and it comes with a pitch collection of its own; a
// scale replaces that collection and nothing else, so any scale works with any
// preset. The default, `original`, is not an entry: it is the absence of one,
// and leaves the preset exactly as presets.ts has it.
//
// The presets' own pentatonics have no semitone and no tritone, so *any* two of
// their notes blend. These scales do have them (and Rast and Seven equal have
// steps no piano has), and that is their character: it is heard where notes
// follow each other, in a flood fill and the flourishes. What must still blend
// is the tiles of one board, which ring at the same instant. So each scale has
// a spelling of its own, searched against the shape sets that share a board:
// thirds, fourths, fifths, sixths and octaves only, near Chime's pitches, and
// no deeper than three octaves (Blocks' 13-gon, at 52 Hz, is as low as a phone
// goes). Hypersweeper's tests/unit/soundHarmony.test.ts holds them to it.

export interface SoundScale {
  key: string;
  label: string;
  /** The settings row's one-line description. */
  hint: string;
  /** The preset fields it replaces; see `SoundPreset`. */
  grid: readonly number[];
  degrees: readonly number[];
}

/** A scale as it is usually written, semitones up from the tonic, as a `grid`:
 * the same notes downward from the tonic an octave up. */
function gridOf(ascending: readonly number[]): number[] {
  return [
    0,
    ...ascending
      .slice(1)
      .reverse()
      .map((step) => step - 12),
  ];
}

const SCALES: readonly SoundScale[] = [
  {
    key: "blues",
    label: "Blues",
    hint: "Minor pentatonic with the blue note",
    grid: gridOf([0, 3, 5, 6, 7, 10]),
    degrees: [0, 2, 5, 8, 11, 12, 13, 14, 16, 17, 18],
  },
  {
    key: "whole-tone",
    label: "Whole tone",
    hint: "Six even steps, dreamy and floating",
    grid: gridOf([0, 2, 4, 6, 8, 10]),
    degrees: [0, 2, 4, 6, 8, 10, 12, 14, 15, 16, 18],
  },
  {
    key: "augmented",
    label: "Augmented",
    hint: "Wide steps and narrow ones, by turns",
    grid: gridOf([0, 3, 4, 7, 8, 11]),
    degrees: [0, 3, 5, 9, 10, 12, 13, 15, 16, 17, 18],
  },
  {
    key: "diminished",
    label: "Diminished",
    hint: "Eight notes, tense and mysterious",
    grid: gridOf([0, 2, 3, 5, 6, 8, 9, 11]),
    degrees: [0, 3, 6, 11, 13, 16, 17, 19, 21, 22, 24],
  },
  {
    key: "hijaz",
    label: "Hijaz",
    hint: "Arabic, with a wide second step",
    grid: gridOf([0, 1, 4, 5, 7, 8, 10]),
    degrees: [0, 3, 5, 10, 12, 14, 15, 17, 18, 19, 21],
  },
  {
    key: "rast",
    label: "Rast",
    hint: "Arabic, with quarter tones",
    grid: gridOf([0, 2, 3.5, 5, 7, 9, 10.5]),
    degrees: [0, 3, 5, 10, 12, 14, 15, 17, 18, 19, 21],
  },
  {
    key: "seven-equal",
    label: "Seven equal",
    hint: "Microtonal: the octave in seven equal steps",
    grid: gridOf(Array.from({ length: 7 }, (_, i) => (i * 12) / 7)),
    degrees: [0, 3, 5, 10, 12, 14, 15, 17, 18, 19, 21],
  },
];

/** The scales, by key, in the order a settings page lists them. */
export const SOUND_SCALES: Record<string, SoundScale> = Object.fromEntries(
  SCALES.map((scale) => [scale.key, scale]),
);

/** The key that means the preset's own collection. */
export const DEFAULT_SCALE = "original";

/** What the picker lists: Original, then the scales. */
export const SCALE_CHOICES: readonly string[] = [DEFAULT_SCALE, ...Object.keys(SOUND_SCALES)];

/** The named scale's key, or `original` for anything this build does not know
 * (`Object.hasOwn`, for the reason `resolveSound` gives). */
export function resolveScale(key: string | null | undefined): string {
  return key != null && Object.hasOwn(SOUND_SCALES, key) ? key : DEFAULT_SCALE;
}

/** A scale's label for the settings row. */
export function scaleLabel(key: string | null | undefined): string {
  return SOUND_SCALES[resolveScale(key)]?.label ?? "Original";
}

/** `preset` played in a scale: itself for `original`. The cascade's rise is
 * counted in degrees, so it is stretched to the new octave's length — a flood
 * climbs in pitch as fast in an eight-note scale as in a five-note one. */
export function inScale(preset: SoundPreset, key: string | null | undefined): SoundPreset {
  const scale = SOUND_SCALES[resolveScale(key)];
  if (!scale) return preset;
  const { grid, degrees } = scale;
  const rise = (preset.cascade.rise * grid.length) / preset.grid.length;
  return { ...preset, grid, degrees, cascade: { ...preset.cascade, rise } };
}

/** A scale in miniature, for a settings swatch: one bar per note, as high as
 * the note is in the octave, 0..1, rising from the tonic to the octave. */
export function scaleSwatchLevels(preset: SoundPreset, key: string): number[] {
  const { grid } = inScale(preset, key);
  return [0, ...grid.map((step) => 1 + step / 12).reverse()];
}
