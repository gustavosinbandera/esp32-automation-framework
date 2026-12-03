const $ = (id) => document.getElementById(id);
const inputs = [25, 33, 32, 35, 21, 36, 39, 22];
const outputs = [13, 12, 14, 27, 26, 15, 2, 5];
const localBridge = location.origin === 'http://127.0.0.1:8766';
const consoleView = $('serial-console');
const confirmation = $('bench-confirm');
let current = 'disconnected';
let pending = false;

function cells(container, pins, prefix) {
  return pins.map((pin, index) => {
    const element = document.createElement('div');
    element.className = 'channel physical-channel';
    const name = document.createElement('span');
    name.textContent = `${prefix} ${index + 1}`;
    const gpio = document.createElement('small');
    gpio.textContent = `GPIO ${pin}`;
    const value = document.createElement('strong');
    value.textContent = '—';
    element.append(name, gpio, value);
    $(container).append(element);
    return value;
  });
}

const inputCells = cells('real-inputs', inputs, 'IN');
const outputCells = cells('real-outputs', outputs, 'OUT');

function buttons() {
  const connected = ['idle', 'waiting', 'running', 'monitoring'].includes(current);
  $('board-connect').disabled = pending || !localBridge || connected || current === 'connecting';
  $('board-disconnect').disabled = pending || !(connected || current === 'connecting');
  $('board-stop').disabled = pending || !connected;
  $('board-wait').disabled = pending || current !== 'idle' || !confirmation.checked;
  $('board-loop').disabled = $('board-wait').disabled;
}

function render(board) {
  current = board.state;
  $('board-status').textContent = board.samples ? `${board.detail} · ${board.samples} lecturas recibidas` : board.detail;
  inputCells.forEach((value, index) => {
    const active = typeof board.inputs === 'number' ? Boolean(board.inputs & (1 << index)) : null;
    value.textContent = active === null ? '—' : active ? '0 · activa' : '1 · inactiva';
    value.parentElement.dataset.on = String(active === true);
  });
  outputCells.forEach((value, index) => {
    const duty = board.outputs?.[index];
    value.textContent = Number.isInteger(duty) ? `${duty} %` : '—';
    value.parentElement.dataset.on = String(duty > 0);
  });
  if (board.log?.length) {
    const log = board.log.join('\n');
    if (consoleView.textContent !== log) {
      consoleView.textContent = log;
      consoleView.scrollTop = consoleView.scrollHeight;
    }
  }
  buttons();
}

async function action(name) {
  pending = true;
  buttons();
  try {
    const response = await fetch(`/api/board/${name}`, {
      method: 'POST', headers: { 'X-Studio-Request': 'board' },
    });
    const board = await response.json();
    if (!response.ok) throw new Error(board.error);
    render(board);
  } catch (error) {
    $('board-status').textContent = error.message;
  } finally {
    pending = false;
    buttons();
  }
}

async function refresh() {
  try {
    if (!pending) {
      const response = await fetch('/api/board', { cache: 'no-store' });
      if (!response.ok) throw new Error();
      render(await response.json());
    }
  } catch {
    current = 'disconnected';
    $('board-status').textContent = 'Se perdió la conexión con el puente local.';
    buttons();
  }
  setTimeout(refresh, 600);
}

for (const name of ['connect', 'disconnect', 'stop', 'wait']) {
  $(`board-${name}`).addEventListener('click', () => action(name));
}
$('board-loop').addEventListener('click', () => action('loop'));
confirmation.addEventListener('change', buttons);
buttons();
if (localBridge) refresh();
else $('board-status').textContent = 'Usa la versión local de Automation Studio con el puente USB para conectar una placa.';
