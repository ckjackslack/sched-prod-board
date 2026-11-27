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

function esc(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

function rowHtml(incident) {
  const taken = acked.has(incident.id);
  const local = formatLocal(incident.openedAt);
  return `<li data-testid="incident-row" data-id="${esc(incident.id)}" class="row ${esc(incident.severity)}${taken ? ' taken' : ''}">
    <span class="id">${esc(incident.id)}</span>
    <span class="sev">${esc(incident.severity)}</span>
    <span class="what">${esc(incident.service)} · ${esc(incident.region)} · ${esc(incident.summary)}</span>
    <time datetime="${esc(incident.openedAt)}" data-local="${esc(local.iso)}" title="${esc(incident.openedAt)}">${esc(local.text)}</time>
    ${
      taken
        ? '<span data-testid="acked" class="acked">acked</span>'
        : `<button data-testid="ack" type="button" data-id="${esc(incident.id)}">Ack</button>`
    }
  </li>`;
}

/** Newest first. */
function ordered() {
  return [...incidents.values()].sort(
    (a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt),
  );
}

function render() {
  const rows = ordered();
  list.innerHTML = rows.map(rowHtml).join('');
  empty.hidden = rows.length > 0;
  if (updated) updated.textContent = new Date().toTimeString().slice(0, 8);
}

async function refresh() {
  const page = await fetchIncidents();
  for (const incident of page.incidents) incidents.set(incident.id, incident);
  render();
  // The loader has done its job: it goes as soon as the incidents are on screen.
  loader?.remove();
}

list.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-testid="ack"]');
  if (!button) return;
  const id = button.dataset.id;
  button.disabled = true;
  try {
    const reply = await ack(id);
    acked.add(id);
    console.info('acked', reply.id, reply.ackedAt, reply.receipt);
  } catch (err) {
    console.error('ack failed', id, err);
    button.disabled = false;
  }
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
