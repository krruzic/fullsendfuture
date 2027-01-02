// Car physics: one rigid body on four raycast suspension struts, the arcade model of docs/decisions.md.
//   wheels   a ray per strut along the body's down axis; spring + damper (+ bump stop) push along the body up axis;
//            each tyre cancels a share of its sideways slip per substep up to a friction circle (grip x load), and
//            once it breaks away it keeps sliding at slideGrip until the force it needs drops (powerslides)
//   engine   drive = driveForce * (1 - (v / topSpeed)^drivePow), split front / rear; brake, reverse from a stop;
//            manual gearboxes scale it by the gear's rev band (src/sim/gearbox.ts)
//   air      gravity, tiny drag; wings: the stick spins the car up (angular acceleration, like Rush 2049), plus a
//            little lift and flight-path alignment (our battle-mode difference; 0 = Rush exact)
//   body     six spheres pushed out of the world with impulses (walls, roofs, landings on the nose); posts and corners,
//            which fit between the spheres, meet the hull round the four low ones
// Frame: body +Z forward, +Y up, +X left. All numbers come from Tuning (data/tuning.json).
import * as dm from "./dmath.ts";
import { CollisionWorld, EDGE, Surface, type Contact } from "./collide.ts";
import {
  add,
  addScaled,
  clamp,
  cross,
  dot,
  flatten,
  len,
  lerp,
  norm,
  qIntegrate,
  rot,
  rotInv,
  scale,
  sub,
  type Quat,
  type V3,
} from "./math.ts";
import { tyreRadius } from "./cars.ts";
import { bandMul, isManual, overRev, redSpeed, revSpeed } from "./gearbox.ts";
import type { Tuning } from "./tuning.ts";

export interface DriveInput {
  steer: number; // -1 left .. 1 right
  throttle: number; // 0..1
  brake: number; // 0..1 (reverse when stopped)
  pitch: number; // -1..1 stick up (+1) = nose down
  handbrake: boolean;
  wings: boolean;
}

export const NO_INPUT: DriveInput = { steer: 0, throttle: 0, brake: 0, pitch: 0, handbrake: false, wings: false };

export interface Wheel {
  /** Strut top, body frame. */
  hp: V3;
  front: boolean;
  left: boolean;
  comp: number;
  contact: boolean;
  point: V3;
  normal: V3;
  surface: Surface;
  sliding: boolean;
  /** Wheel spin angle (view). */
  spin: number;
  /** Sideways slip speed (skid marks, smoke, squeal). */
  slip: number;
  /** Knocked off (the corner rides on its hub: wheels.hubRadius, hubGrip). */
  lost: boolean;
}

export interface CarBody {
  pos: V3;
  vel: V3;
  q: Quat;
  /** Angular velocity, world frame. */
  w: V3;
  steer: number;
  wheels: Wheel[];
  wingsOpen: number;
  airTime: number;
  groundTime: number;
  gear: number;
  shiftT: number;
  /** Largest landing / impact speed this tick (presentation). */
  impact: number;
  /** Roof hit this tick at this speed (wreck rule). */
  roofHit: number;
  /** Some body sphere touched the world this tick. */
  bodyContact: boolean;
  reversing: boolean;
  stopT: number;
  /** Brake drift: held (driftOn) and its 0..1 blend; body slip angle last substep (rad). */
  driftOn: boolean;
  drift: number;
  beta: number;
  boostT: number;
  boostDir: V3;
  /** On a boost ramp's strip: the speed it launches at (0 on an arrow strip). */
  launchV: number;
  /** On a capped arrow strip: the speed it pushes up to (0: boost.speed). */
  padCap: number;
  /** Its speed along the strip as it came on. */
  launchIn: number;
  /** Lined up on it (the push and the centring act; the drag always does). */
  launchOn: boolean;
  /** Was on the wedge, lined up, last step (leaving it is the launch). */
  launchOff: boolean;
  /** On the wedge, lined up (rides it to the lip even with the wheels just off it). */
  launchRide: boolean;
  /** The launch: its flight (velocity, falling under gravity) is held for launchT more seconds. */
  launchT: number;
  launchVel: V3;
  /** Stability (docs/decisions.md "Flips and righting"): s the assists stay off after a knock (blast, hit, sonic). */
  knockT: number;
  /** s the tyres are still loose after the sonic threw the car (weapons.sonic.loose). */
  looseT: number;
  /** Tumbling through the air after the sonic (`tumble`): the whole turn to make, end over end or about the long axis
   * (rad; 0: none), how much of it is done, the turn of the nose that goes with it and how much of that, s so far. */
  tumble: number;
  tumbled: number;
  tumbleEnd: boolean;
  tumbleYaw: number;
  tumbleYawed: number;
  tumbleT: number;
  /** s upset (on the roof / side, slow, touching something); s until the next righting hop may fire. */
  upsetT: number;
  rightCool: number;
  /** s hung (beached on a rail / barrier / kerb: the body touching, two wheels or fewer gripping, not moving). */
  hungT: number;
  /** Hops tried since it last stood clear on its wheels (each one bigger). */
  hungTries: number;
  /** Counts down from bank.grace after the wheels last stood on a bank (no righting hop at speed). */
  bankT: number;
  /** Wing boost: armed until used (re-armed on the ground), s of push left. */
  wingArmed: boolean;
  wingBoostT: number;
}

/** Body spheres of the base car (4.4 x 1.9 m); scaled to each car's length and width. */
const BODY_SPHERES: [number, number, number, number][] = [
  // x, y, z, radius scale
  [0.55, -0.12, 1.55, 1],
  [-0.55, -0.12, 1.55, 1],
  [0.55, -0.12, -1.55, 1],
  [-0.55, -0.12, -1.55, 1],
  [0, 0.28, 0.7, 0.95],
  [0, 0.28, -0.8, 0.95],
];
/** How high a car of normal size carries its centre of mass (m). */
export const RIDE = 0.8;
/** Indices of the roof spheres. */
const ROOF = [4, 5];

export function newCarBody(T: Tuning, pos: V3, q: Quat): CarBody {
  const c = T.car;
  // (the spawns' heights are for a car of normal size)
  if (c.size !== 1) pos = { x: pos.x, y: pos.y + (c.size - 1) * RIDE, z: pos.z };
  const wheels: Wheel[] = [];
  for (const [front, left] of [
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ] as const)
    wheels.push({
      hp: { x: left ? c.wheelX : -c.wheelX, y: c.wheelY, z: front ? c.wheelFront : c.wheelBack },
      front,
      left,
      comp: 0,
      contact: false,
      point: { ...pos },
      normal: { x: 0, y: 1, z: 0 },
      surface: Surface.Road,
      sliding: false,
      spin: 0,
      slip: 0,
      lost: false,
    });
  return {
    pos: { ...pos },
    vel: { x: 0, y: 0, z: 0 },
    q: { ...q },
    w: { x: 0, y: 0, z: 0 },
    steer: 0,
    wheels,
    wingsOpen: 0,
    airTime: 0,
    groundTime: 0,
    gear: 1,
    shiftT: 0,
    impact: 0,
    roofHit: 0,
    bodyContact: false,
    reversing: false,
    stopT: 0,
    driftOn: false,
    drift: 0,
    beta: 0,
    boostT: 0,
    boostDir: { x: 0, y: 0, z: 1 },
    launchV: 0,
    padCap: 0,
    launchIn: 0,
    launchOn: false,
    launchOff: false,
    launchRide: false,
    launchT: 0,
    launchVel: { x: 0, y: 0, z: 0 },
    knockT: 0,
    looseT: 0,
    tumble: 0,
    tumbled: 0,
    tumbleEnd: false,
    tumbleYaw: 0,
    tumbleYawed: 0,
    tumbleT: 0,
    upsetT: 0,
    rightCool: 0,
    hungT: 0,
    hungTries: 0,
    bankT: 0,
    wingArmed: true,
    wingBoostT: 0,
  };
}

