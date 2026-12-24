# textures3: the find list, in play

What every part and set piece wore before round two and wears now, biggest first (m² of drawn surface; pieces drawn
from a generated model's own atlas are not listed). `k_*` = purpose-made in round two (data/kittex.json). Regenerate the
current state with `tools/surfaces.ts [arena] [--left]`.

## stadium (54)

| part               | m²    | was                      | now                      |
| ------------------ | ----- | ------------------------ | ------------------------ |
| plain wall side    | 17207 | wall                     | wall + k_wallb + k_wallc |
| coping under       | 3269  | shared/concrete          | k_coping                 |
| coping top         | 3248  | shared/concrete          | k_coping                 |
| plain wall under   | 2901  | wall                     | wall + k_wallb + k_wallc |
| slab under         | 1768  | shared/concrete          | k_soffit                 |
| ramp side          | 1623  | shared/concrete          | k_cheek                  |
| cove top           | 905   | shared/concrete          | k_cove                   |
| plain trim top     | 871   | shared/concrete          | k_cove                   |
| plain trim under   | 697   | shared/concrete          | k_soffit                 |
| plain struct under | 697   | shared/concrete          | k_soffit                 |
| rib side           | 641   | shared/concrete          | k_leg                    |
| cove side          | 607   | shared/concrete          | k_cove                   |
| coping side        | 469   | shared/concrete          | k_coping                 |
| lip side           | 457   | shared/concrete          | k_fascia                 |
| edge side          | 425   | shared/concrete          | k_fascia                 |
| slab side          | 413   | shared/concrete          | k_fascia                 |
| truss side         | 375   | shared/steel             | k_coping                 |
| leg side           | 375   | shared/concrete          | k_leg                    |
| pier side          | 357   | shared/concrete          | k_leg                    |
| plain prop side    | 262   | steel (tinted)           | k_ring                   |
| railing side       | 245   | shared/steel             | k_rail                   |
| beam side          | 237   | shared/concrete          | k_fascia                 |
| truss under        | 189   | shared/steel             | k_coping                 |
| truss top          | 189   | shared/steel             | k_coping                 |
| fascia side        | 177   | shared/concrete          | k_fascia                 |
| lip top            | 170   | shared/concrete          | k_fascia                 |
| plain struct side  | 145   | shared/concrete          | k_leg                    |
| beam top           | 134   | shared/concrete          | k_fascia                 |
| beam under         | 134   | shared/concrete          | k_fascia                 |
| plinth top         | 120   | shared/concrete          | shared/k_pedestal        |
| railing top        | 107   | shared/steel             | k_rail                   |
| railing under      | 106   | shared/steel             | k_rail                   |
| lip under          | 97    | shared/concrete          | k_fascia                 |
| padframe top       | 86    | shared/concrete          | shared/k_frame           |
| ramp under         | 81    | shared/concrete          | k_cheek                  |
| edge top           | 75    | shared/concrete          | k_fascia                 |
| boost ramp side    | 71    | steel (tinted)           | shared/k_frame           |
| plain trim side    | 69    | shared/concrete          | k_cove                   |
| leg top            | 62    | shared/concrete          | k_leg                    |
| plain prop under   | 53    | steel (tinted)           | k_ring                   |
| plain prop top     | 53    | steel (tinted)           | k_ring                   |
| edge under         | 53    | shared/concrete          | k_fascia                 |
| plain struct top   | 51    | shared/concrete          | k_leg                    |
| fascia top         | 48    | shared/concrete          | k_fascia                 |
| fascia under       | 45    | shared/concrete          | k_fascia                 |
| foot top           | 43    | shared/concrete          | k_cove                   |
| foot side          | 29    | shared/concrete          | k_cove                   |
| boost ramp side    | 24    | shared/concrete (tinted) | shared/k_paint           |
| rib top            | 24    | shared/concrete          | k_leg                    |
| rib under          | 24    | shared/concrete          | k_leg                    |
| pier top           | 16    | shared/concrete          | k_leg                    |
| leg under          | 16    | shared/concrete          | k_leg                    |
| plinth side        | 10    | shared/concrete          | shared/k_pedestal        |
| boost ramp top     | 9     | shared/concrete (tinted) | shared/k_paint           |

## melee (67)

| part              | m²   | was                        | now                       |
| ----------------- | ---- | -------------------------- | ------------------------- |
| slab under        | 8256 | rivet                      | k_soffit                  |
| plain brick top   | 3338 | shared/concrete            | shared/k_walltop          |
| coping under      | 3222 | shared/steel (tinted)      | k_coping                  |
| coping top        | 3201 | shared/steel (tinted)      | k_coping                  |
| plain wall side   | 2920 | rivet                      | rivet + k_wallb + k_wallc |
| rib side          | 2091 | rivet                      | k_column                  |
| leg side          | 1887 | rivet                      | k_column                  |
| plain rail under  | 1290 | shared/steel               | k_crane                   |
| slab side         | 1270 | rivet                      | k_fascia                  |
| plain rail side   | 1255 | shared/steel               | k_crane                   |
| plain rail top    | 1200 | shared/steel               | k_crane                   |
| beam side         | 1005 | rivet                      | k_column                  |
| cove top          | 760  | shared/steel (tinted)      | k_cove                    |
| ramp side         | 741  | rivet                      | k_wallb                   |
| truss side        | 583  | shared/steel               | k_crane                   |
| beam top          | 582  | checker                    | k_column                  |
| beam under        | 582  | rivet                      | k_column                  |
| fascia side       | 561  | shared/steel               | k_fascia                  |
| cove side         | 510  | shared/steel (tinted)      | k_cove                    |
| coping side       | 463  | shared/steel (tinted)      | k_coping                  |
| tank side         | 375  | shared/steel (tinted)      | k_tank                    |
| edge side         | 367  | shared/steel               | k_fascia                  |
| column side       | 358  | rivet                      | k_column                  |
| deflector side    | 337  | shared/steel               | k_wallb                   |
| deflector under   | 320  | shared/steel               | k_wallb                   |
| leg top           | 311  | checker                    | k_column                  |
| truss under       | 294  | shared/steel               | k_crane                   |
| truss top         | 294  | shared/steel               | k_crane                   |
| railing side      | 288  | shared/steel               | k_rail                    |
| deflector top     | 267  | shared/steel               | k_wallb                   |
| foot top          | 214  | shared/steel (tinted)      | k_cove                    |
| fascia top        | 154  | shared/steel               | k_fascia                  |
| foot side         | 144  | shared/steel (tinted)      | k_cove                    |
| fascia under      | 143  | shared/steel               | k_fascia                  |
| ramp under        | 140  | rivet                      | k_soffit                  |
| railing top       | 132  | shared/steel               | k_rail                    |
| railing under     | 132  | shared/steel               | k_rail                    |
| tank top          | 113  | shared/steel (tinted)      | k_tank                    |
| pier side         | 106  | rivet                      | k_column                  |
| plain struct side | 83   | rivet                      | rivet + k_wallb + k_wallc |
| leg under         | 80   | rivet                      | k_column                  |
| boost ramp side   | 71   | strip (tinted)             | shared/k_frame            |
| tank side         | 70   | shared/steel               | k_tank                    |
| edge top          | 63   | shared/steel               | k_fascia                  |
| rib top           | 62   | checker                    | k_column                  |
| rib under         | 62   | rivet                      | k_column                  |
| column top        | 60   | shared/steel               | k_cove                    |
| lip side          | 55   | shared/steel               | k_fascia                  |
| plain trim top    | 50   | shared/steel               | k_coping                  |
| column side       | 34   | shared/steel               | k_cove                    |
| plain prop side   | 31   | shared/corrugated (tinted) | k_crane                   |
| edge under        | 29   | shared/steel               | k_fascia                  |
| column under      | 28   | shared/steel               | k_cove                    |
| boost ramp side   | 24   | shared/steel (tinted)      | shared/k_paint            |
| plain trim side   | 20   | shared/steel               | k_coping                  |
| lip top           | 20   | shared/steel               | k_fascia                  |
| lip under         | 20   | shared/steel               | k_fascia                  |
| tank top          | 19   | shared/steel               | k_tank                    |
| tank under        | 18   | shared/steel               | k_tank                    |
| column top        | 17   | checker                    | k_column                  |
| plinth top        | 12   | shared/steel               | shared/k_pedestal         |
| plain prop top    | 12   | shared/corrugated (tinted) | k_crane                   |
| plain prop under  | 12   | shared/corrugated (tinted) | k_crane                   |
| padframe top      | 11   | shared/steel               | shared/k_frame            |
| boost ramp top    | 9    | shared/steel (tinted)      | shared/k_paint            |
| pier top          | 4    | checker                    | k_column                  |
| plinth side       | 2    | shared/steel               | shared/k_pedestal         |

## tundra (61)

| part               | m²   | was                      | now               |
| ------------------ | ---- | ------------------------ | ----------------- |
| plain trim side    | 4136 | shared/concrete          | k_basin           |
| coping under       | 3778 | shared/concrete          | k_steel           |
| ramp side          | 2487 | panel                    | k_cheek           |
| rib side           | 1081 | panel                    | k_steel           |
| block side         | 1032 | panel                    | k_wallb           |
| edge side          | 752  | shared/concrete          | k_steel           |
| cove side          | 600  | shared/concrete          | k_basin           |
| coping side        | 542  | shared/concrete          | k_steel           |
| pier side          | 496  | panel                    | k_cheek           |
| deflector side     | 272  | shared/concrete          | k_cheek           |
| drill rig side     | 248  | shared/steel (tinted)    | k_rig             |
| drift under        | 232  | shared/concrete          | snow              |
| railing side       | 206  | shared/steel             | k_rail            |
| fascia side        | 127  | shared/concrete          | k_steel           |
| leg side           | 111  | panel                    | k_steel           |
| drill rig under    | 104  | wall                     | k_soffit          |
| railing top        | 96   | shared/steel             | k_rail            |
| fitting side       | 91   | shared/steel (tinted)    | shared/k_housing  |
| slab side          | 86   | panel                    | k_steel           |
| pine side          | 82   | shared/steel (tinted)    | k_bark            |
| plain rail side    | 81   | shared/steel             | k_steel           |
| railing under      | 73   | shared/steel             | k_rail            |
| deflector under    | 72   | shared/concrete          | k_cheek           |
| ramp under         | 72   | panel                    | k_soffit          |
| boost ramp side    | 71   | panel (tinted)           | shared/k_frame    |
| edge under         | 66   | shared/concrete          | k_steel           |
| beam side          | 61   | panel                    | k_steel           |
| dome side          | 56   | shared/concrete          | k_basin           |
| pipeline side      | 53   | shared/steel (tinted)    | k_lagging         |
| station side       | 53   | shared/steel (tinted)    | k_steel           |
| foot side          | 52   | shared/concrete          | k_basin           |
| drill rig top      | 48   | shared/steel (tinted)    | k_rig             |
| drill rig under    | 47   | shared/steel (tinted)    | k_rig             |
| plain trim under   | 46   | shared/concrete          | k_basin           |
| rib top            | 40   | snow                     | k_steel           |
| rib under          | 40   | panel                    | k_steel           |
| pipeline top       | 38   | shared/steel (tinted)    | k_lagging         |
| fitting top        | 35   | shared/steel (tinted)    | shared/k_housing  |
| plinth top         | 34   | snow                     | shared/k_pedestal |
| beam top           | 34   | snow                     | k_steel           |
| leg top            | 31   | snow                     | k_steel           |
| lip side           | 26   | shared/concrete          | k_steel           |
| boost ramp side    | 24   | shared/concrete (tinted) | shared/k_paint    |
| weather mast side  | 21   | shared/steel (tinted)    | k_steel           |
| truss side         | 17   | shared/steel             | k_rail            |
| drill rig side     | 16   | wall                     | k_steel           |
| station top        | 14   | shared/steel (tinted)    | k_steel           |
| fascia under       | 13   | shared/concrete          | k_steel           |
| pipeline side      | 13   | shared/concrete          | k_basin           |
| station under      | 11   | shared/steel (tinted)    | k_steel           |
| padframe top       | 11   | snow                     | shared/k_frame    |
| pier top           | 11   | snow                     | k_cheek           |
| fitting under      | 10   | shared/steel (tinted)    | shared/k_housing  |
| lip under          | 10   | shared/concrete          | k_steel           |
| boost ramp top     | 9    | snow (tinted)            | shared/k_paint    |
| drill rig side     | 8    | shared/concrete          | k_basin           |
| truss under        | 8    | shared/steel             | k_rail            |
| truss top          | 8    | shared/steel             | k_rail            |
| plinth side        | 4    | shared/concrete          | shared/k_pedestal |
| weather mast under | 2    | wall                     | k_soffit          |
| plain rail top     | 1    | shared/steel             | k_steel           |

## atomic (70)

| part               | m²    | was                   | now                       |
| ------------------ | ----- | --------------------- | ------------------------- |
| plain struct side  | 16653 | shared/concrete       | k_shaft                   |
| plain wall side    | 15571 | panel                 | panel + k_wallb + k_wallc |
| plain trim side    | 6493  | shared/steel          | k_rim                     |
| coping under       | 3415  | shared/steel          | k_rim                     |
| coping top         | 3393  | shared/steel          | k_rim                     |
| plain wall top     | 3027  | shared/concrete       | shared/k_walltop          |
| plain wall under   | 3027  | panel                 | panel + k_wallb + k_wallc |
| ramp side          | 2059  | shared/concrete       | k_cheek                   |
| plain struct under | 1620  | shared/concrete       | k_soffit                  |
| pipe side          | 1458  | shared/steel (tinted) | k_lagging                 |
| plain rail side    | 1445  | shared/steel          | k_rim                     |
| cove top           | 812   | shared/steel          | k_rim                     |
| rib side           | 641   | shared/concrete       | k_cheek                   |
| cove side          | 544   | shared/steel          | k_rim                     |
| pier side          | 523   | shared/concrete       | k_cheek                   |
| plain trim top     | 518   | shared/steel          | k_rim                     |
| pump house side    | 497   | clad                  | k_plant                   |
| coping side        | 490   | shared/steel          | k_rim                     |
| edge side          | 470   | shared/steel          | k_rim                     |
| railing side       | 387   | shared/steel          | k_rail                    |
| pump house top     | 376   | grate                 | k_roof                    |
| pump house under   | 376   | shared/concrete       | k_soffit                  |
| truss side         | 313   | shared/steel          | k_rim                     |
| column side        | 237   | shared/concrete       | k_wallb                   |
| pump house side    | 214   | machine               | k_plant                   |
| pump house top     | 208   | plate                 | k_plant                   |
| pipe top           | 201   | shared/steel (tinted) | k_lagging                 |
| pipe under         | 195   | shared/steel (tinted) | k_lagging                 |
| pump house side    | 192   | shared/steel (tinted) | k_rail                    |
| cooling tower top  | 178   | shared/steel          | k_rim                     |
| railing top        | 176   | shared/steel          | k_rail                    |
| plain rail top     | 168   | shared/steel          | k_rim                     |
| lip side           | 166   | shared/steel          | k_rim                     |
| truss top          | 157   | shared/steel          | k_rim                     |
| lamp side          | 150   | shared/steel          | shared/k_housing          |
| tank side          | 149   | shared/steel          | k_rail                    |
| railing under      | 145   | shared/steel          | k_rail                    |
| pump house top     | 140   | shared/steel (tinted) | k_rail                    |
| pump house under   | 140   | shared/steel (tinted) | k_rail                    |
| pump house top     | 108   | shared/steel          | k_rim                     |
| pump house under   | 105   | machine               | k_plant                   |
| plinth top         | 99    | shared/steel          | shared/k_pedestal         |
| pump house side    | 93    | shared/concrete       | k_shaft                   |
| truss under        | 88    | shared/steel          | k_rim                     |
| cooling tower side | 87    | shared/steel          | k_rim                     |
| edge top           | 85    | shared/steel          | k_rim                     |
| column top         | 80    | shared/steel          | k_rim                     |
| padframe top       | 68    | shared/steel          | shared/k_frame            |
| edge under         | 67    | shared/steel          | k_rim                     |
| lip top            | 62    | shared/steel          | k_rim                     |
| pump house side    | 46    | shared/steel          | k_rail                    |
| tank top           | 43    | shared/steel          | k_rail                    |
| tank under         | 43    | shared/steel          | k_rail                    |
| lamp top           | 42    | shared/steel          | shared/k_housing          |
| lamp under         | 42    | shared/steel          | shared/k_housing          |
| column side        | 40    | shared/steel          | k_rim                     |
| lip under          | 38    | shared/steel          | k_rim                     |
| plain rail under   | 36    | shared/steel          | k_rim                     |
| column under       | 35    | shared/steel          | k_rim                     |
| door side          | 32    | machine               | shared/k_door             |
| rib top            | 24    | plate                 | k_cheek                   |
| rib under          | 24    | shared/concrete       | k_cheek                   |
| column top         | 24    | plate                 | k_wallb                   |
| plain trim under   | 16    | shared/steel          | k_rim                     |
| pump house top     | 15    | shared/steel          | k_rail                    |
| pump house under   | 15    | shared/steel          | k_rail                    |
| pier top           | 13    | plate                 | k_cheek                   |
| plinth side        | 9     | shared/steel          | shared/k_pedestal         |
| pump house under   | 4     | shared/steel          | k_rim                     |
| pump house side    | 4     | shared/steel          | k_rim                     |

## downtown (66)

| part                  | m²   | was           | now               |
| --------------------- | ---- | ------------- | ----------------- |
| plain metal under     | 7506 | concrete      | k_soffit          |
| coping under          | 3778 | concrete      | k_coping          |
| coping top            | 3754 | stone         | k_coping          |
| ramp top              | 3605 | concrete      | k_rampface        |
| plain brick under     | 3517 | concrete      | k_soffit          |
| cornice side          | 2556 | stone         | k_fascia          |
| ramp side             | 2220 | concrete      | k_cheek           |
| ramp under            | 2052 | concrete      | k_soffit          |
| slab under            | 1560 | concrete      | k_soffit          |
| cornice under         | 1364 | concrete      | k_fascia          |
| cornice top           | 1132 | stone         | k_fascia          |
| cove top              | 895  | stone         | k_bed             |
| cove side             | 600  | stone         | k_bed             |
| coping side           | 542  | stone         | k_coping          |
| edge side             | 532  | stone         | k_bed             |
| plain wall under      | 528  | concrete      | k_soffit          |
| parapet side          | 513  | stone         | k_coping          |
| pilaster side         | 474  | stone         | k_pier            |
| deflector side        | 430  | stone         | k_bed             |
| leg side              | 377  | concrete      | k_pier            |
| deflector under       | 292  | concrete      | k_bed             |
| slab side             | 281  | concrete      | k_cheek           |
| pier side             | 279  | concrete      | k_pier            |
| billboard tower side  | 268  | shared/steel  | k_tin             |
| plain boost under     | 160  | concrete      | k_soffit          |
| beam side             | 144  | concrete      | k_cheek           |
| lip side              | 141  | stone         | k_iron            |
| lamp post side        | 133  | shared/steel  | k_iron            |
| fascia side           | 121  | stone         | k_fascia          |
| parapet under         | 100  | concrete      | k_coping          |
| parapet top           | 100  | stone         | k_coping          |
| edge top              | 94   | stone         | k_bed             |
| plain trim under      | 90   | concrete      | k_soffit          |
| beam top              | 81   | concrete      | k_cheek           |
| beam under            | 81   | concrete      | k_cheek           |
| edge under            | 55   | concrete      | k_bed             |
| lip top               | 53   | stone         | k_iron            |
| lip under             | 53   | concrete      | k_iron            |
| plain trim side       | 48   | stone         | k_bed             |
| leg top               | 47   | concrete      | k_pier            |
| fascia top            | 33   | stone         | k_fascia          |
| foot top              | 32   | stone         | k_bed             |
| padframe top          | 32   | stone         | shared/k_frame    |
| fascia under          | 31   | concrete      | k_fascia          |
| railing side          | 30   | shared/steel  | k_iron            |
| billboard tower top   | 29   | shared/steel  | k_tin             |
| billboard tower under | 29   | concrete      | k_tin             |
| foot side             | 22   | stone         | k_bed             |
| door side             | 20   | shared/steel  | shared/k_door     |
| railing top           | 15   | shared/steel  | k_iron            |
| railing under         | 15   | concrete      | k_iron            |
| pilaster top          | 14   | stone         | k_pier            |
| pilaster under        | 14   | concrete      | k_pier            |
| lamp post under       | 13   | concrete      | k_iron            |
| plinth top            | 12   | stone         | shared/k_pedestal |
| leg under             | 12   | concrete      | k_pier            |
| lamp post top         | 11   | shared/steel  | k_iron            |
| pier top              | 10   | concrete      | k_pier            |
| pier under            | 7    | concrete      | k_pier            |
| plain rail top        | 5    | shared/steel  | k_tin             |
| plain rail under      | 5    | concrete      | k_soffit          |
| lamp post top         | 4    | street        | k_iron            |
| billboard tower under | 3    | concrete      | k_soffit          |
| plain rail side       | 2    | shared/steel  | k_tin             |
| plinth side           | 2    | stone         | shared/k_pedestal |
| lamp post side        | 1    | shared/screen | k_iron            |

## plaza (83)

| part               | m²    | was                      | now               |
| ------------------ | ----- | ------------------------ | ----------------- |
| plain wall side    | 27555 | cladding                 | k_wallb           |
| plain struct side  | 8172  | shared/concrete          | k_cheek           |
| foot top           | 6033  | travertine               | band              |
| plain metal side   | 5120  | shared/concrete          | k_wallb           |
| coping under       | 3963  | lights                   | k_fascia          |
| coping top         | 3938  | travertine               | k_fascia          |
| plain wall under   | 3424  | lights                   | k_soffit          |
| rib side           | 2079  | shared/concrete          | k_cheek           |
| ramp side          | 1757  | shared/concrete          | k_cheek           |
| ramp under         | 1140  | lights                   | k_soffit          |
| cove top           | 940   | travertine               | band              |
| pilaster side      | 848   | shared/concrete          | k_cheek           |
| plain glow under   | 767   | lights                   | k_soffit          |
| cove side          | 630   | shared/concrete          | band              |
| coping side        | 569   | shared/concrete          | k_fascia          |
| leg side           | 544   | shared/concrete          | k_column          |
| edge side          | 493   | shared/concrete          | k_fascia          |
| column side        | 460   | cast                     | k_column          |
| slab side          | 437   | shared/concrete          | k_fascia          |
| plain trim under   | 428   | lights                   | k_soffit          |
| fascia side        | 361   | shared/concrete          | k_fascia          |
| cornice side       | 330   | shared/concrete          | k_soffit          |
| parapet side       | 285   | shared/concrete          | k_soffit          |
| plain rail side    | 279   | shared/steel (tinted)    | k_cedar           |
| plain trim side    | 252   | shared/concrete          | k_column          |
| foot side          | 223   | shared/concrete          | band              |
| lamp post side     | 203   | shared/steel (tinted)    | k_anod            |
| railing side       | 201   | shared/steel             | k_stainless       |
| pier side          | 189   | shared/concrete          | k_cheek           |
| column side        | 184   | shared/concrete          | k_column          |
| cornice under      | 176   | lights                   | k_soffit          |
| deflector under    | 170   | lights                   | k_cheek           |
| seat planter top   | 163   | travertine               | shared/k_planter  |
| seat planter under | 156   | lights                   | shared/k_planter  |
| beam side          | 155   | shared/concrete          | k_soffit          |
| cornice top        | 146   | travertine               | k_soffit          |
| deflector side     | 140   | shared/concrete          | k_cheek           |
| deflector top      | 122   | travertine               | k_cheek           |
| leg top            | 109   | travertine               | k_column          |
| fascia top         | 99    | travertine               | k_fascia          |
| seat planter side  | 97    | shared/concrete          | shared/k_planter  |
| seat planter under | 92    | lights                   | k_soffit          |
| fascia under       | 92    | lights                   | k_fascia          |
| beam top           | 88    | travertine               | k_soffit          |
| beam under         | 88    | lights                   | k_soffit          |
| edge top           | 87    | travertine               | k_fascia          |
| plain rail top     | 84    | shared/steel (tinted)    | k_cedar           |
| plain rail under   | 84    | lights (tinted)          | k_soffit          |
| railing top        | 81    | shared/steel             | k_stainless       |
| railing under      | 80    | lights                   | k_stainless       |
| column top         | 72    | travertine               | k_column          |
| edge under         | 66    | lights                   | k_fascia          |
| armillary top      | 60    | travertine               | band              |
| armillary under    | 56    | lights                   | band              |
| parapet under      | 55    | lights                   | k_soffit          |
| parapet top        | 55    | travertine               | k_soffit          |
| rib top            | 44    | travertine               | k_cheek           |
| rib under          | 44    | lights                   | k_cheek           |
| leg under          | 40    | lights                   | k_column          |
| boost ramp side    | 36    | shared/concrete (tinted) | shared/k_frame    |
| lip side           | 33    | shared/concrete          | k_stainless       |
| armillary side     | 32    | shared/steel (tinted)    | k_bronze          |
| foot under         | 27    | lights                   | band              |
| armillary side     | 23    | shared/concrete          | band              |
| armillary under    | 18    | lights (tinted)          | k_bronze          |
| armillary top      | 18    | shared/steel (tinted)    | k_bronze          |
| lamp post top      | 15    | shared/steel (tinted)    | k_anod            |
| plinth top         | 12    | travertine               | shared/k_pedestal |
| lip top            | 12    | travertine               | k_stainless       |
| lip under          | 12    | lights                   | k_stainless       |
| boost ramp side    | 12    | shared/concrete (tinted) | shared/k_paint    |
| lamp post under    | 12    | lights (tinted)          | k_anod            |
| pier top           | 10    | travertine               | k_cheek           |
| column under       | 7     | lights                   | k_column          |
| padframe top       | 6     | travertine               | shared/k_frame    |
| lamp post top      | 5     | water                    | k_anod            |
| lamp post under    | 5     | lights                   | k_anod            |
| boost ramp top     | 5     | travertine (tinted)      | shared/k_paint    |
| pilaster top       | 3     | travertine               | k_cheek           |
| pilaster under     | 3     | lights                   | k_cheek           |
| pier under         | 3     | lights                   | k_cheek           |
| lamp post side     | 2     | cast                     | k_anod            |
| plinth side        | 2     | shared/concrete          | shared/k_pedestal |

## roadkill (104)

| part                  | m²    | was                        | now               |
| --------------------- | ----- | -------------------------- | ----------------- |
| plain wall side       | 28262 | panel                      | panel + k_wallc   |
| slab under            | 6192  | shared/concrete            | k_soffit          |
| ramp side             | 5805  | shared/concrete            | k_girder          |
| coping under          | 4668  | panel                      | k_flash           |
| coping top            | 4638  | panelb                     | k_flash           |
| plain wall under      | 4032  | panel                      | panel + k_wallc   |
| cornice side          | 2837  | panel                      | k_corbel          |
| block side            | 2792  | shared/concrete            | k_girder          |
| rib side              | 1906  | shared/concrete            | k_girder          |
| leg side              | 1785  | shared/concrete            | k_pier            |
| cornice under         | 1520  | panel                      | k_corbel          |
| pier side             | 1474  | shared/concrete            | k_pier            |
| pilaster side         | 1272  | panel                      | k_corbel          |
| edge side             | 1271  | panel                      | k_kerb            |
| cornice top           | 1261  | panelb                     | k_corbel          |
| foot top              | 1233  | panelb                     | k_kerb            |
| cove top              | 1111  | panelb                     | k_kerb            |
| slab side             | 1032  | shared/concrete            | k_girder          |
| railing side          | 927   | girder                     | k_galv            |
| cove side             | 744   | panel                      | k_kerb            |
| coping side           | 669   | panel                      | k_flash           |
| fascia side           | 573   | panel                      | k_girder          |
| beam side             | 544   | shared/concrete            | k_girder          |
| plain canopy under    | 540   | shared/canopy (tinted)     | k_enamel          |
| railing top           | 443   | girder                     | k_galv            |
| railing under         | 443   | girder                     | k_galv            |
| plain struct under    | 384   | shared/concrete            | k_soffit          |
| beam top              | 314   | deck                       | k_girder          |
| beam under            | 314   | shared/concrete            | k_girder          |
| scaffold top          | 247   | shared/corrugated (tinted) | shared/k_scaffold |
| lamp post side        | 244   | girder                     | k_post            |
| scaffold under        | 243   | container (tinted)         | shared/k_scaffold |
| edge top              | 224   | panelb                     | k_kerb            |
| scaffold side         | 209   | container (tinted)         | shared/k_paint    |
| ramp under            | 192   | shared/concrete            | k_soffit          |
| foot side             | 165   | panel                      | k_kerb            |
| deflector side        | 163   | panel                      | k_kerb            |
| lamp fitting side     | 160   | girder                     | shared/k_housing  |
| edge under            | 159   | panel                      | k_kerb            |
| fascia top            | 157   | panelb                     | k_girder          |
| leg top               | 156   | deck                       | k_pier            |
| fascia under          | 146   | panel                      | k_girder          |
| crane side            | 125   | container (tinted)         | shared/k_craney   |
| billboard tower side  | 124   | girder                     | k_post            |
| plain rail side       | 114   | girder                     | k_galv            |
| plain rail under      | 109   | girder                     | k_galv            |
| scaffold side         | 98    | girder (tinted)            | k_galv            |
| plain struct side     | 96    | shared/concrete            | k_girder          |
| column side           | 89    | shared/concrete            | k_post            |
| plain canopy side     | 77    | shared/canopy (tinted)     | shared/k_paint    |
| deflector top         | 71    | panelb                     | k_kerb            |
| roof tank top         | 61    | girder (tinted)            | k_galv            |
| plain rail top        | 57    | girder                     | k_galv            |
| lip side              | 56    | panel                      | k_galv            |
| plain canvas top      | 50    | shared/canvas              | shared/k_canvasw  |
| plain canvas under    | 50    | shared/canvas              | shared/k_canvasw  |
| truss side            | 50    | girder                     | k_galv            |
| rib top               | 47    | deck                       | k_girder          |
| rib under             | 47    | shared/concrete            | k_girder          |
| roof tank side        | 43    | container (tinted)         | shared/k_paint    |
| roof tank under       | 42    | girder (tinted)            | k_galv            |
| leg under             | 40    | shared/concrete            | k_pier            |
| lamp fitting top      | 38    | girder                     | shared/k_housing  |
| lamp fitting under    | 38    | girder                     | shared/k_housing  |
| column side           | 36    | girder                     | k_post            |
| boost ramp side       | 36    | warehouse (tinted)         | shared/k_frame    |
| crane top             | 32    | shared/corrugated (tinted) | shared/k_craney   |
| crane under           | 32    | container (tinted)         | shared/k_craney   |
| pilaster top          | 29    | panelb                     | k_corbel          |
| pilaster under        | 29    | panel                      | k_corbel          |
| pier top              | 27    | deck                       | k_pier            |
| column top            | 27    | girder                     | k_post            |
| scaffold top          | 25    | girder (tinted)            | k_galv            |
| padframe top          | 25    | panelb                     | shared/k_frame    |
| truss under           | 25    | girder                     | k_galv            |
| truss top             | 25    | girder                     | k_galv            |
| crane side            | 25    | shared/concrete            | k_girder          |
| scaffold under        | 23    | girder (tinted)            | k_galv            |
| lip top               | 22    | panelb                     | k_galv            |
| lip under             | 22    | panel                      | k_galv            |
| roof tank top         | 21    | girder                     | k_galv            |
| roof tank under       | 21    | girder                     | k_galv            |
| roof tank side        | 20    | girder                     | k_galv            |
| lamp post top         | 18    | girder                     | k_post            |
| crane side            | 16    | girder (tinted)            | shared/k_craney   |
| billboard tower top   | 15    | girder                     | k_post            |
| billboard tower under | 14    | girder                     | k_post            |
| roof tank under       | 14    | container (tinted)         | shared/k_paint    |
| lamp post under       | 13    | girder                     | k_post            |
| plinth top            | 12    | panelb                     | shared/k_pedestal |
| column under          | 12    | girder                     | k_post            |
| boost ramp side       | 12    | panel (tinted)             | shared/k_paint    |
| crane top             | 8     | girder (tinted)            | shared/k_craney   |
| crane under           | 7     | girder (tinted)            | shared/k_craney   |
| plain canvas side     | 7     | shared/canvas              | shared/k_canvasw  |
| lamp post top         | 6     | floor (tinted)             | k_post            |
| lamp post under       | 6     | warehouse (tinted)         | k_post            |
| roof tank side        | 5     | girder (tinted)            | k_galv            |
| boost ramp top        | 5     | panelb (tinted)            | shared/k_paint    |
| column top            | 4     | deck                       | k_post            |
| crane under           | 3     | shared/concrete            | k_soffit          |
| lamp post side        | 2     | warehouse (tinted)         | k_post            |
| plinth side           | 2     | panel                      | shared/k_pedestal |
| pier under            | 1     | shared/concrete            | k_pier            |

## dungeon (83)

| part                | m²    | was            | now                      |
| ------------------- | ----- | -------------- | ------------------------ |
| plain ice side      | 38866 | rock           | rock + k_slime           |
| plain wall side     | 31694 | wall           | wall + k_wallb + k_wallc |
| beam side           | 6953  | wall           | k_oak                    |
| slab under          | 5896  | ceiling        | k_oakc                   |
| plain struct side   | 5072  | wall           | wall + k_wallb + k_wallc |
| rib side            | 3307  | wall           | k_dressed                |
| beam top            | 2936  | ramp           | k_oak                    |
| beam under          | 2936  | ceiling        | k_oak                    |
| pillar side         | 2811  | wall           | k_slime                  |
| coping under        | 2666  | ceiling        | k_carved                 |
| coping top          | 2648  | floor          | k_carved                 |
| plain ice top       | 1423  | rock           | rock + k_slime           |
| leg side            | 1097  | wall           | k_dressed                |
| column side         | 979   | wall           | k_drum                   |
| ramp side           | 805   | wall           | k_rubble                 |
| slab side           | 802   | wall           | k_dressed                |
| arch side           | 627   | wall           | k_dressed                |
| cove top            | 625   | floor          | k_rubble                 |
| deflector top       | 610   | floor          | k_rubble                 |
| plain trim side     | 586   | wall           | wall + k_wallb + k_wallc |
| deflector side      | 524   | wall           | k_rubble                 |
| cove side           | 420   | wall           | k_rubble                 |
| coping side         | 385   | wall           | k_carved                 |
| fascia side         | 342   | wall           | k_carved                 |
| edge side           | 292   | wall           | k_dressed                |
| arch top            | 275   | floor          | k_carved                 |
| arch side           | 229   | wall           | k_carved                 |
| arch under          | 219   | ceiling        | k_carved                 |
| broken arch side    | 218   | wall           | k_dressed                |
| arch top            | 200   | ramp           | k_dressed                |
| deflector under     | 196   | ceiling        | k_rubble                 |
| ruined column side  | 190   | wall           | k_drum                   |
| railing side        | 177   | iron           | k_wrought                |
| pier side           | 172   | wall           | k_dressed                |
| arch under          | 172   | ceiling        | k_dressed                |
| jersey side         | 169   | wall (tinted)  | k_rubble                 |
| leg top             | 156   | ramp           | k_dressed                |
| column top          | 121   | floor          | k_carved                 |
| foot top            | 107   | floor          | k_carved                 |
| fascia top          | 94    | floor          | k_carved                 |
| fascia under        | 87    | ceiling        | k_carved                 |
| broken arch top     | 81    | floor          | k_carved                 |
| railing top         | 78    | iron           | k_wrought                |
| railing under       | 78    | ceiling        | k_wrought                |
| column side         | 76    | wall           | k_carved                 |
| statue side         | 74    | wall           | k_basalt                 |
| ruined column top   | 74    | floor          | k_rubble                 |
| foot side           | 72    | wall           | k_carved                 |
| fallen drum side    | 71    | wall           | k_drum                   |
| broken arch top     | 71    | ramp           | k_dressed                |
| statue top          | 63    | floor          | k_basalt                 |
| plain rail side     | 62    | iron           | k_wrought                |
| broken arch under   | 56    | ceiling        | k_carved                 |
| edge top            | 51    | floor          | k_dressed                |
| ramp under          | 50    | ceiling        | k_dressed                |
| broken arch under   | 49    | ceiling        | k_dressed                |
| ruined column top   | 49    | ramp           | k_drum                   |
| lip side            | 48    | wall           | k_dressed                |
| broken arch side    | 47    | wall           | k_carved                 |
| ruined column under | 42    | ceiling        | k_drum                   |
| statue under        | 42    | ceiling        | k_basalt                 |
| rib top             | 41    | ramp           | k_dressed                |
| rib under           | 41    | ceiling        | k_dressed                |
| leg under           | 40    | ceiling        | k_dressed                |
| column top          | 36    | ramp           | k_drum                   |
| boost ramp side     | 36    | tiles (tinted) | shared/k_frame           |
| edge under          | 34    | ceiling        | k_dressed                |
| column under        | 34    | ceiling        | k_carved                 |
| fallen drum top     | 29    | ramp           | k_drum                   |
| ruined column side  | 29    | wall           | k_rubble                 |
| statue top          | 21    | ramp           | k_basalt                 |
| plinth top          | 19    | floor          | shared/k_pedestal        |
| lip top             | 18    | floor          | k_dressed                |
| plain rail top      | 16    | iron           | k_wrought                |
| jersey top          | 16    | floor (tinted) | k_rubble                 |
| lip under           | 14    | ceiling        | k_dressed                |
| boost ramp side     | 12    | wall (tinted)  | shared/k_paint           |
| column under        | 12    | ceiling        | k_drum                   |
| fallen drum under   | 7     | ceiling        | k_drum                   |
| pier top            | 7     | ramp           | k_dressed                |
| padframe top        | 6     | floor          | shared/k_frame           |
| boost ramp top      | 5     | floor (tinted) | shared/k_paint           |
| plinth side         | 2     | wall           | shared/k_pedestal        |

## hirise (88)

| part               | m²    | was                    | now               |
| ------------------ | ----- | ---------------------- | ----------------- |
| plain struct under | 29953 | soffit                 | k_soffit          |
| plain struct side  | 12145 | concrete               | k_slip            |
| corkscrew side     | 11255 | concrete               | k_wallp + k_wallc |
| stair core side    | 3417  | concrete               | k_block           |
| corkscrew under    | 2694  | soffit                 | k_soffit          |
| parapet side       | 2044  | concrete               | k_parapet         |
| corkscrew side     | 1984  | paint (tinted)         | k_dado            |
| ramp side          | 1257  | concrete               | k_slip            |
| column side        | 1037  | concrete               | k_column          |
| ramp under         | 995   | soffit                 | k_slip            |
| parapet top        | 594   | concrete               | k_slip            |
| railing side       | 574   | galv                   | k_rail            |
| parapet under      | 431   | soffit                 | k_parapet         |
| ramp barrier side  | 404   | concrete               | k_slip            |
| lamp top           | 380   | galv                   | shared/k_housing  |
| lamp under         | 380   | soffit                 | shared/k_housing  |
| corkscrew side     | 376   | concrete               | k_slip            |
| railing under      | 279   | soffit                 | k_rail            |
| railing top        | 279   | galv                   | k_rail            |
| tray top           | 277   | galv                   | shared/k_fibre    |
| tray under         | 277   | soffit                 | shared/k_fibre    |
| tray side          | 268   | galv                   | shared/k_fibre    |
| stair core side    | 229   | paint (tinted)         | k_dado            |
| column under       | 229   | soffit                 | k_column          |
| plain prop side    | 222   | paint (tinted)         | shared/k_paint    |
| bridge under       | 212   | soffit                 | k_beam            |
| plain trim under   | 212   | soffit                 | k_soffit          |
| column side        | 183   | paint (tinted)         | k_dado            |
| column top         | 180   | concrete               | k_column          |
| pipe side          | 176   | galv (tinted)          | k_sprinkler       |
| chiller under      | 165   | soffit                 | k_soffit          |
| lift mast side     | 142   | galv                   | k_beam            |
| corkscrew top      | 135   | paint (tinted)         | k_dado            |
| corkscrew under    | 134   | soffit (tinted)        | k_dado            |
| pipe top           | 132   | galv (tinted)          | k_sprinkler       |
| pipe under         | 132   | soffit (tinted)        | k_sprinkler       |
| lamp side          | 128   | galv                   | shared/k_housing  |
| chiller side       | 126   | paint (tinted)         | k_fins            |
| cradle side        | 109   | galv                   | k_beam            |
| lamp post side     | 105   | galv                   | k_rail            |
| ramp barrier top   | 91    | concrete               | k_slip            |
| column under       | 90    | soffit (tinted)        | k_soffit          |
| bridge side        | 90    | galv                   | k_beam            |
| ramp barrier under | 88    | soffit                 | k_slip            |
| stair core under   | 73    | soffit                 | k_soffit          |
| cradle under       | 58    | soffit                 | k_beam            |
| chiller top        | 55    | paint (tinted)         | shared/k_paint    |
| chiller under      | 55    | soffit (tinted)        | k_fins            |
| column under       | 54    | soffit                 | k_soffit          |
| plain rail under   | 52    | soffit                 | k_soffit          |
| bridge under       | 50    | soffit                 | k_soffit          |
| lift mast under    | 42    | soffit                 | k_soffit          |
| column top         | 40    | paint (tinted)         | k_dado            |
| column under       | 40    | soffit (tinted)        | k_dado            |
| boost ramp side    | 36    | galv (tinted)          | shared/k_frame    |
| plain glow under   | 32    | soffit (tinted)        | k_soffit          |
| hose side          | 29    | paint (tinted)         | k_sprinkler       |
| boost ramp under   | 27    | soffit (tinted)        | shared/k_frame    |
| plain prop top     | 23    | paint (tinted)         | shared/k_paint    |
| stair core top     | 23    | paint (tinted)         | k_dado            |
| stair core under   | 23    | soffit (tinted)        | k_dado            |
| plain prop under   | 22    | soffit (tinted)        | shared/k_paint    |
| trolley bay under  | 19    | soffit                 | k_soffit          |
| corkscrew under    | 15    | soffit                 | k_wallp + k_wallc |
| trolley bay side   | 14    | paint (tinted)         | shared/k_paint    |
| boost ramp side    | 12    | shared/hazard (tinted) | shared/k_paint    |
| plain brick under  | 12    | soffit                 | k_soffit          |
| plain prop2 under  | 9     | soffit                 | k_soffit          |
| boost ramp under   | 8     | soffit                 | k_soffit          |
| lamp post top      | 8     | galv                   | k_rail            |
| bike bay side      | 8     | paint (tinted)         | shared/k_paint    |
| lift mast top      | 7     | galv                   | k_beam            |
| lamp post under    | 7     | soffit                 | k_rail            |
| lift mast under    | 6     | soffit                 | k_beam            |
| padframe top       | 6     | shared/hazard          | shared/k_frame    |
| plain boost under  | 5     | soffit                 | k_soffit          |
| corkscrew under    | 5     | soffit (tinted)        | k_soffit          |
| boost ramp under   | 5     | soffit (tinted)        | shared/k_paint    |
| boost ramp top     | 5     | shared/hazard (tinted) | shared/k_paint    |
| hose top           | 4     | paint (tinted)         | k_sprinkler       |
| hose under         | 4     | soffit (tinted)        | k_sprinkler       |
| plain rail under   | 3     | soffit (tinted)        | k_soffit          |
| lamp post top      | 3     | tube (tinted)          | k_rail            |
| lamp post under    | 3     | soffit (tinted)        | k_rail            |
| trolley bay top    | 2     | paint (tinted)         | shared/k_paint    |
| trolley bay under  | 2     | soffit (tinted)        | shared/k_paint    |
| cradle under       | 2     | soffit                 | k_soffit          |
| lamp post side     | 1     | tube (tinted)          | k_rail            |
