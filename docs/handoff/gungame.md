# gungame: Gun Game, RANDOM WEAPONS, one spot per weapon (2026-12-27)

**Sim change: an old build and this one desync online.**

- **A choice of GAME in the rulebook** (`mode: "gungame"`, MATCH), beside Juggernaut and Tag, refusing TEAMS as they do; not on
  the match card. `gunDemote` is in play only with it. Rules it overrides are greyed and say "Off in Gun Game" (`needs.why`).
- **Settings**: the switch of build 58b6e35 (`gunGame: true`) becomes `mode: "gungame"` (`cleanSave`, `renamed`); the GAME-row
  build d525dff wrote `mode: "gungame"` already. The relay refuses a guest on another build; the battle itself is unchanged.
- **Where**: `GUN_LADDER`, `climb`, `deal` in src/sim/mutators.ts; state `match.gun.ladder`; a car's `score` is the rungs it has
  cleared, so it holds `ladder[score]` and wins at `ladder.length` (`T.rules.killsToWin` is set to that). Scoreboards print
  `mods.shown(car)`, the rung it is on.
- **Climbing**: the kill's credited weapon must be the rung's. Crashes and rams count too, except on the last rung. Knockouts
  count with the weapon that hit. Everything else is a kill and no more. The WEAPONS list trims the ladder.
- **Demotion**: a death nobody is credited with is a rung down (rule `gunDemote`, default on).
- **Ties**: the first last-rung kill processed in a tick wins; at the clock the highest rung, then overtime.
- **Ammo** never runs out, DROP does nothing, `modes.gunMines` live mines a car (the oldest goes).
- **HUD**: src/app/hud.ts `nextSprite` (next weapon, pips), `rung` (the promotion card and flash); src/app/rulesHud.ts straps.
- **CPU**: src/sim/bot.ts, botAim.ts, behind `w.match.gun`: other modes' driving is unchanged.
- **RANDOM WEAPONS**: `deal`: each enabled weapon once a round, not what the spot just held, at most two of a kind out at once
  (with as many spots as weapons). Spots don't move.
- Sounds are borrowed from the menus (ui_confirm, ui_error, go).
