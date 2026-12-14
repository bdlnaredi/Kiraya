/* Kiraya — rent tracking & collection. Plain JS single-page app. */
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const thisMonth = () => todayStr().slice(0, 7);
const monthName = (p) => { if (!p) return ''; const [y, m] = p.split('-'); return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'short', year: 'numeric' }); };
const niceDate = (d) => d ? new Date(d.replace(' ', 'T')).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const initials = (n) => (n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const pill = (s) => `<span class="pill ${esc(s)}">${esc(String(s).replace('_', ' '))}</span>`;

const EXPENSE_CATS = ['Repair', 'Plumbing', 'Electrical', 'Painting', 'Cleaning', 'Property tax', 'Electricity bill', 'Water bill', 'Society / maintenance', 'Salary', 'Insurance', 'Loan / EMI', 'Other'];
const TICKET_CATS = ['Plumbing / water', 'Electrical', 'Appliance', 'Doors / windows / locks', 'Painting / walls', 'Cleaning / pests', 'Internet / TV', 'Other'];

let STATE = { user: null, business: 'Kiraya' };

// ---------- core helpers ----------
async function api(url, opts = {}) {
  const r = await fetch(url, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: opts.body ? { 'Content-Type': 'application/json' } : {}, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  if (r.status === 401 && !url.startsWith('/api/login')) { STATE.user = null; go(''); throw new Error('Please log in'); }
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
let toastTimer;
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200); }
const fail = (e) => toast(e.message || String(e), true);
function go(hash) { if (location.hash.slice(1) === hash) route(); else location.hash = hash; }
function view(html) { $('#view').innerHTML = html; window.scrollTo(0, 0); }
function setTop(title, { back, actions } = {}) {
  $('#title').textContent = title; document.title = title + ' · Kiraya';
  $('#back').hidden = !back; $('#back').onclick = () => (typeof back === 'string' ? go(back) : history.back());
  $('#top-actions').innerHTML = actions || '';
}
function setTabs(items, active) {
  const n = $('#tabs'); n.hidden = !items;
  if (!items) return;
  n.innerHTML = items.map(([h, ic, label, dot]) => `<a href="#${h}" class="${h === active ? 'on' : ''}"><span class="ic">${ic}</span>${label}${dot ? `<span class="dot">${dot}</span>` : ''}</a>`).join('');
}
function closeModal() { $('#modal').hidden = true; $('#modal .sheet').innerHTML = ''; }
function openModal(html) { $('#modal .sheet').innerHTML = html; $('#modal').hidden = false; return $('#modal .sheet'); }
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

/** fields: [{name,label,type,options:[[v,l]],hint,req,step,full}] or {legend, fields} */
function fieldHtml(f, v) {
  if (f.legend) return `<fieldset><legend>${esc(f.legend)}</legend>${f.cols ? '<div class="grid2">' : ''}${f.fields.map((x) => fieldHtml(x, v)).join('')}${f.cols ? '</div>' : ''}</fieldset>`;
  const val = v[f.name] ?? f.value ?? '';
  const id = 'f_' + f.name;
  let input;
  if (f.type === 'select') input = `<select id="${id}" name="${f.name}">${f.options.map(([ov, ol]) => `<option value="${esc(ov)}" ${String(ov) === String(val) ? 'selected' : ''}>${esc(ol)}</option>`).join('')}</select>`;
  else if (f.type === 'textarea') input = `<textarea id="${id}" name="${f.name}" placeholder="${esc(f.ph || '')}">${esc(val)}</textarea>`;
  else if (f.type === 'checkbox') return `<div class="f ${f.full ? 'full' : ''}"><label class="check"><input type="checkbox" name="${f.name}" ${val && val !== '0' ? 'checked' : ''}> ${esc(f.label)}</label>${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
  else if (f.type === 'file') input = `<input id="${id}" type="file" name="${f.name}" accept="image/*">`;
  else input = `<input id="${id}" name="${f.name}" type="${f.type || 'text'}" value="${esc(val)}" ${f.req ? 'required' : ''} ${f.type === 'number' ? `step="${f.step || 'any'}" inputmode="decimal"` : ''} ${f.type === 'tel' ? 'inputmode="numeric" maxlength="13"' : ''} placeholder="${esc(f.ph || '')}">`;
  return `<div class="f" style="${f.full ? 'grid-column:1/-1' : ''}"><label for="${id}">${esc(f.label)}</label>${input}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
}
function readForm(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.type === 'file') continue;
    o[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return o;
}
function formModal({ title, fields, values = {}, submit = 'Save', onSubmit, extra = '' }) {
  const sheet = openModal(`<h3>${esc(title)}</h3><form>${fields.map((f) => fieldHtml(f, values)).join('')}${extra}
    <div class="actions"><button type="button" class="btn" data-x>Cancel</button><button class="btn primary grow" style="flex:1">${esc(submit)}</button></div></form>`);
  const form = $('form', sheet);
  $('[data-x]', sheet).onclick = closeModal;
  form.onsubmit = async (e) => {
    e.preventDefault(); const btn = $('button.primary', form); btn.disabled = true;
    try { const data = readForm(form); const fileEl = $('input[type=file]', form); if (fileEl?.files[0]) data[fileEl.name] = await imageToDataUrl(fileEl.files[0]); await onSubmit(data, form); }
    catch (err) { fail(err); } finally { btn.disabled = false; }
  };
  return sheet;
}
function confirmBox(msg, label = 'Yes') {
  return new Promise((res) => {
    const s = openModal(`<h3>${esc(msg)}</h3><div class="actions"><button class="btn" data-n>Cancel</button><button class="btn primary" style="flex:1" data-y>${esc(label)}</button></div>`);
    $('[data-n]', s).onclick = () => { closeModal(); res(false); }; $('[data-y]', s).onclick = () => { closeModal(); res(true); };
  });
}
function imageToDataUrl(file, max = 1400) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => reject(new Error('Could not read that photo')); img.src = url;
  });
}
async function share(text) {
  if (navigator.share) { try { await navigator.share({ text }); return; } catch { /* cancelled */ } }
  await navigator.clipboard?.writeText(text); toast('Copied');
}

// ---------- routing ----------
const OWNER_TABS = (dot) => [['', '🏠', 'Home'], ['tenants', '👥', 'Tenants'], ['bills', '🧾', 'Bills'], ['payments', '₹', 'Payments', dot.pay], ['repairs', '🔧', 'Repairs', dot.rep], ['more', '☰', 'More']];
const TENANT_TABS = [['', '🏠', 'Home'], ['bills', '🧾', 'Bills'], ['repairs', '🔧', 'Repairs'], ['account', '👤', 'Account']];
let DOTS = { pay: 0, rep: 0 };
const OWNER_ROUTES = { '': ownerHome, tenants: tenantsPage, tenant: tenantPage, bills: billsPage, payments: paymentsPage, repairs: repairsPage, ticket: ticketPage, more: morePage, properties: propertiesPage, expenses: expensesPage, reports: reportsPage, reminders: remindersPage, settings: settingsPage };
const TENANT_ROUTES = { '': myHome, bills: myBills, repairs: myRepairs, ticket: ticketPage, account: myAccount };

async function route() {
  closeModal();
  const [name, arg] = location.hash.slice(1).split('/');
  if (!STATE.user) { setTabs(null); return STATE.setup ? setupPage() : loginPage(); }
  const owner = STATE.user.role === 'owner';
  const routes = owner ? OWNER_ROUTES : TENANT_ROUTES;
  const fn = routes[name] || routes[''];
  setTabs(owner ? OWNER_TABS(DOTS) : TENANT_TABS, routes[name] ? (['tenant'].includes(name) ? 'tenants' : name === 'ticket' ? 'repairs' : name) : '');
  if (owner && ['properties', 'expenses', 'reports', 'reminders', 'settings'].includes(name)) setTabs(OWNER_TABS(DOTS), 'more');
  try { await fn(arg); } catch (e) { if (e.message !== 'Please log in') view(`<div class="empty">${esc(e.message)}</div>`); }
}
window.addEventListener('hashchange', route);

async function boot() {
  const s = await api('/api/status');
  STATE.user = s.user; STATE.setup = s.setup_needed; STATE.business = s.business_name;
  route();
}

