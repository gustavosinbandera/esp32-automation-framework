import createSimulator from './simulator.mjs';
import './board.mjs';
import { createDiagram } from './diagram.mjs';

const $ = (id) => document.getElementById(id);
const encoder = new TextEncoder();
const limit = 16 * 1024;
const channelCount = 8;
const tick = 10;
const types = {
  literal: ['Constante', { value: false }],
  input: ['Entrada digital', { channel: 1 }],
  adc_at_least: ['Umbral ADC', { threshold_raw: 2048 }],
  invert: ['Negación', { source: '' }],
  all: ['Todas activas', { left: '', right: '' }],
  any: ['Alguna activa', { left: '', right: '' }],
  on_delay: ['Retardo al activar', { source: '', ms: 500 }],
  pulse_window: ['Ciclo por pulso', { source: '', ms: 16000 }],
};
const labels = {
  value: 'Valor', channel: 'Canal', threshold_raw: 'Umbral ADC', source: 'Origen',
  left: 'Primer origen', right: 'Segundo origen', ms: 'Retardo (ms)', duty_pct: 'Duty (%)',
};
const messages = [
  '', 'El JSON supera 16 KiB.', 'Memoria insuficiente.', 'Sintaxis JSON inválida.',
  'Campo no permitido.', 'Campo duplicado.', 'Falta un campo requerido.',
  'Valor fuera de formato o de rango.', 'Versión JSON incompatible.', 'Perfil incompatible.',
  'Demasiados elementos.', 'ID duplicado.', 'El bloque de origen no existe.',
  'Las referencias forman un ciclo.', 'Canal de salida duplicado.', 'Modo de salida incompatible.',
];
const example = () => ({
  schema_version: 1,
  board: { id: 'gps_io_v1', profile_version: 1 },
  nodes: [
    { id: 'sensor', op: 'input', channel: 1 },
    { id: 'confirmacion', op: 'on_delay', source: 'sensor', ms: 500 },
  ],
  outputs: [{ channel: 2, mode: 'digital', source: 'confirmacion' }],
});

let draft = example();
let loaded;
let wasm;
let dirty = false;
let now = 0;
let inputs = 0;
let overridden = 0;
let loadedBias = 0;
let adc = 0;
let frame;
let previousFrame;
let elapsed = 0;
const outputCells = [];
const inputButtons = [];
const diagram = createDiagram({ getDraft: () => draft, change: () => { edited(); render(); }, tell });

function tell(text, kind = 'ok') {
  $('feedback').textContent = text;
  $('feedback').dataset.kind = kind;
}

function loadedLabel() {
  if (!loaded) $('loaded').textContent = 'Sin programa cargado';
  else $('loaded').textContent = `${loaded.board.id}${dirty ? ' · hay cambios sin cargar' : ''}`;
}

function edited() {
  dirty = true;
  loadedLabel();
  tell('Cambios en el editor. Carga el programa para simularlos.', 'neutral');
}

function validate(json, program, activate = false) {
  if (!wasm) throw new Error('El motor WebAssembly aún no está disponible.');
  const bytes = encoder.encode(json);
  if (bytes.length > limit) throw new Error(messages[1]);
  const virtualBoard = program?.board?.id === 'virtual_v1';
  const bindings = Array.isArray(program?.outputs) ? program.outputs : [];
  const mask = bindings.reduce((value, row) => {
    const channel = row?.channel;
    return row?.mode === 'pwm' && Number.isInteger(channel) && channel >= 1 && channel <= 8
      ? value | (1 << (channel - 1)) : value;
  }, 0);
  const address = wasm._malloc(Math.max(1, bytes.length));
  if (!address) throw new Error(messages[2]);
  try {
    wasm.HEAPU8.set(bytes, address);
    if (!wasm._studio_load(address, bytes.length, Number(virtualBoard), mask, Number(activate))) {
      const [code, section, field, offset] = wasm.UTF8ToString(wasm._studio_error()).split('|');
      const location = field && field !== '-' ? `${section}.${field}` : section;
      throw new Error(`${messages[Number(code)] ?? 'El motor no pudo cargar el programa.'} ${location ?? ''} (byte ${offset ?? '—'}).`);
    }
  } finally {
    wasm._free(address);
  }
}