/** Diagonal inertia of the car's box (body frame). */
export function inertia(T: Tuning): V3 {
  const c = T.car;
  const m = c.mass,
    w = c.width,
    h = c.height,
    l = c.length,
    s = c.inertiaScale;
  return {
    x: (m * (h * h + l * l) * s) / 12,
    y: (m * (w * w + l * l) * s * c.yawInertiaScale) / 12,
    z: (m * (w * w + h * h) * s) / 12,
  };
}

/** World-frame inverse inertia applied to a world vector. */
export function applyInvInertia(q: Quat, I: V3, v: V3): V3 {
  const b = rotInv(q, v);
  return rot(q, { x: b.x / I.x, y: b.y / I.y, z: b.z / I.z });
}

export const fwdOf = (q: Quat): V3 => rot(q, { x: 0, y: 0, z: 1 });
export const upOf = (q: Quat): V3 => rot(q, { x: 0, y: 1, z: 0 });
export const leftOf = (q: Quat): V3 => rot(q, { x: 1, y: 0, z: 0 });

export function wheelsDown(b: CarBody): number {
  let n = 0;
  for (const w of b.wheels) if (w.contact) n++;
  return n;
}

const SURFACE_GRIP: Record<number, number> = {
  [Surface.Road]: 1,
  [Surface.Wall]: 0.6,
  [Surface.Ice]: 0.28,
  [Surface.Pad]: 1,
  [Surface.Dirt]: 0.8,
  [Surface.Launch]: 1,
  [Surface.Bank]: 1,
};

/** Applies an impulse j (world) at world point p. */
export function impulseAt(b: CarBody, T: Tuning, I: V3, p: V3, j: V3): void {
  b.vel = addScaled(b.vel, j, 1 / T.car.mass);
  b.w = add(b.w, applyInvInertia(b.q, I, cross(sub(p, b.pos), j)));
}

/** Velocity of the body at world point p. */
export const pointVel = (b: CarBody, p: V3): V3 => add(b.vel, cross(b.w, sub(p, b.pos)));

