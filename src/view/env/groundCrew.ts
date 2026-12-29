// What serves the aircraft on Melee's airfield (airfield.ts): tugs, bowsers, stairs, baggage trains, belt loaders, power
// carts, crash tenders, a follow-me car, each with its beacon; cones round the stands, chocks under the wheels.
import { as } from "./envTex.ts";
import { type Builder, mul, type Spark, type V3 } from "./kit.ts";

type Kind = "tug" | "fuel" | "stairs" | "carts" | "fire" | "loader" | "power" | "lead";

export function groundCrew(b: Builder, lights: Spark[], R: () => number): void {
  const vehicle = (x: number, z: number, yaw: number, kind: Kind) => {
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw);
    const at = (u: number, v: number): [number, number] => [x + u * cy + v * sy, z - u * sy + v * cy];
    const V = (u: number, h: number, v: number): V3 => [at(u, v)[0], h, at(u, v)[1]];
    const bx = (u: number, h: number, v: number, w: number, hh: number, d: number, col: V3) => {
      const [px, pz] = at(u, v);
      b.box(px, h, pz, w, hh, d, yaw, col, { sub: 60 });
    };
    const yel = as("tank", [0.62, 0.4, 0.03]),
      wht = as("tank", [0.62, 0.62, 0.59]),
      glass = as("galv", [0.03, 0.045, 0.055]),
      gear = as("steel", [0.08, 0.085, 0.09]);
    const wheels = (vs: number[], hw: number, r: number) => {
      for (const v of vs)
        for (const s of [-1, 1])
          b.tube(V(s * (hw - 0.3), r, v), V(s * hw, r, v), r, 10, as("none", [0.025, 0.025, 0.027]), { caps: true });
    };
    // a cab: painted below, glass between its posts, a roof
    const cabin = (v: number, w: number, d: number, h0: number, col: V3) => {
      bx(0, h0, v, w, 0.75, d, col);
      bx(0, h0 + 0.75, v, w - 0.12, 0.8, d - 0.14, glass);
      for (const u of [-1, 1])
        for (const q of [-1, 1]) bx((u * (w - 0.1)) / 2, h0 + 0.75, v + (q * (d - 0.1)) / 2, 0.12, 0.8, 0.12, col);
      bx(0, h0 + 1.55, v, w, 0.12, d, col);
    };
    if (kind === "tug") {
      wheels([-1.6, 1.6], 1.35, 0.52);
      bx(0, 0.45, 0, 2.5, 0.75, 5, yel);
      bx(0, 1.2, 1.2, 2.3, 0.16, 2.4, mul(yel, 0.85));
      cabin(-1.4, 2.1, 1.7, 1.2, yel);
      bx(0, 0.5, 2.7, 2.6, 0.45, 0.35, gear);
      b.bar(V(0, 0.5, 2.8), V(0, 0.4, 5.6), 0.07, yel);
    } else if (kind === "fuel") {
      wheels([4, -1.8, -3.4], 1.3, 0.5);
      bx(0, 0.6, 0, 1.2, 0.35, 10, gear);
      cabin(4.1, 2.5, 2, 0.75, wht);
      b.tube(V(0, 2.2, -4.8), V(0, 2.2, 2.6), 1.2, 16, wht, { caps: true });
      for (const v of [-4.2, -2, 0.2, 2.2]) b.tube(V(0, 2.2, v - 0.05), V(0, 2.2, v + 0.05), 1.23, 16, gear);
      bx(0, 3.36, -1, 0.6, 0.1, 6, as("galv", [0.4, 0.4, 0.4]));
      for (const u of [-1, 1]) bx(u * 1.22, 0.7, -0.9, 0.12, 0.6, 3, as("tank", [0.5, 0.06, 0.03]));
    } else if (kind === "stairs") {
      wheels([-2, 2], 1.2, 0.45);
      bx(0, 0.5, 0, 2.2, 0.45, 6.4, wht);
      cabin(-2.4, 2.1, 1.5, 0.95, wht);
      for (let k = 0; k < 14; k++)
        bx(0, 1 + k * 0.28, -1.4 + k * 0.32, 1.5, 0.06, 0.34, as("galv", [0.42, 0.43, 0.44]));
      for (const u of [-0.8, 0.8]) {
        b.bar(V(u, 0.9, -1.6), V(u, 4.7, 2.9), 0.09, wht);
        b.bar(V(u, 2, -1.6), V(u, 5.8, 2.9), 0.04, wht);
        b.bar(V(u, 4.7, 4.1), V(u, 0.9, 2.8), 0.07, gear);
        for (let k = 0; k <= 5; k++)
          b.bar(V(u, 1 + k * 0.72, -1.4 + k * 0.85), V(u, 2.1 + k * 0.72, -1.4 + k * 0.85), 0.025, wht);
      }
      bx(0, 4.7, 3.6, 1.8, 0.1, 1.5, as("galv", [0.42, 0.43, 0.44]));
    } else if (kind === "fire") {
      // a crash tender: three axles, a glazed cab, the water cannon on its roof
      const red = as("tank", [0.62, 0.05, 0.015]);
      wheels([3.6, -1.4, -3.2], 1.5, 0.68);
      bx(0, 0.75, -0.4, 2.7, 0.5, 10.4, gear);
      bx(0, 1.2, -1.5, 2.9, 2.2, 7.6, red);
      bx(0, 1.9, -1.5, 2.94, 0.32, 7.7, as("none", [0.7, 0.62, 0.05]));
      cabin(3.9, 2.8, 2.3, 1.2, red);
      bx(0, 3.4, -1.4, 2, 0.25, 6.6, as("galv", [0.45, 0.45, 0.45]));
      b.bar(V(0, 3.2, 3.4), V(0, 3.6, 5.6), 0.12, yel);
      bx(0, 2.95, 4.2, 1.7, 0.18, 0.3, [0.05, 0.12, 0.6]);
    } else if (kind === "loader") {
      // a belt loader: a low chassis, the belt up on its jib
      wheels([-2, 2], 1, 0.4);
      bx(0, 0.45, 0, 1.9, 0.5, 6, yel);
      for (const u of [-0.5, 0.5]) b.bar(V(u, 0.95, -3.4), V(u, 3.1, 4.4), 0.12, wht);
      b.quad(
        V(-0.48, 1.06, -3.4),
        V(0.48, 1.06, -3.4),
        V(0.48, 3.2, 4.4),
        V(-0.48, 3.2, 4.4),
        as("none", [0.02, 0.02, 0.022]),
        [0, 1, 0],
        { sub: 60 },
      );
      b.bar(V(0, 0.9, 1), V(0, 2.4, 2.2), 0.1, gear);
      bx(-0.7, 0.95, -1.2, 0.5, 0.9, 0.6, gear);
    } else if (kind === "power") {
      // a ground power cart, its cable run out to the aircraft
      wheels([-1, 1], 0.9, 0.34);
      bx(0, 0.5, 0, 1.7, 1.5, 3, yel);
      bx(0, 0.8, 0, 1.76, 0.7, 2, gear);
      b.bar(V(0, 0.12, 1.5), V(1.6, 0.1, 5), 0.07, as("none", [0.02, 0.02, 0.02]));
      b.bar(V(1.6, 0.1, 5), V(0.6, 0.1, 8), 0.07, as("none", [0.02, 0.02, 0.02]));
    } else if (kind === "lead") {
      // the follow-me car
      wheels([-1.4, 1.4], 0.95, 0.36);
      bx(0, 0.35, 0, 1.9, 0.65, 4.6, yel);
      cabin(-0.4, 1.7, 2.3, 0.95, yel);
      bx(0, 2.65, -0.6, 1.6, 0.6, 0.2, as("none", [0.02, 0.02, 0.022]));
    } else
      for (let k = 0; k < 3; k++) {
        const v0 = k * 3.5;
        for (const q of [-0.9, 0.9])
          for (const s of [-1, 1])
            b.tube(V(s * 0.6, 0.24, v0 + q), V(s * 0.78, 0.24, v0 + q), 0.24, 8, as("none", [0.025, 0.025, 0.027]), {
              caps: true,
            });
        bx(0, 0.42, v0, 1.6, 0.12, 2.8, gear);
        b.bar(V(0, 0.45, v0 + 1.4), V(0, 0.45, v0 + 2.1), 0.05, gear);
        for (let q = 0; q < 8; q++)
          bx((R() - 0.5) * 0.9, 0.54 + (q > 4 ? 0.4 : 0), v0 + (R() - 0.5) * 2, 0.45, 0.3 + R() * 0.14, 0.7, as("render", ([[0.05, 0.06, 0.1], [0.3, 0.05, 0.04], [0.05, 0.05, 0.05], [0.12, 0.2, 0.22], [0.36, 0.28, 0.16]] as V3[])[Math.floor(R() * 5)])); // prettier-ignore
        for (const u of [-0.76, 0.76])
          for (const q of [-1.35, 1.35]) b.bar(V(u, 0.5, v0 + q), V(u, 1.75, v0 + q), 0.03, gear);
        bx(0, 1.75, v0, 1.75, 0.06, 2.95, as("render", [0.08, 0.2, 0.3]));
      }
    lights.push({
      p0: [x, kind === "fuel" ? 3.8 : 2.6, z],
      col: [3, 1.6, 0.1],
      size: 0.5,
      blink: 1.2,
      duty: 0.4,
      phase: R(),
    });
  };
  // the heavy by the hall's door: its tug still on, power in, a bowser under the wing, stairs up
  vehicle(183, 42, Math.PI / 3, "tug");
  vehicle(170, 14, 0.5, "power");
  vehicle(140, 52, 1.05, "fuel");
  vehicle(176, 52, -2.1, "stairs");
  vehicle(128, -20, 0.2, "carts");
  // the terminal's stands
  for (const [i, x] of [40, 110, 250].entries()) {
    vehicle(x - 9, 214 + i * 2, 1.5, "loader");
    vehicle(x - 15, 210 + i * 3, 0.1 - i * 0.2, "carts");
    vehicle(x + 13, 218, 3.0 + i * 0.12, "fuel");
    vehicle(x, 251, Math.PI, "tug");
    vehicle(x - 6, 238, 0.6, "power");
  }
  vehicle(190, 200, 0.4, "stairs");
  vehicle(172, 232, 1.8, "carts");
  // the flight line and the west hangars
  vehicle(159, -146, 0, "power");
  vehicle(197, -150, 0.2, "power");
  vehicle(254, -138, 0.1, "tug");
  vehicle(236, -168, 1.5, "fuel");
  vehicle(-226, -72, -Math.PI / 2, "tug");
  vehicle(-232, 52, 0.3, "fuel");
  vehicle(-222, 116, 1.2, "stairs");
  vehicle(-240, 142, 0.2, "loader");
  // the equipment park: two rows, backs to its edge
  const PARK: Kind[] = ["tug", "loader", "stairs", "power", "carts", "tug", "loader", "stairs"];
  for (let k = 0; k < 8; k++) {
    const x = 74 + (k - 3.5) * 5.75;
    if (k !== 5) vehicle(x, 141, Math.PI, PARK[k]);
    if (k !== 2) vehicle(x, 119, 0, PARK[(k * 3 + 4) % 8]);
  }
  // the bowsers in their bays, two gaps
  for (let k = 0; k < 8; k++) if (k !== 2 && k !== 5) vehicle(-70 + (k - 3.5) * 9.5, -127, 0, "fuel");
  for (const k of [1, 4, 6]) vehicle(-70 + (k - 3.5) * 9.5, -142, Math.PI, k === 4 ? "fire" : "fuel");
  // the boarding stand by the doors, the jets' south row
  vehicle(181, 131, Math.PI * 1.02, "stairs");
  vehicle(196, 138, 1.6, "fuel");
  vehicle(200, 113, 0.3, "loader");
  vehicle(205, 105, 1.2, "carts");
  vehicle(168, 124, -Math.PI / 2, "tug");
  vehicle(45, -146, 0.1, "power");
  vehicle(79, -148, 0.1, "power");
  vehicle(62, -164, 1.5, "fuel");
  vehicle(-186, 79, 1.7, "tug");
  // crash tenders nose out of their station, the follow-me car on the taxiline, bowsers at the rack
  vehicle(109, -279, Math.PI, "fire");
  vehicle(131, -278, Math.PI, "fire");
  vehicle(262, -100, 0, "lead");
  vehicle(-268, 226, 0, "fuel");
  vehicle(-268, 240, 0, "fuel");
  // cones and chocks
  const cone = (x: number, z: number) => {
    b.box(x, 0, z, 0.5, 0.06, 0.5, 0, as("none", [0.03, 0.03, 0.03]), { sub: 60 });
    b.lathe(x, z, [[0.2, 0.05], [0.12, 0.4]], 6, as("none", [0.8, 0.16, 0.01])); // prettier-ignore
    b.lathe(x, z, [[0.12, 0.4], [0.09, 0.55]], 6, as("none", [0.7, 0.7, 0.7])); // prettier-ignore
    b.lathe(x, z, [[0.09, 0.55], [0.03, 0.8]], 6, as("none", [0.8, 0.16, 0.01])); // prettier-ignore
  };
  for (const x of [40, 110, 250]) for (const [u, v] of [[-19.5, 218], [19.5, 218], [-7.6, 235], [7.6, 234], [0, 200]]) cone(x + u, v); // prettier-ignore
  for (let k = 0; k < 9; k++) cone(134 + k * 3.4, 60 - k * 0.2);
  for (const [u, v] of [[118, 22], [122, -4], [170, -9], [196, 60]]) cone(u, v); // prettier-ignore
  for (let k = 0; k < 7; k++) cone(110, -34 + k * 3);
  for (const [x, z, w] of [[40, 226, 2.75], [110, 226, 2.75], [250, 226, 2.75], [372, 62, 0]]) // prettier-ignore
    for (const s of [-1, 1]) for (const d of [-0.75, 0.75]) b.box(x + s * w, 0, z - 1.2 + d, 1, 0.28, 0.25, 0, as("none", [0.75, 0.5, 0.02])); // prettier-ignore
}
