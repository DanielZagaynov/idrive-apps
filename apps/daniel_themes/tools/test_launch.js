'use strict';
// Run after tools/link_sim.js. Test each startup in a new app process.
// Use the same Node runtime for both this script and its children.
const { spawnSync } = require('child_process');
const path = require('path');
const cases = [[], ['--early-tap'], ['--slow-hmi'], ['--silent-entry'],
    ['--early-tap','--slow-hmi','--silent-entry']];
for (const name of ['reentry','visibility','late-screen','busy-screen','pending-init','busy-map','retry','stack','cancel',
    'cached-page','missing-control','busy-control','legacy-off','legacy-on','saved-fill','saved-needle','bad-mode']) {
    cases.push(['--case=' + name]);
}
for (const args of cases) {
    const run = spawnSync(process.execPath, ['--expose-gc',path.join(__dirname,'sim.js'),'--linked','--startup'].concat(args),
        { encoding:'utf8',timeout:12000 });
    const name = args.join(' ') || 'cold tile';
    if (run.error || run.status !== 0 || !/^  ok\s*$/m.test(run.stdout)) {
        console.error(run.stdout,run.stderr);
        throw run.error || new Error(name + ' failed');
    }
    console.log('ok  ' + name);
}
console.log('Passed all ' + cases.length + ' launch cases.');
