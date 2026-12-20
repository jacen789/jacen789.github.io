import { setup, byId, element, downloadText } from '../../../shared/studio.js';
import { settle, cents, distribute, validate } from './engine.js';

setup();
const empty = () => ({ version: 1, members: [], entries: [] });
let book = empty();
let editing = null;
let summary = '';
const message = byId('status');
const money = amount => '¥' + (amount / 100).toFixed(2);
const transferText = entry => entry.payer + ' → ' + entry.to + '  ' + money(entry.amount);

function action(label, fn) {
  const btn = element('button', label);
  btn.type = 'button';
  btn.onclick = fn;
  return btn;
}

function readWeights() {
  return Array.from(byId('shares').children, row => {
    if (!row.querySelector('[type=checkbox]').checked) return 0;
    if (byId('method').value === 'even') return 1;
    const weight = row.querySelector('[type=number]').valueAsNumber;
    if (!Number.isInteger(weight) || weight < 1 || weight > 100) throw new Error('请填写 1 到 100 的整数份数。');
    return weight;
  });
}

function preview() {
  const output = byId('estimate');
  const rows = Array.from(byId('shares').children);
  for (const row of rows) row.querySelector('strong').textContent = '';
  if (book.members.length < 2) {
    output.textContent = '还需添加 ' + (2 - book.members.length) + ' 位同行人';
    return;
  }
  try {
    const weights = readWeights();
    const people = weights.filter(Boolean).length;
    if (!people) throw new Error('请勾选至少一位参与人。');
    if (!byId('amount').value) {
      output.textContent = '输入金额可预览 ' + people + ' 人的实际分摊';
      return;
    }
    const amount = cents(byId('amount').value);
    const shares = distribute(amount, weights);
    rows.forEach((row, i) => {
      row.querySelector('strong').textContent = weights[i] ? money(shares[i]) : '不参与';
    });
    const payer = byId('payer').value;
    output.textContent = '本笔预览 · ' + people + ' 人分摊 · ' + payer + ' 应收 ' +
      money(amount - shares[book.members.indexOf(payer)]);
  } catch (error) { output.textContent = error.message; }
}

function resetEditor(entry) {
  byId('entry').reset();
  byId('payer').replaceChildren(...book.members.map(name => new Option(name, name)));
  byId('shares').replaceChildren(...book.members.map((name, i) => {
    const row = element('div', '', 'row');
    const label = element('label', name);
    const check = element('input', '');
    check.type = 'checkbox';
    check.checked = !entry || !!entry.weights[i];
    label.prepend(check);
    const input = element('input', '');
    input.type = 'number';
    input.required = true;
    input.min = 1;
    input.max = 100;
    input.value = entry?.weights[i] || 1;
    input.ariaLabel = name + '份数';
    check.onchange = () => { input.disabled = !check.checked || byId('method').value === 'even'; };
    check.onchange();
    row.append(label, input, element('strong', ''));
    return row;
  }));
  if (entry) {
    byId('payer').value = entry.payer;
    byId('method').value = entry.weights.some(w => w > 1) ? 'weighted' : 'even';
    byId('item').value = entry.label;
    byId('amount').value = (entry.amount / 100).toFixed(2);
  }
  byId('editor').textContent = entry ? '02　编辑支出' : '02　记一笔';
  byId('save').textContent = entry ? '保存修改' : '记入账本';
  byId('cancel').hidden = !entry;
  byId('method').onchange();
  preview();
  byId('save').disabled = book.members.length < 2;
}
byId('method').onchange = () => {
  byId('shares').classList.toggle('even', byId('method').value === 'even');
  for (const input of byId('shares').querySelectorAll('[type=number]')) {
    input.disabled = byId('method').value === 'even' || !input.parentNode.querySelector('[type=checkbox]').checked;
  }
};

byId('entry').addEventListener('input', preview);
byId('entry').addEventListener('change', preview);

function openPayment(transfer) {
  const dialog = byId('payment');
  const input = byId('payment-value');
  const balance = byId('payment-balance');
  const save = byId('payment-save');
  byId('payment-route').textContent = transferText(transfer);
  function previewPayment() {
    try {
      const amount = cents(input.value);
      if (amount > transfer.amount) throw new Error('金额超过本笔待还款。');
      balance.textContent = amount === transfer.amount ? '本笔将结清' : '本笔还剩 ' + money(transfer.amount - amount);
      save.disabled = false;
      input.setAttribute('aria-invalid', 'false');
      return amount;
    } catch (error) {
      balance.textContent = error.message;
      save.disabled = true;
      input.setAttribute('aria-invalid', 'true');
      return null;
    }
  }
  function fillTotal() {
    input.value = (transfer.amount / 100).toFixed(2);
    previewPayment();
  }
  input.oninput = previewPayment;
  byId('payment-all').onclick = fillTotal;
  byId('payment-cancel').onclick = () => dialog.close();
  byId('payment-form').onsubmit = event => {
    event.preventDefault();
    const amount = previewPayment();
    if (!amount) return;
    try {
      commit({ ...transfer, amount });
      dialog.close();
    } catch (error) {
      balance.textContent = error.message;
    }
  };
  fillTotal();
  dialog.showModal();
  input.select();
}

