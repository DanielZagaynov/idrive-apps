'use strict';
function candidate(context, name) {
    const n = (context + ' ' + name).toLowerCase().replace(/[^a-z0-9]/g, '');
    const value = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!/torque|moment|stmom|strmom|trq|handkraft|lenkkraft/.test(value)) return false;
    if (!/steer|lenk|handwheel|handmoment|torsionbar|stmom|strmom|eps|fahrermoment/.test(n)) return false;
    return !/target|request|command|desired|setpoint|soll|tarstmom|tarqtastrmom|assisttorque|motortorque|enginetorque|crankshaft|wheelbrake|axletorque|torquelimit/.test(
        n
    );
}
module.exports = { candidate };
