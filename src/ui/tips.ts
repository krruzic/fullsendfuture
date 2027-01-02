// The loading card's tips (no DOM: test/text.ts checks them against the game's data). A tip only comes up when it is true
// under the match's rules (`when`), an arena's own only in that arena; numbers are read from the tuning, never typed.
// `repairAt`: where the tip says the repair starts, held against the arena's first power-up spot by the test;
// `weaponAt`: the same for a weapon's spot.
import { DAY_SECS } from "../view/day/plan.ts";
import { defaultTuning, type Tuning } from "../sim/tuning.ts";
import type { Rules as SimRules } from "../sim/rules.ts";
import { MPH } from "./names.ts";

export interface Tip {
  text: string;
  arena?: string;
  when?: (r: SimRules) => boolean;
  repairAt?: [number, number, number];
  weaponAt?: { kind: string; p: [number, number, number] };
}

const WORDS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const word = (n: number) => WORDS[n] ?? String(n);
const Word = (n: number) => word(n).replace(/^./, (c) => c.toUpperCase());

const wings = (r: SimRules) => r.wings !== "off";
const power = (r: SimRules) => r.powerups !== "off";
const boost = (r: SimRules) => r.boost !== "off";
const pads = (r: SimRules) => r.boostPads !== "off";
const gun = (r: SimRules) => r.mode === "gungame";
/** The arena's own weapons lie about, with the ammo and the damage they come with. */
const armed = (r: SimRules, kind: string) =>
  !gun(r) &&
  r.weapons.includes(kind) &&
  (r.only === "off" || r.only === kind) &&
  r.ammo === "normal" &&
  r.damage === 1 &&
  r.hp === 1 &&
  !r.instagib;

/** ... and each on its own spot. */
const placed = (r: SimRules, kind: string) => armed(r, kind) && r.only === "off" && !r.randomWeapons;