function field(labelText, control) {
  const label = document.createElement('label');
  label.append(labelText, control);
  return label;
}

function select(options, value, change) {
  const control = document.createElement('select');
  for (const [key, name] of options) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = name;
    control.append(option);
  }
  control.value = String(value);
  control.addEventListener('change', () => change(control.value));
  return control;
}

function integer(value, minimum, maximum, change) {
  const control = document.createElement('input');
  control.type = 'number';
  control.min = minimum;
  control.max = maximum;
  control.step = 1;
  control.value = value ?? '';
  control.addEventListener('input', () => change(control.valueAsNumber));
  return control;
}

function reference(value, change) {
  const options = [['', 'Seleccionar bloque'], ...draft.nodes.map(({ id }) => [id, id])];
  if (value && !options.some(([id]) => id === value)) options.push([value, `${value} (ausente)`]);
  return select(options, value, change);
}

function removeButton(name, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Quitar';
  button.setAttribute('aria-label', `Quitar ${name}`);
  button.addEventListener('click', action);
  return button;
}

function record() {
  const row = document.createElement('div');
  row.className = 'record';
  return row;
}

function renderNodes() {
  $('nodes').replaceChildren(...draft.nodes.map((node, index) => {
    const row = record();
    const name = document.createElement('input');
    name.value = node.id;
    name.maxLength = 32;
    name.addEventListener('change', () => {
      const old = node.id;
      const next = name.value;
      if (!/^[A-Za-z_][A-Za-z0-9_-]{0,31}$/.test(next) ||
          draft.nodes.some((item) => item !== node && item.id === next)) {
        name.value = old;
        tell('El ID debe ser único y contener de 1 a 32 caracteres válidos.', 'error');
        return;
      }
      node.id = next;
      for (const item of [...draft.nodes, ...draft.outputs]) {
        for (const key of ['source', 'left', 'right']) {
          if (item[key] === old && old !== next) item[key] = next;
        }
      }
      edited();
      render();
    });
    const idField = field('ID', name);
    idField.className = 'node-id';
    const operation = field('Operación', select(Object.entries(types).map(([key, [label]]) => [key, label]), node.op, (op) => {
      draft.nodes[index] = { id: node.id, op, ...types[op][1] };
      edited();
      render();
    }));
    operation.className = 'operation';
    row.append(idField, operation);
    for (const key of Object.keys(types[node.op][1])) {
      const update = (value) => { node[key] = value; edited(); };
      let control;
      if (key === 'value') control = select([['false', 'Falso'], ['true', 'Verdadero']], node[key], (value) => update(value === 'true'));
      else if (['source', 'left', 'right'].includes(key)) control = reference(node[key], update);
      else if (key === 'channel') control = integer(node[key], 1, 8, update);
      else {
        const window = key === 'ms' && node.op === 'pulse_window';
        control = integer(node[key], window ? 1 : 0, window ? 16000 : key === 'ms' ? 4294967295 : 4095, update);
      }
      row.append(field(key === 'ms' && node.op === 'pulse_window' ? 'Duración (ms)' : labels[key], control));
    }
    row.append(removeButton(node.id, () => { draft.nodes.splice(index, 1); edited(); render(); }));
    return row;
  }));
}

