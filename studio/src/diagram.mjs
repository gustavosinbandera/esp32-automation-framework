const gpio = {
  gps_io_v1: { input: [25, 33, 32, 35, 21, 36, 39, 22], output: [13, 12, 14, 27, 26, 15, 2, 5], adc: 34 },
  virtual_v1: { input: [0, 1, 2, 3, 4, 5, 6, 7], output: [8, 9, 10, 11, 12, 13, 14, 15], adc: 16 },
};
const palette = [
  ['input', 'GPIO de entrada', 'Digital o ADC', 'IN', 'input'],
  ['output', 'GPIO de salida', 'Digital o PWM', 'OUT', 'output'],
  ['on_delay', 'Temporizador', 'Retardo configurable', 'T', 'timer'],
  ['elapsed_timer', 'Tiempo transcurrido', 'Meta y reinicio', 'ET', 'timer'],
  ['pulse_window', 'Bucle por pulso', 'Marco de ciclo', '↻', 'loop'],
  ['cycle_compare', 'Comparador de ciclo', 'Índice o tiempo', '≥', 'cycle_compare'],
];
const metrics = [['iteration', 'Índice i'], ['elapsed_ms', 'Tiempo t (ms)']];
const comparisons = [['eq', '='], ['gte', '≥'], ['lt', '<']];
const operations = {
  input: 'Entrada digital', adc_at_least: 'Umbral analógico', output: 'Salida',
  literal: 'Constante', invert: 'Negación', all: 'Todas activas', any: 'Alguna activa',
  elapsed_timer: 'Tiempo transcurrido', on_delay: 'Temporizador', pulse_window: 'Bucle por pulso', cycle_compare: 'Comparador de ciclo',
};
const references = {
  output: ['source'], on_delay: ['source'], pulse_window: ['source'],
  elapsed_timer: ['source', 'reset'], cycle_compare: ['source'], invert: ['source'], all: ['left', 'right'], any: ['left', 'right'],
};
const initialValues = {
  elapsed_timer: { source: '', ms: 1000 },
  cycle_compare: { source: '', metric: 'elapsed_ms', comparison: 'gte', target: 500 },
  input: { channel: 1 }, adc_at_least: { threshold_raw: 2048 },
  on_delay: { source: '', ms: 500 }, pulse_window: { source: '', ms: 16000 },
};
const width = 166;
const height = 86;
const resizeEdges = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
const margin = 28;
const svg = 'http://www.w3.org/2000/svg';
const prefDefaults = { event: 'profile', bias: 'profile', pulse_ms: 100, output_event: 'active', output_pulse_ms: 100 };

const componentHelp = {
  input: ['Selecciona un canal y el nivel o flanco que activa la señal.',
    'Nivel físico del GPIO o control IN del simulador.', 'Señal booleana o pulso.',
    'Conecta IN 1 a Disparo de un bucle.'],
  adc_at_least: ['Compara la lectura analógica con el umbral configurado.',
    'Lectura ADC del perfil.', 'Booleana, activa cuando la lectura alcanza el umbral.',
    'Con un umbral de 2048, mueve el control ADC hasta superar 2048.'],
  output: ['Convierte la señal del diagrama en una consigna digital o PWM.',
    'Señal booleana del bloque anterior.', 'Canal GPIO. En PWM se aplica el ciclo de trabajo indicado.',
    'Conecta Cumplido de un temporizador a OUT 2.'],
  on_delay: ['Espera a que la entrada se mantenga activa durante el tiempo configurado.',
    'Señal de inicio y duración editable en milisegundos.', 'Booleana, activa al vencer el retardo.',
    'Con 500 ms, un pulso más corto cancela el conteo.'],
  elapsed_timer: ['Cuenta mientras Inicio esté activo. Puedes mantenerlo en cero con R o activar el auto-reinicio.',
    'Inicio, R opcional y meta editable en milisegundos.', 'Cumplido (booleana) y t (milisegundos).',
    'Conecta t a un comparador ≥ 700 ms y su salida a un GPIO.'],
  pulse_window: ['Cada pulso nuevo inicia N vueltas. El índice i empieza en cero.',
    'Disparo, N y duración de cada vuelta.', 'Ciclo activo, i y t en milisegundos.',
    'Configura N = 3 y conecta i a un comparador = 1 para encender algo solo en la segunda vuelta.'],
  cycle_compare: ['Evalúa un dato numérico mientras su origen está activo.',
    'i o t por el puerto azul, un operador y un umbral.', 'Resultado booleano por la punta.',
    'Conecta t y elige ≥ 500 ms. La salida se activa al alcanzar el umbral.'],
  literal: ['Entrega el valor lógico configurado.', 'Valor fijo.', 'Verdadero o falso.', 'Usa Falso como entrada de una operación lógica.'],
  invert: ['Invierte la señal lógica.', 'Una señal booleana.', 'La señal invertida.', 'Una entrada activa produce Falso.'],
  all: ['Combina dos señales con AND.', 'Entradas A y B.', 'Activa cuando las dos están activas.', 'Exige dos sensores activos para permitir una acción.'],
  any: ['Combina dos señales con OR.', 'Entradas A y B.', 'Activa cuando alguna está activa.', 'Dispara una alarma con cualquiera de los dos sensores.'],
};

