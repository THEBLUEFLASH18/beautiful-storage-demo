import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, warehouse, forecast, WEEK } from './stock.mjs';

const at = 100 * WEEK;
const initial = warehouse(at);
const first = { requestId: 'A', sku: 'PK-014', action: 'use', units: 2 };
const report = state => forecast(state.items[0], state.movements, at);

test('13 weeks of mailer usage produce a 32-unit order', () => {
  const { rate, cover, order, target, history } = report(initial);
  assert.deepEqual([rate, cover, order, target, history.length], [5, 1.6, 32, 40, 13]);
});

test('a retry after another movement preserves both the first receipt and current stock', () => {
  const a = apply(initial, first, at);
  const b = apply(a.state, { ...first, requestId: 'B', action: 'receive', units: 10 }, at);
  const retry = apply(b.state, first, at + 100);
  assert.equal(initial.items[0].stock, 8);
  assert.equal(a.receipt.after, 6);
  assert.equal(retry.replay, true);
  assert.equal(retry.receipt, a.receipt);
  assert.equal(retry.state, b.state);
  assert.equal(retry.state.items[0].stock, 16);
  assert.equal(retry.state.movements.length, initial.movements.length + 2);
  assert.equal(report(b.state).rate, 67 / 13);
});

test('a changed payload cannot reuse the same ID', () => {
  const { state } = apply(initial, first, at);
  for (const patch of [{ units: 5 }, { action: 'count' }, { sku: 'PK-028' }]) {
    assert.throws(() => apply(state, { ...first, ...patch }, at), /different operation/);
  }
});

test('count corrections and receipts do not inflate demand', () => {
  const { state } = apply(initial, { ...first, action: 'count', units: 0 }, at);
  assert.equal(state.movements[0].delta, -8);
  assert.equal(report(state).rate, 5);
  assert.equal(report(state).order, 40);
  const receipt = apply(state, { ...first, requestId: 'B', action: 'receive', units: 45 }, at);
  assert.equal(report(receipt.state).order, 0);
  assert.equal(report(receipt.state).rate, 5);
});

test('a shortage records only actual consumption', () => {
  const { receipt, state } = apply(initial, { ...first, units: 25 }, at);
  assert.deepEqual([receipt.before, receipt.delta, receipt.after], [8, -8, 0]);
  assert.equal(report(state).rate, 73 / 13);
});

test('empty-bin retry cannot consume a later delivery', () => {
  const empty = apply(initial, { ...first, requestId: 'zero', action: 'count', units: 0 }, at);
  const a = apply(empty.state, first, at);
  assert.equal(a.state.movements.length, empty.state.movements.length);
  const b = apply(a.state, { ...first, requestId: 'B', action: 'receive' }, at);
  assert.equal(apply(b.state, first, at).state.items[0].stock, 2);
});

test('zero usage gives unknown cover and uses the minimum as a floor', () => {
  const item = { ...initial.items[0], stock: 10 };
  const { cover, order } = forecast(item, [], at);
  assert.equal(cover, null);
  assert.equal(order, 10);
});

test('exclude older, future and unrelated events, include the window boundary', () => {
  const item = initial.items[0];
  const event = { sku: item.sku, action: 'adjust', at: at - 13 * WEEK, delta: -13 };
  const { rate, history } = forecast(item, [
    event, { ...event, at: event.at - 1 }, { ...event, at: at + 1 }, { ...event, sku: 'other' }
  ], at);
  assert.equal(rate, 1);
  assert.equal(history[0], 13);
});

test('a new SKU gets one week of exposure and exactly three weeks of cover is sufficient', () => {
  const item = { sku: 'new', created: at, stock: 12, min: 1 };
  const usage = [{ sku: item.sku, action: 'use', at, delta: -4 }];
  assert.equal(forecast(item, usage, at).order, 0);
  assert.equal(forecast({ ...item, stock: 11 }, usage, at).order, 21);
});

test('invalid movements are rejected', () => {
  for (const units of [0, -1, Infinity, NaN, 1.5, '1']) {
    assert.throws(() => apply(initial, { ...first, units }, at), /whole number/);
  }
  assert.throws(() => apply(initial, { ...first, action: 'other' }, at), /Unknown movement/);
  assert.throws(() => apply(initial, { ...first, sku: 'unknown' }, at), /Unknown SKU/);
  assert.throws(() => apply(initial, { ...first, requestId: '' }, at), /Missing request/);
});