/** One physics substep. */
export function stepCar(b: CarBody, inp: DriveInput, world: CollisionWorld, T: Tuning, dt: number): void {
  const c = T.car;
  const m = c.mass;
  const g = T.sim.gravity;
  const I = inertia(T);
  const fwd = fwdOf(b.q);
  const up = upOf(b.q);
  const left = leftOf(b.q);
  let F: V3 = { x: 0, y: 0, z: 0 };
  let tau: V3 = { x: 0, y: 0, z: 0 };
  const force = (f: V3, at: V3) => {
    F = add(F, f);
    tau = add(tau, cross(sub(at, b.pos), f));
  };

  const vFwd = dot(b.vel, fwd);
  const speed = len(b.vel);
  const grounded = wheelsDown(b) >= 2;

  // steering: speed-sensitive lock, stick curve, more lock while the tail slides (counter-steer)
  const rearSliding = b.wheels[2].sliding || b.wheels[3].sliding;
  const lock =
    ((lerp(c.steerLow, c.steerHigh, clamp(Math.abs(vFwd) / c.steerFadeSpeed, 0, 1)) * Math.PI) / 180) *
    (rearSliding || inp.handbrake ? c.driftSteer : 1);
  const target = -Math.sign(inp.steer) * dm.pow(Math.abs(inp.steer), c.steerExpo) * lock;
  const rate =
    Math.abs(target) > Math.abs(b.steer) && Math.sign(target) === Math.sign(b.steer) ? c.steerRate : c.steerReturn;
  b.steer += clamp(target - b.steer, -rate * dt, rate * dt);

  // engine: auto boxes pick the gear from speed (a short kick at each upshift); manual boxes hold the driver's gear
  // (src/sim/gearbox.ts: power band, bogging, limiter)
  const top = c.topSpeed;
  const manual = isManual(c);
  if (!manual) {
    const gearOf = (v: number) => clamp(1 + Math.floor((Math.max(0, v) / top) * c.gears * 1.05), 1, c.gears);
    const gear = gearOf(vFwd);
    if (gear > b.gear) b.shiftT = c.shiftTime;
    b.gear = gear;
  }
  b.shiftT = Math.max(0, b.shiftT - dt);
  // reverse: brake held at (near) standstill with the wheel straight, until the throttle is pressed (brake + lock
  // pivots instead; brake first, then steer, reverses round)
  b.stopT =
    inp.brake > 0.1 && Math.abs(vFwd) < 1.0 && inp.throttle < 0.1 && Math.abs(inp.steer) < c.pivotStick
      ? b.stopT + dt
      : 0;
  if (b.stopT > c.reverseDelay) b.reversing = true;
  if (inp.throttle > 0.1 || inp.brake < 0.1) b.reversing = false;
  let drive = 0;
  if (b.reversing) drive = vFwd > -c.reverseSpeed ? -inp.brake * c.driveForce * 0.6 : 0;
  else if (vFwd < top) drive = inp.throttle * c.driveForce * (1 - dm.pow(Math.max(0, vFwd) / top, c.drivePow));
  if (manual && !b.reversing) {
    const n = revSpeed(vFwd, speed) / redSpeed(c, T.gearbox, b.gear);
    drive = drive * bandMul(T.gearbox, b.gear, n) - overRev(c, T.gearbox, n);
  }
  if (b.shiftT > 0) drive *= 1 - (manual ? T.gearbox.kick : c.shiftKick);
  const braking = !b.reversing && inp.brake > 0 && (Math.abs(vFwd) > 0.3 || speed > 3) ? inp.brake * c.brakeForce : 0;
  // brake-turn: braking with the wheel turned unloads the tail (Rush: brake + lock spins the car round)
  const brakeTurn =
    braking > 0 ? inp.brake * dm.pow(Math.abs(inp.steer), c.steerExpo) * clamp(speed / c.brakeTurnSpeed, 0, 1) : 0;
  // pivot: brake + lock below pivotSpeed turns the car on the spot (a brake-turn ends in a 180, not a stop)
  const pivot =
    grounded && !b.reversing && inp.brake > 0.1 && Math.abs(inp.steer) >= c.pivotStick
      ? inp.brake * clamp(1 - speed / c.pivotSpeed, 0, 1)
      : 0;
  // brake drift: a brake-turn (or the slide button) that swings the tail out past driftEnter becomes a drift; with
  // the brake / slide let go, throttle and the stick hold the slip angle (src: docs/decisions.md, Brake-turns and
  // drifts); off the throttle, or steered straight, it recovers
  const beta = dm.atan2(dot(b.vel, left), Math.max(Math.abs(vFwd), 0.1));
  const slipDeg = (Math.abs(beta) * 180) / Math.PI;
  if (
    !grounded ||
    vFwd < c.driftMinSpeed ||
    slipDeg < c.driftExit ||
    (inp.throttle < 0.1 && !braking && !inp.handbrake)
  )
    b.driftOn = false;
  else if (slipDeg > c.driftEnter && (brakeTurn > 0.25 || inp.handbrake)) b.driftOn = true;
  b.drift = clamp(b.drift + (b.driftOn ? dt / c.driftIn : -dt / c.driftOut), 0, 1);
  const drifting = grounded && !braking && !inp.handbrake ? b.drift : 0;
  const rearCut = (1 - (1 - c.brakeTurnGrip) * brakeTurn) * (1 - (1 - c.driftGrip) * drifting);

  const k = (m / 4) * dm.pow(2 * Math.PI * c.springHz, 2);
  const damp = 2 * c.damping * Math.sqrt(k * (m / 4));
  const staticLoad = (m * (g + c.groundStick)) / 4;
  let contacts = 0;
  const springF: number[] = [0, 0, 0, 0];
  let launchSides = 0,
    launchTri = -1,
    launchN: V3 = WORLD_UP,
    launchY = -1e9;

  b.wheels.forEach((wh, i) => {
    const hpW = add(b.pos, rot(b.q, wh.hp));
    const radius = tyreRadius(T, wh.front) * (wh.lost ? T.wheels.hubRadius : 1);
    const maxLen = c.suspRest + radius;
    const hit = world.raycast(hpW, scale(up, -1), maxLen);
    const was = wh.comp;
    if (!hit || dot(hit.normal, up) < 0.3) {
      wh.contact = false;
      wh.comp = 0;
      wh.sliding = false;
      wh.slip = 0;
      wh.spin += (vFwd / radius) * dt;
      return;
    }
    contacts++;
    wh.contact = true;
    if (hit.surface === Surface.Pad) {
      b.boostT = T.boost.time;
      const dx = world.dirs[hit.tri * 2],
        dz = world.dirs[hit.tri * 2 + 1];
      const v = dm.hypot(dx, dz) || 1;
      b.boostDir = { x: dx / v, y: 0, z: dz / v };
      b.padCap = v > 1.5 ? v : 0;
      b.launchV = 0;
    } else if (hit.surface === Surface.Launch) {
      launchSides |= wh.hp.x > 0 ? 1 : 2;
      // (the wedge wins over the strip on the floor before it)
      if (launchTri < 0 || hit.normal.y < launchN.y) ((launchTri = hit.tri), (launchN = hit.normal));
      launchY = Math.max(launchY, hit.point.y);
    }
    wh.point = hit.point;
    wh.normal = hit.normal;
    wh.surface = hit.surface;
    const length = Math.max(0, hit.t - radius);
    wh.comp = c.suspRest - length;
    const compVel = (wh.comp - was) / dt;
    let fs = k * wh.comp + damp * compVel;
    if (length < c.bumpStop) fs += k * 12 * (c.bumpStop - length);
    fs = Math.max(0, fs);
    springF[i] = fs;
    force(scale(up, fs), hpW);

    // tyre
    const n = hit.normal;
    const steerA = wh.front ? b.steer : 0;
    const wf = steerA
      ? rot(
          {
            x: up.x * dm.sin(steerA / 2),
            y: up.y * dm.sin(steerA / 2),
            z: up.z * dm.sin(steerA / 2),
            w: dm.cos(steerA / 2),
          },
          fwd,
        )
      : fwd;
    const tf = norm(flatten(wf, n));
    const ts = cross(n, tf); // left
    const vcp = pointVel(b, hit.point);
    const vLong = dot(vcp, tf);
    const vLat = dot(vcp, ts);
    const load = Math.min(fs, staticLoad * c.loadCap);
    let mu = c.grip * (SURFACE_GRIP[hit.surface] ?? 1) * lerp(1, c.gripFast, clamp(speed / 52, 0, 1));
    if (hit.surface === Surface.Ice || hit.surface === Surface.Dirt) mu *= c.iceGrip;
    if (wh.lost) mu *= T.wheels.hubGrip;
    if (b.looseT > 0) mu *= lerp(1, T.weapons.sonic.looseGrip, Math.min(1, (2 * b.looseT) / T.weapons.sonic.loose));
    if (!wh.front) {
      mu *= c.gripRear;
      if (inp.handbrake) mu *= c.handbrakeGrip;
      mu *= rearCut;
    }
    const share = wh.front ? 1 - c.driveRear : c.driveRear;
    let fLong = (drive * share) / 2;
    // (pivoting: braked along the body's own motion, so the brakes don't hold the turn back)
    if (braking) fLong -= (pivot > 0 ? clamp(dot(b.vel, tf) * 2, -1, 1) : Math.sign(vLong)) * (braking / 4);
    if (inp.handbrake && !wh.front) fLong -= clamp(vLong * 400, -c.handbrakeBrake / 2, c.handbrakeBrake / 2);
    // hold still at a standstill with no input (no creeping on slopes)
    if (Math.abs(vLong) < 1.5 && inp.throttle < 0.05 && !b.reversing)
      fLong -= ((vLong * (m / 4)) / dt) * 0.3 * (1 - pivot);
    // lateral: a slip-angle curve (linear to peakSlip, then falling to slideGrip), plus slip damping at a crawl
    const slipA = dm.atan2(vLat, Math.max(Math.abs(vLong), 3));
    const x = Math.abs(slipA) / ((c.peakSlip * Math.PI) / 180);
    const curve = x < 1 ? x * (2 - x) : lerp(1, c.slideGrip, clamp((x - 1) / c.slideFalloff, 0, 1));
    const maxLat = mu * load * (1 - pivot * (1 - c.pivotGrip));
    let fLat = -Math.sign(slipA) * maxLat * curve;
    if (Math.abs(vLong) < 4) {
      const crawl = (1 - Math.abs(vLong) / 4) * (1 - pivot);
      fLat = clamp(fLat + ((-vLat * (m / 4)) / dt) * c.latStiff * crawl, -maxLat, maxLat);
    }
    let maxLong = mu * c.gripLong * load;
    // Tundra's ice: the engine's pull holds (rear-driven cars spun half of it away and crawled back up to speed)
    if (world.rink && hit.surface === Surface.Ice && drive > 0 && !braking && !inp.handbrake)
      maxLong = Math.max(maxLong, c.grip * T.ice.drive * c.gripLong * load);
    fLong = clamp(fLong, -maxLong, maxLong);
    const u = (fLat / Math.max(1e-6, maxLat)) ** 2 + (fLong / Math.max(1e-6, maxLong)) ** 2;
    if (u > 1) {
      const sc = 1 / Math.sqrt(u);
      fLat *= sc;
      fLong *= sc;
    }
    wh.sliding = x > 1.15 || (u > 1 && Math.abs(vLong) > 4);
    wh.slip = Math.abs(vLat);
    // tyre forces act part-way up toward the centre of mass (arcade: no stoppies, no tripping over at 2.4 g)
    const along = dot(sub(hit.point, b.pos), up);
    // a heavily loaded tyre sliding well past its peak (landing crooked, a kerb, a sideways skid into grip) pushes at
    // the centre of mass's height, so it can't trip the car over (car.tripLift); driving, brake-turns and drifts keep
    // forceLift
    const trip =
      c.tripLift > 0
        ? clamp((x - c.tripFrom) / c.tripSpan, 0, 1) * clamp((fs / staticLoad - c.tripLoad) / 0.5, 0, 1) * c.tripLift
        : 0;
    if (trip > 0) {
      force(scale(tf, fLong), addScaled(hit.point, up, -along * c.forceLift));
      force(scale(ts, fLat), addScaled(hit.point, up, -along * lerp(c.forceLift, 1, trip)));
    } else force(add(scale(tf, fLong), scale(ts, fLat)), addScaled(hit.point, up, -along * c.forceLift));
    wh.spin += (vLong / radius) * dt;
  });
  if (!launchSides && b.launchRide) {
    // bounced off the wedge's foot with the wheels just clear of it: still its launch until the car's middle is
    // past the lip (cars used to leave from wherever their suspension let go: 3-5 m of spread in the landing)
    const under = world.raycast(b.pos, { x: 0, y: -1, z: 0 }, 4);
    if (under && under.surface === Surface.Launch && under.normal.y < 0.95) {
      launchSides = 3;
      launchTri = under.tri;
      launchN = under.normal;
      launchY = 1e9;
    }
  }
  if (launchSides) {
    // a boost ramp's strip: along the slope, uphill. The push and the centring need the car's middle over the strip and travel
    // roughly along the arrows
    const dx = world.dirs[launchTri * 2],
      dz = world.dirs[launchTri * 2 + 1];
    const v = dm.hypot(dx, dz) || 1;
    const flat = { x: dx / v, y: 0, z: dz / v };
    const vh = dm.hypot(b.vel.x, b.vel.z);
    const al = dot(b.vel, flat);
    const on = launchSides === 3 || world.raycast(b.pos, scale(up, -1), 3)?.surface === Surface.Launch;
    if (b.boostT <= 0 || b.launchV <= 0) b.launchIn = al;
    b.boostT = T.boost.time;
    b.boostDir = norm(addScaled(flat, launchN, -dot(flat, launchN)));
    b.launchV = v;
    b.launchOn = on && (vh < 4 || al > 0.7 * vh);
    // (leaving it from the top 0.7 m is the launch; a bounce off the foot is not)
    const V = world.verts;
    const top = Math.max(V[launchTri * 9 + 1], V[launchTri * 9 + 4], V[launchTri * 9 + 7]);
    b.launchRide = b.launchOn && b.boostDir.y > 0.2;
    b.launchOff = b.launchRide && top - launchY < 0.7;
  } else if (b.launchOff) {
    // the last wheel has left the wedge: the launch itself, along the slope (the nose dropping
    // off the lip and the bounce over the foot had made it 17-32 degrees by car and approach)
    b.launchOff = false;
    const R = T.boost.ramp;
    if (R.scale > 0 && dot(b.vel, b.boostDir) > 0) {
      // (never slower than it is going: a fast car keeps what it brought)
      b.launchVel = scale(b.boostDir, Math.max(launchSpeed(b, T), dot(b.vel, b.boostDir)));
      b.launchT = R.clear;
    }
  }
  if (!launchSides) b.launchRide = false;
  if (b.launchT > 0) {
    // ... and it holds that flight for a moment, so the belly scraping over the lip doesn't change it
    b.launchT -= dt;
    b.vel = { ...b.launchVel };
    b.launchVel.y -= g * dt;
  }

  // anti-roll bars
  for (const [l, r] of [
    [0, 1],
    [2, 3],
  ]) {
    const wl = b.wheels[l],
      wr = b.wheels[r];
    if (!wl.contact || !wr.contact) continue;
    const f = c.antiRoll * k * (wl.comp - wr.comp);
    force(scale(up, f), add(b.pos, rot(b.q, wl.hp)));
    force(scale(up, -f), add(b.pos, rot(b.q, wr.hp)));
  }

  // gravity, drag, rolling resistance, downforce
  F = add(F, { x: 0, y: -m * g, z: 0 });
  F = addScaled(F, b.vel, -c.airDrag * speed);
  if (contacts > 0) {
    F = addScaled(F, up, -c.groundStick * m * (contacts / 4));
    if (speed > 0.5) F = addScaled(F, b.vel, (-c.rollResist * (contacts / 4)) / speed);
    if (inp.throttle < 0.05 && !b.reversing && speed > 0.5) F = addScaled(F, fwd, -Math.sign(vFwd) * c.coastDrag);
    F = addScaled(F, up, -c.downforce * vFwd * vFwd * (contacts / 4));
  } else {
    F = addScaled(F, b.vel, -T.sim.airDrag * m);
  }
  // handbrake: snap the tail out
  if (inp.handbrake && grounded && Math.abs(vFwd) > 5)
    tau = add(tau, scale(up, -inp.steer * c.handbrakeYaw * I.y * Math.sign(vFwd)));

  // air: wings and levelling
  b.airTime = contacts === 0 ? b.airTime + dt : 0;
  b.groundTime = contacts > 0 ? b.groundTime + dt : 0;
  const W = T.wings;
  const wantWings = inp.wings && contacts === 0 && !b.bodyContact && b.airTime >= W.minAirTime;
  // wing boost: the first deploy of a flight (wings shut) gives a short push, more for light cars
  if (contacts > 0) b.wingArmed = true;
  if (wantWings && b.wingsOpen === 0 && b.wingArmed && W.boostAccel > 0) {
    b.wingArmed = false;
    b.wingBoostT = W.boostTime;
  }
  b.wingsOpen = clamp(b.wingsOpen + (wantWings ? dt : -dt * 2) / W.deployTime, 0, 1);
  if (b.wingBoostT > 0) {
    b.wingBoostT = Math.max(0, b.wingBoostT - dt);
    const k = W.boostAccel * dm.pow(W.boostMassRef / m, W.boostMassExp) * m;
    const ahead = len(flatten(fwd, { x: 0, y: 1, z: 0 })) > 0.2 ? norm(flatten(fwd, { x: 0, y: 1, z: 0 })) : fwd;
    F = addScaled(F, norm(addScaled(ahead, { x: 0, y: 1, z: 0 }, W.boostLift)), k);
  }
  if (contacts === 0) {
    const wb = rotInv(b.q, b.w); // body rates: x pitch (+ = nose down), y yaw, z roll (+ = right side down)
    const o = b.wingsOpen;
    let ax = 0,
      ay = 0,
      az = 0;
    // angular damping, and a weak levelling without wings
    ax -= wb.x * c.airDamp;
    ay -= wb.y * c.airDamp;
    az -= wb.z * c.airDamp;
    const worldUp = { x: 0, y: 1, z: 0 };
    const rollErr = -dot(left, worldUp); // < 0: right side low
    const pitchErr = dot(fwd, worldUp); // > 0: nose up
    if (o < 0.01 && c.airLevel > 0 && up.y > 0) {
      ax += pitchErr * c.airLevel;
      az += rollErr * c.airLevel;
    }
    if (o > 0) {
      const cap = W.spinCap;
      const push = (rateNow: number, accel: number) =>
        Math.abs(rateNow) < cap || Math.sign(accel) !== Math.sign(rateNow) ? accel : 0;
      ax += push(wb.x, inp.pitch * W.pitchAccel * o * c.wingControl);
      az += push(wb.z, inp.steer * W.rollAccel * o * c.wingControl);
      ay += push(wb.y, -inp.steer * W.yawAccel * o * c.wingControl);
      // coordinated turn: a banked car yaws toward its low side
      ay += rollErr * W.bankTurn * o;
      if (W.level > 0) {
        const glide = dm.sin((W.glidePitch * Math.PI) / 180);
        ax += (pitchErr - glide) * W.level * o * (1 - Math.abs(inp.pitch));
        az += rollErr * W.level * o * (1 - Math.abs(inp.steer));
        ax -= wb.x * W.level * 0.5 * o * (1 - Math.abs(inp.pitch));
        az -= wb.z * W.level * 0.5 * o * (1 - Math.abs(inp.steer));
      }
      // lift and flight-path alignment (battle difference; Rush: 0)
      const fs = Math.max(0, dot(b.vel, fwd));
      const liftG = Math.min(W.liftMaxG * c.wingLift, W.liftG * (fs / W.liftRefSpeed) ** 2 * c.wingLift);
      const liftDir = norm(flatten(up, norm(b.vel)));
      F = addScaled(F, liftDir, liftG * m * g * o * Math.max(0, up.y));
      F = addScaled(F, b.vel, -W.drag * speed * o);
      if (W.align > 0 && fs > 5) {
        const vNew = add(b.vel, scale(sub(scale(fwd, speed), b.vel), clamp(W.align * dt * o, 0, 1)));
        b.vel = scale(norm(vNew), speed);
      }
    }
    const dw = rot(b.q, { x: ax, y: ay, z: az });
    b.w = addScaled(b.w, dw, dt);
  } else if (up.y < 0.45 && contacts < 2 && speed < c.selfRightMaxSpeed && b.bodyContact) {
    // on its side: roll back onto the wheels
    const axis = cross(up, { x: 0, y: 1, z: 0 });
    if (len(axis) > 1e-3) b.w = addScaled(b.w, norm(axis), c.selfRight * dt);
  }

  // boost pads (Rush's arrow strips): a constant push along the arrows while on the pad (and boost.time after), so
  // the gain is accel x time on the pad: big from a crawl, ~+10 m/s at speed (Rush); boost.speed is only a cap.
  // Driven against the arrows they brake you and push you back
  if (b.boostT > 0 && b.launchV > 0) {
    // a boost ramp: the strip pushes the speed along the slope up to its launch speed plus a share of the approach's
    // (never down: a faster car keeps its own) and takes the sideways slide off, so the launch goes where the arrows
    // point. BOOST PADS off: no push, and a drag, so the bare wedge is a small hop
    b.boostT -= dt;
    const R = T.boost.ramp;
    const along = dot(b.vel, b.boostDir);
    const dv = launchSpeed(b, T) - along;
    const drag = R.scale > 0 ? 0 : R.brake;
    b.vel = addScaled(b.vel, b.boostDir, clamp(dv, -drag * dt, (b.launchOn ? R.accel : 0) * dt));
    if (b.launchOn) {
      const hl = dm.hypot(b.boostDir.x, b.boostDir.z) || 1;
      const out = { x: b.boostDir.z / hl, y: 0, z: -b.boostDir.x / hl };
      b.vel = addScaled(b.vel, out, -dot(b.vel, out) * clamp(R.centre * dt, 0, 1));
      // and the speed off the slope's line, either way (the suspension's rebound over the foot and the nose dropping
      // off the lip made the launch angle 17-32 degrees by car and speed): every launch leaves along the slope
      const nrm = norm(cross(b.boostDir, out));
      const vn = dot(b.vel, nrm);
      if (b.boostDir.y > 0.2) b.vel = addScaled(b.vel, nrm, -vn * clamp(R.hold * dt, 0, 1));
    }
  } else if (b.boostT > 0) {
    b.boostT -= dt;
    const along = dot(b.vel, b.boostDir);
    // (a capped strip pushes up to its own speed: a slow car reaches it, a fast one gains nothing)
    const cap = b.padCap > 0 ? Math.min(T.boost.speed, b.padCap * T.boost.capScale) : T.boost.speed;
    if (along < cap) b.vel = addScaled(b.vel, b.boostDir, Math.min(T.boost.accel * dt, cap - along));
  }
  // a bank's upper part takes off what climbs faster than its lip should throw a car
  if (b.vel.y > T.bank.climb && b.wheels.some((w) => w.contact && w.surface === Surface.Bank && w.normal.y < 0.6))
    b.vel.y = Math.max(T.bank.climb, b.vel.y - T.bank.brake * dt);
  // integrate
  b.vel = addScaled(b.vel, F, dt / m);
  b.w = add(b.w, scale(applyInvInertia(b.q, I, tau), dt));
  if (drifting > 0) {
    // hold the slip at the stick's angle (neutral = half of driftAngle, into the slide = all of it, countersteer = 0);
    // once the drift ends, straighten the car out while the rear grip comes back
    const into = clamp(0.5 + 0.5 * inp.steer * Math.sign(beta), 0, 1);
    const target = b.driftOn ? ((Math.sign(beta) * c.driftAngle * Math.PI) / 180) * into : 0;
    const betaRate = (beta - b.beta) / dt;
    const acc = clamp(-((target - beta) * c.driftHold - betaRate) * c.driftDamp, -c.driftAssist, c.driftAssist);
    b.w = addScaled(b.w, up, acc * drifting * dt);
  }
  b.beta = beta;
  if (pivot > 0) {
    const wUp = dot(b.w, up);
    const target = -Math.sign(inp.steer) * Math.abs(inp.steer) * c.pivotRate;
    b.w = addScaled(b.w, up, clamp(target - wUp, -c.pivotAccel * pivot * dt, c.pivotAccel * pivot * dt));
  }
  stability(b, inp, world, T, I, contacts, dt);
  const spin = len(b.w);
  if (spin > c.maxSpin && b.tumble === 0) b.w = scale(b.w, c.maxSpin / spin);
  b.pos = addScaled(b.pos, b.vel, dt);
  b.q = qIntegrate(b.q, b.w, dt);
  collideBody(b, inp, world, T, I, dt);
}