// ---------- auth pages ----------
function loginPage() {
  setTop(STATE.business || 'Kiraya');
  view(`<div class="auth card"><img class="logo" src="/icon.svg" alt=""><h2>${esc(STATE.business || 'Kiraya')}</h2><p class="sub">Owners and tenants log in here</p>
    <form id="lf">${fieldHtml({ name: 'phone', label: 'Mobile number', type: 'tel', req: true }, {})}${fieldHtml({ name: 'password', label: 'Password or PIN', type: 'password', req: true }, {})}
    <button class="btn primary block">Log in</button><p class="hint" style="text-align:center;margin-top:14px">Tenant? Ask your owner for your 4-digit PIN.</p></form></div>`);
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/login', { body: readForm(e.target) }); await boot(); go(''); } catch (err) { fail(err); }
  };
}
function setupPage() {
  setTop('Welcome to Kiraya');
  view(`<div class="auth card"><img class="logo" src="/icon.svg" alt=""><h2>Set up Kiraya</h2><p class="sub">Create the owner account. Tenants get their own logins later.</p>
    <form id="sf">${[
      { name: 'business_name', label: 'Business / building name', ph: 'e.g. Sharma Residency' },
      { name: 'name', label: 'Your name', req: true }, { name: 'phone', label: 'Your mobile number (login)', type: 'tel', req: true },
      { name: 'password', label: 'Password (min 6 characters)', type: 'password', req: true },
      { name: 'upi_id', label: 'UPI ID to receive rent', ph: 'yourname@okhdfcbank', hint: 'Tenants pay to this. You can change it later in Settings.' },
      { name: 'upi_name', label: 'Name on UPI account' },
    ].map((f) => fieldHtml(f, {})).join('')}<button class="btn primary block">Create account</button></form></div>`);
  $('#sf').onsubmit = async (e) => { e.preventDefault(); try { await api('/api/setup', { body: readForm(e.target) }); await boot(); go(''); } catch (err) { fail(err); } };
}

// ================= OWNER =================
async function ownerHome() {
  setTop(STATE.business);
  const d = await api('/api/dashboard');
  DOTS = { pay: d.pending_payments.length || 0, rep: d.open_tickets.length || 0 }; setTabs(OWNER_TABS(DOTS), '');
  const props = d.tenant_count === 0 && d.vacant.length === 0;
  if (props) {
    return view(`<div class="card"><h2>Let's get started</h2><ol style="line-height:1.9;padding-left:20px;margin:0">
      <li><a href="#properties">Add your building and its rooms/flats/shops</a></li><li><a href="#tenants">Add tenants to each unit</a></li>
      <li><a href="#settings">Check UPI ID, due date, electricity rate and late fee</a></li><li>Bills are made automatically on the 1st of each month</li></ol></div>`);
  }
  const pct = d.billed ? Math.min(100, Math.round((d.collected / d.billed) * 100)) : 0;
  view(`
    ${!d.bills_generated ? `<div class="card" style="border-color:var(--amber)"><h2>Bills for ${monthName(d.period)} are not made yet</h2><button class="btn primary" id="gen">Make bills now</button></div>` : ''}
    ${d.readings_pending ? `<div class="card"><h2>${d.readings_pending} meter reading${d.readings_pending > 1 ? 's' : ''} to enter for ${monthName(d.period)}</h2><a class="btn primary" href="#bills">Enter readings</a></div>` : ''}
    <div class="stats">
      <div class="stat hero"><div class="k">Total to collect (all tenants)</div><div class="v">${rs(d.outstanding)}</div></div>
      <div class="stat"><div class="k">Received in ${monthName(d.period)}</div><div class="v green">${rs(d.collected)}</div><div class="bar"><i style="width:${pct}%"></i></div><div class="hint">This month's bills: ${rs(d.billed)}</div></div>
      <div class="stat"><div class="k">Spent in ${monthName(d.period)}</div><div class="v">${rs(d.expenses)}</div><div class="hint">${d.tenant_count} tenants · ${d.vacant.length} vacant</div></div>
    </div>
    ${d.pending_payments.length ? `<div class="card"><h2>Payments to confirm <small>tenants say they paid</small></h2><ul class="list">${d.pending_payments.map((p) => `
      <li><div class="main"><div class="t">${esc(p.name)} · ${rs(p.amount)}</div><div class="s">UTR ${esc(p.ref)} · ${niceDate(p.date)}</div></div>
      <button class="btn small" data-rej="${p.id}">Reject</button><button class="btn small primary" data-conf="${p.id}">Confirm</button></li>`).join('')}</ul></div>` : ''}
    <div class="card"><h2>Overdue <small>${d.overdue.length} tenant${d.overdue.length === 1 ? '' : 's'}</small></h2>${d.overdue.length ? `<ul class="list">${d.overdue.map((t) => `
      <li class="tap" data-t="${t.id}"><div class="avatar">${esc(initials(t.name))}</div><div class="main"><div class="t">${esc(t.name)}</div><div class="s">${esc(t.unit_label)}</div></div>
      <div class="amt red">${rs(t.overdue)}</div><button class="btn small wa" data-wa="${t.id}">WhatsApp</button></li>`).join('')}</ul>` : '<div class="muted">Nobody is overdue 🎉</div>'}</div>
    ${d.open_tickets.length ? `<div class="card"><h2>Repair requests <a class="btn small" href="#repairs">All</a></h2><ul class="list">${d.open_tickets.slice(0, 5).map((k) => `
      <li class="tap" onclick="go('ticket/${k.id}')"><div class="main"><div class="t">${esc(k.title)}</div><div class="s">${esc(k.tenant_name || '')} · ${esc(k.unit_label)} · ${niceDate(k.created_at)}</div></div>${pill(k.priority === 'normal' ? k.status : k.priority)}</li>`).join('')}</ul></div>` : ''}
    ${d.expiring.length ? `<div class="card"><h2>Agreements ending soon</h2><ul class="list">${d.expiring.map((t) => `<li class="tap" data-t="${t.id}"><div class="main"><div class="t">${esc(t.name)}</div><div class="s">${esc(t.unit_label)}</div></div><div class="${t.agreement_end < todayStr() ? 'red' : ''}">${niceDate(t.agreement_end)}</div></li>`).join('')}</ul></div>` : ''}
    ${d.vacant.length ? `<div class="card"><h2>Vacant units</h2><ul class="list">${d.vacant.map((u) => `<li><div class="main"><div class="t">${esc(u.pname)} – ${esc(u.name)}</div><div class="s">Rent ${rs(u.rent)}</div></div><button class="btn small" data-addt="${u.id}">Add tenant</button></li>`).join('')}</ul></div>` : ''}
  `);
  $('#gen') && ($('#gen').onclick = async () => { const r = await api('/api/bills/generate', { body: {} }).catch(fail); if (r) { toast(`${r.created} bills made`); route(); } });
  $$('[data-conf]').forEach((b) => (b.onclick = async () => { await api(`/api/payments/${b.dataset.conf}/confirm`, { method: 'POST' }).catch(fail); toast('Payment confirmed'); route(); }));
  $$('[data-rej]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Reject this payment?', 'Reject')) { await api(`/api/payments/${b.dataset.rej}/reject`, { method: 'POST' }).catch(fail); route(); } }));
  $$('[data-t]').forEach((li) => (li.onclick = (e) => { if (!e.target.closest('button')) go('tenant/' + li.dataset.t); }));
  $$('[data-wa]').forEach((b) => (b.onclick = async () => { const r = await api(`/api/tenants/${b.dataset.wa}/reminder`); window.open(r.whatsapp, '_blank'); }));
  $$('[data-addt]').forEach((b) => (b.onclick = () => tenantForm(null, Number(b.dataset.addt))));
}

// ---------- tenants ----------
async function tenantsPage() {
  setTop('Tenants', { actions: '<button id="showall">Show past</button>' });
  let all = false;
  const draw = async () => {
    const list = await api('/api/tenants' + (all ? '?all=1' : ''));
    view(`<input id="q" type="search" placeholder="Search name, phone or unit" style="margin-bottom:12px">
      <div class="card" style="padding:4px 14px"><ul class="list" id="tl">${list.map((t) => `
      <li class="tap" data-id="${t.id}" data-s="${esc((t.name + ' ' + t.phone + ' ' + t.unit_label).toLowerCase())}"><div class="avatar">${esc(initials(t.name))}</div>
      <div class="main"><div class="t">${esc(t.name)} ${t.active ? '' : pill('moved out')}</div><div class="s">${esc(t.unit_label || 'No unit')} · Rent ${rs(t.rent)}</div></div>
      <div class="amt ${t.overdue > 0 ? 'red' : t.balance > 0 ? '' : 'green'}">${t.balance > 0 ? rs(t.balance) : t.balance < 0 ? rs(-t.balance) + ' adv' : 'Clear'}</div></li>`).join('') || '<li class="empty">No tenants yet</li>'}</ul></div>
      <button class="btn primary fab" id="addt">+ Add tenant</button>`);
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase(); $$('#tl li[data-s]').forEach((li) => (li.hidden = !li.dataset.s.includes(q))); };
    $$('#tl li[data-id]').forEach((li) => (li.onclick = () => go('tenant/' + li.dataset.id)));
    $('#addt').onclick = () => tenantForm();
  };
  $('#showall').onclick = () => { all = !all; $('#showall').textContent = all ? 'Current only' : 'Show past'; draw(); };
  await draw();
}

