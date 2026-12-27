// Melee's hangar floor paint (src/view/floorPaint.ts): the aircraft stand round the parked jet (nose-wheel line, stop
// bar, the red-and-white equipment restraint line, STAND 2), the hazard border along the pool's long sides and the
// ramp ends, hazard boxes round the columns, numbered parking bays under both mezzanines (lines on the
// leg grid), a walkway in front of each row of bays with crossings under the gantry, zone letters on the open floor,
// stencils; and what years of use leave: grime along the wall feet and round the columns, oil under the engines and
// by the fuel tanks, rubber where cars land and turn. Lettering from our fonts.
import type { Painter } from "./floorPaint.ts";
import { FONTS } from "./env/kit.ts";
import { MELEE_POSTS } from "../sim/arenas/battle.ts";

const YEL = "#d9aa1a",
  WHT = "#9aaca8",
  RED = "#c8402c",
  WALK = "#2a6a88";
type G = CanvasRenderingContext2D;

function line(g: G, x0: number, z0: number, x1: number, z1: number, w: number, col: string, dash?: number[]): void {
  g.strokeStyle = col;
  g.lineWidth = w;
  g.lineCap = "butt";
  g.setLineDash(dash ?? []);
  g.beginPath();
  g.moveTo(x0, z0);
  g.lineTo(x1, z1);
  g.stroke();
  g.setLineDash([]);
}

/** A band of diagonal stripes (two colours) filling the rect. */
function stripes(g: G, x0: number, z0: number, x1: number, z1: number, a: string, b: string, pitch = 0.9): void {
  g.save();
  g.beginPath();
  g.rect(x0, z0, x1 - x0, z1 - z0);
  g.clip();
  g.fillStyle = a;
  g.fillRect(x0, z0, x1 - x0, z1 - z0);
  g.fillStyle = b;
  const h = z1 - z0 + x1 - x0;
  for (let u = x0 - h; u < x1 + h; u += pitch) {
    g.beginPath();
    g.moveTo(u, z0);
    g.lineTo(u + pitch / 2, z0);
    g.lineTo(u + pitch / 2 + (z1 - z0), z1);
    g.lineTo(u + (z1 - z0), z1);
    g.fill();
  }
  g.restore();
}

/** Stencilled text centred on (x, z), cap height h (m), turned by rot (rad; 0 reads looking toward -z, PI toward +z, PI / 2 toward +x). */
function text(g: G, s: string, x: number, z: number, h: number, rot: number, col: string, body = false): void {
  g.save();
  g.translate(x, z);
  g.rotate(rot);
  g.scale(h / 100, h / 100);
  g.fillStyle = col;
  g.font = body ? `800 138px ${FONTS.body}` : `900 138px ${FONTS.display}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(s, 0, 6);
  // stencil bridges
  g.globalCompositeOperation = "destination-out";
  const w = g.measureText(s).width;
  for (let u = -w / 2 + 22; u < w / 2; u += 47) g.fillRect(u, -70, 5, 140);
  g.restore();
}

/** A soft dark stain: n blobs scattered within r of (x, z). */
function stain(g: G, R: () => number, x: number, z: number, r: number, n: number, a: number, col = "8,14,14"): void {
  for (let i = 0; i < n; i++) {
    const an = R() * Math.PI * 2,
      d = Math.sqrt(R()) * r,
      br = r * (0.25 + R() * 0.5);
    const cx = x + Math.cos(an) * d,
      cz = z + Math.sin(an) * d;
    const gr = g.createRadialGradient(cx, cz, 0, cx, cz, br);
    gr.addColorStop(0, `rgba(${col},${a})`);
    gr.addColorStop(0.6, `rgba(${col},${a * 0.5})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(cx - br, cz - br, br * 2, br * 2);
  }
}

/** A pair of tyre arcs: rubber laid down through a turn of radius rad about (cx, cz) from a0 to a1. */
function rubber(g: G, cx: number, cz: number, rad: number, a0: number, a1: number, a: number): void {
  g.lineCap = "round";
  for (const off of [-0.8, 0.8]) {
    g.strokeStyle = `rgba(6,10,10,${a})`;
    g.lineWidth = 0.32;
    g.beginPath();
    g.arc(cx, cz, rad + off, a0, a1);
    g.stroke();
  }
}

/** Every column that stands on the floor: the mezzanines' four, the gantry's two. */
const POSTS: [number, number][] = [];
for (const s of [-1, 1])
  POSTS.push([0, s * MELEE_POSTS.gantry], ...MELEE_POSTS.x.map((x): [number, number] => [x, s * MELEE_POSTS.z]));

