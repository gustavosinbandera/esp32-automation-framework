import assert from 'node:assert/strict';
import createSimulator from './dist/simulator.mjs';

const wasm = await createSimulator();
const document = {
  schema_version: 1,
  board: { id: 'gps_io_v1', profile_version: 1 },
  nodes: [
    { id: 'delay', op: 'on_delay', source: 'sensor', ms: 500 },
    { id: 'sensor', op: 'input', channel: 1 },
  ],
  outputs: [{ channel: 2, mode: 'pwm', source: 'delay', duty_pct: 35 }],
};
function load(source, activate) {
  const bytes = new TextEncoder().encode(source);
  const address = wasm._malloc(bytes.length);
  try {
    wasm.HEAPU8.set(bytes, address);
    return wasm._studio_load(address, bytes.length, 0, 2, activate);
  } finally {
    wasm._free(address);
  }
}
assert.equal(load(JSON.stringify(document), 1), 1);
assert.equal(wasm._studio_step(0, 1, 0), 1);
assert.equal(wasm._studio_step(499, 1, 0), 1);
assert.equal(wasm._studio_duty(1), 0);
assert.equal(load(JSON.stringify({ ...document, outputs: [] }), 0), 1);
assert.equal(wasm._studio_step(500, 1, 0), 1);
assert.equal(wasm._studio_duty(1), 35);
assert.equal(wasm._studio_step(501, 0, 0), 1);
assert.equal(wasm._studio_duty(1), 0);
document.nodes[0].source = 'delay';
assert.equal(load(JSON.stringify(document), 1), 0);
assert.match(wasm.UTF8ToString(wasm._studio_error()), /\|nodes\[0\]\|/);
assert.equal(wasm._studio_step(502, 0, 0), 1);
console.log('Studio WASM: carga, temporizador, PWM y validación comprobados.');
