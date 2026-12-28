// The front end's side of the tags (src/tags): the book, who's driving in tonight's battle (a tag id or a guest per
// human car, in car order; CPU cars never have one), the match being logged and folding it in at full time. A match
// counts only when it ends with a winner and at least one tagged human played; quitting or restarting drops it.
import type { GameEvent, World } from "../sim/world.ts";
import { TagBook } from "../tags/book.ts";
import { MatchLog } from "../tags/stats.ts";

export class TagSession {
  readonly book: TagBook;
  /** Tag id per human car of the battle (null: guest). */
  lineup: (string | null)[] = [];
  private log: MatchLog | null = null;
  private world: World | null = null;
  /** The last match that counted (for the results: whose stats were saved). */
  saved: string[] = [];
  /** Online: the tag names other machines' drivers play as, by car (null / "": a guest driver). Their tags and
   * stats live on their own machines (src/ui/online.ts sets this for each battle). */
  remote: (string | null)[] = [];

  constructor(store: Storage | null) {
    this.book = new TagBook(store);
  }

  /** Car i's tag name: this machine's tag, or the one another machine's driver plays as (null: a guest). */
  name(car: number): string | null {
    return this.book.name(this.lineup[car]) ?? (this.remote[car] || null);
  }

  /** Car i's on-screen name: its tag, else P1..P4 for humans, CPU n for bots. */
  label(car: number, humans = this.lineup.length): string {
    if (car < humans) return this.name(car) ?? `P${car + 1}`;
    return `CPU ${car - humans + 1}`;
  }

  /** HUD / kill feed names for the cars of the battle. */
  names(humans: number, cars: number): string[] {
    return Array.from({ length: cars }, (_, i) => this.label(i, humans));
  }

  /** Every match tick (only while a real battle runs). A new world starts a new log. */
  events(w: World, ev: readonly GameEvent[]): void {
    if (w !== this.world) {
      this.world = w;
      this.log = new MatchLog(w.cars.length);
    }
    this.log?.tick(w, ev);
  }

  /** Full time: fold the match into the tags that played. Returns the tags saved. */
  over(w: World, humans: number, arena: string): string[] {
    this.saved = [];
    const log = w === this.world ? this.log : null;
    this.world = null;
    this.log = null;
    if (!log || !w.over) return this.saved;
    const tags = this.lineup.slice(0, humans);
    const end = { arena, winner: w.over.team, at: Date.now(), cars: w.cars, gun: w.match.gun?.ladder.length };
    if (this.book.record(log, end, tags)) this.saved = tags.filter((t): t is string => !!t);
    return this.saved;
  }

  /** Drop the match in progress (quit). */
  drop(): void {
    this.world = null;
    this.log = null;
  }
}
