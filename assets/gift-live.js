// The screen for the room: every item is a row with the people who gave it, and the row being read lights up.
import { requireRole } from './auth.js';
import { createStore, totalsOf } from './gift-store.js?v=20261225g';
import { envelopeValue, isFact, formatAmount, itemLabel, pledgeText } from './gift-parser.js?v=20261225g';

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

// Every name stays on screen: the more people in a row, the smaller their letters.
// Only when letters would become too small to read do the oldest names turn into "+5".
const SMALLEST = 0.5, MIDDLE = 0.74, SMALLEST_LIT = 0.7, STEP = 0.04, CROWDED = 7;
function setSize(box, size) {
  box.dataset.size = size;
  box.style.fontSize = `${size}em`;
  box.parentElement.style.setProperty('--s', size);
}
const isLit = box => box.parentElement.classList.contains('is-current');
const tallest = list => list.reduce((best, box) => (!best || box.offsetHeight > best.offsetHeight ? box : best), null);
// Smaller letters or fewer names only help while the names are what makes the row tall.
function namesAreTallest(box) {
  const [item, , total] = box.parentElement.children;
  return isLit(box) || box.offsetHeight > item.offsetHeight + (box.parentElement.classList.contains('is-crowded') ? total.offsetHeight : 0) + 1;
}
function hideOldest(box) {
  const shown = box.querySelectorAll('.person:not([hidden])');
  if (shown.length < 2) return false;
  shown[shown.length - 1].hidden = true;
  const more = box.querySelector('.more') || box.appendChild(element('span', 'more'));
  more.textContent = `+${box.querySelectorAll('.person[hidden]').length}`;
  return true;
}
function fitColumn(column) {
  column.classList.remove('is-over');
  const boxes = [...column.querySelectorAll('.row-people')].filter(box => box.children.length);
  boxes.forEach(box => {
    box.querySelector('.more')?.remove();
    [...box.children].forEach(person => { person.hidden = false; });
    setSize(box, 1);
    box.parentElement.classList.toggle('is-crowded', !isLit(box) && box.children.length >= CROWDED);
  });
  const others = boxes.filter(box => !isLit(box)), lit = boxes.filter(isLit);
  const columnFull = () => column.scrollHeight > column.clientHeight + 1;
  const litFull = () => lit[0].scrollHeight > lit[0].clientHeight + 1;
  function shrink(list, smallest, tooBig) {
    while (tooBig()) {
      const box = tallest(list.filter(entry => (entry.parentElement.classList.contains('is-crowded') || namesAreTallest(entry)) && Number(entry.dataset.size) > smallest + 0.001));
      if (!box) return;
      setSize(box, Math.max(smallest, box.dataset.size - STEP));
    }
  }
  if (lit.length) {
    shrink(lit, SMALLEST_LIT, litFull);
    while (litFull() && hideOldest(lit[0]));
  }
  shrink(others, MIDDLE, columnFull);
  shrink(lit, SMALLEST_LIT, columnFull);
  shrink(others, SMALLEST, columnFull);
  while (columnFull()) {
    const box = tallest(others.filter(namesAreTallest));
    if (!box || !hideOldest(box)) break;
  }
  column.classList.toggle('is-over', columnFull());
}
// A long item name gets smaller letters instead of being cut.
function fitItem(box) {
  box.style.fontSize = '';
  if (box.scrollWidth > box.clientWidth) box.style.fontSize = `${parseFloat(getComputedStyle(box).fontSize) * Math.max(0.6, box.clientWidth / box.scrollWidth * 0.98)}px`;
}
// A long name or amount gets smaller letters so it never runs over the lanterns or the goat.
function fitLatest() {
  const line = $('#latest-line');
  line.style.setProperty('--fit', 1);
  line.style.setProperty('--fit', Math.min(1, $('#latest').clientWidth / line.offsetWidth * 0.99));
}
const fitAll = () => {
  fitLatest();
  document.querySelectorAll('.column').forEach(fitColumn);
  document.querySelectorAll('.row:not(.is-current) .row-item').forEach(fitItem);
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
  const isNext = !fact && !fresh;  // nobody read yet: "Bây giờ tới Cam" on one line
  $('#latest-item').textContent = itemLabel(item);
  $('#latest-item').hidden = isNext;
  $('#latest-lead').hidden = !isNext;
  $('#latest-name').textContent = fact || (fresh ? fresh.person_name : itemLabel(item));
  $('#latest-amount').textContent = fresh ? pledgeText(item, fresh.amount, fresh.unit) : '';
  $('#latest-amount').hidden = !fresh;
  fitLatest();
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
  document.body.classList.toggle('is-started', Boolean(data.board.started));
  $('#cover-picture').hidden = Boolean(data.board.started) && !$('#cover-picture').classList.contains('was-shown');
  if (!data.board.started) $('#cover-picture').classList.add('was-shown');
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
