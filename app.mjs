import { warehouse, forecast, apply } from './stock.mjs';

const el = id => document.getElementById(id);
let stockroom;
let selected;
let sequence;

function element(tag, text, className = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function reset() {
  stockroom = warehouse(Date.now());
  sequence = 0;
  selected = stockroom.items[0].sku;
  el('search').value = '';
  el('filter').setAttribute('aria-pressed', 'false');
  el('move').reset();
  el('units').min = 1;
  render();
}

function render(message = '') {
  const now = Date.now();
  const rows = stockroom.items.map(item => ({ item, ...forecast(item, stockroom.movements, now) }));
  const low = rows.filter(row => row.order > 0).length;
  const total = rows.reduce((sum, row) => sum + row.item.stock, 0);
  el('summary').replaceChildren(...[[rows.length, 'SKUs'], [total, 'Units'], [low, 'To reorder']].map(([n, label]) => {
    const metric = element('span', '');
    metric.append(element('strong', n), label);
    return metric;
  }));

  const search = el('search').value.trim().toLowerCase();
  const filter = el('filter').getAttribute('aria-pressed') === 'true';
  const visible = rows.filter(({ item, order }) => (!filter || order) &&
    [item.sku, item.name, item.bin].some(field => field.toLowerCase().includes(search)));
  // Preserve a selection after a stock change so the operator can see the result
  // and retry even if the item no longer matches the filter.
  if (!message && visible.length && !visible.some(row => row.item.sku === selected)) {
    selected = visible[0].item.sku;
  }
  el('items').replaceChildren();
  for (const { item, status, order } of visible) {
    const row = element('button', '', 'grid row');
    row.setAttribute('aria-pressed', String(item.sku === selected));
    const title = element('span', item.name);
    title.append(element('small', item.sku));
    row.append(title, element('span', item.bin), element('b', item.stock),
      element('span', status, 'badge' + (order ? ' warn' : '')));
    row.addEventListener('click', () => {
      selected = item.sku;
      render();
      el('items').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    });
    el('items').append(row);
  }
  if (!visible.length) el('items').append(element('p', 'No matches. Clear a filter to see more items.', 'empty'));

  const current = rows.find(row => row.item.sku === selected);
  const { item, rate, cover, history, order, target } = current;
  el('name').textContent = item.name;
  el('sku').textContent = item.sku + ' / ' + item.bin;
  el('stock').textContent = item.stock;
  el('rate').textContent = rate.toFixed(1);
  el('cover').textContent = cover === null ? '—' : cover.toFixed(1);
  el('chart').setAttribute('aria-label', 'Weekly usage, oldest first: ' + history.join(', '));
  el('chart').replaceChildren(...history.map(units => {
    const bar = element('div', '');
    bar.dataset.units = units;
    bar.style.height = (units / Math.max(1, ...history) * 100) + '%';
    return bar;
  }));
  el('order').className = order ? 'warn' : '';
  const title = order ? 'Reorder ' + order + ' units' : 'Stock level sufficient';
  const reason = item.stock <= item.min ? 'At or below minimum' : 'Less than 3 weeks left';
  el('order').replaceChildren(element('b', title), element('span',
    (order ? reason + ' · Target ' + target : 'No order needed') + ' · Min ' + item.min));

  const latest = stockroom.receipts.find(row => row.sku === selected && !row.requestId.startsWith('seed-'));
  el('retry').disabled = !latest;
  el('retry').onclick = latest ? () => submit(latest) : null;
  el('message').textContent = message || (latest ? 'Last request ' + latest.requestId : 'Record a movement to try a safe retry.');
  el('history-caption').textContent = item.sku + ' · Latest 5 changes';
  const actions = { use: 'Use stock', receive: 'Receive', count: 'Set count' };
  const entries = stockroom.movements.filter(row => row.sku === selected).slice(0, 5);
  el('ledger').replaceChildren(...entries.map(entry => {
    const row = element('tr', '');
    const date = new Date(entry.at).toLocaleString('en-US', {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
    });
    const delta = entry.delta > 0 ? '+' + entry.delta : entry.delta;
    for (const text of [entry.requestId, date, actions[entry.action], entry.before, delta, entry.after]) {
      row.append(element('td', text));
    }
    return row;
  }));
}

function submit(command) {
  try {
    const { state, receipt, replay } = apply(stockroom, command, Date.now());
    stockroom = state;
    const clamped = receipt.action === 'use' && receipt.units > receipt.before;
    const result = clamped ? 'Only ' + receipt.before + ' available. ' : '';
    const summary = replay ? 'Duplicate ignored. Balance unchanged.'
      : result + receipt.before + ' → ' + receipt.after + ' units.';
    render(receipt.requestId + ' · ' + summary);
  } catch (error) {
    el('message').textContent = error.message;
  }
}

el('move').onsubmit = event => {
  event.preventDefault();
  submit({ requestId: 'TX-' + String(++sequence).padStart(4, '0'), sku: selected,
    units: el('units').valueAsNumber, action: el('action').value });
};
el('action').onchange = () => {
  el('units').min = el('action').value === 'count' ? '0' : '1';
};
el('reset').onclick = reset;
el('filter').onclick = () => {
  const filter = el('filter');
  filter.setAttribute('aria-pressed', String(filter.getAttribute('aria-pressed') !== 'true'));
  render();
};
el('search').oninput = () => render();
reset();
