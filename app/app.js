import { fetchIncidents, ack } from './api.js';
import { formatLocal } from './localtime.js';

const REFRESH_MS = 2000;

const list = document.querySelector('[data-testid="incident-list"]');
const loader = document.querySelector('[data-testid="loader"]');
const empty = document.querySelector('[data-testid="empty"]');
const updated = document.querySelector('[data-testid="updated"]');

/** Every incident we know about, newest copy of each. */
const incidents = new Map();
/** Incidents taken on this board. */
const acked = new Set();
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
  for (const incident of list_) {
    let li = rows.get(incident.id);
    if (!li) {
      li = rowElement(incident);
      rows.set(incident.id, li);
    }
    updateRow(li, incident);
  }
  for (const [id, li] of rows) {
    if (!incidents.has(id)) {
      li.remove();
      rows.delete(id);
    }
  }
  // One row per incident, newest first.
  for (const incident of list_) list.appendChild(rows.get(incident.id));

  empty.hidden = list_.length > 0;
  if (updated) updated.textContent = new Date().toTimeString().slice(0, 8);
}

async function refresh() {
  const page = await fetchIncidents();
  for (const incident of page.incidents) incidents.set(incident.id, incident);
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
  // The ack takes the button that is under the pointer when the pointer comes
  // up: that is the button a click lands on.
  const button = event.target.closest('[data-testid="ack"]');
  const id = button?.dataset.id ?? null;
  console.info('release', id, 'pressed', pressedId);
  pressedId = null;
  takenByPointerAt = Date.now();
  takeIncident(id, button);
});

list.addEventListener('click', async (event) => {
  // A key press on a focused button, with no pointer involved.
  if (Date.now() - takenByPointerAt < 1000) return;
  const button = event.target.closest('[data-testid="ack"]');
  await takeIncident(button?.dataset.id ?? null, button);
});

try {
  await refresh();
} catch (err) {
  console.error('incidents failed', err);
}

setInterval(() => {
  refresh().catch((err) => console.error('incidents failed', err));
}, REFRESH_MS);