function render() {
  editing = null;
  resetEditor();
  byId('summary').hidden = true;
  message.textContent = '';
  const { accounts, total, transfers } = settle(book);
  byId('total').textContent = money(total);
  const expenses = book.entries.filter(entry => entry.kind === 'expense').length;
  byId('trip-meta').textContent = book.members.length + ' 位同行人  ·  ' + expenses + ' 笔支出';
  byId('members').replaceChildren(...book.members.map((name, i) => action(name + ' ×', () => {
    if (book.entries.some(e => e.payer === name || e.to === name || e.weights?.[i])) return alert('该成员仍在流水中。');
    if (!confirm('移除 ' + name + '？')) return;
    book.members.splice(i, 1);
    book.entries.forEach(e => e.weights?.splice(i, 1));
    render();
  })));
  const lines = accounts.map(a => a.name + ' · 垫付 ' + money(a.paid) + ' · 分摊 ' + money(a.share) +
    (a.net === 0 ? ' · 已平' : (a.net > 0 ? ' · 应收 ' : ' · 应付 ') + money(Math.abs(a.net))));
  byId('balances').replaceChildren(...accounts.map(a => {
    const row = element('div', '', 'balance');
    const detail = element('small', '垫付 ' + money(a.paid) + ' · 分摊 ' + money(a.share));
    const net = element('strong', a.net ? (a.net > 0 ? '应收 ' : '应付 ') + money(Math.abs(a.net)) : '已平');
    if (a.net < 0) net.className = 'debit';
    row.append(element('b', a.name), net, detail);
    return row;
  }));
  byId('plan').replaceChildren(...transfers.map(t => {
    const row = element('div', '', 'row');
    row.append(element('p', transferText(t)), action('登记还款', () => openPayment(t)));
    return row;
  }));
  if (!transfers.length) byId('plan').textContent = total ? '已经结清' : book.members.length < 2 ? '添加同行人，或载入示例。' : '记入支出后生成转账方案。';
  const details = book.entries.map(e => e.kind === 'transfer' ? '还款 ' + transferText(e) :
    e.label + ' · ' + e.payer + ' 垫付 ' + money(e.amount) + ' ｜ ' +
      distribute(e.amount, e.weights).map((n, i) => e.weights[i] ? book.members[i] + ' ' + money(n) : '').filter(Boolean).join('，'));
  byId('log').replaceChildren(...details.map((text, i) => {
    const row = element('div', '', 'row');
    const entry = book.entries[i];
    row.append(element('p', text));
    if (entry.kind === 'expense') row.append(action('编辑', () => {
      editing = i;
      resetEditor(entry);
      byId('item').focus();
    }));
    row.append(action('删除', () => {
      if (!confirm('删除该笔流水并重新结算？')) return;
      book.entries.splice(i, 1);
      render();
    }));
    return row;
  }).reverse());
  summary = ['同行分账 · 合计 ' + money(total), ...lines, '结算建议', ...transfers.map(transferText), '流水', ...details].join('\n');
}
function commit(entry, index = null) {
  const entries = book.entries.slice();
  entries[index ?? entries.length] = entry;
  book = validate({ ...book, entries });
  render();
}
byId('quick-items').onclick = event => {
  if (event.target.tagName !== 'BUTTON') return;
  byId('item').value = event.target.textContent;
  byId('amount').focus();
  preview();
};
byId('add').onsubmit = event => {
  event.preventDefault();
  const name = byId('name').value.trim();
  try {
    const draft = {
      item: byId('item').value, amount: byId('amount').value, payer: byId('payer').value,
      method: byId('method').value, editing, weights: readWeights()
    };
    book = validate({ ...book, members: [...book.members, name], entries: book.entries.map(e =>
      e.kind === 'expense' ? { ...e, weights: [...e.weights, 0] } : e) });
    byId('name').value = '';
    render();
    editing = draft.editing;
    if (editing !== null) resetEditor(book.entries[editing]);
    byId('item').value = draft.item;
    byId('amount').value = draft.amount;
    if (draft.payer) byId('payer').value = draft.payer;
    byId('method').value = draft.method;
    draft.weights.forEach((weight, i) => {
      const row = byId('shares').children[i];
      row.querySelector('[type=checkbox]').checked = !!weight;
      row.querySelector('[type=number]').value = weight || 1;
    });
    byId('method').onchange();
    preview();
  } catch (error) { alert(error.message); }
};
byId('entry').onsubmit = event => {
  event.preventDefault();
  try {
    const weights = readWeights();
    commit({ kind: 'expense', label: byId('item').value.trim(), amount: cents(byId('amount').value),
      payer: byId('payer').value, weights }, editing);
    byId('total').scrollIntoView({ block: 'center' });
  } catch (error) { alert(error.message); }
};
byId('cancel').onclick = () => { editing = null; resetEditor(); };
function replace(value) {
  validate(value);
  if (book.members.length && !confirm('替换当前账本？未导出的内容会丢失。')) return;
  book = value;
  render();
}
byId('clear').onclick = () => replace(empty());
byId('sample').onclick = () => replace({ version: 1, members: ['小林','小雨','晓星'], entries: [
  { kind: 'expense', label: '午餐', payer: '小林', amount: 10000, weights: [1, 1, 1] },
  { kind: 'expense', label: '车费', payer: '小雨', amount: 3000, weights: [0, 2, 1] }
] });
byId('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(summary); message.textContent = '明细已复制'; }
  catch {
    const area = byId('summary');
    area.value = summary;
    area.hidden = false;
    area.select();
    message.textContent = '未获得剪贴板权限，请手动复制。';
  }
};
byId('export').onclick = () => downloadText('split-bill.json', JSON.stringify(book, null, 2));
byId('import').onclick = () => byId('file').click();
byId('file').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  try {
    if (file.size > 1000000) throw new Error('账本不能超过 1 MB。');
    replace(JSON.parse(await file.text()));
  } catch (error) { alert('导入失败，原账本保留。' + error.message); }
};
render();
