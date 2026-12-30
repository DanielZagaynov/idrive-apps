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
const files = linker.untar(fs.readFileSync(tgz));
const bundle = files.find((f) => f.name === 'javascript/app.js');
assert(bundle && bundle.data.length > 0);
// Stage exactly the packaged JS and cover art with their on-unit relative
// paths. No environment variable may point at a working-tree asset instead.
const stage = path.join(out, 'installed');
fs.mkdirSync(path.join(stage, 'javascript'), { recursive: true });
fs.writeFileSync(path.join(stage, 'javascript', 'app.js'), bundle.data);
const art = path.join(stage, 'assets', 'library');
fs.mkdirSync(art, { recursive: true });
const covers = files.filter(f => /^assets\/library\/\d+\.bin$/.test(f.name));
const expected = fs.readdirSync(path.join(root, 'package', 'assets', 'library')).sort();
assert.deepStrictEqual(covers.map(f => path.basename(f.name)).sort(), expected);
for (const file of covers) {
    assert(file.data.equals(fs.readFileSync(path.join(root, 'package', file.name))));
    fs.writeFileSync(path.join(art, path.basename(file.name)), file.data);
}
const bytes = files.reduce((n, f) => n + f.data.length, 0);
assert(bytes < require('../package/package.json').oapAppSettings.maxDiskUsage);
console.log('Linked ' + stats.moduleCount + ' modules and ' + covers.length +
    ' images, ' + bytes + ' bytes using the Store test SDK.');
