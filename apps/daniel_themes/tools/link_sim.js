'use strict';
/**
 * Exercise the same module resolution as an on-unit build, then run the
 * resulting JS with the simulator's three stand-ins. No BMW files needed.
 *   node tools/link_sim.js ../../../mgu-store-ref
 *   node tools/sim.js --linked
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const store = path.resolve(process.argv[2] || process.env.MGU_STORE || '../../../mgu-store-ref');
const linker = require(path.join(store, 'tools/oap_link.js'));
const synthetic = require(path.join(store, 'tools/test/synthetic_donor.js'));
const out = path.join(root, 'sim-out');
fs.mkdirSync(out, { recursive: true });

// Use the Store's synthetic Browserify prelude with test modules that
// reference the simulator's SDK stand-ins. Never install this test archive.
const fixture = synthetic.bundle();
const start = fixture.indexOf('({1:[function(');
assert(start > 0, 'Unexpected synthetic donor format');
const sdk = linker.readManifest(root).sdk;
const deps = {};
const modules = sdk.map((name, i) => {
    deps[name] = i + 2;
    return (i + 2) + ':[function(require,module,exports){module.exports=global.themeStubs[' + JSON.stringify(name) + '];},{}]';
});
modules.unshift('1:[function(require,module,exports){},' + JSON.stringify(deps) + ']');
const donor = path.join(out, 'synthetic.js');
fs.writeFileSync(donor, fixture.slice(0, start) + '({' + modules.join(',') + '},{},[1]);\n');
const tgz = path.join(out, 'simulation-only.tgz');
const stats = linker.build(root, tgz, { donors: [donor] });
const files = linker.untar(fs.readFileSync(tgz));
const bundle = files.find((f) => f.name === 'javascript/app.js');
assert(bundle && bundle.data.length > 0);
fs.writeFileSync(path.join(out, 'linked.js'), bundle.data);
console.log('Linked ' + stats.moduleCount + ' modules for simulation with the Store linker.');

// The car rejected 0.5.0 at install time even though an unlinked byte
// count fit. Budget for filesystem blocks and reserve 6 MiB for growth of
// the real SDK, staging and saved data against the OLD 20 MiB allowance.
// The reserve is a release regression test, not a measurement of BMW's SDK.
const MiB = 1024 * 1024;
const fileMap = new Map(files.map(f => [f.name, f.data]));
const pkg = JSON.parse(fileMap.get('package.json').toString('utf8'));
const limit = Math.min(20 * MiB, pkg.oapAppSettings.maxDiskUsage);
const raw = files.reduce((sum, f) => sum + f.data.length, 0);
const blocks = files.reduce((sum, f) => sum + 4096 * Math.ceil(f.data.length / 4096), 0);
assert(blocks + 6 * MiB <= limit, 'Linked package leaves too little room for an in-place update');
for (const dir of ['shared','music']) for (const name of fs.readdirSync(path.join(root, 'package/assets',dir))) {
    const key = 'assets/' + dir + '/' + name;
    assert(fileMap.has(key) && fileMap.get(key).equals(fs.readFileSync(path.join(root, 'package', key))),
        'Missing or changed asset in Store package: ' + key);
}
console.log('Linked test package: ' + (raw / MiB).toFixed(2) + ' MiB, ' + (blocks / MiB).toFixed(2) +
    ' MiB with 4 KiB blocks, ' + ((limit - blocks) / MiB).toFixed(2) + ' MiB below the prior limit.');
