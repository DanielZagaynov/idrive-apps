'use strict';
/**
 * Offline checks of the app folder, before you push:
 *
 *  - mgu-app.json follows the rules the car's deploy tool applies (schema,
 *    id, x.y.z version, tree with package.json, modules, sdk), and
 *    package.json / rhmiData/application.json carry the same id and version;
 *  - package.json says mguHmi;
 *  - each module compiles (node --check) and requires only './<module>.js',
 *    the names in "sdk" and Node builtins; no syntax Node 8 lacks (?. ??);
 *  - for ID7 and ID8: application.xml and uiDescription.json name the same
 *    containers and components, ids are unique, no ParentState on iDrive 8,
 *    and every state and component name src/*.js uses exists;
 *  - every string id the screens and the tile use has a text in en_GB.json;
 *  - the tile icon is a PNG of at most 128 KiB.
 *
 *   node tools/check.js
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const builtins = require('module').builtinModules || Object.keys(process.binding('natives'));

const APP = path.join(__dirname, '..');
const errors = [];
const fail = (msg) => errors.push(msg);
const readJson = (rel) => {
    try {
        return JSON.parse(fs.readFileSync(path.join(APP, rel), 'utf8'));
    } catch (e) {
        fail(`${rel}: ${e.code === 'ENOENT' ? 'missing' : 'does not parse'}`);
        return null;
    }
};

const m = readJson('mgu-app.json') || {};
if (m.schema !== 1) fail('mgu-app.json: schema is not 1');
if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(m.id || '')) fail(`mgu-app.json: bad id ${m.id}`);
if (!/_/.test(m.id || '')) fail(`mgu-app.json: id ${m.id} has no prefix (acme_gauges)`);
if (!/^\d+\.\d+\.\d+$/.test(m.version || '')) fail(`mgu-app.json: version is not x.y.z: ${m.version}`);
const tree = m.tree || 'package';
const pkg = readJson(`${tree}/package.json`) || {};
if (pkg.name !== m.id || pkg.version !== m.version) {
    fail(`${tree}/package.json is ${pkg.name}@${pkg.version}, not ${m.id}@${m.version}`);
}
if (!Array.isArray(pkg.mguHmi) || !pkg.mguHmi.length || !pkg.mguHmi.every((h) => h === 'ID7' || h === 'ID8')) {
    fail(`${tree}/package.json: mguHmi must be ["ID7"], ["ID8"] or both`);
}
if (fs.existsSync(path.join(APP, tree, 'javascript', 'app.js'))) {
    fail(`${tree}/javascript/app.js exists: the build writes it, never commit it`);
}
if (fs.existsSync(path.join(APP, tree, 'node_modules', 'oap-sdk'))) {
    fail(`${tree}/node_modules/oap-sdk exists: the SDK must not be in the repository`);
}
const lock = readJson(`${tree}/npm-shrinkwrap.json`);
if (!lock || lock.name !== m.id || lock.version !== m.version) fail('npm-shrinkwrap.json must match mgu-app.json');
const appJson = readJson(`${tree}/rhmiData/application.json`);
const application = (appJson && appJson.application) || {};
if (application.name !== m.id || application.version !== m.version) {
    fail(`rhmiData/application.json is ${application.name}@${application.version}, not ${m.id}@${m.version}`);
}

/* ---- modules ---- */
const modules = Array.isArray(m.modules) ? m.modules : [];
const sdk = Array.isArray(m.sdk) ? m.sdk : [];
if (!modules.length) fail('mgu-app.json: modules is empty');
if (!sdk.length) fail('mgu-app.json: sdk is empty');
// The Store indexes exact basenames, including the extension. Node's
// module resolver would quietly allow imports the head unit rejects.
const moduleNames = modules.map((f) => `./${path.basename(f)}`);
if (new Set(moduleNames).size !== modules.length) fail('Duplicate app module basename');
const sources = {};
modules.forEach((rel) => {
    const file = path.join(APP, rel);
    if (!fs.existsSync(file)) {
        fail(`module ${rel} is missing`);
        return;
    }
    const src = fs.readFileSync(file, 'utf8');
    sources[rel] = src;
    const r = cp.spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (r.status !== 0) fail(`${rel} does not compile:\n${r.stderr}`);
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"/g, '""');
    if (/\?\.[^\d]|\?\?/.test(code)) fail(`${rel}: uses ?. or ?? (the head unit runs Node 8)`);
    const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    let hit;
    while ((hit = re.exec(src))) {
        const name = hit[1];
        const ok = sdk.indexOf(name) >= 0 || builtins.indexOf(name) >= 0 ||
            moduleNames.indexOf(name) >= 0;
        if (name.startsWith('./') && hit[0] !== `require('${name}')`) fail(`${rel}: use a literal single-quoted import for the Store linker`);
        if (!ok) fail(`${rel}: require('${name}') is not a module, an sdk name or a Node builtin`);
    }
});

/* ---- screens ---- */
const texts = readJson(`${tree}/rhmiData/variantGroups/Common/texts/en_GB.json`) || {};
/* Screen names in src: 'ST_...' states and '<name>...' components, <name>
 * being the id after its prefix (daniel_hello: helloStatus). */
