'use strict';
// Store one copy per distinct set of bytes. Paths are relative to each
// theme directory, so the runtime only opens assets for the chosen theme.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function sharedAssets(root) {
    const folder = path.join(root, 'shared'), entries = new Map();
    fs.mkdirSync(folder, {recursive:true});
    function save(id, name, bytes) {
        const variants = entries.get(name) || [];
        for (const variant of variants) if (variant.bytes.equals(bytes)) return variant.file;
        const filename = name === 'glyphs.json.gz' || variants.length ? id + '_' + name : name;
        const file = '../shared/' + filename;
        fs.writeFileSync(path.join(folder, filename), bytes);
        variants.push({ file, bytes });
        entries.set(name, variants);
        return file;
    }
    function fonts(id, data) {
        return save(id, 'glyphs.json.gz', zlib.gzipSync(JSON.stringify(data), {level:9}));
    }
    return { save, fonts };
}

module.exports = { sharedAssets };
