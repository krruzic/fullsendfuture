// The battle setup's two steps as plain state (no DOM; the tests drive it): STAGE (pick the arena from the running
// order) then RULES (the match card for that arena, locked). Forward (A / Start) and back (B) move between them:
// A on the stage opens the rules, A on the rules goes to the car select unless the rules clash; B on the rules goes
// back to the stage, B on the stage leaves to the main menu. The arena only changes on the stage step.
export type SetupStep = "stage" | "rules";

export class SetupFlow {
  step: SetupStep = "stage";

  constructor(
    public arenas: readonly string[],
    public arena: string,
  ) {}

  /** Moves the arena cursor (stage step only); returns whether it changed. */
  move(d: number): boolean {
    if (this.step !== "stage" || !d) return false;
    const n = this.arenas.length;
    const i = this.arenas.indexOf(this.arena);
    const next = this.arenas[(((i + Math.sign(d)) % n) + n) % n];
    if (next === this.arena) return false;
    this.arena = next;
    return true;
  }

  /** Picks an arena directly (a click on the stage step); returns whether it was already the chosen one. */
  pick(id: string): boolean {
    if (this.step !== "stage" || !this.arenas.includes(id)) return false;
    const same = this.arena === id;
    this.arena = id;
    return same;
  }

  /** Forward: "rules" (the card opens), "cars" (on to the car select), "blocked" (the rules clash). */
  forward(clash: boolean): "rules" | "cars" | "blocked" {
    if (this.step === "stage") {
      this.step = "rules";
      return "rules";
    }
    return clash ? "blocked" : "cars";
  }

  /** Back: "stage" (the card closes) or "main" (leave the setup). */
  back(): "stage" | "main" {
    if (this.step === "rules") {
      this.step = "stage";
      return "stage";
    }
    return "main";
  }
}
