'use strict';
// Inspect the actual native protocol, independently of the JS operation writer.
// The car renderer accepts either winding and triangles with a repeated vertex.
const sizes = { 1: 2, 2: 6, 4: 7, 15: 10, 18: 7 };

function inspect(words, images) {
    if (!(words instanceof Uint32Array) || words[0] !== 1) throw Error('Frame must begin with CLEAR');
    const f = new Float32Array(words.buffer, words.byteOffset, words.length);
    let faces = 0;
    for (let i = 0; i < words.length;) {
        const op = words[i],
            n = sizes[op];
        if (!n || i + n > words.length || (op === 1 && i !== 0)) throw Error('Invalid op ' + op + ' at word ' + i);
        for (let q = 1; q < n - 1; q++) {
            if (!Number.isFinite(f[i + q])) throw Error('Non-finite coordinate at ' + (i + q));
        }
        if (op === 2 && !(f[i + 3] > 0 && f[i + 4] > 0)) throw Error('Bad rect at ' + i);
        if (op===4 || op===18) {
            if (!(f[i+3]>0 && f[i+4]>0 && f[i+5]>=0)) throw Error('Bad round/image at '+i);
            if (op===18 && images && !images.has(words[i+6])) throw Error('Missing image '+words[i+6]);
            faces++;
        }
        if (op === 15) {
            let sign = 0;
            for (let k = 0; k < 4; k++) {
                const j = i + 1 + 2 * k,
                    l = i + 1 + ((2 * k + 2) % 8),
                    m = i + 1 + ((2 * k + 4) % 8);
                const cross = (f[l] - f[j]) * (f[m + 1] - f[l + 1]) - (f[l + 1] - f[j + 1]) * (f[m] - f[l]);
                if (Math.abs(cross) < 1e-6) continue;
                if (cross * sign < 0) throw Error('Non-convex QUAD at word ' + i + ' ' + Array.from(f.subarray(i + 1, i + 9)));
                sign = Math.sign(cross);
            }
            if (!sign) throw Error('Degenerate face at ' + i);
            faces++;
        }
        i += n;
    }
    if (faces < 1) throw Error('Expected a projected scene');
    return faces;
}
module.exports = inspect;
