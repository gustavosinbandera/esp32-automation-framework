const $ = (id) => document.getElementById(id);
const localBridge = location.origin === 'http://127.0.0.1:8766';
const consoleView = $('serial-console');
const confirmation = $('bench-confirm');
let current = 'disconnected';
let pending = false;
let scanning = false;
let revision = 0;
let connection;
let actionError;
const machineNames = { mac: 'Mac', rpi: 'Raspberry Pi' };
const portSelect = $('board-port');

let latestBoard;
let observeBoard;

export function watchBoard(observer) {
  observeBoard = observer;
  if (latestBoard) observer(latestBoard);
}

function buttons() {
  const connected = ['idle', 'waiting', 'running', 'monitoring', 'storing'].includes(current);
  $('board-connect').disabled = pending || !localBridge || !portSelect.value || connected || current === 'connecting';
  $('board-disconnect').disabled = pending || !(connected || current === 'connecting');
  $('board-stop').disabled = pending || !connected;
  $('board-run').disabled = pending || current !== 'idle' || !confirmation.checked;
  portSelect.disabled = connected || pending || scanning || current === 'connecting';
  $('board-scan').disabled = scanning || !localBridge;
  $('board-store').disabled = pending || !localBridge || !(current === 'idle' ||
    (!connected && current !== 'connecting' && !scanning && portSelect.value));
}

function render(board) {
  current = board.state;
  connection = board.connection;
  selectConnection();
  const location = connection ? ` · ${machineNames[connection.machine]} · ${connection.port}` : '';
  const samples = board.samples ? ` · ${board.samples} lecturas recibidas` : '';
  $('board-status').textContent = actionError ?? `${board.detail}${location}${samples}`;
  latestBoard = board;
  observeBoard?.(board);
  if (board.log?.length) {
    const log = board.log.join('\n');
    if (consoleView.textContent !== log) {
      consoleView.textContent = log;
      consoleView.scrollTop = consoleView.scrollHeight;
    }
  }
  buttons();
}

async function request(name, body) {
  const response = await fetch(`/api/board/${name}`, {
    method: 'POST',
    headers: { 'X-Studio-Request': 'board', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const board = await response.json();
  if (!response.ok) throw new Error(board.error);
  return board;
}

async function waitForConnection() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const response = await fetch('/api/board', { cache: 'no-store' });
    if (!response.ok) throw new Error('Se perdió la conexión con el puente local.');
    const board = await response.json();
    render(board);
    if (board.state === 'idle') return;
    if (board.state !== 'connecting') throw new Error(board.detail);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('El ESP32 no respondió a tiempo. Revisa el puerto y vuelve a intentar.');
}

export async function action(name, body) {
  if (pending) return;
  revision += 1;
  pending = true;
  actionError = undefined;
  buttons();
  try {
    if (name === 'store' && ['disconnected', 'error'].includes(current)) {
      if (!portSelect.value) throw new Error('Selecciona el puerto del ESP32.');
      render(await request('connect', JSON.parse(portSelect.value)));
      await waitForConnection();
    }
    render(await request(name, body));
  } catch (error) {
    actionError = error.message;
    $('board-status').textContent = actionError;
  } finally {
    pending = false;
    buttons();
  }
}

async function refresh() {
  try {
    if (!pending) {
      const requestedRevision = revision;
      const response = await fetch('/api/board', { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const board = await response.json();
      if (!pending && requestedRevision === revision) render(board);
    }
  } catch {
    render({ state: 'disconnected', detail: 'Se perdió la conexión con el puente local.' });
  }
  setTimeout(refresh, latestBoard?.trace ? 150 : 600);
}

function selectConnection() {
  if (!connection) return;
  const key = JSON.stringify({ machine: connection.machine, port: connection.port });
  if (!Array.from(portSelect.options).some(({ value }) => value === key)) {
    portSelect.add(new Option(`${machineNames[connection.machine]} · ${connection.port}`, key));
  }
  portSelect.value = key;
}

async function scanPorts() {
  scanning = true;
  buttons();
  const previous = portSelect.value;
  const groups = [['mac', 'Mac'], ['rpi', 'Raspberry Pi']];
  const messages = await Promise.all(groups.map(async ([machine, name]) => {
    const group = document.createElement('optgroup');
    group.label = name;
    try {
      const response = await fetch(`/api/ports/${machine}`, { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const { ports } = await response.json();
      for (const port of ports) {
        const label = port.label && port.label !== 'n/a' ? ` · ${port.label}` : '';
        const option = new Option(`${port.path}${label}`, JSON.stringify({ machine, port: port.path }));
        if (/cp210|ch34[013]|ch910|ftdi|usbserial|usbmodem|slab_usb|ttyACM/i.test(port.path + label)) {
          option.dataset.usb = 'true';
        }
        group.append(option);
      }
      return { group, message: ports.length ? '' : `${name} sin puertos detectados.` };
    } catch {
      return { group, message: `No se pudieron consultar los puertos de ${name}.` };
    }
  }));
  portSelect.replaceChildren(new Option('Selecciona un puerto', ''), ...messages.map(({ group }) => group));
  if (connection) selectConnection();
  else if (previous && Array.from(portSelect.options).some(({ value }) => value === previous)) portSelect.value = previous;
  else {
    const detected = Array.from(portSelect.options).filter((option) => option.dataset.usb === 'true');
    if (detected.length === 1) portSelect.value = detected[0].value;
  }
  $('board-ports-status').textContent = messages.map(({ message }) => message).filter(Boolean).join(' ');
  scanning = false;
  buttons();
}

$('board-scan').addEventListener('click', scanPorts);
portSelect.addEventListener('change', buttons);
$('board-connect').addEventListener('click', () => action('connect', JSON.parse(portSelect.value)));
for (const name of ['disconnect', 'stop']) {
  $(`board-${name}`).addEventListener('click', () => action(name));
}

confirmation.addEventListener('change', buttons);
buttons();
if (localBridge) { refresh(); scanPorts(); }
else $('board-status').textContent = 'Usa la versión local de Automation Studio con el puente USB para conectar una placa.';
