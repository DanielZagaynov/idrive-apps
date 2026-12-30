# Lane Hop (iDrive 7)

A lane-crossing arcade game for the centre display, **playable only while the car is parked**.
Hop a little hamster up the screen across grass, roads, rivers and railway lines, as far as you can.

![Lane Hop on a 1692 × 544 embed box (tools/preview.js)](preview.png)

The hamster carries a letter through four landscapes. The route changes every 18 lanes,
from green pasture to autumn woods, snow and blossom. The camera follows from above
and behind. Hop toward the top of the screen to advance. Short fences and pale marks
on the river show where the playable area ends.

The six car designs include BMW-inspired sport sedans, a classic coupe and a touring wagon,
plus a German-style fastback and hot hatch. European cab-over trucks carry parcels, milk
and timber. All the models are drawn in code. Their shadows, the log wakes and the
flashing railway lights follow the live game.

Lanes come in groups, usually with grass to rest on between them:

| Lane | What happens |
|---|---|
| Grass | Safe. Trees and rocks block single cells. |
| Road | One to four lanes of cars and trucks driving left or right. Get hit and it's over. |
| River | Logs float left or right, with neighbouring lanes flowing opposite ways. Stand on a log or you sink. Ride one out of the play area and you're swept away. |
| Rail | A light flashes, then a fast train comes through. |

Your score is how many lanes you get. The best score is saved on the car.

## Controls

| | iDrive controller | Touch |
|---|---|---|
| Hop forward (up) | Press, or tilt up | Tap, or swipe up |
| Hop left / right | Turn the knob, or tilt left / right | Swipe left / right |
| Hop back (down) | Tilt down | Swipe down |
| Start / play again | Press | Tap |

With mgu-render's controller gate installed, the game holds the whole controller while
you play. Without it, the HMI keeps tilt up (its menu) and tilt left (BACK): press to hop
forward, and the knob, tilt right and tilt down still work.

## Install or update

While parked, refresh the repository in MGU Store. Open **Lane Hop** and select
**Install** or **Update**. Version 0.3.0 adds the angled camera and new scenery and traffic.
It keeps your high score and the Store startup fixes from 0.2.1.

The first screen is a native iDrive page. When it says **Press "Play"**, select
**Play**, then press the knob or tap the game to hop. If the screen renderer
has just been installed, restart the head unit from the Store settings to
enable in-page drawing. Lane Hop can also use the renderer's separate layer.

- **Connecting to mgu-render** means the menu has opened and the graphics service
  is still starting. If it stays unavailable, check that **mgu-render** is
  installed and current in the Store.
- **Waiting for vehicle speed** means no recent valid reading has arrived.
  The game stays closed until the parked check passes.
- If the game display fails to appear, the app releases the controls and
  returns to the menu. Select **Play** again if offered an alternate display.

## Parked check

Vehicle2 speed comes from both notifications and one-second reads. The
existing threshold is below 3 km/h with a reading under 3 seconds old.
An invalid value, an expired signal or a value at or above the threshold
pauses play and closes the game page. A slow reply cannot override a newer
notification. Use the game only when parked. **Play** resumes the same game
after a pause.

## Layout

```
mgu-app.json                id, version, modules, the oap-sdk names they use
src/lanehop.js              the app: pages, parked gate, renderer, controller, touch, best score
src/game.js                 the rules (no car APIs): lanes, moves, collisions, score
src/view.js                 the camera, projection, local coordinates and CLEAR, RECT and QUAD draw operations
src/models.js               cars, trucks, trains, signals, trees, houses, logs and the courier
src/draw.js                 terrain, object placement, weather, title screen, score and result
src/speed.js                parked check using Vehicle2 readings and notifications
src/mgu_render_client.js    the renderer's client from mgu-store (package/LICENSE.mgu-renderd)
package/                    the staged package (manifest/permissions copied from the Store app)
tools/gen_rhmi.js           the page table: ST_Lanehop_Main, _Embed, _Layer
tools/make_icon.js          draws the tile icon
tools/check.js              offline checks before you push
tools/test_game.js          the rules: passable worlds, safe start, lane groups, collisions, fairness
tools/test_draw.js          replays a 68-lane run with and without drawing, tests display widths and every ending
tools/inspect_frame.js      checks the encoded drawing commands and convex faces
tools/sim.js                tests startup and play against a simulated HMI, speed service and renderer
tools/link_sim.js           uses the Store linker with simulated SDK modules
tools/preview.js            draws frames to PNG (sim-out/) the way mgu-render would
tools/build.js              packs it with mgu-store's own linker
```

## Build and verify

Run these from `apps/daniel_lanehop`. The last four commands use a local
checkout of mgu-store. Run the simulator with Node 8 for head unit compatibility.

```sh
node tools/check.js
node tools/test_game.js
node tools/test_draw.js
node tools/preview.js
node tools/build.js --mgu-store ../../../mgu-store-ref
node tools/link_sim.js ../../../mgu-store-ref
node tools/sim.js --linked
node tools/sim.js --linked --startup
```

The renderer draws solid faces without loading external textures or a browser.
The desktop preview simulates the screen projection, colour blending and edge coverage
of the native drawing commands. Use `node tools/preview.js --readme` to update the image above.

The Store linker resolves exact app filenames including `.js`. The simulator
can run the linked code using the Store's synthetic donor and test doubles.
The files under `sim-out/` are for desktop testing only. The Store links
the installed package with the car's own SDK.

The startup test checks page setup before enabling the tile, the visibility
report, a late renderer, a missing speed getter, fallback to layer mode,
a missing first frame, renderer reconnection and controller release. The game
simulation also covers the regular embedded page, inputs, parking check and
best score. Neither simulation verifies the physical head unit.

For releases, update the version in `mgu-app.json`, `package/package.json`,
`package/npm-shrinkwrap.json` and `package/rhmiData/application.json`. The
native page table is in `tools/gen_rhmi.js`, which the build runs automatically.
The app's logging ID is `LHOP`.
