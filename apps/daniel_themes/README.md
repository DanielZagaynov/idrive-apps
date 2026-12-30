# Cluster Themes for iDrive 7

Cluster Themes draws instruments over the 1920 × 720 cluster using the
`panel` target of **Cluster renderer**. The Store builds the app from
this directory. Version 0.5.3 keeps the existing selection and settings,
and defaults to Christmas Wood on a new install.

On a cold launch, the app keeps the first tile press while iDrive sets up
the page. It retries the native controls if iDrive delays or rejects them.
The page opens before the app loads the preview cache. If iDrive accepts
the tile request but never displays the page, the app requests the page
directly once. A subsequent attempt rebuilds a lost page mapping. Each
tile press asks iDrive to open the page, even if BMW returned to the apps
list without telling the app that its page closed. If the cluster starts
first, the app can attach the centre screen as soon as it becomes available.

## Choosing a theme

Open **Cluster Themes** while parked. The large picture is the sample
you are browsing. Its neighbours show what comes next. The speed, map
and other readings in the gallery are examples. Only **Apply theme**
changes the active design and turns it on. **Cluster** returns to the
BMW instruments or restores the saved design.

Press **Gauges** to cycle through **Needle only**, **Fill only** and
**Both**. The large preview and the active theme change immediately.
The choice applies to speed and RPM on every theme and is saved automatically.
It leaves fuel, temperature and the digital readouts alone. Both is the
default. An older installation with Gauge fill or Glow turned off starts
in Needle only. The small browsing thumbnails use the Both sample.

- With the `mgu-render/1` layer and controller support, turn the iDrive
  knob or tilt left or right to browse. Press to apply. Tilt down for
  Cluster, down again for Gauges, then down once more for Wheel menu.
  Tilt up to return to Apply.
- With touch support, swipe horizontally or tap a side preview. Where
  BMW controls the knob, the highlight follows the native buttons.
- Without a compatible screen renderer, the iDrive page shows a
  three-theme preview with native Previous, Next, Apply, on/off and
  Gauges controls. Wheel menu is in the rendered gallery. The fallback uses
  the native 0.4.3 page layout so older cached pages have matching controls.
  The cluster only requires `cluster-render`.

### Gauge styles

Each bar grows from zero to the current reading. The leading edge and
needle follow the same smoothed signal. The speed bar clears at a stop
and the RPM bar clears when engine data expires. The speed scale uses
the theme's display unit. The tachometer uses the engine speed in RPM.

The channel follows the artwork on each side. The printed ticks and
numbers remain visible above the colour. Round, angular and straight
instruments have their own paths. On digital scales a short moving
pointer follows the track instead of sweeping across the readouts.
The tachometer continues updating while a menu is open.

### Right-side theme list

Enable **Wheel menu** at the bottom right of the gallery while parked.
It starts off and stays where you set it across restarts. Wait for
**Wheel menu ready**. You can then leave the app and use another centre
screen. Press the three-line list button on the steering wheel to open
or cancel, roll to highlight a theme and press the roller to apply it.
Rolling on its own also opens the selector.

- In Park at zero speed, the right side shows five previews. The orange
  row follows the cursor. A check marks the applied theme. Browsing the
  centre display also opens this list. It closes after nine seconds idle.
- In Drive, including S and M, the wheel shows one name and its position
  in the collection below the tachometer. A check marks the current theme.
  Turning the roller leaves the centre screen alone. The strip closes
  after 4.5 seconds of inactivity. A timeout or a second list press
  discards the highlighted choice. The full image list stays in Park.
- Changing between Park and Drive dismisses any open selection. Reverse,
  Neutral, unknown position, inconsistent Park and speed, stale speed,
  a renderer interruption or turning the switch off release the buttons.

The renderer reserves the list button, roller steps and roller press
together while the switch is on and the theme and signals are available.
Switch **Wheel menu** off for BMW media controls. Volume, phone, skip
and voice stay with BMW. Check the controls and gauge placement while
parked. Factory artwork can appear briefly as one theme replaces another.

Tap the wheel status near the top right of the gallery for help. For the
wheel shortcut the [iDrive7-apps Store source](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/mgu-repo.json)
provides **GPU renderer** (`idrive7-renderd` 2.1.20+) and **Controller gate**
(`mgu-inputgate` 1.3.0+). The gate loads at the next head-unit start.
Both renderers can be installed. The app tries the wheel-capable one first,
including its Store installation path. Do not uninstall the regular renderer.

