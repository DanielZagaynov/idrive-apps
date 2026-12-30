# Crosstown Inputs 0.2.0

Optional iDrive 7 signal monitor for the center display. This build checks whether the head unit receives the data a parked game would need. It contains no game, cluster layer, remote control, diagnostic requests or vehicle commands. It never saves samples to disk or sends them off the head unit.

## Quick pedal check

Opening the app does not start vehicle polling. Use the tester only when the car is already parked with the parking brake applied, drive-ready and engine off. Skip the check if there is a battery warning. Do not keep the head unit awake for testing.

Select **Quick pedal check** once and leave the pedals alone. The first screen combines the accelerator access mode and last reading, recent DSC brake codes, a single A4A read and any A4A notifications, and the observed vehicle state. One photo captures all four rows. The result is a frozen snapshot. A question mark means unknown.

The quick check has a seven-second limit. It skips steering and wheel-button setup, looks for the declared read options in a single pass through local definitions, and makes at most one A4A snapshot request. It refreshes speed and engine status while waiting. The accelerator and DSC brake remain notification-only in this app. Neither a missing message nor an unlabeled code establishes whether a pedal is pressed.

When the result appears, the app stops polling and clears its sample buffers. It keeps the four displayed strings for 30 seconds or until dismissed. Leaving the app, a conflicting vehicle-state notification, or **Clear result** removes the snapshot. The SDK can still deliver passive notifications. These limits apply only to this app and do not control the head unit's power state.

## Optional diagnostics

**Start diagnostics (30 s)** opens the earlier detailed screens for a single, time-limited session. The session stops automatically even if a page is left open. Closing the app stops it sooner. The quick check is enough for a first snapshot.

### Pedal readings

For a single photo covering both access and readings, choose **Check pedal sources** first. After the lookup finishes, select **Pedal readings**. The first line includes the gas access mode when it fits. Otherwise look on the second page.

In a manual session, leave both pedals untouched. Select **Pedal readings** once the vehicle status is available. **More pedal data** shows details from that same instant. Select **Back to overview** and **Pedal readings** again to refresh. There is no need to run the name search again.

The first screen shows the actual accelerator angle in raw counts, its raw qualifier and two sources of driver braking status. **DSC brake** uses the stabilization management message. **A4A read** shows the reply to a single request for the infotainment field, alongside the last notification if available. Both may relay the same source. **Msgs** counts received notifications, even repeated or invalid ones. **Changes** counts differences between consecutive readable statuses, including any changes in validity. Neither count indicates pedal travel, pressure or how many times someone pressed a pedal.

Opening **Pedal readings** requests a snapshot only once. A reply may contain a cached value. It never increments the notification counters or changes the vehicle-state checks. The display waits up to 1.5 seconds. A timeout, failed request or missing member is reported separately. A request that is still outstanding prevents another request to that field. Switching pages or leaving the app discards late results.

**No packets** means no notification has arrived since opening or resetting. **No member** means the notification lacked the expected field. An invalid gas reading such as 4095 is never treated as zero. **Old** means the last message was at least 2.5 seconds old at capture or the clock moved backwards. A raw count within 0 to 4000 still needs a meaningful qualifier and independent confirmation. The virtual value, gradient and message counter on the second screen are raw context only.

The snapshot requires recent zero speed and engine off and refuses known conflicting vehicle states. A missing RPM or parking brake reading still blocks the live overview. This tool cannot confirm that the vehicle is secure. No pedal is mapped to gameplay.

**DSC recent** shows up to six successive distinct status values, oldest to newest. Repeated messages do not fill the list. A missing or unreadable value breaks the sequence. This line replaces the empty qualifier when gas has no packets. When gas is present and DSC changes, look on **More pedal data**. A4A notification changes appear after **msg** in the A4A row. Both histories clear on reset or leaving the app.

## Check pedal sources

Select **Check pedal sources** with the same parked conditions and leave the pedals untouched. This reads the local interface definitions for the three fields in the pedal snapshot. **Notify only** means the catalog lists notifications without a separate read operation. **Read + notify** means both are declared. A declared read operation does not establish that a current value is available. The gas row is second so it stays visible when the menu scrolls.

The last row looks for an explicit label for the received DSC code in the exact member definition or its referenced type. **No confirmed label** means the lookup could not establish an unambiguous label. The tester never guesses from numeric order. This check stores just the small definitions in memory and does not retain any vehicle samples when the app is hidden. Choose **Back to overview** and reopen the check to compare a new snapshot with the cached definitions.

## Find pedal signals

Version 0.1.5 adds an optional local name search. While secured in Park, with the parking brake set, drive-ready off and the engine off, leave both pedals untouched. Select **Find pedal signals**, wait for the summary and use **Next pedal signal** to review candidates. If the app has no fresh zero-speed and engine-off readings it stops or waits. Do not start the engine to obtain data.

The names come from the head unit's interface metadata. The search checks readable fields, events and directly referenced member names. It does not contact the brake or engine controllers. A brake light, pressure or switch match is listed separately as a **Brake proxy**. It cannot establish foot-pedal travel. Names are leads only. A result of zero can miss abbreviations and nested types. The gas reference is a cross-check for the existing accelerator subscription. No live control is enabled by a match.

