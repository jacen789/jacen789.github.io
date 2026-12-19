import test from 'node:test';
import assert from 'node:assert/strict';
import { cents, distribute, settle, validate } from '../js/engine.js';

const book = {
  version: 1, members: ['A', 'B', 'C'],
  entries: [
    { kind: 'expense', payer: 'A', amount: 10000, label: '午餐', weights: [1, 1, 1] },
    { kind: 'expense', payer: 'B', amount: 3000, label: '车费', weights: [0, 2, 1] }
  ]
};

test('currency parser rejects rounding, zero, exponent notation and out of range numbers', () => {
  assert.equal(cents('0.29'), 29);
  assert.equal(cents(' 123.5 '), 12350);
  for (const text of ['0', '0.001', '1e3', 'NaN', '-2', '100000000', '']) assert.throws(() => cents(text));
});

test('largest remainders receive spare cents, stable ties follow member order', () => {
  assert.deepEqual(distribute(10000, [1, 1, 1]), [3334, 3333, 3333]);
  assert.deepEqual(distribute(2, [0, 2, 3, 4]), [0, 0, 1, 1]);
  for (let i = 1; i <= 1000; i++) {
    const amounts = distribute(9999999999 - i, [i % 20, i % 11, 1, 100, 0]);
    assert.equal(amounts.reduce((a, b) => a + b), 9999999999 - i);
    assert.equal(amounts.at(-1), 0);
  }
});

test('partial repayment changes the plan but never the original expense total', () => {
  const first = settle(book);
  assert.deepEqual(first.accounts.map(a => a.net), [6666, -2333, -4333]);
  const partial = { ...book, entries: [...book.entries, { ...first.transfers[0], amount: 1000 }] };
  const second = settle(partial);
  assert.deepEqual(second.accounts.map(a => a.net), [5666, -2333, -3333]);
  const final = settle({ ...book, entries: [...partial.entries, ...second.transfers] });
  assert.deepEqual(final.transfers, []);
  assert.equal(final.total, 13000);
});

test('invalid imports cannot create phantom payers, fractional cents or empty splits', () => {
  for (const patch of [{ amount: 0.5 }, { weights: [0, 0, 0] }, { payer: 'D' }, { weights: [2] }, { kind: 'other' }]) {
    assert.throws(() => validate({ ...book, entries: [{ ...book.entries[0], ...patch }] }));
  }
  assert.throws(() => validate({ ...book, version: 2 }));
  assert.deepEqual(validate(JSON.parse(JSON.stringify(book))), book);
});

test('combined debts larger than a single entry can be repaid in valid installments', () => {
  const row = { ...book.entries[0], amount: 9999999999, weights: [0, 1, 0] };
  const data = { ...book, entries: [row, row] };
  const { transfers } = settle(data);
  assert.equal(transfers.length, 2);
  assert.deepEqual(settle({ ...data, entries: [...data.entries, ...transfers] }).transfers, []);
});
