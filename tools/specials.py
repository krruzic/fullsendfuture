"""The special skins, four per car (docs/cars.md "Special liveries"): full-body sheets painted on each car's own square-on
views. A car's first goes by its id, the others by its id and a 2 or 3 (pip2); its
words and marks are in tools/specials2.py.

python3 tools/specials.py refs [skin...]    runs/liveries/gen/<car>-ref.png (the paint job's canvas) from tools/liveryortho.ts
python3 tools/specials.py prompt [skin...]  runs/liveries/gen/<car>.txt
  then: pnpm fal runs/liveries/gen/<car>.png --prompt .. --ref <car>-ref.png --ref <car>-mock.png --aspect 1:1
python3 tools/specials.py build [skin...]   public/models/cars/special/<skin>.webp (raw kept in assets/cars/<car>/special[2].webp)

The canvas is four views in metres (left flank, top, front, rear); the right flank is the left one mirrored. The build
lines each view up with the render it was painted on, keeps only what lies on painted panels (the rest is filled from
them, so no glass or background bleeds in at an edge), then lays the graphics and words on from our own fonts.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ORTHO = os.path.join(ROOT, "runs/liveries/ortho")
GEN = os.path.join(ROOT, "runs/liveries/gen")
OUT = os.path.join(ROOT, "public/models/cars/special")
S = 200  # px a metre of the renders
GAP = 0.15
PAD = 0.08  # src/view/liveries.ts
WIDTH = 2048
# (a face, and small writing)
WIDE = {"interceptor4": 3072, "pip4": 3072}

BOX = json.load(open(os.path.join(ORTHO, "boxes.json"))) if os.path.exists(os.path.join(ORTHO, "boxes.json")) else {}

LOOK = {
    "freighter": "an AMBULANCE: fluorescent neon yellow-green all over, a two-row Battenburg chequer band (dark green and neon yellow, large blocks) along the whole flank including the big side panel, and on the rear face red and neon yellow diagonal chevrons all round the thruster",
    "interceptor": "a POLICE car: gloss black body, pure white doors and white roof, a bold electric-blue slash along the flank ahead of and behind the white door with three short blue slanted bars at its rear end",
    "cabbie": "a city TAXI: deep taxi yellow all over, one two-row black and white chequer band along the whole flank just under the windows, black centre panel on the bonnet, black sills",
    "hauler": "a RECOVERY TRUCK: safety orange cab and bonnet, a wide white band low along the flank, the tailgate and the rear sides of the bed in red and yellow diagonal hazard chevrons, dark grey bed floor",
    "pip": "a PIZZA DELIVERY car: cream roof and upper body, golden melted cheese with big pepperoni slices over the bonnet, roof edges and upper flank, the cheese dripping down in a wavy edge over a tomato red lower body, basil green sills and lower bumpers",
    "stomper": "a monster-truck ALLIGATOR: acid green scaly hide over everything (body, deck panels, bonnet, roof), an open jaw of white teeth and dark red mouth along the front wing and door, teeth along the front face, an angry yellow slit-pupil eye above the front wheel, black pointed ridge spikes PAINTED FLAT along the bonnet, roof and deck",
    "sandstorm": "a DESERT RALLY RAID buggy: matt sand base, bold turquoise and burnt-orange angular bands across the nose and along the tub, turquoise roll cage, light dust on the lowest edges",
    "monarch": "a candy LOWRIDER: deep candy magenta-to-purple metal-flake paint, pearl cream roof, fine gold and cream pinstripes and lace scroll panels on the bonnet, boot, flanks and fins",
    "vortex": "a GT ENDURANCE RACER: deep purple with acid lime lightning-shaped sweeps from the nose over the wheel arches to the tail, purple rear wing with lime ends",
    "brawler": "a battered oval STOCK CAR: sky blue upper body (roof, bonnet, boot, fins) with a hard torn ragged edge into a white middle band, orange lower flank and lower bumpers, scuffs and black tyre rub on the doors",
    "inferno": "a classic HOT ROD: gloss black with long traditional flames from the nose along the sides, bright yellow at the front face through orange to deep red tips, each flame outlined with a thin sky-blue pinstripe, flames on the boot lid too, cream roof",
    "glider": "an ORBITAL SHUTTLE: white ceramic tiles with fine thin grey tile seams on all upper surfaces and pod sides, black heat-shield tiles on the nose edge, the pod fronts and the lowest part of the body, one thin red stripe and one thin navy stripe along the pods and flank, black fins with white and red bands",
    "apex": "a FACTORY RACE TEAM formula car: hot orange-red nose and front half fading through a sharp halftone dot and speed-line pattern into dark navy at the rear, thin white edge lines, navy wings with orange-red endplates",
}
# the seconds: no mockup, the words are the design
LOOK2 = {
    "vortex": "a DRIFT CAR rebuilt from scrapyard panels of different cars, every panel its own flat colour with the join exactly on the panel lines: front bumper bubblegum pink, bonnet plain white, front wings mint teal, doors pink, rear quarters grey primer with rough sanded edges, engine cover and rear bumper white, big rear wing mint teal; long strips of silver duct tape across some panel joins, rows of small black zip-tie stitches along cracks at the bumper corners and wheel arches, a few tyre-rubber smudges at the arches",
    "brawler": "a POP-ART COMIC BOOK car, as if inked on paper: every panel edge and body crease drawn over with a bold uneven black ink outline, paper white base, the bonnet and boot in flat primary yellow with big radiating red action-burst rays, the lower flank flat primary red with rows of black ink speed lines, the upper flank white with cyan-blue Ben-Day halftone dots growing toward the tail, the roof cyan with white halftone dots, black hatching in the shaded corners",
    "interceptor": "a retired black-and-white patrol car that its new owner has BADLY PAINTED OVER at home in pale mint green house paint: visible roller and brush strokes, drips running down the flanks, patches missed so that old black (wings, bonnet edge) and old white (door) show through with ragged brushed edges, the bonnet only half covered, one plain bare-metal grey primer front wing, light rust freckles along the sills",
    "sandstorm": "a SAFARI PARK zebra buggy: bold flowing black and white zebra stripes over the whole tub, nose and rear bodywork, like a real zebra's coat (thick on the flank, finer toward the nose), the nose tip solid black like a muzzle, all the roll cage tubes solid leaf green, sills leaf green",
    "freighter": "an ICE CREAM VAN: the upper half soft strawberry pink with thick glossy strawberry icing running down in a wavy dripping edge over a vanilla cream lower half, scattered long rainbow sprinkles in the pink icing, the big side panel framed as a serving hatch with a pink and white striped scalloped awning PAINTED FLAT along its top edge and plain vanilla cream below it, the lowest sill band in a golden waffle-cone crisscross, the rear face vanilla with pink icing dripping from the top, sprinkles and waffle at the bottom",
    "inferno": "a vintage STEAM LOCOMOTIVE: deep Brunswick green bodywork with rows of small brass rivets, each panel edged in a fine double lining of gold and thin black, the front face and front beam vivid signal red with a black centre, the cab upper parts and roof black with a cream roof top, brass bands across the long side panels like boiler bands, signal red lowest edge along the frames, light coal soot toward the rear",
    "monarch": "a 1970s FAMILY WAGON with fake WOOD PANELLING: harvest-gold mustard paint on the bonnet, boot, upper body and fins, the entire middle and lower flank and the whole rear face below the lights in warm brown walnut wood-grain planks framed by a pale blond ash wood border with thin dark edges, a creamy off-white roof, thin burnt-orange and brown retro stripes running along the bonnet's sides",
    "cabbie": "a DRIVING SCHOOL car whose learners have been in a car-combat arena: glossy white upper body and turquoise-teal lower body with a dynamic wavy ribbon border edged in a red pinstripe, bold black and yellow hazard-striped bumpers front and rear, turquoise roof; comic evidence of bad driving painted as graphics: tyre-track prints running up over the bonnet and across the boot lid, squashed orange traffic cones painted along the lower flank ahead of the rear wheel, white cartoon dent-and-plaster (sticking plaster) patches on the wings and front corner, small red and yellow warning triangles; plain calm areas in the middle of the doors, the bonnet, the roof and the rear face between the lights.",
    "stomper": "an American-style yellow SCHOOL BUS turned monster truck by its last-day-of-school pupils: deep school-bus yellow body with thick black rub rails along the flanks, white roof, matt black bonnet centre panel; and over it wild SCHOOL'S-OUT graffiti in white chalk and bright marker colours: chalk doodles of rockets, lightning, skulls with crossed pencils, paper planes, flames made of yellow pencils licking back from the front wheel arches, red ink splats, a torn exercise-book paper edge along the rear quarters; black and white chevrons on the front and rear lower panels; a plain yellow area in the middle of the door and the middle of the rear face.",
    "pip": "a glowing 1980s ARCADE CABINET turned hatchback: deep midnight-indigo base; side art like a classic cabinet flank with a huge chunky PIXEL-ART alien monster (original design, one big eye, tentacles) in hot magenta and cyan bursting from the rear quarter over the door, pixel explosions in yellow and orange, pixel laser bolts, a neon magenta perspective grid floor with a cyan horizon line along the lower body; on the bonnet a big yellow pixel-art spaceship pointing to the nose with shots flying ahead of it; on the roof a neon maze pattern in cyan and magenta; every neon colour fully saturated on near-black indigo; a plain indigo area in the middle of the rear face.",
    "glider": "a STEALTH night interceptor: matt black and charcoal faceted radar-absorbing panels in angular low-poly polygons like folded origami over every surface (tones from pure black to dark graphite), with razor-thin glowing ultraviolet-VIOLET (#A040FF) energy seams running between selected facets like cracks with light behind them: a sharp arrowhead on the bonnet, lines racing back along the shoulders, a violet hexagon scale pattern fading out on the four wheel pods; only blacks, graphites and saturated violet, no other colours.",
    # (six candidates, the best refined twice, its top leaves laid the right way round first: runs/liveries2/candidates)
    "hauler": "a bold pure red and white CANADIAN race livery: a huge eleven-point maple leaf on the white bonnet and one on the red roof, tips to the nose, another across each door, shattering into shards that fly to a red tail of cut-gem leaf facets",
    "apex": "a living KOI CARP in the shape of a racing car, as a master Japanese woodblock-print artist would ink it: glossy pearl-white belly along the lowest flanks and sidepod sides; the whole back (nose, cockpit surround, engine cover, sidepod tops) in brilliant orange covered with LARGE bold overlapping round fish SCALES, each scale outlined in gold and dark ink, scales as wide as a hand so they read from far away; sweeping calligraphic ink-black wave patches (Showa pattern) flowing diagonally over it; a gill cover curve behind the front suspension; the front and rear wings and end plates are the FINS: translucent white to orange with strong fanned fin rays in ink; the nose tip white with two nostril marks and fine whisker lines",
}
PROMPT2 = """This image is a technical sheet of one car body without wheels, seen exactly square-on (orthographic): the left flank (nose to the left) on top, the view from above (nose to the right) under it, then the front face and the rear face.
Repaint it as {look}.
Rules: keep the sheet's layout, scale, position and every outline, panel line, window, light, engine and grey background EXACTLY where they are, pixel for pixel. Only change the painted panels (white, light grey, black and dark blue-grey painted metal); leave glass, lights, engines, jets and chrome alone. The four views must agree where they meet. The top view is symmetrical left to right. FLAT, evenly lit saturated paint colours: no reflections, no highlights, no shadows, no gradients from lighting. NO letters, NO numbers, NO words, NO logos and NO badges anywhere. Crisp edges, bold shapes that read from far away."""
# the thirds: one design each
LOOK3 = {
    "vortex": "a giant high-top TRAINER (sneaker) somebody put wheels on: creamy white grained-leather body panels with rows of visible double stitching along the panel seams, layered overlay panels in hot coral, mint and electric cobalt sweeping along the flanks from the toe to the heel like shoe side panels, small rows of punched ventilation holes; the whole lowest band of the flanks and both bumpers is a chunky white rubber MIDSOLE with a thin coral line round it, a speckled grip pattern and visible air-bubble windows in cobalt behind the front wheel; the bonnet centre is a padded mint tongue with a row of coral lace eyelets down each side (NO laces drawn, they are added later), the nose is a rounded white rubber toe cap with ribbed texture, the rear is the heel counter in cobalt with a coral pull-tab, the big rear wing mint",
    "brawler": "a masked LUCHA WRESTLER as a muscle car: shiny royal turquoise and hot magenta wrestling-costume body with gold trim; the front face and the front half of the bonnet are the MASK: huge flame-edged eye openings in white and gold sweeping back around the headlights, a stitched mouth outline round the grille, lacing up the middle of the bonnet's rear; bold gold lightning and star shapes along the flanks like wrestling tights, sequin dot texture inside the magenta areas; a wide magenta cape with a gold star-scalloped edge flowing over the roof and boot and the rear quarters; magenta lower flanks with gold tassel fringe painted along the bottom; the middle of the door, the boot lid centre and the rear face centre are calm single-colour areas",
    "pip": "a 1950s kitchen TOASTER on wheels: glossy pastel mint enamel body with rounded chrome-look trim bands (flat light silver with thin dark lines) framing the flanks, a wide panel of vertical ribbed fluting along the doors, a black bakelite base band along the sills and bumpers; behind the front wheel a round cream browning dial with a red pointer (no numbers), a black lever slot with a red knob drawn on the rear quarter; the roof is chrome-silver with two long dark bread slots running front to back, left and right of the middle, glowing hot orange inside with thin red-hot heating wires; warm orange glow lines in the bonnet vents; a scatter of golden-brown toast crumbs on the bonnet and boot edges; a plain mint field on the bonnet centre and on the rear face between the lights",
    "interceptor": "a police car badly DISGUISED AS A HEDGE: the whole body covered in a dense lush box-hedge leaf pattern, layered stylised leaves in fresh green, deep green and lime with crisp edges, dotted with small white daisies, pink roses and a few red ladybirds; the hedge is clipped along the top of the flanks in a neat scalloped topiary line; through ragged gaps in the leaves the car's real paint shows: patches of gloss black and white with a blue stripe on the door and front wing; the lowest band along the sills and bumpers is a white picket fence with green grass tufts in front of it; two pairs of cartoon binoculars-shaped peep holes with suspicious eyes looking out of the leaves on the bonnet's front edge; one plain wooden garden-sign board shape (blank) in the middle of the door and one blank on the rear face",
    "hauler": "a well-kept classic RANCH TRUCK, simple, calm and good-looking, a paint job somebody is proud of: an elegant factory-style two-tone, slate blue on the bonnet, roof, upper flanks and tailgate, and warm ivory cream in one long clean sweep along the middle of the flanks from the front wing to the bed and across the middle of the tailgate; the two colours meet along a crisp line that follows the body's own crease, traced by one thin burgundy pinstripe with a second hairline beside it; the pinstripe finishes in a small tasteful flick behind the front wheel; the bonnet has one pair of thin ivory pinstripes along its raised centre; the inside of the bed plain slate blue; lightly sun-faded paint on the upper surfaces, a little honest pale dust along the sills and wheel arches, two or three tiny stone chips; nothing else at all, no patterns, no pictures; the door a plain calm ivory area",
    "stomper": "grandma's floral SOFA turned into a monster truck: every body panel upholstered in cream chintz fabric with a big cheerful pattern of old-fashioned pink and red cabbage roses, green leaves and small blue flowers; deep diamond button-tufting with fabric buttons on the bonnet sides, doors and the wide rear deck edges; thick rolled dusty-rose piping cord along every panel edge, a pleated skirt with a fringe of tassels along the lowest edge of the flanks and bumpers; the roof and the middle of the rear deck are covered by a white crocheted lace doily with scalloped edges; a patched square of tartan-free yellow gingham sewn on the rear quarter with big stitches; a calm plain cream cushion shape with rose piping in the middle of the door and on the rear face",
    "glider": "a FLYING CARPET: every upper surface (bonnet, roof, engine cover, the tops and sides of the four wheel pods) is one magnificent oriental rug in rich crimson, midnight blue, saffron gold and ivory: a large ornate central medallion on the bonnet, a second behind the cockpit, dense arabesque flowers and geometric borders of many bands running round each panel's edge, all perfectly symmetrical, crisp woven detail with a fine knotted-wool texture; saffron-gold braided edging along every rim; the lowest edges of the body, the pod fronts and rear are solid gold and deep crimson with a row of knotted ivory fringe painted along the bottom; the fins midnight blue with gold crescent shapes and small stars",
    "sandstorm": "a VIKING LONGSHIP on wheels: the whole tub built of overlapping horizontal clinker planks in warm honey-brown oak with visible grain and rows of round iron rivets; along the upper flanks a row of big round painted wooden SHIELDS overlapping each other, alternately red-and-cream quartered, blue-and-cream swirled and yellow-and-black segmented, each with an iron boss and rim; a carved and painted border of interlaced knotwork in red and gold along the top edge and across the nose panel; the nose planks curve to the front like a bow, with sea-foam waves in white and turquoise splashing along the lowest edges; the roll cage tubes dark tarred brown bound with cream rope wrapping",
    "freighter": "an armoured CASH-IN-TRANSIT VAN of a bank's security company, completely serious and realistic, heavy and sturdy: the upper two thirds in plain cool light steel grey, the lower third in dark bottle green, divided by one broad straight horizontal band in bottle green edged with thin gold lines that runs level round the whole vehicle; every body panel is thick bolted ARMOUR PLATE with straight welded seams and neat evenly spaced rows of flush round rivets along every edge; on the big side panel a plain rectangular armoured side door outline with two heavy hinges and a recessed lock plate, two small round steel gun ports with covers, and one narrow horizontal dark vision slit; on the rear face heavy vault-like double doors with a vertical centre seam, wide strap hinges at both outer edges and thick frame plates round the thruster; a neat narrow band of red and white diagonal hazard chevrons along the bottom edge of the rear face only; the roof plain light grey plate with a large empty field; bumpers and sills black-green; very light road dust on the lowest edge; large calm plain areas on the side panel, above the windscreen, on the rear and on the roof",
    "inferno": "a ONE-MAN BAND: a marching-band hot rod in deep burgundy lacquer with ivory cream and polished gold: ornate gold braid and frogging loops across the long side panels like a bandsman's uniform jacket with rows of big round gold buttons, wide ivory-and-black PIANO KEYS running the whole length of the lowest edge of the long side panels and across the tail's lower edge, a gold f-hole violin cut-out shape on the cab sides, musical notes, treble clefs and flowing five-line staves in gold sweeping over the rear deck and the front wings, the front frame in red-and-ivory drum-shell diamonds with gold rims, the roof ivory; calm burgundy area in the middle of the tail's rear face",
    "monarch": "COUNT DRACULA'S luxury limousine: gloss black lacquer with deep blood-red and royal purple; long elegant gothic scrollwork in thin silver along the flanks; the tall tail fins are BAT WINGS: purple membrane with black finger bones and scalloped lower edges sweeping forward along the rear quarters; the bonnet has a big stylised bat silhouette with spread wings in blood red, its wing tips reaching the headlights, a blood-red quilted velvet panel with buttons down the middle of the boot and jet housing like a coffin lining, gothic arched window tracery panels along the doors, thick glossy red drips running down from the belt line, the front corners and front bumper in white pointed fangs shapes around the chrome grille, a pale full moon disc on the roof with small bats crossing it",
    "apex": "a half-peeled BANANA as a racing car: the long nose and front half are ripe bright-yellow banana skin with soft ridges running lengthwise, small natural brown freckles and streaks, the very tip of the nose dark brown with a touch of green; around the cockpit the skin ends in big pointed PEEL edges folded back, pale cream-white fibrous inside showing along their edges; behind the cockpit the engine cover, sidepod tops and tail are creamy ivory peeled fruit with fine fibre strings; the front wing and rear wing are yellow peel with cream undersides and a few brown bruises, wing end plates yellow with green-tinted tips; a blank oval fruit-sticker shape in blue with a white rim on each sidepod and on the nose; lowest edges a slightly darker golden yellow",
    "cabbie": "a DISCO on wheels: the upper body and roof covered in hundreds of square MIRROR-BALL tiles in shades of silver, ice blue, pink and violet that reflect party lights, laid in neat curved rows; the doors and lower flanks sweep in three bold 1970s stripes of hot orange, magenta and golden yellow that curl up at the rear wheel into big round flower-power swirls over a deep purple base; the bonnet and boot lid are a glowing DANCE FLOOR: a grid of large squares lit in saturated pink, cyan, yellow, lime and violet with thin dark lines between them; star-burst sparkles; platform-shoe and dancer silhouettes in dark purple on the rear quarters; bumpers deep purple; a calm purple area in the middle of the doors and on the rear face between the lights",
}
# played straight: the same sheet, another brief
STRAIGHT = {"freighter", "hauler"}
PROMPT3S = """The image is a technical sheet of one car body without wheels, seen exactly square-on (orthographic): the left flank (nose to the left) on top, the view from above (nose to the RIGHT) under it, then the front face and the rear face.
You are an experienced vehicle painter and signwriter with excellent, restrained taste. Paint it as {look}.
It must look like a real, believable vehicle of its kind, handsome from 80 metres away and beautifully finished up close. The colours and lines follow the car's own body lines and panels.
Rules: keep the sheet's layout, scale, position and every outline, panel line, window, light, engine, bumper bar and grey background EXACTLY where they are, pixel for pixel; do not add anything that sticks out of the body's outline. Paint ALL painted panels (white, light grey, black and dark blue-grey painted metal); leave glass, lights, engines, jets and chrome alone. The four views are the same car and must agree where they meet. The view from above is symmetrical left to right. FLAT, evenly lit colours like an unlit colour texture: no reflections, no highlights, no cast shadows, no lighting gradients. NO letters, NO numbers, NO words, NO logos, NO badges. Crisp edges."""
PROMPT3 = """The image is a technical sheet of one car body without wheels, seen exactly square-on (orthographic): the left flank (nose to the left) on top, the view from above (nose to the RIGHT) under it, then the front face and the rear face.
You are a top vehicle-wrap artist with a great sense of humour. Design a complete, rich, finished livery on it: {look}.
The joke must be obvious from 80 metres away: large clear shapes and strong colours first, then lovingly crafted detail inside them. The graphics follow the car's own body lines and panels.
Rules: keep the sheet's layout, scale, position and every outline, panel line, window, light, engine, bumper bar and grey background EXACTLY where they are, pixel for pixel; do not add anything that sticks out of the body's outline. Paint ALL painted panels (white, light grey, black and dark blue-grey painted metal); leave glass, lights, engines, jets and chrome alone. The four views are the same car and must agree where they meet. The view from above is symmetrical left to right. FLAT, evenly lit saturated colours like a printed wrap: no reflections, no highlights, no cast shadows, no lighting gradients. NO letters, NO numbers, NO words, NO logos, NO flags. Crisp edges."""
# the fourths; Coco was drawn first (assets/cars/interceptor/coco.webp) and went in as a second picture
LOOK4 = {
    "vortex": "a comedy-heist GETAWAY CAR: a sleek deep petrol-blue gloss supercar with one thin gold coachline, in which a bank's DYE PACK has just exploded: a huge vivid magenta-red dye burst erupts from the engine deck and the door gaps, thick splashes, spray, drips and droplets thrown forward over the rear quarters and doors and thinning out toward the front wings, a big splat over the rear wing and the tail; dozens of cartoon mint-green and cream BANKNOTES (made-up money with a little cog-wheel emblem in an oval, no writing) stuck to the wet dye and fluttering along the flanks, bonnet and deck at all angles; pink dye handprints beside the door handle and on the bonnet edge; three cartoon bullet-hole STICKERS on the rear quarter; a black-and-white striped burglar-jersey band round the sills. Stylish, fast and funny, playful, no weapons, no people; calm petrol-blue area on the rear face centre",
    "brawler": "a BARN-FIND survivor muscle car: original deep plum-purple metallic paint with twin cream bonnet stripes, buried under thirty years of thick pale grey-beige DUST lying on every upper surface (bonnet, roof, boot lid heavily coated), streaked and thinner on the flanks so the plum shows through in vertical drip streaks; hand-wiped arcs on the door and bonnet where a sleeve cleaned it and the deep glossy plum gleams; bird droppings, cobweb wisps in the corners, scattered golden straw stalks, cat paw prints walking over the bonnet, roof and boot; one flat tyre-black scuff; faded cream pinstripe. No rust holes. Calm dusty area on the door and the boot lid for finger-writing added later",
    "hauler": "a clean, handsome late-1970s SPORT TRUCK with a factory STRIPE PACKAGE, played completely straight: gloss warm black body; one bold set of four parallel stripes in cream, golden yellow, burnt orange and deep brick red that starts narrow at the front wing, runs dead straight and level along the whole flank and then kicks up in a crisp angle behind the door and runs on along the top of the cargo bed, getting wider; the same four stripes wrap as a hockey-free V chevron over the bonnet pointing at the nose and as straight bands across the tailgate; sills gloss black with a thin cream coachline. Perfect, simple, no dirt, no pictures, no texture",
    "stomper": "a BEACH PATROL lifeguard truck: cheerful sun-yellow upper body and clean white lower body divided by a wavy crisp sea-blue and aqua wave graphic along the whole flank; bright coral-orange bonnet centre and wheel-arch edges; on the rear deck panels blue-and-white deckchair stripes; small simple decals of palm trees, a sun with rays, gulls and a life ring in coral and white on the rear quarters; light pale sand dusted on the lowest edges and a few wet splash drops; a calm white field on the door and a calm coral field on the rear face",
    "glider": "a living BLUEPRINT: the entire vehicle in deep even drafting-paper blue (#1a4a9c) covered with precise thin white technical line drawing: every panel edge traced in white, a fine pale-blue grid over all surfaces, white dimension lines with arrow heads and tick marks, centre lines in dash-dot, circles with cross hairs, section hatching on the pods, exploded detail drawings of gears, turbines, suspension springs and a cutaway jet engine in white line on the bonnet, pods and rear deck, small empty callout bubbles and blank white-outlined label boxes, one hand-corrected red pencil circle and arrow, a coffee-cup ring stain on the bonnet corner. Elegant, exact, only blue, white, a touch of red pencil",
    "sandstorm": "a FOSSIL DIG on wheels: the tub looks like layered sandstone rock in warm bands of ochre, sand, terracotta and chalk cream with fine cracks and little embedded ammonites, trilobites and fern prints; emerging from the rock along both flanks the complete side view of a DINOSAUR SKELETON in bone white with dark outlines: spine along the top edge, big curved ribs down the middle of the flank, tail bones to the rear, clawed arm at the front; the nose panel shows cracked rock with two more bones crossed; all roll cage tubes painted as long pale BONES with knobbly joint ends; excavation marks: thin white grid strings, small red marker pegs, brushed dust",
    "freighter": "a legendary 1970s airbrushed CUSTOM VAN: deep midnight-purple metallic body fading to teal along the bottom; the big side panel carries one epic, richly painted fantasy MURAL: a white-bearded wizard in a star-covered blue robe on a cliff raising a glowing staff that throws forked lightning into a stormy violet sky with three moons, a howling silver wolf beside him, a castle on far mountains, all in glowing airbrush colours; the mural is framed by a flowing orange-to-pink ribbon border with pinstripes; over the front and rear quarters long swooping 70s stripes in orange, pink and gold; the roof midnight purple with a spray of stars and a big crescent moon; the rear face a ringed planet and stars round the thruster; calm purple areas above the windscreen, on the lower door and at the bottom of the rear face",
    "inferno": "a veteran wartime BOMBER plane as a hot rod: bare polished ALUMINIUM skin panels in slightly different silver tones with hundreds of neat flush rivets and lap seams, a flat olive-green anti-glare panel over the top of the engine bay sides and cab front, faded yellow propeller-warning band round the front, small oil streaks and exhaust soot, a few riveted repair patches; on the long side panel classic hand-painted NOSE ART: a furious cartoon white goose in a brown leather flying helmet and goggles, scarf flying, riding a fat round bomb with a lit fuse, beak open, with an empty yellow ribbon banner under it; beside it a tidy row of tiny black car silhouettes as tally marks; red-and-white checkers on the tail's lower edge; calm bare metal in the middle of the rear face. No national markings",
    "monarch": "the newly-weds' WEDDING CAR, a stately land yacht: pearl white body with soft champagne-gold trim lines; long satin ribbons in blush pink and white running from the nose over the bonnet in a V to the windscreen; generous painted garlands of roses, eucalyptus leaves and baby's breath along the whole belt line and over the tail fins; confetti and rose petals scattered over the bonnet, roof and boot; two white doves holding a ribbon on the rear quarters; delicate lace pattern along the sills; a big heart of roses on the boot lid; lipstick kiss prints on the door edge; calm pearl areas in the middle of the door and on the rear face",
    "apex": "a formula racing car that a proud child built out of CARDBOARD BOXES: all panels are brown corrugated cardboard with visible flute lines at the cut edges, folded flaps and creases, long strips of shiny brown packing tape and blue masking tape over the joins, staples, a few blank shipping-label rectangles and printed arrows and an umbrella symbol; coloured with wax CRAYON and poster paint: wobbly red and yellow flames on the nose and sidepods, a big scribbled blue racing stripe, a wonky sun, a smiling stick-figure driver, stars, a green dinosaur, paint handprints in red and blue on the engine cover; the front and rear wings from a cereal-box-bright yellow painted board with bent corners; silver foil taped round the edges of the intakes; blank white paper circles for racing numbers on the nose, the sidepods and the rear wing end plates",
    "interceptor": "an ITASHA, a glossy Japanese anime show car, professionally wrapped. The SECOND image is the character sheet of the original character on it: COMET COCO, an original anime character, a cheerful pit-stop racing idol in her early twenties: short fluffy apricot-orange bob hair with lavender tips and one long side lock shaped like a comet tail, big sparkling violet eyes with star highlights, white star-framed racing goggles pushed up on her head, a fully closed white long-sleeved racing suit with high collar, hot-pink and aqua panels, small gold star zip pull, pink gloves, a short layered pink-and-white pit-crew skirt over full-length white racing trousers, white knee-high racing boots with aqua soles, a tiny round fluffy blue comet-shaped mascot creature with a glowing tail floating at her shoulder. LEFT FLANK: Coco very large, dynamic half-length to knee-length action pose, winking and pointing forward toward the nose, her face and upper body filling the DOOR completely (face clear of the door handle and never cut by a wheel arch or by the lower window edge), her hair and skirt streaming back over the rear quarter panel, the mascot flying over the front wing with a long rainbow star trail. VIEW FROM ABOVE: on the bonnet one very large front-facing portrait of Coco's smiling face and shoulders, her head toward the windscreen and chin toward the nose, drawn once in the middle; on the boot lid the mascot with sparkles; the roof plain with a sweep of stars. Background artwork: clean pearl white melting into candy pink and aqua with big translucent stars, diagonal speed lines, halftone dots, sparkles and a flowing comet ribbon that runs along the whole flank. Beautiful modern anime cel shading, crisp ink lines, perfect face anatomy, elegant composition, lower sills in deep violet. Leave a calm violet-to-pink ribbon area low on the flank under the door and calm areas on the rear face between the lights for lettering added later",
    "cabbie": "a hilariously overdone, affectionate parody of a TUNED STREET RACER made at home from a boring family saloon: blinding candy LIME GREEN metallic body; one front wing (left flank) in flat grey primer that never got painted and one rear door in unpainted mismatched dark red; huge swooping TRIBAL vinyl in deep violet with a silver edge running from the front wheel along both doors and curling up over the rear quarter; airbrushed hot orange and yellow flames licking back from the nose over the front of the bonnet and behind the front wheel; the rest of the bonnet and the boot lid in obviously fake carbon-fibre sticker weave with a few air bubbles and one peeling corner; two violet racing stripes over the roof; big fake vent stickers drawn behind the front wheel; the lowest band of the flanks and both bumpers in violet with a bright neon-magenta glowing line along the very bottom edge as if a neon tube lit it; front wing area low behind the front wheel, the rear quarter below the window and the rear face between the lights calm lime for stickers added later",
    "pip": "the rusty, neglected little hatchback of a harmless neighbourhood ECCENTRIC: originally pale butter-yellow paint, now sun-faded, chalky and patchy, clear coat peeling; big orange-brown RUST blooms eating the wheel arches, sills, bonnet front edge, door bottoms and tailgate corners, some with ragged rust holes; grey and brick-red primer patches; the DOOR of the left flank from another car, faded turquoise; a front wing in flat brown; dents drawn as creased paint; long strips of silver duct tape crossing panel seams and holding the bumper; hand-rolled patches of white and baby-blue house paint with visible roller edges, runs and drips on the door, the rear quarter, the bonnet and the roof (these are left as empty background for hand-painted writing added later); a few torn paper-sticker remnants and glue rectangles; grime along the bottom. NO stickers with pictures, NO writing",
}
PROMPT4 = """The {first}image is a technical sheet of one car body without wheels, seen exactly square-on (orthographic): the left flank (nose to the left) on top, the view from above (nose to the RIGHT) under it, then the front face and the rear face.
You are a world-class vehicle-wrap artist. Design a complete, rich, finished livery on it: {look}.
Rules: keep the sheet's layout, scale, position and every outline, panel line, window, light, engine, bumper bar and grey background EXACTLY where they are, pixel for pixel; do not add anything that sticks out of the body's outline. Paint ALL painted panels (white, light grey, black and dark blue-grey painted metal); leave glass, lights, engines, jets and chrome alone. The four views are the same car and must agree where they meet. FLAT, evenly lit colours like a printed wrap: no reflections, no cast shadows, no lighting gradients. NO letters, NO numbers, NO words, NO logos, NO flags. Crisp edges."""
PROMPT = """The FIRST image is a technical sheet of one car body without wheels, seen exactly square-on (orthographic): the left flank (nose to the left) on top, the view from above (nose to the right) under it, then the front face and the rear face. The SECOND image is the approved paint design on the same car, front and rear three-quarter views.
Repaint the first image with that design: {look}. Match the second image's colours, graphics and character as closely as possible and put every graphic on the same panel of the body.
Rules: keep the sheet's layout, scale, position and every outline, panel line, window, light, engine and grey background EXACTLY where they are, pixel for pixel. Only change the painted panels (white, light grey and dark blue-grey painted metal). The four views must agree where they meet. The top view is symmetrical left to right. FLAT, evenly lit paint colours: no reflections, no highlights, no shadows, no gradients from lighting. NO letters, NO numbers, NO words, NO logos, NO stickers and NO badges anywhere: leave those places as plain paint. Crisp vinyl-cut edges."""


