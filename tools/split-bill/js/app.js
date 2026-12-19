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
    row.append(label, input);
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
  byId('save').disabled = book.members.length < 2;
}
byId('method').onchange = () => {
  byId('shares').classList.toggle('even', byId('method').value === 'even');
  for (const input of byId('shares').querySelectorAll('[type=number]')) {
    input.disabled = byId('method').value === 'even' || !input.parentNode.querySelector('[type=checkbox]').checked;
  }
};

function render() {
  editing = null;
  resetEditor();
  byId('summary').hidden = true;
  message.textContent = '';
  const { accounts, total, transfers } = settle(book);
  byId('total').textContent = money(total);
  byId('members').replaceChildren(...book.members.map((name, i) => action(name + ' ×', () => {
    if (book.entries.some(e => e.payer === name || e.to === name || e.weights?.[i])) return alert('该成员仍在流水中。');
    if (!confirm('移除 ' + name + '？')) return;
    book.members.splice(i, 1);
    book.entries.forEach(e => e.weights?.splice(i, 1));
    render();
  })));
  const lines = accounts.map(a => a.name + ' · 垫付 ' + money(a.paid) + ' · 分摊 ' + money(a.share) +
    (a.net === 0 ? ' · 已平' : (a.net > 0 ? ' · 应收 ' : ' · 应付 ') + money(Math.abs(a.net))));
  byId('balances').replaceChildren(...lines.map(text => element('p', text)));
  byId('plan').replaceChildren(...transfers.map(t => {
    const row = element('div', '', 'row');
    row.append(element('p', transferText(t)), action('登记还款', () => {
      const input = prompt('确认实际已转金额（元），可部分还款。此操作只记账。', (t.amount / 100).toFixed(2));
      if (input === null) return;
      try {
        const amount = cents(input);
        if (amount > t.amount) throw new Error('金额超过本笔待还款。');
        commit({ ...t, amount });
      } catch (error) { alert(error.message); }
    }));
    return row;
  }));
  if (!transfers.length) byId('plan').textContent = total ? '已经结清' : '添加两位同行人，或载入示例。';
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
byId('add').onsubmit = event => {
  event.preventDefault();
  const name = byId('name').value.trim();
  try {
    book = validate({ ...book, members: [...book.members, name], entries: book.entries.map(e =>
      e.kind === 'expense' ? { ...e, weights: [...e.weights, 0] } : e) });
    byId('name').value = '';
    render();
  } catch (error) { alert(error.message); }
};
byId('entry').onsubmit = event => {
  event.preventDefault();
  try {
    const weights = Array.from(byId('shares').children, row => !row.querySelector('input').checked ? 0 :
      byId('method').value === 'even' ? 1 : Number(row.lastChild.value));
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