async function tenantForm(t, unitId) {
  const props = await api('/api/properties');
  const units = [['', '— No unit —']];
  for (const p of props) for (const u of p.units) if (!u.tenant_id || (t && u.tenant_id === t.id)) units.push([u.id, `${p.name} – ${u.name} (${rs(u.rent)})`]);
  if (units.length === 1 && !t) toast('Tip: add your building and units first (More → Properties)');
  const v = t ? { ...t } : { unit_id: unitId || '', move_in: todayStr(), agreement_start: todayStr(), due_day: 5, hike_pct: 0, hike_months: 11, elec_metered: true, members: 1, hike_note: '' };
  if (!t && unitId) { for (const p of props) for (const u of p.units) if (u.id === unitId) { v.rent = u.rent; v.deposit = u.deposit; } }
  formModal({
    title: t ? `Edit ${t.name}` : 'Add tenant', submit: t ? 'Save' : 'Add tenant', values: v,
    fields: [
      { name: 'unit_id', label: 'Unit (room / flat / shop)', type: 'select', options: units },
      { legend: 'Tenant', cols: true, fields: [
        { name: 'name', label: 'Full name', req: true, full: true }, { name: 'phone', label: 'Mobile (also their login)', type: 'tel', req: true },
        { name: 'members', label: 'People living', type: 'number', step: 1 }, { name: 'email', label: 'Email', type: 'email' },
        { name: 'id_proof', label: 'ID proof (e.g. Aadhaar last 4)' }, { name: 'move_in', label: 'Move-in date', type: 'date' } ] },
      { legend: 'Rent', cols: true, fields: [
        { name: 'rent', label: 'Monthly rent ₹', type: 'number' }, { name: 'due_day', label: 'Due on day of month', type: 'number', step: 1 },
        { name: 'hike_pct', label: 'Rent increase %', type: 'number', hint: '0 = no increase' }, { name: 'hike_months', label: 'Increase every (months)', type: 'number', step: 1 },
        { name: 'water_charge', label: 'Water ₹ / month', type: 'number' }, { name: 'maintenance_charge', label: 'Maintenance ₹ / month', type: 'number' } ] },
      { legend: 'Electricity', cols: true, fields: [
        { name: 'elec_metered', label: 'Bill by sub-meter reading', type: 'checkbox', full: true },
        { name: 'elec_rate', label: '₹ per unit', type: 'number', hint: 'Blank = default in Settings' }, { name: 'last_reading', label: 'Current meter reading', type: 'number' } ] },
      { legend: 'Deposit & agreement', cols: true, fields: [
        { name: 'deposit', label: 'Security deposit ₹', type: 'number' }, { name: 'deposit_paid', label: 'Deposit received ₹', type: 'number' },
        { name: 'agreement_start', label: 'Agreement from', type: 'date' }, { name: 'agreement_end', label: 'Agreement till', type: 'date' } ] },
      { name: 'opening_balance', label: 'Old dues before using Kiraya ₹', type: 'number', hint: 'Leave 0 for a new tenant' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    onSubmit: async (data) => {
      if (t) { await api('/api/tenants/' + t.id, { method: 'PUT', body: data }); closeModal(); toast('Saved'); route(); }
      else { const r = await api('/api/tenants', { body: data }); showPin(r.id, data.name, data.phone, r.pin, true); }
    },
  });
}
function showPin(id, name, phone, pin, isNew) {
  const url = location.origin;
  const text = `Namaste ${name}, you can now see your rent bills, pay by UPI and raise repair requests here:\n${url}\nLogin: ${phone}\nPIN: ${pin}`;
  const s = openModal(`<h3>${isNew ? 'Tenant added' : 'New PIN made'}</h3><p>${esc(name)} logs in with mobile <b>${esc(phone)}</b> and PIN</p>
    <p style="font-size:36px;font-weight:800;letter-spacing:6px;text-align:center;margin:6px 0">${esc(pin)}</p><p class="hint">Note it down — it won't be shown again. You can make a new PIN anytime.</p>
    <div class="actions"><a class="btn wa" target="_blank" href="https://wa.me/91${esc(String(phone).replace(/\D/g, '').slice(-10))}?text=${encodeURIComponent(text)}">Send on WhatsApp</a><button class="btn" id="cp">Share</button><button class="btn primary" id="ok" style="flex:1">Done</button></div>`);
  $('#cp', s).onclick = () => share(text);
  $('#ok', s).onclick = () => { closeModal(); go('tenant/' + id); };
}

async function tenantPage(id) {
  const t = await api('/api/tenants/' + id);
  setTop(t.name, { back: 'tenants' });
  const L = t.ledger;
  const ph = t.phone;
  view(`
    <div class="stats"><div class="stat hero"><div class="k">${L.balance >= 0 ? 'Amount due' : 'Advance paid'} · ${esc(t.unit_label || 'No unit')}</div><div class="v">${rs(Math.abs(L.balance))}</div>
      ${t.active ? '' : `<div class="hint" style="color:#fff">Moved out ${niceDate(t.move_out)}</div>`}</div></div>
    <div class="actions" style="margin:-2px 0 14px">
      <button class="btn primary" id="pay">Record payment</button>
      <a class="btn wa" target="_blank" href="${esc(t.reminder.whatsapp)}">WhatsApp</a><a class="btn" href="${esc(t.reminder.sms)}">SMS</a><a class="btn" href="tel:+91${esc(ph)}">Call</a>
    </div>
    <div class="seg" id="seg"><button data-s="ledger" class="on">Ledger</button><button data-s="bills">Bills</button><button data-s="payments">Payments</button><button data-s="repairs">Repairs</button><button data-s="info">Details</button></div>
    <div id="sec"></div>`);
  const secs = {
    ledger: () => `<div class="card" style="padding:4px 14px"><ul class="list">${L.entries.slice().reverse().map((e) => `<li><div class="main"><div class="t">${esc(e.label.replace(/^Bill (\d{4}-\d{2})$/, (_, p) => monthName(p) + ' bill'))}</div><div class="s">${niceDate(e.date)} · Balance ${rs(e.balance)}</div></div>
      <div class="amt ${e.credit ? 'green' : ''}">${e.credit ? '−' + rs(e.credit) : '+' + rs(e.debit)}</div></li>`).join('') || '<li class="empty">Nothing yet</li>'}</ul></div>`,
    bills: () => `<div class="card" style="padding:4px 14px"><ul class="list">${L.bills.slice().reverse().map((b) => `<li class="tap" data-bill="${b.id}"><div class="main"><div class="t">${monthName(b.period)} ${pill(b.status)}</div>
      <div class="s">Rent ${rs(b.rent)}${b.elec_amount ? ' · Elec ' + rs(b.elec_amount) : ''}${b.late_fee ? ' · Late ' + rs(b.late_fee) : ''} · Due ${niceDate(b.due_date)}</div></div><div class="amt">${rs(b.total)}</div></li>`).join('') || '<li class="empty">No bills yet</li>'}</ul></div>`,
    payments: () => `<div class="card" style="padding:4px 14px"><ul class="list">${t.all_payments.map((p) => `<li><div class="main"><div class="t">${rs(p.amount)} ${p.status !== 'confirmed' ? pill(p.status) : ''}</div>
      <div class="s">${niceDate(p.date)} · ${esc(p.method.toUpperCase())}${p.ref ? ' · ' + esc(p.ref) : ''}${p.note ? ' · ' + esc(p.note) : ''}</div></div>
      ${p.status === 'confirmed' ? `<a class="btn small" target="_blank" href="/api/payments/${p.id}/pdf">Receipt</a>` : ''}
      ${p.status === 'pending' ? `<button class="btn small primary" data-conf="${p.id}">Confirm</button>` : ''}<button class="btn small danger" data-del="${p.id}">✕</button></li>`).join('') || '<li class="empty">No payments yet</li>'}</ul></div>`,
    repairs: () => `<div class="card" style="padding:4px 14px"><ul class="list">${t.tickets.map((k) => `<li class="tap" onclick="go('ticket/${k.id}')"><div class="main"><div class="t">${esc(k.title)}</div><div class="s">${niceDate(k.created_at)} · ${esc(k.category)}</div></div>${pill(k.status)}</li>`).join('') || '<li class="empty">No repair requests</li>'}</ul></div>`,
    info: () => `<div class="card"><dl class="kv">
      <dt>Phone</dt><dd>${esc(t.phone)}</dd>${t.email ? `<dt>Email</dt><dd>${esc(t.email)}</dd>` : ''}<dt>People</dt><dd>${esc(t.members)}</dd>${t.id_proof ? `<dt>ID proof</dt><dd>${esc(t.id_proof)}</dd>` : ''}
      <dt>Moved in</dt><dd>${niceDate(t.move_in) || '—'}</dd><dt>Rent</dt><dd>${rs(t.rent)} / month, due day ${t.due_day}</dd>
      <dt>Rent increase</dt><dd>${t.hike_pct ? `${t.hike_pct}% every ${t.hike_months} months (last ${niceDate(t.rent_revised_on)})` : 'None'}</dd>
      <dt>Water / Maint.</dt><dd>${rs(t.water_charge)} / ${rs(t.maintenance_charge)}</dd>
      <dt>Electricity</dt><dd>${t.elec_metered ? `Meter, last reading ${t.last_reading}${t.elec_rate != null ? ` @ ₹${t.elec_rate}` : ''}` : 'Not billed'}</dd>
      <dt>Deposit</dt><dd>${rs(t.deposit)} (received ${rs(t.deposit_paid)})${t.deposit_refunded ? `<br>Refunded ${rs(t.deposit_refunded)}` : ''}</dd>${t.deposit_note ? `<dt>Deposit note</dt><dd>${esc(t.deposit_note)}</dd>` : ''}
      <dt>Agreement</dt><dd>${niceDate(t.agreement_start) || '—'} → ${niceDate(t.agreement_end) || '—'}</dd>${t.notes ? `<dt>Notes</dt><dd>${esc(t.notes)}</dd>` : ''}</dl>
      <div class="actions"><button class="btn" id="edit">Edit</button><button class="btn" id="pin">${t.has_login ? 'New login PIN' : 'Give login'}</button>
      ${t.active ? '<button class="btn danger" id="mo">Move out</button>' : '<button class="btn danger" id="delt">Delete for ever</button>'}</div></div>`,
  };
  const show = (k) => {
    $$('#seg button').forEach((b) => b.classList.toggle('on', b.dataset.s === k)); $('#sec').innerHTML = secs[k]();
    $$('[data-bill]').forEach((li) => (li.onclick = () => billModal(Number(li.dataset.bill))));
    $$('[data-conf]').forEach((b) => (b.onclick = async () => { await api(`/api/payments/${b.dataset.conf}/confirm`, { method: 'POST' }); route(); }));
    $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this payment entry?', 'Delete')) { await api('/api/payments/' + b.dataset.del, { method: 'DELETE' }); route(); } }));
    $('#edit') && ($('#edit').onclick = () => tenantForm(t));
    $('#pin') && ($('#pin').onclick = async () => { const r = await api(`/api/tenants/${t.id}/pin`, { method: 'POST' }); showPin(t.id, t.name, t.phone, r.pin); });
    $('#mo') && ($('#mo').onclick = () => formModal({ title: `Move out ${t.name}`, submit: 'Move out', values: { move_out: todayStr(), deposit_refunded: Math.max(0, t.deposit_paid - Math.max(0, L.balance)) },
      extra: `<p class="hint">Dues right now: ${rs(L.balance)}. Deposit received: ${rs(t.deposit_paid)}. Suggested refund = deposit minus dues.</p>`,
      fields: [{ name: 'move_out', label: 'Move-out date', type: 'date' }, { name: 'deposit_refunded', label: 'Deposit refunded ₹', type: 'number' }, { name: 'deposit_note', label: 'Deductions / note', type: 'textarea', ph: 'e.g. ₹1,500 kept for painting' }],
      onSubmit: async (d) => { await api(`/api/tenants/${t.id}/moveout`, { body: d }); closeModal(); toast('Moved out — unit is now vacant'); route(); } }));
    $('#delt') && ($('#delt').onclick = async () => { if (await confirmBox(`Delete ${t.name} and all their bills and payments? This can't be undone.`, 'Delete')) { await api('/api/tenants/' + t.id, { method: 'DELETE' }); go('tenants'); } });
  };
  $$('#seg button').forEach((b) => (b.onclick = () => show(b.dataset.s)));
  $('#pay').onclick = () => paymentForm(t.id, Math.max(0, L.balance));
  show('ledger');
}

function paymentForm(tenantId, amount, tenants) {
  formModal({
    title: 'Record payment', submit: 'Save payment',
    values: { tenant_id: tenantId || '', amount: amount || '', date: todayStr(), method: 'cash' },
    fields: [
      ...(tenants ? [{ name: 'tenant_id', label: 'Tenant', type: 'select', options: [['', 'Choose…'], ...tenants.map((t) => [t.id, `${t.name} — due ${rs(t.balance)}`])] }] : []),
      { name: 'amount', label: 'Amount received ₹', type: 'number', req: true }, { name: 'date', label: 'Date', type: 'date' },
      { name: 'method', label: 'Mode', type: 'select', options: [['cash', 'Cash'], ['upi', 'UPI'], ['bank', 'Bank transfer'], ['cheque', 'Cheque'], ['adjust', 'Adjusted from deposit']] },
      { name: 'ref', label: 'UTR / cheque no. (optional)' }, { name: 'note', label: 'Note (optional)' },
    ],
    onSubmit: async (d) => {
      if (!tenants) d.tenant_id = tenantId;
      const r = await api('/api/payments', { body: d }); closeModal();
      const s = openModal(`<h3>Payment saved</h3><div class="actions"><a class="btn" target="_blank" href="/api/payments/${r.id}/pdf">Open receipt</a><button class="btn primary" style="flex:1" id="ok">Done</button></div>`);
      $('#ok', s).onclick = () => { closeModal(); route(); };
    },
  });
}

async function billModal(id) {
  const b = await api('/api/bills/' + id);
  formModal({
    title: `${b.name} · ${monthName(b.period)}`, submit: 'Save bill', values: b,
    extra: `<div class="card" style="background:var(--bg)"><dl class="kv"><dt>Total</dt><dd><b>${rs(b.total)}</b></dd><dt>Paid</dt><dd>${rs(b.paid_amount)}</dd><dt>Status</dt><dd>${pill(b.status)}</dd></dl></div>
      <div class="actions"><a class="btn" target="_blank" href="/api/bills/${b.id}/pdf">Bill PDF</a><button type="button" class="btn danger" id="delb">Delete bill</button></div><br>`,
    fields: [
      { legend: 'Electricity', cols: true, fields: [{ name: 'elec_prev', label: 'Previous reading', type: 'number' }, { name: 'elec_curr', label: 'Current reading', type: 'number' }, { name: 'elec_rate', label: '₹ per unit', type: 'number' }] },
      { legend: 'Charges', cols: true, fields: [{ name: 'rent', label: 'Rent ₹', type: 'number' }, { name: 'water', label: 'Water ₹', type: 'number' }, { name: 'maintenance', label: 'Maintenance ₹', type: 'number' },
        { name: 'late_fee', label: 'Late fee ₹', type: 'number' }, { name: 'other', label: 'Other ₹', type: 'number' }, { name: 'other_note', label: 'Other — for what' }, { name: 'due_date', label: 'Due date', type: 'date', full: true }] },
    ],
    onSubmit: async (d) => {
      await api('/api/bills/' + b.id, { method: 'PUT', body: d });
      if (d.elec_curr !== '' && Number(d.elec_curr) !== b.elec_curr) await api(`/api/bills/${b.id}/reading`, { body: { curr: d.elec_curr } });
      closeModal(); toast('Bill saved'); route();
    },
  });
  $('#delb').onclick = async () => { if (await confirmBox('Delete this bill?', 'Delete')) { await api('/api/bills/' + b.id, { method: 'DELETE' }); closeModal(); route(); } };
}

// ---------- bills ----------
let BILL_PERIOD = thisMonth();
async function billsPage() {
  setTop('Bills', { actions: '<button id="rd">Meter readings</button>' });
  const { bills, period } = await api('/api/bills?period=' + BILL_PERIOD);
  const tot = bills.reduce((a, b) => a + b.total, 0), bal = bills.reduce((a, b) => a + b.balance, 0);
  view(`<div class="row" style="margin-bottom:12px"><input type="month" id="pm" value="${period}" class="grow" style="flex:1"><button class="btn primary" id="gen">Make bills</button></div>
    <div class="stats"><div class="stat"><div class="k">Billed</div><div class="v">${rs(tot)}</div></div><div class="stat"><div class="k">Still unpaid</div><div class="v ${bal > 0 ? 'red' : 'green'}">${rs(bal)}</div></div></div>
    <div class="card" style="padding:4px 14px"><ul class="list">${bills.map((b) => `<li class="tap" data-id="${b.id}" data-t="${b.tenant_id}"><div class="main"><div class="t">${esc(b.name)} ${pill(b.status)}</div>
      <div class="s">${esc(b.unit_label)} · Rent ${rs(b.rent)}${b.elec_rate ? (b.elec_curr == null ? ' · <span class="red">reading needed</span>' : ` · ${b.elec_units}u ${rs(b.elec_amount)}`) : ''}${b.late_fee ? ' · Late ' + rs(b.late_fee) : ''}</div></div>
      <div class="amt">${rs(b.total)}${b.balance > 0 && b.balance < b.total ? `<div class="s">due ${rs(b.balance)}</div>` : ''}</div></li>`).join('') || `<li class="empty">No bills for ${monthName(period)}. Tap “Make bills”.</li>`}</ul></div>
    <p class="hint">Bills are made automatically every month on the 1st (change in Settings). Tap a bill to add meter reading, extra charges or late fee.</p>`);
  $('#pm').onchange = (e) => { BILL_PERIOD = e.target.value || thisMonth(); route(); };
  $('#gen').onclick = async () => { const r = await api('/api/bills/generate', { body: { period: BILL_PERIOD } }).catch(fail); if (r) { toast(r.created ? `${r.created} new bills made` : 'All bills already made'); route(); } };
  $$('li[data-id]').forEach((li) => (li.onclick = () => billModal(Number(li.dataset.id))));
  $('#rd').onclick = () => {
    const m = bills.filter((b) => b.elec_rate > 0);
    if (!m.length) return toast('No metered bills this month');
    const s = openModal(`<h3>Meter readings · ${monthName(period)}</h3><form id="rf">${m.map((b) => `<div class="f"><label>${esc(b.name)} · ${esc(b.unit_label)} — previous ${b.elec_prev ?? 0}</label>
      <input type="number" step="any" inputmode="decimal" name="${b.id}" value="${b.elec_curr ?? ''}" placeholder="Current reading"></div>`).join('')}
      <div class="actions"><button type="button" class="btn" data-x>Cancel</button><button class="btn primary" style="flex:1">Save all</button></div></form>`);
    $('[data-x]', s).onclick = closeModal;
    $('#rf').onsubmit = async (e) => {
      e.preventDefault(); let n = 0;
      for (const el of e.target.elements) if (el.name && el.value !== '') { try { await api(`/api/bills/${el.name}/reading`, { body: { curr: el.value } }); n++; } catch (err) { return fail(err); } }
      closeModal(); toast(`${n} readings saved`); route();
    };
  };
}

// ---------- payments ----------
let PAY_TAB = 'pending';
async function paymentsPage() {
  setTop('Payments');
  const q = PAY_TAB === 'pending' ? '?status=pending' : PAY_TAB === 'month' ? '?month=' + thisMonth() : '';
  const list = await api('/api/payments' + q);
  const tot = list.filter((p) => p.status === 'confirmed').reduce((a, p) => a + p.amount, 0);
  view(`<div class="seg"><button data-p="pending" class="${PAY_TAB === 'pending' ? 'on' : ''}">To confirm</button><button data-p="month" class="${PAY_TAB === 'month' ? 'on' : ''}">This month</button><button data-p="all" class="${PAY_TAB === 'all' ? 'on' : ''}">All</button></div>
    ${PAY_TAB !== 'pending' ? `<div class="stat" style="margin-bottom:12px"><div class="k">Received</div><div class="v green">${rs(tot)}</div></div>` : ''}
    <div class="card" style="padding:4px 14px"><ul class="list">${list.map((p) => `<li><div class="main"><div class="t">${esc(p.name)} · ${rs(p.amount)} ${p.status !== 'confirmed' ? pill(p.status) : ''}</div>
      <div class="s">${niceDate(p.date)} · ${esc(p.method.toUpperCase())}${p.ref ? ' · ' + esc(p.ref) : ''}${p.submitted_by === 'tenant' ? ' · sent by tenant' : ''}</div></div>
      ${p.status === 'pending' ? `<button class="btn small" data-rej="${p.id}">Reject</button><button class="btn small primary" data-conf="${p.id}">Confirm</button>` : p.status === 'confirmed' ? `<a class="btn small" target="_blank" href="/api/payments/${p.id}/pdf">Receipt</a>` : ''}</li>`).join('') ||
      `<li class="empty">${PAY_TAB === 'pending' ? 'No payments waiting. When a tenant pays by UPI and sends the UTR, it shows here for you to check in your bank app.' : 'No payments'}</li>`}</ul></div>
    <button class="btn primary fab" id="add">+ Record payment</button>`);
  $$('[data-p]').forEach((b) => (b.onclick = () => { PAY_TAB = b.dataset.p; route(); }));
  $$('[data-conf]').forEach((b) => (b.onclick = async () => { await api(`/api/payments/${b.dataset.conf}/confirm`, { method: 'POST' }).catch(fail); toast('Confirmed'); route(); }));
  $$('[data-rej]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Reject — money not received?', 'Reject')) { await api(`/api/payments/${b.dataset.rej}/reject`, { method: 'POST' }); route(); } }));
  $('#add').onclick = async () => paymentForm(null, null, await api('/api/tenants'));
}

