import { requireRole } from './auth.js';
import { createStore, totalsOf } from './gift-store.js?v=20261224e';
import { itemLabel, pledgeText } from './gift-parser.js?v=20261224e';

const access = await requireRole(['admin']);
const $ = selector => document.querySelector(selector);
const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const totalText = (item, rows) => totalsOf(rows).map(([unit, amount]) => pledgeText(item, amount, unit)).join(' + ') || '0';
let shownKey = '', shownItem, drawn = '';
let before = new Set();  // lines that were already there when this item was opened

function render(data) {
  $('#offline').hidden = data.online;
  if (!data.items.length && !data.online) return;
  const state = JSON.stringify([data.items, data.pledges, data.board]);
  if (state === drawn) return;
  drawn = state;

  const current = data.items.find(item => item.id === data.board.current_item_id) || data.items[0];
  $('#title').textContent = data.board.title || 'Hội Tâm Linh';

  // The big card follows the item being read: moving to "Cam" clears the last name under "Tiền".
  if (shownItem !== current?.id) { shownItem = current?.id; before = new Set(data.pledges.map(row => row.id)); }
  const latest = data.pledges[0];
  const fresh = latest && (latest.item_id === current?.id || !before.has(latest.id)) ? latest : null;
  const amount = fresh ? pledgeText(data.items.find(item => item.id === fresh.item_id), fresh.amount, fresh.unit) : '';
  const key = fresh ? fresh.id : `item-${current?.id}`;
  $('#latest-item').textContent = fresh ? itemLabel(data.items.find(item => item.id === fresh.item_id)) : 'Bây giờ tới';
  $('#latest-name').textContent = fresh ? fresh.person_name : itemLabel(current);
  $('#latest-name').classList.toggle('is-long', $('#latest-name').textContent.length > 14);
  $('#latest-amount').textContent = amount;
  $('#latest-amount').classList.toggle('is-long', amount.length > 9);
  if (key !== shownKey) {
    $('#latest').classList.remove('is-new');
    void $('#latest').offsetWidth;
    $('#latest').classList.add('is-new');
  }
  shownKey = key;

  const rows = data.pledges.filter(row => row.item_id === current?.id);
  $('#item-name').textContent = itemLabel(current);
  $('#item-count').textContent = rows.length ? `${rows.length} người` : '';
  $('#rows').replaceChildren(...rows.slice(0, 40).map(row => {
    const line = document.createElement('li');
    line.append(element('span', row.person_name), element('b', pledgeText(current, row.amount, row.unit)));
    return line;
  }));
  // A long table would not fit: only the current item and those with names already.
  const listed = data.items.filter(item => item === current || data.pledges.some(row => row.item_id === item.id));
  $('#totals').classList.toggle('is-many', listed.length > 8);
  $('#totals').replaceChildren(...listed.map(item => {
    const box = element('div', itemLabel(item));
    box.classList.toggle('is-current', item === current);
    box.append(element('b', totalText(item, data.pledges.filter(row => row.item_id === item.id))));
    return box;
  }));
}

$('#fullscreen').addEventListener('click', () => document.documentElement.requestFullscreen?.());
const keepAwake = async () => { try { if (document.visibilityState === 'visible') await navigator.wakeLock?.request('screen'); } catch { /* optional */ } };
document.addEventListener('visibilitychange', keepAwake);
keepAwake();
let idle;
const wake = () => { document.body.classList.remove('is-idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('is-idle'), 3000); };
document.addEventListener('mousemove', wake);
wake();

await createStore({ preview: access.preview, onChange: render }).load();
