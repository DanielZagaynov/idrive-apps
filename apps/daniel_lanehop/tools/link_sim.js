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
    return (i + 2) + ':[function(require,module,exports){module.exports=global.laneHopStubs[' + JSON.stringify(name) + '];},{}]';
});
modules.unshift('1:[function(require,module,exports){},' + JSON.stringify(deps) + ']');
const donor = path.join(out, 'synthetic.js');
fs.writeFileSync(donor, fixture.slice(0, start) + '({' + modules.join(',') + '},{},[1]);\n');
const tgz = path.join(out, 'simulation-only.tgz');
const stats = linker.build(root, tgz, { donors: [donor] });
const bundle = linker.untar(fs.readFileSync(tgz)).find((f) => f.name === 'javascript/app.js');
assert(bundle && bundle.data.length > 0);
fs.writeFileSync(path.join(out, 'linked.js'), bundle.data);
console.log('Linked ' + stats.moduleCount + ' modules for simulation with the Store linker.');