// ---------- repairs ----------
let REP_TAB = 'active';
async function repairsPage() {
  setTop('Repair requests');
  const list = await api('/api/tickets?status=' + (REP_TAB === 'all' ? '' : REP_TAB));
  view(`<div class="seg"><button data-r="active" class="${REP_TAB === 'active' ? 'on' : ''}">Open</button><button data-r="resolved" class="${REP_TAB === 'resolved' ? 'on' : ''}">Fixed</button><button data-r="all" class="${REP_TAB === 'all' ? 'on' : ''}">All</button></div>
    <div class="card" style="padding:4px 14px"><ul class="list">${list.map((k) => `<li class="tap" onclick="go('ticket/${k.id}')"><div class="main"><div class="t">${esc(k.title)}</div>
      <div class="s">${esc(k.tenant_name || 'Owner')} · ${esc(k.unit_label)} · ${esc(k.category)} · ${niceDate(k.created_at)}</div></div>
      <div style="text-align:right">${pill(k.status)}${k.priority !== 'normal' ? '<br>' + pill(k.priority) : ''}</div></li>`).join('') || '<li class="empty">No repair requests here. Tenants raise them from their login.</li>'}</ul></div>
    <button class="btn primary fab" id="add">+ New</button>`);
  $$('[data-r]').forEach((b) => (b.onclick = () => { REP_TAB = b.dataset.r; route(); }));
  $('#add').onclick = async () => ticketForm(await api('/api/tenants'));
}
function ticketForm(tenants) {
  formModal({
    title: tenants ? 'Log a repair' : 'Raise a repair request', submit: 'Submit', values: { priority: 'normal', category: TICKET_CATS[0] },
    fields: [
      ...(tenants ? [{ name: 'tenant_id', label: 'For tenant', type: 'select', options: [['', '— General / common area —'], ...tenants.map((t) => [t.id, `${t.name} · ${t.unit_label}`])] }] : []),
      { name: 'category', label: 'What kind of problem?', type: 'select', options: TICKET_CATS.map((c) => [c, c]) },
      { name: 'title', label: 'Problem in short', req: true, ph: 'e.g. Bathroom tap leaking' },
      { name: 'description', label: 'Details', type: 'textarea', ph: 'Where is it, since when, best time to visit…' },
      { name: 'priority', label: 'How urgent?', type: 'select', options: [['low', 'Low — whenever possible'], ['normal', 'Normal'], ['high', 'High — this week'], ['urgent', 'Urgent — today (no water, no power, leak)']] },
      { name: 'photo', label: 'Photo (optional)', type: 'file' },
    ],
    onSubmit: async (d) => { const r = await api('/api/tickets', { body: d }); closeModal(); toast('Request sent'); go('ticket/' + r.id); },
  });
}
async function ticketPage(id) {
  const k = await api('/api/tickets/' + id);
  const owner = STATE.user.role === 'owner';
  setTop('Repair #' + k.id, { back: 'repairs' });
  const spent = k.expenses.reduce((a, e) => a + e.amount, 0);
  view(`<div class="card"><h2>${esc(k.title)} ${pill(k.status)}</h2><div class="muted" style="font-size:14px">${esc(k.category)} · ${pill(k.priority)} · ${niceDate(k.created_at)}${owner ? ` · ${esc(k.tenant_name || 'General')}${k.unit_label ? ' · ' + esc(k.unit_label) : ''}` : ''}</div>
      ${k.description ? `<p style="white-space:pre-wrap">${esc(k.description)}</p>` : ''}${k.photo ? `<a href="/uploads/${esc(k.photo)}" target="_blank"><img class="photo" src="/uploads/${esc(k.photo)}" alt="Photo"></a>` : ''}
      ${owner ? `<div class="actions">${k.status !== 'in_progress' && k.status !== 'closed' ? '<button class="btn" data-st="in_progress">Working on it</button>' : ''}${k.status !== 'resolved' && k.status !== 'closed' ? '<button class="btn primary" data-st="resolved">Mark fixed</button>' : ''}
        ${k.status !== 'closed' ? '<button class="btn" data-st="closed">Close</button>' : '<button class="btn" data-st="open">Reopen</button>'}
        ${k.tenant_phone ? `<a class="btn" href="tel:+91${esc(k.tenant_phone)}">Call tenant</a>` : ''}<button class="btn" id="cost">+ Add cost</button></div>
        ${k.expenses.length ? `<p class="hint">Spent on this: ${rs(spent)}</p>` : ''}` : ''}</div>
    <div class="card"><h2>Updates</h2><div class="thread">${k.comments.map((c) => `<div class="msg ${esc(c.author_role)}">${c.author_role === 'system' ? esc(c.body) + ' · ' + niceDate(c.created_at) : `<div class="who">${esc(c.author_name)} · ${niceDate(c.created_at)}</div>${esc(c.body)}${c.photo ? `<img class="photo" src="/uploads/${esc(c.photo)}" alt="">` : ''}`}</div>`).join('') || '<div class="muted">No updates yet</div>'}</div>
      <form id="cf" style="margin-top:10px"><textarea name="body" placeholder="Write an update…" style="min-height:60px"></textarea><div class="row" style="margin-top:8px"><input type="file" name="photo" accept="image/*" style="flex:1"><button class="btn primary">Send</button></div></form></div>`);
  $$('[data-st]').forEach((b) => (b.onclick = async () => { await api('/api/tickets/' + k.id, { method: 'PUT', body: { status: b.dataset.st } }).catch(fail); route(); }));
  $('#cf').onsubmit = async (e) => {
    e.preventDefault(); const d = readForm(e.target); const f = e.target.photo.files[0];
    try { if (f) d.photo = await imageToDataUrl(f); await api(`/api/tickets/${k.id}/comments`, { body: d }); route(); } catch (err) { fail(err); }
  };
  $('#cost') && ($('#cost').onclick = () => formModal({ title: 'Cost of this repair', submit: 'Save', values: { date: todayStr(), category: 'Repair' },
    fields: [{ name: 'amount', label: 'Amount spent ₹', type: 'number', req: true }, { name: 'category', label: 'Category', type: 'select', options: EXPENSE_CATS.map((c) => [c, c]) }, { name: 'date', label: 'Date', type: 'date' }, { name: 'note', label: 'Paid to / note' }],
    onSubmit: async (d) => { await api('/api/expenses', { body: { ...d, ticket_id: k.id, unit_id: k.unit_id, note: d.note || k.title } }); closeModal(); toast('Cost saved to expenses'); route(); } }));
}

