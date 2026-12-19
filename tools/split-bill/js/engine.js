export function cents(text) {
  const parts = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!parts) throw new Error('请填写正数金额，最多八位整数、两位小数。');
  const result = Number(parts[1]) * 100 + Number((parts[2] || '').padEnd(2, '0'));
  if (!result) throw new Error('金额必须大于零。');
  return result;
}

const validName = (text, length) => typeof text === 'string' && text.length > 0 &&
  text.length <= length && text === text.trim() && !/[\u0000-\u001f]/.test(text);

export function validate(book) {
  if (book?.version !== 1 || !Array.isArray(book.members) || !Array.isArray(book.entries)) {
    throw new Error('请使用同行分账导出的版本 1 账本。');
  }
  const { members, entries } = book;
  const names = new Set(members);
  if (names.size !== members.length || members.length > 40 || members.some(n => !validName(n, 18))) {
    throw new Error('请使用不重复的昵称，最多 40 人。');
  }
  if (entries.length > 1000) throw new Error('每个账本最多 1000 笔。');
  for (const entry of entries) {
    if (!names.has(entry?.payer) || !Number.isInteger(entry.amount) || entry.amount <= 0 || entry.amount >= 1e10) {
      throw new Error('请检查付款人和金额。');
    }
    if (entry.kind === 'transfer') {
      if (!names.has(entry.to) || entry.to === entry.payer) throw new Error('收款人无效。');
    } else if (entry.kind !== 'expense' || !validName(entry.label, 40) || !Array.isArray(entry.weights) ||
      entry.weights.length !== members.length || !entry.weights.some(Boolean) ||
      entry.weights.some(w => !Number.isInteger(w) || w < 0 || w > 100)) {
      throw new Error('请填写项目、勾选参与人并输入有效份数。');
    }
  }
  return book;
}

// Largest remainder allocation with a stable tie break. All products fit in
// safe integers under the member, weight and amount limits above.
export function distribute(amount, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map(w => Math.floor(amount * w / sum));
  const remaining = amount - shares.reduce((a, b) => a + b, 0);
  const order = weights.map((w, i) => ({ i, remainder: amount * w % sum }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  for (const { i } of order.slice(0, remaining)) shares[i]++;
  return shares;
}

export function settle(book) {
  const { members, entries } = validate(book);
  const accounts = members.map(name => ({ name, paid: 0, share: 0, net: 0 }));
  let total = 0;
  for (const entry of entries) {
    const payer = accounts[members.indexOf(entry.payer)];
    payer.net += entry.amount;
    if (entry.kind === 'transfer') {
      accounts[members.indexOf(entry.to)].net -= entry.amount;
      continue;
    }
    total += entry.amount;
    payer.paid += entry.amount;
    distribute(entry.amount, entry.weights).forEach((value, i) => {
      accounts[i].share += value;
      accounts[i].net -= value;
    });
  }
  const transfers = [];
  const balances = accounts.map(a => a.net);
  while (balances.some(n => n < 0)) {
    const from = balances.indexOf(Math.min(...balances));
    const to = balances.indexOf(Math.max(...balances));
    // Keep each suggested repayment within the same per-entry cap as expenses.
    const amount = Math.min(-balances[from], balances[to], 9999999999);
    transfers.push({ kind: 'transfer', payer: members[from], to: members[to], amount });
    balances[from] += amount;
    balances[to] -= amount;
  }
  return { total, accounts, transfers };
}