def car(skin):
    return skin.rstrip("234")


def plan(cid):
    mn, mx = BOX[car(cid)]
    L, W, H = mx[2] - mn[2], mx[0] - mn[0], mx[1] - mn[1]
    at = {"left": (GAP, GAP), "top": (GAP, H + 2 * GAP), "front": (GAP, H + W + 3 * GAP), "rear": (2 * GAP + W, H + W + 3 * GAP)}
    size = {"left": (L, H), "top": (L, W), "front": (W, H), "rear": (W, H)}
    side = max(L + 2 * GAP, 2 * W + 3 * GAP, 2 * H + W + 4 * GAP)
    return at, size, side


def render(cid, v, zones=False):
    # (the thirds were painted after two bodies lost their roof bars: tools/blender/car_unbar.py)
    n = cid[-1]
    d = ORTHO + n if n in "34" and os.path.exists(f"{ORTHO}{n}/{car(cid)}-{v}.png") else ORTHO
    return Image.open(f"{d}/{car(cid)}-{v}{'-zones' if zones else ''}.png").convert("RGB")


def refs(cid):
    at, size, side = plan(cid)
    k = 2048 / side
    im = Image.new("RGB", (2048, 2048), "#5a6470")
    for v, (x, y) in at.items():
        w, h = size[v]
        im.paste(render(cid, v).resize((round(w * k), round(h * k)), Image.Resampling.LANCZOS), (round(x * k), round(y * k)))
    if cid[-1] in "234":
        # (the models' texture keeps traces of its green mock-up: grey, or they come back as paint)
        n = np.asarray(im).astype(np.int16)
        g = np.clip((n[..., 1] - np.maximum(n[..., 0], n[..., 2]) - 3) / 6, 0, 1)[..., None]
        im = Image.fromarray((n * (1 - g) + n[..., 1:2] * g).astype(np.uint8))
    os.makedirs(GEN, exist_ok=True)
    im.save(f"{GEN}/{cid}-ref.png")