// ---------- more ----------
function morePage() {
  setTop('More');
  view(`<div class="card" style="padding:4px 14px"><ul class="list">
    ${[['properties', '🏢', 'Buildings & units', 'Add rooms, flats, shops'], ['expenses', '🧰', 'Expenses', 'Repairs, tax, bills you pay'], ['reports', '📊', 'Reports', 'Month-wise income vs spend'],
      ['reminders', '📣', 'Send reminders', 'WhatsApp / SMS everyone with dues'], ['settings', '⚙️', 'Settings', 'UPI, due date, late fee, electricity rate']]
      .map(([h, ic, t, s]) => `<li class="tap" onclick="go('${h}')"><div class="avatar">${ic}</div><div class="main"><div class="t">${t}</div><div class="s">${s}</div></div><span class="muted">›</span></li>`).join('')}</ul></div>
    <div class="card"><h2>Export & backup</h2><div class="actions">
      <a class="btn small" href="/api/export/payments">Payments CSV</a><a class="btn small" href="/api/export/bills">Bills CSV</a><a class="btn small" href="/api/export/expenses">Expenses CSV</a><a class="btn small" href="/api/export/tenants">Tenants CSV</a>
      <a class="btn small" href="/api/backup">Download full backup</a></div><p class="hint">Your data lives in the app's /data folder on Unraid; the backup file is a copy of it.</p></div>
    <div class="card"><div class="actions"><button class="btn" id="pw">Change password</button><button class="btn danger" id="lo">Log out</button></div></div>`);
  $('#pw').onclick = changePassword; $('#lo').onclick = logout;
}
function changePassword() {
  formModal({ title: 'Change password / PIN', fields: [{ name: 'old', label: 'Current', type: 'password', req: true }, { name: 'new', label: 'New', type: 'password', req: true }],
    onSubmit: async (d) => { await api('/api/password', { body: d }); closeModal(); toast('Changed'); } });
}
async function logout() { await api('/api/logout', { method: 'POST' }); STATE.user = null; go(''); }

