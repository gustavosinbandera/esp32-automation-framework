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
function load(source, activate, pwmMask = 2) {
  const bytes = new TextEncoder().encode(source);
  const address = wasm._malloc(bytes.length);
  try {
    wasm.HEAPU8.set(bytes, address);
    return wasm._studio_load(address, bytes.length, 0, pwmMask, activate);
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

const { readFile } = await import('node:fs/promises');
const sequence = await readFile(new URL('./dist/secuencia-ciclica-8-salidas.json', import.meta.url), 'utf8');
const zeroMaskAddress = wasm._malloc(Buffer.byteLength(sequence));
try {
  const bytes = new TextEncoder().encode(sequence);
  wasm.HEAPU8.set(bytes, zeroMaskAddress);
  assert.equal(wasm._studio_load(zeroMaskAddress, bytes.length, 0, 0, 1), 1);
} finally {
  wasm._free(zeroMaskAddress);
}
assert.equal(wasm._studio_step(0, 0, 0), 1);
for (let ms = 10; ms <= 50000; ms += 10) {
  const high = ms === 1000 || ms === 5000 || ms === 30000;
  assert.equal(wasm._studio_step(ms, high ? 1 : 0, 0), 1);
  for (let i = 0; i < 8; i++) {
    const on = (ms >= 1000 + i * 2000 && ms < 17000) ||
      (ms >= 30000 + i * 2000 && ms < 46000);
    assert.equal(wasm._studio_duty(i), on ? 100 : 0, `t=${ms}, OUT ${i + 1}`);
  }
}
console.log('Studio WASM: dos ciclos completos con pulsos de 10 ms y apagado final.');

const twoOutputs = await readFile(new URL('../ejemplos/bucle-dos-salidas.json', import.meta.url), 'utf8');
const bytes = new TextEncoder().encode(twoOutputs);
const address = wasm._malloc(bytes.length);
try {
  wasm.HEAPU8.set(bytes, address);
  assert.equal(wasm._studio_load(address, bytes.length, 0, 0, 1), 1);
} finally {
  wasm._free(address);
}
for (const [time, input, expected] of [
  [0, 0, [0, 0, 0, 0]],
  [10, 1, [1, 1, 0, 0]],
  [20, 0, [0, 1, 0, 0]],
  [510, 0, [0, 1, 1, 0]],
  [2010, 0, [0, 1, 1, 1]],
  [16010, 0, [0, 0, 0, 0]],
  [16020, 1, [1, 1, 0, 0]],
]) {
  assert.equal(wasm._studio_step(time, input, 0), 1);
  assert.deepEqual(expected.map((_, index) => wasm._studio_signal(index)), expected);
  assert.equal(wasm._studio_duty(0), 100 * expected[3]);
  assert.equal(wasm._studio_duty(1), 100 * expected[2]);
}
console.log('Studio WASM: señales del lienzo comprobadas para el bucle de dos salidas.');

document.nodes[0].source = 'sensor';
document.nodes[0].ms = 10000;
assert.equal(load(JSON.stringify(document), 1), 1);
for (const [time, input, remaining, duty] of [
  [0, 0, 0, 0],
  [1, 1, 10000, 0],
  [5501, 1, 4500, 0],
  [5502, 0, 0, 0],
  [6000, 1, 10000, 0],
  [15999, 1, 1, 0],
  [16000, 1, 0, 35],
  [16001, 0, 0, 0],
]) {
  assert.equal(wasm._studio_step(time, input, 0), 1);
  assert.equal(wasm._studio_delay_remaining(1), remaining);
  assert.equal(wasm._studio_duty(1), duty);
}
console.log('Studio WASM: retardo de 10 s, cancelación y vencimiento comprobados.');

const repeated = {
  ...document,
  nodes: [
    { id: 'delay', op: 'on_delay', source: 'cycle', ms: 50 },
    { id: 'cycle', op: 'pulse_window', source: 'sensor', ms: 100, iterations: 3 },
    { id: 'sensor', op: 'input', channel: 1 },
  ],
};
assert.equal(load(JSON.stringify(repeated), 1), 1);
for (const [now, input, index, remaining, duty] of [
  [0, 1, -1, 0, 0], [10, 0, -1, 0, 0], [20, 1, 0, 50, 0],
  [70, 0, 0, 0, 35], [120, 1, -1, 0, 0],
  [130, 1, 1, 50, 0], [180, 0, 1, 0, 35], [230, 0, -1, 0, 0],
  [240, 0, 2, 50, 0], [290, 0, 2, 0, 35], [340, 0, -1, 0, 0],
  [350, 0, -1, 0, 0], [360, 1, 0, 50, 0],
]) {
  assert.equal(wasm._studio_step(now, input, 0), 1);
  assert.equal(wasm._studio_loop_iteration(1), index);
  assert.equal(wasm._studio_delay_remaining(2), remaining);
  assert.equal(wasm._studio_duty(1), duty);
}
repeated.nodes[1].iterations = 0;
assert.equal(load(JSON.stringify(repeated), 0), 0);
repeated.nodes[1].iterations = 1001;
assert.equal(load(JSON.stringify(repeated), 0), 0);
console.log('Studio WASM: tres iteraciones y rearmado guiados por las conexiones del programa.');

const comparisonProgram = {
  ...repeated,
  nodes: [
    { id: 'second_round', op: 'cycle_compare', source: 'cycle', metric: 'iteration', comparison: 'eq', target: 1 },
    { id: 'late', op: 'cycle_compare', source: 'cycle', metric: 'elapsed_ms', comparison: 'gte', target: 50 },
    { id: 'cycle', op: 'pulse_window', source: 'sensor', ms: 100, iterations: 2 },
    { id: 'sensor', op: 'input', channel: 1 },
  ],
  outputs: [
    { channel: 1, mode: 'digital', source: 'second_round' },
    { channel: 2, mode: 'pwm', duty_pct: 35, source: 'late' },
  ],
};
assert.equal(load(JSON.stringify(comparisonProgram), 1), 1, wasm.UTF8ToString(wasm._studio_error()));
for (const [now, input, iterationMatch, timeMatch] of [
  [0, 0, 0, 0], [10, 1, 0, 0], [59, 0, 0, 0], [60, 0, 0, 35],
  [110, 0, 0, 0], [120, 0, 100, 0], [170, 0, 100, 35], [220, 0, 0, 0],
]) {
  assert.equal(wasm._studio_step(now, input, 0), 1);
  assert.equal(wasm._studio_duty(0), iterationMatch);
  assert.equal(wasm._studio_duty(1), timeMatch);
}
comparisonProgram.nodes[0].source = 'sensor';
assert.equal(load(JSON.stringify(comparisonProgram), 0), 0);
assert.match(wasm.UTF8ToString(wasm._studio_error()), /nodes\[0\]\|source/);
console.log('Studio WASM: comparaciones de i y t, reinicio por vuelta y rechazo del cable booleano.');

const elapsedProgram = {
  ...document,
  nodes: [
    { id: 'threshold', op: 'cycle_compare', source: 'elapsed', metric: 'elapsed_ms', comparison: 'gte', target: 50 },
    { id: 'elapsed', op: 'elapsed_timer', source: 'enable', reset: 'restart', ms: 100, auto_reset: true },
    { id: 'enable', op: 'input', channel: 1 },
    { id: 'restart', op: 'input', channel: 2 },
  ],
  outputs: [
    { channel: 1, mode: 'digital', source: 'elapsed' },
    { channel: 2, mode: 'pwm', duty_pct: 35, source: 'threshold' },
    { channel: 3, mode: 'digital', source: 'restart' },
  ],
};
assert.equal(load(JSON.stringify(elapsedProgram), 1), 1);
for (const [time, input, done, reached, independent] of [
  [0, 1, 0, 0, 0], [50, 1, 0, 35, 0], [55, 3, 0, 0, 100],
  [65, 3, 0, 0, 100], [115, 1, 0, 35, 0], [165, 1, 100, 35, 0],
  [165, 1, 100, 35, 0], [175, 1, 0, 0, 0], [225, 1, 0, 35, 0], [226, 0, 0, 0, 0],
]) {
  assert.equal(wasm._studio_step(time, input, 0), 1);
  assert.deepEqual([0, 1, 2].map((index) => wasm._studio_duty(index)), [done, reached, independent]);
}
delete elapsedProgram.nodes[1].reset;
elapsedProgram.nodes[1].auto_reset = false;
assert.equal(load(JSON.stringify(elapsedProgram), 1), 1);
assert.equal(wasm._studio_step(0, 1, 0), 1);
assert.equal(wasm._studio_step(100, 1, 0), 1);
assert.equal(wasm._studio_step(200, 1, 0), 1);
assert.equal(wasm._studio_duty(0), 100);
console.log('Studio WASM: tiempo transcurrido, meta, reset, autorreinicio y rama independiente.');

const timingDemo = await readFile(new URL('./dist/prueba-temporizadores.json', import.meta.url), 'utf8');
assert.equal(load(timingDemo, 1, 0), 1);
for (const [time, inputs, expected] of [
  [0, 0, [0, 0, 0, 0]], [10, 1, [0, 0, 0, 0]], [710, 0, [0, 100, 0, 0]],
  [1010, 0, [0, 100, 0, 100]], [1110, 2, [0, 0, 0, 100]], [1120, 0, [0, 0, 0, 100]],
  [1810, 0, [0, 100, 0, 100]], [2710, 0, [100, 100, 0, 100]], [2720, 0, [0, 0, 0, 100]],
  [6010, 0, [0, 0, 0, 0]], [6020, 0, [0, 0, 100, 0]], [12020, 0, [0, 0, 0, 0]],
  [12030, 0, [0, 0, 0, 0]], [13030, 0, [0, 100, 0, 100]], [18030, 0, [0, 0, 0, 0]],
]) {
  assert.equal(wasm._studio_step(time, inputs, 0), 1);
  assert.deepEqual(expected.map((_, index) => wasm._studio_duty(index)), expected, `t=${time}`);
}
console.log('Studio WASM: ejemplo de temporizadores, cuatro salidas y tres vueltas comprobadas.');
