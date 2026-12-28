// The cars' lamps (data/carlights.json): every car has a headlight and a tail light, on its nose and on its tail, and no
// more of them than the body shader has room for.
import { CAR_IDS, carDef } from "../src/sim/cars.ts";
import { LAMPS, lightsOf } from "../src/view/carLamps.ts";

export function carlightTests(
  test: (name: string, f: () => void) => void,
  ok: (c: unknown, msg: string) => void,
): void {
  test("car lights: every car has a headlight and a tail light where its nose and tail are", () => {
    for (const id of CAR_IDS) {
      const { lamps } = lightsOf(id),
        [, width] = carDef(id)!.body;
      ok(lamps.length <= LAMPS, `${id}: ${lamps.length} lamps, the shader has ${LAMPS}`);
      for (const kind of ["head", "tail"])
        ok(
          lamps.some((l) => l.kind === kind),
          `${id}: no ${kind} light`,
        );
      for (const l of lamps) {
        const way = l.kind === "head" ? 1 : -1;
        ok(l.at[2] * way > 0.5 && l.way[2] * way > 0.5, `${id}: a ${l.kind} light at z ${l.at[2]} facing ${l.way}`);
        ok(l.at[0] + l.half[0] <= width / 2 + 0.05, `${id}: a ${l.kind} light past its side`);
        ok(Math.abs(l.slope) < 0.5, `${id}: too steep`);
      }
    }
  });
}
