import { action as boardAction, watchBoard } from './board.mjs?v=autonomo';
import createSimulator from './simulator.mjs?v=tiempos';
import { createDiagram } from './diagram.mjs?v=curvas';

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
  elapsed_timer: ['Tiempo transcurrido', { source: '', reset: '', ms: 1000, auto_reset: false }],
  cycle_compare: ['Comparador de ciclo', { source: '', metric: 'elapsed_ms', comparison: 'gte', target: 500 }],
  pulse_window: ['Ciclo por pulso', { source: '', ms: 16000 }],
};
const labels = {
  value: 'Valor', channel: 'Canal', threshold_raw: 'Umbral ADC', source: 'Origen',
  reset: 'Reinicio', auto_reset: 'Auto-reinicio', metric: 'Dato del ciclo', comparison: 'Comparación', target: 'Umbral',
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
let visibleNodeIds = new Map();
let simulationOnlyBias = false;
let boardStatus;
let deviceTraceLayout;
const signalMode = $('signal-mode');
const diagram = createDiagram({ getDraft: () => draft, change: () => { edited(); render(); }, tell, toggleInput });

function tell(text, kind = 'ok') {
  $('feedback').textContent = text;
  $('feedback').dataset.kind = kind;
}

function edited() {
  pause();
  dirty = true;
  deviceTraceLayout = undefined;
  $('reset-clock').disabled = true;
  if (signalMode.value === 'device') showDevice();
  else diagram.showRun();
  tell('Pulsa Simular para probar los cambios.', 'neutral');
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
  const options = [['', 'Seleccionar bloque'], ...draft.nodes.map(({ id }) => [id, diagram.nodeName(id)])];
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
        for (const key of ['source', 'left', 'right', 'reset']) {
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
      const update = (value) => {
        node[key] = value;
        if (key === 'metric' && value === 'iteration') node.target = Math.min(node.target, 999);
        edited();
        if (node.op === 'cycle_compare') render();
      };
      let control;
      if (key === 'value' || key === 'auto_reset') control = select([['false', 'Falso'], ['true', 'Verdadero']], node[key] ?? false, (value) => update(value === 'true'));
      else if (['source', 'left', 'right', 'reset'].includes(key)) control = reference(node[key], update);
      else if (key === 'metric') control = select([['iteration', 'Índice i'], ['elapsed_ms', 'Tiempo t (ms)']], node[key], update);
      else if (key === 'comparison') control = select([['eq', '='], ['gte', '≥'], ['lt', '<']], node[key], update);
      else if (key === 'target') control = integer(node[key], 0, node.metric === 'iteration' ? 999 : 4294967295, update);
      else if (key === 'channel') control = integer(node[key], 1, 8, update);
      else {
        const window = key === 'ms' && node.op === 'pulse_window';
        control = integer(node[key], window || node.op === 'elapsed_timer' ? 1 : 0, window ? 16000 : key === 'ms' ? 4294967295 : 4095, update);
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
  if (signalMode.value === 'device') showDevice();
}

function pause() {
  if (frame !== undefined) cancelAnimationFrame(frame);
  frame = undefined;
  previousFrame = undefined;
  elapsed = 0;
  $('play').textContent = 'Simular';
  $('diagram-stage').classList.remove('diagram-running');
  diagram.stopMotion();
}

function simulate(delta = 0) {
  if (!loaded || dirty || signalMode.value !== 'simulation') return;
  now += delta;
  const logical = (inputs & overridden) | (loadedBias & ~overridden);
  if (now > 0xffffffff || !wasm._studio_step(now, logical, adc)) {
    pause();
    diagram.showRun();
    dirty = true;
    $('reset-clock').disabled = true;
    tell('Ejecución detenida. Vuelve a ejecutar el diagrama.', 'error');
    return;
  }
  $('clock').textContent = `${now} ms`;
  const signals = new Map(Array.from(visibleNodeIds, ([id, index]) =>
    [id, Boolean(wasm._studio_signal(index))]));
  const duties = Array.from({ length: channelCount }, (_, index) => wasm._studio_duty(index));
  const delays = new Map(draft.nodes.filter(({ op }) => op === 'on_delay' || op === 'elapsed_timer').map(({ id }) =>
    [id, wasm._studio_delay_remaining(visibleNodeIds.get(id))]));
  const iterations = new Map(draft.nodes.filter(({ op }) => op === 'pulse_window').map(({ id }) =>
    [id, wasm._studio_loop_iteration(visibleNodeIds.get(id))]));
  diagram.showRun(signals, duties, logical, false, delays, iterations);
}

function toggleInput(channel) {
  if (!loaded || dirty || signalMode.value !== 'simulation') return;
  const bit = 1 << (channel - 1);
  const current = overridden & bit ? inputs & bit : loadedBias & bit;
  inputs = current ? inputs & ~bit : inputs | bit;
  overridden |= bit;
  simulate();
}

function animate(timestamp) {
  if (previousFrame !== undefined) elapsed += Math.min(timestamp - previousFrame, 250);
  previousFrame = timestamp;
  while (elapsed >= tick) {
    elapsed -= tick;
    simulate(tick);
    if (dirty) return;
  }
  frame = requestAnimationFrame(animate);
}

function orderProgram(program) {
  validate(JSON.stringify(program), program);
  // Supply dependencies first so the decoder preserves this order for trace indices.
  const ordered = [];
  const indices = new Map();
  while (ordered.length < program.nodes.length) {
    for (const node of program.nodes) {
      if (indices.has(node.id)) continue;
      if (['source', 'left', 'right', 'reset'].some((ref) => node[ref] !== undefined && !indices.has(node[ref]))) continue;
      indices.set(node.id, ordered.length);
      ordered.push(node);
    }
  }
  return { snapshot: { ...program, nodes: ordered }, indices };
}

function activate({ program, biases, remapped }) {
  const { snapshot, indices } = orderProgram(program);
  validate(JSON.stringify(snapshot), snapshot, true);
  visibleNodeIds = new Map(draft.nodes.map(({ id }) => [id, indices.get(remapped.get(id) ?? id)]));
  loadedBias = 0;
  simulationOnlyBias = biases.size > 0;
  for (const [channel, bias] of biases) {
    const isActiveLow = program.board.id === 'gps_io_v1' || channel === 1;
    if ((bias === 'down') === isActiveLow) loadedBias |= 1 << (channel - 1);
  }
  loaded = snapshot;
  dirty = false;
  inputs = 0;
  overridden = 0;
  now = 0;
  $('reset-clock').disabled = false;
  simulate();
}

$('board').addEventListener('change', (event) => { draft.board.id = event.target.value; edited(); });
$('example').addEventListener('click', () => { draft = example(); edited(); render(); });
const timingLayout = {
  Inicio: { x: 28, y: 12 },
  Reinicio: { x: 28, y: 304 },
  Ciclo: { x: 225, y: 30, w: 702, h: 476, inlinePorts: true, internalNumericPorts: true },
  Segunda_vuelta: { x: 511, y: 111 },
  Retardo: { x: 280, y: 202, branchLane: 0.7 },
  Transcurrido: { x: 280, y: 294, branchLane: 0.23 },
  Umbral_700: { x: 511, y: 387 },
  'OUT 3': { x: 730, y: 111 },
  'OUT 4': { x: 730, y: 202 },
  'OUT 1': { x: 730, y: 294 },
  'OUT 2': { x: 730, y: 387 },
};

async function openExample(path, layout, message) {
  try {
    const response = await fetch(path);
    if (!response.ok) throw new Error('No se pudo abrir el ejemplo.');
    const json = await response.text();
    const program = JSON.parse(json);
    validate(json, program);
    draft = program;
    edited();
    if (layout) diagram.applyPositions(layout);
    render();
    tell(message);
  } catch (error) { tell(error.message, 'error'); }
}

$('cycle-example').addEventListener('click', () =>
  openExample('./secuencia-ciclica-8-salidas.json', null, 'Ejemplo abierto. Pulsa Simular.'));
$('timing-example').addEventListener('click', () =>
  openExample('./prueba-temporizadores.json', timingLayout, 'Pulsa Simular. IN 1 dispara el ciclo e IN 2 reinicia el tiempo transcurrido.'));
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
$('board-store').addEventListener('click', () => {
  try {
    if (!loaded || dirty) throw new Error('Ejecuta el diagrama con los cambios actuales antes de grabarlo.');
    if (loaded.board.id !== 'gps_io_v1') throw new Error('Selecciona el perfil GPS IO v1 para grabar.');
    if (simulationOnlyBias) throw new Error('Usa la polarización del perfil GPS IO v1 para grabar esta versión.');
    boardAction('store', { program: loaded, standalone: $('board-standalone').checked });
  } catch (error) {
    $('board-status').textContent = error.message;
  }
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
$('import-json').addEventListener('click', () => $('open-file').click());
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
    tell('Archivo importado. Pulsa Simular.');
  } catch (error) { tell(error.message, 'error'); }
  finally { event.target.value = ''; }
});
$('adc').addEventListener('input', (event) => {
  adc = Number(event.target.value);
  $('adc-value').textContent = adc;
  simulate();
});
$('reset-clock').addEventListener('click', () => {
  selectSignals('simulation');
  try {
    pause();
    activate(diagram.compile());
    tell('Diagrama reiniciado.');
  } catch (error) { tell(error.message, 'error'); }
});
$('play').addEventListener('click', () => {
  selectSignals('simulation');
  if (frame !== undefined) {
    pause();
    return;
  }
  try {
    if (!loaded || dirty) activate(diagram.compile());
    $('play').textContent = 'Pausar';
    $('diagram-stage').classList.add('diagram-running');
    frame = requestAnimationFrame(animate);
    tell('Ejecución de prueba en el lienzo.');
  } catch (error) { tell(error.message, 'error'); }
});

function traceLayout() {
  if (deviceTraceLayout !== undefined) return deviceTraceLayout;
  deviceTraceLayout = null;
  try {
    const { program, remapped } = diagram.compile();
    const { snapshot, indices } = orderProgram(program);
    let fingerprint = 2166136261;
    for (const byte of encoder.encode(JSON.stringify(snapshot))) {
      fingerprint = Math.imul(fingerprint ^ byte, 16777619) >>> 0;
    }
    deviceTraceLayout = {
      fingerprint: fingerprint.toString(16).padStart(8, '0'),
      count: snapshot.nodes.length,
      indices: draft.nodes.map(({ id }) => [id, indices.get(remapped.get(id) ?? id)]),
    };
  } catch { /* An incomplete diagram can still display physical I/O. */ }
  return deviceTraceLayout;
}

function showDevice() {
  const sample = draft.board.id === 'gps_io_v1' ? boardStatus : undefined;
  const trace = sample?.trace;
  const layout = trace ? traceLayout() : null;
  let signals;
  let delays;
  let iterations;
  if (layout && layout.fingerprint === trace.fingerprint && layout.count === trace.signals.length) {
    signals = new Map(layout.indices.map(([id, index]) => [id, trace.signals[index] === '1']));
    delays = new Map(layout.indices.map(([id, index]) => [id, trace.delays[index] ?? 0]));
    iterations = new Map(layout.indices.map(([id, index]) => [id, trace.iterations?.[index]]));
  }
  diagram.showDevice(sample, signals, delays, iterations);
  $('diagram-stage').classList.add('diagram-running');
  $('clock').textContent = signals ? 'ESP32 · traza del programa' : 'ESP32 · GPIO';
}

function selectSignals(mode) {
  if (signalMode.dataset.current === mode) return;
  pause();
  diagram.showRun();
  signalMode.value = mode;
  signalMode.dataset.current = mode;
  if (mode === 'device') {
    showDevice();
    tell('Señales reportadas por el ESP32. La cuenta regresiva aparece con firmware compatible y el mismo programa en el lienzo.');
  } else {
    $('clock').textContent = `${now} ms`;
    simulate();
    tell('Pulsa Simular para ejecutar el diagrama.');
  }
}

signalMode.addEventListener('change', () => selectSignals(signalMode.value));
signalMode.dataset.current = signalMode.value;
watchBoard((status) => {
  boardStatus = status;
  if (signalMode.value === 'device') showDevice();
});
$('board-run').addEventListener('click', () => {
  selectSignals('device');
  boardAction('loop');
});
$('reorder').addEventListener('click', () => {
  diagram.reorder();
  if (signalMode.value === 'device') showDevice();
  else simulate();
});
$('show-list').addEventListener('click', () => $('list-editor').showModal());
$('show-console').addEventListener('click', () => $('console-dialog').showModal());
const menus = Array.from(document.querySelectorAll('.app-menu'));
for (const menu of menus) {
  menu.querySelector('summary').addEventListener('click', () => {
    for (const other of menus) if (other !== menu) other.open = false;
  });
  menu.addEventListener('click', (event) => {
    if (event.target.closest('button')) menu.open = false;
  });
}
document.addEventListener('click', (event) => {
  if (!event.target.closest('.app-menu')) for (const menu of menus) menu.open = false;
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') for (const menu of menus) menu.open = false;
});

render();
try {
  wasm = await createSimulator({ locateFile: (name) => new URL(`./${name}?v=tiempos`, import.meta.url).href });
  $('play').disabled = false;
  tell('Pulsa Simular para probarlo.');
  if (new URLSearchParams(location.search).get('ejemplo') === 'temporizadores') $('timing-example').click();
} catch (error) {
  tell(`No se pudo iniciar el motor WebAssembly. ${error.message}`, 'error');
}
