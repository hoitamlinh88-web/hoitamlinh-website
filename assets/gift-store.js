// Data for the gift board, shared by admin-phat-qua.html and man-hinh-phat-qua.html.
// Lines that cannot be saved (venue Wi-Fi drops) wait in localStorage and are sent again.
import { supabase } from './supabase-client.js';

const QUEUE_KEY = 'htl-gift-queue';
const DEMO_KEY = 'htl-gift-demo';
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const check = ({ data, error }) => { if (error) throw error; return data; };

export function createStore({ preview = false, onChange = () => {} } = {}) {
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('htl-gift') : null;
  let queue = read(QUEUE_KEY, []);
  let loading = null, again = false, sending = null;
  let boardChanges = null;  // kept on top of what the server says until it is saved
  const data = { items: [], pledges: [], board: { title: '', current_item_id: null }, waiting: 0, online: true };

  const demo = () => read(DEMO_KEY, {
    items: [{ id: 'i1', name: 'Tiền', unit: '$', position: 1, kind: 'people', value: '' }, { id: 'i2', name: 'Cam', unit: 'thùng', position: 2 }],
    pledges: [], board: { title: 'Đăng ký phát quà', current_item_id: 'i1' }
  });
  const writeDemo = change => { const state = demo(); change(state); localStorage.setItem(DEMO_KEY, JSON.stringify(state)); };
  const saveQueue = () => { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); data.waiting = queue.length; };

  async function allPledges() {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const page = check(await supabase.from('gift_pledges').select('*').order('created_at', { ascending: false }).order('id').range(from, from + 999));
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  }

  async function fetchAll() {
    if (preview) { Object.assign(data, demo()); return; }
    const [items, pledges, board] = await Promise.all([
      supabase.from('gift_items').select('*').order('position').order('created_at').then(check),
      allPledges(),
      supabase.from('gift_board').select('*').eq('id', 1).single().then(check)
    ]);
    queue = read(QUEUE_KEY, []);
    const saved = new Set(pledges.map(row => row.id));
    Object.assign(data, { items, board: { ...board, ...boardChanges }, waiting: queue.length, pledges: [...queue.filter(row => !saved.has(row.id)), ...pledges].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)) });
  }

  // One load at a time; a change that arrives meanwhile triggers one more.
  function load() {
    if (loading) { again = true; return loading; }
    loading = (async () => {
      do {
        again = false;
        try { await fetchAll(); data.online = true; } catch (error) { data.online = false; console.warn('gift board', error); }
      } while (again);
    })().finally(() => { loading = null; onChange(data); });
    return loading;
  }
  const changed = () => { channel?.postMessage('changed'); return load(); };

  function flush() {
    if (preview || !queue.length) return Promise.resolve();
    sending ||= (async () => {
      const batch = [...queue];
      const { error } = await supabase.from('gift_pledges').upsert(batch, { onConflict: 'id' });
      if (error) { console.warn('gift board save', error); return; }
      const done = new Set(batch.map(row => JSON.stringify(row)));
      queue = queue.filter(row => !done.has(JSON.stringify(row)));
      saveQueue();
      await changed();
    })().catch(error => console.warn('gift board save', error)).finally(() => { sending = null; });
    return sending;
  }

  async function saveBoard() {
    const sent = boardChanges;
    if (!sent) return;
    const { error } = await supabase.from('gift_board').update(sent).eq('id', 1);
    if (error) { console.warn('gift board save', error); return; }  // the timer tries again
    if (boardChanges === sent) boardChanges = null;
    await changed();
  }

  const api = {
    data, load,
    async addPledge({ item, name, amount, unit, member }) {
      const row = { id: crypto.randomUUID(), item_id: item.id, person_name: name.slice(0, 120), member_id: member?.id || null, amount: Math.round(amount * 100) / 100, unit: (unit || '').slice(0, 30), created_at: new Date().toISOString() };
      if (preview) { writeDemo(state => state.pledges.unshift(row)); return changed(); }
      queue.push(row);
      saveQueue();
      data.pledges = [row, ...data.pledges];
      onChange(data);
      await sending;
      return flush();
    },
    async updatePledge(id, values) {
      if (preview) { writeDemo(state => Object.assign(state.pledges.find(row => row.id === id), values)); return changed(); }
      await sending;
      const waiting = queue.find(row => row.id === id);
      if (waiting) { Object.assign(waiting, values); saveQueue(); await flush(); return load(); }
      check(await supabase.from('gift_pledges').update(values).eq('id', id));
      return changed();
    },
    async removePledge(id) {
      if (preview) { writeDemo(state => { state.pledges = state.pledges.filter(row => row.id !== id); }); return changed(); }
      await sending;
      if (queue.some(row => row.id === id)) { queue = queue.filter(row => row.id !== id); saveQueue(); }
      check(await supabase.from('gift_pledges').delete().eq('id', id));
      return changed();
    },
    async clearPledges() {
      if (preview) { writeDemo(state => { state.pledges = []; }); return changed(); }
      await sending;
      queue = []; saveQueue();
      check(await supabase.from('gift_pledges').delete().gte('created_at', '1970-01-01'));
      return changed();
    },
    async addItem(name, unit) {
      const position = Math.max(0, ...data.items.map(item => item.position)) + 1;
      if (preview) { writeDemo(state => state.items.push({ id: crypto.randomUUID(), name, unit, position })); return changed(); }
      check(await supabase.from('gift_items').insert({ name, unit, position }));
      return changed();
    },
    async updateItem(id, values) {
      if (preview) { writeDemo(state => Object.assign(state.items.find(item => item.id === id), values)); return changed(); }
      check(await supabase.from('gift_items').update(values).eq('id', id));
      return changed();
    },
    async removeItem(id) {
      if (preview) { writeDemo(state => { state.items = state.items.filter(item => item.id !== id); }); return changed(); }
      check(await supabase.from('gift_items').delete().eq('id', id));
      return changed();
    },
    async updateBoard(values) {
      Object.assign(data.board, values);
      onChange(data);
      if (preview) { writeDemo(state => Object.assign(state.board, values)); return changed(); }
      boardChanges = { ...boardChanges, ...values };
      return saveBoard();
    }
  };

  data.waiting = queue.length;
  channel?.addEventListener('message', load);
  if (!preview) {
    // Realtime is the fast path; the timer covers dropped connections.
    const live = supabase.channel('gift-board');
    ['gift_items', 'gift_pledges', 'gift_board'].forEach(table => live.on('postgres_changes', { event: '*', schema: 'public', table }, load));
    live.subscribe();
    window.setInterval(() => { flush(); saveBoard(); load(); }, 4000);
  }
  return api;
}

export function totalsOf(pledges) {
  const totals = new Map();
  pledges.forEach(row => totals.set(row.unit, (totals.get(row.unit) || 0) + Number(row.amount)));
  return [...totals];
}