/** What a boost ramp pushes this car up to along its slope: the ramp's launch speed plus a share of the approach's. */
function launchSpeed(b: CarBody, T: Tuning): number {
  const R = T.boost.ramp;
  return (b.launchV + R.carry * Math.max(0, b.launchIn)) * R.scale;
}

const WORLD_UP: V3 = { x: 0, y: 1, z: 0 };

/**
 * One substep of a tumble: whole turns, timed to the flight that is left, so that the car comes down on its wheels
 * whatever it was thrown over. Slow to start (the nose has to clear the floor) and to finish. Whatever it touches on the
 * way ends it, and the assists take over. False once it is done.
 */
function tumble(b: CarBody, world: CollisionWorld, T: Tuning, contacts: number, dt: number): boolean {
  const S = T.weapons.sonic,
    c = T.car;
  b.tumbleT += dt;
  const floor = world.raycast(b.pos, { x: 0, y: -1, z: 0 }, 40);
  const ride = -c.wheelY + c.suspRest * 0.6 + c.wheelRadius;
  const h = Math.max(0, floor ? floor.t - ride : 20);
  const g = T.sim.gravity;
  const left = (b.vel.y + Math.sqrt(Math.max(0, b.vel.y * b.vel.y + 2 * g * h))) / g;
  const s = Math.min(1, b.tumbleT / Math.max(1e-3, S.tumbleBy * (b.tumbleT + Math.max(0, left))));
  if (s >= 1 || (b.tumbleT > 0.25 && (contacts > 0 || b.bodyContact))) {
    b.tumble = 0;
    b.knockT = 0;
    b.looseT = Math.max(b.looseT, S.looseLand);
    b.w = scale(b.w, 0.2);
    return false;
  }
  const at = s * s * (3 - 2 * s);
  const rate = clamp((b.tumble * at - b.tumbled) / dt, -S.tumbleMax, S.tumbleMax);
  const yaw = clamp((b.tumbleYaw * at - b.tumbleYawed) / dt, -S.tumbleMax, S.tumbleMax);
  b.tumbled += rate * dt;
  b.tumbleYawed += yaw * dt;
  b.w = addScaled(scale(b.tumbleEnd ? leftOf(b.q) : fwdOf(b.q), rate), WORLD_UP, yaw);
  return true;
}

