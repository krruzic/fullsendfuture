// The venue map's streets as finished pictures: the baked vectors (assets/map/calgary.bin) drawn once each onto a few
// see-through sheets, black roads and cream water only, so the ground under them can be any arena's colour and a moving map
// only moves pictures. Runs in a worker (venueMapWorker.ts), or on the page where a worker cannot draw.
import { LAYERS, UNIT, type Point } from "./venues.ts";

const INK = "#0a0b0f",
  WATER = "#f2efe8";

export interface SheetDef {
  id: string;
  /** west, south, east, north (km) */
  box: [number, number, number, number];
  /** design px a km: the scale it is drawn for */
  km: number;
  /** by layer: width (design px), strength */
  lines: Partial<Record<string, [number, number]>>;
  /** what a freeway cuts out of the streets beside it */
  gap: number;
}

const CLOSE: SheetDef["lines"] = {
  contour: [1, 0.34],
  contour5: [1.8, 0.55],
  river: [7, 1],
  street: [1.15, 0.5],
  taxiway: [1.2, 0.5],
  grid: [1.8, 0.88],
  tertiary: [1.9, 0.88],
  yard: [1.1, 0.85],
  rail: [1.1, 0.55],
  secondary: [3, 1],
  ramp: [2.2, 1],
  primary: [4.4, 1],
  trunk: [6.2, 1],
  motorway: [7.4, 1],
  runway: [10, 1],
};
const CITY: SheetDef["lines"] = {
  river: [5.5, 1],
  street: [0.95, 0.4],
  taxiway: [1.1, 0.5],
  grid: [1.2, 0.8],
  tertiary: [1.6, 0.85],
  yard: [0.7, 0.4],
  rail: [1, 0.5],
  secondary: [2.6, 1],
  ramp: [1.8, 1],
  primary: [3.8, 1],
  trunk: [5.6, 1],
  motorway: [6.6, 1],
  runway: [9, 1],
};

/** Far to near: each lies over the ones before it. */
export const SHEETS: SheetDef[] = [
  {
    id: "far",
    box: [-112, -26, 26, 26],
    km: 12,
    lines: { river: [3, 1], secondary: [0.8, 0.5], primary: [1.7, 1], trunk: [2.8, 1], motorway: [3.4, 1] },
    gap: 0,
  },
  { id: "city", box: [-10.7, -10.8, 17.8, 11.6], km: 92, lines: CITY, gap: 1.6 },
  { id: "west", box: [-8.2, -4.5, 3.8, 4.7], km: 165, lines: CLOSE, gap: 1.9 },
  { id: "south", box: [-3.2, -9.6, 11, 0.8], km: 130, lines: CLOSE, gap: 1.9 },
  // (in the mountains one small road is all there is: it is drawn as a main one)
  {
    id: "tundra",
    box: [-98.5, -2.4, -85, 6.2],
    km: 82,
    lines: { ...CLOSE, tertiary: [3.4, 1], street: [1, 0.4] },
    gap: 1.9,
  },
];
/** Soft edge (design px): the sheets fade into the coarser one below. */
const SOFT = 40;

export type Streets = Record<string, Point[][]>;