function renderOutputs() {
  $('bindings').replaceChildren(...draft.outputs.map((binding, index) => {
    const row = record();
    const update = (key, value) => { binding[key] = value; edited(); };
    row.append(
      field('Canal', integer(binding.channel, 1, 8, (value) => update('channel', value))),
      field('Modo', select([['digital', 'Digital'], ['pwm', 'PWM']], binding.mode, (mode) => {
        update('mode', mode);
        if (mode === 'pwm') binding.duty_pct = 50;
        else delete binding.duty_pct;
        render();
      })),
      field('Origen', reference(binding.source, (value) => update('source', value))),
    );
    if (binding.mode === 'pwm') row.append(field('Duty (%)', integer(binding.duty_pct, 0, 100, (value) => update('duty_pct', value))));
    row.append(removeButton(`salida ${binding.channel}`, () => { draft.outputs.splice(index, 1); edited(); render(); }));
    return row;
  }));
}

function render() {
  $('board').value = draft.board.id;
  $('add-node').disabled = draft.nodes.length >= 128;
  $('add-output').disabled = draft.outputs.length >= 8;
  renderNodes();
  renderOutputs();
  diagram.render();
}

function draw() {
  $('clock').textContent = `${now} ms`;
  outputCells.forEach((cell, index) => {
    const duty = loaded ? wasm._studio_duty(index) : 0;
    cell.parentElement.dataset.on = String(duty > 0);
    cell.textContent = loaded?.outputs.some((row) => row.channel === index + 1 && row.mode === 'pwm')
      ? `${duty} %` : duty ? 'ON' : 'OFF';
  });
}

function pause() {
  if (frame !== undefined) cancelAnimationFrame(frame);
  frame = undefined;
  previousFrame = undefined;
  elapsed = 0;
  $('play').textContent = 'Ejecutar';
}

function simulate(delta = 0) {
  if (!loaded) return;
  now += delta;
  const logical = (inputs & overridden) | (loadedBias & ~overridden);
  for (const [index, control] of inputButtons.entries()) {
    control.setAttribute('aria-pressed', String(Boolean(logical & (1 << index))));
  }
  if (now > 0xffffffff || !wasm._studio_step(now, logical, adc)) {
    pause();
    controls(false);
    loaded = undefined;
    loadedLabel();
    tell('Simulación detenida. Vuelve a cargar el programa.', 'error');
  }
  draw();
}

function animate(timestamp) {
  if (previousFrame !== undefined) elapsed += Math.min(timestamp - previousFrame, 250);
  previousFrame = timestamp;
  while (elapsed >= tick) {
    elapsed -= tick;
    simulate(tick);
    if (!loaded) return;
  }
  frame = requestAnimationFrame(animate);
}

function controls(enabled) {
  for (const id of ['play', 'step', 'step-long', 'reset-clock']) $(id).disabled = !enabled;
}

function activate(program, biases = new Map()) {
  validate(JSON.stringify(program), program, true);
  loadedBias = 0;
  for (const [channel, bias] of biases) {
    const isActiveLow = program.board.id === 'gps_io_v1' || channel === 1;
    if ((bias === 'down') === isActiveLow) loadedBias |= 1 << (channel - 1);
  }
  pause();
  loaded = structuredClone(program);
  now = 0;
  controls(true);
  loadedLabel();
  simulate();
}

