# Cluster Themes for iDrive 7

Cluster Themes draws instruments over the 1920 × 720 cluster using the
`panel` target of **Cluster renderer**. The Store builds the app from
this directory. Version 0.6.0 keeps the existing selection and settings,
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
Rolling on its own also opens the selector unless Liked Songs is enabled.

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

### Liked Songs (optional companion, 0.6.0)

**List still opens themes.** With **Wheel menu** and **Liked Songs**
enabled, roll without pressing List to see the current track on the
top line and a selection below. Roll again to browse. Press the roller
to play the highlighted track on the phone you confirmed. Scrolling
alone never starts playback. The three-line button switches directly
back to the theme list. The music row closes after 4.5 seconds in Drive
or 9 seconds in Park. The center display can be on a different app.

The companion is experimental. It uses Spotify's
[saved tracks](https://developer.spotify.com/personal/documentation/web-api/reference/get-users-saved-tracks),
[playback state](https://developer.spotify.com/personal/documentation/web-api/reference/get-information-about-the-users-current-playback)
and [playback controls](https://developer.spotify.com/personal/documentation/web-api/reference/start-a-users-playback)
in a personal browser session. The iPhone and CarPlay handle audio.
This does not expose Spotify's library through CarPlay. The companion
requires a **live browser with internet and an SSH connection to the
car** for the entire session. A home computer going out of range or a
phone locking and suspending its browser or SSH app can break the
connection. Setting up a PC once does not keep it working on the road.
The BMW's Store connection alone cannot replace the companion.

#### First setup while parked

1. With Spotify Premium, create a personal Web API app in the
   [Spotify Dashboard](https://developer.spotify.com/dashboard). Use
   `http://127.0.0.1:43827/callback` as the exact
   [redirect URI](https://developer.spotify.com/personal/documentation/web-api/concepts/redirect_uri).
   Keep the client ID handy. Never enter a client secret, password or
   token into Cluster Themes or its companion.
2. Start Spotify on the iPhone connected to CarPlay. Open Cluster Themes
   in Park, enable **Wheel menu**, and wait for **Wheel menu ready**.
   Tap **Liked Songs** at the top left, then **Pair companion**.
   You can also tilt the iDrive knob down four times from Apply and press.
   The six-digit code is valid for five minutes. Leaving the page or
   shifting out of Park before pairing cancels it.
3. On a computer that can already SSH into your BMW, run
   `node tools/music_tunnel.js` from this folder. Enter your existing
   SSH alias or user@host and optional port. The helper uses OpenSSH
   and opens the companion in your browser. Keep the terminal open.
   Alternatively, use a local forward in your SSH client. Forward local
   127.0.0.1 port 43827 to 127.0.0.1 port 43827 on the BMW. For example,
   replace `your-bmw-alias` with your existing connection name.

   ```sh
   ssh -N -T -o ExitOnForwardFailure=yes -L 127.0.0.1:43827:127.0.0.1:43827 your-bmw-alias
   ```

4. Open `http://127.0.0.1:43827/` in the browser **on the device
   running that forward**. Enter your Spotify client ID. Sign in on
   Spotify's own page, check that the correct phone appears and enter
   the code shown in the car. An SSH client on a phone would have to
   keep forwarding while the browser is active. iPhone background use
   and compatibility with individual SSH clients are unverified.
5. In Cluster Themes select **Enable roller**, then **Back to gallery**.
   Test the controls in Park. Verify that a bare turn shows the correct
   current track and a press selects only the highlighted song. Selecting
   a single track may replace the Spotify queue. There is no automatic
   transfer to another player. If the active phone changes, select the
   original phone in Spotify or reconnect.

To return to theme browsing, use **Liked Songs → Turn off & disconnect**
in Park or **Disconnect** in the companion. To restore BMW media
controls for both the roller and List, disable **Wheel menu**. Close
the SSH forward with Ctrl+C when finished. A new session is needed after
an app restart or the browser closes. If the companion is inactive for
14 seconds it pauses. After two minutes offline the link expires.
An expired code or session can be replaced in Park.

#### Data and permissions

The listener starts only after **Pair companion** and binds to the BMW's
loopback interface. It requires the pairing code, same-origin browser
requests and a session key. Never expose this port on the local network
or the public internet. The browser uses OAuth authorization code with
PKCE and three scopes, `user-library-read`, `user-read-playback-state`
and `user-modify-playback-state`. A one-use code passes through the
local callback. The browser alone exchanges it at Spotify and keeps
access and refresh tokens in memory. The browser displays album art
and links to the original tracks. Its song cache reuses up to three
50-track pages for one minute. The car receives a small display mask
and keeps a local preference. It does not store song lists, account
tokens, passwords or music. To revoke the grant entirely, use
[Spotify account apps](https://www.spotify.com/account/apps/).

This is an independent personal companion. No Spotify or BMW endorsement
is implied. The white Spotify artwork in `assets/music` comes from the
[Spotify branding kit](https://developer.spotify.com/personal/documentation/design).
The browser and car tests use synthetic data. Real Spotify login,
the SSH tunnel and vehicle behavior need an in-car check.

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
node tools/test_music.js
node tools/test_spotify.js
node --expose-gc tools/sim.js
node tools/link_sim.js ../../../mgu-store-ref
node tools/test_launch.js
node --expose-gc tools/sim.js --linked --background
node --expose-gc tools/sim.js --linked --music --no-shots
node --expose-gc tools/sim.js --linked --startup --early-tap --slow-hmi --silent-entry
node --expose-gc tools/sim.js --linked --startup --case=reentry
node --expose-gc tools/sim.js --linked --startup --case=late-screen
node --expose-gc tools/sim.js --linked
node tools/build.js --no-assets --mgu-store ../../../mgu-store-ref
```

Run `tools/test_spotify.js` with Node 20 or newer. The optional
`node tools/test_music_ui.js` needs desktop Playwright Core and a
Chrome executable selected with `CHROME_PATH`. It intercepts every
external request and uses a temporary listener on 127.0.0.1 port 43827.
Close any existing pairing tunnel first. The installer and car run
without Playwright. Add `--no-shots` for slower hosts to skip desktop
PNG encoding during signal timing checks.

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