/**
 * Stability assists (ours; Rush has none in the air and resets a car stuck on its roof after ~3.4 s): an air
 * attitude assist that turns the car's up axis toward the ground below it (weaker with the stick held), a tip assist
 * on the ground that rolls a car on two wheels / landing crooked back onto all four (nothing under tipDeadband, so
 * normal driving is untouched), and righting: on the roof / side (or wedged up a wall), slow, the stick / gas / brake
 * or rightAuto s of no progress hop it and roll it upright. All off for knockT after a blast / hit (weapons flip you).
 */
function stability(
  b: CarBody,
  inp: DriveInput,
  world: CollisionWorld,
  T: Tuning,
  I: V3,
  contacts: number,
  dt: number,
): void {
  const c = T.car;
  const up = upOf(b.q);
  b.knockT = Math.max(0, b.knockT - dt);
  b.looseT = Math.max(0, b.looseT - dt);
  b.rightCool = Math.max(0, b.rightCool - dt);
  if (b.tumble !== 0 && tumble(b, world, T, contacts, dt)) return;
  const free = b.knockT <= 0;
  const wb = rotInv(b.q, b.w);
  // a pitch / roll acceleration (world vector, yaw part removed) toward up = n, with rate damping, capped
  const level = (n: V3, kp: number, kd: number, cap: number, scaleBy: number) => {
    const cosE = clamp(dot(up, n), -1, 1);
    let e = cross(up, n);
    const el = len(e);
    if (el < 1e-6) e = cosE < 0 ? fwdOf(b.q) : e;
    const ang = dm.acos(cosE);
    const eb = rotInv(b.q, el < 1e-6 ? e : scale(e, ang / el));
    let ax = eb.x * kp - wb.x * kd,
      az = eb.z * kp - wb.z * kd;
    const a = Math.sqrt(ax * ax + az * az);
    if (a > cap) [ax, az] = [(ax * cap) / a, (az * cap) / a];
    b.w = addScaled(b.w, rot(b.q, { x: ax, y: 0, z: az }), scaleBy * dt);
  };
  if (contacts === 0 && !b.bodyContact) {
    // air: level toward the ground under the car once the flight is a real one; wings keep their own control
    if (free && c.airAssist > 0 && b.wingsOpen < 0.01 && b.airTime > c.airAssistDelay) {
      const hit = world.raycast(b.pos, { x: 0, y: -1, z: 0 }, 120);
      const bank = !!hit && hit.surface === Surface.Bank;
      let n = hit && (hit.normal.y > 0.5 || bank) ? hit.normal : WORLD_UP;
      if (bank) {
        // (the bank curves: the part it will touch is out and down, not straight under it)
        const near = world.raycast(b.pos, norm({ x: -n.x, y: -dm.hypot(n.x, n.z), z: -n.z }), 60);
        if (near && near.surface === Surface.Bank) n = near.normal;
      }
      if (bank && T.bank.yaw > 0) {
        // over a bank: the nose follows the flight, so a car thrown off the lip comes back down it nose first
        const v = flatten(b.vel, up);
        if (len(v) > 3) {
          const off = dm.atan2(dot(cross(fwdOf(b.q), v), up), dot(fwdOf(b.q), v));
          const a = clamp(off * T.bank.yaw - wb.y * T.bank.yawDamp, -T.bank.yawMax, T.bank.yawMax);
          b.w = addScaled(b.w, up, a * dt);
        }
      }
      const stick = Math.min(1, Math.abs(inp.steer) + Math.abs(inp.pitch));
      level(n, c.airAssist, c.airAssistDamp, c.airAssistMax, 1 - c.airAssistStick * stick);
    }
  } else if (free && c.tipAssist > 0) {
    // ground: the contact normal (wheels touching, else straight down)
    let n: V3 = { x: 0, y: 0, z: 0 };
    for (const wh of b.wheels) if (wh.contact) n = add(n, wh.normal);
    if (len(n) < 1e-3) {
      const hit = world.raycast(b.pos, { x: 0, y: -1, z: 0 }, 6);
      n = hit && hit.normal.y > 0.5 ? hit.normal : WORLD_UP;
    } else n = norm(n);
    const tilt = (dm.acos(clamp(dot(up, n), -1, 1)) * 180) / Math.PI;
    const dead = c.tipDeadband;
    if (tilt > dead && tilt < c.tipAssistMaxDeg && (up.y > 0 || b.bankT > 0)) {
      const k = clamp((tilt - dead) / 10, 0, 1);
      level(n, c.tipAssist, c.tipAssistDamp, c.tipAssistMax, k);
    }
  }
  // righting: on the roof / side and stuck there
  const speed = len(b.vel);
  // (standing on a bank with its wheels down, however steep, is not upset)
  let banked = 0;
  for (const wh of b.wheels) if (wh.contact && wh.surface === Surface.Bank) banked++;
  b.bankT = banked >= 2 ? T.bank.grace : Math.max(0, b.bankT - dt);
  const riding = banked >= 3 || (b.bankT > 0 && speed > 4);
  const upset = up.y < c.rightBelow && !riding && (b.bodyContact || contacts > 0) && speed < c.rightMaxSpeed;
  // (a body that rocks off the ground for a substep doesn't start the count again)
  b.upsetT = upset ? b.upsetT + dt : Math.max(0, b.upsetT - 4 * dt);
  const asked = Math.abs(inp.steer) > 0.3 || inp.throttle > 0.3 || inp.brake > 0.3;
  if (
    upset &&
    b.rightCool <= 0 &&
    c.rightLift > 0 &&
    ((asked && b.upsetT > c.rightInputDelay) || b.upsetT > c.rightAuto)
  ) {
    const g = T.sim.gravity;
    const vy = c.rightLift;
    const air = (2 * vy) / g;
    // roll about the car's long axis (the stick picks the way when it's on its roof), else the shortest way up
    let axis = cross(up, WORLD_UP);
    const f = fwdOf(b.q);
    if (up.y < -0.8 || len(axis) < 1e-3) axis = scale(f, Math.abs(inp.steer) > 0.3 ? -Math.sign(inp.steer) : 1);
    const off = dm.acos(clamp(up.y, -1, 1));
    b.vel = { x: b.vel.x * 0.5, y: vy, z: b.vel.z * 0.5 };
    b.w = scale(norm(axis), off / air);
    b.upsetT = 0;
    b.rightCool = c.rightCool;
    b.knockT = 0;
  }
  // hung: right way up but beached (a rail, a jersey barrier, a kerb under the floor pan) with too few wheels gripping
  // and no progress for hungTime: hop it off toward the side its free wheels hang over, set down upright
  let tilt = 0;
  if (contacts > 0) {
    let n: V3 = { x: 0, y: 0, z: 0 };
    for (const wh of b.wheels) if (wh.contact) n = add(n, wh.normal);
    tilt = (dm.acos(clamp(dot(up, norm(n)), -1, 1)) * 180) / Math.PI;
  }
  // (or resting tilted on its wheels across a rail / barrier edge: far off the surfaces the wheels stand on)
  // (bobbing on it with the wheels spinning still counts: horizontal speed, and short hops off it)
  const crawl = dm.hypot(b.vel.x, b.vel.z) < c.hungSpeed;
  const hung =
    !upset &&
    crawl &&
    up.y >= c.rightBelow &&
    ((contacts <= 2 && (b.bodyContact || contacts > 0 || b.airTime < 0.4 || speed < 1)) || tilt > c.hungTilt);
  b.hungT = hung ? b.hungT + dt : Math.max(0, b.hungT - dt);
  if (contacts === 4 && !b.bodyContact) b.hungTries = 0;
  if (b.hungT > c.hungTime && b.rightCool <= 0 && c.hungPush > 0) {
    let side: V3 = { x: 0, y: 0, z: 0 };
    for (const wh of b.wheels) if (!wh.contact) side = add(side, rot(b.q, { x: wh.hp.x, y: 0, z: 0 }));
    side = flatten(side, WORLD_UP);
    if (len(side) < 0.5 * c.size) {
      // high-centred, all four hanging: the side with more room under it (the left on a tie)
      const l = flatten(leftOf(b.q), WORLD_UP);
      const room = (k: number) =>
        world.raycast(
          add(b.pos, add(scale(l, 1.8 * c.size * k), { x: 0, y: 0.5 * c.size, z: 0 })),
          { x: 0, y: -1, z: 0 },
          4 * c.size,
        )?.t ?? 4 * c.size;
      side = scale(l, room(-1) > room(1) + 0.05 ? -1 : 1);
    }
    const dir = norm(side);
    const more = 1 + 0.5 * Math.min(b.hungTries++, 3);
    const vy = c.hungLift * more;
    const air = (2 * vy) / T.sim.gravity;
    b.vel = { x: dir.x * c.hungPush * more, y: vy, z: dir.z * c.hungPush * more };
    const axis = cross(up, WORLD_UP);
    b.w = len(axis) > 1e-3 ? scale(norm(axis), dm.acos(clamp(up.y, -1, 1)) / air) : { x: 0, y: 0, z: 0 };
    b.hungT = 0;
    b.rightCool = c.rightCool;
  }
  void I;
}

