import { fetchIncidents, ack } from './api.js';
import { formatLocal } from './localtime.js';

const REFRESH_MS = 2000;

const list = document.querySelector('[data-testid="incident-list"]');
const loader = document.querySelector('[data-testid="loader"]');
const empty = document.querySelector('[data-testid="empty"]');
const updated = document.querySelector('[data-testid="updated"]');
const confirmBox = document.querySelector('[data-testid="confirm"]');
const confirmText = document.querySelector('[data-testid="confirm-text"]');
const confirmAck = document.querySelector('[data-testid="confirm-ack"]');
const confirmCancel = document.querySelector('[data-testid="confirm-cancel"]');

/** Every incident the feed has told us about, in the order it told us. */
const incidents = new Map();
/** One row element per incident. A row is never rebuilt and never moved, so a
 *  refresh cannot pull a button out from under the pointer. */
const rows = new Map();
/** Incidents taken on this board. */
const acked = new Set();
/** The incident the confirm names. */
let pending = null;
/** The incident the pointer went down on. */
let pressedId = null;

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

/** Draw what the feed last told us. New incidents go to the top of the list;
 *  rows that are already there are only updated in place. */
function paint() {
  const fresh = [...incidents.values()].filter((i) => !rows.has(i.id));
  // The feed hands them over newest first; inserting each at the top keeps the
  // newest arrival on top.
  for (const incident of fresh.reverse()) {
    const li = rowElement(incident);
    rows.set(incident.id, li);
    list.insertBefore(li, list.firstChild);
  }

  for (const incident of incidents.values()) updateRow(rows.get(incident.id), incident);

  for (const [id, li] of rows) {
    if (!incidents.has(id)) {
      li.remove();
      rows.delete(id);
    }
  }

  empty.hidden = incidents.size > 0;
  if (updated) updated.textContent = new Date().toTimeString().slice(0, 8);
}

async function refresh() {
  const page = await fetchIncidents();
  incidents.clear();
  for (const incident of page.incidents) incidents.set(incident.id, incident);
  paint();
  // The loader has done its job: it goes as soon as the incidents are on screen.
  loader?.remove();
}

/** The confirm names the incident, so the person sees what they are taking. */
function openConfirm(id) {
  const incident = incidents.get(id);
  pending = id;
  confirmText.textContent = incident
    ? `Take ${incident.id}? ${incident.service} · ${incident.region} · ${incident.summary}`
    : `Take ${id}?`;
  confirmBox.hidden = false;
}

function closeConfirm() {
  pending = null;
  confirmBox.hidden = true;
  confirmText.textContent = '';
}

async function takeIncident(id) {
  if (!id) return;
  try {
    const reply = await ack(id);
    acked.add(id);
    console.info('acked', reply.id, reply.ackedAt, reply.receipt);
  } catch (err) {
    console.error('ack failed', id, err);
  }
  paint();
}

list.addEventListener('pointerdown', (event) => {
  const button = event.target.closest('[data-testid="ack"]');
  if (!button) return;
  // The row the pointer goes down on is the one the person means, even if the
  // list moves before the pointer comes up. The confirm names it, so the
  // person can see what they are taking.
  pressedId = button.dataset.id;
  openConfirm(pressedId);
});

list.addEventListener('pointerup', () => {
  pressedId = null;
});

list.addEventListener('click', (event) => {
  if (!confirmBox.hidden) return; // the confirm is already open
  const button = event.target.closest('[data-testid="ack"]');
  if (!button) return;
  // A key press on a focused button: no pointer went down on it.
  openConfirm(button.dataset.id);
});

confirmAck.addEventListener('click', () => {
  const id = pending;
  closeConfirm();
  takeIncident(id);
});

confirmCancel.addEventListener('click', closeConfirm);

try {
  await refresh();
} catch (err) {
  console.error('incidents failed', err);
}

setInterval(() => {
  refresh().catch((err) => console.error('incidents failed', err));
}, REFRESH_MS);