/** The file's format is tools/venuemap/mapdata.py pack(). */
export function readStreets(file: ArrayBuffer): Streets {
  const buf = new Uint8Array(file),
    dv = new DataView(file);
  const out: Streets = {};
  let q = 0;
  const get = () => {
    let v = 0,
      m = 1,
      b;
    do {
      b = buf[q++];
      v += (b & 127) * m;
      m *= 128;
    } while (b > 127);
    return v & 1 ? -(v + 1) / 2 : v / 2;
  };
  for (const k of LAYERS) {
    const n = dv.getUint32(q, true),
      end = q + 8 + dv.getUint32(q + 4, true);
    q += 8;
    let sx = 0,
      sy = 0;
    out[k] = Array.from({ length: n }, () => {
      const c = get();
      let x = sx,
        y = sy;
      return Array.from({ length: c }, (_, j): Point => {
        x += get();
        y += get();
        if (!j) ((sx = x), (sy = y));
        return [(x * UNIT) / 1000, (y * UNIT) / 1000];
      });
    });
    q = end;
  }
  return out;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const sheetSize = (d: SheetDef, scale: number): [number, number] => [
  Math.round((d.box[2] - d.box[0]) * d.km * scale),
  Math.round((d.box[3] - d.box[1]) * d.km * scale),
];

/** Draws one sheet; `scale`: device px a design px. */
export function drawSheet(c: Ctx, L: Streets, d: SheetDef, scale: number): void {
  const [W, H] = sheetSize(d, scale);
  const k = d.km * scale,
    px = 1 / d.km;
  const [x0, y0, x1, y1] = d.box;
  const pad = 0.2;
  const seen: Record<string, Point[][]> = {};
  const lay = (key: string) =>
    (seen[key] ??= (L[key] ?? []).filter((l) => {
      let a = 1e9,
        b = -1e9,
        s = 1e9,
        n = -1e9;
      for (const [x, y] of l) ((a = Math.min(a, x)), (b = Math.max(b, x)), (s = Math.min(s, y)), (n = Math.max(n, y)));
      return b > x0 - pad && a < x1 + pad && n > y0 - pad && s < y1 + pad;
    }));
  c.setTransform(k, 0, 0, -k, -x0 * k, y1 * k);
  c.lineJoin = c.lineCap = "round";
  const stroke = (key: string, w: number, a = 1, col = INK) => {
    c.strokeStyle = col;
    c.globalAlpha = a;
    c.lineWidth = w * px;
    c.beginPath();
    for (const l of lay(key)) l.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"](x, y));
    c.stroke();
    c.globalAlpha = 1;
  };
  const fill = (key: string) => {
    for (const l of lay(key)) {
      c.beginPath();
      l.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"](x, y));
      c.fill();
    }
  };
  const cut = (what: () => void) => {
    c.globalCompositeOperation = "destination-out";
    what();
    c.globalCompositeOperation = "source-over";
  };
  const T = d.lines;
  const put = (key: string) => T[key] && stroke(key, ...T[key]);
  put("contour");
  put("contour5");
  if (T.river) stroke("river", T.river[0], 1, WATER);
  c.fillStyle = WATER;
  fill("water");
  cut(() => fill("island"));
  for (const key of ["street", "taxiway", "grid", "tertiary"]) put(key);
  put("yard");
  if (T.rail) {
    put("rail");
    c.lineCap = "butt";
    c.setLineDash([1.6 * px, 8 * px]);
    stroke("rail", T.rail[0] * 4.5, T.rail[1]);
    c.setLineDash([]);
    c.lineCap = "round";
  }
  put("secondary");
  // the freeways are one network: cut out of the streets once, drawn once
  if (d.gap) cut(() => T.motorway && stroke("motorway", T.motorway[0] + d.gap * 2));
  for (const key of ["ramp", "primary", "trunk", "motorway"]) put(key);
  if (T.runway) {
    c.lineCap = "butt";
    cut(() => stroke("runway", T.runway![0] + d.gap * 2));
    put("runway");
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (d.id !== "far") soften(c, W, H, SOFT * scale);
}

/** Fades a picture's four edges out over `m` px. */
export function soften(c: Ctx, W: number, H: number, m: number): void {
  c.globalCompositeOperation = "destination-out";
  for (const [gx, gy, x, y, w, h] of [
    [m, 0, 0, 0, m, H],
    [-m, 0, W - m, 0, m, H],
    [0, m, 0, 0, W, m],
    [0, -m, 0, H - m, W, m],
  ]) {
    const sx = gx < 0 ? W : 0,
      sy = gy < 0 ? H : 0;
    const g = c.createLinearGradient(sx, sy, sx + gx, sy + gy);
    g.addColorStop(0, "#000");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
  }
  c.globalCompositeOperation = "source-over";
}
export const softOf = (d: SheetDef): number => (d.id === "far" ? 0 : SOFT / d.km);
