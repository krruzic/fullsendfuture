// The cars' lamps (data/carlights.json): every car in every livery has a headlight and a tail light that burn, on its nose
// and on its tail, and no more of them than the body shader has room for.
import { CAR_IDS, carDef } from "../src/sim/cars.ts";
import { beamOf, LAMPS, lightsOf, SKIN_LIGHTS } from "../src/view/carLamps.ts";
import { LIVERIES, SPECIAL_LIVERIES } from "../src/view/liveries.ts";
import { skinOf, SPECIALS } from "../src/view/specials.ts";

export function carlightTests(
  test: (name: string, f: () => void) => void,
  ok: (c: unknown, msg: string) => void,
): void {
  test("car lights: every car in every livery has a headlight and a tail light where its nose and tail are", () => {
    const seen = new Set<string>();
    for (const id of CAR_IDS)
      for (const livery of [null, ...LIVERIES, ...SPECIAL_LIVERIES]) {
        const skin = skinOf(id, livery),
          what = `${id} ${livery}`;
        if (livery?.startsWith("special")) ok(skin, `${what}: no such skin`);
        if (skin) seen.add(skin);
        const { lamps } = lightsOf(id, skin),
          [, width] = carDef(id)!.body;
        ok(lamps.filter((l) => l.lens !== "prop").length <= LAMPS, `${what}: the shader has room for ${LAMPS} lamps`);
        for (const kind of ["head", "tail"])
          ok(
            lamps.some((l) => l.kind === kind && (l.gain ?? [1]).some((g) => g > 0)),
            `${what}: no ${kind} light`,
          );
        for (const l of lamps) {
          const way = l.kind === "head" ? 1 : -1;
          ok(l.at[2] * way > 0.5 && l.way[2] * way > 0.5, `${what}: a ${l.kind} light at z ${l.at[2]} facing ${l.way}`);
          ok(l.at[0] + l.half[0] <= width / 2 + 0.05, `${what}: a ${l.kind} light past its side`);
          ok(Math.abs(l.slope) < 0.5, `${what}: too steep`);
        }
        const b = beamOf(id, skin);
        ok(b.power > 0.05 && b.power <= 1 && b.at.z > 0.5, `${what}: its beam`);
      }
    ok(seen.size === Object.keys(SPECIALS).length, `${seen.size} skins of ${Object.keys(SPECIALS).length}`);
    for (const k of Object.keys(SKIN_LIGHTS)) ok(k === "_about" || SPECIALS[k], `carlights.json: no skin ${k}`);
  });
}
