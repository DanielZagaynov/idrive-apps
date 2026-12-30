# Games for iDrive 7

Browse and play 12 offline games on the centre display while parked.
**Games 0.5.0** is an update to **Lane Hop**. It uses the same Store ID
`daniel_lanehop` and entry point, and reads your existing Lane Hop best score.

![Games library showing Lane Hop between Power Grid and High Rise](preview.png)

## Install and play

1. With the car safely parked, refresh the repository in MGU Store. Choose
   **Games** and select **Update** if you have Lane Hop, or **Install** for
   a new installation. Keep the existing install to preserve its data.
2. Open **Games** from the BMW apps list and select **Open library**.
   Turn the iDrive knob or tilt left and right to browse. Press to select
   the middle card. Press again to start. The list wraps in both directions.
3. Hold the knob for about a second or tap **Games** in the lower right to
   return to the library. Select a paused game to resume it. A short press
   can act on the game immediately, so use the on-screen button to leave
   without making another move.

The last selection and best scores are saved on the head unit. Paused rounds
live in memory while the app runs. After a round ends, press to play again.
The library has no online services, sign-in, music streaming or downloaded art.

## Games and controls

| Game | How to play |
| --- | --- |
| Lane Hop | Press to hop forward. Turn to move sideways or tilt to hop in any direction. Ride logs and watch the rail signals. |
| High Rise | Press to place a floor. Only the part that overlaps the roof stays in the tower. |
| Sky Post | Press to climb. Guide the mail plane between beacons and through gold rings. |
| Night Shift | Turn to change lanes, collect cyan rings and press to boost past traffic. |
| Deep Catch | Turn to steer the boat. Press to drop or lift the hook. Avoid jellyfish. |
| Pocket Putt | Turn to aim. Press once to charge and again to putt. Play six holes. |
| Signal Lock | Press when the pointer enters the bright arc. Aim for its white centre. |
| Orchard | Turn to steer the snake or tilt in a direction. Eat apples and press to step faster. |
| Moon Drop | Turn to tilt and press for thrust. Land upright on the pad with both speeds green. |
| Tidal Break | Turn to move the paddle. Press to serve or rebound the ball upward. |
| Pairs | Turn to choose a card and press to flip it. Match all nine pairs in each deck. |
| Power Grid | Turn to choose a tile and press to rotate it. Connect the entire circuit. |

On the centre touchscreen, swipe or tap a side card to browse and tap the
middle card to select. Inside games, taps act like presses and swipes give
directions. Pairs and Power Grid also accept taps directly on cards and tiles.

The app uses turn, push and tilt events from the centre console controller.
It does not read handwriting or finger gestures on top of the knob.
With the renderer's controller gate, the app can receive all four tilts.
Without the gate, the BMW interface can keep up and left for its own controls.
The dial and push button are enough to play every game.

## Display and vehicle status

- **Connecting to mgu-render** means the graphics service is starting. If
  that message stays on screen, check the renderer in MGU Store. When
  installing the renderer for the first time, follow its restart instructions.
- **Waiting for vehicle speed** means the app has no valid recent speed
  reading. Games requires a zero reading less than three seconds old.
  Movement, a stale reading or an invalid value pauses play, closes the
  game page and releases the controls. The app checks speed only. It cannot
  tell whether Park is selected. Use it only while safely parked.
- If the embedded display does not open, the app can try the renderer's
  separate layer. Follow the message on the native page to retry. Missing
  cover art falls back to text and does not prevent selection.

## Build and test

From this directory, use Node 8.17 for the runtime checks.

```sh
node tools/check.js
node tools/test_game.js
node tools/test_draw.js
node tools/test_runs.js
node tools/test_library.js
node tools/test_endurance.js
```

The art is already in `package/assets/library`. Use a current desktop Node
for the Store build and linker and point them at a local checkout of
[mgu-store](https://github.com/robertnisipeanu/mgu-store). Run the resulting
simulation on Node 8.17.

```sh
node tools/build.js --mgu-store ../../../mgu-store-ref
node tools/link_sim.js ../../../mgu-store-ref
node tools/sim.js --linked --startup
node tools/sim.js --linked --library
```

The linker test uses a synthetic SDK. It checks the contents of the archive
and stages its images alongside the linked JavaScript. The simulator checks
the native page, controller and touch events, startup and reconnection,
speed changes, lost signals, resource cleanup and score storage. It cannot
verify a physical head unit. Only the Store should link and install the
app with the car's SDK. Never install anything from `sim-out/`.

### Offline desktop simulator

Use a current desktop Node for the optional desktop tools.

```sh
npm ci --prefix tools
node tools/build_library.js
node tools/library_preview.js --readme
node tools/desktop.js
```

Open `sim-out/Games.html` in a browser. Use the arrow keys, mouse wheel,
Enter or Space, and Escape to return. The single HTML file contains all 12
games and their artwork. Its scores are separate from the vehicle.
`sim-out/games.png` shows a frame from each game.

### Source layout

- `src/lanehop.js` manages the native pages, vehicle speed gate and controller.
  `src/library.js` manages selection, pausing and best scores.
- `src/catalog.js` lists the games. Each has a stable text ID for saved data.
  Lane Hop uses `game.js`, `draw.js`, `models.js` and `view.js`.
  The hamster and its four landscapes, BMW-inspired cars, European cab-over
  trucks, river traffic and trains are drawn in code.
- The other games use `round.js`, `art.js`, `driving.js`, `sky.js`,
  `shore.js`, `sports.js` and `puzzles.js`. They draw live native frames.
  Only the library cards, heading and instructions use pre-rendered images.
- `src/covers.js` decodes art asynchronously and releases renderer textures
  on exit. `src/mgu_render_client.js` is adapted from mgu-store.
  Its license is in [package/LICENSE.mgu-renderd](package/LICENSE.mgu-renderd).
- Release versions must match in `mgu-app.json`, `package/package.json`,
  `package/npm-shrinkwrap.json` and `package/rhmiData/application.json`.
  The build runs `tools/gen_rhmi.js` to update the native pages.
  The app keeps the logging ID `LHOP`.