def prompt(cid):
    if cid.endswith("4"):
        look = LOOK4[car(cid)]
        return open(f"{GEN}/{cid}.txt", "w").write(PROMPT4.format(first="FIRST " if "SECOND image" in look else "", look=look))
    open(f"{GEN}/{cid}.txt", "w").write((PROMPT3S if car(cid) in STRAIGHT else PROMPT3).format(look=LOOK3[car(cid)]) if cid.endswith("3") else PROMPT2.format(look=LOOK2[car(cid)]) if cid.endswith("2") else PROMPT.format(look=LOOK[cid]))


# ── build ──

SS = 2  # graphics are drawn at twice the size
FONTS = os.path.join(ROOT, "assets/fonts")
# repainted without the render's light (nothing to take out)
UNLIT = {"interceptor", "pip", "vortex2", "brawler2", "freighter2", "monarch2", "hauler2", "cabbie2", "stomper2", "pip2", "glider2", "apex2"}
UNLIT |= {f"{c}3" for c in LOOK3} | {f"{c}4" for c in LOOK4}


def lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def srgb(a):
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - 0.055)


def fill(rgb, w):
    """Every texel without weight from its nearest weighted neighbours, coarse to fine."""
    h, wd = w.shape
    if min(h, wd) <= 2 or (w > 0.5).all():
        m = (rgb * w[..., None]).sum((0, 1)) / max(w.sum(), 1e-6)
        return np.where(w[..., None] > 0.02, rgb, m)
    H, W2 = (h + 1) // 2 * 2, (wd + 1) // 2 * 2
    p = np.pad(rgb * w[..., None], ((0, H - h), (0, W2 - wd), (0, 0)))
    q = np.pad(w, ((0, H - h), (0, W2 - wd)))
    acc = p.reshape(H // 2, 2, W2 // 2, 2, -1).sum((1, 3))
    cnt = q.reshape(H // 2, 2, W2 // 2, 2).sum((1, 3))
    small = np.where(cnt[..., None] > 1e-4, acc / np.maximum(cnt[..., None], 1e-4), 0)
    u = np.pad(fill(small, (cnt > 0.02).astype(np.float32)), ((1, 1), (1, 1), (0, 0)), mode="edge")
    # (bilinear: each quarter of a texel leans to its own neighbours)
    n = lambda dy, dx: u[1 + dy : u.shape[0] - 1 + dy, 1 + dx : u.shape[1] - 1 + dx]
    up = np.empty((H, W2, rgb.shape[2]), np.float32)
    for j, dy in ((0, -1), (1, 1)):
        for i, dx in ((0, -1), (1, 1)):
            up[j::2, i::2] = (9 * n(0, 0) + 3 * n(dy, 0) + 3 * n(0, dx) + n(dy, dx)) / 16
    up = up[:h, :wd]
    k = np.clip(w, 0, 1)[..., None]
    return rgb * k + up * (1 - k)


def shift_of(a, b):
    """How far picture b sits from picture a (whole px, up to 12), by their edges."""
    def edges(x):
        g = np.asarray(x.convert("L"), np.float32)
        gy, gx = np.gradient(g)
        return np.minimum(np.hypot(gx, gy), 30)
    fa, fb = np.fft.rfft2(edges(a)), np.fft.rfft2(edges(b))
    c = np.fft.irfft2(fb * np.conj(fa), a.size[::-1])
    best, at = -1e18, (0, 0)
    for dy in range(-12, 13):
        for dx in range(-12, 13):
            if c[dy, dx] > best:
                best, at = c[dy, dx], (dx, dy)
    return at


# roof light bars that were on the bodies when these were painted (tools/blender/car_unbar.py): z from, to, half x; the
# paint runs on over them
BARRED = {"interceptor": (-0.72, -0.2, 0.7), "hauler": (0.07, 0.34, 0.7)}


def mn_z(cid):
    return BOX[car(cid)][0][2]


def mended(c, front, rows=None):
    """The other side of the bolt-on bandit's car: no primer wing (columns `front`), no odd door."""
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    door = (r > 0.03) & (r < 0.3) & (r > 3.2 * g) & (r > 2.5 * b)
    grey = (np.abs(r - g) < 0.05) & (np.abs(g - b) < 0.05) & (g > 0.07) & (g < 0.42) & front[None, :]
    if rows is not None:  # (the bonnet's stick-on weave is grey too, and stays)
        grey &= rows[:, None]
    m = Image.fromarray(((door | grey) * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MaxFilter(3))
    k = np.asarray(m.filter(ImageFilter.BoxBlur(0.7)), np.float32)[..., None] / 255
    return c * (1 - k) + k * np.array([0.30, 0.66, 0.01], np.float32)


def view_art(cid, v, px):
    """One view's paint at px a metre: aligned, light taken out, everything that is no painted panel filled in."""
    at, size, side = plan(cid)
    gen = GENS(cid)
    k = gen.width / side
    (x, y), (w, h) = at[v], size[v]
    dst = (round(w * px), round(h * px))
    lit = render(cid, v).resize(dst, Image.Resampling.LANCZOS)
    crop = lambda ox, oy: gen.transform(dst, Image.Transform.AFFINE, (w * k / dst[0], 0, x * k + ox * w * k / dst[0], 0, h * k / dst[1], y * k + oy * h * k / dst[1]), Image.Resampling.BICUBIC)
    dx, dy = shift_of(lit, crop(0, 0))
    art = np.asarray(crop(dx, dy), np.float32) / 255
    z = render(cid, v, True).resize(dst, Image.Resampling.BILINEAR)
    za = np.asarray(z, np.float32)
    paint = ((za.max(2) - za.min(2)) > 90).astype(np.uint8) * 255
    hard = Image.fromarray(paint)
    inner = hard.filter(ImageFilter.MinFilter(5))
    wt = np.asarray(inner, np.float32) / 255
    if v == "top" and car(cid) in BARRED and cid[-1] not in "34":
        a, b, x = BARRED[car(cid)]
        z = mn_z(cid) + np.arange(dst[0]) / px
        off = np.abs(np.arange(dst[1]) / px - h / 2) < x
        wt = wt * ~(((z > a) & (z < b))[None, :] & off[:, None])
    c = lin(art)
    if cid in ("vortex4", "interceptor4") and v == "top":  # black painted on past the glass: its neighbours run on instead
        z = mn_z(cid) + np.arange(dst[0]) / px
        lo, hi = (0.3, 1.25) if cid == "vortex4" else (-1.75, -0.8)
        solid = Image.fromarray(((c.max(2) < 0.04) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(9)).filter(ImageFilter.MaxFilter(27))
        wt = wt * ~((np.asarray(solid) > 0) & ((z > lo) & (z < hi))[None, :])
    if cid == "vortex4":
        c = c * 1.7
    if cid == "cabbie4":  # its green to lime
        k = np.clip((c[..., 1] - np.maximum(c[..., 0], c[..., 2])) * 5, 0, 1)[..., None]
        c = c * (1 - k) + k * c[..., 1:2] * np.array([0.72, 1.55, 0.02], np.float32)
        if v == "top":
            c = np.where((np.arange(dst[1]) / px > size["top"][1] / 2)[:, None, None], mended(c, (mn_z(cid) + np.arange(dst[0]) / px) > 0.55, np.abs(np.arange(dst[1]) / px - size["top"][1] / 2) > 0.76), c)
    if cid not in UNLIT:
        # the light: the white panels (zones 1 and 2) of the render it was painted on, smoothed
        blue = (za[..., 2] > 90) & (za[..., 0] < 90)
        ref = lin(np.asarray(lit, np.float32) / 255).max(2)
        white = wt * (~blue)
        white = np.asarray(Image.fromarray((white * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)), np.float32) / 255
        sh = fill(ref[..., None], white)[..., 0]
        sh = np.asarray(Image.fromarray((np.clip(sh, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(px * 0.03)), np.float32) / 255
        c = c * np.clip(0.8 / np.maximum(sh, 0.05), 0.85, 2.6)[..., None]
    if cid == "hauler3":  # (soft colours go grey in the arenas' cool light)
        g = c.mean(2, keepdims=True)
        c = np.clip(g + (c - g) * 1.7, 0, 1) * 1.3
    if cid == "monarch2" and v in ("top", "left", "front"):  # the bonnet's middle came out black: its mustard runs on
        X, Y = np.meshgrid(np.arange(dst[0]) / px, np.arange(dst[1]) / px)
        lo, hi = BOX["monarch"]
        if v == "top":
            box = (lo[2] + X > 0.45) & (lo[2] + X < 2.62) & (np.abs(Y - h / 2) < 0.42)
        elif v == "left":
            box = (hi[2] - X > 0.45) & (hi[2] - X < 2.62) & (hi[1] - Y > -0.13)
        else:
            box = (np.abs(X - w / 2) < 0.42) & (hi[1] - Y > -0.10) & (hi[1] - Y < 0.06)
        dark = Image.fromarray(((box & (c.max(2) < 0.09)) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.BoxBlur(1))
        k = np.asarray(dark, np.float32)[..., None] / 255
        c = c * (1 - k) + k * lin(np.array([0.86, 0.63, 0.17], np.float32))
    if cid == "hauler2":  # its reds to full strength
        red = np.clip((c[..., 0] - np.maximum(c[..., 1], c[..., 2])) * 4, 0, 1)[..., None]
        c = c * (1 - red) + red * np.stack([np.clip(c[..., 0] * 1.35, 0, 0.86), c[..., 1] * 0.2, c[..., 2] * 0.3], -1)
    if cid == "pip2" and v == "top":  # the crumbs along the roof's lanes go
        lone = (c[..., 0] > 0.35) & (c[..., 2] > 0.1) & (c[..., 1] < 0.45)
        n = round(px * 0.035)
        solid = Image.fromarray((lone * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.BoxBlur(n))
        z = mn_z(cid) + np.arange(dst[0]) / px
        roof = ((z > -1.35) & (z < 0.1))[None, :]
        x = np.abs(np.arange(dst[1]) / px - h / 2)[:, None] < 0.68
        dots = lone & (np.asarray(solid) < 255 * 0.3) & roof & x
        grow = np.asarray(Image.fromarray((dots * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
        c = np.where(grow[..., None], np.array([0.03, 0.012, 0.12], np.float32), c)
    if cid == "inferno2":
        c = c * 1.5
    print(f"  {v}: moved {dx},{dy}")
    return Image.fromarray((np.clip(srgb(fill(c, wt)), 0, 1) * 255).astype(np.uint8))


_gen = {}


def GENS(cid):
    if cid not in _gen:
        raw, kept = f"{GEN}/{cid}.png", f"{ROOT}/assets/cars/{car(cid)}/special{cid[len(car(cid)):]}.webp"
        if os.path.exists(raw):
            im = Image.open(raw).convert("RGB")
            im.resize((3072, 3072), Image.Resampling.LANCZOS).save(kept, quality=90)
        _gen[cid] = Image.open(kept).convert("RGB")
    return _gen[cid]


def font(px, weight=900, name="BigShouldersDisplay.woff2"):
    f = ImageFont.truetype(os.path.join(FONTS, name), max(4, round(px)))
    if name.startswith("Big"):
        f.set_variation_by_axes([weight])
    return f


class Art:
    """Upright graphics on a view: positions in the car's metres (side: z, y; top: z, x; front / rear: x, y)."""

    def __init__(self, cid, sheet, at, px):
        self.cid, self.im, self.at, self.px = cid, sheet, at, px
        self.mn, self.mx = BOX[car(cid)]

    def put(self, v, a, b, tile, turn=0):
        mn, mx, px = self.mn, self.mx, self.px
        x = {"left": mx[2] - a, "right": a - mn[2], "top": a - mn[2], "front": a - mn[0], "rear": mx[0] - a}[v]
        y = mx[0] - b if v == "top" else mx[1] - b
        if v == "top":
            turn += -90  # read from behind the car: up is the nose
        if turn:
            tile = tile.rotate(turn, Image.Resampling.BICUBIC, expand=True)
        t = tile.resize((max(1, tile.width // SS), max(1, tile.height // SS)), Image.Resampling.LANCZOS)
        ox, oy = self.at[v]
        self.im.alpha_composite(t, (round((ox + x) * px - t.width / 2), round((oy + y) * px - t.height / 2)))

    def sides(self, z, y, tile, turn=0):
        self.put("left", z, y, tile, turn)
        self.put("right", z, y, tile, -turn)

    def nose(self, tile):
        """A word on the Freighter's sloped nose. The slope takes its paint from the top view where it leans back most and
        from the front view elsewhere, so the word goes on both, at the same place on the metal."""
        fit = lambda k: tile.resize((tile.width, max(1, round(tile.height * k))), Image.Resampling.LANCZOS)
        self.put("front", 0, -0.063, fit(0.68))
        self.put("top", 2.277, 0, fit(0.73), 180)

    def m(self, metres):
        return metres * self.px * SS

    def word(self, s, h, fill, wide=None, slant=0.0, stroke=None, line=0.12, weight=900, name="BigShouldersDisplay.woff2", squash=None):
        """A word h metres tall (capitals), at most `wide` metres."""
        px = self.m(h) / (0.7 if name.startswith("Lob") else 0.73)
        f = font(px, weight, name)
        sw = round(self.m(h) * line) if stroke else 0
        x0, y0, x1, y1 = f.getbbox(s, stroke_width=sw)
        t = Image.new("RGBA", (x1 - x0 + 8, y1 - y0 + 8))
        ImageDraw.Draw(t).text((4 - x0, 4 - y0), s, font=f, fill=fill, stroke_width=sw, stroke_fill=stroke)
        if slant:
            e = round(t.height * slant)
            t = t.transform((t.width + e, t.height), Image.Transform.AFFINE, (1, slant, -e, 0, 1, 0), Image.Resampling.BICUBIC)
        if wide and t.width > self.m(wide):
            t = t.resize((round(self.m(wide)), t.height), Image.Resampling.LANCZOS)
        return t

    def tile(self, w, h):
        t = Image.new("RGBA", (round(self.m(w)), round(self.m(h))))
        return t, ImageDraw.Draw(t)

    def board(self, s, w, h, bg="#f4f4f0", ink="#101012", edge=None, k=0.72):
        t, d = self.tile(w, h)
        d.rounded_rectangle((0, 0, t.width - 1, t.height - 1), radius=self.m(min(w, h) * 0.1), fill=bg, outline=edge, width=round(self.m(0.012)))
        n = self.word(s, h * k, ink, wide=w * 0.86)
        t.alpha_composite(n, ((t.width - n.width) // 2, (t.height - n.height) // 2))
        return t


def medic(a, d):
    """Our own medical mark: a blue shield with a white cross, a heartbeat running through it."""
    t, g = a.tile(d, d)
    s = t.width
    P = lambda *p: [(x * s, y * s) for x, y in p]
    g.polygon(P((0.08, 0.06), (0.92, 0.06), (0.92, 0.58), (0.5, 0.98), (0.08, 0.58)), fill="#0f4fc4")
    g.rectangle((0.38 * s, 0.14 * s, 0.62 * s, 0.76 * s), fill="white")
    g.rectangle((0.19 * s, 0.33 * s, 0.81 * s, 0.57 * s), fill="white")
    g.line(P((0.08, 0.45), (0.34, 0.45), (0.43, 0.26), (0.55, 0.64), (0.63, 0.45), (0.92, 0.45)), fill="#0f4fc4", width=round(0.055 * s), joint="curve")
    return t


def badge(a, d):
    """The patrol badge: a gold star on a shield."""
    t, g = a.tile(d, d * 1.15)
    s = t.width
    P = lambda *p: [(x * s, y * s) for x, y in p]
    g.polygon(P((0.5, 0), (0.95, 0.16), (0.9, 0.75), (0.5, 1.12), (0.1, 0.75), (0.05, 0.16)), fill="#d9a520")
    g.polygon(P((0.5, 0.09), (0.86, 0.22), (0.82, 0.71), (0.5, 1.0), (0.18, 0.71), (0.14, 0.22)), fill="#14161c")
    star = [(0.5 + (0.3 if i % 2 == 0 else 0.12) * np.sin(i * np.pi / 5), 0.52 - (0.3 if i % 2 == 0 else 0.12) * np.cos(i * np.pi / 5)) for i in range(10)]
    g.polygon(P(*star), fill="#f0c040")
    return t


def slice_badge(a, d):
    t, g = a.tile(d, d)
    s = t.width
    e = lambda r, c: g.ellipse(((0.5 - r) * s, (0.5 - r) * s, (0.5 + r) * s, (0.5 + r) * s), fill=c)
    e(0.5, "#f6ecd2"), e(0.475, "#1d7a35"), e(0.43, "#f6ecd2")
    P = lambda *p: [(x * s, y * s) for x, y in p]
    g.polygon(P((0.5, 0.86), (0.23, 0.2), (0.77, 0.2)), fill="#f3b73a")
    g.rounded_rectangle((0.2 * s, 0.13 * s, 0.8 * s, 0.24 * s), radius=0.05 * s, fill="#b8692a")
    for x, y, r in ((0.41, 0.32, 0.055), (0.58, 0.34, 0.055), (0.5, 0.72, 0.045)):
        g.ellipse(((x - r) * s, (y - r) * s, (x + r) * s, (y + r) * s), fill="#c22a1c")
    g.rounded_rectangle((0.0, 0.42 * s, s - 1, 0.64 * s), radius=0.03 * s, fill="#c9211a", outline="#f6ecd2", width=round(0.012 * s))
    n = a.word("BIG SLICE", d * 0.145, "#fff6df", wide=d * 0.9)
    t.alpha_composite(n, ((t.width - n.width) // 2, round(0.53 * s - n.height / 2)))
    return t


def eight(a, d):
    t, g = a.tile(d, d)
    s = t.width
    g.ellipse((0, 0, s - 1, s - 1), fill="#f4efe0")
    g.ellipse((0.035 * s, 0.035 * s, 0.965 * s, 0.965 * s), fill="#0c0c0e")
    g.ellipse((0.2 * s, 0.2 * s, 0.8 * s, 0.8 * s), fill="#f4efe0")
    n = a.word("8", d * 0.42, "#0c0c0e")
    t.alpha_composite(n, ((s - n.width) // 2, (s - n.height) // 2))
    return t


def stickers(a, rows, w, h):
    """A patch of sponsor decals (brands.md)."""
    t, _ = a.tile(w, h)
    cw, ch = w / len(rows[0]), h / len(rows)
    for j, r in enumerate(rows):
        for i, (s, bg, ink) in enumerate(r):
            b = a.board(s, cw * 0.93, ch * 0.84, bg, ink, k=0.62)
            t.alpha_composite(b, (round(a.m(cw * (i + 0.035))), round(a.m(ch * (j + 0.08)))))
    return t


def dress(cid, a):
    W = "#f6f6f2"
    if cid == "freighter":
        green = "#0b4d2c"
        a.sides(-0.42, 0.45, a.word("AMBULANCE", 0.3, green, wide=1.5))
        a.sides(-1.5, 0.45, medic(a, 0.4))
        t = a.word("AMBULANCE", 0.11, green, wide=0.9)
        a.nose(t.transpose(Image.Transpose.FLIP_LEFT_RIGHT))  # reads right in a mirror
    elif cid == "interceptor":
        a.sides(0.06, -0.29, a.word("POLICE", 0.23, "#0c0d10", wide=0.9, slant=0.12))
        a.sides(0.82, -0.31, badge(a, 0.17))
        a.put("top", -1.66, 0, a.word("49", 0.27, W, slant=0.12))
        a.put("rear", 0, -0.2, a.word("POLICE", 0.1, W, slant=0.12))
    elif cid == "cabbie":
        a.sides(0.02, -0.405, a.word("TAXI", 0.18, "#101012"))
        a.put("rear", 0, -0.33, a.word("2049", 0.075, "#101012"))
        a.put("rear", 0, -0.17, a.word("TAXI", 0.17, "#101012"))
    elif cid == "hauler":
        a.sides(-0.04, -0.27, a.word("WRECK & ROLL", 0.17, W, wide=1.16, slant=0.06))
    elif cid == "pip":
        a.sides(0.05, -0.25, slice_badge(a, 0.5))
        a.put("rear", 0, -0.24, a.word("BIG SLICE", 0.14, "#fff6df", wide=0.8))
    elif cid == "stomper":
        g = a.word("GATORJAW", 0.17, "#e8f08a", slant=0.18, stroke="#0d1a08", wide=1.0, line=0.16)
        a.put("rear", 0, 0.03, g)
    elif cid == "sandstorm":
        a.sides(0.22, -0.42, a.board("7", 0.27, 0.32))
        a.put("top", 1.28, 0, a.board("7", 0.36, 0.4))
        a.sides(-0.74, -0.215, a.word("ZEPHYR OIL", 0.055, W, wide=0.34))
    elif cid == "monarch":
        a.sides(-2.17, 0.17, a.word("Moonlite", 0.145, "#ecc46a", name="Lobster.ttf", wide=0.56), 0)
    elif cid == "vortex":
        a.sides(0.08, -0.43, a.board("88", 0.32, 0.21))
        a.put("top", 1.9, 0, a.board("88", 0.42, 0.24))
        a.sides(-0.35, -0.5, a.word("ZAPRA", 0.13, W, slant=0.16, stroke="#2a0f52", line=0.2))
        a.put("rear", 0, -0.452, a.word("ZAPRA", 0.075, W, slant=0.16))
    elif cid == "brawler":
        o, k = "#f2641a", "#14202c"
        n = lambda h: a.word("49", h, o, slant=0.16, stroke=W, line=0.13)
        a.sides(-0.33, -0.34, n(0.38))
        a.put("top", -1.96, 0, n(0.46))
        a.put("top", 1.92, 0, a.word("THUNDERPIPE", 0.2, o, slant=0.12, stroke=W, line=0.18, wide=1.3))
        a.sides(-2.2, -0.27, a.word("THUNDERPIPE", 0.09, W, slant=0.12, stroke=k, line=0.2, wide=0.44))
        a.put("rear", 0, -0.42, a.word("THUNDERPIPE", 0.09, W, slant=0.12))
        a.sides(0.68, -0.228, stickers(a, [
            [("HYPERGRIP", "#111", "#a6e22e"), ("VULCORE", "#c8161d", "#fff")],
            [("SPARKWELL", "#f28a1a", "#10306a"), ("NITRA", "#0f6b34", "#f0c040")],
        ], 0.52, 0.13))
    elif cid == "inferno":
        a.sides(-0.68, -0.42, eight(a, 0.24))
        a.put("rear", 0, -0.32, eight(a, 0.26))
    elif cid == "glider":
        n = "#16244e"
        a.sides(-1.32, -0.25, a.word("AEROVANCE", 0.075, n, wide=0.8))
        a.sides(1.45, -0.25, a.word("AEROVANCE", 0.075, n, wide=0.8))
        a.put("top", 1.35, 0, a.word("OV-49", 0.2, n))
    elif cid == "apex":
        f = lambda s, h, w: a.word(s, h, W, slant=0.2, wide=w)
        a.sides(-0.09, -0.55, f("FULL SEND", 0.14, 0.7))
        a.put("top", -2.2, 0, f("FULL SEND", 0.24, 1.1))
        for x, s in ((-0.53, "FULL"), (0.53, "SEND")):
            a.put("top", 2.22, x, f(s, 0.14, 0.42), 180)
        a.put("top", 1.45, 0, a.word("1", 0.24, W, slant=0.12))


def build(cid):
    print(cid)
    mn, mx = BOX[car(cid)]
    L, W, H = mx[2] - mn[2], mx[0] - mn[0], mx[1] - mn[1]
    w, h = L + W + 3 * PAD, 2 * H + W + 4 * PAD
    at = {"left": (PAD, PAD), "right": (PAD, H + 2 * PAD), "top": (PAD, 2 * H + 3 * PAD), "front": (L + 2 * PAD, PAD), "rear": (L + 2 * PAD, H + 2 * PAD)}
    wide = WIDE.get(cid, WIDTH)
    px = wide / w
    im = Image.new("RGBA", (wide, round(h * px)), "#808080")
    arts = {v: view_art(cid, v, px) for v in ("left", "top", "front", "rear")}
    arts["right"] = arts["left"].transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if cid == "cabbie4":
        q = lin(np.asarray(arts["right"], np.float32) / 255)
        arts["right"] = Image.fromarray((np.clip(srgb(mended(q, mn[2] + np.arange(q.shape[1]) / px > 0.9)), 0, 1) * 255).astype(np.uint8))
    e = round(PAD / 2 * px)
    for v, t in arts.items():
        x, y = round(at[v][0] * px), round(at[v][1] * px)
        # (the edge texels run on into the gutter)
        n = np.pad(np.asarray(t), ((e, e), (e, e), (0, 0)), mode="edge")
        im.paste(Image.fromarray(n), (x - e, y - e))
    words = Art(cid, im, at, px)
    if cid[-1] == "4":
        import specials4

        specials4.dress(cid, words)
    elif cid[-1] in "23":
        import specials2

        specials2.dress(cid, words)
    else:
        dress(cid, words)
    os.makedirs(OUT, exist_ok=True)
    f = f"{OUT}/{cid}.webp"
    im.convert("RGB").save(f, quality=86, method=6)
    print(f"  {f} {im.size} {os.path.getsize(f) // 1024} kB")


if __name__ == "__main__":
    what, ids = sys.argv[1], sys.argv[2:] or [f"{c}{n}" for n in ("", 2, 3, 4) for c in LOOK]
    for c in ids:
        {"refs": refs, "prompt": prompt, "build": build}[what](c)
