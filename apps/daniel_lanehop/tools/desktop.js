'use strict';
// A private, self-contained simulator for a local browser. The phone or
// PC uses the same game modules as the car, without the SDK or vehicle I/O.
const fs = require('fs');
const path = require('path');
const { readBank } = require('./library_preview');
const { png } = require('./preview');
const root = path.resolve(__dirname, '..');
const modules = [
    'view',
    'draw',
    'models',
    'game',
    'catalog',
    'library',
    'art',
    'round',
    'driving',
    'puzzles',
    'sky',
    'sports',
    'shore'
];
const sources = modules
    .map(key => {
        const js = fs.readFileSync(path.join(root, 'src', key + '.js'), 'utf8');
        return JSON.stringify('./' + key + '.js') + ':function(module,require){\n' + js + '\n}';
    })
    .join(',\n');
const pictures = {};
for (const [id, img] of readBank().imageById) {
    pictures[id] = 'data:image/png;base64,' + png(img.data, img.w, img.h).toString('base64');
}
const page = fs
    .readFileSync(path.join(__dirname, 'desktop.html'), 'utf8')
    .replace('/* MODULES */', () => sources.replace(/<\/script/gi, '<\\/script'))
    .replace('/* PICTURES */', () => JSON.stringify(pictures));
const dest = path.join(root, 'sim-out', 'Games.html');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, page);
console.log('Wrote ' + dest + ' (' + (page.length / 1048576).toFixed(2) + ' MiB, offline).');
