const budgets = { SD: 5000, RM: 13000, RQ: 5000 };
const expenseColumns = 'id,child,item,cost_cents,remarks,created_at';
const currency = new Intl.NumberFormat('en-SG', { style: 'currency', currency: 'SGD' });
const byId = (id) => document.getElementById(id);
const tabs = [...document.querySelectorAll('[role="tab"]')];
const dialog = byId('expense-dialog');
const expenseForm = byId('expense-form');
const signInForm = byId('sign-in');

let client;
let account = null;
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
  byId('expense-rows').replaceChildren(...rows.map(expenseRow));
  byId('retry').hidden = !readError;
  showMessage('ledger-error', readError ? 'Couldn’t load expenses from Supabase.' : '');

  let empty = '';
  if (!client) empty = 'Connect Supabase to start tracking expenses.';
  else if (!account) empty = 'Sign in to view and add expenses.';
  else if (readError) empty = '';
  else if (!expenses) empty = 'Loading expenses…';
  else if (!rows.length) empty = `No expenses for ${child} yet.`;
  showMessage('empty-state', empty);
}

function expenseRow(expense) {
  const row = document.createElement('tr');
  row.insertCell().textContent = expense.item;
  const cost = row.insertCell();
  cost.className = 'cost';
  cost.textContent = formatMoney(expense.cost_cents);
  row.insertCell().textContent = expense.remarks || '—';

  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'edit';
  edit.textContent = 'Edit';
  edit.setAttribute('aria-label', `Edit ${expense.item}`);
  edit.addEventListener('click', () => openExpense(expense));
  row.insertCell().append(edit);
  return row;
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
  const currentAccount = account;
  if (!currentAccount) return;
  readError = false;
  render();

  try {
    const all = [];
    let cursor;
    while (account === currentAccount) {
      let query = client.from('family_expenses').select(expenseColumns)
        .eq('owner_id', currentAccount.id).order('id').limit(500);
      if (cursor) query = query.gt('id', cursor);
      const { data, error } = await query;
      if (error) throw error;
      if (account !== currentAccount) return;
      if (!data.length) break;
      all.push(...data);
      cursor = data.at(-1).id;
    }
    expenses = all.sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch (error) {
    if (account !== currentAccount) return;
    console.error('Could not load expenses', error);
    readError = true;
  }
  render();
}

function openExpense(expense) {
  draft = { id: expense?.id ?? crypto.randomUUID(), child, existing: Boolean(expense) };
  expenseForm.reset();
  expenseForm.elements.item.value = expense?.item ?? '';
  expenseForm.elements.cost.value = expense ? (expense.cost_cents / 100).toFixed(2) : '';
  expenseForm.elements.remarks.value = expense?.remarks ?? '';
  byId('expense-title').textContent = `${expense ? 'Edit' : 'Add'} expense for ${child}`;
  byId('delete-expense').hidden = !expense;
  showMessage('expense-error');
  dialog.showModal();
}

async function saveExpense(remove = false) {
  if (saving || !draft || !account) return;
  const currentAccount = account;
  const { id, child: draftChild, existing } = draft;
  const fields = expenseForm.elements;
  const item = fields.item.value.trim();
  const amount = fields.cost.value.trim();
  const validAmount = /^(?:\d{1,6}(?:\.\d{1,2})?|\.\d{1,2})$/.test(amount);
  const cents = Math.round(Number(amount) * 100);

  if (!remove && !item) {
    showMessage('expense-error', 'Enter an item name.');
    fields.item.focus();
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
    const table = client.from('family_expenses');
    const changes = { item, cost_cents: cents, remarks: fields.remarks.value.trim() };
    if (remove) {
      const { error } = await table.delete().eq('id', id).eq('owner_id', currentAccount.id);
      if (error) throw error;
      if (account !== currentAccount) return;
      expenses = expenses.filter((expense) => expense.id !== id);
    } else {
      const query = existing
        ? table.update(changes).eq('id', id).eq('owner_id', currentAccount.id)
        : table.upsert({ id, child: draftChild, ...changes }, { onConflict: 'id' });
      const { data, error } = await query.select(expenseColumns).single();
      if (error) throw error;
      if (account !== currentAccount) return;
      expenses = [data, ...expenses.filter((expense) => expense.id !== id)]
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    dialog.close();
    render();
    byId('add-expense').focus();
  } catch (error) {
    if (account !== currentAccount) return;
    console.error('Could not change expense', error);
    showMessage('expense-error', remove ? 'Couldn’t delete the expense. Try again.' : 'Couldn’t save the expense. Try again.');
  } finally {
    saving = false;
    for (const field of fields) field.disabled = false;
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

signInForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { email, password } = signInForm.elements;
  const submit = signInForm.querySelector('[type="submit"]');
  submit.disabled = true;
  showMessage('sign-in-error');

  try {
    const { error } = await client.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
    if (error) throw error;
    signInForm.reset();
  } catch (error) {
    showMessage('sign-in-error', error.message || 'Couldn’t sign in. Try again.');
  } finally {
    submit.disabled = false;
  }
});

byId('sign-out').addEventListener('click', async () => {
  const button = byId('sign-out');
  button.disabled = true;
  showMessage('setup-message');
  try {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw error;
  } catch {
    showMessage('setup-message', 'Couldn’t sign out. Try again.');
  } finally {
    button.disabled = false;
  }
});

function applySession(session) {
  const user = session?.user;
  signInForm.hidden = Boolean(user);
  byId('sign-out').hidden = !user;
  if (user?.id === account?.id) {
    render();
    return;
  }
  account = user ?? null;
  expenses = null;
  readError = false;
  if (dialog.open) dialog.close();
  if (account) loadExpenses();
  else render();
}

function connect() {
  const { url, publishableKey } = window.expenseTrackerConfig ?? {};
  try {
    if (!url || !publishableKey) throw new Error('Add the project URL and publishable key in supabase-config.js.');
    if (!window.supabase) throw new Error('Couldn’t load Supabase. Check your connection and reload.');
    client = window.supabase.createClient(url, publishableKey, { auth: { detectSessionInUrl: false } });
    client.auth.onAuthStateChange((_event, session) => setTimeout(() => applySession(session), 0));
  } catch (error) {
    showMessage('setup-message', error.message);
    render();
  }
}

connect();