const contactsScratch: Contact[] = [];

/** Pushes the body spheres out of the world with impulses. */
function collideBody(b: CarBody, inp: DriveInput, world: CollisionWorld, T: Tuning, I: V3, dt: number): void {
  const c = T.car;
  const up = upOf(b.q);
  b.bodyContact = false;
  const sx = c.width / 1.9,
    sz = c.length / 4.4;
  const edge = c.postHull > 0 ? collidePosts(b, world, T, I, sx, sz) : null;
  for (let i = 0; i < BODY_SPHERES.length; i++) {
    const [x, y, z, rs] = BODY_SPHERES[i];
    const r = c.bodyRadius * rs;
    const center = add(b.pos, rot(b.q, { x: x * sx, y: y * c.size, z: z * sz }));
    contactsScratch.length = 0;
    world.sphere(center, r, contactsScratch);
    if (!contactsScratch.length) continue;
    // deepest contact per sphere
    let best = contactsScratch[0];
    for (const ct of contactsScratch) if (ct.depth > best.depth) best = ct;
    b.bodyContact = true;
    const n = best.normal;
    if (edge && dot(n, edge.n) > 0.5) edge.touch = true;
    // (a post has no side to rub along)
    const rub = edge && edge.deep > -0.05 && dot(n, edge.n) > 0.9 ? c.postFriction : c.friction;
    b.pos = addScaled(b.pos, n, best.depth * 0.9);
    let p = addScaled(center, n, -r);
    // landing (bellyWindow s after touching down): a belly / corner hit from below with the wheels down acts through
    // the centre of mass like a bump stop, its scrape too, so it can't kick a roll or a nose-over (car.bellyFlat)
    if (
      i < 4 &&
      c.bellyFlat > 0 &&
      dot(n, up) > 0.7 &&
      (b.groundTime < c.bellyWindow || -dot(pointVel(b, p), n) > c.bellyHit)
    )
      p = addScaled(b.pos, sub(p, b.pos), 1 - c.bellyFlat);
    const rr = sub(p, b.pos);
    // (a mover's face: the speed relative to it)
    const vrel = pointVel(b, p);
    if (best.vy) vrel.y -= best.vy;
    const vn = dot(vrel, n);
    if (vn >= 0) continue;
    if (ROOF.includes(i) && dot(n, up) < -0.4) b.roofHit = Math.max(b.roofHit, -vn);
    b.impact = Math.max(b.impact, -vn);
    const rn = cross(rr, n);
    const denom = 1 / c.mass + dot(n, cross(applyInvInertia(b.q, I, rn), rr));
    const j = (-(1 + c.restitution) * vn) / denom;
    impulseAt(b, T, I, p, scale(n, j));
    // friction
    const v2 = pointVel(b, p);
    const vt = sub(v2, scale(n, dot(v2, n)));
    const vtl = len(vt);
    if (vtl > 1e-4) {
      const t = scale(vt, 1 / vtl);
      const rt = cross(rr, t);
      const dt2 = 1 / c.mass + dot(t, cross(applyInvInertia(b.q, I, rt), rr));
      const jt = Math.min(vtl / dt2, rub * j);
      impulseAt(b, T, I, p, scale(t, -jt));
    }
  }
  if (edge?.touch) slideOff(b, inp, world, T, I, edge, dt);
}

