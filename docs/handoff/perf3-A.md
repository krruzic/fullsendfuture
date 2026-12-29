# Perf 3, area A: render targets and post

## The car mask has moved (for B and D, and anyone who writes a material)

The battle's scene is now 11+11+10 bits a pixel (`R11F_G11F_B10F`) instead of half floats, wherever the browser can blend
two targets apart (`caps.packed`, src/view/packed.ts; `?caps=nopacked` gives the old target for comparing). It has no alpha.
The mask is a second picture (R8) of the same target. **Nothing changes in how a material writes it**: `carMask(sh, gl)`,
`gl_FragColor.a` and the alpha half of a blend mean what they did; packed.ts adds the second output to every shader as its
source is handed to WebGL, and copies the alpha blend to the second target.

What to watch for:

- **No negative colours.** The target cuts them to 0. A decal that darkened by adding a negative (stadiumGround.ts) now
  multiplies.
- **Set `transparent` and `blending` before a material is first drawn**: packed.ts looks at them once, to know how a layer
  is laid over the picture (`LAYER_ADDS`, `LAYER_COVERS`, `LAYER_WHOLE` in its defines), and rounds its colour by chance.
  Cards cut colours down to the format's bits at every layer: without that, steam in many faint layers turns the sky green.
- Fragment shaders are wrapped (`void main` becomes `scenePixel`), as `storeShare` always did.
- The scene's level sits in the last of all the combined texture units, out of the way of the 16 a fragment shader is given.
- An opaque material with `userData.live`, or an object with `renderOrder >= 900`, does not write the mask: it is never
  drawn over a car (the arena, whose depth goes down first; the ranges; the sky).

## Merged

| what                                                                      | gain at the owner's settings                                                                    |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| the packed target with its mask, one clear, and the three below, together | **+9.9% +-0.7 over nine arenas** (4.5 HIRISE to 13.6 Stadium); GPU -1.7 ms; p95 25.4 -> 19.8 ms |

- **The arena's colours last** (arenaView.ts: `renderOrder` 800). Its depth goes down first anyway, but its colours were
  drawn before the cars and props in front of it, so the dearest shader ran for pixels nobody saw. It stands one step of
  depth further away, so what lies exactly in its surface (Downtown's screens, foot strips) still wins as it did.
- **The views' own passes (depth, occlusion) before the first view**, not between them: the multisampled target is drawn
  into in one go. `Culler.again()` brings a view's list back.
- **The grade a view at a time**: a quad each, what is the view's own in flat varyings instead of a search and nine array
  look-ups a pixel.

## Pictures

pixdiff's seven pictures of five arenas by day and by night, `over=0.625`, before and after. Opaque surfaces: no bias (under
0.1 of a level), +-1 level of grain that the grade's own noise already had. See-through layers in stacks are where the format
shows: single layers are within 1 to 2 levels, Melee's shafts and smoke within 4, Atomic's steam at midday 3 (blue 7). Looked
at four times their size: no bands, no tint one can see. The three below the first: identical but for last bits, and a few
far pixels (under 0.02% of a four-way picture) where two surfaces were level to the last step of depth.

Also on master, not measured on the test machine: `bcd8764` (the mask's blend function sent only where it changes) and
`2e6f701` (a texture unit that met Downtown's fifteenth texture on browsers with 16: a fault of the first change). Both give
the identical picture, byte for byte.

## Merged, not measured on the test machine

The owner had these merged unmeasured on 2026-12-28 (the machine was in use). The gains below are guesses. Find each commit by
its subject: `git log --oneline --grep="<subject>"`.

| commit                                                            | why                                                                                             | expected                                                 | picture                                       |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------- |
| The game's canvas is opaque and has no depth of its own           | the browser blends a whole 1080p layer over nothing, and the canvas carries a depth nobody uses | 0 to 1%; shows in the frame, not in the `gpu` column     | within 1 level                                |
| packed: layers that leave the car mask as it is do not write it   | smoke, blasts, trails, floor decals blend a second target only to put back what was there       | 0.5 to 1.5%, more in the slowest frames (smoke close by) | the same                                      |
| The scene is cleared to black, not to the fog's colour            | black needs no clear-colour pass before the resolve; the sky covers every pixel anyway          | 0 to 0.7%                                                | identical                                     |
| The bloom's chain in 11+11+10 bits too                            | half the size                                                                                   | 0 to 0.5%                                                | single pixels, where edge smoothing tips over |
| Post: the edge and output passes draw one triangle instead of two | no seam shaded twice                                                                            | under 0.3%, likely not visible                           | 2 levels at most                              |

Each, with `<c>` its commit on master (other areas' commits may lie between, so always against its own parent):

    node tools/perf3400.ts --commit=<c> --vs=<c>~1 --arenas=stadium,melee,hirise --runs=2 --frames=900
    node tools/perf3400.ts --commit=<last> --vs=<first>~1 --runs=2 --frames=900        all five, nine arenas
    node tools/perf3400.ts --commit=<last> --vs=<first>~1 --modes=vsync                late refreshes
    node tools/perf3400.ts --commit=<last> --vs=<first>~1 --config=high                stock HIGH
    node tools/perf3400.ts --commit=4257d72 --vs=071200f                               the three after the packed target

Still to measure of what is merged: LOW, MEDIUM and MOBILE against `92d1306` (`--query=quality=low`), stock HIGH, and vsync's
late refreshes. On the development machine they are the same within its (large) noise: no proof.

Switches to try, each with `--commit=<c> --vs=<c> --eval=...`:

- no edge pass, for what it could give at most: `const P=R.post,p=P.pass;P.pass=function(m,t){if(m!==this.edge)p.call(this,m,t)}`
- no depth in the resolve, now that colour is half the size:
  `const g=R.gl.getContext(),b=g.blitFramebuffer.bind(g);g.blitFramebuffer=(...a)=>{a[8]&=~256;if(a[8])b(...a)}`

## Rejected

- **Alpha left out of the packed target, the mask worked out from the cars' boxes, or from the half-size depth pass**: hard or
  half-size edges on far cars, which the grade makes twice as bright; and no mask without occlusion.
- **Stencil for the mask**: WebGL2 cannot read a multisampled one, and one sample's edge is hard.
- **The last frame's picture as "what is under a layer"** for the rounding: it feeds back on itself and ran away to white.
- **32-bit float depth** (scene and half-size passes): measured, GPU +0.02 ms in Plaza and 0.00 in Melee.
- **Fog in the materials, to spare the depth resolve**: see-through layers would be hazed one by one. Another picture.
- **Edge smoothing and output in one pass**: the output reads five blended places of the smoothed picture; each would have to be
  smoothed again.
- **The grade as a 3D table**: the accents turn about grey, where a table is coarsest; the hour changes it every frame.
- **One triangle for the bloom too**: a pixel exactly on the seam fell to the other view, and its glow leaked across.
- **Drawing the HUD in the game's canvas**: at most the 1% that the HUD costs in all; area D's.

## Left on the table

- The depth resolve, 2.4% when the map measured it. It needs the haze's depth from elsewhere; I have found no way that keeps the picture.
- Fixed props still write the mask (their pass is 1.2 ms). They need not if they were sure to be drawn before the cars.
- The noise in see-through layers follows their depth, so it changes as the camera moves: a last bit, not seen in stills; not
  looked at in motion.