The steering-wheel shortcut requires all three wheel notifications and
the [iDrive7-apps wheel gate](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/kit/runtime/wheel.js)
in its standalone renderer. The [Store renderer](https://github.com/robertnisipeanu/mgu-store/blob/main/native/mgu-render/PROTOCOL.md)
uses the same capability number for multitouch. The app checks the endpoint,
handshake and renderer acknowledgement before accepting wheel input.
Without confirmation, the wheel stays with BMW and the iDrive knob or
touchscreen still browses the list. No renderer or system service is
installed or modified by Cluster Themes.

The foreground page preloads preview images in the background. Fast turns
skip the slide animation, then the centre card sharpens once the knob
stops. Only changed rows of the cluster menu need to cross the socket
for a small movement. The cache is released when the gallery closes.

## Collection

| Design | Instrument layout |
| --- | --- |
| Christmas Wood | Original woodgrain dials, brass needles and garland |
| Koi Tide | Lacquer blue dials with gold wave crests, koi and jewel hubs |
| Apex | Twin angled bands, large white numerals and red edges |
| Orbital | Earth and Saturn pivots inside two orbital tracks |
| Minecraft | Block-built gauges with distinct gem pivots and live corner gauges |
| Monza | Horizontal speed strip opposite a single round tachometer |
| Escapement | Watch movements with two mechanical pivots |
| Touring | Low curves beneath the digital readings |
| Pixel Coast | Pixel-art palm trees, stepped bars and sunset pivots |
| Classic Blue | Deep blue circular instruments with polished rims |
| Witching Hour | Candlelit arches with carved pumpkin details |
| Flight Deck | Vertical tapes and framed flight-instrument readouts |
| Glacier | Sculpted ice edges with faceted hubs |
| Heritage | Amber illumination and inset digital windows |
| Track Tri-Stripe | Carbon surrounds and red needles |
| Stealth | Compact white readings and minimal horizontal scales |
| Sunset Drive | Twin horizon discs, warm scales and fine grid lines |

## Signals and limits

The gear readout shows **D3** for Drive, **S3** for automatic sport
and **M3** for manual when third gear is engaged. The letter can change
without a shift. It follows `MDrive.dataDisplayGearbox.displayProgramGearbox`
independently of the SPORT driving experience setting. Gear numbers still
come from VehicleInformation. Park, Reverse and Neutral take priority.
If the transmission program is unavailable, the app keeps the original
selector and gear display. A selector without a gear number shows just
the letter.

The app requests the cluster overlay only when enabled and a speed
sample has arrived in the last 2.5 seconds. The gate checks every 250 ms.
If the signal goes stale or an essential layer is refused, the app
withdraws the overlay. RPM also expires. Digital readouts use the latest
sample. The bars update on the same tick as the needles. If a bar file
is missing or invalid, the affected gauge keeps its pointer in all three modes.

Fuel uses the original 59 L assumption and range is converted from km
to miles. Both come from `KombiIF.statusRangeTankStatus`. Engine
temperature uses `CDS.statusEngineTemperature`, preferring oil with
coolant as a fallback. The display spans 50–150 °C, with COLD below
70 °C and HOT above 130 °C. These are display choices. Check the readings
against the factory cluster on your vehicle.

The centre map opening and BMW's bottom information row are transparent.
The existing mask can cover BMW's speed-limit sign. The app does not
reproduce that sign. The renderer shares picture memory between clients.
The build caps each theme at 10.67 MiB, based on Christmas Wood, including
both copies of the image data and the parked picker. Headroom also depends
on other running apps.

The owner confirmed the previous Christmas Wood build and switching on
the car, including opening the gallery in 0.4.3. After a reported failure to
launch 0.4.4, version 0.4.5 restored that page and isolated individual control
errors from tile registration. The 0.5.x builds keep that layout.

The car rejected the update from 0.4.4 to 0.5.0 with a `maxDiskUsage`
error and retained 0.4.4. Version 0.5.1 shares the identical calibration
maps, temperature animation and readout fonts in `assets/shared`. Each
theme loads only the files it uses. Shadows are built once from the glyph
masks when loading the theme. The package declares 25 MiB for the app.
The release check still tests against the older 20 MiB allowance. It
counts the linked files in 4 KiB blocks and reserves an additional 6 MiB
for the actual SDK, installation overhead and saved data. This is a test
margin. Only the car can verify the actual storage charge on update.

Tests use a desktop and a protocol simulator. The physical display, actual signal calibration, controller support, warning
behaviour and available memory still need to be checked in the vehicle.

## Editing and testing

The car runs Node 8. Keep runtime code in `src/` compatible with it.
The art tools run on a current desktop Node installation. The committed
`package/assets/` contains all images and fonts the car needs.

```sh
node tools/check.js
node tools/test_transmission.js
node tools/test_picker.js
node tools/test_browse.js
node tools/test_instruments.js
node tools/test_bars.js
node tools/test_modes.js
node tools/test_gallery.js
node --expose-gc tools/sim.js
node tools/link_sim.js ../../../mgu-store-ref
node tools/test_launch.js
node --expose-gc tools/sim.js --linked --background
node --expose-gc tools/sim.js --linked --startup --early-tap --slow-hmi --silent-entry
node --expose-gc tools/sim.js --linked --startup --case=reentry
node --expose-gc tools/sim.js --linked --startup --case=late-screen
node --expose-gc tools/sim.js --linked
node tools/build.js --no-assets --mgu-store ../../../mgu-store-ref
```

The simulator drives the app and its cluster client against a local
protocol stand-in. It covers page visibility, browsing without applying,
theme switching, missing data, settings and renderer restarts. Inspect
the captures in `sim-out/` for fit. The packaging command creates
a Store source archive. The installed app is linked on the head unit.

Run `node --expose-gc tools/drive_preview.js` on a desktop with the tools
installed to render a sequence at 30 fps in `sim-out/drive`. The sample
telemetry and map stay on the desktop.

To regenerate artwork, install the tools and run the full build. It
needs ffmpeg and the Barlow atlas in the adjacent `ref-idrive7-apps`
checkout. Pass `--fonts <kit/runtime/fonts>` to `tools/build_assets.js`
to select another copy. Static type was built on Windows with Segoe UI,
Arial, Arial Narrow, Georgia and Consolas.

```sh
npm ci --prefix tools
node tools/build.js --mgu-store ../../../mgu-store-ref
```

- `themes/*.json` holds the theme inputs. Illustrated sets use measured
  paths and hub coordinates in `assets/instruments/*.webp` source pixels.
  `tools/instruments.js` constructs the scale and its live path together.
  Christmas Wood keeps its original layout and corner gauge sources.
- `tools/build_assets.js` crops the transparent plates, builds the
  animated gauge resources and compiles the readouts. `tools/preview.js`
  and `tools/gallery_preview.js` run the cluster layers and gallery
  draw commands to produce previews and `sim-out/collection.jpg`.
  Run `node tools/build_modes.js` after rebuilding both previews. It stores
  only the differences for Needle only and Fill only in each `modes.bin`.
  A full asset build runs all three steps. The same build runs
  `tools/build_picker.js` to make the parked list and `wheel.png` with
  the compact rows. Regenerate them after changing the theme catalogue.
- `tools/rail_profiles.js` holds the measured channel outlines and colours.
  `tools/build_bars.js` combines these with the needle calibration and
  printed ticks into `bar_speed.bin` and `bar_rpm.bin`. Rebuild both after
  changing a plate or a scale. `src/bars.js` paints only changed regions
  of the existing plates. The original `level` parameters still inform
  the artwork generator for certain unlit tracks.
- `src/gauges.js` holds the three modes and pointer geometry.
  `src/car.js`, `src/cluster.js` and `src/themes.js` supply the readings,
  animate the instruments and control visibility. `src/gallery.js`
  manages both preview paths. `tools/gen_rhmi.js` builds the native page.
- The older `designer/index.html` presets can still be exported for
  experiments. Their output stays under `sim-out/designer/`.

The cluster client is covered by `lib/MPL-2.0.txt`. The screen renderer
client's MIT notice is in `package/assets/LICENSE.mgu-renderd`. The Barlow
SemiBold glyphs use the SIL Open Font License in
`package/assets/fonts/OFL-Barlow.txt`.
