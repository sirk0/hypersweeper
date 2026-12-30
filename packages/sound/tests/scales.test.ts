import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCALE,
  gridNote,
  inScale,
  noteFor,
  resolveScale,
  SCALE_CHOICES,
  scaleLabel,
  scaleVoices,
  SOUND_PRESETS,
  SOUND_SCALES,
} from "../src/index";

const CHIME = SOUND_PRESETS["chime"]!;

describe("the scales", () => {
  it("lists Original first, and resolves anything unknown to it", () => {
    expect(SCALE_CHOICES[0]).toBe(DEFAULT_SCALE);
    expect(SCALE_CHOICES).toHaveLength(8);
    for (const key of ["polka", "toString", null, undefined]) {
      expect(resolveScale(key)).toBe(DEFAULT_SCALE);
    }
    expect(scaleLabel(DEFAULT_SCALE)).toBe("Original");
    expect(scaleLabel("hijaz")).toBe("Hijaz");
  });

  it("leaves a preset exactly as it is under Original", () => {
    for (const preset of Object.values(SOUND_PRESETS)) {
      expect(inScale(preset, DEFAULT_SCALE)).toBe(preset);
    }
  });

  it("is one octave falling from the root, spelled downward to three octaves", () => {
    for (const [key, { grid, degrees }] of Object.entries(SOUND_SCALES)) {
      expect(grid[0], key).toBe(0);
      for (let i = 1; i < grid.length; i++) expect(grid[i]!, key).toBeLessThan(grid[i - 1]!);
      expect(grid.at(-1)!, key).toBeGreaterThan(-12);
      expect(degrees, key).toHaveLength(11); // 3..13 sides
      for (let i = 1; i < degrees.length; i++) {
        expect(degrees[i]!, key).toBeGreaterThan(degrees[i - 1]!);
      }
      const preset = inScale(CHIME, key);
      expect(gridNote(preset, degrees.at(-1)!), key).toBeGreaterThanOrEqual(-36);
      expect(noteFor(preset, 3), key).toBeCloseTo(CHIME.rootHz);
    }
  });

  it("changes the notes and keeps the character, and the climb of a flood", () => {
    const preset = inScale(CHIME, "diminished");
    expect(preset.timbre).toBe(CHIME.timbre);
    expect(preset.open).toBe(CHIME.open);
    expect(preset.cascade.rise / preset.grid.length).toBeCloseTo(
      CHIME.cascade.rise / CHIME.grid.length,
    );
  });

  it("plays a scale from its tonic up to the octave", () => {
    const steps = scaleVoices(inScale(CHIME, "rast")).map(
      (v) => Math.log2(v.freq / CHIME.rootHz) * 12 + 12,
    );
    [0, 2, 3.5, 5, 7, 9, 10.5, 12].forEach((step, i) => expect(steps[i]).toBeCloseTo(step));
    expect(steps).toHaveLength(8);
  });
});