const short = String(m.id || '').replace(/^[^_]*_/, '').replace(/[^A-Za-z0-9]/g, '');
const nameRe = new RegExp(`^(ST_\\w+|${short}[A-Z]\\w*)$`);
const used = new Set();
Object.keys(sources).forEach((rel) => {
    (sources[rel].match(/'\w+'/g) || []).map((s) => s.slice(1, -1))
        .filter((n) => nameRe.test(n)).forEach((n) => used.add(n));
});
const hmis = Array.isArray(pkg.mguHmi) ? pkg.mguHmi : [];
const namesByHmi = {};
hmis.forEach((hmi) => {
    const dir = `${tree}/rhmiData/uiDescriptions/${hmi}`;
    const ui = readJson(`${dir}/uiDescription.json`);
    let xml = '';
    try {
        xml = fs.readFileSync(path.join(APP, dir, 'application.xml'), 'utf8');
    } catch (e) {
        fail(`${dir}/application.xml: missing`);
    }
    if (!ui) return;
    const ids = [];
    const names = new Set();
    const xmlIds = new Set((xml.match(/<(?:container|component|layoutGroup) id="(\d+)"/g) || []).map((s) => /"(\d+)"/.exec(s)[1]));
    (xml.match(/<layoutGroup id="(\d+)"/g) || []).forEach((s) => ids.push(/"(\d+)"/.exec(s)[1]));
    Object.keys(ui.containers || {}).forEach((cid) => {
        const c = ui.containers[cid];
        ids.push(cid);
        names.add(c.name);
        if (!xmlIds.has(cid)) fail(`${dir}: container ${cid} (${c.name}) is not in application.xml`);
        if (hmi === 'ID8' && c.properties && c.properties.ParentState) fail(`${dir}: ${c.name} has a ParentState (iDrive 8 refuses it)`);
        Object.keys(c.components || {}).forEach((id) => {
            const comp = c.components[id];
            ids.push(id);
            names.add(comp.name);
            if (!xmlIds.has(id)) fail(`${dir}: component ${id} (${comp.name}) is not in application.xml`);
            if (!Array.isArray(comp.rows) || comp.rows.length !== 1) fail(`${dir}: ${comp.name} must have one row`);
            (comp.rows || []).forEach((row) => Object.keys(row).forEach((cell) => {
                const v = row[cell];
                if (v && v.type === 'StringId' && !Object.prototype.hasOwnProperty.call(texts, v.value)) {
                    fail(`${dir}: ${comp.name}.${cell} uses ${v.value}, which en_GB.json lacks`);
                }
            }));
        });
    });
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (dup.length) fail(`${dir}: ids used twice: ${[...new Set(dup)].join(', ')}`);
    namesByHmi[hmi] = names;
});
used.forEach((name) => {
    if (!hmis.some((hmi) => namesByHmi[hmi] && namesByHmi[hmi].has(name))) {
        fail(`src uses '${name}', which no uiDescription names`);
    }
});
hmis.forEach((hmi) => {
    if (!namesByHmi[hmi]) return;
    used.forEach((name) => {
        if (!namesByHmi[hmi].has(name) && !/HmiID8$/.test(name)) fail(`uiDescriptions/${hmi} lacks '${name}', which src uses`);
    });
});

/* ---- the tile ---- */
(application.entryPoints || []).forEach((ep) => {
    if (!Object.prototype.hasOwnProperty.call(texts, ep.textId)) fail(`entry point textId ${ep.textId} is not in en_GB.json`);
    const icon = path.join(APP, tree, 'rhmiData', 'variantGroups', 'Common', 'images', ep.icon || '');
    if (!ep.icon || !fs.existsSync(icon)) {
        fail(`entry point icon ${ep.icon} is missing (node tools/make_icon.js)`);
    } else {
        const buf = fs.readFileSync(icon);
        if (buf.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') fail(`${ep.icon} is not a PNG`);
        if (buf.length > 128 * 1024) fail(`${ep.icon} is ${buf.length} bytes, over 128 KiB`);
    }
});
if (!(application.entryPoints || []).length) fail('rhmiData/application.json has no entry point (tile)');

/* ---- offline library assets ---- */
if (!pkg.files || pkg.files.indexOf('assets') < 0) fail('package files must include assets');
try {
    const { catalog } = require('../src/catalog.js');
    const { dimensions } = require('../src/covers.js');
    const zlib = require('zlib');
    const folder = path.join(APP, tree, 'assets', 'library');
    const expected = [501, 502, 503];
    for (const game of catalog) expected.push(game.art, game.art + 100, game.art + 200);
    if (catalog.length !== 12 || new Set(catalog.map(g => g.id)).size !== catalog.length ||
        new Set(expected).size !== expected.length) fail('unexpected or duplicate game ids');
    const names = expected.map(n => n + '.bin').sort();
    if (names.join() !== fs.readdirSync(folder).sort().join()) fail('artwork does not match the game list');
    let bytes = 0;
    for (const id of expected) {
        const file = fs.readFileSync(path.join(folder, id + '.bin'));
        const [w, h] = dimensions(id);
        const size = w * h * 4 + 20;
        if (file.length < 9 || file.length > 1500000 || file.readUInt32LE(0) !== w || file.readUInt32LE(4) !== h) {
            fail('bad image header ' + id);
            continue;
        }
        const raw = zlib.inflateSync(file.slice(8), { maxOutputLength: size });
        if (raw.length !== size || !raw.slice(0, 20).equals(Buffer.alloc(20))) fail('bad image payload ' + id);
        if (id < 200) {
            for (let i = 23; i < raw.length; i += 4) {
                if (raw[i] !== 255) { fail('expected opaque card ' + id); break; }
            }
        }
        bytes += size;
    }
    if (bytes > 22 * 1048576) fail('decoded library assets exceed 22 MiB');
} catch (e) { fail('library artwork: ' + e.message); }

if (errors.length) {
    console.error(errors.map((e) => `FAIL ${e}`).join('\n'));
    process.exitCode = 1;
} else {
    console.log(`ok: ${m.id}@${m.version}, ${modules.length} module(s), screens for ${hmis.join(' and ')}`);
}