const postScratch: number[] = [];
/** How far (m) off the hull an edge still counts as what the nose or tail stands against (a flat side beside it touches). */
const REACH = 0.4;

/** What upright edges the nose or tail stands against: the way off the nearest one and where it is, and the outermost
 * ones to its left and right (how far off the end's middle, + left, and where). */
interface PostEdge {
  n: V3;
  p: V3;
  nose: boolean;
  touch: boolean;
  x0: number;
  p0: V3;
  x1: number;
  p1: V3;
  /** How far the nearest one is in the hull (< 0: off it). */
  deep: number;
}

/**
 * Posts, trunks and corners against the hull round the four low spheres (the rounded slab they span): between the
 * spheres there is 2 m of open flank and a notch in the nose, and whatever slipped in there was held by the front and
 * the rear one in turn. A flat wall meets a sphere no later than it meets the hull, so this only acts on upright edges
 * that reach between them; the spheres keep the hull's corners.
 */
function collidePosts(b: CarBody, world: CollisionWorld, T: Tuning, I: V3, sx: number, sz: number): PostEdge | null {
  const c = T.car;
  const [bx, y0, bz] = BODY_SPHERES[0];
  const by = y0 * c.size,
    reach = REACH * c.size,
    tall = 3 * c.size;
  const hx = bx * sx,
    hz = bz * sz,
    r = c.bodyRadius;
  const near = world.posts(b.pos, dm.hypot(hx, hz) + r + reach, postScratch);
  if (!near.length) return null;
  const E = world.edges;
  const up = upOf(b.q);
  const v = rotInv(b.q, b.vel);
  let depth = 0,
    n: V3 | null = null,
    p: V3 = b.pos;
  let endDepth = -reach,
    edge: PostEdge | null = null;
  for (const i of near) {
    const o = i * EDGE;
    if (E[o + 4] < b.pos.y - tall || E[o + 1] > b.pos.y + tall) continue;
    // the edge's point at the slab's height
    const lo = { x: E[o], y: E[o + 1], z: E[o + 2] };
    const d = { x: E[o + 3] - lo.x, y: E[o + 4] - lo.y, z: E[o + 5] - lo.z };
    const rise = dot(d, up);
    const l = len(d);
    if (rise < 0.7 * l) continue;
    const at = addScaled(lo, d, clamp((dot(sub(b.pos, lo), up) + by) / rise, 0, 1));
    const q = rotInv(b.q, sub(at, b.pos));
    const dy = q.y - by;
    if (Math.abs(dy) >= r) continue;
    const re = Math.sqrt(r * r - dy * dy);
    const ax = Math.abs(q.x) - hx,
      az = Math.abs(q.z) - hz;
    if (ax >= re + reach || az >= re + reach) continue;
    const corner = ax > 0 && az > 0;
    // the side it came in by: past the slab's core, the one it crossed last
    let side = ax > 0;
    if (ax <= 0 && az <= 0) {
      const inX = v.x * Math.sign(q.x),
        inZ = v.z * Math.sign(q.z);
      const tx = inX > 0.5 ? (re - ax) / inX : Infinity,
        tz = inZ > 0.5 ? (re - az) / inZ : Infinity;
      side = tx === tz ? ax > az : tx < tz;
    }
    const deep = re - (corner ? Math.sqrt(ax * ax + az * az) : side ? ax : az);
    const push = !corner && deep > depth;
    const end = (corner ? az > 0.3 * ax : !side) && (!edge || deep > endDepth || edge.nose === q.z > 0);
    if (!push && !end) continue;
    let m = rot(b.q, {
      x: side || corner ? -Math.sign(q.x) * (corner ? ax : 1) : 0,
      y: 0,
      z: !side || corner ? -Math.sign(q.z) * (corner ? az : 1) : 0,
    });
    m = norm(flatten(m, scale(d, 1 / l)));
    // (a push only square on to the solid; the far edges of its near side count for how wide it is)
    const facing = m.x * E[o + 6] + m.z * E[o + 7];
    if (facing < 0.2) continue;
    if (push && facing >= E[o + 8]) ((depth = deep), (n = m), (p = at));
    if (!end) continue;
    if (!edge || edge.nose !== q.z > 0)
      edge = { n: m, p: at, nose: q.z > 0, touch: false, x0: q.x, p0: at, x1: q.x, p1: at, deep };
    else if (deep > endDepth) ((edge.n = m), (edge.p = at), (edge.deep = deep));
    endDepth = Math.max(endDepth, deep);
    if (q.x < edge.x0) ((edge.x0 = q.x), (edge.p0 = at));
    if (q.x > edge.x1) ((edge.x1 = q.x), (edge.p1 = at));
  }
  if (n) {
    const hit = pushOff(b, world, T, I, sx, sz, n, p, depth);
    if (edge && hit && dot(n, edge.n) > 0.5) edge.touch = true;
  }
  return edge;
}