/** The parking bays' lines (deck(): 200 m wide, a leg every 197 / 15 m from x = -98.5). */
const LEG_X = Array.from({ length: 16 }, (_, i) => -98.5 + (197 * i) / 15);

function draw(g: G): void {
  let seed = 7;
  const R = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;

  // ---- wear first (paint goes over it): grime along the wall feet, at the columns, in the bays
  for (const [x0, z0, x1, z1] of [
    [-100, -70, 100, -66.5],
    [-100, 66.5, 100, 70],
    [-100, -70, -96.5, 70],
    [96.5, -70, 100, 70],
  ]) {
    const horiz = x1 - x0 > z1 - z0;
    const out = horiz ? (z0 < 0 ? [x0, z0, x0, z1] : [x0, z1, x0, z0]) : x0 < 0 ? [x0, z0, x1, z0] : [x1, z0, x0, z0];
    const gr = g.createLinearGradient(out[0], out[1], out[2], out[3]);
    gr.addColorStop(0, "rgba(8,14,14,0.5)");
    gr.addColorStop(0.45, "rgba(8,14,14,0.2)");
    gr.addColorStop(1, "rgba(8,14,14,0)");
    g.fillStyle = gr;
    g.fillRect(x0, z0, x1 - x0, z1 - z0);
  }
  for (let i = 0; i < 90; i++) {
    // patches of deeper dirt along the walls
    const along = R() * 680,
      s = along < 200 ? 0 : along < 400 ? 1 : along < 540 ? 2 : 3;
    const t = s < 2 ? along - s * 200 - 100 : along - (s === 2 ? 400 : 540) - 70;
    const [x, z] = s === 0 ? [t, -69] : s === 1 ? [t, 69] : s === 2 ? [-99, t] : [99, t];
    stain(g, R, x, z, 2.2, 3, 0.16);
  }
  for (const [x, z] of POSTS) stain(g, R, x, z, 2.6, 12, 0.14);
  // oil under the jet's engines and along its belly, drips by the fuel tanks, the container stack
  stain(g, R, -69, -5, 2.6, 16, 0.3, "5,7,6");
  stain(g, R, -58, -5, 4, 12, 0.14, "5,7,6");
  stain(g, R, -50, -5, 1.2, 6, 0.25, "5,7,6");
  for (const [x, z] of [
    [-86, -8],
    [-88, -13],
    [86, 8],
    [88, 13],
  ])
    stain(g, R, x, z, 2.4, 12, 0.24, "5,7,6");
  stain(g, R, 58, -6, 5, 12, 0.1);
  // parking bays: a dark drip patch in most of them
  for (const s of [-1, 1])
    for (let i = 0; i < 15; i++)
      if (R() < 0.75)
        stain(g, R, (LEG_X[i] + LEG_X[i + 1]) / 2 + (R() - 0.5) * 3, s * (58 + R() * 7), 1.4, 7, 0.22, "5,7,6");
  // rubber: the runs into and out of the pool, the turns at the feet of the wall ramps, under the gantry
  for (const sx of [-1, 1])
    for (let i = 0; i < 9; i++) {
      const z = (R() - 0.5) * 14;
      line(g, sx * 30.5, z, sx * (37 + R() * 9), z + (R() - 0.5) * 3, 0.3, `rgba(6,10,10,${0.12 + R() * 0.16})`);
      line(g, sx * 30.5, z + 1.6, sx * (37 + R() * 9), z + 1.6 + (R() - 0.5) * 3, 0.3, "rgba(6,10,10,0.16)");
    }
  rubber(g, 86, 18, 9, Math.PI * 0.1, Math.PI * 0.75, 0.22);
  rubber(g, 84, 16, 13, Math.PI * 0.2, Math.PI * 0.7, 0.14);
  rubber(g, -86, -18, 9, Math.PI * 1.1, Math.PI * 1.75, 0.22);
  rubber(g, -84, -16, 13, Math.PI * 1.2, Math.PI * 1.7, 0.14);
  for (let i = 0; i < 26; i++) {
    const x = (R() - 0.5) * 170,
      z = (R() - 0.5) * 100;
    if (Math.abs(x) < 34 && Math.abs(z) < 13) continue;
    const a0 = R() * 6.28;
    rubber(g, x, z, 5 + R() * 12, a0, a0 + 0.4 + R() * 1.1, 0.08 + R() * 0.12);
  }

  // ---- the pool: hazard border along the long sides, solid yellow bars and chevrons where the ramps start
  for (const s of [-1, 1]) {
    stripes(g, -31.2, s > 0 ? 9.35 : -10.25, 31.2, s > 0 ? 10.25 : -9.35, YEL, "#161a1a", 1.1);
    line(g, -31.2, s * 10.6, 31.2, s * 10.6, 0.12, WHT);
    line(g, s * 31.5, -10.25, s * 31.5, 10.25, 0.5, YEL);
    for (let z = -7.5; z <= 7.6; z += 3) {
      // arrows into the pool
      g.fillStyle = WHT;
      g.beginPath();
      g.moveTo(s * 32.6, z);
      g.lineTo(s * 34.6, z - 0.9);
      g.lineTo(s * 34.6, z - 0.3);
      g.lineTo(s * 36.8, z - 0.3);
      g.lineTo(s * 36.8, z + 0.3);
      g.lineTo(s * 34.6, z + 0.3);
      g.lineTo(s * 34.6, z + 0.9);
      g.fill();
    }
  }
  // ---- columns: a hazard box round each base
  for (const [x, z] of POSTS) {
    stripes(g, x - 2.0, z - 2.0, x + 2.0, z + 2.0, YEL, "#161a1a", 0.8);
    g.clearRect(x - 1.5, z - 1.5, 3, 3);
  }

  // ---- the aircraft stand: nose-wheel line, stop bar, restraint line (red with white), wing-tip marks, STAND 2
  line(g, -80, -5, -33, -5, 0.3, YEL);
  line(g, -33, -5, -33, -5, 0.3, YEL);
  line(g, -47.5, -7.5, -47.5, -2.5, 0.45, YEL);
  line(g, -46.4, -6.4, -46.4, -3.6, 0.2, YEL);
  g.strokeStyle = RED;
  g.lineWidth = 0.34;
  g.setLineDash([]);
  const stand = () => {
    g.beginPath();
    g.roundRect(-81, -23, 46, 34, 5);
    g.stroke();
  };
  stand();
  g.strokeStyle = WHT;
  g.lineWidth = 0.12;
  g.setLineDash([1.2, 1.2]);
  stand();
  g.setLineDash([]);
  text(g, "STAND 2", -31.2, -5, 2.0, -Math.PI / 2, YEL);
  for (const z of [-16.5, 6.5]) {
    line(g, -62, z, -54, z, 0.2, WHT);
    line(g, -58, z - 1, -58, z + 1, 0.2, WHT);
  }
  text(g, "WING TIP", -58, -18.2, 0.7, 0, WHT, true);
  text(g, "NO STEP  ·  ENGINE INTAKE", -52, 9.3, 0.6, Math.PI, RED, true);

  // ---- parking bays under the mezzanines (bays between the legs), numbered; the store rooms' ends are skipped
  for (const s of [-1, 1]) {
    const from = s > 0 ? 0 : 1,
      to = s > 0 ? 14 : 15;
    for (let i = from; i <= to; i++) {
      line(g, LEG_X[i], s * 54.4, LEG_X[i], s * 68.6, 0.16, WHT);
      // a T at the open end
      line(g, LEG_X[i] - 0.7, s * 54.4, LEG_X[i] + 0.7, s * 54.4, 0.16, WHT);
      if (i === to) break;
      const n = s > 0 ? i + 1 : 30 - i;
      // (the gantry crosses the two middle bays: kept clear, hatched)
      const mid = (LEG_X[i] + LEG_X[i + 1]) / 2;
      if (Math.abs(mid) < 8) {
        g.save();
        g.beginPath();
        g.rect(LEG_X[i] + 0.4, Math.min(s * 55, s * 68), LEG_X[i + 1] - LEG_X[i] - 0.8, 13);
        g.clip();
        for (let u = -30; u < 30; u += 1.6) line(g, mid + u, s * 55, mid + u + 13, s * 68, 0.18, YEL);
        g.restore();
        continue;
      }
      text(g, (s > 0 ? "N" : "S") + String(n).padStart(2, "0"), mid, s * 56.4, 1.3, s > 0 ? Math.PI : 0, WHT);
    }
    // the walkway in front of the bays: two white edges on a painted lane, a zebra where the gantry's lane crosses
    const z0 = s > 0 ? 49.2 : -51,
      z1 = z0 + 1.8;
    g.fillStyle = WALK;
    g.globalAlpha = 0.75;
    g.fillRect(-82, z0, 164, 1.8);
    g.globalAlpha = 1;
    g.clearRect(-9, z0 - 0.2, 18, 2.2);
    for (let x = -8.4; x < 8.5; x += 1.2) {
      g.fillStyle = WHT;
      g.fillRect(x, z0 - 0.4, 0.6, 2.6);
    }
    for (const z of [z0, z1]) {
      line(g, -82, z, -9, z, 0.12, WHT);
      line(g, 9, z, 82, z, 0.12, WHT);
    }
    for (const x of [-64, -38, 38, 64]) {
      // a walking figure's stand-in: the word, as hangars letter it
      text(g, "WALKWAY", x, (z0 + z1) / 2, 0.75, s > 0 ? Math.PI : 0, WHT, true);
    }
  }

  // ---- zone letters on the open floor, lane arrows, stencils
  const zones: [string, number, number][] = [
    ["A1", -56, 33],
    ["A2", -19, 33],
    ["A3", 21, 33],
    ["A4", 74, 30],
    ["B1", -74, -30],
    ["B2", -16, -31],
    ["B3", 16, -31],
    ["B4", 56, -35],
  ];
  for (const [s, x, z] of zones) {
    text(g, s, x, z, 3.0, z > 0 ? Math.PI : 0, WHT);
    g.strokeStyle = WHT;
    g.lineWidth = 0.15;
    g.strokeRect(x - 3.4, z - 2.5, 6.8, 5);
  }
  text(g, "FOD CHECK  ·  KEEP FLOOR CLEAR", 22, 16.5, 0.9, Math.PI, YEL, true);
  text(g, "FOD CHECK  ·  KEEP FLOOR CLEAR", -22, -16.5, 0.9, 0, YEL, true);
  text(g, "FUEL  ·  NO NAKED LIGHTS", -84.2, -5.5, 0.8, -Math.PI / 2, RED, true);
  text(g, "FUEL  ·  NO NAKED LIGHTS", 84.2, 5.5, 0.8, Math.PI / 2, RED, true);
  for (const [x, z] of [
    [-90, -8],
    [90, 8],
  ]) {
    g.strokeStyle = RED;
    g.lineWidth = 0.3;
    g.strokeRect(x - 5.2, Math.min(z, z + Math.sign(x) * 5.6) - 4.4, 10.4, 14.4);
  }
  // the container yard east of the pool: a yellow outline with corner marks
  g.strokeStyle = YEL;
  g.lineWidth = 0.25;
  g.setLineDash([3, 1.5]);
  g.strokeRect(40, -22, 40, 40);
  g.setLineDash([]);
  text(g, "CARGO HOLD AREA", 60, 19.4, 0.9, Math.PI, YEL, true);
  // the service ramps (north-east, south-west): a hazard outline, chevrons up both approaches, rubber where cars land
  for (const sg of [1, -1]) {
    const cx = sg * 46,
      cz = sg * 36;
    for (const dz of [-4.5, 4.5]) stripes(g, cx - 12.5, cz + dz - 0.25, cx + 12.5, cz + dz + 0.25, YEL, "#161a1a", 0.8);
    for (const e of [1, -1]) {
      for (let k = 0; k < 3; k++) {
        const x = cx + e * (15 + k * 2.2);
        g.strokeStyle = WHT;
        g.lineWidth = 0.4;
        g.lineJoin = "miter";
        g.beginPath();
        g.moveTo(x + e * 1.2, cz - 2.6);
        g.lineTo(x, cz);
        g.lineTo(x + e * 1.2, cz + 2.6);
        g.stroke();
      }
      for (let i = 0; i < 7; i++) {
        const z = cz + (R() - 0.5) * 6,
          x0 = cx + e * (13 + R() * 6);
        line(g, x0, z, x0 + e * (4 + R() * 9), z + (R() - 0.5) * 1.5, 0.3, `rgba(6,10,10,${0.1 + R() * 0.16})`);
      }
    }
    text(g, "SERVICE RAMP", cx, cz + sg * 5.6, 0.8, sg > 0 ? Math.PI : 0, YEL, true);
  }
  decks(g, R);
  boxes(g);
}