async function propertiesPage() {
  setTop('Buildings & units', { back: 'more' });
  const props = await api('/api/properties');
  view(`${props.map((p) => `<div class="card"><h2>${esc(p.name)} <span><button class="btn small" data-ep="${p.id}">Edit</button> <button class="btn small primary" data-au="${p.id}">+ Unit</button></span></h2>
    ${p.address ? `<div class="hint" style="margin:-6px 0 8px">${esc(p.address)}</div>` : ''}<ul class="list">${p.units.map((u) => `<li><div class="main"><div class="t">${esc(u.name)}</div>
    <div class="s">Rent ${rs(u.rent)} · Deposit ${rs(u.deposit)} · ${u.tenant_name ? esc(u.tenant_name) : '<span class="green">Vacant</span>'}</div></div><button class="btn small" data-eu="${u.id}">Edit</button></li>`).join('') || '<li class="muted">No units yet</li>'}</ul></div>`).join('') ||
    '<div class="empty">Add your first building — a house, PG, market or complex.</div>'}<button class="btn primary fab" id="ap">+ Building</button>`);
  const findU = (id) => { for (const p of props) for (const u of p.units) if (u.id === id) return u; };
  $('#ap').onclick = () => formModal({ title: 'Add building', fields: [{ name: 'name', label: 'Name', req: true, ph: 'e.g. Main Road Shops' }, { name: 'address', label: 'Address', type: 'textarea' }],
    onSubmit: async (d) => { await api('/api/properties', { body: d }); closeModal(); route(); } });
  $$('[data-ep]').forEach((b) => (b.onclick = () => { const p = props.find((x) => x.id === Number(b.dataset.ep));
    const s = formModal({ title: 'Edit building', values: p, fields: [{ name: 'name', label: 'Name', req: true }, { name: 'address', label: 'Address', type: 'textarea' }],
      extra: '<button type="button" class="btn danger small" id="dp">Delete building</button>',
      onSubmit: async (d) => { await api('/api/properties/' + p.id, { method: 'PUT', body: d }); closeModal(); route(); } });
    $('#dp', s).onclick = async () => { closeModal(); if (await confirmBox(`Delete ${p.name} and its units?`, 'Delete')) { await api('/api/properties/' + p.id, { method: 'DELETE' }).catch(fail); route(); } }; }));
  const unitFields = [{ name: 'name', label: 'Unit name', req: true, ph: 'e.g. Room 3, Flat 2B, Shop 4' }, { name: 'rent', label: 'Usual rent ₹', type: 'number' }, { name: 'deposit', label: 'Usual deposit ₹', type: 'number' }, { name: 'notes', label: 'Notes', ph: 'e.g. 2BHK, 1st floor' }];
  $$('[data-au]').forEach((b) => (b.onclick = () => formModal({ title: 'Add unit', fields: unitFields, onSubmit: async (d) => { await api('/api/units', { body: { ...d, property_id: b.dataset.au } }); closeModal(); toast('Unit added'); route(); } })));
  $$('[data-eu]').forEach((b) => (b.onclick = () => { const u = findU(Number(b.dataset.eu));
    const s = formModal({ title: 'Edit unit', values: u, fields: unitFields, extra: '<button type="button" class="btn danger small" id="du">Delete unit</button>',
      onSubmit: async (d) => { await api('/api/units/' + u.id, { method: 'PUT', body: d }); closeModal(); route(); } });
    $('#du', s).onclick = async () => { closeModal(); if (await confirmBox(`Delete ${u.name}?`, 'Delete')) { await api('/api/units/' + u.id, { method: 'DELETE' }).catch(fail); route(); } }; }));
}

