// Who drives the pause menu and what their press does, with no DOM (the tests drive it). The pause opens from the
// game's frame (Start / Plus / Options / Esc, any seat) before the menus read their input in the same frame, so
// that very press would also reach the menu and close it again at once (the menu flashed for one frame, only its
// sounds were heard). The gate ignores the pauser's input on the frame it opened; after that Start resumes, B goes
// back (out of a sub-panel, else resumes: the screen decides), A picks the row, up / down move, left / right change
// a value. Only the seat that paused drives it.
export type PauseInput = { back: boolean; confirm: boolean; dy: number; dx?: number; pause: boolean };
export type PauseAction = "resume" | "back" | "select" | "up" | "down" | "left" | "right" | null;

export class PauseGate {
  /** The seat that paused (-1: closed). */
  seat = -1;
  private fresh = false;

  /** Opens for a seat; false if already open (a second pauser waits). */
  open(seat: number): boolean {
    if (this.seat >= 0) return false;
    this.seat = seat;
    this.fresh = true;
    return true;
  }

  close(): void {
    this.seat = -1;
    this.fresh = false;
  }

  /** This frame's input of the pausing seat. */
  input(e: PauseInput | undefined): PauseAction {
    if (this.seat < 0 || !e) return null;
    if (this.fresh) {
      this.fresh = false;
      return null;
    }
    // (a keyboard half can pause and confirm on one key: then it confirms)
    if (e.pause && !e.confirm) return "resume";
    if (e.back) return "back";
    if (e.confirm) return "select";
    if (e.dy) return e.dy > 0 ? "down" : "up";
    if (e.dx) return e.dx > 0 ? "right" : "left";
    return null;
  }
}

export type PauseRow = "resume" | "photo" | "restart" | "cars" | "arena" | "options" | "howto" | "quit";

/** The pause menu's rows. Online the battle goes on for everyone else, so nothing that would end it for the room
 * but QUIT (which leaves the room, or ends it for the host: src/ui/online.ts). */
export function pauseRows(online: boolean): PauseRow[] {
  return online
    ? ["resume", "photo", "options", "howto", "quit"]
    : ["resume", "photo", "restart", "cars", "arena", "options", "howto", "quit"];
}

/** Rows that end the match ask twice ("REALLY QUIT?"). */
export const CONFIRM: ReadonlySet<PauseRow> = new Set(["restart", "cars", "arena", "quit"]);