function gpioSymbol(kind, item, bias, profile) {
  const canvas = document.createElement('canvas');
  canvas.className = 'gpio-symbol';
  canvas.width = 160;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  const output = kind === 'output';
  const external = !output && kind === 'input' && bias === 'profile' && profile === 'gps_io_v1';
  const pull = !output && kind === 'input' && (external ? 'up' : bias !== 'profile' && bias);
  const mode = output ? (item.mode === 'pwm' ? 'PWM' : 'Digital') : kind === 'input' ? 'Entrada digital' : 'ADC';
  const description = pull ? ` · Pull-${pull} ${external ? 'externo' : 'simulado'}` : '';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', mode + description);
  ctx.scale(2, 2);
  ctx.strokeStyle = output ? '#a8d2ff' : '#75ecda';
  ctx.fillStyle = '#d1dfef';
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const line = (...points) => {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    points.slice(1).forEach((point) => ctx.lineTo(...point));
    ctx.stroke();
  };
  ctx.font = 'bold 8px system-ui';
  if (output) {
    // Functional illustration of a MOSFET stage, with its gate driven by the selected signal.
    if (item.mode === 'pwm') line([2,32],[2,22],[8,22],[8,32],[14,32],[14,22],[20,22],[20,32],[30,32]);
    else line([3,34],[12,34],[12,25],[21,25],[21,32],[30,32]);
    line([30,22],[30,41]);
    line([36,21],[36,41]);
    line([36,24],[52,24],[52,13],[71,13]);
    line([36,39],[52,39],[52,47]);
    line([43,47],[61,47]); line([47,50],[57,50]); line([50,53],[54,53]);
    line([36,32],[49,32],[49,39]);
    line([42,29],[38,32],[42,35]);
    ctx.fillText(mode === 'PWM' ? 'PWM' : 'GPIO', 2, 12);
  } else {
    line([4,28],[67,28]);
    line([67,24],[74,28],[67,32],[67,24]);
    if (pull) {
      const up = pull === 'up';
      const y = up ? 8 : 49;
      const direction = up ? 1 : -1;
      ctx.strokeStyle = '#ffd18a';
      line([39,y],[51,y]);
      if (!up) line([42,52],[48,52]);
      line([45,y],[45,y+3*direction],[41,y+5*direction],[49,y+7*direction],
        [41,y+9*direction],[49,y+11*direction],[45,y+13*direction],[45,28]);
      ctx.beginPath(); ctx.arc(45,28,2.4,0,Math.PI*2); ctx.fill();
      ctx.fillText(external ? 'EXT' : 'SIM', 53, up ? 15 : 49);
      ctx.fillText(up ? '3V3' : 'GND', 16, up ? 12 : 51);
    } else ctx.fillText(kind === 'input' ? 'GPIO' : 'ADC', 28, 17);
  }
  return canvas;
}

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