/** Office doors on the mezzanines' back walls (meleeDress.ts OFFICES: the door is 1.6 m west of each). */
const DOORS = [-76, -52, -28, 28, 52, 76].map((x) => x - 1.6);

/** The mezzanines' and the gantry's decks (strips of the map, drawn here in world metres): a walkway along the
 * offices with hatched door thresholds, a lane line, a red-and-white band with arrows along the open edge (all of it:
 * there are no rails), a box junction and GANTRY at the bridge, RAMP at the wall ramp's
 * top; on the gantry hazard edges, chevrons to the gap, a hazard bar before the kicker. */
function decks(g: G, R: () => number): void {
  const arrow = (x: number, z: number, dx: number, dz: number, len: number, col: string) => {
    // (dx, dz): unit direction it points
    const px = -dz,
      pz = dx;
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x + dx * len, z + dz * len);
    g.lineTo(x + dx * len * 0.45 + px * len * 0.34, z + dz * len * 0.45 + pz * len * 0.34);
    g.lineTo(x + dx * len * 0.45 + px * len * 0.12, z + dz * len * 0.45 + pz * len * 0.12);
    g.lineTo(x + px * len * 0.12, z + pz * len * 0.12);
    g.lineTo(x - px * len * 0.12, z - pz * len * 0.12);
    g.lineTo(x + dx * len * 0.45 - px * len * 0.12, z + dz * len * 0.45 - pz * len * 0.12);
    g.lineTo(x + dx * len * 0.45 - px * len * 0.34, z + dz * len * 0.45 - pz * len * 0.34);
    g.fill();
  };
  for (const s of [1, -1]) {
    g.save();
    g.beginPath();
    g.rect(-100, s > 0 ? 71 : 90, 200, 18);
    g.clip();
    g.translate(0, s > 0 ? 19 : 160);
    /** d metres in from the open edge. */
    const Z = (d: number) => s * (52 + d);
    const band = (x0: number, x1: number, d0: number, d1: number) =>
      [x0, Math.min(Z(d0), Z(d1)), x1 - x0, Math.abs(d1 - d0)] as const;
    // the open edge: from the far wall to the wall ramp's corner plate, but the gantry's flared mouth
    const open =
      s > 0
        ? [
            [-99, -17],
            [17, 81],
          ]
        : [
            [-81, -17],
            [17, 99],
          ];
    const [a, b] = s > 0 ? [-91, 83] : [-83, 91];
    // grime at the wall foot, drips at the doors, rubber along the lane
    const gr = g.createLinearGradient(0, Z(18), 0, Z(14.5));
    gr.addColorStop(0, "rgba(8,14,14,0.5)");
    gr.addColorStop(1, "rgba(8,14,14,0)");
    g.fillStyle = gr;
    g.fillRect(...band(-100, 100, 14.5, 18));
    for (let i = 0; i < 26; i++) stain(g, R, -95 + R() * 190, Z(2 + R() * 14), 1.6, 5, 0.14);
    for (let i = 0; i < 16; i++) {
      const x = a + R() * (b - a - 30),
        d = 5 + R() * 7;
      line(g, x, Z(d), x + 12 + R() * 18, Z(d + (R() - 0.5) * 1.6), 0.3, `rgba(6,10,10,${0.08 + R() * 0.12})`);
    }
    // walkway
    g.fillStyle = WALK;
    g.globalAlpha = 0.7;
    g.fillRect(...band(a, b, 15.7, 17.5));
    g.globalAlpha = 1;
    for (const d of [15.7, 17.5]) line(g, a, Z(d), b, Z(d), 0.12, WHT);
    for (const dx of DOORS) {
      g.clearRect(...band(dx - 1.3, dx + 1.3, 15.5, 18));
      stripes(
        g,
        ...([dx - 1.3, Math.min(Z(15.6), Z(17.9)), dx + 1.3, Math.max(Z(15.6), Z(17.9))] as const),
        YEL,
        "#161a1a",
        0.7,
      );
    }
    for (const x of [-64, -40, 40, 64]) text(g, "WALKWAY", x + 4, Z(16.6), 0.7, s > 0 ? Math.PI : 0, WHT, true);
    // lane line
    line(g, a + 4, Z(8.6), -10, Z(8.6), 0.18, WHT, [3, 3]);
    line(g, 10, Z(8.6), b - 4, Z(8.6), 0.18, WHT, [3, 3]);
    // the edge: red and white all along, arrows and DROP every 20 m or so
    for (const [x0, x1] of open) {
      stripes(g, x0, Math.min(Z(0.4), Z(1.5)), x1, Math.max(Z(0.4), Z(1.5)), RED, "#c8d0cc", 1.0);
      line(g, x0, Z(1.8), x1, Z(1.8), 0.14, YEL);
      const n = Math.round((x1 - x0) / 20);
      for (let i = 0; i < n; i++) {
        const x = x0 + ((i + 0.5) * (x1 - x0)) / n;
        for (const dx of [-3, 3]) arrow(x + dx, Z(5.2), 0, -s, 3, WHT);
        text(g, "DROP", x, Z(3.4), 0.9, s > 0 ? 0 : Math.PI, RED, true);
      }
    }
    // the gantry: a box junction, its name
    g.strokeStyle = YEL;
    g.lineWidth = 0.18;
    g.strokeRect(...band(-6, 6, 0.4, 7));
    g.save();
    g.beginPath();
    g.rect(...band(-6, 6, 0.4, 7));
    g.clip();
    for (let u = -20; u < 20; u += 2.2) {
      line(g, u, Z(0.4), u + 6.6, Z(7), 0.14, YEL);
      line(g, u + 6.6, Z(0.4), u, Z(7), 0.14, YEL);
    }
    g.restore();
    text(g, "GANTRY", 0, Z(9), 1.3, s > 0 ? 0 : Math.PI, YEL);
    // the wall ramp's top (north: east end, south: west end), the deck's name, a load plate
    text(g, "RAMP", s * 95, Z(6.2), 1.3, s > 0 ? 0 : Math.PI, YEL);
    arrow(s * 95, Z(4.6), 0, -s, 3.4, YEL);
    for (const x of [-58, 58]) text(g, s > 0 ? "NORTH DECK" : "SOUTH DECK", x, Z(11.6), 1.5, s > 0 ? Math.PI : 0, WHT);
    for (const x of [-16, 16]) text(g, "MAX LOAD 5 T", x, Z(13.2), 0.55, s > 0 ? Math.PI : 0, WHT, true);
    rubber(g, s * 90, Z(9), 7, s > 0 ? Math.PI * 0.05 : Math.PI * 1.05, s > 0 ? Math.PI * 0.6 : Math.PI * 1.6, 0.2);
    g.restore();
  }
  // the gantry (stored turned: world z along the map's x)
  g.save();
  g.beginPath();
  g.rect(-100, 109, 104, 12);
  g.clip();
  g.transform(0, 1, 1, 0, -48, 115);
  for (const s of [1, -1]) {
    for (const e of [-1, 1]) {
      const [x0, x1] = e > 0 ? [4.9, 5.8] : [-5.8, -4.9];
      stripes(g, x0, Math.min(s * 15.2, s * 43), x1, Math.max(s * 15.2, s * 43), RED, "#c8d0cc", 1.0);
      line(g, e * 4.7, s * 15.2, e * 4.7, s * 52, 0.14, YEL);
    }
    line(g, 0, s * 22, 0, s * 50, 0.16, WHT, [2.5, 2.5]);
    stripes(g, -5.2, Math.min(s * 15.6, s * 16.8), 5.2, Math.max(s * 15.6, s * 16.8), YEL, "#161a1a", 0.9);
    for (const z of [26, 31, 36]) {
      g.strokeStyle = WHT;
      g.lineWidth = 0.42;
      g.lineJoin = "miter";
      g.beginPath();
      g.moveTo(-2.8, s * (z + 1.5));
      g.lineTo(0, s * z);
      g.lineTo(2.8, s * (z + 1.5));
      g.stroke();
    }
    text(g, "JUMP", 0, s * 20, 1.5, s > 0 ? 0 : Math.PI, YEL);
    text(g, "MAX 5 T  ·  ONE VEHICLE", 0, s * 45, 0.55, s > 0 ? 0 : Math.PI, WHT, true);
    for (let i = 0; i < 8; i++) {
      const x = (R() - 0.5) * 7;
      line(g, x, s * (14 + R() * 6), x + (R() - 0.5), s * (26 + R() * 14), 0.3, `rgba(6,10,10,${0.1 + R() * 0.14})`);
    }
    for (let i = 0; i < 6; i++) stain(g, R, (R() - 0.5) * 9, s * (18 + R() * 30), 1.3, 5, 0.14);
  }
  g.restore();
}

