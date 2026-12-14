// Quantities are counts of whole units. Timestamps are milliseconds since epoch.
export const WEEK = 7 * 24 * 60 * 60 * 1000;
const WINDOW = 13;
const TARGET = 8;
const LOW = 3;

// Keep the receipt together with the result. Replaying the same operation must
// return the original outcome, even after the SKU has changed again.
export function apply(state, command, at) {
  const { requestId, sku, action, units } = command;
  if (typeof requestId !== 'string' || !requestId.trim()) throw new Error('Missing request ID.');
  if (!['use', 'receive', 'count'].includes(action)) throw new Error('Unknown movement.');
  if (!Number.isSafeInteger(units) || units < (action === 'count' ? 0 : 1)) {
    throw new Error('Enter a valid whole number of units.');
  }
  if (!Number.isSafeInteger(at) || at < 0) throw new Error('Invalid timestamp.');
  const previous = state.receipts.find(entry => entry.requestId === requestId);
  if (previous) {
    if (previous.sku !== sku || previous.action !== action || previous.units !== units) {
      throw new Error('Request ID already used for a different operation.');
    }
    return { state, receipt: previous, replay: true };
  }

  const item = state.items.find(row => row.sku === sku);
  if (!item) throw new Error('Unknown SKU.');
  const before = item.stock;
  const after = action === 'count' ? units
    : action === 'receive' ? before + units
    : Math.max(0, before - units);
  if (!Number.isSafeInteger(after)) throw new Error('Stock would exceed the supported range.');

  const delta = after - before;
  const receipt = { requestId, sku, action, units, at, before, delta, after };
  const next = {
    items: state.items.map(row => row === item ? { ...row, stock: after } : row),
    movements: delta === 0 ? state.movements : [receipt, ...state.movements],
    receipts: [receipt, ...state.receipts],
  };
  return { state: next, receipt, replay: false };
}

// Buckets run oldest to newest. The final one covers the most recent seven days.
export function forecast(item, movements, now) {
  const history = Array(WINDOW).fill(0);
  let firstSeen = item.created;
  for (const event of movements) {
    const age = now - event.at;
    if (event.sku !== item.sku || age < 0 || age > WINDOW * WEEK) continue;
    if (event.delta >= 0 || !['use', 'adjust'].includes(event.action)) continue;
    const index = Math.max(0, WINDOW - 1 - Math.floor(age / WEEK));
    history[index] -= event.delta;
    firstSeen = Math.min(firstSeen, event.at);
  }
  const weeks = Math.max(1, Math.min(WINDOW, (now - firstSeen) / WEEK));
  const rate = history.reduce((sum, n) => sum + n, 0) / weeks;
  const cover = rate ? item.stock / rate : null;
  const low = item.min > 0 && item.stock <= item.min;
  const status = low ? 'Low stock' : cover !== null && cover < LOW ? 'Low cover' : 'Stocked';
  const target = Math.max(Math.ceil(rate * TARGET), item.min * 2, item.min + 1);
  const order = status === 'Stocked' ? 0 : Math.max(0, target - item.stock);
  return { history, rate, cover, status, target, order };
}

// Invented opening balances and 13 weeks of consumption for a packaging room.
export function warehouse(now) {
  const catalog = [
    ['PK-014', 'Kraft mailers', 'A-01', 8, 10, [4, 5, 3, 6, 7, 4, 5, 7, 2, 4, 6, 5, 7]],
    ['PK-028', 'Padded envelopes', 'A-02', 25, 12, [2, 3, 4, 3, 3, 5, 2, 3, 4, 3, 4, 3, 3]],
    ['PK-042', 'Shipping cartons', 'B-06', 72, 24, [10, 8, 12, 10, 14, 8, 9, 12, 7, 12, 9, 10, 9]],
    ['SE-006', 'Paper tape', 'C-01', 12, 5, [5, 4, 5, 6, 4, 6, 8, 7, 5, 4, 3, 4, 4]],
    ['SE-012', 'Thermal labels', 'C-03', 36, 8, [1, 2, 3, 2, 1, 3, 2, 4, 3, 2, 1, 2, 2]],
    ['WR-021', 'Tissue paper', 'D-02', 42, 10, [3, 4, 6, 4, 3, 2, 4, 5, 2, 1, 5, 3, 4]],
  ];
  const items = [];
  const movements = [];
  for (const [sku, name, bin, stock, min, usage] of catalog) {
    items.push({ sku, name, bin, stock, min, created: now - WINDOW * WEEK });
    let balance = stock + usage.reduce((sum, units) => sum + units, 0);
    usage.forEach((units, i) => {
      const at = now - (WINDOW - i - 0.5) * WEEK;
      movements.push({ sku, action: 'use', at, units, delta: -units, before: balance,
        after: balance - units, requestId: 'seed-' + sku + '-' + (i + 1) });
      balance -= units;
    });
  }
  movements.sort((a, b) => b.at - a.at);
  return { items, movements, receipts: [...movements] };
}
