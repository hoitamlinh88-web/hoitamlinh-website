// The screen for the room: every item is a row with the people who gave it, and the row being read lights up.
import { requireRole } from './auth.js';
import { createStore, totalsOf } from './gift-store.js?v=20261225a';
import { envelopeValue, isFact, formatAmount, itemLabel, pledgeText } from './gift-parser.js?v=20261225a';

const access = await requireRole(['admin']);
const $ = selector => document.querySelector(selector);
const element = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const ROWS_IN_ONE_COLUMN = 11;
let data = null, drawn = '', shownKey = '', shownItem;
let before = new Set();  // lines that were already there when this item was opened

const totalText = (item, rows) => totalsOf(rows).map(([unit, amount]) => (envelopeValue(item) && unit === item.unit ? formatAmount(amount * envelopeValue(item), '$') : formatAmount(amount, unit))).join(' + ');
// The unit is in the total, so a name only carries its number: "Hải 2", or "$50" for red envelopes.
function shortAmount(item, row) {
  if (row.unit !== item.unit) return formatAmount(row.amount, row.unit);
  const value = envelopeValue(item);
  return value ? formatAmount(row.amount * value, '$') : formatAmount(row.amount, row.unit === '$' ? '$' : '');
}

// Newest names first; the ones that do not fit become "+5".
function fitPeople(box) {
  box.querySelector('.more')?.remove();
  const people = [...box.children];
  people.forEach(person => { person.hidden = false; });
  const limit = box.parentElement;
  const height = limit.classList.contains('is-current') ? box : limit;   // the lit row grows, up to a limit
  const tooBig = () => box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > height.clientHeight + 1;
  box.style.fontSize = '';
  if (!people.length || !tooBig()) return;
  if (height === box) {   // a crowded lit row first tries slightly smaller letters
    for (const size of ['.93em', '.86em', '.8em']) {
      box.style.fontSize = size;
      if (!tooBig()) return;
    }
  }
  const more = element('span', 'more');
  box.append(more);
  for (let shown = people.length - 1; shown >= 0; shown -= 1) {
    people[shown].hidden = true;
    more.textContent = `+${people.length - shown}`;
    if (!tooBig()) return;
  }
}
// A long item name gets smaller letters instead of being cut.
function fitItem(box) {
  box.style.fontSize = '';
  if (box.scrollWidth > box.clientWidth) box.style.fontSize = `${Math.max(0.6, box.clientWidth / box.scrollWidth * 0.98)}em`;
}
const fitAll = () => {
  document.querySelectorAll('.row:not(.is-current) .row-item').forEach(fitItem);
  document.querySelectorAll('.row-people').forEach(fitPeople);
};

// The colour or number that was read; names read in that part add up instead.
function factText(item) {
  return item.value || totalText({ ...item, unit: '' }, data.pledges.filter(row => row.item_id === item.id).map(row => ({ ...row, unit: '' })));
}

function drawLatest(current) {
  if (shownItem !== current?.id) { shownItem = current?.id; before = new Set(data.pledges.map(row => row.id)); }
  const latest = data.pledges[0];
  const fresh = latest && (latest.item_id === current?.id || !before.has(latest.id)) ? latest : null;
  const item = fresh ? data.items.find(entry => entry.id === fresh.item_id) : current;
  const fact = !fresh && isFact(item) ? factText(item) : '';
  $('#latest-item').textContent = fact ? itemLabel(item) : fresh ? itemLabel(item) : 'Bây giờ tới';
  $('#latest-name').textContent = fact || (fresh ? fresh.person_name : itemLabel(item));
  $('#latest-amount').textContent = fresh ? pledgeText(item, fresh.amount, fresh.unit) : '';
  $('#latest').classList.toggle('is-long', $('#latest').textContent.replace(/\s+/g, ' ').length > 38);
  const key = fresh ? fresh.id : `item-${current?.id}-${fact}`;
  const isNew = key !== shownKey;
  shownKey = key;
  if (isNew) {
    $('#latest').classList.remove('is-new');
    void $('#latest').offsetWidth;
    $('#latest').classList.add('is-new');
  }
  return isNew;
}

function drawRow(item, isCurrent, isNew) {
  const rows = data.pledges.filter(row => row.item_id === item.id);
  const line = element('div', `row${isCurrent ? ' is-current' : ''}${isCurrent && isNew ? ' is-lit' : ''}`);
  if (isCurrent) line.setAttribute('aria-current', 'true');
  const people = element('div', 'row-people');
  people.append(...rows.map(row => {
    const person = element('span', 'person', row.person_name);
    person.append(element('b', '', shortAmount(item, row)));
    return person;
  }));
  line.append(element('div', 'row-item', itemLabel(item)), people, element('div', 'row-total', rows.length ? totalText(item, rows) : ''));
  return line;
}

function render(latestData) {
  data = latestData;
  $('#offline').hidden = data.online;
  if (!data.items.length && !data.online) return;
  const state = JSON.stringify([data.items, data.pledges, data.board]);
  if (state === drawn) return;
  drawn = state;

  const current = data.items.find(item => item.id === data.board.current_item_id) || data.items[0];
  $('#title').textContent = data.board.title || 'Phân Chia Công Đức';
  const isNew = drawLatest(current);

  const facts = data.items.filter(isFact);
  $('#facts').hidden = !facts.length;
  $('#facts').replaceChildren(...facts.map(item => {
    const box = element('div', `fact${item === current ? ' is-current' : ''}${item === current && isNew ? ' is-lit' : ''}`, itemLabel(item));
    box.append(element('b', '', factText(item) || '…'));
    return box;
  }));

  const items = data.items.filter(item => !isFact(item));
  const columns = items.length <= ROWS_IN_ONE_COLUMN ? 1 : items.length <= 32 ? 2 : 3;
  const perColumn = Math.max(1, Math.ceil(items.length / columns));
  const board = [];
  for (let at = 0; at < items.length; at += perColumn) {
    const column = element('div', 'column');
    column.append(...items.slice(at, at + perColumn).map(item => drawRow(item, item === current, isNew)));
    board.push(column);
  }
  $('#board').replaceChildren(...board);
  fitAll();
}

window.addEventListener('resize', fitAll);
document.fonts?.ready.then(fitAll);
$('#fullscreen').addEventListener('click', () => document.documentElement.requestFullscreen?.());
const keepAwake = async () => { try { if (document.visibilityState === 'visible') await navigator.wakeLock?.request('screen'); } catch { /* optional */ } };
document.addEventListener('visibilitychange', keepAwake);
keepAwake();
let idle;
const wake = () => { document.body.classList.remove('is-idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('is-idle'), 3000); };
document.addEventListener('mousemove', wake);
wake();

await createStore({ preview: access.preview, onChange: render }).load();