/** Container markings (FloorPaint.boxes; the arena shader lays cell `mark - 1` over that box's long sides and closed
 * end): six made-up lines, one per paint colour (MELEE_TINTS order; +6 = another box of the same line), with their
 * ID codes, data panels and height labels, corner castings, rust run down from the top rail, grime off the bottom
 * rail, forklift scrapes and dents. Drawn in white / rust / soot: the paint colour is the box's tint. */
export const BOXES = { x0: -100, z0: 122, k: 4, cols: 3, cellW: 59, cellH: 11, endX: 48.6 };
const LINES: [string, string, string][] = [
  ["AXLEWORKS", "FREIGHT", "AXWU"],
  ["VOLTEX", "LOGISTICS", "VLTU"],
  ["SPARKWELL", "LINE", "SPKU"],
  ["NITRA", "SHIPPING", "NTRU"],
  ["AEROVANCE", "CARGO", "AVCU"],
  ["TORQUE BARN", "SUPPLY", "TQBU"],
];
function boxes(g: G): void {
  const WH = "#e8e6de",
    RUST = "118,56,22",
    SOOT = "10,10,10";
  for (let i = 0; i < 12; i++) {
    let seed = 91 + i * 7919;
    const R = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
    const [name, sub, pre] = LINES[i % 6];
    const serial = `${pre} ${String(100 + Math.floor(R() * 900))} ${String(100 + Math.floor(R() * 900))} ${Math.floor(R() * 10)}`;
    const ox = BOXES.x0 + (i % BOXES.cols) * BOXES.cellW,
      oz = BOXES.z0 + Math.floor(i / BOXES.cols) * BOXES.cellH;
    const label = (t: string, x: number, y: number, h: number, body = false, align: CanvasTextAlign = "left") => {
      g.save();
      g.translate(x, y);
      g.scale(h / 100, h / 100);
      g.fillStyle = WH;
      g.font = body ? `800 138px ${FONTS.body}` : `900 138px ${FONTS.display}`;
      g.textAlign = align;
      g.textBaseline = "middle";
      g.fillText(t, 0, 6);
      g.restore();
    };
    /** Weather over a face w x 2.6 m: chips out of the lettering, rust from the top rail and the castings, grime. */
    const weather = (w: number) => {
      g.globalCompositeOperation = "destination-out";
      for (let k = 0; k < w * 9; k++) {
        const x = R() * w,
          y = R() * 2.6,
          r = 0.02 + R() * R() * 0.14;
        g.fillStyle = `rgba(0,0,0,${0.5 + R() * 0.5})`;
        g.beginPath();
        g.ellipse(x, y, r * (1 + R() * 2), r, 0, 0, 6.3);
        g.fill();
      }
      // (scrapes: long thin horizontals at fork and bumper height)
      for (let k = 0; k < w * 0.7; k++) {
        const x = R() * w,
          y = 1.2 + R() * 1.2;
        g.fillStyle = "rgba(0,0,0,0.7)";
        g.fillRect(x, y, 0.4 + R() * 1.6, 0.012 + R() * 0.03);
      }
      g.globalCompositeOperation = "source-over";
      for (let k = 0; k < w * 1.1; k++) {
        const x = R() * w,
          y = 1.0 + R() * 1.4,
          l = 0.3 + R() * 1.8;
        g.fillStyle = `rgba(214,216,210,${0.12 + R() * 0.2})`;
        g.fillRect(x, y, l, 0.01 + R() * 0.02);
        g.fillStyle = `rgba(${SOOT},${0.15 + R() * 0.2})`;
        g.fillRect(x, y + 0.03, l * 0.8, 0.012);
      }
      // rust streaks down from the top rail, wider and longer here and there
      for (let k = 0; k < w * 3.2; k++) {
        const x = R() * w,
          l = 0.15 + R() * R() * 1.7,
          ww = 0.02 + R() * 0.07;
        const gr = g.createLinearGradient(0, 0.06, 0, 0.06 + l);
        const a0 = 0.3 + R() * 0.45;
        gr.addColorStop(0, `rgba(${RUST},${a0})`);
        gr.addColorStop(0.5, `rgba(${RUST},${a0 * 0.4})`);
        gr.addColorStop(1, `rgba(${RUST},0)`);
        g.fillStyle = gr;
        g.fillRect(x, 0.06, ww, l);
      }
      // rails: rusted top edge, grimy bottom edge with splash up the panel
      let gr = g.createLinearGradient(0, 0, 0, 0.16);
      gr.addColorStop(0, `rgba(${RUST},0.75)`);
      gr.addColorStop(1, `rgba(${RUST},0)`);
      g.fillStyle = gr;
      g.fillRect(0, 0, w, 0.16);
      gr = g.createLinearGradient(0, 2.6, 0, 2.05);
      gr.addColorStop(0, `rgba(${SOOT},0.7)`);
      gr.addColorStop(0.35, `rgba(${SOOT},0.28)`);
      gr.addColorStop(1, `rgba(${SOOT},0)`);
      g.fillStyle = gr;
      g.fillRect(0, 2.05, w, 0.55);
      // corner posts' edges and the four castings: dark steel blocks in a bloom of rust
      for (const x of [0, w]) {
        const gp = g.createLinearGradient(x, 0, x + (x ? -0.16 : 0.16), 0);
        gp.addColorStop(0, `rgba(${RUST},0.55)`);
        gp.addColorStop(1, `rgba(${RUST},0)`);
        g.fillStyle = gp;
        g.fillRect(Math.min(x, x + (x ? -0.16 : 0.16)), 0, 0.16, 2.6);
        for (const y of [0, 2.6]) {
          const cx = x ? w - 0.09 : 0.09,
            cy = y ? 2.6 - 0.06 : 0.06;
          const gc = g.createRadialGradient(cx, cy, 0.05, cx, cy, 0.42);
          gc.addColorStop(0, `rgba(${RUST},0.75)`);
          gc.addColorStop(1, `rgba(${RUST},0)`);
          g.fillStyle = gc;
          g.fillRect(cx - 0.45, cy - 0.45, 0.9, 0.9);
          g.fillStyle = "rgba(30,30,32,0.9)";
          g.fillRect(cx - 0.09, cy - 0.06, 0.18, 0.12);
          g.fillStyle = "rgba(0,0,0,0.9)";
          g.beginPath();
          g.ellipse(cx, cy, 0.04, 0.028, 0, 0, 6.3);
          g.fill();
        }
      }
      // rust blooms and dents (a dark crease with a pale lip under it)
      for (let k = 0; k < w * 0.8; k++) {
        const x = R() * w,
          y = 0.3 + R() * 2.1,
          r = 0.08 + R() * 0.3;
        const gc = g.createRadialGradient(x, y, 0, x, y, r);
        gc.addColorStop(0, `rgba(${RUST},${0.45 + R() * 0.4})`);
        gc.addColorStop(0.5, `rgba(${RUST},0.25)`);
        gc.addColorStop(1, `rgba(${RUST},0)`);
        g.fillStyle = gc;
        g.fillRect(x - r, y - r, 2 * r, 2 * r);
        const gd = g.createLinearGradient(0, y, 0, y + r * 2.4);
        gd.addColorStop(0, `rgba(${RUST},0.4)`);
        gd.addColorStop(1, `rgba(${RUST},0)`);
        g.fillStyle = gd;
        g.fillRect(x - r * 0.2, y, r * 0.4, r * 2.4);
      }
      for (let k = 0; k < w * 0.35; k++) {
        const x = R() * w,
          y = 0.6 + R() * 1.6,
          rx = 0.15 + R() * 0.35,
          ry = 0.06 + R() * 0.16;
        const gd = g.createRadialGradient(x, y, 0, x, y, rx);
        gd.addColorStop(0, `rgba(${SOOT},0.42)`);
        gd.addColorStop(1, `rgba(${SOOT},0)`);
        g.save();
        g.translate(x, y);
        g.scale(1, ry / rx);
        g.translate(-x, -y);
        g.fillStyle = gd;
        g.fillRect(x - rx, y - rx, 2 * rx, 2 * rx);
        g.restore();
        g.fillStyle = "rgba(226,228,222,0.22)";
        g.fillRect(x - rx * 0.7, y + ry * 0.9, rx * 1.4, 0.015);
      }
    };
    // ---- a long side
    g.save();
    g.beginPath();
    g.rect(ox, oz, 12 * BOXES.k, 2.6 * BOXES.k);
    g.clip();
    g.translate(ox, oz);
    g.scale(BOXES.k, BOXES.k);
    const big = name.length > 9 ? 0.74 : 0.92;
    label(name, 0.75, 1.02, big);
    label(sub, 0.78, 1.78, 0.3, true);
    g.fillStyle = WH;
    g.fillRect(0.75, 2.02, 4.6, 0.07);
    g.fillRect(0.75, 2.14, 2.6, 0.035);
    label(serial, 11.45, 0.42, 0.2, false, "right");
    label(i % 2 ? "45G1" : "42G1", 11.45, 0.7, 0.15, false, "right");
    const data = ["MAX GROSS  30 480 KG", "TARE        3 870 KG", "NET        26 610 KG", "CU. CAP.     76.4 M3"];
    data.forEach((t, k) => label(t, 9.2, 1.34 + k * 0.15, 0.075, true));
    // height label (yellow and black) and a small inspection plate
    g.fillStyle = "#d9aa1a";
    g.fillRect(8.2, 0.3, 0.62, 0.3);
    g.fillStyle = "#161a1a";
    for (let u = 0; u < 4; u++)
      (g.fillRect(8.2 + u * 0.16, 0.3, 0.07, 0.05), g.fillRect(8.2 + u * 0.16, 0.55, 0.07, 0.05));
    g.save();
    g.translate(8.51, 0.455);
    g.scale(0.0013, 0.0013);
    g.fillStyle = "#161a1a";
    g.font = `900 138px ${FONTS.display}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("2.9 M", 0, 6);
    g.restore();
    weather(12);
    g.restore();
    // ---- the closed end
    g.save();
    g.beginPath();
    g.rect(ox + BOXES.endX, oz, 2.45 * BOXES.k, 2.6 * BOXES.k);
    g.clip();
    g.translate(ox + BOXES.endX, oz);
    g.scale(BOXES.k, BOXES.k);
    label(serial.slice(0, 4), 1.225, 0.5, 0.26, false, "center");
    label(serial.slice(5), 1.225, 0.86, 0.2, false, "center");
    label(name, 1.225, 1.42, name.length > 9 ? 0.2 : 0.26, false, "center");
    g.fillStyle = WH;
    g.fillRect(0.45, 1.62, 1.55, 0.04);
    weather(2.45);
    g.restore();
  }
}

export const meleePaint: Painter = {
  rect: [-100, -70, 200, 236],
  ref: 0.09,
  strips: [
    { world: [-100, 52, 100, 70], y: 6, to: [-100, 71] },
    { world: [-100, -70, 100, -52], y: 6, to: [-100, 90] },
    { world: [-6, -52, 6, 52], y: 6, to: [-100, 109], swap: true },
  ],
  boxes: BOXES,
  draw,
};