export function createDiagram({ getDraft, change, tell, toggleInput }) {
  const stage = document.getElementById('diagram-stage');
  const viewport = document.getElementById('diagram-viewport');
  const dialog = document.getElementById('block-dialog');
  const form = document.getElementById('block-form');
  const fields = document.getElementById('block-fields');
  const note = document.getElementById('block-note');
  const positions = new Map();
  const preferences = new Map();
  const drawings = new Map();
  const wireRoutes = new Map();
  const outputKeys = new WeakMap();
  let outputCount = 0;
  const outputKey = (item) => {
    if (!outputKeys.has(item)) outputKeys.set(item, `o:${++outputCount}`);
    return outputKeys.get(item);
  };
  let selected;
  let selectedMetric;
  let selectedWire;
  let selectedBlock;
  let drag;
  let wireLayer;
  let handleLayer;
  let currentDraft;
  let orderedLoop;
  let signalById = new Map();
  let physicalDuties;
  let liveWires = [];

  const resetOnNewDraft = () => {
    if (currentDraft === getDraft()) return;
    currentDraft = getDraft();
    positions.clear();
    preferences.clear();
    wireRoutes.clear();
    selected = undefined;
    selectedWire = undefined;
    selectedBlock = undefined;
  };

  function entries() {
    const draft = getDraft();
    return [
      ...draft.nodes.map((item) => ({ item, key: `n:${item.id}`, kind: item.op })),
      ...draft.outputs.map((item) => ({ item, key: outputKey(item), kind: 'output' })),
    ];
  }

  function arrangeSequence(all) {
    const inputs = all.filter(({ kind }) => kind === 'input');
    const loops = all.filter(({ kind }) => kind === 'pulse_window');
    const timers = all.filter(({ kind }) => kind === 'on_delay');
    const outputs = all.filter(({ kind }) => kind === 'output');
    if (inputs.length !== 1 || loops.length !== 1 || timers.length < 2 ||
        inputs.length + loops.length + timers.length + outputs.length !== all.length ||
        loops[0].item.source !== inputs[0].item.id) return undefined;

    const chain = [loops[0]];
    while (chain.length <= timers.length) {
      const next = timers.find(({ item }) => item.source === chain.at(-1).item.id);
      if (!next || chain.includes(next)) return undefined;
      chain.push(next);
    }
    const steps = new Map(chain.map((record, index) => [record.item.id, index]));
    if (outputs.some(({ item }) => !steps.has(item.source)) ||
        new Set(outputs.map(({ item }) => item.source)).size !== outputs.length) return undefined;

    const reserve = (key, position) => {
      if (!positions.has(key)) positions.set(key, position);
    };
    reserve(inputs[0].key, { x: 32, y: 12 });
    reserve(loops[0].key, { x: 234, y: 30, w: 506, h: chain.length * 118 + 90 });
    const row = (index) => 108 + index * 118;
    for (const [index, timer] of chain.entries()) {
      if (index) reserve(timer.key, { x: 283, y: row(index) });
    }
    for (const { key, item } of outputs) {
      reserve(key, { x: 550, y: row(steps.get(item.source)) });
    }
    return loops[0].key;
  }

  function organize() {
    const all = entries();
    orderedLoop = arrangeSequence(all);
    if (orderedLoop) return;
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

  function nodeName(id) {
    return pref(`n:${id}`).caption || id;
  }

  function gpioDetails(record) {
    const profile = getDraft().board.id;
    if (record.kind === 'input') {
      const pin = gpio[profile].input[record.item.channel - 1];
      const bias = pref(record.key).bias;
      const boardBias = profile === 'gps_io_v1' ? 'La placa tiene un pull-up externo.' : 'El perfil es virtual.';
      const pinLimit = profile === 'gps_io_v1' && pin >= 34 ? ` GPIO ${pin} carece de pull interno.` : '';
      return `${boardBias}${pinLimit}${bias !== 'profile' ? ' La polarización dibujada es una configuración del simulador.' : ''}`;
    }
    if (record.kind === 'output') {
      return profile === 'gps_io_v1'
        ? 'El MOSFET representa funcionalmente la etapa de salida. El firmware usa GPIO de salida normal o PWM y no expone drenador abierto.'
        : 'El símbolo representa una salida simulada. El perfil virtual no corresponde a un circuito físico.';
    }
    return '';
  }

  function showHelp(record, block) {
    const dialog = document.getElementById('component-help');
    const content = document.getElementById('component-help-content');
    const [summary, inputs, outputs, example] = componentHelp[record.kind];
    document.getElementById('component-help-title').textContent = `${blockName(record)} · ${operations[record.kind]}`;
    const intro = document.createElement('p');
    intro.textContent = summary;
    const details = document.createElement('dl');
    for (const [name, value] of [['Entradas', inputs], ['Salidas', outputs], ['Ejemplo', example]]) {
      const term = document.createElement('dt');
      term.textContent = name;
      const definition = document.createElement('dd');
      definition.textContent = value;
      details.append(term, definition);
    }
    content.replaceChildren(intro);
    const profile = getDraft().board.id;
    if (['input', 'output', 'adc_at_least'].includes(record.kind)) {
      content.append(gpioSymbol(record.kind, record.item, pref(record.key).bias, profile));
    } else {
      const symbol = block.querySelector('.timer-symbol, .comparator-symbol');
      if (symbol) {
        const preview = document.createElement('div');
        preview.className = 'component-preview';
        preview.append(symbol.cloneNode(true));
        content.append(preview);
      }
    }
    content.append(details);
    const electrical = gpioDetails(record);
    if (electrical) {
      const note = document.createElement('p');
      note.textContent = electrical;
      content.append(note);
    }
    dialog.showModal();
  }

  function configuration(record) {
    const { key, item, kind } = record;
    const setting = { ...pref(key) };
    const location = positions.get(key);
    const isNode = kind !== 'output';
    const profile = getDraft().board.id;
    const names = [['', 'Sin conectar'], ...getDraft().nodes.filter((node) => node !== item && (kind !== 'cycle_compare' || ['pulse_window', 'elapsed_timer'].includes(node.op)))
      .map(({ id }) => [id, nodeName(id)])];
    fields.replaceChildren();
    note.textContent = '';
    document.getElementById('block-dialog-title').textContent = operations[kind];
    const text = document.createElement('input');
    text.value = setting.caption ?? item.id ?? '';
    text.maxLength = 48;
    text.required = isNode;
    if (isNode) fields.append(property('Nombre visible', text));
    const controls = {};
    const preview = document.getElementById('block-preview');
    const updatePreview = () => {
      const type = controls.input_type?.value ?? kind;
      preview.hidden = !['input', 'output', 'adc_at_least'].includes(type);
      preview.replaceChildren();
      if (preview.hidden) return;
      const pinMode = controls.mode?.value ?? item.mode;
      const bias = controls.bias?.value ?? setting.bias;
      preview.append(gpioSymbol(type, { ...item, mode: pinMode }, bias, profile));
    };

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
      add(ref, ref === 'reset' ? 'Reinicio (opcional)' : ref === 'source' ? 'Origen' : ref === 'left' ? 'Origen A' : 'Origen B', list(options, item[ref]));
    }
    if (kind === 'cycle_compare') {
      add('metric', 'Dato del ciclo', list(metrics, item.metric));
      add('comparison', 'Comparación', list(comparisons, item.comparison));
      const limitForMetric = () => controls.metric.value === 'iteration' ? 999 : 4294967295;
      add('target', 'Umbral (i o ms)', number(item.target, 0, limitForMetric()));
      controls.metric.addEventListener('change', () => {
        controls.target.max = limitForMetric();
        if (controls.target.valueAsNumber > limitForMetric()) controls.target.value = limitForMetric();
      });
      note.textContent = 'Entrega una señal booleana mientras la comparación se cumple en una vuelta activa.';
    }
    if (kind === 'elapsed_timer') {
      add('ms', 'Meta (ms)', number(item.ms, 1, 4294967295));
      add('auto_reset', 'Auto-reinicio', list([['false', 'No'], ['true', 'Sí']], String(item.auto_reset ?? false)));
      note.textContent = 'Con Inicio activo, Reset mantiene la cuenta en cero. Con auto-reinicio, Cumplido da un pulso y la cuenta vuelve a empezar.';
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

    form.oninput = updatePreview;
    form.onchange = updatePreview;
    updatePreview();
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
          field === 'channel' ? Number(input.value) : ['value', 'auto_reset'].includes(field) ? input.value === 'true' : input.value;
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

  function relatedWires(primary) {
    const links = new Set();
    if (!primary) return links;
    const branches = liveWires.filter(({ source, originPort }) =>
      source === primary.source && originPort === primary.originPort);
    branches.forEach((link) => links.add(link));

    // Trace the dependencies feeding the source and the consumers of this signal.
    function follow(nodes, incoming) {
      const visited = new Set();
      while (nodes.length) {
        const node = nodes.pop();
        if (!node || visited.has(node)) continue;
        visited.add(node);
        for (const link of liveWires) {
          if ((incoming ? link.targetNode : link.source) !== node) continue;
          links.add(link);
          nodes.push(incoming ? link.source : link.targetNode);
        }
      }
    }
    follow([primary.source], true);
    follow(branches.map(({ targetNode }) => targetNode), false);
    return links;
  }

  function wirePoint(event) {
    const { left, top, width, height } = stage.getBoundingClientRect();
    return {
      x: Math.round(Math.max(8, Math.min(width - 8, event.clientX - left))),
      y: Math.round(Math.max(8, Math.min(height - 8, event.clientY - top))),
    };
  }

  function roundedWirePath(start, route, end) {
    const points = [start, ...route, end];
    const coordinate = ({ x, y }) => `${x} ${y}`;
    const toward = (from, to, distance) => {
      const ratio = distance / (Math.hypot(to.x - from.x, to.y - from.y) || 1);
      return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
    };
    const sections = route.map((point, index) => {
      const before = points[index];
      const after = points[index + 2];
      const trim = Math.min(18, Math.hypot(point.x - before.x, point.y - before.y) / 3,
        Math.hypot(point.x - after.x, point.y - after.y) / 3);
      return `L ${coordinate(toward(point, before, trim))} Q ${coordinate(point)} ${coordinate(toward(point, after, trim))}`;
    });
    return `M ${coordinate(start)} ${sections.join(' ')} L ${coordinate(end)}`;
  }

  function updateWire(link) {
    const { start, end, route, defaultPath } = link;
    const path = route.length ? roundedWirePath(start, route, end) : defaultPath;
    for (const part of [link.wire, link.flow, link.hit]) part.setAttribute('d', path);
  }

  function addWirePoint(link, point) {
    const points = [link.start, ...link.route, link.end];
    let index = 0;
    let nearest = Infinity;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const distance = Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
      if (distance < nearest) {
        nearest = distance;
        index = i;
      }
    }
    link.route.splice(index, 0, point);
    return index;
  }

  function writeRoute(link) {
    if (link.route.length) wireRoutes.set(link.routeKey, link.route);
    else wireRoutes.delete(link.routeKey);
    updateWire(link);
  }

  function wireHandles(link) {
    handleLayer?.replaceChildren();
    if (!link || !handleLayer) return;
    const controls = link.route.map((point, index) => ({ point, index, insert: false }));
    if (link.route.length) {
      const vertices = [link.start, ...link.route, link.end];
      for (let index = 0; index < vertices.length - 1; index++) {
        const a = vertices[index];
        const b = vertices[index + 1];
        if (Math.hypot(b.x - a.x, b.y - a.y) < 24) continue;
        controls.push({ point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, index, insert: true });
      }
    } else {
      const point = link.wire.getPointAtLength(link.wire.getTotalLength() / 2);
      controls.push({ point, index: 0, insert: true });
    }
    const focusPoint = (index) => handleLayer.querySelector(`[data-point-index="${index}"]`)?.focus({ preventScroll: true });
    for (const { point, index, insert } of controls) {
      const knob = document.createElementNS(svg, 'circle');
      const move = ({ x, y }) => {
        knob.setAttribute('cx', x);
        knob.setAttribute('cy', y);
      };
      move(point);
      knob.setAttribute('r', insert ? '6' : '7');
      knob.setAttribute('class', 'wire-handle');
      knob.classList.toggle('wire-handle-insert', insert);
      if (!insert) knob.dataset.pointIndex = index;
      knob.setAttribute('tabindex', '0');
      knob.setAttribute('role', 'button');
      knob.setAttribute('aria-label', insert ? `Agregar punto en el tramo ${index + 1}` : `Punto de control ${index + 1}`);
      const hint = document.createElementNS(svg, 'title');
      hint.textContent = insert ? 'Arrastra para crear otro punto en este tramo' : 'Arrastra para mover · doble clic para quitar';
      knob.append(hint);
      let pointer;
      knob.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        knob.setPointerCapture(event.pointerId);
        pointer = { id: event.pointerId, start: wirePoint(event), moved: false };
        knob.focus({ preventScroll: true });
        event.stopPropagation();
        event.preventDefault();
      });
      knob.addEventListener('pointermove', (event) => {
        if (pointer?.id !== event.pointerId) return;
        const now = wirePoint(event);
        if (!pointer.moved && Math.hypot(now.x - pointer.start.x, now.y - pointer.start.y) < 3) return;
        if (insert && !pointer.moved) link.route.splice(index, 0, now);
        else link.route[index] = now;
        pointer.moved = true;
        writeRoute(link);
        move(now);
      });
      knob.addEventListener('lostpointercapture', () => {
        if (pointer?.moved) {
          wireHandles(link);
          focusPoint(index);
        }
        pointer = undefined;
      });
      const remove = () => {
        if (insert) return;
        link.route.splice(index, 1);
        writeRoute(link);
        wireHandles(link);
        link.hit.focus({ preventScroll: true });
      };
      knob.addEventListener('dblclick', remove);
      knob.addEventListener('keydown', (event) => {
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (delta) {
          event.preventDefault();
          const origin = insert ? point : link.route[index];
          const distance = event.shiftKey ? 10 : 2;
          const next = { x: Math.max(8, origin.x + delta[0] * distance), y: Math.max(8, origin.y + delta[1] * distance) };
          if (insert) link.route.splice(index, 0, next);
          else link.route[index] = next;
          writeRoute(link);
          wireHandles(link);
          focusPoint(index);
        } else if (['Delete', 'Backspace'].includes(event.key)) {
          event.preventDefault();
          remove();
        } else if (event.key === 'Escape') {
          link.hit.focus({ preventScroll: true });
          selectWire(undefined);
        }
      });
      handleLayer.append(knob);
    }
  }

  function selectWire(selection) {
    selectedWire = selection;
    const primary = liveWires.find(({ hit }) => hit === selection);
    const connected = relatedWires(primary);
    wireLayer?.classList.toggle('has-wire-selection', Boolean(primary));
    for (const link of liveWires) {
      const active = link === primary;
      link.wire.classList.toggle('wire-selected', active);
      link.wire.classList.toggle('wire-related', !active && connected.has(link));
      link.hit.setAttribute('aria-pressed', String(active));
    }
    wireHandles(primary);
  }

  stage.addEventListener('click', (event) => {
    if (!event.target.closest('.wire-hit, .wire-handle')) selectWire(undefined);
    if (event.target === stage || event.target.closest('.wire-hit')) selectBlock(undefined);
  });

  function refreshWires() {
    if (!wireLayer) return;
    selectedWire = undefined;
    wireLayer.classList.remove('has-wire-selection');
    wireLayer.replaceChildren();
    liveWires = [];
    handleLayer = document.createElementNS(svg, 'g');
    const base = stage.getBoundingClientRect();
    for (const record of entries()) {
      const target = drawings.get(record.key);
      for (const ref of references[record.kind] ?? []) {
        const origin = drawings.get(`n:${record.item[ref]}`);
        const numeric = record.kind === 'cycle_compare';
        const originPort = numeric ? record.item.metric : 'out';
        const sourcePort = origin?.querySelector(`[data-port=${originPort}]`);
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
        const nextRow = orderedLoop && origin.dataset.kind === 'on_delay' &&
          record.kind === 'on_delay' && positions.get(record.key).x === positions.get(origin.dataset.key).x &&
          y2 - y1 >= 112;
        const lane = positions.get(record.key)?.branchLane;
        const branch = lane && ref === 'source' && origin.dataset.kind === 'pulse_window' &&
          x2 - x1 >= 28 && y2 - y1 >= 30;
        const bendX = x1 + (x2 - x1) * (lane ?? 0);
        const d = branch
          ? `M ${x1} ${y1} Q ${bendX} ${y1 + 4} ${bendX} ${y1 + 17} V ${y2 - 7} Q ${bendX} ${y2} ${bendX + 6} ${y2} H ${x2}`
          : nextRow
          ? `M ${x1} ${y1} H ${x1 + 26} V ${y1 + 57} H ${x2 - 22} V ${y2} H ${x2}`
          : `M ${x1} ${y1} C ${x1 + middle} ${y1}, ${x2 - middle} ${y2}, ${x2} ${y2}`;
        wire.setAttribute('d', d);
        wire.setAttribute('class', `signal-wire wire-${numeric ? 'numeric' : origin.dataset.kind}`);
        const flow = wire.cloneNode();
        flow.setAttribute('class', 'wire-flow');
        flow.addEventListener('animationend', () => flow.classList.remove('propagating'));
        const source = record.item[ref];
        const output = record.kind === 'output' ? record.item.channel : undefined;
        const active = wireState(source, output);
        wire.classList.toggle('live', active === true);
        wire.classList.toggle('unobserved', active === undefined && Boolean(physicalDuties));
        const hit = document.createElementNS(svg, 'path');
        hit.setAttribute('d', d);
        hit.setAttribute('class', 'wire-hit');
        hit.setAttribute('role', 'button');
        hit.setAttribute('tabindex', '0');
        hit.setAttribute('aria-pressed', 'false');
        const from = numeric ? `${nodeName(source)} · ${metrics.find(([id]) => id === originPort)?.[1]}`
          : nodeName(source);
        hit.setAttribute('aria-label', `Cable de ${from} a ${blockName(record)} (${portName(record, ref)})`);
        const choose = () => {
          selected = undefined;
          for (const port of stage.querySelectorAll('.port-out[aria-pressed="true"]')) {
            port.setAttribute('aria-pressed', 'false');
          }
          selectWire(hit);
          hit.focus({ preventScroll: true });
          tell('Arrastra los puntos rellenos para moverlos o un punto hueco para agregar otro tramo.', 'neutral');
        };
        const routeKey = JSON.stringify([record.key, ref, source, originPort]);
        const link = {
          wire, flow, hit, source, originPort, targetNode: record.item.id, output, active, routeKey,
          defaultPath: d, start: { x: x1, y: y1 }, end: { x: x2, y: y2 },
          route: wireRoutes.get(routeKey) ?? [],
        };
        updateWire(link);
        hit.addEventListener('click', choose);
        hit.addEventListener('dblclick', (event) => {
          addWirePoint(link, wirePoint(event));
          writeRoute(link);
          selectWire(hit);
        });
        hit.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            choose();
          } else if (event.key === 'Escape' && selectedWire === hit) {
            event.preventDefault();
            selectWire(undefined);
            tell('Selección cancelada.', 'neutral');
          } else if (['Delete', 'Backspace'].includes(event.key) && selectedWire === hit) {
            event.preventDefault();
            record.item[ref] = '';
            wireRoutes.delete(routeKey);
            selectWire(undefined);
            change();
            drawings.get(record.key)?.querySelector(`[data-port=${ref}]`)?.focus();
            tell('Cable eliminado.', 'neutral');
          }
        });
        liveWires.push(link);
        wireLayer.append(wire, flow, hit);
      }
    }
    wireLayer.append(handleLayer);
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

  function selectBlock(key) {
    selectedBlock = key;
    for (const [id, element] of drawings) element.classList.toggle('block-selected', id === key);
  }

  function resizePosition(start, edge, dx, dy, minimum) {
    const { w, h } = extent(start);
    const next = { ...start, w, h };
    if (edge.includes('w')) {
      next.x = Math.round(Math.max(12, Math.min(start.x + w - minimum.w, start.x + dx)));
      next.w = start.x + w - next.x;
    }
    if (edge.includes('e')) next.w = Math.round(Math.max(minimum.w, w + dx));
    if (edge.includes('n')) {
      next.y = Math.round(Math.max(12, Math.min(start.y + h - minimum.h, start.y + dy)));
      next.h = start.y + h - next.y;
    }
    if (edge.includes('s')) next.h = Math.round(Math.max(minimum.h, h + dy));
    return next;
  }

  function pointerStart(event, record) {
    if (event.button !== 0 || event.target.closest('button, input, label')) return;
    const original = positions.get(record.key);
    const control = event.target.closest('[data-resize]');
    const edge = selectedBlock === record.key ? control?.dataset.resize : undefined;
    const element = drawings.get(record.key);
    selectWire(undefined);
    selectBlock(record.key);
    const group = record.kind === 'pulse_window';
    const keys = [record.key, ...(!edge && group ? contained(original) : [])];
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false,
      element, key: record.key, edge, minimum: group ? { w: 320, h: 200 } : { w: 140, h: 80 },
      start: new Map(keys.map((key) => [key, { ...positions.get(key) }])) };
    if (edge) event.preventDefault();
  }

  stage.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) drag.element.setPointerCapture(event.pointerId);
    drag.moved = true;
    if (drag.edge) {
      const position = resizePosition(drag.start.get(drag.key), drag.edge, dx, dy, drag.minimum);
      positions.set(drag.key, position);
      place(drag.element, position);
      fit();
      return;
    }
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
    stage.addEventListener(type, (event) => { if (event.pointerId === drag?.id) drag = undefined; });
  }

  function blockName(record) {
    return record.kind === 'output' ? `OUT ${record.item.channel}` :
      nodeName(record.item.id);
  }

  function portName(record, ref) {
    if (ref === 'reset') return 'reinicio';
    if (record.kind === 'elapsed_timer') return 'inicio';
    if (record.kind === 'pulse_window') return 'disparo';
    if (record.kind === 'cycle_compare') return 'entrada numérica';
    if (ref === 'left') return 'entrada A';
    if (ref === 'right') return 'entrada B';
    return 'entrada';
  }

  function missingInput(record, ref) {
    if (!record.item[ref]) {
      if (ref === 'reset') return '';
      return `${blockName(record)}: falta conectar el puerto de ${portName(record, ref)}.`;
    }
    if (!getDraft().nodes.some(({ id }) => id === record.item[ref])) {
      return `${blockName(record)}: el origen «${record.item[ref]}» ya no existe. Vuelve a conectar el puerto de ${portName(record, ref)}.`;
    }
    if (record.kind === 'cycle_compare' && !getDraft().nodes.some(({ id, op }) =>
      id === record.item[ref] && (op === 'pulse_window' || op === 'elapsed_timer' && record.item.metric === 'elapsed_ms'))) {
      return `${blockName(record)}: conecta una salida i o t compatible a la entrada numérica.`;
    }
    return '';
  }

  function port(record, ref) {
    const metric = metrics.some(([id]) => ref === id) ? ref : undefined;
    const outgoing = ref === 'out' || Boolean(metric);
    const name = blockName(record);
    const label = ref === 'reset' ? `Conectar reinicio a ${name}` : metric ? `${name}: salida ${metrics.find(([id]) => id === metric)[1]}`
      : outgoing ? `Origen: ${name}` : `Conectar ${ref === 'source' ? 'origen' : ref} a ${name}`;
    const connector = button(metric === 'iteration' ? 'i' : metric ? 't' : ref === 'reset' ? 'R' : '', label, () => {
      if (outgoing) {
        selected = selected === record.item.id && selectedMetric === metric ? undefined : record.item.id;
        selectedMetric = metric;
        tell(selected ? `Origen ${nodeName(selected)} seleccionado. Pulsa un puerto de entrada.` : 'Conexión cancelada.', 'neutral');
        render();
      } else if (selected && selected !== record.item.id) {
        const needsNumber = record.kind === 'cycle_compare';
        if (needsNumber !== Boolean(selectedMetric)) {
          tell(needsNumber ? 'Selecciona i o t del bucle para esta entrada numérica.'
            : 'Esta entrada requiere una señal booleana.', 'error');
          return;
        }
        record.item[ref] = selected;
        if (needsNumber) {
          record.item.metric = selectedMetric;
          if (selectedMetric === 'iteration') record.item.target = Math.min(record.item.target, 999);
        }
        selected = undefined;
        change();
      } else if (!selected && record.item[ref]) {
        tell(`Origen conectado: ${nodeName(record.item[ref])}. Selecciona otro origen para cambiarlo.`, 'neutral');
      }
    });
    connector.className = `signal-port ${outgoing ? 'port-out' : 'port-in'}`;
    connector.dataset.port = ref;
    connector.title = label;
    if (metric || record.kind === 'cycle_compare' && !outgoing) connector.classList.add('numeric-port');
    if (outgoing) connector.setAttribute('aria-pressed', String(record.item.id === selected && metric === selectedMetric));
    else {
      const problem = missingInput(record, ref);
      if (problem || record.item[ref]) connector.classList.add(problem ? 'missing-port' : 'wired');
      if (problem) connector.title = problem;
    }
    return connector;
  }

  function createBlock(record) {
    const { item, key, kind } = record;
    const block = document.createElement('article');
    const group = kind === 'pulse_window';
    const timer = kind === 'on_delay' || kind === 'elapsed_timer';
    block.className = group ? 'loop-frame' : 'diagram-block';
    block.classList.toggle('ordered-loop', orderedLoop === key || Boolean(positions.get(key)?.inlinePorts));
    block.classList.toggle('internal-numeric-ports', Boolean(positions.get(key)?.internalNumericPorts));
    block.dataset.kind = kind;
    block.dataset.key = key;
    block.classList.toggle('block-selected', selectedBlock === key);
    for (const edge of resizeEdges) {
      const handle = document.createElement('span');
      handle.className = 'resize-handle';
      handle.dataset.resize = edge;
      handle.setAttribute('aria-hidden', 'true');
      block.append(handle);
    }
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
      cycle_compare: `${item.metric === 'iteration' ? 'i' : 't'} ${comparisons.find(([id]) => id === item.comparison)?.[1]} ${item.target}${item.metric === 'elapsed_ms' ? ' ms' : ''}`,
    })[kind] ?? operations[kind];
    names.append(title);
    if (timer || kind === 'cycle_compare') {
      block.classList.add('diagram-symbol');
      const symbol = document.createElement('span');
      symbol.className = timer ? 'timer-symbol' : 'comparator-symbol';
      symbol.setAttribute('aria-hidden', 'true');
      if (timer) {
        const face = document.createElement('span');
        face.className = 'timer-clock-face';
        symbol.append(face);
      } else {
        const operation = document.createElement('span');
        operation.className = 'comparator-operation';
        operation.textContent = comparisons.find(([id]) => id === item.comparison)?.[1] ?? '?';
        symbol.append(operation);
      }
      const stub = document.createElement('span');
      stub.className = 'symbol-input-stub';
      stub.setAttribute('aria-hidden', 'true');
      block.append(stub, symbol);
    }
    if (timer || group) {
      const fields = document.createElement('div');
      fields.className = 'inline-parameters';
      const addNumber = (label, field, fallback, min, max) => {
        const input = number(item[field] ?? fallback, min, max);
        input.setAttribute('aria-label', `${title.textContent} · ${label}`);
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') input.blur();
          if (event.key === 'Escape') {
            input.value = item[field] ?? fallback;
            input.blur();
          }
        });
        input.addEventListener('change', () => {
          const value = input.valueAsNumber;
          if (!Number.isInteger(value) || value < min || value > max) {
            input.value = item[field] ?? fallback;
            tell(`Escribe un entero entre ${min} y ${max} para ${label}.`, 'error');
            return;
          }
          if (value === (item[field] ?? fallback)) return;
          if (field === 'iterations' && value === 1) delete item[field];
          else item[field] = value;
          change();
        });
        fields.append(property(label, input));
      };
      if (group) addNumber('N', 'iterations', 1, 1, 1000);
      addNumber('ms', 'ms', 500, group || kind === 'elapsed_timer' ? 1 : 0, group ? 16000 : 4294967295);
      if (group) {
        const iteration = document.createElement('output');
        iteration.className = 'loop-iteration';
        iteration.setAttribute('aria-label', `Iteración de ${title.textContent}`);
        iteration.textContent = 'i —';
        fields.append(iteration);
      }
      names.append(fields);
    } else {
      if (kind === 'cycle_compare') descriptor.className = 'comparator-condition';
      names.append(descriptor);
    }
    const origins = (references[kind] ?? []).map((ref) => item[ref] ? nodeName(item[ref]) : 'Sin conectar');
    if (origins.length) {
      const label = document.createElement('span');
      label.className = 'block-origin';
      label.textContent = `Origen: ${origins.join(' · ')}`;
      label.title = label.textContent;
      names.append(label);
    }
    const tools = document.createElement('div');
    tools.className = 'block-tools';
    const isGpio = ['input', 'output', 'adc_at_least'].includes(kind);
    const configure = button(isGpio ? '' : '⚙', `Configurar ${title.textContent}`, () => configuration(record));
    configure.title = 'Configurar';
    if (isGpio) {
      configure.className = 'gpio-configure';
      configure.append(gpioSymbol(kind, item, pref(key).bias, getDraft().board.id));
    }
    const help = button('?', `Ayuda de ${title.textContent}`, () => showHelp(record, block));
    help.className = 'block-help';
    help.title = 'Ayuda del bloque';
    tools.append(configure, help);
    header.append(names, tools);
    block.append(header);
    const live = document.createElement('div');
    live.className = 'block-live';
    if (kind === 'input') {
      const control = button(`Activar IN ${item.channel}`, `Cambiar estado de IN ${item.channel}`, () => toggleInput(item.channel));
      control.setAttribute('aria-pressed', 'false');
      control.dataset.liveInput = item.channel;
      live.append(control);
    }
    const state = document.createElement('span');
    state.className = 'block-state';
    if (timer) {
      const hourglass = document.createElement('span');
      hourglass.className = 'timer-hourglass';
      hourglass.textContent = '⏳';
      hourglass.setAttribute('aria-hidden', 'true');
      const progress = document.createElement('progress');
      progress.max = Math.max(1, item.ms);
      progress.value = 0;
      progress.setAttribute('aria-label', `Progreso de ${title.textContent}`);
      live.append(hourglass, progress);
    }
    live.append(state);
    if (group) header.querySelector('div').append(state);
    else block.append(live);
    for (const name of references[kind] ?? []) block.append(port(record, name));
    if (kind !== 'output') block.append(port(record, 'out'));
    if (group) for (const [metric] of metrics) block.append(port(record, metric));
    if (kind === 'elapsed_timer') block.append(port(record, 'elapsed_ms'));
    block.addEventListener('dblclick', (event) => {
      if (!event.target.closest('button, input, label')) configuration(record);
    });
    block.tabIndex = 0;
    block.setAttribute('aria-label', title.textContent);
    block.addEventListener('focus', () => {
      selectWire(undefined);
      selectBlock(key);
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
    wireLayer.setAttribute('aria-label', 'Conexiones del diagrama');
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
      const stem = { input: 'gpio', on_delay: 'timer', elapsed_timer: 'tiempo', pulse_window: 'bucle', cycle_compare: 'comparador' }[kind];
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
    for (const node of program.nodes) if (node.op === 'elapsed_timer' && !node.reset) delete node.reset;
    if (remapped.size) {
      for (const node of program.nodes) node.id = remapped.get(node.id) ?? node.id;
      for (const node of [...program.nodes, ...program.outputs]) {
        for (const ref of ['source', 'left', 'right', 'reset']) {
          if (remapped.has(node[ref])) node[ref] = remapped.get(node[ref]);
        }
      }
    }
    return {
      program, biases, remapped,
      ignoredExportBias: biases.size > 0,
    };
  }

  function wireState(source, output) {
    if (physicalDuties && output !== undefined) {
      const duty = physicalDuties[output - 1];
      return Number.isInteger(duty) ? duty > 0 : undefined;
    }
    return signalById.get(source);
  }

  function showRun(signals, duties = [], inputMask = 0, physical = false, delays = new Map(), iterations = new Map()) {
    signalById = signals ?? new Map();
    physicalDuties = physical ? duties : undefined;
    stage.classList.toggle('diagram-preview', Boolean(signals));
    stage.classList.toggle('diagram-device', physical);
    for (const link of liveWires) {
      const { wire, flow, source, output } = link;
      const active = wireState(source, output);
      wire.classList.toggle('live', active === true);
      wire.classList.toggle('unobserved', physical && active === undefined);
      if (active !== true) flow.classList.remove('propagating');
      else if (link.active !== true) flow.classList.add('propagating');
      link.active = active;
    }
    for (const { key, kind, item } of entries()) {
      const block = drawings.get(key);
      if (!block) continue;
      const duty = duties[item.channel - 1];
      const inputActive = physical && kind === 'input' && Number.isInteger(inputMask)
        ? Boolean(inputMask & (1 << (item.channel - 1))) : undefined;
      const active = kind === 'output' ? (Number.isInteger(duty) ? duty > 0 : undefined)
        : physical && kind === 'input' ? inputActive : signalById.get(item.id);
      block.classList.toggle('live', active === true);
      const iterator = block.querySelector('.loop-iteration');
      if (iterator) {
        const index = iterations.get(item.id);
        const value = `i ${Number.isInteger(index) && index >= 0 ? index : '—'}`;
        if (iterator.textContent !== value) iterator.textContent = value;
      }
      const state = block.querySelector('.block-state');
      const remaining = delays.get(item.id) ?? 0;
      const counting = ['on_delay', 'elapsed_timer'].includes(kind) && remaining > 0;
      block.classList.toggle('counting', counting);
      if (counting) block.classList.remove('live');
      if (counting) block.querySelector('progress').value = item.ms - remaining;
      const label = counting ? `${(Math.ceil(remaining / 100) / 10).toFixed(1)} s`
        : active === undefined && physical ? 'Sin telemetría'
        : kind === 'output' && item.mode === 'pwm' ? `${duty ?? 0} %`
          : active ? 'Activo' : 'Inactivo';
      if (state.textContent !== label) state.textContent = label;
      const control = block.querySelector('[data-live-input]');
      if (control && !physical) {
        const high = Boolean(inputMask & (1 << (item.channel - 1)));
        control.setAttribute('aria-pressed', String(high));
        const text = `${high ? 'Soltar' : 'Activar'} IN ${item.channel}`;
        if (control.textContent !== text) control.textContent = text;
      }
    }
  }

  function showDevice(board, trace, delays, iterations) {
    const signals = trace ?? new Map();
    if (!trace && Number.isInteger(board?.inputs)) {
      for (const { item, key, kind } of entries()) {
        if (kind === 'input' && pref(key).event === 'profile') {
          signals.set(item.id, Boolean(board.inputs & (1 << (item.channel - 1))));
        }
      }
    }
    showRun(signals, board?.outputs ?? [], board?.inputs ?? null, true, delays, iterations);
  }

  function stopMotion() {
    for (const { flow } of liveWires) flow.classList.remove('propagating');
  }

  function reorder() {
    positions.clear();
    render();
  }

  function applyPositions(layout) {
    resetOnNewDraft();
    for (const { key, item, kind } of entries()) {
      const position = layout[kind === 'output' ? `OUT ${item.channel}` : item.id];
      if (position) positions.set(key, { ...position });
    }
  }

  return { render, compile, showRun, showDevice, stopMotion, reorder, nodeName, applyPositions };
}