let EXP_MONTH = thisMonth();
async function expensesPage() {
  setTop('Expenses', { back: 'more' });
  const [list, props] = await Promise.all([api('/api/expenses?month=' + EXP_MONTH), api('/api/properties')]);
  const tot = list.reduce((a, e) => a + e.amount, 0);
  view(`<div class="row" style="margin-bottom:12px"><input type="month" id="em" value="${EXP_MONTH}" style="flex:1"></div>
    <div class="stat" style="margin-bottom:12px"><div class="k">Spent in ${monthName(EXP_MONTH)}</div><div class="v">${rs(tot)}</div></div>
    <div class="card" style="padding:4px 14px"><ul class="list">${list.map((e) => `<li><div class="main"><div class="t">${esc(e.category)} · ${rs(e.amount)}</div>
      <div class="s">${niceDate(e.date)}${e.pname ? ' · ' + esc(e.pname) : ''}${e.unit_label ? ' · ' + esc(e.unit_label) : ''}${e.note ? ' · ' + esc(e.note) : ''}${e.ticket_id ? ` · <a href="#ticket/${e.ticket_id}">repair</a>` : ''}</div></div>
      <button class="btn small danger" data-del="${e.id}">✕</button></li>`).join('') || '<li class="empty">No expenses this month</li>'}</ul></div><button class="btn primary fab" id="add">+ Expense</button>`);
  $('#em').onchange = (e) => { EXP_MONTH = e.target.value || thisMonth(); route(); };
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this expense?', 'Delete')) { await api('/api/expenses/' + b.dataset.del, { method: 'DELETE' }); route(); } }));
  $('#add').onclick = () => formModal({ title: 'Add expense', values: { date: todayStr(), category: 'Repair' },
    fields: [{ name: 'amount', label: 'Amount ₹', type: 'number', req: true }, { name: 'category', label: 'Category', type: 'select', options: EXPENSE_CATS.map((c) => [c, c]) },
      { name: 'property_id', label: 'Building', type: 'select', options: [['', '— All / general —'], ...props.map((p) => [p.id, p.name])] }, { name: 'date', label: 'Date', type: 'date' }, { name: 'note', label: 'Note', ph: 'Paid to, what for' }],
    onSubmit: async (d) => { await api('/api/expenses', { body: d }); closeModal(); route(); } });
}

