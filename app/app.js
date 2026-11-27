import { fetchIncidents, ack } from './api.js';
import { formatLocal } from './localtime.js';

const REFRESH_MS = 2000;

const list = document.querySelector('[data-testid="incident-list"]');
const loader = document.querySelector('[data-testid="loader"]');
const empty = document.querySelector('[data-testid="empty"]');
const updated = document.querySelector('[data-testid="updated"]');
const newBar = document.querySelector('[data-testid="new-bar"]');

/** The incidents on the board. The list holds still: it only changes when the
 *  person asks for what is waiting. */
const incidents = new Map();
/** Incidents that arrived while the board was on screen. They wait behind the
 *  "N new" bar until the person brings them in. */
const waiting = new Map();
/** Incidents taken on this board. */
const acked = new Set();
/** True until the first answer of the incidents API is in: the incidents of
 *  that answer are the list the board opens with. */
let opened = false;
/** One row element per incident, so a refresh never pulls a button out from
 *  under the pointer. */
const rows = new Map();

/** The row the pointer went down on. A refresh can move the list between the
 *  press and the release, so the ack belongs to the row that was pressed. */
let pressedId = null;
/** Set when the pointer already took an incident, so the click that follows
 *  does not take it a second time. */
let takenByPointerAt = 0;

function esc(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

function rowElement(incident) {
  const li = document.createElement('li');
  li.dataset.testid = 'incident-row';
  li.dataset.id = incident.id;
  li.className = 'row';
  li.innerHTML = `
    <span class="id"></span>
    <span class="sev"></span>
    <span class="what"></span>
    <time></time>
    <span class="take"></span>`;
  return li;
}

function updateRow(li, incident) {
  const taken = acked.has(incident.id);
  li.className = `row ${incident.severity}${taken ? ' taken' : ''}`;
  li.querySelector('.id').textContent = incident.id;
  li.querySelector('.sev').textContent = incident.severity;
  li.querySelector('.what').textContent =
    `${incident.service} · ${incident.region} · ${incident.summary}`;

  const local = formatLocal(incident.openedAt);
  const time = li.querySelector('time');
  time.setAttribute('datetime', incident.openedAt);
  time.setAttribute('data-local', local.iso);
  time.textContent = local.text;

  // The button is only rebuilt when the row changes state, so a refresh never
  // replaces the button under the pointer.
  const take = li.querySelector('.take');
  if (taken && !take.querySelector('[data-testid="acked"]')) {
    take.innerHTML = '<span data-testid="acked" class="acked">acked</span>';
  } else if (!taken && !take.querySelector('[data-testid="ack"]')) {
    take.innerHTML = `<button data-testid="ack" type="button" data-id="${esc(incident.id)}">Ack</button>`;
  }
}

/** Newest first. */
function ordered() {
  return [...incidents.values()].sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt));
}

function render() {
  const list_ = ordered();
  // One row per incident, newest first. A row that is already in place is
  // left where it is: the board never pulls a row out from under the pointer.
  let previous = null;
  for (const incident of list_) {
    let li = rows.get(incident.id);
    if (!li) {
      li = rowElement(incident);
      rows.set(incident.id, li);
      updateRow(li, incident);
    } else {
      updateRow(li, incident);
    }
    const anchor = previous ? previous.nextElementSibling : list.firstElementChild;
    if (li !== anchor) list.insertBefore(li, anchor);
    previous = li;
  }
  for (const [id, li] of rows) {
    if (!incidents.has(id)) {
      li.remove();
      rows.delete(id);
    }
  }

  empty.hidden = list_.length > 0 || waiting.size > 0;

  // The bar says how many incidents are waiting to come in.
  if (newBar) {
    const n = waiting.size;
    newBar.hidden = n === 0;
    newBar.textContent = `${n} new`;
  }

  if (updated) updated.textContent = new Date().toTimeString().slice(0, 8);
}

async function refresh() {
  const page = await fetchIncidents();
  for (const incident of page.incidents) {
    if (incidents.has(incident.id) || waiting.has(incident.id)) continue;
    // The list holds still: an incident that arrives while the board is on
    // screen waits behind the bar instead of pushing the rows down.
    if (opened) waiting.set(incident.id, incident);
    else incidents.set(incident.id, incident);
  }
  opened = true;
  render();
  // The loader has done its job: it goes as soon as the incidents are on screen.
  loader?.remove();
}

async function takeIncident(id, button) {
  if (!id) return;
  if (button) button.disabled = true;
  try {
    const reply = await ack(id);
    acked.add(id);
    console.info('acked', reply.id, reply.ackedAt, reply.receipt);
  } catch (err) {
    console.error('ack failed', id, err);
    if (button) button.disabled = false;
  }
  render();
}

list.addEventListener('pointerdown', (event) => {
  const button = event.target.closest('[data-testid="ack"]');
  pressedId = button ? button.dataset.id : null;
  console.info('press', pressedId);
});

list.addEventListener('pointerup', (event) => {
  // The ack stays with the row the pointer went down on. The list holds still,
  // and if the person brings the waiting incidents in, the row the pointer was
  // on keeps the ack.
  const button = event.target.closest('[data-testid="ack"]');
  const id = pressedId ?? button?.dataset.id ?? null;
  const target = button && button.dataset.id === id ? button : null;
  console.info('release', id, 'pressed', pressedId);
  pressedId = null;
  takenByPointerAt = Date.now();
  takeIncident(id, target);
});

list.addEventListener('click', async (event) => {
  // A key press on a focused button, with no pointer involved.
  if (Date.now() - takenByPointerAt < 1000) return;
  const button = event.target.closest('[data-testid="ack"]');
  await takeIncident(button?.dataset.id ?? null, button);
});

// The bar brings the waiting incidents in, at the top of the list.
newBar?.addEventListener('click', () => {
  if (waiting.size === 0) return;
  const ids = [...waiting.keys()];
  for (const [id, incident] of waiting) incidents.set(id, incident);
  waiting.clear();
  console.info('brought in', ids.join(' '));
  render();
});

try {
  await refresh();
} catch (err) {
  console.error('incidents failed', err);
}

setInterval(() => {
  refresh().catch((err) => console.error('incidents failed', err));
}, REFRESH_MS);
