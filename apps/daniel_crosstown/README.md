# Crosstown Inputs 0.1.1

Optional iDrive 7 signal monitor for the center display. This build checks whether the head unit receives the data a parked game would need. It contains no game, cluster layer, remote control, diagnostic requests or vehicle commands. It never saves samples to disk or sends them off the head unit.

## First check

With the vehicle secured in Park, parking brake applied, drive-ready off and the engine off, open **Crosstown Inputs** from the Store after installation. Leave the controls alone. Wait a few seconds, then choose **Signal snapshot**. Photograph that screen and then choose **Vehicle signals** for the second photo. Do not start the engine or turn the wheel against resistance to obtain readings.

The snapshot freezes receipt status when selected. Select **Back to overview** and take another snapshot to refresh it. The two gear sources are selector stage and powertrain selection. The parking brake is separate from the foot brake. Wheel A and B are separate steering angle feeds and may duplicate each other. Span is the largest valid reading minus the smallest, in raw counts. A small span can be sensor noise. A zero span means every accepted reading for that feed was identical. A subscription with no samples displays **no packets**. A sample rejected by the decoder shows **invalid** or **bad**, with a short reason or the reported code. No missing or invalid value is converted to zero.

- **seen** means a valid sample arrived less than 2.5 seconds ago.
- **old** means a sample arrived earlier. Some fields report only changes.
- **none** means no sample has arrived during this session. This does not prove that the sensor is absent.
- **invalid** means a value arrived that this version could not interpret.

The overview shows live signed wheel angle counts and accelerator counts only when recent readings agree on Park, zero speed, zero engine RPM, engine status off, applied parking brake and the candidate standby state WOHNEN. Missing or conflicting information hides the live readings. These are observations only. Never use the app to determine whether the vehicle is safe to operate. Peak is the highest number of valid notifications in a rolling second for the displayed source, capped at 500. It is not a guaranteed sample rate.

**Reset sample counts** clears input history. Leaving the page clears all observations. While visible, the app requests speed, RPM, engine status and parking brake once per second and listens for changes to the listed attributes. Steering torque and foot-brake pressure have no verified mapping here. No buttons or vehicle controls are captured.

## Development

Run these commands in this folder. The simulator uses an SDK stand-in. Hardware behavior still needs verification.

    node tools/test.js
    node tools/sim.js
    node tools/build.js --mgu-store <local-mgu-store-checkout>

The repository catalog builds the source on the head unit using its own SDK. The generated source archive and all SDK files stay outside Git.
