# Crosstown Inputs 0.1.2

Optional iDrive 7 signal monitor for the center display. This build checks whether the head unit receives the data a parked game would need. It contains no game, cluster layer, remote control, diagnostic requests or vehicle commands. It never saves samples to disk or sends them off the head unit.

## Check steering torque

Choose **Check steering torque** while parked with the engine and drive-ready state off. Leave the wheel and pedals alone. The lookup searches the standard local iDrive 7 interface catalog for potential steering torque names. It reads metadata for fields with notifications or getters and follows their data types. It does not invoke any of the fields it finds, contact the steering controller or change permissions. The original two steering angle subscriptions are also checked for a numeric member with a matching name.

- **Possible torque** is a name match only. Photograph the field and member, then use **Next result** if offered.
- **Unverified member** means a matching numeric member arrived in a steering message. Its meaning and units still need verification. Neither diagnostic screen authorizes game input.
- **No named torque match** means no readable field matched the naming rules in the catalog checked. Abbreviated names or other interfaces can be missed.
- **Access denied** or **Catalog unavailable** means the app could not read the catalog. Leave the access settings alone. A local copy of the catalog can also be checked offline with the optional desktop tool below.

No reading is interpreted as torque just because it changes with steering angle. The Wheel A and B display uses counts relative to nominal center, with A byte-swapped and B in native order per the [iDrive 7 Live Data reference](https://github.com/cauliflowermossgrape/idrive7-apps/blob/0a5f8bb27199cd17b13198de098e7e539512096f/apps/live_data/signals.js). Calibration is provisional.

## Signal snapshot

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
    node tools/test_torque.js
    node tools/sim.js
    node tools/build.js --mgu-store <local-mgu-store-checkout>

Optional desktop check for an existing local file

    node tools/catalog.js <path-to-someip-interfaces.json>

The repository catalog builds the source on the head unit using its own SDK. The generated source archive and all SDK files stay outside Git.