$('board').addEventListener('change', (event) => { draft.board.id = event.target.value; edited(); });
$('example').addEventListener('click', () => { draft = example(); edited(); render(); });
$('cycle-example').addEventListener('click', async () => {
  try {
    const response = await fetch('./secuencia-ciclica-8-salidas.json');
    if (!response.ok) throw new Error('No se pudo abrir el ejemplo cíclico.');
    const json = await response.text();
    const program = JSON.parse(json);
    validate(json, program);
    draft = program;
    edited();
    render();
    activate(draft);
    dirty = false;
    loadedLabel();
    tell('Ciclo cargado. Pulsa y suelta IN 1 para dispararlo.');
  } catch (error) { tell(error.message, 'error'); }
});
$('add-node').addEventListener('click', () => {
  let next = draft.nodes.length + 1;
  while (draft.nodes.some(({ id }) => id === `bloque_${next}`)) ++next;
  draft.nodes.push({ id: `bloque_${next}`, op: 'literal', value: false });
  edited();
  render();
});
$('add-output').addEventListener('click', () => {
  const channel = Array.from({ length: channelCount }, (_, i) => i + 1)
    .find((number) => !draft.outputs.some((row) => row.channel === number));
  if (channel !== undefined) {
    draft.outputs.push({ channel, mode: 'digital', source: draft.nodes[0]?.id ?? '' });
    edited();
    render();
  }
});
$('load').addEventListener('click', () => {
  try {
    const { program, biases } = diagram.compile();
    activate(program, biases);
    dirty = false;
    loadedLabel();
    tell('Programa cargado.');
  }
  catch (error) { tell(error.message, 'error'); }
});
$('download').addEventListener('click', () => {
  try {
    const { program, ignoredExportBias } = diagram.compile();
    const pretty = JSON.stringify(program, null, 2) + '\n';
    const json = encoder.encode(pretty).length <= limit ? pretty : JSON.stringify(program);
    validate(json, program);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${draft.board.id}-programa.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    tell(ignoredExportBias ? 'Programa exportado. Los ajustes de polarización son solo del simulador.' : 'Programa exportado.');
  } catch (error) { tell(error.message, 'error'); }
});
$('open-file').addEventListener('change', async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  try {
    if (file.size > limit) throw new Error(messages[1]);
    const json = await file.text();
    let parsed;
    try { parsed = JSON.parse(json); } catch { /* The loader reports the error location. */ }
    validate(json, parsed);
    draft = parsed;
    edited();
    render();
    tell('Archivo importado. Cárgalo para simularlo.');
  } catch (error) { tell(error.message, 'error'); }
  finally { event.target.value = ''; }
});
$('adc').addEventListener('input', (event) => {
  adc = Number(event.target.value);
  $('adc-value').textContent = adc;
  simulate();
});
$('step').addEventListener('click', () => { pause(); simulate(tick); });
$('step-long').addEventListener('click', () => {
  pause();
  for (let i = 0; i < 500 && loaded; i += tick) simulate(tick);
});
$('float-inputs').addEventListener('click', () => {
  overridden = 0;
  inputs = 0;
  inputButtons.forEach((button) => button.setAttribute('aria-pressed', 'false'));
  simulate();
});
$('reset-clock').addEventListener('click', () => {
  try {
    validate(JSON.stringify(loaded), loaded, true);
    pause();
    now = 0;
    simulate();
  }
  catch (error) { tell(error.message, 'error'); }
});
$('play').addEventListener('click', () => {
  if (frame !== undefined) pause();
  else { $('play').textContent = 'Pausar'; frame = requestAnimationFrame(animate); }
});

for (let index = 0; index < channelCount; ++index) {
  const input = document.createElement('button');
  input.type = 'button';
  input.className = 'channel';
  input.textContent = `IN ${index + 1}`;
  input.setAttribute('aria-pressed', 'false');
  input.addEventListener('click', () => {
    const bit = 1 << index;
    const current = overridden & bit ? inputs & bit : loadedBias & bit;
    inputs = current ? inputs & ~bit : inputs | bit;
    overridden |= bit;
    input.setAttribute('aria-pressed', String(!current));
    simulate();
  });
  $('inputs').append(input);
  inputButtons.push(input);
  const pair = document.createElement('div');
  pair.className = 'channel';
  const label = document.createElement('span');
  label.textContent = `OUT ${index + 1}`;
  const duty = document.createElement('span');
  duty.textContent = 'OFF';
  pair.append(label, duty);
  $('outputs').append(pair);
  outputCells.push(duty);
}

render();
try {
  wasm = await createSimulator();
  $('load').disabled = false;
  activate(draft);
  tell('Ejemplo cargado. Activa IN 1 y avanza 500 ms.');
} catch (error) {
  tell(`No se pudo iniciar el motor WebAssembly. ${error.message}`, 'error');
}
