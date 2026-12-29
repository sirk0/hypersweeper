import { screens } from "../config/screens";
import { fullModeLabel } from "../modes/catalog";
import {
  clampMines,
  maxMines,
  rescaleMines,
  savedSetup,
  saveSetup,
  type CustomSetup,
} from "../modes/custom";
import { buildBoard, presetMineCount } from "../modes/presets";
import { levelPreview } from "./icons";
import { closeButton, openModal, type ModalHandle } from "./modal";

// The window a board opens while the menu's difficulty row is on Custom: how
// big the board is, how many mines it carries, and Play.
//
// The size is one of the board's three presets and the mines are the player's
// own (modes/custom.ts). It opens on what was last played on this board, or on
// the preset the menu was at.

export interface CustomDialogOptions {
  mode: string;
  /** The size to open on when this board has no setup of its own yet. */
  difficulty: string;
  /** Whether the open transition runs (the app's animations preference). */
  animate: boolean;
  onPlay(setup: CustomSetup): void;
  onClose(): void;
}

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

export function openCustomDialog(host: HTMLElement, opts: CustomDialogOptions): ModalHandle {
  const { mode } = opts;
  const cellsAt = (difficulty: string): number => buildBoard(mode, difficulty).adjacency.size;
  const setup: CustomSetup = savedSetup(mode) ?? {
    difficulty: opts.difficulty,
    mines: presetMineCount(mode, opts.difficulty),
  };
  setup.mines = clampMines(setup.mines, cellsAt(setup.difficulty));

  const card = el("div", "dialog custom-dialog");
  const title = el("h2", "dialog-title", fullModeLabel(mode));
  title.id = "custom-dialog-title";
  const preview = el("div", "custom-preview");
  preview.setAttribute("aria-hidden", "true");

  const sizes = el("div", "custom-sizes");
  sizes.setAttribute("role", "group");
  sizes.setAttribute("aria-label", "Size");
  const sizeButtons = screens.difficulties.map((d) => {
    const btn = el("button", "dialog-btn custom-size", d.label);
    btn.dataset["size"] = d.key;
    btn.addEventListener("click", () => {
      if (d.key === setup.difficulty) return;
      setup.mines = rescaleMines(mode, setup, d.key, cellsAt(d.key));
      setup.difficulty = d.key;
      paintSize();
    });
    return btn;
  });
  sizes.append(...sizeButtons);

  const cellsValue = el("span", "custom-value");
  const sizeHead = el("div", "custom-row");
  sizeHead.append(el("span", "custom-label", "Size"), cellsValue);

  const minesValue = el("span", "custom-value");
  const minesHead = el("div", "custom-row");
  minesHead.append(el("span", "custom-label", "Mines"), minesValue);

  // A slider crosses a 480-tile board in 192 steps on 200px of track, so the
  // buttons either side are how an exact count is reached.
  const slider = el("input", "settings-range custom-range");
  slider.type = "range";
  slider.min = "1";
  slider.step = "1";
  slider.setAttribute("aria-label", "Mines");
  slider.addEventListener("input", () => {
    setup.mines = Number(slider.value);
    paintMines();
  });
  const step = (by: number, sign: string, label: string): HTMLButtonElement => {
    const btn = el("button", "dialog-btn custom-step", sign);
    btn.dataset["step"] = String(by);
    btn.setAttribute("aria-label", label);
    btn.addEventListener("click", () => {
      setup.mines = clampMines(setup.mines + by, cellsAt(setup.difficulty));
      paintMines();
    });
    return btn;
  };
  const fewer = step(-1, "−", "One mine fewer");
  const more = step(1, "+", "One mine more");
  const minesRow = el("div", "custom-mines");
  minesRow.append(fewer, slider, more);

  const note = el("p", "info-note custom-note");

  const play = el("button", "dialog-btn dialog-primary", "Play");
  play.dataset["action"] = "play";
  play.addEventListener("click", () => {
    saveSetup(mode, setup);
    opts.onPlay({ ...setup });
  });
  const actions = el("div", "dialog-actions");
  actions.dataset["buttons"] = "1";
  actions.append(play);

  function paintMines(): void {
    const cells = cellsAt(setup.difficulty);
    slider.value = String(setup.mines);
    minesValue.textContent = `${setup.mines} · ${Math.round((100 * setup.mines) / cells)}%`;
    const label = screens.difficulties.find((d) => d.key === setup.difficulty)?.label ?? "";
    const own = presetMineCount(mode, setup.difficulty);
    note.textContent =
      setup.mines === own
        ? `This is the standard ${label} board, so a win counts.`
        : `Standard ${label} has ${own}. Custom wins don’t count for best times or achievements.`;
  }

  function paintSize(): void {
    const cells = cellsAt(setup.difficulty);
    for (const btn of sizeButtons) {
      btn.setAttribute("aria-pressed", String(btn.dataset["size"] === setup.difficulty));
    }
    cellsValue.textContent = `${cells} tiles`;
    slider.max = String(maxMines(cells));
    preview.innerHTML = levelPreview(mode, setup.difficulty).svg;
    paintMines();
  }
  paintSize();

  const dismiss = closeButton(() => handle.close());
  card.append(dismiss, title, preview, sizeHead, sizes, minesHead, minesRow, note, actions);

  const handle = openModal(host, card, {
    name: "custom",
    labelledBy: title.id,
    animate: opts.animate,
    focusRing: () => [dismiss, ...sizeButtons, fewer, slider, more, play],
    initialFocus: () => play,
    onClose: opts.onClose,
  });
  return handle;
}