The search runs only when selected, using two throttled passes in 16 KiB chunks and bounded name lists. It cancels on hide, when switching checks or after 30 seconds. The summary is cached in memory for the current process. The original full graph analysis remains desktop only.

## Wheel and pedals

With the vehicle parked, parking brake applied, drive-ready off and engine off, keep the wheel, paddles and pedals still. Roll the right-hand steering-wheel thumbwheel one notch each way. Factory functions remain enabled. Use the iDrive controller to choose **Wheel and pedals**, then **Pedal details**. If the factory menu opens, let it close. The app resets its observations when hidden.

The first screen counts right roller steps in each direction, roller clicks and steering menu presses using the [ID7 wheel reference](https://github.com/cauliflowermossgrape/idrive7-apps/blob/0a5f8bb27199cd17b13198de098e7e539512096f/kit/runtime/wheel.js). The three new subscriptions receive notifications only. Nothing suppresses or remaps normal controls. Counts describe the received messages and can include repeats.

The pedal page reports accepted accelerator samples, raw range and rejected samples. Invalid data does not count as a released pedal. There is no verified foot brake or paddle feed. The tester looks for explicit names in the messages it already receives, including one level of nested fields. **No named input** means no candidate was observed in that subset. **Next signal** shows any unverified name and its change count. Gear changes, parking brake state and deceleration are never substitutes for a physical press. No gameplay is enabled.

## Stability check

Version 0.1.3 moved the full catalog lookup to the desktop tool, keeps a fixed rolling buffer for input timings, and limits the HMI to one outstanding write per component. It handles app status readiness and visibility changes. No extra permissions or higher process limits are needed.

When live inputs are hidden, the overview includes a session number (the app process ID). If iDrive unexpectedly returns to its menu, compare the number on the next launch. A different number indicates a new process. A matching number suggests the original process survived. This does not identify why iDrive left the screen.

## Check steering torque

While parked with drive-ready and engine off, choose **Check steering torque**. Leave the wheel and pedals alone. The screen checks the two existing steering messages for a numeric member whose name suggests torque. No additional services are contacted. The result is a snapshot. **No torque member observed** applies only to these feeds, and **Unverified member** requires separate confirmation of meaning and units.

No reading is interpreted as torque just because it changes with steering angle. The Wheel A and B display uses counts relative to nominal center, with A byte-swapped and B in native order per the [iDrive 7 Live Data reference](https://github.com/cauliflowermossgrape/idrive7-apps/blob/0a5f8bb27199cd17b13198de098e7e539512096f/apps/live_data/signals.js). Calibration is provisional.

## Signal snapshot

With the vehicle secured in Park, parking brake applied, drive-ready off and the engine off, choose **Start diagnostics (30 s)**. Leave the controls alone. Wait a few seconds, then choose **Signal snapshot**. **Vehicle signals** shows the second page. Do not start the engine or turn the wheel against resistance to obtain readings.

The snapshot freezes receipt status when selected. Select **Back to overview** and take another snapshot to refresh it. The two gear sources are selector stage and powertrain selection. The parking brake is separate from the foot brake. Wheel A and B are separate steering angle feeds and may duplicate each other. Span is the largest valid reading minus the smallest, in raw counts. A small span can be sensor noise. A zero span means every accepted reading for that feed was identical. A subscription with no samples displays **no packets**. A sample rejected by the decoder shows **invalid** or **bad**, with a short reason or the reported code. No missing or invalid value is converted to zero.

- **seen** means a valid sample arrived less than 2.5 seconds ago.
- **old** means a sample arrived earlier. Some fields report only changes.
- **none** means no sample has arrived during this session. This does not prove that the sensor is absent.
- **invalid** means a value arrived that this version could not interpret.

The overview shows live signed wheel angle counts and accelerator counts only when recent readings agree on Park, zero speed, zero engine RPM, engine status off, applied parking brake and the candidate standby state WOHNEN. Missing or conflicting information hides the live readings. These are observations only. Never use the app to determine whether the vehicle is safe to operate. Peak is the highest number of valid notifications in a rolling second for the displayed source, capped at 500. It is not a guaranteed sample rate.

**Reset sample counts** clears input history. Leaving the page clears all observations. During the optional 30-second diagnostic session, the app requests speed, RPM, engine status and parking brake once per second and listens for changes to the listed attributes. Steering torque and foot-brake pressure have no verified mapping here. No buttons or vehicle controls are captured.

## Development

Run these commands in this folder. The simulator uses an SDK stand-in. Hardware behavior still needs verification.

    node tools/test.js
    node tools/test_controls.js
    node tools/test_pedals.js
    node tools/test_readings.js
    node tools/test_sources.js
    node tools/test_snapshot.js
    node tools/test_quick.js
    node tools/test_torque.js
    node tools/sim.js
    node tools/soak.js
    node tools/build.js --mgu-store <local-mgu-store-checkout>

Optional desktop check for an existing local file

    node tools/catalog.js <path-to-someip-interfaces.json>
    node tools/controls_catalog.js <path-to-someip-interfaces.json>

The repository catalog builds the source on the head unit using its own SDK. The generated source archive and all SDK files stay outside Git.
