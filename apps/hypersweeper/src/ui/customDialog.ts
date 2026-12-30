import { screens } from "../config/screens";
import { fullModeLabel } from "../modes/catalog";
import {
  findSize,
  maxMines,
  presetOf,
  resize,
  savedSetup,
  saveSetup,
  SIDE_MAX,
  SIDE_MIN,
  sidesOf,
  sidesSize,
  sizesOf,
  standardMines,
  type BoardSize,
  type CustomSetup,
} from "../modes/custom";
import { hasSides } from "../modes/sizes";
import { levelPreview } from "./icons";
import { closeButton, openModal, type ModalHandle } from "./modal";

// The window a board opens while the menu's difficulty row is on Custom: how
// big the board is, how many mines it carries, and Play.
//
// What a board can be is modes/custom.ts's: a slider over the sizes measured
// for it, or on Classic a width and a height, and the mines. It opens on what
// was last played on this board, or on the preset the menu was at.

export interface CustomDialogOptions {
  mode: string;
  /** The preset to open on when this board has no setup of its own yet. */
  difficulty: string;
  /** Whether the open transition runs (the app's animations preference). */
  animate: boolean;
  onPlay(setup: CustomSetup): void;
  onClose(): void;
}

/** How long the size has to rest before its board is drawn: the biggest take
 * half a second, and a slider crosses a dozen sizes in one drag. */
const PREVIEW_DELAY_MS = 90;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

interface Slider {
  /** The heading and the slider under it. */
  readonly nodes: HTMLElement[];
  readonly ring: HTMLElement[];
  paint(value: number, max: number, text: string): void;
}

/** A labelled slider with a button either side: on a phone's 200px of track
 * the buttons are how an exact value is reached. */
function sliderRow(
  key: string,
  label: string,
  min: number,
  onChange: (value: number) => void,
): Slider {
  const value = el("span", "custom-value");
  const head = el("div", "custom-row");
  head.append(el("span", "custom-label", label), value);

  const input = el("input", "settings-range custom-range");
  input.type = "range";
  input.min = String(min);
  input.step = "1";
  input.dataset["custom"] = key;
  input.setAttribute("aria-label", label);
  input.addEventListener("input", () => onChange(Number(input.value)));

  const step = (by: number, sign: string, name: string): HTMLButtonElement => {
    const btn = el("button", "dialog-btn custom-step", sign);
    btn.dataset["step"] = `${key}${by}`;
    btn.setAttribute("aria-label", `${label}: ${name}`);
    btn.addEventListener("click", () => {
      const to = Number(input.value) + by;
      if (to >= min && to <= Number(input.max)) onChange(to);
    });
    return btn;
  };
  const fewer = step(-1, "−", "less");
  const more = step(1, "+", "more");
  const row = el("div", "custom-slider");
  row.append(fewer, input, more);

  return {
    nodes: [head, row],
    ring: [fewer, input, more],
    paint(at, max, text) {
      // The maximum first: a range clamps its value to the one it has.
      input.max = String(max);
      input.value = String(at);
      input.setAttribute("aria-valuetext", text);
      value.textContent = text;
    },
  };
}

const labelOf = (difficulty: string): string =>
  screens.difficulties.find((d) => d.key === difficulty)?.label ?? difficulty;

export function openCustomDialog(host: HTMLElement, opts: CustomDialogOptions): ModalHandle {
  const { mode } = opts;
  const initial = findSize(mode, opts.difficulty, null)!;
  let setup: CustomSetup = savedSetup(mode) ?? {
    ...initial,
    mines: standardMines(mode, initial),
  };

  const card = el("div", "dialog custom-dialog");
  const title = el("h2", "dialog-title", fullModeLabel(mode));
  title.id = "custom-dialog-title";
  const preview = el("div", "custom-preview");
  preview.setAttribute("aria-hidden", "true");

  const moveTo = (size: BoardSize): void => {
    setup = resize(mode, setup, size);
    paint();
  };
  const sizes = sizesOf(mode);
  const width = sliderRow("width", "Width", SIDE_MIN, (w) =>
    moveTo(sidesSize(w, sidesOf(setup)[1])),
  );
  const height = sliderRow("height", "Height", SIDE_MIN, (h) =>
    moveTo(sidesSize(sidesOf(setup)[0], h)),
  );
  const size = sliderRow("size", "Size", 0, (i) => moveTo(sizes[i]!));
  const mines = sliderRow("mines", "Mines", 1, (n) => {
    setup = { ...setup, mines: n };
    paint();
  });
  const sliders = hasSides(mode) ? [width, height, mines] : [size, mines];

  const note = el("p", "info-note custom-note");

  const play = el("button", "dialog-btn dialog-primary", "Play");
  play.dataset["action"] = "play";
  play.addEventListener("click", () => {
    saveSetup(mode, setup);
    opts.onPlay(setup);
  });
  const actions = el("div", "dialog-actions");
  actions.dataset["buttons"] = "1";
  actions.append(play);

  let drawn = "";
  let timer = 0;
  function draw(): void {
    preview.innerHTML = levelPreview(mode, setup.difficulty, setup.size).svg;
  }

  function paint(): void {
    const { cells } = setup;
    if (hasSides(mode)) {
      const [w, h] = sidesOf(setup);
      width.paint(w, SIDE_MAX, String(w));
      height.paint(h, SIDE_MAX, `${h} · ${cells} tiles`);
    } else {
      const at = sizes.findIndex((s) => s.cells === cells);
      const name = setup.size === null ? ` · ${labelOf(sizes[at]!.difficulty)}` : "";
      size.paint(at, sizes.length - 1, `${cells} tiles${name}`);
    }
    mines.paint(
      setup.mines,
      maxMines(cells),
      `${setup.mines} · ${Math.round((100 * setup.mines) / cells)}%`,
    );
    const preset = presetOf(mode, setup);
    note.textContent =
      preset !== null
        ? `This is the standard ${labelOf(preset)} board, so a win counts.`
        : "Custom wins don’t count for best times or achievements.";
    const key = setup.size ?? setup.difficulty;
    if (key !== drawn) {
      window.clearTimeout(timer);
      if (drawn === "") draw();
      else timer = window.setTimeout(draw, PREVIEW_DELAY_MS);
      drawn = key;
    }
  }
  paint();

  const dismiss = closeButton(() => handle.close());
  card.append(dismiss, title, preview, ...sliders.flatMap((s) => s.nodes), note, actions);

  const handle = openModal(host, card, {
    name: "custom",
    labelledBy: title.id,
    animate: opts.animate,
    focusRing: () => [dismiss, ...sliders.flatMap((s) => s.ring), play],
    initialFocus: () => play,
    onClose: () => {
      window.clearTimeout(timer);
      opts.onClose();
    },
  });
  return handle;
}
