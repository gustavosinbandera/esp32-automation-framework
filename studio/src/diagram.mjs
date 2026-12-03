const gpio = {
  gps_io_v1: { input: [25, 33, 32, 35, 21, 36, 39, 22], output: [13, 12, 14, 27, 26, 15, 2, 5], adc: 34 },
  virtual_v1: { input: [0, 1, 2, 3, 4, 5, 6, 7], output: [8, 9, 10, 11, 12, 13, 14, 15], adc: 16 },
};
const palette = [
  ['input', 'GPIO de entrada', 'Digital o ADC', 'IN', 'input'],
  ['output', 'GPIO de salida', 'Digital o PWM', 'OUT', 'output'],
  ['on_delay', 'Temporizador', 'Retardo configurable', 'T', 'timer'],
  ['pulse_window', 'Bucle por pulso', 'Marco de ciclo', '↻', 'loop'],
];
const operations = {
  input: 'Entrada digital', adc_at_least: 'Umbral analógico', output: 'Salida',
  literal: 'Constante', invert: 'Negación', all: 'Todas activas', any: 'Alguna activa',
  on_delay: 'Temporizador', pulse_window: 'Bucle por pulso',
};
const references = {
  output: ['source'], on_delay: ['source'], pulse_window: ['source'],
  invert: ['source'], all: ['left', 'right'], any: ['left', 'right'],
};
const initialValues = {
  input: { channel: 1 }, adc_at_least: { threshold_raw: 2048 },
  on_delay: { source: '', ms: 500 }, pulse_window: { source: '', ms: 16000 },
};
const width = 166;
const height = 86;
const margin = 28;
const svg = 'http://www.w3.org/2000/svg';
const prefDefaults = { event: 'profile', bias: 'profile', pulse_ms: 100, output_event: 'active', output_pulse_ms: 100 };

function button(text, description, handler) {
  const result = document.createElement('button');
  result.type = 'button';
  result.textContent = text;
  if (description) result.setAttribute('aria-label', description);
  if (handler) result.addEventListener('click', handler);
  return result;
}

function property(label, control) {
  const box = document.createElement('label');
  box.append(label, control);
  return box;
}

function list(values, selected) {
  const field = document.createElement('select');
  for (const [value, text] of values) field.add(new Option(text, value));
  field.value = selected;
  return field;
}

function number(value, min, max) {
  const field = document.createElement('input');
  field.type = 'number';
  field.value = value;
  field.min = min;
  field.max = max;
  field.step = 1;
  field.required = true;
  return field;
}

const activeLow = (profile, channel) => profile === 'gps_io_v1' || channel === 1;
const extent = (position) => ({ w: position.w ?? width, h: position.h ?? height });

