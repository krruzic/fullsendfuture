// The car select's state with no DOM (tests drive it): four seats, each joined or not, a cursor over its rows (car,
// the four parts, three paint zones, livery, rims, team when teams are on, READY), the values the rows change, the
// ready flags and the all-ready countdown (any change of heart cancels it).
import { CAR_IDS } from "../sim/cars.ts";
import { PARTS, type PartSlot } from "../sim/parts.ts";
import { RIMS } from "../view/carModels.ts";
import { COLOURS, LIVERY_OPTIONS, TEAMS, canStart, type PlayerSetup } from "./setup.ts";

export type Row = "car" | PartSlot | "paint1" | "paint2" | "paint3" | "livery" | "rim" | "team" | "ready";
export const ROW_LABEL: Record<Row, string> = {
  car: "CAR",
  engine: "ENGINE",
  trans: "GEARBOX",
  tyres: "TYRES",
  frame: "FRAME",
  paint1: "BODY",
  paint2: "ACCENT",
  paint3: "TRIM",
  livery: "LIVERY",
  rim: "RIMS",
  team: "TEAM",
  ready: "READY",
};

export interface Seat {
  joined: boolean;
  row: number;
  ready: boolean;
  setup: PlayerSetup;
}

export const COUNTDOWN = 3;

const wrap = (i: number, n: number) => ((i % n) + n) % n;

export class CarSelectState {
  seats: Seat[];
  /** Seconds left of the all-ready countdown, or null. */
  countdown: number | null = null;

  constructor(
    setups: PlayerSetup[],
    public teams: boolean,
  ) {
    this.seats = setups.map((s) => ({ joined: false, row: 0, ready: false, setup: structuredClone(s) }));
  }

  rows(): Row[] {
    const r: Row[] = ["car", "engine", "trans", "tyres", "frame", "paint1", "paint2", "paint3", "livery", "rim"];
    if (this.teams) r.push("team");
    r.push("ready");
    return r;
  }

  row(seat: number): Row {
    const rows = this.rows();
    return rows[Math.min(this.seats[seat].row, rows.length - 1)];
  }

  join(seat: number): void {
    const s = this.seats[seat];
    if (s.joined) return;
    s.joined = true;
    s.row = 0;
    s.ready = false;
    this.countdown = null;
  }

  leave(seat: number): void {
    const s = this.seats[seat];
    s.joined = false;
    s.ready = false;
    this.check();
  }

  joined(): number[] {
    return this.seats.flatMap((s, i) => (s.joined ? [i] : []));
  }

  move(seat: number, dy: number): void {
    const s = this.seats[seat];
    if (!s.joined || s.ready || !dy) return;
    s.row = wrap(s.row + dy, this.rows().length);
  }

  /** Steps the value on the seat's row. Returns whether anything changed. */
  change(seat: number, dx: number): boolean {
    const s = this.seats[seat];
    if (!s.joined || s.ready || !dx) return false;
    const p = s.setup;
    const step = <T>(list: readonly T[], cur: T) => list[wrap(list.indexOf(cur) + dx, list.length)];
    const row = this.row(seat);
    switch (row) {
      case "car":
        p.car = step(CAR_IDS, p.car);
        break;
      case "engine":
      case "trans":
      case "tyres":
      case "frame": {
        const ids = PARTS[row].map((x) => x.id);
        p.parts = { ...p.parts, [row]: step(ids, p.parts[row]) };
        break;
      }
      case "paint1":
      case "paint2":
      case "paint3": {
        const k = Number(row[5]) - 1;
        p.zones[k] = step(COLOURS, p.zones[k]);
        break;
      }
      case "livery":
        p.livery = step(LIVERY_OPTIONS, p.livery);
        break;
      case "rim":
        p.rim = step(RIMS, p.rim);
        break;
      case "team":
        p.team = wrap(p.team + dx, TEAMS.length);
        break;
      case "ready":
        return false;
    }
    return true;
  }

  /** A press of OK: on READY the seat is ready, elsewhere it moves down a row (toward READY). */
  confirm(seat: number): "ready" | "next" | null {
    const s = this.seats[seat];
    if (!s.joined || s.ready) return null;
    if (this.row(seat) === "ready") {
      s.ready = true;
      this.check();
      return "ready";
    }
    s.row++;
    return "next";
  }

  /** A press of BACK: unready, else jump to the top row, else leave (on the top row). */
  back(seat: number): "unready" | "top" | "leave" | null {
    const s = this.seats[seat];
    if (!s.joined) return null;
    if (s.ready) {
      s.ready = false;
      this.countdown = null;
      return "unready";
    }
    if (s.row > 0) {
      s.row = 0;
      return "top";
    }
    this.leave(seat);
    return "leave";
  }

  allReady(): boolean {
    const j = this.joined();
    return j.length > 0 && j.every((i) => this.seats[i].ready) && canStart(this.players(), this.teams);
  }

  /** Joined seats' setups, in seat order. */
  players(): PlayerSetup[] {
    return this.joined().map((i) => this.seats[i].setup);
  }

  private check(): void {
    if (this.allReady()) this.countdown ??= COUNTDOWN;
    else this.countdown = null;
  }

  /** Advances the countdown; true when it runs out (start the battle). */
  tick(dt: number): boolean {
    this.check();
    if (this.countdown === null) return false;
    this.countdown -= dt;
    return this.countdown <= 0;
  }
}