let REP_YEAR = todayStr().slice(0, 4);
async function reportsPage() {
  setTop('Reports', { back: 'more' });
  const r = await api('/api/reports?year=' + REP_YEAR);
  const sum = (k) => r.months.reduce((a, m) => a + m[k], 0);
  const yrs = []; for (let y = Number(todayStr().slice(0, 4)); y >= Number(todayStr().slice(0, 4)) - 5; y--) yrs.push(y);
  view(`<select id="yr" style="margin-bottom:12px">${yrs.map((y) => `<option ${String(y) === REP_YEAR ? 'selected' : ''}>${y}</option>`).join('')}</select>
    <div class="stats"><div class="stat"><div class="k">Collected</div><div class="v green">${rs(sum('collected'))}</div></div><div class="stat"><div class="k">Spent</div><div class="v">${rs(sum('expenses'))}</div></div>
      <div class="stat hero"><div class="k">Net income ${r.year}</div><div class="v">${rs(sum('collected') - sum('expenses'))}</div></div></div>
    <div class="card"><h2>Month by month</h2><table class="tbl"><tr><th>Month</th><th>Billed</th><th>Collected</th><th>Spent</th><th>Net</th></tr>
      ${r.months.filter((m) => m.billed || m.collected || m.expenses).map((m) => `<tr><td>${monthName(m.period)}</td><td>${rs(m.billed)}</td><td>${rs(m.collected)}</td><td>${rs(m.expenses)}</td><td class="${m.collected - m.expenses < 0 ? 'red' : ''}">${rs(m.collected - m.expenses)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No data</td></tr>'}</table></div>
    ${r.byProperty.length ? `<div class="card"><h2>Collected by building</h2><table class="tbl">${r.byProperty.map((p) => `<tr><td>${esc(p.name)}</td><td>${rs(p.collected)}</td></tr>`).join('')}</table></div>` : ''}
    ${r.byCategory.length ? `<div class="card"><h2>Spending by category</h2><table class="tbl">${r.byCategory.map((c) => `<tr><td>${esc(c.category)}</td><td>${rs(c.total)}</td></tr>`).join('')}</table></div>` : ''}`);
  $('#yr').onchange = (e) => { REP_YEAR = e.target.value; route(); };
}

async function remindersPage() {
  setTop('Send reminders', { back: 'more' });
  const list = await api('/api/reminders');
  view(`<p class="hint" style="margin-top:0">Each button opens WhatsApp or SMS on your phone with the message ready — just press send. The message has the amount, your UPI ID and the link to pay.</p>
    <div class="card" style="padding:4px 14px"><ul class="list">${list.map((r) => `<li><div class="main"><div class="t">${esc(r.name)}</div><div class="s">Due ${rs(r.balance)}</div></div>
      <a class="btn small wa" target="_blank" href="${esc(r.whatsapp)}" data-sent>WhatsApp</a><a class="btn small" href="${esc(r.sms)}" data-sent>SMS</a></li>`).join('') || '<li class="empty">Nobody has dues 🎉</li>'}</ul></div>
    ${list[0] ? `<div class="card"><h2>Message preview</h2><pre style="white-space:pre-wrap;font:inherit;font-size:14px;margin:0">${esc(list[0].text)}</pre></div>` : ''}`);
  $$('[data-sent]').forEach((a) => a.addEventListener('click', () => { a.closest('li').style.opacity = 0.45; }));
}

async function settingsPage() {
  setTop('Settings', { back: 'more' });
  const s = await api('/api/settings');
  view(`<div class="card"><form id="stf">${[
    { legend: 'Business', fields: [{ name: 'business_name', label: 'Business / building name' }, { name: 'owner_name', label: 'Owner name (on bills)' }, { name: 'owner_phone', label: 'Owner phone (on bills)', type: 'tel' }] },
    { legend: 'UPI — where tenants pay', fields: [{ name: 'upi_id', label: 'UPI ID', ph: 'name@okhdfcbank', hint: 'Shown as a QR on every bill and in the tenant app' }, { name: 'upi_name', label: 'Name on UPI account' }] },
    { legend: 'Monthly bills', cols: true, fields: [
      { name: 'default_due_day', label: 'Default due day', type: 'number', step: 1 }, { name: 'elec_rate', label: 'Electricity ₹ per unit', type: 'number' },
      { name: 'auto_generate', label: 'Make bills automatically on the 1st', type: 'select', options: [['1', 'Yes'], ['0', 'No, I will tap “Make bills”']], full: true }] },
    { legend: 'Late fee', cols: true, fields: [
      { name: 'late_fee_type', label: 'Type', type: 'select', options: [['none', 'No late fee'], ['flat', 'Fixed amount once'], ['percent', '% of rent once'], ['per_day', 'Amount per day late']], full: true },
      { name: 'late_fee_amount', label: 'Amount (₹ or %)', type: 'number' }, { name: 'grace_days', label: 'Grace days after due', type: 'number', step: 1 },
      { name: 'late_fee_cap', label: 'Maximum late fee ₹ (0 = no limit)', type: 'number', full: true }] },
    { legend: 'Links & receipts', fields: [{ name: 'public_url', label: 'Public link of this app', ph: 'https://kiraya.yourdomain.com', hint: 'Added to reminders so tenants can open the app and pay' }, { name: 'receipt_footer', label: 'Footer on bills & receipts' }] },
  ].map((f) => fieldHtml(f, s)).join('')}<button class="btn primary block">Save settings</button></form></div>`);
  if (!s.public_url) $('#f_public_url').value = location.origin;
  $('#stf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/api/settings', { method: 'PUT', body: readForm(e.target) }); STATE.business = r.business_name; toast('Settings saved'); } catch (err) { fail(err); } };
}

// ================= TENANT =================
let MY = null;
async function loadMy() { MY = await api('/api/my'); return MY; }
async function myHome() {
  const m = await loadMy();
  setTop(m.business.name);
  const bal = m.ledger.balance; const last = m.ledger.bills[0];
  const pending = m.payments.filter((p) => p.status === 'pending');
  view(`<div class="stats"><div class="stat hero"><div class="k">Namaste ${esc(m.tenant.name.split(' ')[0])} · ${esc(m.tenant.unit_label)}</div>
      <div class="v">${bal > 0 ? rs(bal) : bal < 0 ? rs(-bal) + ' advance' : 'All paid ✓'}</div><div class="k">${bal > 0 ? 'Amount due' + (last ? ` · ${monthName(last.period)} bill due ${niceDate(last.due_date)}` : '') : 'Nothing to pay right now'}</div></div></div>
    ${bal > 0 && m.business.upi_id ? `<div class="card"><h2>Pay rent</h2>
      <a class="btn primary block" href="${esc(m.upi_link)}">Pay ${rs(bal)} with UPI app</a>
      <p class="hint" style="text-align:center">Opens Google Pay / PhonePe / Paytm. Or scan from another phone:</p>
      <img class="qr" src="/api/upi-qr?amount=${bal}&note=${encodeURIComponent('Rent ' + m.tenant.name)}" alt="UPI QR code">
      <p style="text-align:center;margin:4px 0">UPI ID: <b>${esc(m.business.upi_id)}</b> <button class="btn small" id="cpupi">Copy</button></p>
      <button class="btn block" id="paid" style="margin-top:10px">I've paid — tell owner</button></div>` : ''}
    ${pending.length ? `<div class="card"><h2>Waiting for owner to confirm</h2><ul class="list">${pending.map((p) => `<li><div class="main"><div class="t">${rs(p.amount)}</div><div class="s">UTR ${esc(p.ref)} · ${niceDate(p.date)}</div></div>${pill('pending')}</li>`).join('')}</ul></div>` : ''}
    ${last ? `<div class="card"><h2>${monthName(last.period)} bill ${pill(last.status)}</h2><dl class="kv"><dt>Rent</dt><dd>${rs(last.rent)}</dd>
      ${last.elec_rate ? `<dt>Electricity (${last.elec_curr == null ? 'reading pending' : last.elec_units + ' units'})</dt><dd>${rs(last.elec_amount)}</dd>` : ''}${last.water ? `<dt>Water</dt><dd>${rs(last.water)}</dd>` : ''}
      ${last.maintenance ? `<dt>Maintenance</dt><dd>${rs(last.maintenance)}</dd>` : ''}${last.other ? `<dt>${esc(last.other_note || 'Other')}</dt><dd>${rs(last.other)}</dd>` : ''}${last.late_fee ? `<dt>Late fee</dt><dd class="red">${rs(last.late_fee)}</dd>` : ''}
      <dt><b>Total</b></dt><dd><b>${rs(last.total)}</b></dd></dl><div class="actions"><a class="btn small" target="_blank" href="/api/bills/${last.id}/pdf">Download bill</a></div></div>` : ''}
    <div class="card"><h2>Owner</h2><div class="row"><div class="grow" style="flex:1">${esc(m.business.owner_name)}</div>
      ${m.business.owner_phone ? `<a class="btn small" href="tel:+91${esc(m.business.owner_phone)}">Call</a><a class="btn small wa" target="_blank" href="https://wa.me/91${esc(m.business.owner_phone)}">WhatsApp</a>` : ''}</div>
      <div class="actions"><button class="btn block" onclick="go('repairs')">🔧 Report a problem in my unit</button></div></div>`);
  $('#cpupi') && ($('#cpupi').onclick = () => { navigator.clipboard?.writeText(m.business.upi_id); toast('UPI ID copied'); });
  $('#paid') && ($('#paid').onclick = () => formModal({ title: 'Tell owner you paid', submit: 'Send', values: { amount: bal, date: todayStr() },
    extra: '<p class="hint">Find the UTR / UPI Ref. No. (12 digits) in your payment app under the payment details.</p>',
    fields: [{ name: 'amount', label: 'Amount paid ₹', type: 'number', req: true }, { name: 'ref', label: 'UTR / UPI reference number', req: true, ph: '12-digit number' }, { name: 'date', label: 'Paid on', type: 'date' }, { name: 'note', label: 'Note (optional)' }],
    onSubmit: async (d) => { await api('/api/my/payments', { body: d }); closeModal(); toast('Sent — owner will confirm'); route(); } }));
}
async function myBills() {
  const m = await loadMy(); setTop('My bills & receipts');
  view(`<div class="seg"><button class="on" data-s="b">Bills</button><button data-s="p">Payments</button></div><div id="sec"></div>`);
  const secs = {
    b: () => `<div class="card" style="padding:4px 14px"><ul class="list">${m.ledger.bills.map((b) => `<li><div class="main"><div class="t">${monthName(b.period)} ${pill(b.status)}</div><div class="s">Due ${niceDate(b.due_date)}${b.balance > 0 && b.balance < b.total ? ' · left ' + rs(b.balance) : ''}</div></div>
      <div class="amt">${rs(b.total)}</div><a class="btn small" target="_blank" href="/api/bills/${b.id}/pdf">PDF</a></li>`).join('') || '<li class="empty">No bills yet</li>'}</ul></div>`,
    p: () => `<div class="card" style="padding:4px 14px"><ul class="list">${m.payments.map((p) => `<li><div class="main"><div class="t">${rs(p.amount)} ${p.status !== 'confirmed' ? pill(p.status) : ''}</div><div class="s">${niceDate(p.date)} · ${esc(p.method.toUpperCase())}${p.ref ? ' · ' + esc(p.ref) : ''}</div></div>
      ${p.status === 'confirmed' ? `<a class="btn small" target="_blank" href="/api/payments/${p.id}/pdf">Receipt</a>` : ''}</li>`).join('') || '<li class="empty">No payments yet</li>'}</ul></div>`,
  };
  const show = (k) => { $$('[data-s]').forEach((b) => b.classList.toggle('on', b.dataset.s === k)); $('#sec').innerHTML = secs[k](); };
  $$('[data-s]').forEach((b) => (b.onclick = () => show(b.dataset.s))); show('b');
}
async function myRepairs() {
  const m = await loadMy(); setTop('Repairs');
  view(`<button class="btn primary block" id="new" style="margin-bottom:12px">+ Report a problem</button>
    <div class="card" style="padding:4px 14px"><ul class="list">${m.tickets.map((k) => `<li class="tap" onclick="go('ticket/${k.id}')"><div class="main"><div class="t">${esc(k.title)}</div><div class="s">${esc(k.category)} · ${niceDate(k.created_at)}</div></div>${pill(k.status)}</li>`).join('') ||
    '<li class="empty">Leaking tap? No power? Broken lock? Report it here with a photo and track it until it is fixed.</li>'}</ul></div>`);
  $('#new').onclick = () => ticketForm();
}
async function myAccount() {
  const m = await loadMy(); const t = m.tenant; setTop('My account');
  view(`<div class="card"><dl class="kv"><dt>Name</dt><dd>${esc(t.name)}</dd><dt>Mobile</dt><dd>${esc(t.phone)}</dd><dt>Unit</dt><dd>${esc(t.unit_label)}</dd><dt>Moved in</dt><dd>${niceDate(t.move_in) || '—'}</dd>
    <dt>Rent</dt><dd>${rs(t.rent)} / month, due on ${t.due_day}</dd><dt>Security deposit</dt><dd>${rs(t.deposit)} (paid ${rs(t.deposit_paid)})</dd>
    <dt>Agreement</dt><dd>${niceDate(t.agreement_start) || '—'} → ${niceDate(t.agreement_end) || '—'}</dd></dl></div>
    <div class="card"><div class="actions"><button class="btn" id="pw">Change PIN</button><button class="btn danger" id="lo">Log out</button></div></div>`);
  $('#pw').onclick = changePassword; $('#lo').onclick = logout;
}

// ---------- start ----------
window.go = go;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot().catch(fail);