/**
 * Driven against a post or a corner (or backed into one), that end of the car moves sideways past it instead of
 * standing there: away from the side it is on, or near the middle the way the stick points. The hit itself still stops
 * the car. The end of a wall lets go on its open side.
 */
function slideOff(b: CarBody, inp: DriveInput, world: CollisionWorld, T: Tuning, I: V3, e: PostEdge, dt: number): void {
  const c = T.car;
  const ahead = dot(b.vel, fwdOf(b.q));
  const driven = e.nose
    ? !b.reversing && (ahead > 1 || (inp.throttle > 0.1 && inp.brake < 0.1))
    : b.reversing || ahead < -1;
  if (!driven || c.postSlide <= 0) return;
  const off = (e.x0 + e.x1) / 2 - b.steer * 0.6;
  const v = pointVel(b, e.p);
  if (dot(v, e.n) > 0.3) return;
  const left = norm(flatten(flatten(leftOf(b.q), e.n), upOf(b.q)));
  // (only where there is room beside it: never along a wall)
  const open = (k: number) => {
    const from = add(addScaled(k < 0 ? e.p0 : e.p1, e.n, 0.3 * c.size), scale(left, 0.5 * c.size * k));
    const hit = world.raycast(from, scale(e.n, -1), 0.6 * c.size);
    return !hit || dot(hit.normal, e.n) < 0.9;
  };
  // (on the rounded corner of the hull: only the way the corner already leads)
  const lead = dot(e.n, leftOf(b.q));
  const l = lead > -0.3 && open(1),
    r = lead < 0.3 && open(-1);
  if (!l && !r) return;
  const way = l && r ? (off > 0 ? -1 : 1) : l ? 1 : -1;
  const t = scale(left, way);
  const want = c.postSlide * (l && r ? clamp(Math.abs(off) / 0.3, 0.5, 1) : 1) - dot(v, t);
  if (want <= 0) return;
  const rr = sub(e.p, b.pos);
  const give = 1 / c.mass + dot(t, cross(applyInvInertia(b.q, I, cross(rr, t)), rr));
  impulseAt(b, T, I, e.p, scale(t, Math.min(want, c.postSlideAccel * dt) / give));
}

/** Pushes the car off an edge at p along n; false when a sphere has it already. */
function pushOff(
  b: CarBody,
  world: CollisionWorld,
  T: Tuning,
  I: V3,
  sx: number,
  sz: number,
  n: V3,
  p: V3,
  depth: number,
): boolean {
  const c = T.car;
  // (a wall's own edge while the car lies along it: the spheres' business)
  for (let i = 0; i < 4; i++) {
    const [x, y, z] = BODY_SPHERES[i];
    contactsScratch.length = 0;
    world.sphere(add(b.pos, rot(b.q, { x: x * sx, y: y * c.size, z: z * sz })), c.bodyRadius, contactsScratch);
    for (const ct of contactsScratch) if (ct.depth > depth - 0.02 && dot(ct.normal, n) > 0.95) return false;
  }
  b.bodyContact = true;
  b.pos = addScaled(b.pos, n, depth * 0.9);
  const rr = sub(p, b.pos);
  const vn = dot(pointVel(b, p), n);
  if (vn >= 0) return true;
  b.impact = Math.max(b.impact, -vn);
  const rn = cross(rr, n);
  const j = (-(1 + c.restitution) * vn) / (1 / c.mass + dot(n, cross(applyInvInertia(b.q, I, rn), rr)));
  impulseAt(b, T, I, p, scale(n, j));
  return true;
}
