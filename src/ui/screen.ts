// What every front-end screen gets each frame, and what it implements.
import type { NavInput } from "@kindling/input";
import type { Action } from "../app/controls.ts";

export type ScreenName =
  | "title"
  | "main"
  | "options"
  | "credits"
  | "setup"
  | "cars"
  | "loading"
  | "match"
  | "pause"
  | "results"
  | "records"
  | "online";

/** This frame's menu input: everyone merged (any device drives) and each seat on its own. */
export interface Nav extends NavInput<Action> {
  handle: string | null;
  each: NavInput<Action>[];
  /** Start on any pad, Enter on the keyboard (`confirm` is set too, for the screens where it only confirms). */
  start: boolean;
}

export interface Screen {
  readonly el: HTMLElement;
  enter?(arg?: unknown): void;
  leave?(): void;
  update(dt: number, nav: Nav): void;
  /** After the game rendered (copy previews out of its canvas). */
  rendered?(): void;
}