export function makeTips(T: Tuning = defaultTuning()): Tip[] {
  const W = T.weapons;
  const P = T.powerups;
  const hits = (dmg: number) => Math.ceil(T.car.hp / dmg);
  return [
    { text: "Hold WINGS in the air: the stick pitches and rolls you. Let go of the stick and you glide.", when: wings },
    {
      text: "Opening your wings gives you a shove, once a flight. Save it for when you're falling short.",
      when: wings,
    },
    {
      text: "Drive over a weapon to swap yours for it. Over the same kind and you reload.",
      when: (r) => r.pickupSwap && !gun(r),
    },
    {
      text: `The sonic has ${word(W.sonic.ammo)} blasts. Right beside somebody one is a kill. Fired on your roof it turns you back over.`,
      when: (r) => armed(r, "sonic"),
    },
    {
      text: `${Word(W.plasma.ammo)} plasma bolts, ${word(W.plasma.ammo)} kills, if you can aim. Only a shield stops one.`,
      when: (r) => armed(r, "plasma"),
    },
    {
      text: `${Word(W.missile.ammo)} missiles to a pickup, ${word(hits(W.missile.damage))} to a car. Put a wall between you and they lose you.`,
      when: (r) => armed(r, "missile"),
    },
    {
      text: `One rocket, one wreck. It burns for ${word(Math.round(W.rocket.burn))} seconds, then drops like a brick. Get close.`,
      when: (r) => armed(r, "rocket"),
    },
    {
      text: `Grenades bounce, roll and go off after ${word(W.grenade.fuse)} seconds, or next to somebody. Try them round corners.`,
      when: (r) => armed(r, "grenade"),
    },
    {
      text: "Mines drop off your back bumper. Drive back over your own and you've disarmed it.",
      when: (r) => gun(r) || armed(r, "mine"),
    },
    {
      text: `With the ram, close in at ${Math.ceil(W.ram.killSpeed * MPH)} mph or more and they're scrap. Any slower is just rude.`,
      when: (r) => armed(r, "ram") || r.ramAll,
    },
    {
      text: `The pea shooter never runs out. ${Word(hits(W.pea.damage))} hits is a kill.`,
      when: (r) => r.damage === 1 && r.hp === 1 && !r.instagib && !r.explosive,
    },
    {
      text: `Hit someone, and if they wreck within ${T.rules.assistTime} seconds it's your kill.`,
      when: (r) => r.knockouts,
    },
    {
      text: `The repair fixes everything, lost wheels too. The next one is ${P.repair.backMin} seconds away or more, somewhere else.`,
      when: (r) => r.powerups === "normal",
    },
    {
      text: "The repair fixes everything, lost wheels too. The next one is up at once, somewhere else.",
      when: (r) => r.powerups === "frenzy",
    },
    {
      text: `A shield lasts ${P.shield.time} seconds and takes ${Math.round((1 - P.shield.damageScale) * 100)}% off every hit.`,
      when: power,
    },
    {
      text: `There's one shield. Once it runs out or its car is wrecked, the next takes ${P.shield.backMin} seconds or more.`,
      when: (r) => r.powerups === "normal",
    },
    {
      text: "A dark ghost of a weapon means somebody has it. Wreck them and it's back on its spot.",
      when: (r) => !gun(r) && !r.randomWeapons && r.only === "off" && r.weapons.length > 0,
    },
    {
      text: `Invisible lasts ${P.invis.time} seconds. Fire, and they see you for a moment.`,
      when: (r) => power(r) && !r.ghosts,
    },
    {
      text: "Nothing hurts you just after a respawn, until you fire. Drive first, shoot second.",
      when: (r) => r.spawnShield >= 1,
    },
    {
      text: "Boost is one short kick. In the air it goes where the stick points. A respawn fills it up.",
      when: boost,
    },
    {
      text: `RAPID boost is back in ${word(T.dash.rapid.recharge)} seconds or so, but only with your wheels down. One to a flight.`,
      when: (r) => r.boost === "rapid",
    },
    {
      text: "Boost shakes off a rocket, but only at the last moment. The edge glows on the side it's coming from.",
      when: boost,
    },
    { text: "Wrecked? Watch where the camera goes. That's where you come back." },
    { text: "Boost ramps never slow you down. Hit one faster and you fly further.", when: pads },
    { text: "Stopped? Brake and full lock turns you on the spot. Brake with the stick straight reverses." },
    { text: "Brake and full lock at speed swings the tail right round. Now they're in front of you." },
    { text: "On your roof? Steer, gas or brake and you hop back onto your wheels." },
    { text: "Heavy cars win the shoving. Light ones win the flying." },
    {
      text: "Below half health, a big hit takes a wheel off. It still drives. Badly.",
      when: (r) => r.wheels === "normal",
    },
    {
      text: `A whole day takes ${word(DAY_SECS / 60)} minutes and can start at any hour. Night comes quickly.`,
      when: (r) => r.daytime === "cycle",
    },
    { text: "The glow under a car is its team. Shoot the other colour.", when: (r) => r.teams },
    { text: "Wreck yourself and it costs you a point. Nobody will feel sorry for you.", when: (r) => r.neg && !gun(r) },
    {
      text: "Every spot holds a different weapon each time it comes back. Don't get attached.",
      when: (r) => r.randomWeapons && r.only === "off" && !gun(r),
    },
    { text: "Wreck yourself in Gun Game and you drop back a weapon.", when: (r) => gun(r) && r.gunDemote },
    { text: "A kill with your bodywork moves you up too. Just not on the last weapon.", when: gun },

    {
      arena: "stadium",
      text: "The repair starts in the hoop: up the south ramp, foot down, straight through.",
      when: (r) => power(r) && pads(r),
      repairAt: [0, 12.5, 40],
    },
    {
      arena: "melee",
      text: "The repair starts in the gap in the gantry. Jump the gap and it's yours.",
      when: power,
      repairAt: [0, 9.2, 0],
    },
    {
      arena: "tundra",
      text: "The lodge's roof comes down to the snow. Drive up one side and fly off the ridge down the other.",
    },
    {
      arena: "tundra",
      text: "The siren means nine seconds. Anything still on the north slope when the snow comes is buried.",
    },
    { arena: "tundra", text: "An avalanche fills the north porch. For a while that is the widest ramp onto the roof." },
    { arena: "tundra", text: "Deep snow slows you down, but it still steers. A boost punches through it." },
    { arena: "tundra", text: "There is a hole in the roof. Jump it, or drop through it on to somebody in the hall." },
    { arena: "atomic", text: "The wall is a bowl. Drive up it and keep going round." },
    {
      arena: "atomic",
      text: `The sonic takes ${T.arenaPickups.atomic.sonic.first} seconds to turn up, on a pad out over the ring.`,
      when: (r) => placed(r, "sonic"),
    },
    {
      arena: "downtown",
      text: "The plasma is on the lift tower. The boost ramp on Union Square throws you onto it.",
      when: (r) => placed(r, "plasma") && pads(r),
      weaponAt: { kind: "plasma", p: [14, 15.2, -94] },
    },
    { arena: "downtown", text: "No rails on the roofs. Two boost ramps jump Union Square, one each way.", when: pads },
    {
      arena: "plaza",
      text: "The rockets are on the glowing canopy. The boost ramp south of the deck puts you up there. Then brake.",
      when: (r) => placed(r, "rocket") && pads(r),
      weaponAt: { kind: "rocket", p: [97, 9.2, -58] },
    },
    {
      arena: "plaza",
      text: "The repair starts in the middle of the deck. Everybody else knows that too.",
      when: power,
      repairAt: [0, 4.2, 29],
    },
    {
      arena: "roadkill",
      text: "The repair starts in the gap in the flyover. Jump the gap and it's yours.",
      when: power,
      repairAt: [0, 18.3, 39],
    },
    {
      arena: "dungeon",
      text: "The repair starts in the gap in the broken bridge. Jump the gap and it's yours. Miss, and it's a long way down.",
      when: power,
      repairAt: [0, 7, 0],
    },
    { arena: "dungeon", text: "The gallery has no rails. Drop off it wherever somebody deserves it." },
    {
      arena: "hirise",
      text: "The repair starts on the cradle in the big hole. Roll off the roof's east edge, slowly, and you land on it.",
      when: power,
      repairAt: [14.5, 19.8, 0],
    },
    { arena: "hirise", text: "The car lift stops at every deck, roof included. Everybody can see you waiting for it." },
    { arena: "station", text: "Green light at a jump: go. Red light: a train is due. The train does not swerve." },
    { arena: "station", text: "Any touch of a train is a wreck, and so is the live rail. Push somebody else onto it." },
    {
      arena: "station",
      text: "The rockets are on the catwalk behind the departures board. The boost ramp north of the ticket hall gets you up.",
      when: (r) => placed(r, "rocket") && pads(r),
      weaponAt: { kind: "rocket", p: [0, 21.2, 69] },
    },
    { arena: "station", text: "The departures board tells the truth: which track, and how many seconds you have." },
  ];
}

/** A tip for a battle: true there, and half the time about the arena itself. */
export function pickTip(arena: string, rules: SimRules, rnd: () => number = Math.random, tips = makeTips()): string {
  const on = tips.filter((t) => t.when?.(rules) ?? true);
  const own = on.filter((t) => t.arena === arena);
  const pool = own.length && rnd() < 0.5 ? own : on.filter((t) => !t.arena);
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))].text;
}
