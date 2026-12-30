'use strict';
const fs = require('fs');
const { readStream, pages } = require('../src/torque.js');
if (!process.argv[2]) throw Error('Supply an existing local catalog file');
readStream(fs.createReadStream(process.argv[2], { encoding: 'utf8', highWaterMark: 32768 }), (error, data) => {
    if (error) process.exitCode = 1;
    pages(error, data).forEach((p) => console.log(p.join(' | ')));
});
