const budgets = { SD: 5000, RM: 13000, RQ: 5000 };
const currency = new Intl.NumberFormat('en-SG', { style: 'currency', currency: 'SGD' });
const calendarDate = new Intl.DateTimeFormat('en-SG', { dateStyle: 'medium', timeZone: 'UTC' });
const byId = (id) => document.getElementById(id);
const tabs = [...document.querySelectorAll('[role="tab"]')];
const dialog = byId('expense-dialog');
const expenseForm = byId('expense-form');
const itemInput = expenseForm.elements.namedItem('item');
const dateInput = expenseForm.elements.namedItem('expenseDate');
const dateField = byId('expense-date-field');
const unlockForm = byId('unlock');
const storageKey = 'family-spending-browser-access';

let api;
let accessToken = null;
let child = 'SD';
let expenses = null;
let readError = false;
let draft = null;
let saving = false;

function showMessage(id, message = '') {
  const element = byId(id);
  element.textContent = message;
  element.hidden = !message;
}

function formatMoney(cents) {
  return currency.format(cents / 100);
}

async function callApi(name, params) {
  const response = await fetch(`${api.url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: api.publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!response.ok) {
    const error = new Error('Supabase request failed');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function rememberAccess(token) {
  try {
    if (token) localStorage.setItem(storageKey, token);
    else localStorage.removeItem(storageKey);
    showMessage('setup-message');
  } catch {
    if (token) showMessage('setup-message', 'This browser can’t remember access. Enter the code again after reloading.');
  }
}

function render() {
  const rows = expenses?.filter((expense) => expense.child === child) ?? [];
  const budget = budgets[child];
  const spent = rows.reduce((total, expense) => total + expense.cost_cents, 0);
  const balance = budget - spent;
  const percent = spent / budget * 100;

  for (const tab of tabs) {
    const selected = tab.dataset.child === child;
    tab.setAttribute('aria-selected', selected);
    tab.tabIndex = selected ? 0 : -1;
  }
  byId('child-panel').setAttribute('aria-labelledby', `tab-${child}`);
  byId('budget').textContent = formatMoney(budget);
  byId('spent').textContent = expenses ? formatMoney(spent) : '—';
  byId('balance').textContent = expenses ? formatMoney(balance) : '—';
  byId('balance').classList.toggle('over-budget', Boolean(expenses) && balance < 0);
  byId('donut').toggleAttribute('data-ready', Boolean(expenses));
  byId('donut').style.setProperty('--used', `${Math.min(100, percent)}%`);
  byId('donut-label').textContent = expenses ? (percent > 100 ? '>100%' : `${Math.round(percent)}%`) : '—';

  byId('add-expense').disabled = !expenses;
  unlockForm.hidden = !api || Boolean(accessToken);
  byId('lock-tracker').hidden = !accessToken;
  byId('expense-rows').replaceChildren(...rows.map(expenseRow));
  byId('retry').hidden = !readError;
  showMessage('ledger-error', readError ? 'Couldn’t load expenses from Supabase.' : '');

  let empty = '';
  if (!api) empty = 'Connect Supabase to start tracking expenses.';
  else if (!accessToken) empty = 'Unlock the tracker to view and add expenses.';
  else if (readError) empty = '';
  else if (!expenses) empty = 'Loading expenses…';
  else if (!rows.length) empty = `No expenses for ${child} yet.`;
  showMessage('empty-state', empty);
}

function expenseRow(expense) {
  const row = document.createElement('tr');
  const date = row.insertCell();
  date.className = 'date';
  const time = document.createElement('time');
  time.dateTime = expense.expense_date;
  time.textContent = calendarDate.format(new Date(`${expense.expense_date}T00:00:00Z`));
  date.append(time);
  const item = row.insertCell();
  item.className = 'item';
  item.textContent = expense.item;
  const cost = row.insertCell();
  cost.className = 'cost';
  cost.textContent = formatMoney(expense.cost_cents);
  const remarks = row.insertCell();
  remarks.className = 'remarks';
  remarks.textContent = expense.remarks || '—';

  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'edit';
  edit.title = `Edit ${expense.item}`;
  edit.setAttribute('aria-label', edit.title);
  const pencil = document.createElement('span');
  pencil.className = 'pencil';
  pencil.setAttribute('aria-hidden', 'true');
  edit.append(pencil);
  edit.addEventListener('click', () => openExpense(expense));
  const actions = row.insertCell();
  actions.className = 'expense-actions';
  actions.append(edit);
  return row;
}

function newestFirst(a, b) {
  return b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at);
}

for (const [index, tab] of tabs.entries()) {
  tab.addEventListener('click', () => {
    child = tab.dataset.child;
    render();
  });

  tab.addEventListener('keydown', (event) => {
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs[next].click();
    tabs[next].focus();
  });
}

async function loadExpenses() {
  const token = accessToken;
  if (!token) return;
  readError = false;
  render();

  try {
    const all = [];
    let cursor = null;
    while (accessToken === token) {
      const page = await callApi('family_ledger', { p_token: token, p_action: 'list', p_id: cursor });
      if (accessToken !== token) return;
      all.push(...page);
      if (page.length < 500) break;
      cursor = page.at(-1).id;
    }
    expenses = all.sort(newestFirst);
  } catch (error) {
    if (accessToken !== token || handleExpiredAccess(error)) return;
    readError = true;
  }
  render();
}

function openExpense(expense) {
  draft = { id: expense?.id ?? crypto.randomUUID(), child, existing: Boolean(expense) };
  expenseForm.reset();
  itemInput.value = expense?.item ?? '';
  expenseForm.elements.cost.value = expense ? (expense.cost_cents / 100).toFixed(2) : '';
  dateField.hidden = !expense;
  dateInput.disabled = !expense;
  dateInput.value = expense?.expense_date ?? '';
  expenseForm.elements.remarks.value = expense?.remarks ?? '';
  byId('expense-title').textContent = `${expense ? 'Edit' : 'Add'} expense for ${child}`;
  byId('delete-expense').hidden = !expense;
  showMessage('expense-error');
  dialog.showModal();
}

async function saveExpense(remove = false) {
  if (saving || !draft || !accessToken) return;
  const token = accessToken;
  const { id, child: draftChild, existing } = draft;
  const fields = expenseForm.elements;
  const item = itemInput.value.trim();
  const amount = fields.cost.value.trim();
  const validAmount = /^(?:\d{1,6}(?:\.\d{1,2})?|\.\d{1,2})$/.test(amount);
  const cents = Math.round(Number(amount) * 100);
  const expenseDate = dateInput.value;

  if (!remove && !item) {
    showMessage('expense-error', 'Enter an item name.');
    itemInput.focus();
    return;
  }
  if (!remove && (!validAmount || cents <= 0)) {
    showMessage('expense-error', 'Enter a cost from $0.01 to $999,999.99 with up to two decimal places.');
    fields.cost.focus();
    return;
  }

  saving = true;
  for (const field of fields) field.disabled = true;
  showMessage('expense-error');

  try {
    const params = { p_token: token, p_id: id };
    if (remove) {
      await callApi('family_ledger', { ...params, p_action: 'delete' });
      if (accessToken !== token) return;
      expenses = expenses.filter((expense) => expense.id !== id);
    } else {
      const data = await callApi('family_ledger', {
        ...params,
        p_action: existing ? 'edit' : 'add',
        p_child: draftChild,
        p_item: item,
        p_cost_cents: cents,
        p_remarks: fields.remarks.value.trim(),
        ...(existing && { p_expense_date: expenseDate }),
      });
      if (accessToken !== token) return;
      expenses = [data, ...expenses.filter((expense) => expense.id !== id)]
        .sort(newestFirst);
    }
    dialog.close();
    render();
    byId('add-expense').focus();
  } catch (error) {
    if (accessToken !== token || handleExpiredAccess(error)) return;
    showMessage('expense-error', remove ? 'Couldn’t delete the expense. Try again.' : 'Couldn’t save the expense. Try again.');
  } finally {
    saving = false;
    for (const field of fields) field.disabled = false;
    dateInput.disabled = dateField.hidden;
  }
}

byId('add-expense').addEventListener('click', () => openExpense());
byId('retry').addEventListener('click', loadExpenses);
byId('cancel-expense').addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', (event) => {
  if (saving) event.preventDefault();
});
dialog.addEventListener('close', () => {
  draft = null;
  expenseForm.reset();
});
expenseForm.addEventListener('submit', (event) => {
  event.preventDefault();
  saveExpense();
});
byId('delete-expense').addEventListener('click', () => {
  if (confirm('Delete this expense?')) saveExpense(true);
});

unlockForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { code } = unlockForm.elements;
  const submit = unlockForm.querySelector('[type="submit"]');
  code.disabled = true;
  submit.disabled = true;
  showMessage('unlock-error');

  try {
    const token = await callApi('family_unlock', { p_code: code.value.trim() });
    rememberAccess(token);
    unlockForm.reset();
    applyAccess(token);
  } catch (error) {
    showMessage('unlock-error', error.status === 401 ? 'Incorrect family code.' : 'Couldn’t unlock the tracker. Try again.');
  } finally {
    code.disabled = false;
    submit.disabled = false;
  }
});

byId('lock-tracker').addEventListener('click', () => {
  const token = accessToken;
  rememberAccess(null);
  applyAccess(null);
  unlockForm.elements.code.focus();
  callApi('family_ledger', { p_token: token, p_action: 'lock' }).catch(() => {});
});

function applyAccess(token) {
  if (token === accessToken) return;
  accessToken = token;
  expenses = null;
  readError = false;
  showMessage('unlock-error');
  if (dialog.open) dialog.close();
  if (token) loadExpenses();
  else render();
}

function handleExpiredAccess(error) {
  if (error.status !== 401) return false;
  rememberAccess(null);
  applyAccess(null);
  showMessage('unlock-error', 'Enter the family code to unlock this browser again.');
  unlockForm.elements.code.focus();
  return true;
}

window.addEventListener('storage', (event) => {
  if (api && event.storageArea === localStorage && (event.key === storageKey || event.key === null)) {
    applyAccess(event.newValue);
  }
});

function connect() {
  const { url, publishableKey } = window.expenseTrackerConfig ?? {};
  if (!url || !publishableKey) {
    showMessage('setup-message', 'Add the project URL and publishable key in supabase-config.js.');
    render();
    return;
  }

  api = { url: url.replace(/\/$/, ''), publishableKey };
  render();
  try {
    applyAccess(localStorage.getItem(storageKey));
  } catch { /* An unlocked session still works when browser storage is blocked. */ }
}

connect();