export function createDiagram({ getDraft, change, tell }) {
  const stage = document.getElementById('diagram-stage');
  const viewport = document.getElementById('diagram-viewport');
  const dialog = document.getElementById('block-dialog');
  const form = document.getElementById('block-form');
  const fields = document.getElementById('block-fields');
  const note = document.getElementById('block-note');
  const positions = new Map();
  const preferences = new Map();
  const drawings = new Map();
  const outputKeys = new WeakMap();
  let outputCount = 0;
  const outputKey = (item) => {
    if (!outputKeys.has(item)) outputKeys.set(item, `o:${++outputCount}`);
    return outputKeys.get(item);
  };
  let selected;
  let drag;
  let wireLayer;
  let currentDraft;

  const resetOnNewDraft = () => {
    if (currentDraft === getDraft()) return;
    currentDraft = getDraft();
    positions.clear();
    preferences.clear();
    selected = undefined;
  };

  function entries() {
    const draft = getDraft();
    return [
      ...draft.nodes.map((item) => ({ item, key: `n:${item.id}`, kind: item.op })),
      ...draft.outputs.map((item) => ({ item, key: outputKey(item), kind: 'output' })),
    ];
  }

  function organize() {
    const all = entries();
    const graph = all.filter(({ kind }) => kind !== 'output');
    const ranks = new Map();
    for (const { item } of graph) {
      const dependencies = (references[item.op] ?? []).map((key) => ranks.get(item[key]) ?? 0);
      ranks.set(item.id, dependencies.length ? Math.max(...dependencies) + 1 : 0);
    }
    const loop = graph.find(({ kind }) => kind === 'pulse_window');
    const loopIndex = loop ? graph.indexOf(loop) : -1;
    const rows = new Map();
    let wrapped = 0;
    let outRow = 0;
    for (const record of all) {
      const { key, item, kind } = record;
      const defaultPlace = (position) => { if (!positions.has(key)) positions.set(key, position); };
      if (kind === 'pulse_window') {
        const n = graph.length - loopIndex - 1 + getDraft().outputs.length;
        defaultPlace({ x: 234, y: 30,
          w: Math.max(440, Math.min(4, n + 1) * 198 + 40),
          h: Math.max(300, Math.ceil((n + 1) / 4) * 122 + 100) });
      } else if (loop && (kind === 'output' || graph.indexOf(record) > loopIndex)) {
        const index = wrapped++;
        defaultPlace({ x: 264 + (index % 4) * 198, y: 120 + Math.floor(index / 4) * 122 });
      } else if (kind === 'output') {
        defaultPlace({ x: 98 + Math.min(5, (ranks.get(item.source) ?? 0) + 1) * 198,
          y: 46 + outRow++ * 113 });
      } else {
        const rank = ranks.get(item.id);
        const column = Math.min(5, rank);
        const row = rows.get(column) ?? 0;
        defaultPlace({ x: 34 + column * 198, y: 57 + row * 113 });
        rows.set(column, row + 1);
      }
    }
  }

  function pref(key) {
    return preferences.get(key) ?? prefDefaults;
  }

  function configuration(record) {
    const { key, item, kind } = record;
    const setting = { ...pref(key) };
    const location = positions.get(key);
    const isNode = kind !== 'output';
    const profile = getDraft().board.id;
    const names = [['', 'Sin conectar'], ...getDraft().nodes.filter((node) => node !== item)
      .map(({ id }) => [id, pref(`n:${id}`).caption || id])];
    fields.replaceChildren();
    note.textContent = '';
    document.getElementById('block-dialog-title').textContent = operations[kind];
    const text = document.createElement('input');
    text.value = setting.caption ?? item.id ?? '';
    text.maxLength = 48;
    text.required = isNode;
    if (isNode) fields.append(property('Nombre visible', text));
    const controls = {};

    function add(name, label, input) {
      controls[name] = input;
      fields.append(property(label, input));
    }

    function pins(table) {
      return table.map((pin, i) => [String(i + 1), `${i + 1} · GPIO ${pin}`]);
    }

    function inputFields(op, previous = {}) {
      for (const name of ['channel', 'threshold_raw', 'event', 'bias', 'pulse_ms']) {
        if (!controls[name]) continue;
        controls[name].parentElement.remove();
        delete controls[name];
      }
      if (op === 'adc_at_least') {
        add('threshold_raw', `Umbral crudo · ADC GPIO ${gpio[profile].adc}`,
          number(previous.threshold_raw ?? item.threshold_raw ?? 2048, 0, 4095));
        note.textContent = 'El bloque se activa cuando la lectura ADC alcanza el umbral.';
        return;
      }
      add('channel', 'Canal de entrada', list(pins(gpio[profile].input), previous.channel ?? item.channel ?? 1));
      add('event', 'Disparo', list([
        ['profile', 'Nivel activo del perfil'], ['high', 'Nivel alto del GPIO'], ['low', 'Nivel bajo del GPIO'],
        ['rise', 'Pulso alto (flanco ascendente)'], ['fall', 'Pulso bajo (flanco descendente)'],
      ], previous.event ?? setting.event));
      add('bias', 'Polarización', list([
        ['profile', 'La definida por el perfil'], ['up', 'Pull-up'], ['down', 'Pull-down'],
      ], previous.bias ?? setting.bias));
      add('pulse_ms', 'Duración del pulso lógico (ms)', number(previous.pulse_ms ?? setting.pulse_ms, 1, 16000));
      const updatePulse = () => {
        const usesPulse = ['rise', 'fall'].includes(controls.event.value);
        controls.pulse_ms.parentElement.hidden = !usesPulse;
        controls.pulse_ms.disabled = !usesPulse;
      };
      controls.event.addEventListener('change', updatePulse);
      updatePulse();
      note.textContent = profile === 'gps_io_v1'
        ? 'GPS IO v1 usa pull-ups externos. Pull-up y pull-down son ajustes del simulador y no se exportan como configuración del ESP32.'
        : 'El pull se simula en entradas digitales que no hayas accionado manualmente.';
    }

    if (kind === 'input' || kind === 'adc_at_least') {
      add('input_type', 'Tipo de entrada', list([['input', 'Digital'], ['adc_at_least', 'Analógica (umbral ADC)']], kind));
      inputFields(kind);
      controls.input_type.addEventListener('change', () => inputFields(controls.input_type.value));
    }
    if (kind === 'output') {
      add('channel', 'Canal de salida', list(pins(gpio[profile].output), item.channel));
      add('mode', 'Tipo de salida', list([['digital', 'Digital'], ['pwm', 'PWM']], item.mode));
      add('output_event', 'Evento del origen', list([
        ['active', 'Activo / alto lógico'], ['inactive', 'Inactivo / bajo lógico'],
        ['rise', 'Pulso alto / flanco ascendente'], ['fall', 'Pulso bajo / flanco descendente'],
      ], setting.output_event));
      add('output_pulse_ms', 'Duración del pulso (ms)', number(setting.output_pulse_ms, 1, 16000));
      const updatePulse = () => {
        const edge = ['rise', 'fall'].includes(controls.output_event.value);
        controls.output_pulse_ms.parentElement.hidden = !edge;
        controls.output_pulse_ms.disabled = !edge;
      };
      controls.output_event.addEventListener('change', updatePulse);
      updatePulse();
      add('duty_pct', 'Duty (%)', number(item.duty_pct ?? 50, 0, 100));
      const updateMode = () => { controls.duty_pct.parentElement.hidden = controls.mode.value !== 'pwm'; };
      controls.mode.addEventListener('change', updateMode);
      updateMode();
    }
    for (const ref of references[kind] ?? []) {
      const options = [...names];
      if (item[ref] && !options.some(([id]) => id === item[ref])) options.push([item[ref], `${item[ref]} (ausente)`]);
      add(ref, ref === 'source' ? 'Origen' : ref === 'left' ? 'Origen A' : 'Origen B', list(options, item[ref]));
    }
    if (kind === 'on_delay' || kind === 'pulse_window') {
      add('ms', kind === 'pulse_window' ? 'Duración del ciclo (ms)' : 'Retardo (ms)',
        number(item.ms, kind === 'pulse_window' ? 1 : 0, kind === 'pulse_window' ? 16000 : 4294967295));
    }
    if (kind === 'pulse_window') {
      add('width', 'Ancho del marco', number(location.w, 320, 2600));
      add('height', 'Alto del marco', number(location.h, 200, 2000));
      note.textContent = 'Las cajas dentro del marco se mueven con él. Conecta el puerto Ciclo para activar los bloques; la posición por sí sola no crea conexiones.';
    }
    if (kind === 'literal') add('value', 'Valor', list([['false', 'Falso'], ['true', 'Verdadero']], String(item.value)));

    form.onsubmit = (event) => {
      event.preventDefault();
      const draft = getDraft();
      if (isNode) {
        setting.caption = text.value.trim();
        if (!setting.caption) {
          note.textContent = 'Escribe un nombre para el bloque.';
          return;
        }
      }
      if (kind === 'output' && draft.outputs.some((row) => row !== item && row.channel === Number(controls.channel.value))) {
        note.textContent = 'Ese canal de salida ya está asignado.';
        return;
      }
      if (controls.input_type) {
        for (const keyName of ['channel', 'threshold_raw']) delete item[keyName];
        item.op = controls.input_type.value;
      }
      for (const [field, input] of Object.entries(controls)) {
        if (['input_type', 'width', 'height'].includes(field)) continue;
        if (field in prefDefaults) {
          if (input.disabled) continue;
          setting[field] = input.type === 'number' ? input.valueAsNumber : input.value;
          continue;
        }
        if (field === 'duty_pct' && controls.mode.value !== 'pwm') {
          delete item.duty_pct;
          continue;
        }
        item[field] = input.type === 'number' ? input.valueAsNumber :
          field === 'channel' ? Number(input.value) : field === 'value' ? input.value === 'true' : input.value;
      }
      if (controls.width) {
        location.w = controls.width.valueAsNumber;
        location.h = controls.height.valueAsNumber;
      }
      preferences.set(key, setting);
      dialog.close();
      change();
    };
    document.getElementById('block-remove').onclick = () => {
      const draft = getDraft();
      if (isNode) draft.nodes.splice(draft.nodes.indexOf(item), 1);
      else draft.outputs.splice(draft.outputs.indexOf(item), 1);
      positions.delete(key);
      preferences.delete(key);
      if (selected === item.id) selected = undefined;
      dialog.close();
      change();
    };
    dialog.showModal();
  }

  function refreshWires() {
    if (!wireLayer) return;
    wireLayer.replaceChildren();
    const base = stage.getBoundingClientRect();
    for (const record of entries()) {
      const target = drawings.get(record.key);
      for (const ref of references[record.kind] ?? []) {
        const origin = drawings.get(`n:${record.item[ref]}`);
        const sourcePort = origin?.querySelector('[data-port=out]');
        const destPort = target?.querySelector(`[data-port=${ref}]`);
        if (!sourcePort || !destPort) continue;
        const a = sourcePort.getBoundingClientRect();
        const b = destPort.getBoundingClientRect();
        const x1 = a.x + a.width / 2 - base.x;
        const y1 = a.y + a.height / 2 - base.y;
        const x2 = b.x + b.width / 2 - base.x;
        const y2 = b.y + b.height / 2 - base.y;
        const middle = Math.max(22, Math.abs(x2 - x1) * 0.45);
        const wire = document.createElementNS(svg, 'path');
        wire.setAttribute('d', `M ${x1} ${y1} C ${x1 + middle} ${y1}, ${x2 - middle} ${y2}, ${x2} ${y2}`);
        wire.setAttribute('class', `signal-wire wire-${origin.dataset.kind}`);
        wireLayer.append(wire);
      }
    }
  }

  function place(element, position) {
    element.style.left = `${position.x}px`;
    element.style.top = `${position.y}px`;
    const { w, h } = extent(position);
    element.style.width = `${w}px`;
    element.style.height = `${h}px`;
  }

  function fit() {
    const boxes = [...drawings.keys()].map((key) => positions.get(key));
    const w = Math.max(820, ...boxes.map((p) => p.x + extent(p).w + margin));
    const h = Math.max(420, ...boxes.map((p) => p.y + extent(p).h + margin));
    stage.style.width = `${w}px`;
    stage.style.height = `${h}px`;
    refreshWires();
  }

  function contained(loop) {
    const result = [];
    const box = extent(loop);
    for (const [key, place] of positions) {
      if (place === loop || !drawings.has(key)) continue;
      const centerX = place.x + extent(place).w / 2;
      const centerY = place.y + extent(place).h / 2;
      if (centerX > loop.x && centerX < loop.x + box.w && centerY > loop.y && centerY < loop.y + box.h) {
        result.push(key);
      }
    }
    return result;
  }

  function pointerStart(event, record) {
    if (event.button !== 0 || event.target.closest('button')) return;
    const original = positions.get(record.key);
    const keys = [record.key, ...(record.kind === 'pulse_window' ? contained(original) : [])];
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false,
      start: new Map(keys.map((key) => [key, { ...positions.get(key) }])) };

  }

  stage.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) stage.setPointerCapture(event.pointerId);
    drag.moved = true;
    const xs = [...drag.start.values()].map((p) => p.x);
    const ys = [...drag.start.values()].map((p) => p.y);
    const boundedX = Math.max(12 - Math.min(...xs), dx);
    const boundedY = Math.max(12 - Math.min(...ys), dy);
    for (const [key, start] of drag.start) {
      const current = positions.get(key);
      current.x = Math.round(start.x + boundedX);
      current.y = Math.round(start.y + boundedY);
      place(drawings.get(key), current);
    }
    fit();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stage.addEventListener(type, () => { drag = undefined; });
  }

  function blockName(record) {
    return record.kind === 'output' ? `OUT ${record.item.channel}` :
      pref(record.key).caption || record.item.id;
  }

  function portName(record, ref) {
    if (record.kind === 'pulse_window') return 'disparo';
    if (ref === 'left') return 'entrada A';
    if (ref === 'right') return 'entrada B';
    return 'entrada';
  }

  function missingInput(record, ref) {
    if (!record.item[ref]) {
      return `${blockName(record)}: falta conectar el puerto de ${portName(record, ref)}.`;
    }
    if (!getDraft().nodes.some(({ id }) => id === record.item[ref])) {
      return `${blockName(record)}: el origen «${record.item[ref]}» ya no existe. Vuelve a conectar el puerto de ${portName(record, ref)}.`;
    }
    return '';
  }

  function port(record, ref) {
    const outgoing = ref === 'out';
    const name = record.item.id ?? `OUT ${record.item.channel}`;
    const label = outgoing ? `Origen: ${name}` : `Conectar ${ref === 'source' ? 'origen' : ref} a ${name}`;
    const connector = button('', label, () => {
      if (outgoing) {
        selected = selected === record.item.id ? undefined : record.item.id;
        tell(selected ? `Origen ${selected} seleccionado. Pulsa un puerto de entrada.` : 'Conexión cancelada.', 'neutral');
        render();
      } else if (selected && selected !== record.item.id) {
        record.item[ref] = selected;
        selected = undefined;
        change();
      } else if (!selected && record.item[ref]) {
        tell(`Origen conectado: ${record.item[ref]}. Selecciona otro origen para cambiarlo.`, 'neutral');
      }
    });
    connector.className = `signal-port ${outgoing ? 'port-out' : 'port-in'}`;
    connector.dataset.port = ref;
    connector.title = label;
    if (outgoing) connector.setAttribute('aria-pressed', String(record.item.id === selected));
    else {
      const problem = missingInput(record, ref);
      connector.classList.add(problem ? 'missing-port' : 'wired');
      if (problem) connector.title = problem;
    }
    return connector;
  }

  function createBlock(record) {
    const { item, key, kind } = record;
    const block = document.createElement('article');
    const group = kind === 'pulse_window';
    block.className = group ? 'loop-frame' : 'diagram-block';
    block.dataset.kind = kind;
    block.dataset.key = key;
    const header = document.createElement('div');
    header.className = 'block-head';
    const names = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = blockName(record);
    title.title = title.textContent;
    const descriptor = document.createElement('span');
    const profile = gpio[getDraft().board.id];
    descriptor.textContent = ({
      input: `IN ${item.channel} · GPIO ${profile.input[item.channel - 1] ?? '—'}`,
      adc_at_least: `ADC ${profile.adc} · ≥ ${item.threshold_raw}`,
      output: item.mode === 'pwm' ? `PWM · ${item.duty_pct} %` : `Digital · GPIO ${profile.output[item.channel - 1] ?? '—'}`,
      on_delay: `Retardo · ${item.ms} ms`,
      pulse_window: `Bucle · ${item.ms} ms`,
    })[kind] ?? operations[kind];
    names.append(title, descriptor);
    header.append(names, button('⚙', `Configurar ${title.textContent}`, () => configuration(record)));
    block.append(header);
    for (const name of references[kind] ?? []) block.append(port(record, name));
    if (kind !== 'output') block.append(port(record, 'out'));
    block.addEventListener('dblclick', (event) => {
      if (!event.target.closest('button')) configuration(record);
    });
    block.addEventListener('pointerdown', (event) => pointerStart(event, record));
    place(block, positions.get(record.key));
    return block;
  }

  function render() {
    resetOnNewDraft();
    organize();
    drawings.clear();
    wireLayer = document.createElementNS(svg, 'svg');
    wireLayer.setAttribute('class', 'diagram-wires');
    wireLayer.setAttribute('aria-hidden', 'true');
    stage.replaceChildren(wireLayer);
    for (const record of entries()) {
      const block = createBlock(record);
      drawings.set(record.key, block);
      stage.append(block);
    }
    fit();
  }

  function add(kind, location) {
    resetOnNewDraft();
    const draft = getDraft();
    let key;
    if (kind === 'output') {
      const channel = [1, 2, 3, 4, 5, 6, 7, 8].find((i) => !draft.outputs.some((row) => row.channel === i));
      if (!channel) { tell('Ya hay ocho salidas asignadas.', 'error'); return; }
      const binding = { channel, mode: 'digital', source: '' };
      key = outputKey(binding);
      draft.outputs.push(binding);
    } else {
      if (draft.nodes.length >= 128) { tell('El programa admite hasta 128 bloques.', 'error'); return; }
      const stem = { input: 'gpio', on_delay: 'timer', pulse_window: 'bucle' }[kind];
      let i = 1;
      while (draft.nodes.some((node) => node.id === `${stem}_${i}`)) ++i;
      const id = `${stem}_${i}`;
      key = `n:${id}`;
      draft.nodes.push({ id, op: kind, ...initialValues[kind] });
    }
    const position = location ?? { x: viewport.scrollLeft + 35 + (positions.size % 3) * 20,
      y: viewport.scrollTop + 55 + (positions.size % 4) * 92 };
    positions.set(key, kind === 'pulse_window' ? { ...position, w: 580, h: 325 } : position);
    change();
  }

  const paletteElement = document.getElementById('palette');
  const heading = document.createElement('h3');
  heading.textContent = 'Bloques';
  paletteElement.append(heading);
  for (const [kind, title, hint, icon, role] of palette) {
    const tile = button('', `Añadir ${title}`, () => add(kind));
    tile.className = 'tool-block';
    tile.dataset.kind = role;
    tile.draggable = true;
    const glyph = document.createElement('span');
    glyph.className = 'tool-glyph';
    glyph.textContent = icon;
    glyph.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    const strong = document.createElement('strong');
    strong.textContent = title;
    const small = document.createElement('small');
    small.textContent = hint;
    label.append(strong, small);
    tile.append(glyph, label);
    tile.addEventListener('dragstart', (event) => {
      event.dataTransfer.setData('application/x-automation-block', kind);
      event.dataTransfer.effectAllowed = 'copy';
    });
    paletteElement.append(tile);
  }
  stage.addEventListener('dragover', (event) => {
    if (!event.dataTransfer.types.includes('application/x-automation-block')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  stage.addEventListener('drop', (event) => {
    const kind = event.dataTransfer.getData('application/x-automation-block');
    if (!palette.some(([name]) => name === kind)) return;
    event.preventDefault();
    const box = stage.getBoundingClientRect();
    add(kind, { x: Math.round(Math.max(12, event.clientX - box.left - 30)),
      y: Math.round(Math.max(12, event.clientY - box.top - 20)) });
  });
  stage.addEventListener('click', (event) => {
    if (event.target === stage && selected) { selected = undefined; render(); }
  });
  document.getElementById('block-cancel').onclick = () => dialog.close();
  dialog.setAttribute('aria-labelledby', 'block-dialog-title');

  function compile() {
    for (const record of entries()) {
      for (const ref of references[record.kind] ?? []) {
        const error = missingInput(record, ref);
        if (!error) continue;
        const connector = drawings.get(record.key)?.querySelector(`[data-port=${ref}]`);
        connector?.focus();
        throw new Error(error);
      }
    }

    const draft = getDraft();
    const program = structuredClone(draft);
    const profile = program.board.id;
    let next = 0;
    const nextId = () => {
      let id;
      do { id = `_studio_${++next}`; } while (program.nodes.some((node) => node.id === id));
      return id;
    };
    const biases = new Map();
    for (const copy of [...program.nodes]) {
      if (copy.op !== 'input') continue;
      const { event, bias, pulse_ms: duration } = pref(`n:${copy.id}`);
      if (bias !== 'profile') {
        if (biases.has(copy.channel) && biases.get(copy.channel) !== bias) throw new Error(`IN ${copy.channel} tiene dos polarizaciones distintas.`);
        biases.set(copy.channel, bias);
      }
      if (event === 'profile') continue;
      const wantsLow = event === 'low' || event === 'fall';
      const edge = event === 'rise' || event === 'fall';
      const invert = wantsLow !== activeLow(profile, copy.channel);
      if (!invert && !edge) continue;
      const raw = { ...copy, id: nextId() };
      program.nodes.push(raw);
      let source = raw.id;
      if (invert && edge) {
        const inverted = { id: nextId(), op: 'invert', source };
        program.nodes.push(inverted);
        source = inverted.id;
      }
      delete copy.channel;
      Object.assign(copy, edge ? { op: 'pulse_window', source, ms: duration } : { op: 'invert', source });
    }
    for (const [index, item] of program.outputs.entries()) {
      const options = pref(outputKey(draft.outputs[index]));
      if (options.output_event === 'inactive' || options.output_event === 'fall') {
        const node = { id: nextId(), op: 'invert', source: item.source };
        program.nodes.push(node);
        item.source = node.id;
      }
      if (options.output_event === 'rise' || options.output_event === 'fall') {
        const node = { id: nextId(), op: 'pulse_window', source: item.source, ms: options.output_pulse_ms };
        program.nodes.push(node);
        item.source = node.id;
      }
    }
    // Older canvases allowed user-facing names to be written into these IDs.
    // Remap the export only, leaving the diagram and every reference intact.
    const remapped = new Map();
    for (const node of program.nodes) {
      if (/^[A-Za-z_][A-Za-z0-9_-]{0,31}$/.test(node.id) || remapped.has(node.id)) continue;
      remapped.set(node.id, nextId());
    }
    if (remapped.size) {
      for (const node of program.nodes) node.id = remapped.get(node.id) ?? node.id;
      for (const node of [...program.nodes, ...program.outputs]) {
        for (const ref of ['source', 'left', 'right']) {
          if (remapped.has(node[ref])) node[ref] = remapped.get(node[ref]);
        }
      }
    }
    return {
      program, biases,
      ignoredExportBias: biases.size > 0,
    };
  }

  return { render, compile };
}
