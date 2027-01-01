# Dancing Lights (`daniel_dancinglights`, iDrive 7)

The cabin's ambient light follows the engine. Dark at idle; light starts at
the centre of the dash and spreads around the cabin as rpm climbs. Let go of
the accelerator and it falls back to the centre. Over 80 mph it is full.

| rpm (about) | lit |
|---|---|
| under 1250 | nothing |
| 1250 | dash centre |
| 1700 | the whole dash, front footwells |
| 2400 | front doors |
| 3300, or over 80 mph | everything |

The page has on/off, **Show me** (a 13-second made-up drive, for trying it
parked), colour, brightness and **Find lights again**. Settings are kept.

## Limits

- The car takes about 0.2 s for each light command, one at a time. The light
  moves in four steps, not as a smooth sweep. One command can set a whole
  LIN bus, so full on or off takes two; in the simulator a slam reaches every
  light in about 0.8 s and a release is back at the centre in about 0.9 s.
- The accelerator is used only for "foot off" (a reading of exactly 0),
  because its scale is not confirmed. Without that signal the light follows
  rpm alone. Cruise control counts as foot off.
- Set Ambient config and IterioDev's Ambient Light to the car's own colour,
  or remove them: they write the same lights.
- **Not yet tested in a car**, only in `tools/sim.js`. Some cars take no light
  commands while moving; the page says so if this is one.

## What it sends to the car

Only the interior ambient light: `src/link.js` refuses anything but reading
the light list and setting those lights' temporary colour. Nothing is stored
in the car. The lights are used only while the car is ready to drive or
**Show me** runs; then they are given back and nothing more is sent, so the
car can sleep. If the app dies, each light returns to BMW's colour by itself
within a minute.

## Working on it

```sh
node tools/gen_rhmi.js                                  # after editing the page
node tools/check.js
node tools/sim.js                                       # VERBOSE=1 for the app's log
node tools/sim.js --linked <mgu-store checkout>         # as the Store builds it
```

The light commands and lamp positions come from Ambient config in
[idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (MIT, see
[LICENSE-idrive7-apps.txt](LICENSE-idrive7-apps.txt)).
