/* Kiraya — rent tracking & collection. Plain JS single-page app. */
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = (n) => (Number(n) < 0 ? '−₹' : '₹') + Math.abs(Number(n || 0)).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const thisMonth = () => todayStr().slice(0, 7);
const monthName = (p) => { if (!p) return ''; const [y, m] = p.split('-'); return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'short', year: 'numeric' }); };
const niceDate = (d) => d ? new Date(d.replace(' ', 'T')).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const initials = (n) => (n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const dueText = (day, adv) => adv ? `due on ${day} of the month before (paid in advance)` : `due on ${day} of the month`;
const prevMonth = (p) => { const [y, m] = p.split('-').map(Number); const d = new Date(y, m - 2, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const depRows = (d) => `<dt>Deposit agreed</dt><dd>${rs(d.agreed)}</dd><dt>Received</dt><dd>${rs(d.received)}</dd>
  <dt>Still to collect</dt><dd class="${d.to_collect > 0 ? 'red' : 'green'}"><b>${d.to_collect > 0 ? rs(d.to_collect) : 'Nothing — fully paid'}</b></dd>
  ${d.refunded ? `<dt>Refunded</dt><dd>${rs(d.refunded)}</dd>` : ''}<dt>Held now</dt><dd>${rs(d.held)}</dd>`;
const avatar = (name, photo, verified) => `<div class="avatar-wrap"><div class="avatar">${photo ? `<img src="/uploads/${esc(photo)}" alt="" loading="lazy">` : esc(initials(name))}</div>${verified ? '<span class="vtick" title="Verified">✓</span>' : ''}</div>`;
const pill = (s) => `<span class="pill ${esc(s)}">${esc(String(s).replace('_', ' '))}</span>`;

const EXPENSE_CATS = ['Salary', 'Repair', 'Plumbing', 'Electrical', 'Painting', 'Cleaning', 'Property tax', 'Electricity bill', 'Water bill', 'Society / maintenance', 'Salary', 'Insurance', 'Loan / EMI', 'Other'];
const TICKET_CATS = ['Plumbing / water', 'Electrical', 'Appliance', 'Doors / windows / locks', 'Painting / walls', 'Cleaning / pests', 'Internet / TV', 'Other'];

let STATE = { user: null, business: 'Kiraya' };
const isOwner = () => STATE.user?.role === 'owner';
const isLandlord = () => STATE.user?.role === 'landlord';
const can = (...p) => isOwner() || (['staff', 'landlord'].includes(STATE.user?.role) && p.some((x) => (STATE.user.perms || []).includes(x)));
const JOBS = ['Guard', 'Sweeper', 'Manager', 'Caretaker', 'Electrician', 'Plumber', 'Gardener', 'Driver', 'Other'];
const PERM_INFO = [['rent', 'Rent — bills, meter readings, collect & confirm payments, reminders'], ['tenants', 'Tenants — add/edit tenants, login PINs, move-out'],
  ['repairs', 'Repairs — handle tenant repair requests and their costs'], ['salary', 'Salaries — pay guards, sweepers and other staff'], ['expenses', 'Expenses — add other expenses'], ['gate', 'Gate — log visitors & deliveries, check passes (for guards)']];
const VKIND = { delivery: ['🛵', 'Delivery'], guest: ['👤', 'Guest'], cab: ['🚕', 'Cab'], service: ['🧹', 'Service / maid'], other: ['➕', 'Other'] };
const COMPANIES = ['Swiggy', 'Zomato', 'Amazon', 'Flipkart', 'Blinkit', 'Zepto', 'Instamart', 'BigBasket', 'Myntra', 'Meesho', 'Courier', 'Other'];
const WEEKDAYS = [['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat'], ['0', 'Sun']];
const VSTATUS = { waiting: 'waiting for OK', inside: 'inside', left: 'left', denied: 'denied', at_gate: 'at gate', collected: 'collected' };
const vpill = (st) => `<span class="pill ${{ waiting: 'pending', inside: 'partial', left: '', denied: 'rejected', at_gate: 'due', collected: 'paid' }[st] || ''}">${VSTATUS[st] || esc(st)}</span>`;
const hhmm = (t) => (t ? t.slice(11, 16) : '');

// ---------- core helpers ----------
// ---------- offline: last saved data is shown when the server can't be reached ----------
let OFFLINE = null; // null = online, otherwise when the shown data was saved
function setOffline(when) {
  const was = OFFLINE; OFFLINE = when;
  let bar = $('#offbar');
  if (!when) { if (bar) bar.remove(); if (was) toast('Back online'); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'offbar'; $('#topbar').after(bar); }
  const t = new Date(when); const ok = !isNaN(t);
  bar.innerHTML = `📴 Offline — showing saved data${ok ? ' from ' + t.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}. Changes can't be saved now. <button onclick="route()">Retry</button>`;
}
async function api(url, opts = {}) {
  const method = opts.method || (opts.body ? 'POST' : 'GET');
  let r;
  try {
    r = await fetch(url, { method, headers: opts.body ? { 'Content-Type': 'application/json' } : {}, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  } catch {
    if (method !== 'GET') { setOffline(OFFLINE || 'now'); throw new Error("You're offline — this can't be saved now. Try again when the internet is back."); }
    throw new Error("Can't reach Kiraya right now");
  }
  const off = r.headers.get('x-kiraya-offline');
  if (method === 'GET') setOffline(off ? (off === 'none' ? OFFLINE || 'now' : off) : null);
  if (method !== 'GET' && r.status >= 500) { setOffline(OFFLINE || 'now'); throw new Error("Kiraya's server isn't reachable — this can't be saved now. Try again in a little while."); }
  if (r.status === 401 && !url.startsWith('/api/login')) { STATE.user = null; go(''); throw new Error('Please log in'); }
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
/** Forget saved data of the previous person (on log in / log out). */
function clearSaved() { try { navigator.serviceWorker?.controller?.postMessage('clear-data'); } catch { /* ignore */ } }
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
  else if (f.type === 'file') input = `<input id="${id}" type="file" name="${f.name}" accept="${f.accept || 'image/*'}" ${f.capture ? 'capture="environment"' : ''}>`;
  else if (f.type === 'doc') { // ID / document: take a photo with the camera, or pick a photo / PDF
    input = `<div class="docpick" data-doc="${f.name}"><div class="actions" style="margin:0">
      <label class="btn" style="flex:1;cursor:pointer">📷 Take photo<input type="file" name="${f.name}" accept="image/*" capture="environment" hidden></label>
      <label class="btn" style="flex:1;cursor:pointer">📁 Gallery / PDF<input type="file" name="${f.name}" accept="${f.accept || 'image/*,application/pdf'}" hidden></label></div>
      <div class="docprev hint" style="margin-top:6px"></div></div>`;
    return `<div class="f" style="${f.full ? 'grid-column:1/-1' : ''}"><label>${esc(f.label)}</label>${input}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
  }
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
  // document pickers: camera or file; the last one chosen counts, with a preview
  $$('.docpick', form).forEach((box) => {
    const ins = $$('input[type=file]', box);
    ins.forEach((inp) => (inp.onchange = () => {
      const f = inp.files[0]; if (!f) return;
      ins.forEach((o) => { if (o !== inp) o.value = ''; });
      const prev = $('.docprev', box);
      if (f.type.startsWith('image/')) { const u = URL.createObjectURL(f); prev.innerHTML = `<img src="${u}" alt="" style="max-width:100%;max-height:180px;border-radius:8px;border:1px solid var(--line)"><div>✓ Photo ready — tap a button again to change it</div>`; }
      else prev.innerHTML = `✓ ${esc(f.name)} (${Math.round(f.size / 1024)} KB)`;
    }));
  });
  form.onsubmit = async (e) => {
    e.preventDefault(); const btn = $('button.primary', form); btn.disabled = true;
    try { const data = readForm(form); for (const fileEl of $$('input[type=file]', form)) if (fileEl.files[0]) data[fileEl.name] = await fileToDataUrl(fileEl.files[0]); await onSubmit(data, form); }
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
/** Photos are shrunk before upload; PDFs are sent as they are (max 8 MB). */
function fileToDataUrl(file) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    if (file.size > 8 * 1024 * 1024) return Promise.reject(new Error('PDF is too big (max 8 MB)'));
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).replace(/^data:[^;]*;/, 'data:application/pdf;')); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(file); });
  }
  return imageToDataUrl(file, 1800);
}
function imageToDataUrl(file, max = 1400, type = 'image/jpeg') {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve(type === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => reject(new Error('Could not read that photo')); img.src = url;
  });
}
async function share(text) {
  if (navigator.share) { try { await navigator.share({ text }); return; } catch { /* cancelled */ } }
  await navigator.clipboard?.writeText(text); toast('Copied');
}

// ---------- routing ----------
const OWNER_TABS = (dot) => [['', '🏠', 'Home'], can('rent', 'tenants') && ['tenants', '👥', 'Tenants'], can('rent') && ['bills', '🧾', 'Bills'],
  can('rent') && ['payments', '₹', 'Payments', dot.pay], can('repairs') && ['repairs', '🔧', 'Repairs', dot.rep], STATE.user?.role === 'staff' && can('gate') && ['gate', '🛡️', 'Gate', dot.gate], ['more', '☰', 'More']].filter(Boolean);
/** Is this building feature turned on for me? Owner & staff always; tenants only when the owner switched it on. */
const tf = (f) => STATE.user?.role !== 'tenant' || (STATE.tenant_features || []).includes(f);
const TENANT_FEATURE_LIST = [['visitors', '🚪 Visitors & gate passes', 'Allow/deny at the gate, passes in advance, visitor history'], ['notices', '📢 Notice board', ''], ['polls', '🗳️ Polls', ''],
  ['board', '🏘️ Community board', 'Lost & found, for sale, chat'], ['vacancies', '🏠 To-let (vacant units)', 'Photos of empty units, so tenants can refer friends'], ['bookings', '📅 Hall & amenity booking', ''], ['helpers', '🧹 Daily help', 'Add maid/cook, codes, attendance'], ['parking', '🚗 Parking', 'Their slot and vehicle'], ['sos', '🚨 SOS button', '']];
const TENANT_TABS = () => [['', '🏠', 'Home'], ['bills', '🧾', 'Bills'], tf('visitors') && ['visitors', '🚪', 'Visitors'], ...[tf('notices') || tf('polls') || tf('board') || tf('bookings') || tf('helpers') || tf('parking') || tf('vacancies') ? ['community', '🏘️', 'Community'] : ['community', '🔧', 'Repairs']], ['account', '👤', 'Account']].filter(Boolean);
let DOTS = { pay: 0, rep: 0, gate: 0 };
const SHARED_ROUTES = { furniture: furniturePage, inspection: inspectionPage, vacancies: vacanciesPage, unit: unitListingPage, notices: noticesPage, polls: pollsPage, board: boardPage, post: postPage, bookings: bookingsPage, helpers: helpersPage, parking: parkingPage, sos: sosPage };
const OWNER_ROUTES = { ...SHARED_ROUTES, enquiries: enquiriesPage, agreement: agreementPage, vendors: vendorsPage, maintenance: maintenancePage, owners: landlordsPage, push: pushPage, gate: gatePage, visitors: visitorLogPage, staff: staffPage, member: memberPage, backup: backupPage, '': ownerHome, tenants: tenantsPage, tenant: tenantPage, bills: billsPage, payments: paymentsPage, repairs: repairsPage, ticket: ticketPage, more: morePage, properties: propertiesPage, expenses: expensesPage, reports: reportsPage, reminders: remindersPage, settings: settingsPage };
const TENANT_ROUTES = { ...SHARED_ROUTES, community: communityHub, visitors: myVisitors, '': myHome, bills: myBills, repairs: myRepairs, ticket: ticketPage, account: myAccount, checkin: checkinPage };

async function route() {
  closeModal();
  const [name, arg, sub] = location.hash.slice(1).split('/');
  const argFull = sub ? `${arg}~${sub}` : arg;
  if (!STATE.user) { setTabs(null); return STATE.setup ? setupPage() : loginPage(); }
  const owner = STATE.user.role !== 'tenant'; // owner and staff share the management screens
  if (!owner && tf('visitors')) startVisitorWatch();
  else if (!isLandlord()) startSosWatch();
  registerPush();
  if (name !== 'gate') clearInterval(GATE_POLL);
  const routes = owner ? OWNER_ROUTES : TENANT_ROUTES;
  const fn = routes[name] || routes[''];
  setTabs(owner ? OWNER_TABS(DOTS) : TENANT_TABS(), routes[name] ? (['tenant'].includes(name) ? 'tenants' : name === 'ticket' ? 'repairs' : name) : '');
  if (!owner && (Object.keys(SHARED_ROUTES).includes(name) || name === 'repairs' || name === 'ticket')) setTabs(TENANT_TABS(), 'community');
  if (owner && ['properties', 'expenses', 'reports', 'reminders', 'settings', 'backup', 'staff', 'member', 'visitors', 'push', 'owners', 'vendors', 'maintenance', 'enquiries', ...Object.keys(SHARED_ROUTES)].includes(name) || (name === 'gate' && isOwner())) setTabs(OWNER_TABS(DOTS), 'more');
  try { await fn(argFull); } catch (e) { if (e.message !== 'Please log in') view(`<div class="empty">${esc(e.message)}</div>`); }
}
window.addEventListener('hashchange', route);

async function boot() {
  const s = await api('/api/status');
  STATE.user = s.user; STATE.recoveryEmail = s.recovery_email; STATE.setup = s.setup_needed; STATE.business = s.business_name; STATE.app_link = s.app_link; STATE.tenant_features = s.tenant_features || []; STATE.advance = s.rent_in_advance; STATE.dueDay = s.default_due_day;
  STATE.logo = s.logo; applyBrand(s.brand_color, s.logo); STATE.checkinOn = s.checkin;
  route();
}

// ---------- auth pages ----------
/** Your colour and logo (Settings → Branding). */
function mixHex(hex, other, t) { const a = hex.match(/\w\w/g).map((x) => parseInt(x, 16)); const b = other.match(/\w\w/g).map((x) => parseInt(x, 16)); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
function applyBrand(color, logo) {
  const r = document.documentElement.style;
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  if (/^#[0-9a-f]{6}$/i.test(color || '')) {
    r.setProperty('--brand', dark ? mixHex(color, '#ffffff', 0.35) : color);
    r.setProperty('--brand-2', dark ? mixHex(color, '#121614', 0.8) : mixHex(color, '#ffffff', 0.88));
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', color);
    try { window.KirayaApp?.setBarColor?.(color); } catch { /* old app */ }
  } else { r.removeProperty('--brand'); r.removeProperty('--brand-2'); }
  let img = $('#brandlogo');
  if (logo) { if (!img) { img = document.createElement('img'); img.id = 'brandlogo'; img.alt = ''; img.style.cssText = 'height:30px;width:30px;object-fit:contain;border-radius:7px;background:#fff;padding:2px;margin-right:8px;flex:none'; $('#title').before(img); } img.src = '/brand/logo?v=' + encodeURIComponent(logo); }
  else if (img) img.remove();
}
function loginPage() {
  setTop(STATE.business || 'Kiraya');
  view(`<div class="auth card"><img class="logo" src="${STATE.logo ? '/brand/logo?v=' + encodeURIComponent(STATE.logo) : '/icon.svg'}" alt="" style="object-fit:contain"><h2>${esc(STATE.business || 'Kiraya')}</h2><p class="sub">Owners and tenants log in here</p>
    <form id="lf">${fieldHtml({ name: 'phone', label: 'Mobile number', type: 'tel', req: true }, {})}${fieldHtml({ name: 'password', label: 'Password or PIN', type: 'password', req: true }, {})}
    <button class="btn primary block">Log in</button><p style="text-align:center;margin:12px 0 0"><a href="#" id="forgot">Forgot PIN / password?</a></p><p class="hint" style="text-align:center;margin-top:8px">Tenant? Ask your owner for your 4-digit PIN.</p></form><div style="display:flex;justify-content:center;margin-top:12px">${langSwitch()}</div></div>`);
  $('#forgot').onclick = (e) => { e.preventDefault(); forgotPage($('#lf [name=phone]').value); };
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/login', { body: readForm(e.target) }); clearSaved(); await boot(); go(''); } catch (err) { fail(err); }
  };
}
/** Forgot PIN / password: code by email, then a new PIN / password. */
function forgotPage(phone0 = '') {
  setTop('Forgot PIN / password', {});
  let phone = '';
  const step1 = () => {
    view(`<div class="auth card"><h2>Forgot PIN / password?</h2><p class="sub">We'll email a 6-digit code to the email saved in your profile.</p>
      <form id="ff">${fieldHtml({ name: 'phone', label: 'Your mobile number (login)', type: 'tel', req: true }, { phone: phone0 })}<button class="btn primary block">Send code</button></form>
      <p style="text-align:center;margin-top:14px"><a href="#" id="back">← Back to log in</a></p>
      <details style="margin-top:14px"><summary class="hint">Owner locked out?</summary><p class="hint">If no email is set up, open the Kiraya data folder on the server (on Unraid: <b>appdata/kiraya</b>), make a text file named <b>reset-owner-password.txt</b> with your new password (at least 6 characters) inside, and restart the Kiraya container. The file is deleted after use.</p></details></div>`);
    $('#back').onclick = (e) => { e.preventDefault(); loginPage(); };
    $('#ff').onsubmit = async (e) => {
      e.preventDefault(); phone = readForm(e.target).phone; const btn = $('#ff button'); btn.disabled = true; btn.textContent = 'Sending…';
      try { const r = await api('/api/forgot', { body: { phone } }); if (r.sent) step2(r); else { view(`<div class="auth card"><h2>Can't send a code</h2><p>${esc(r.message)}</p><button class="btn block" id="b2">← Back</button></div>`); $('#b2').onclick = step1; } }
      catch (err) { fail(err); btn.disabled = false; btn.textContent = 'Send code'; }
    };
  };
  const step2 = (r) => {
    const what = r.pin ? 'PIN' : 'password';
    view(`<div class="auth card"><h2>Check your email</h2><p class="sub">We sent a 6-digit code to <b>${esc(r.to)}</b>. It works for 15 minutes. Also look in Spam.</p>
      <form id="rf">${fieldHtml({ name: 'code', label: 'Code from the email', type: 'tel', req: true, ph: '6 digits' }, {})}
      ${fieldHtml({ name: 'new', label: r.pin ? 'New PIN (4 to 8 digits)' : 'New password (min 6 characters)', type: r.pin ? 'tel' : 'password', req: true }, {})}
      ${fieldHtml({ name: 'new2', label: `New ${what} again`, type: r.pin ? 'tel' : 'password', req: true }, {})}
      <button class="btn primary block">Set new ${what} & log in</button></form>
      <p style="text-align:center;margin-top:14px"><a href="#" id="again">Send a new code</a></p></div>`);
    $('#again').onclick = (e) => { e.preventDefault(); phone0 = phone; step1(); };
    $('#rf').onsubmit = async (e) => {
      e.preventDefault(); const d = readForm(e.target);
      if (d.new !== d.new2) return toast(`The two ${what}s are not the same`, true);
      try { await api('/api/forgot/reset', { body: { phone, code: d.code, new: d.new } }); clearSaved(); await boot(); toast(`New ${what} saved`); go(''); route(); } catch (err) { fail(err); }
    };
  };
  step1();
}
function setupPage() {
  setTop('Welcome to Kiraya');
  view(`<div class="auth card"><img class="logo" src="/icon.svg" alt=""><h2>Set up Kiraya</h2><p class="sub">Create the owner account. Tenants get their own logins later.</p>
    <form id="sf">${[
      { name: 'business_name', label: 'Business / building name', ph: 'e.g. Sharma Residency' },
      { name: 'name', label: 'Your name', req: true }, { name: 'phone', label: 'Your mobile number (login)', type: 'tel', req: true },
      { name: 'password', label: 'Password (min 6 characters)', type: 'password', req: true },
      { name: 'email', label: 'Your email (to reset a forgotten password)', type: 'email' },
      { name: 'upi_id', label: 'UPI ID to receive rent', ph: 'yourname@okhdfcbank', hint: 'Tenants pay to this. You can change it later in Settings.' },
      { name: 'upi_name', label: 'Name on UPI account' },
    ].map((f) => fieldHtml(f, {})).join('')}<button class="btn primary block">Create account</button></form></div>`);
  $('#sf').onsubmit = async (e) => { e.preventDefault(); try { await api('/api/setup', { body: readForm(e.target) }); await boot(); go(''); } catch (err) { fail(err); } };
}

// ================= OWNER =================
async function ownerHome() {
  setTop(STATE.business);
  const d = await api('/api/dashboard');
  if (!isOwner() && !isLandlord()) return staffHome(d);
  DOTS = { pay: d.pending_payments.length || 0, rep: d.open_tickets.length || 0 }; setTabs(OWNER_TABS(DOTS), '');
  const props = d.tenant_count === 0 && d.vacant.length === 0;
  if (props && isLandlord()) return view(`<div class="card"><h2>Namaste ${esc(STATE.user.name.split(' ')[0])}</h2><p>No units are linked to you yet. Ask the building owner to add your flats or shops to your name.</p></div>`);
  if (props) {
    return view(`<div class="card"><h2>Let's get started</h2><ol style="line-height:1.9;padding-left:20px;margin:0">
      <li><a href="#properties">Add your building and its rooms/flats/shops</a></li><li><a href="#tenants">Add tenants to each unit</a></li>
      <li><a href="#settings">Check UPI ID, due date, electricity rate and late fee</a></li><li>Bills are made automatically on the 1st of each month</li></ol></div>`);
  }
  const pct = d.billed ? Math.min(100, Math.round((d.collected / d.billed) * 100)) : 0;
  view(`
    ${!d.bills_generated ? `<div class="card" style="border-color:var(--amber)"><h2>Bills for ${monthName(d.period)} are not made yet</h2><button class="btn primary" id="gen">Make bills now</button></div>` : ''}
    ${d.readings_pending ? `<div class="card"><h2>${d.readings_pending} meter reading${d.readings_pending > 1 ? 's' : ''} to enter</h2><p class="hint" style="margin-top:-4px">Electricity used in ${monthName(d.usage_period)}, charged on the ${monthName(d.readings_period)} bills</p><button class="btn primary" onclick="readingsModal()">Enter readings</button></div>` : ''}
    ${!d.gdrive ? '' : !d.gdrive.connected ? `<div class="card"><h2>Your data is not backed up to Google Drive</h2><a class="btn" href="#backup">Set up backup</a></div>` : d.gdrive.last_error ? `<div class="card" style="border-color:var(--red)"><h2 class="red">Google Drive backup failed</h2><div class="hint">${esc(d.gdrive.last_error)}</div><a class="btn small" href="#backup" style="margin-top:8px">Open backup</a></div>` : ''}
    <div class="stats">
      <div class="stat hero"><div class="k">Total to collect (all tenants)</div><div class="v">${rs(d.outstanding)}</div></div>
      <div class="stat"><div class="k">Received in ${monthName(d.period)}</div><div class="v green">${rs(d.collected)}</div><div class="bar"><i style="width:${pct}%"></i></div><div class="hint">This month's bills: ${rs(d.billed)}</div></div>
      <div class="stat"><div class="k">Spent in ${monthName(d.period)}</div><div class="v">${rs(d.expenses)}</div><div class="hint">${d.tenant_count} tenants · ${d.vacant.length} vacant</div></div>
    </div>
    ${d.pending_payments.length ? `<div class="card"><h2>Payments to confirm <small>tenants say they paid</small></h2><ul class="list">${d.pending_payments.map((p) => `
      <li><div class="main"><div class="t">${esc(p.name)} · ${rs(p.amount)}${p.purpose === 'deposit' ? ' (deposit)' : ''}</div><div class="s">UTR ${esc(p.ref)} · ${niceDate(p.date)}</div></div>
      <button class="btn small" data-rej="${p.id}">Reject</button><button class="btn small primary" data-conf="${p.id}">Confirm</button></li>`).join('')}</ul></div>` : ''}
    <div class="card"><h2>Overdue <small>${d.overdue.length} tenant${d.overdue.length === 1 ? '' : 's'}</small></h2>${d.overdue.length ? `<ul class="list">${d.overdue.map((t) => `
      <li class="tap" data-t="${t.id}">${avatar(t.name, t.photo, t.verify_status === 'verified')}<div class="main"><div class="t">${esc(t.name)}</div><div class="s">${esc(t.unit_label)}</div></div>
      <div class="amt red">${rs(t.overdue)}</div><button class="btn small wa" data-wa="${t.id}">WhatsApp</button></li>`).join('')}</ul>` : '<div class="muted">Nobody is overdue 🎉</div>'}</div>
    ${d.open_tickets.length ? `<div class="card"><h2>Repair requests <a class="btn small" href="#repairs">All</a></h2><ul class="list">${d.open_tickets.slice(0, 5).map((k) => `
      <li class="tap" onclick="go('ticket/${k.id}')"><div class="main"><div class="t">${esc(k.title)}</div><div class="s">${esc(k.tenant_name || '')} · ${esc(k.unit_label)} · ${niceDate(k.created_at)}</div></div>${pill(k.priority === 'normal' ? k.status : k.priority)}</li>`).join('')}</ul></div>` : ''}
    ${d.expiring.length ? `<div class="card"><h2>Agreements ending soon</h2><ul class="list">${d.expiring.map((t) => `<li class="tap" data-t="${t.id}"><div class="main"><div class="t">${esc(t.name)}</div><div class="s">${esc(t.unit_label)}</div></div><div class="${t.agreement_end < todayStr() ? 'red' : ''}">${niceDate(t.agreement_end)}</div></li>`).join('')}</ul></div>` : ''}
    ${d.landlord ? `<div class="card"><h2>Namaste ${esc(d.landlord.name.split(' ')[0])} <small>${d.unit_count} unit${d.unit_count === 1 ? '' : 's'}</small></h2>${d.landlord.upi_id ? `<div class="hint" style="margin-top:-4px">Your tenants pay rent to <b>${esc(d.landlord.upi_id)}</b></div>` : '<div class="hint red" style="margin-top:-4px">No UPI ID set for you yet: tenants will see the building\'s UPI. Ask the building owner to add yours.</div>'}</div>` : ''}
    ${d.sos ? `<a href="#sos" class="card" style="display:block;background:var(--red);color:#fff;border:0;text-decoration:none"><h2 style="color:#fff;margin:0">🚨 ${d.sos} SOS alert${d.sos > 1 ? 's' : ''} open — tap</h2></a>` : ''}
    ${d.bookings_pending ? `<div class="card"><h2>📅 ${d.bookings_pending} booking request${d.bookings_pending > 1 ? 's' : ''} <a class="btn small primary" href="#bookings">Review</a></h2></div>` : ''}
    ${d.push_configured === false ? `<div class="card"><h2>Phone notifications are off</h2><div class="hint" style="margin-top:-4px">Gate alerts, SOS and payments can reach phones even when the app is closed.</div><a class="btn small" href="#push" style="margin-top:8px">Set up</a></div>` : ''}
    ${enquiryCard(d)}${noticeCard(d)}
    ${maintCard(d)}
    ${gateCard(d)}
    ${verifyCard(d)}
    ${depositCard(d)}
    ${salaryCard(d)}
    ${d.vacant.length ? `<div class="card"><h2>Vacant units <a class="btn small" href="#vacancies">📸 Photos & share</a></h2><ul class="list">${d.vacant.map((u) => `<li><a href="#unit/${u.id}" class="avatar" style="border-radius:10px;text-decoration:none">${u.cover ? `<img src="/uploads/${esc(u.cover)}" alt="">` : '📷'}</a><div class="main"><div class="t">${esc(u.pname)} – ${esc(u.name)}</div><div class="s">Rent ${rs(u.rent)} · ${u.photo_count ? u.photo_count + ' photos' : '<a href="#unit/' + u.id + '">add photos</a>'}</div></div>${can('tenants') ? `<button class="btn small" data-addt="${u.id}">Add tenant</button>` : ''}</li>`).join('')}</ul></div>` : ''}
  `);
  $('#gen') && ($('#gen').onclick = async () => { const r = await api('/api/bills/generate', { body: {} }).catch(fail); if (r) { toast(`${r.created} bills made`); route(); } });
  $$('[data-conf]').forEach((b) => (b.onclick = async () => { await api(`/api/payments/${b.dataset.conf}/confirm`, { method: 'POST' }).catch(fail); toast('Payment confirmed'); route(); }));
  $$('[data-rej]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Reject this payment?', 'Reject')) { await api(`/api/payments/${b.dataset.rej}/reject`, { method: 'POST' }).catch(fail); route(); } }));
  $$('[data-t]').forEach((li) => (li.onclick = (e) => { if (!e.target.closest('button')) go('tenant/' + li.dataset.t); }));
  $$('[data-wa]').forEach((b) => (b.onclick = async () => { const r = await api(`/api/tenants/${b.dataset.wa}/reminder`); window.open(r.whatsapp, '_blank'); }));
  $$('[data-addt]').forEach((b) => (b.onclick = () => tenantForm(null, Number(b.dataset.addt))));
}

function gateCard(d) {
  if (!d.visitors) return '';
  const v = d.visitors;
  return `<div class="card"><h2>Gate today <a class="btn small ${STATE.user.role === 'staff' ? 'primary' : ''}" href="#gate">Open gate</a></h2><div class="row" style="gap:16px;font-size:15px">
    <span><b>${v.today}</b> visitors</span><span><b>${v.inside}</b> inside now</span>${v.waiting ? `<span class="red"><b>${v.waiting}</b> waiting for OK</span>` : ''}</div>
    <div class="actions"><a class="btn small" href="#visitors">Visitor log & passes</a></div></div>`;
}
function enquiryCard(d) {
  if (!d.enquiries_new) return '';
  return `<div class="card"><h2>🏠 ${d.enquiries_new} new enquir${d.enquiries_new > 1 ? 'ies' : 'y'}</h2><p class="hint" style="margin-top:-4px">People asking about your vacant places</p><a class="btn primary" href="#enquiries">Open</a></div>`;
}
function noticeCard(d) {
  if (!d.under_notice?.length) return '';
  return `<div class="card"><h2>📦 Leaving soon</h2><ul class="list">${d.under_notice.map((t) => `<li class="tap" onclick="go('tenant/${t.id}')"><div class="main"><div class="t">${esc(t.name)}</div><div class="s">${esc(t.unit_label)}${t.notice_by === 'tenant' ? ' · gave notice in app' : ''}</div></div><div style="font-size:13px;text-align:right">${t.leaving_on <= todayStr() ? '<b class="red">Today</b>' : niceDate(t.leaving_on)}</div></li>`).join('')}</ul></div>`;
}
function verifyCard(d) {
  if (!d.verify_pending?.length) return '';
  return `<div class="card"><h2>Verification pending <small>${d.verify_pending.length}</small></h2><ul class="list">${d.verify_pending.slice(0, 8).map((x) => `
    <li class="tap" onclick="go('${x.type === 'tenant' ? 'tenant' : 'member'}/${x.id}${x.type === 'tenant' ? '/profile' : ''}')">${avatar(x.name, x.photo)}<div class="main"><div class="t">${esc(x.name)}</div>
    <div class="s">${x.type === 'tenant' ? 'Tenant' : 'Staff'} · ${x.pending_docs ? `${x.pending_docs} document${x.pending_docs > 1 ? 's' : ''} to check` : 'no documents checked yet'}${x.police_status !== 'verified' ? ' · police verification ' + (x.police_status === 'submitted' ? 'submitted' : 'not done') : ''}</div></div>${pill(x.verify_status)}</li>`).join('')}</ul></div>`;
}
function depositCard(d) {
  if (!d.deposits_pending?.length) return '';
  const tot = d.deposits_pending.reduce((a, x) => a + x.to_collect, 0);
  return `<div class="card"><h2>Security deposits to collect <small>${rs(tot)}</small></h2><ul class="list">${d.deposits_pending.map((x) => `
    <li class="tap" onclick="go('tenant/${x.id}')"><div class="main"><div class="t">${esc(x.name)}</div><div class="s">${esc(x.unit_label)} · received ${rs(x.received)} of ${rs(x.agreed)}</div></div><div class="amt red">${rs(x.to_collect)}</div></li>`).join('')}</ul></div>`;
}
function salaryCard(d) {
  if (!d.salaries_due?.length) return '';
  return `<div class="card"><h2>Salaries to pay · ${monthName(d.salaries_due[0].period)} <a class="btn small" href="#staff">Staff</a></h2><ul class="list">${d.salaries_due.map((st) => `
    <li class="tap" onclick="go('member/${st.id}')"><div class="main"><div class="t">${esc(st.name)}</div><div class="s">${esc(st.job)} · pay day ${st.pay_day}${st.paid ? ` · paid ${rs(st.paid)}` : ''}</div></div><div class="amt">${rs(st.salary - st.paid)}</div></li>`).join('')}</ul></div>`;
}
/** Home for staff: only the parts their permissions allow. */
function staffHome(d) {
  DOTS = { pay: (d.pending_payments || []).length, rep: d.open_tickets.length, gate: d.visitors?.waiting || 0 }; setTabs(OWNER_TABS(DOTS), '');
  setTop(STATE.business, { actions: '<button id="sosb" style="background:#c62828">SOS</button>' }); $('#sosb').onclick = raiseSos;
  view(`${d.sos ? `<a href="#sos" class="card" style="display:block;background:var(--red);color:#fff;border:0;text-decoration:none"><h2 style="color:#fff;margin:0">🚨 ${d.sos} SOS alert${d.sos > 1 ? 's' : ''} open — tap</h2></a>` : ''}
    ${can('gate') ? '<div class="actions" style="margin:0 0 12px"><a class="btn primary" href="#gate" style="flex:1">🛡️ Open gate</a><a class="btn" href="#helpers">🧹 Daily help</a></div>' : ''}
    <div class="card"><h2>Namaste ${esc(STATE.user.name.split(' ')[0])}</h2><div class="muted" style="font-size:14px">You can: ${PERM_INFO.filter(([p]) => can(p)).map(([, l]) => esc(l.split(' — ')[0])).join(', ') || 'nothing yet — ask the owner'}</div></div>
    ${can('rent') ? `
    ${d.readings_pending ? `<div class="card"><h2>${d.readings_pending} meter reading${d.readings_pending > 1 ? 's' : ''} to enter</h2><button class="btn primary" onclick="readingsModal()">Enter readings</button></div>` : ''}
    <div class="stats"><div class="stat hero"><div class="k">Total to collect</div><div class="v">${rs(d.outstanding)}</div></div></div>
    ${d.pending_payments.length ? `<div class="card"><h2>UPI payments to check</h2><a class="btn" href="#payments">${d.pending_payments.length} waiting</a></div>` : ''}
    <div class="card"><h2>Overdue</h2>${d.overdue.length ? `<ul class="list">${d.overdue.map((t) => `<li class="tap" onclick="go('tenant/${t.id}')"><div class="main"><div class="t">${esc(t.name)}</div><div class="s">${esc(t.unit_label)}</div></div><div class="amt red">${rs(t.overdue)}</div></li>`).join('')}</ul>` : '<div class="muted">Nobody is overdue</div>'}</div>` : ''}
    ${can('repairs') ? `<div class="card"><h2>Open repair requests</h2>${d.open_tickets.length ? `<ul class="list">${d.open_tickets.map((k) => `<li class="tap" onclick="go('ticket/${k.id}')"><div class="main"><div class="t">${esc(k.title)}</div><div class="s">${esc(k.tenant_name || '')} · ${esc(k.unit_label)}</div></div>${pill(k.priority === 'normal' ? k.status : k.priority)}</li>`).join('')}</ul>` : '<div class="muted">No open requests</div>'}</div>` : ''}
    ${enquiryCard(d)}${noticeCard(d)}
    ${maintCard(d)}
    ${gateCard(d)}
    ${verifyCard(d)}
    ${can('rent') ? depositCard(d) : ''}
    ${salaryCard(d)}`);
}

// ---------- tenants ----------
async function tenantsPage() {
  setTop('Tenants', { actions: '<button id="showall">Show past</button>' });
  let all = false;
  const draw = async () => {
    const list = await api('/api/tenants' + (all ? '?all=1' : ''));
    view(`<input id="q" type="search" placeholder="Search name, phone or unit" style="margin-bottom:12px">
      <div class="card" style="padding:4px 14px"><ul class="list" id="tl">${list.map((t) => `
      <li class="tap" data-id="${t.id}" data-s="${esc((t.name + ' ' + t.phone + ' ' + t.unit_label).toLowerCase())}">${avatar(t.name, t.photo, t.verify_status === 'verified')}
      <div class="main"><div class="t">${esc(t.name)} ${t.active ? '' : pill('moved out')}</div><div class="s">${t.units_count > 1 ? '🔗 ' : ''}${esc(t.unit_label || 'No unit')} · Rent ${rs(t.rent)}${t.active && t.dep.to_collect > 0 ? ` · <span class="red">Deposit due ${rs(t.dep.to_collect)}</span>` : ''}</div></div>
      <div class="amt ${t.overdue > 0 ? 'red' : t.balance > 0 ? '' : 'green'}">${t.balance > 0 ? rs(t.balance) : t.balance < 0 ? rs(-t.balance) + ' adv' : 'Clear'}</div></li>`).join('') || '<li class="empty">No tenants yet</li>'}</ul></div>
      ${can('tenants') ? '<button class="btn primary fab" id="addt">+ Add tenant</button>' : ''}`);
    $('#q').oninput = (e) => { const q = e.target.value.toLowerCase(); $$('#tl li[data-s]').forEach((li) => (li.hidden = !li.dataset.s.includes(q))); };
    $$('#tl li[data-id]').forEach((li) => (li.onclick = () => go('tenant/' + li.dataset.id)));
    $('#addt') && ($('#addt').onclick = () => tenantForm());
  };
  $('#showall').onclick = () => { all = !all; $('#showall').textContent = all ? 'Current only' : 'Show past'; draw(); };
  await draw();
}

let TENANT_PREFILL = null; // from an enquiry: name and mobile
async function tenantForm(t, unitId, sameAs) {
  const props = await api('/api/properties');
  const units = [['', '— No unit —']];
  for (const p of props) for (const u of p.units) if (!u.merged_into && (!u.tenant_id || (t && u.tenant_id === t.id))) units.push([u.id, `${p.name} – ${u.combined ? '🔗 ' : ''}${u.name} (${rs(u.rent)})`]);
  if (units.length === 1 && !t) toast('Tip: add your building and units first (More → Properties)');
  const v = t ? { ...t } : { ...(TENANT_PREFILL || {}), unit_id: unitId || TENANT_PREFILL?.unit_id || '', move_in: todayStr(), agreement_start: todayStr(), due_day: '', hike_pct: 0, hike_months: 11, elec_metered: true, members: 1, hike_note: '' };
  if (!t && unitId) { for (const p of props) for (const u of p.units) if (u.id === unitId) { v.rent = u.rent; v.deposit = u.deposit; } }
  if (sameAs) { units.shift(); if (!units.length) return toast('No vacant unit. Add a unit first (More → Buildings & units).', true); v.unit_id = units[0][0]; v.due_day = sameAs.due_day || ''; v.elec_rate = sameAs.elec_rate ?? ''; }
  const s = formModal({
    title: sameAs ? `Another unit for ${sameAs.name}` : t ? `Edit ${t.name}` : 'Add tenant', submit: sameAs ? 'Add unit' : t ? 'Save' : 'Add tenant', values: v,
    extra: sameAs ? `<p class="hint">${esc(sameAs.name)} keeps one login and one profile. Each unit gets its own bills, meter and deposit; both are shown in their app, and one rent agreement can cover all their units.</p>` : '',
    fields: [
      { name: 'unit_id', label: sameAs ? 'Which unit' : 'Unit (room / flat / shop)', type: 'select', options: units },
      ...(sameAs ? [{ name: 'move_in', label: 'Move-in date', type: 'date' }] : [{ legend: 'Tenant', cols: true, fields: [
        { name: 'name', label: 'Full name', req: true, full: true }, { name: 'phone', label: 'Mobile (also their login)', type: 'tel', req: true },
        { name: 'members', label: 'People living', type: 'number', step: 1 }, { name: 'email', label: 'Email', type: 'email' },
        { name: 'id_proof', label: 'ID proof (e.g. Aadhaar last 4)' }, { name: 'move_in', label: 'Move-in date', type: 'date' } ] }]),
      { legend: 'Rent', cols: true, fields: [
        { name: 'rent', label: 'Monthly rent ₹', type: 'number' }, { name: 'due_day', label: STATE.advance ? 'Due on day (month before)' : 'Due on day of month', type: 'number', step: 1, hint: `Blank = ${STATE.dueDay}` },
        { name: 'hike_pct', label: 'Rent increase %', type: 'number', hint: '0 = no increase' }, { name: 'hike_months', label: 'Increase every (months)', type: 'number', step: 1 },
        { name: 'water_charge', label: 'Water ₹ / month', type: 'number' }, { name: 'maintenance_charge', label: 'Maintenance ₹ / month', type: 'number' } ] },
      { legend: 'Electricity', cols: true, fields: [
        { name: 'elec_metered', label: 'Bill by sub-meter reading', type: 'checkbox', full: true },
        { name: 'elec_rate', label: '₹ per unit', type: 'number', hint: 'Blank = default in Settings' }, { name: 'last_reading', label: 'Current meter reading', type: 'number' } ] },
      { legend: 'Deposit & agreement', cols: true, fields: [
        { name: 'deposit', label: 'Security deposit ₹', type: 'number' }, { name: 'deposit_paid', label: 'Deposit already received ₹', type: 'number', hint: 'Paid before. Later part-payments: use “Receive deposit”' },
        { name: 'agreement_start', label: 'Agreement from', type: 'date' }, { name: 'agreement_end', label: 'Agreement till', type: 'date' } ] },
      ...(sameAs ? [] : [{ name: 'opening_balance', label: 'Old dues before using Kiraya ₹', type: 'number', hint: 'Leave 0 for a new tenant' }]),
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    onSubmit: async (data) => {
      if (sameAs) { const r = await api('/api/tenants', { body: { ...data, same_as: sameAs.id } }); closeModal(); toast('Unit added'); go('tenant/' + r.id); return; }
      if (t) { await api('/api/tenants/' + t.id, { method: 'PUT', body: data }); closeModal(); toast('Saved'); route(); }
      else { const r = await api('/api/tenants', { body: data }); showPin(r.id, data.name, data.phone, r.pin, true); }
    },
  });
  // unit choice fills its usual rent and deposit for another unit
  if (sameAs) { const pick = () => { for (const p of props) for (const u of p.units) if (String(u.id) === $('[name=unit_id]', s).value) { $('[name=rent]', s).value = u.rent; $('[name=deposit]', s).value = u.deposit || ''; } }; $('[name=unit_id]', s).onchange = pick; pick(); }
}
function showPin(id, name, phone, pin, isNew) { showLogin(name, phone, pin, isNew ? 'tenant-new' : 'tenant', () => go('tenant/' + id)); }
function showLogin(name, phone, pin, kind, done) {
  const link = STATE.app_link || '';
  const what = kind === 'staff' ? `you can now log in to ${STATE.business} on the Kiraya app.` : kind === 'landlord' ? `you can now manage your units at ${STATE.business} — tenants, rent and repairs — on the Kiraya app.` : 'you can now see your rent bills, pay by UPI and raise repair requests in the Kiraya app.';
  const checkin = kind.startsWith('tenant') && STATE.checkinOn !== false ? '\nAfter logging in, please complete your check-in: your details, photo and ID card (about 2 minutes).' : '';
  const text = `Namaste ${name}, ${what}${link ? `\nDownload the app: ${link}` : ''}\nLogin mobile: ${phone}\nPIN: ${pin}${checkin}`;
  const s = openModal(`<h3>${kind === 'tenant-new' ? 'Tenant added' : 'Login PIN ready'}</h3><p>${esc(name)} logs in with mobile <b>${esc(phone)}</b> and PIN</p>
    <p style="font-size:36px;font-weight:800;letter-spacing:6px;text-align:center;margin:6px 0">${esc(pin)}</p><p class="hint">Note it down — it won't be shown again. You can make a new PIN anytime.</p>
    <div class="actions"><a class="btn wa" target="_blank" href="https://wa.me/91${esc(String(phone).replace(/\D/g, '').slice(-10))}?text=${encodeURIComponent(text)}">Send on WhatsApp</a><button class="btn" id="cp">Share</button><button class="btn primary" id="ok" style="flex:1">Done</button></div>`);
  $('#cp', s).onclick = () => share(text);
  $('#ok', s).onclick = () => { closeModal(); done(); };
}

async function tenantPage(arg) {
  const [id, tab] = String(arg).split('~');
  const t = await api('/api/tenants/' + id);
  setTop(t.name, { back: 'tenants' });
  const L = t.ledger;
  const ph = t.phone;
  view(`
    <div class="stats"><div class="stat hero">${t.photo ? `<img src="/uploads/${esc(t.photo)}" alt="" style="float:right;width:56px;height:56px;border-radius:50%;object-fit:cover;border:2px solid rgba(255,255,255,.5)">` : ''}<div class="k">${L.balance >= 0 ? 'Amount due' : 'Advance paid'} · ${esc(t.unit_label || 'No unit')}${t.verify_status === 'verified' ? ' · ✓ verified' : ''}</div><div class="v">${rs(Math.abs(L.balance))}</div>
      ${t.dep.to_collect > 0 ? `<div class="k" style="margin-top:4px">Security deposit still to collect: <b style="color:#fff">${rs(t.dep.to_collect)}</b> (of ${rs(t.dep.agreed)})</div>` : t.dep.agreed ? `<div class="k" style="margin-top:4px">Deposit held: ${rs(t.dep.held)}</div>` : ''}
      ${t.active ? '' : `<div class="hint" style="color:#fff">Moved out ${niceDate(t.move_out)}</div>`}
      ${t.active ? `<div class="k" style="margin-top:4px">${t.checkin_at ? `✅ Checked in ${niceDate(t.checkin_at.slice(0, 10))}${t.rules_accepted_at ? ' · accepted house rules' : ''}` : '⏳ Self check-in not done yet'}</div>` : ''}
      ${t.active && t.leaving_on ? `<div class="k" style="margin-top:6px;color:#fff">📦 <b>Leaving on ${niceDate(t.leaving_on)}</b> · notice given ${niceDate(t.notice_on)}${t.notice_by === 'tenant' ? ' in the app' : ''}${t.notice_reason ? ` · ${esc(t.notice_reason)}` : ''}</div>` : ''}</div></div>
    <div class="actions" style="margin:-2px 0 14px">
      ${can('rent') ? `<button class="btn primary" id="pay">Record payment</button>${t.active && t.dep.to_collect > 0 ? '<button class="btn" id="depr">Receive deposit</button>' : ''}<button class="btn" id="chg">+ Charge</button>
      <a class="btn wa" target="_blank" href="${esc(t.reminder.whatsapp)}">WhatsApp</a><a class="btn" href="${esc(t.reminder.sms)}">SMS</a>` : ''}<a class="btn" href="tel:+91${esc(ph)}">Call</a>
    </div>
    ${t.group.filter((g) => g.active).length ? `<div class="card" style="padding:10px 14px"><div class="hint" style="margin:0 0 6px">🔗 ${esc(t.name)} also rents</div><div style="display:flex;gap:6px;flex-wrap:wrap">${t.group.filter((g) => g.active).map((g) => `<a class="btn small" href="#tenant/${g.id}">${esc(g.unit_label || 'No unit')} · ${rs(g.rent)}</a>`).join('')}</div></div>` : ''}
    <div class="seg" id="seg"><button data-s="profile">Profile</button><button data-s="ledger">Ledger</button><button data-s="bills">Bills</button><button data-s="payments">Payments</button><button data-s="repairs">Repairs</button><button data-s="checks">Inspections</button><button data-s="agreements">Agreement</button><button data-s="info">Details</button></div>
    <div id="sec"></div>`);
  const secs = {
    ledger: () => `<div class="card" style="padding:4px 14px"><ul class="list">${L.entries.slice().reverse().map((e) => `<li><div class="main"><div class="t">${esc(e.label.replace(/^Bill (\d{4}-\d{2})$/, (_, p) => monthName(p) + ' bill'))}</div><div class="s">${niceDate(e.date)} · Balance ${rs(e.balance)}</div></div>
      <div class="amt ${e.credit ? 'green' : ''}">${e.credit ? '−' + rs(e.credit) : '+' + rs(e.debit)}</div></li>`).join('') || '<li class="empty">Nothing yet</li>'}</ul></div>`,
    bills: () => `<div class="card" style="padding:4px 14px"><ul class="list">${L.bills.slice().reverse().map((b) => `<li class="tap" data-bill="${b.id}"><div class="main"><div class="t">${monthName(b.period)} ${pill(b.status)}</div>
      <div class="s">Rent ${rs(b.rent)}${b.elec_amount ? ' · Elec ' + rs(b.elec_amount) : ''}${b.late_fee ? ' · Late ' + rs(b.late_fee) : ''} · Due ${niceDate(b.due_date)}</div></div><div class="amt">${rs(b.total)}</div></li>`).join('') || '<li class="empty">No bills yet</li>'}</ul></div>`,
    payments: () => `<div class="card" style="padding:4px 14px"><ul class="list">${t.all_payments.map((p) => `<li><div class="main"><div class="t">${rs(p.amount)} ${p.purpose === 'deposit' ? '<span class="pill partial">deposit</span>' : ''} ${p.status !== 'confirmed' ? pill(p.status) : ''}</div>
      <div class="s">${niceDate(p.date)} · ${esc(p.method.toUpperCase())}${p.ref ? ' · ' + esc(p.ref) : ''}${p.received_by ? ' · by ' + esc(p.received_by) : ''}${p.note ? ' · ' + esc(p.note) : ''}</div></div>
      ${p.status === 'confirmed' ? `<a class="btn small" target="_blank" href="/api/payments/${p.id}/pdf">Receipt</a>` : ''}
      ${p.status === 'pending' ? `<button class="btn small primary" data-conf="${p.id}">Confirm</button>` : ''}${isOwner() ? `<button class="btn small danger" data-del="${p.id}">✕</button>` : ''}</li>`).join('') || '<li class="empty">No payments yet</li>'}</ul></div>`,
    repairs: () => `<div class="card" style="padding:4px 14px"><ul class="list">${t.tickets.map((k) => `<li class="tap" onclick="go('ticket/${k.id}')"><div class="main"><div class="t">${esc(k.title)}</div><div class="s">${niceDate(k.created_at)} · ${esc(k.category)}</div></div>${pill(k.status)}</li>`).join('') || '<li class="empty">No repair requests</li>'}</ul></div>`,
    profile: () => '<div id="pfbox" class="loading">Loading…</div>',
    checks: () => '<div id="insbox" class="loading">Loading…</div>',
    agreements: () => '<div id="agbox" class="loading">Loading…</div>',
    info: () => `<div class="card"><dl class="kv">
      <dt>Phone</dt><dd>${esc(t.phone)}</dd>${t.email ? `<dt>Email</dt><dd>${esc(t.email)}</dd>` : ''}<dt>People</dt><dd>${esc(t.members)}</dd>${t.id_proof ? `<dt>ID proof</dt><dd>${esc(t.id_proof)}</dd>` : ''}
      <dt>Moved in</dt><dd>${niceDate(t.move_in) || '—'}</dd><dt>Rent</dt><dd>${rs(t.rent)} / month, ${dueText(t.due_day || STATE.dueDay, STATE.advance)}</dd>
      <dt>Rent increase</dt><dd>${t.hike_pct ? `${t.hike_pct}% every ${t.hike_months} months (last ${niceDate(t.rent_revised_on)})` : 'None'}</dd>
      <dt>Water / Maint.</dt><dd>${rs(t.water_charge)} / ${rs(t.maintenance_charge)}</dd>
      <dt>Electricity</dt><dd>${t.elec_metered ? `Meter, last reading ${t.last_reading}${t.elec_rate != null ? ` @ ₹${t.elec_rate}` : ''}` : 'Not billed'}</dd>
      ${depRows(t.dep)}${t.deposit_note ? `<dt>Deposit note</dt><dd>${esc(t.deposit_note)}</dd>` : ''}
      <dt>Agreement</dt><dd>${niceDate(t.agreement_start) || '—'} → ${niceDate(t.agreement_end) || '—'}</dd>${t.notes ? `<dt>Notes</dt><dd>${esc(t.notes)}</dd>` : ''}</dl>
      ${can('tenants') ? `<div class="actions"><button class="btn" id="edit">Edit</button><button class="btn" id="pin">${t.has_login ? 'New login PIN' : 'Give login'}</button>
      ${t.active ? `${t.checkin_at ? '' : '<button class="btn" id="ckin">📲 Send check-in invite</button>'}${t.leaving_on ? '<button class="btn" id="ncan">Cancel notice</button>' : '<button class="btn" id="nrec">📦 Record notice to leave</button>'}<button class="btn danger" id="mo">Move out</button>` : isOwner() ? '<button class="btn danger" id="delt">Delete for ever</button>' : ''}</div>` : ''}</div>
      ${can('tenants') && t.active ? `<div class="card"><h2>Units rented by ${esc(t.name)}</h2>
        <ul class="list"><li><div class="main"><div class="t">${esc(t.unit_label || 'No unit')} <span class="hint">(this one)</span></div><div class="s">Rent ${rs(t.rent)}</div></div></li>
        ${t.group.map((g) => `<li><div class="main tap" onclick="go('tenant/${g.id}')"><div class="t">${esc(g.unit_label || 'No unit')} ${g.active ? '' : pill('moved out')}</div><div class="s">Rent ${rs(g.rent)}</div></div>${g.active ? `<button class="btn small" data-unl="${g.id}">Unlink</button>` : ''}</li>`).join('')}</ul>
        <div class="hint">Renting more than one unit? Each unit keeps its own bills, meter and deposit, while the tenant has one login and one profile, and one rent agreement can cover all of them.</div>
        <div class="actions"><button class="btn primary" id="addu">+ Add another unit</button><button class="btn" id="lnk">Link an existing tenancy</button></div></div>` : ''}`,
  };
  const show = (k) => {
    $$('#seg button').forEach((b) => b.classList.toggle('on', b.dataset.s === k)); $('#sec').innerHTML = secs[k]();
    if (k === 'profile') profileView('tenant', t.id, $('#pfbox'), () => show('profile'));
    if (k === 'checks') inspectionsSection(t, $('#insbox'));
    if (k === 'agreements') agreementsSection(t, $('#agbox'));
    $$('[data-bill]').forEach((li) => (li.onclick = () => billModal(Number(li.dataset.bill))));
    $$('[data-conf]').forEach((b) => (b.onclick = async () => { await api(`/api/payments/${b.dataset.conf}/confirm`, { method: 'POST' }); route(); }));
    $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this payment entry?', 'Delete')) { await api('/api/payments/' + b.dataset.del, { method: 'DELETE' }); route(); } }));
    $('#edit') && ($('#edit').onclick = () => tenantForm(t));
    $('#addu') && ($('#addu').onclick = () => tenantForm(null, null, t));
    $('#nrec') && ($('#nrec').onclick = () => noticeForm(t.id, t.name, false));
    $('#ckin') && ($('#ckin').onclick = async () => {
      if (!(await confirmBox(`Send ${t.name} a check-in invite on WhatsApp? It contains the app link, their login and a NEW PIN (their old PIN stops working).`, 'Make invite'))) return;
      const r = await api(`/api/tenants/${t.id}/pin`, { method: 'POST' }); showLogin(t.name, t.phone, r.pin, 'tenant-checkin', () => route());
    });
    $('#ncan') && ($('#ncan').onclick = async () => { if (await confirmBox(`Cancel ${t.name}'s notice? They stay on as a tenant.`, 'Cancel notice')) { await api(`/api/tenants/${t.id}/notice`, { method: 'DELETE' }).catch(fail); toast('Notice cancelled'); route(); } });
    $$('[data-unl]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Unlink this unit? It becomes a separate tenancy without a login: give it its own mobile number (Edit) and then a PIN if needed.', 'Unlink')) { await api(`/api/tenants/${b.dataset.unl}/unlink`, { method: 'POST' }).catch(fail); route(); } }));
    $('#lnk') && ($('#lnk').onclick = async () => {
      const list = (await api('/api/tenants')).filter((x) => x.id !== t.id && !(t.group_id && x.group_id === t.group_id));
      if (!list.length) return toast('No other current tenancy to link', true);
      formModal({ title: 'Same person, another unit', submit: 'Link', fields: [{ name: 'other_id', label: `Which tenancy is also ${t.name}?`, type: 'select', options: list.map((x) => [x.id, `${x.name} · ${x.unit_label || 'No unit'} · ${x.phone}`]) }],
        extra: `<p class="hint">For a tenancy you added earlier as a separate tenant. It takes ${esc(t.name)}'s name and mobile, its own login is removed (${esc(t.name)} logs in with their PIN and sees both units), and its bills, payments and deposit stay as they are.</p>`,
        onSubmit: async (d) => { await api(`/api/tenants/${t.id}/link`, { body: d }); closeModal(); toast('Linked'); route(); } });
    });
    $('#pin') && ($('#pin').onclick = async () => { const r = await api(`/api/tenants/${t.id}/pin`, { method: 'POST' }); showPin(t.id, t.name, t.phone, r.pin); });
    $('#mo') && ($('#mo').onclick = () => formModal({ title: `Move out ${t.name}`, submit: 'Move out', values: { move_out: t.leaving_on && t.leaving_on <= todayStr() ? t.leaving_on : todayStr(), deposit_refunded: Math.max(0, t.dep.held - Math.max(0, L.balance) - (t.moveout_deductions || 0)), deposit_note: t.moveout_deductions ? `Damage deductions as per move-out inspection: ${rs(t.moveout_deductions)}` : '' },
      extra: `<p class="hint">Rent dues right now: ${rs(L.balance)}. Deposit held: ${rs(t.dep.held)}${t.dep.to_collect ? ` (${rs(t.dep.to_collect)} of the deposit was never paid)` : ''}. ${t.moveout_deductions ? ` Move-out inspection deductions: ${rs(t.moveout_deductions)}.` : ' Tip: do the move-out inspection first (Inspections tab) to record damage with photos.'} Suggested refund = deposit held minus dues${t.moveout_deductions ? ' minus deductions' : ''}.</p>`,
      fields: [{ name: 'move_out', label: 'Move-out date', type: 'date' }, { name: 'deposit_refunded', label: 'Deposit refunded ₹', type: 'number' }, { name: 'deposit_note', label: 'Deductions / note', type: 'textarea', ph: 'e.g. ₹1,500 kept for painting' }],
      onSubmit: async (d) => { await api(`/api/tenants/${t.id}/moveout`, { body: d }); closeModal(); toast('Moved out — unit is now vacant'); route(); } }));
    $('#delt') && ($('#delt').onclick = async () => { if (await confirmBox(`Delete ${t.name} and all their bills and payments? This can't be undone.`, 'Delete')) { await api('/api/tenants/' + t.id, { method: 'DELETE' }); go('tenants'); } });
  };
  $$('#seg button').forEach((b) => (b.onclick = () => show(b.dataset.s)));
  $('#pay') && ($('#pay').onclick = () => paymentForm(t.id, Math.max(0, L.balance)));
  $('#depr') && ($('#depr').onclick = () => paymentForm(t.id, t.dep.to_collect, null, 'deposit'));
  $('#chg') && ($('#chg').onclick = () => formModal({ title: `Extra charge for ${t.name}`, submit: 'Add charge', values: { date: todayStr() }, extra: '<p class="hint">For one-off costs: lost key, damage, extra cleaning… It is added to what they owe.</p>',
    fields: [{ name: 'amount', label: 'Amount ₹', type: 'number', req: true }, { name: 'note', label: 'For what', req: true }, { name: 'date', label: 'Date', type: 'date' }],
    onSubmit: async (d) => { await api(`/api/tenants/${t.id}/charges`, { body: d }); closeModal(); toast('Charge added'); route(); } }));
  show(['profile', 'checks', 'agreements', 'info', 'bills', 'payments', 'repairs'].includes(tab) ? tab : 'ledger');
}

function paymentForm(tenantId, amount, tenants, purpose = 'rent') {
  formModal({
    title: purpose === 'deposit' ? 'Receive security deposit' : 'Record payment', submit: 'Save payment',
    values: { tenant_id: tenantId || '', amount: amount || '', date: todayStr(), method: 'cash', purpose },
    fields: [
      ...(tenants ? [{ name: 'tenant_id', label: 'Tenant', type: 'select', options: [['', 'Choose…'], ...tenants.map((t) => [t.id, `${t.name} — rent due ${rs(t.balance)}${t.dep.to_collect > 0 ? ', deposit due ' + rs(t.dep.to_collect) : ''}`])] },
        { name: 'purpose', label: 'Money is for', type: 'select', options: [['rent', 'Rent & bills'], ['deposit', 'Security deposit']] }] : []),
      { name: 'amount', label: 'Amount received ₹', type: 'number', req: true }, { name: 'date', label: 'Date', type: 'date' },
      { name: 'method', label: 'Mode', type: 'select', options: [['cash', 'Cash'], ['upi', 'UPI'], ['bank', 'Bank transfer'], ['cheque', 'Cheque'], ['adjust', 'Adjusted from deposit']] },
      { name: 'ref', label: 'UTR / cheque no. (optional)' }, { name: 'note', label: 'Note (optional)' },
    ],
    onSubmit: async (d) => {
      if (!tenants) { d.tenant_id = tenantId; d.purpose = purpose; }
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
      <div class="actions"><a class="btn" target="_blank" href="/api/bills/${b.id}/pdf">Bill PDF</a>${isOwner() ? '<button type="button" class="btn danger" id="delb">Delete bill</button>' : ''}</div><br>`,
    fields: [
      { legend: `Electricity used in ${monthName(b.usage_period)}`, cols: true, fields: [{ name: 'elec_prev', label: 'Previous reading', type: 'number' }, { name: 'elec_curr', label: 'Current reading', type: 'number' }, { name: 'elec_rate', label: '₹ per unit', type: 'number' }] },
      { legend: 'Charges', cols: true, fields: [{ name: 'rent', label: `Rent for ${monthName(b.period)} ₹`, type: 'number' }, { name: 'water', label: 'Water ₹', type: 'number' }, { name: 'maintenance', label: 'Maintenance ₹', type: 'number' },
        { name: 'late_fee', label: 'Late fee ₹', type: 'number' }, { name: 'other', label: 'Other ₹', type: 'number' }, { name: 'other_note', label: 'Other — for what' }, { name: 'due_date', label: 'Due date', type: 'date', full: true }] },
    ],
    onSubmit: async (d) => {
      await api('/api/bills/' + b.id, { method: 'PUT', body: d });
      if (d.elec_curr !== '' && Number(d.elec_curr) !== b.elec_curr) await api(`/api/bills/${b.id}/reading`, { body: { curr: d.elec_curr } });
      closeModal(); toast('Bill saved'); route();
    },
  });
  $('#delb') && ($('#delb').onclick = async () => { if (await confirmBox('Delete this bill?', 'Delete')) { await api('/api/bills/' + b.id, { method: 'DELETE' }); closeModal(); route(); } });
}

// ---------- bills ----------
/** Meter readings: take them at the start of the month for last month's electricity. A reading goes on the
 *  bill that charges it, or is kept and added when that bill is made. */
async function readingsModal() {
  const r = await api('/api/readings');
  if (!r.tenants.length) return toast('No tenant is billed by meter. Turn on “Bill by sub-meter reading” in a tenant’s Edit.', true);
  const s = openModal(`<h3>Meter readings · ${monthName(r.usage_period)}</h3>
    <p class="hint" style="margin-top:-4px">Read each meter at the end of ${monthName(r.usage_period)} / start of ${monthName(nextMonthOf(r.usage_period))}. The units go on the <b>${monthName(r.bill_period)}</b> bill${r.rent_in_advance ? ' (rent paid in advance)' : ''}. If that bill isn't made yet, the reading is kept and added when it is.</p>
    <form id="rf">${r.tenants.map((x) => `<div class="f"><label>${esc(x.name)} · ${esc(x.unit_label)} — previous <b>${x.prev}</b>${x.done ? (x.bill_id ? ` <span class="pill paid">on bill: ${x.units}u = ${rs(x.amount)}</span>` : ' <span class="pill partial">saved, goes on the bill when made</span>') : ''}</label>
      <input type="number" step="any" inputmode="decimal" name="${x.tenant_id}" value="${x.value ?? ''}" placeholder="Reading now on the meter"></div>`).join('')}
      <div class="actions"><button type="button" class="btn" data-x>Cancel</button><button class="btn primary" style="flex:1">Save readings</button></div></form>`);
  $('[data-x]', s).onclick = closeModal;
  $('#rf', s).onsubmit = async (e) => {
    e.preventDefault();
    const readings = {}; for (const el of e.target.elements) if (el.name && el.value !== '') readings[el.name] = el.value;
    try {
      const x = await api('/api/readings', { body: { readings } });
      if (x.errors.length) toast(x.errors.join(' · '), true);
      else { closeModal(); toast(`${x.saved} reading${x.saved === 1 ? '' : 's'} saved${x.kept ? ` · ${x.kept} will be added when the ${monthName(r.bill_period)} bills are made` : ''}`); }
      route();
    } catch (err) { fail(err); }
  };
}
const nextMonthOf = (p) => { const [y, m] = p.split('-').map(Number); const d = new Date(y, m, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
let BILL_PERIOD = null;
async function billsPage() {
  setTop('Bills', { actions: '<button id="rd">Meter readings</button>' });
  const { bills, period, usage_period, rent_in_advance } = await api('/api/bills' + (BILL_PERIOD ? '?period=' + BILL_PERIOD : ''));
  const tot = bills.reduce((a, b) => a + b.total, 0), bal = bills.reduce((a, b) => a + b.balance, 0);
  view(`<div class="row" style="margin-bottom:12px"><input type="month" id="pm" value="${period}" class="grow" style="flex:1"><button class="btn primary" id="gen">Make bills</button></div>
    ${rent_in_advance ? `<p class="hint" style="margin-top:-4px">Rent for ${monthName(period)}, paid in advance · electricity used in ${monthName(usage_period)}</p>` : ''}
    <div class="stats"><div class="stat"><div class="k">Billed</div><div class="v">${rs(tot)}</div></div><div class="stat"><div class="k">Still unpaid</div><div class="v ${bal > 0 ? 'red' : 'green'}">${rs(bal)}</div></div></div>
    <div class="card" style="padding:4px 14px"><ul class="list">${bills.map((b) => `<li class="tap" data-id="${b.id}" data-t="${b.tenant_id}"><div class="main"><div class="t">${esc(b.name)} ${pill(b.status)}</div>
      <div class="s">${esc(b.unit_label)} · Rent ${rs(b.rent)}${b.elec_rate ? (b.elec_curr == null ? ' · <span class="red">reading needed</span>' : ` · ${b.elec_units}u ${rs(b.elec_amount)}`) : ''}${b.late_fee ? ' · Late ' + rs(b.late_fee) : ''}</div></div>
      <div class="amt">${rs(b.total)}${b.balance > 0 && b.balance < b.total ? `<div class="s">due ${rs(b.balance)}</div>` : ''}</div></li>`).join('') || `<li class="empty">No bills for ${monthName(period)}. Tap “Make bills”.</li>`}</ul></div>
    <p class="hint">${rent_in_advance ? 'Each month’s bill is made automatically a few days before it falls due, in the month before.' : 'Bills are made automatically on the 1st.'} Change this in Settings. Electricity on each bill is for the last full month (meter readings: top-right button). Tap a bill to change its reading, add extra charges or a late fee.</p>`);
  $('#pm').onchange = (e) => { BILL_PERIOD = e.target.value || thisMonth(); route(); };
  $('#gen').onclick = async () => { const r = await api('/api/bills/generate', { body: { period: BILL_PERIOD } }).catch(fail); if (r) { toast(r.created ? `${r.created} new bills made` : 'All bills already made'); route(); } };
  $$('li[data-id]').forEach((li) => (li.onclick = () => billModal(Number(li.dataset.id))));
  $('#rd').onclick = () => readingsModal();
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
    <div class="card" style="padding:4px 14px"><ul class="list">${list.map((p) => `<li><div class="main"><div class="t">${esc(p.name)} · ${rs(p.amount)} ${p.purpose === 'deposit' ? '<span class="pill partial">deposit</span>' : ''} ${p.status !== 'confirmed' ? pill(p.status) : ''}</div>
      <div class="s">${niceDate(p.date)} · ${esc(p.method.toUpperCase())}${p.ref ? ' · ' + esc(p.ref) : ''}${p.submitted_by === 'tenant' ? ' · sent by tenant' : p.received_by ? ' · collected by ' + esc(p.received_by) : ''}</div></div>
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
        ${k.tenant_phone ? `<a class="btn" href="tel:+91${esc(k.tenant_phone)}">Call tenant</a>` : ''}<button class="btn" id="cost">+ Add cost</button><button class="btn" id="vend">🧰 ${k.vendor ? 'Vendor: ' + esc(k.vendor.name) : 'Give to vendor'}</button></div>
        ${k.expenses.length ? `<p class="hint">Spent on this: ${rs(spent)}</p>` : ''}` : ''}</div>
    <div class="card"><h2>Updates</h2><div class="thread">${k.comments.map((c) => `<div class="msg ${esc(c.author_role)}">${c.author_role === 'system' ? esc(c.body) + ' · ' + niceDate(c.created_at) : `<div class="who">${esc(c.author_name)} · ${niceDate(c.created_at)}</div>${esc(c.body)}${c.photo ? `<img class="photo" src="/uploads/${esc(c.photo)}" alt="">` : ''}`}</div>`).join('') || '<div class="muted">No updates yet</div>'}</div>
      <form id="cf" style="margin-top:10px"><textarea name="body" placeholder="Write an update…" style="min-height:60px"></textarea><div class="row" style="margin-top:8px"><input type="file" name="photo" accept="image/*" style="flex:1"><button class="btn primary">Send</button></div></form></div>`);
  $$('[data-st]').forEach((b) => (b.onclick = async () => { await api('/api/tickets/' + k.id, { method: 'PUT', body: { status: b.dataset.st } }).catch(fail); route(); }));
  $('#cf').onsubmit = async (e) => {
    e.preventDefault(); const d = readForm(e.target); const f = e.target.photo.files[0];
    try { if (f) d.photo = await imageToDataUrl(f); await api(`/api/tickets/${k.id}/comments`, { body: d }); route(); } catch (err) { fail(err); }
  };
  $('#vend') && ($('#vend').onclick = () => assignVendor(k));
  $('#cost') && ($('#cost').onclick = () => formModal({ title: 'Cost of this repair', submit: 'Save', values: { date: todayStr(), category: 'Repair' },
    fields: [{ name: 'amount', label: 'Amount spent ₹', type: 'number', req: true }, { name: 'category', label: 'Category', type: 'select', options: EXPENSE_CATS.map((c) => [c, c]) }, { name: 'date', label: 'Date', type: 'date' }, { name: 'note', label: 'Paid to / note' }],
    onSubmit: async (d) => { await api('/api/expenses', { body: { ...d, ticket_id: k.id, unit_id: k.unit_id, note: d.note || k.title } }); closeModal(); toast('Cost saved to expenses'); route(); } }));
}

// ---------- more ----------
function morePage() {
  setTop('More');
  view(`<div class="card" style="padding:4px 14px"><ul class="list">
    ${[isOwner() && ['properties', '🏢', 'Buildings & units', 'Add rooms, flats, shops'], isOwner() && ['owners', '🔑', 'Unit owners', 'Other owners of flats/shops — their own login & UPI'], can('tenants', 'rent') && ['vacancies', '📸', 'Vacant units & photos', 'Photos, details, To-let brochure to share'],
      can('tenants') && !isLandlord() && ['enquiries', '🏠', 'Enquiries & visits', 'From your property website, calls and walk-ins'],
      (isOwner() || can('repairs')) && ['maintenance', '🗓️', 'Maintenance calendar', 'Tank cleaning, servicing, renewals — with reminders'], (isOwner() || can('repairs', 'tenants') || isLandlord()) && ['vendors', '🧰', 'Vendors', 'Plumber, electrician, painter… and their jobs'], can('salary') && ['staff', '🧑‍🔧', 'Staff & salaries', 'Guards, sweepers, manager — logins and pay'],
      can('expenses', 'salary') && ['expenses', '🧰', 'Expenses', can('expenses') ? 'Repairs, tax, bills you pay' : 'Salaries paid'], (isOwner() || isLandlord()) && ['reports', '📊', 'Reports', 'Month-wise income vs spend'],
      can('gate') && ['gate', '🛡️', 'Gate', 'Log visitors & deliveries, check passes'], can('gate') && ['visitors', '🚪', 'Visitor log & passes', 'Who came, when, and passes issued'],
      can('rent') && ['reminders', '📣', 'Send reminders', 'WhatsApp / SMS / app notification to everyone with dues'],
      ...(isLandlord() ? [] : [['notices', '📢', 'Notice board', 'Notices to all tenants, who has read them'], ['polls', '🗳️', 'Polls', 'Ask tenants to vote'],
      ['bookings', '📅', 'Hall & amenity booking', 'Banquet hall, terrace, guest room…'], ['board', '🏘️', 'Community board', 'Lost & found, for sale, chat'],
      can('gate') && ['helpers', '🧹', 'Daily help', 'Maids, cooks, drivers — codes and attendance'], ['parking', '🚗', 'Parking', 'Slots, vehicles, find a vehicle'],
      ['sos', '🚨', 'SOS alerts', 'Emergencies raised — and raise one']]), isOwner() && ['push', '🔔', 'Push notifications', 'Alerts on phones even when the app is closed'], isOwner() && ['backup', '☁️', 'Google Drive backup', 'Automatic backups and restore'], isOwner() && ['settings', '⚙️', 'Settings', 'UPI, due date, late fee, electricity rate']]
      .filter(Boolean).map((x) => { const f = { notices: 'notices', polls: 'polls', bookings: 'bookings', board: 'board', helpers: 'helpers', parking: 'parking', sos: 'sos', visitors: 'visitors', vacancies: 'vacancies' }[x[0]];
        return f && !(STATE.tenant_features || []).includes(f) ? [x[0], x[1], x[2], x[3] + ' · 🔒 hidden from tenants'] : x; }).map(([h, ic, t, s]) => `<li class="tap" onclick="go('${h}')"><div class="avatar">${ic}</div><div class="main"><div class="t">${t}</div><div class="s">${s}</div></div><span class="muted">›</span></li>`).join('')}</ul></div>
    ${isOwner() ? `<div class="card"><h2>Export & backup</h2><div class="actions">
      <a class="btn small" href="/api/export/payments">Payments CSV</a><a class="btn small" href="/api/export/bills">Bills CSV</a><a class="btn small" href="/api/export/expenses">Expenses CSV</a><a class="btn small" href="/api/export/tenants">Tenants CSV</a>
      <a class="btn small" href="/api/backup">Download full backup</a></div><p class="hint">The backup file (.zip) has all data and repair photos. For automatic backups use Google Drive backup.</p></div>` : ''}
    ${appUpdateCard()}<div class="card"><div class="actions"><button class="btn" id="pw">Change password</button><button class="btn danger" id="lo">Log out</button></div></div>`);
  $('#pw').onclick = changePassword; $('#lo').onclick = logout; bindAppUpdate();
}
function changePassword() {
  formModal({ title: 'Change password / PIN', fields: [{ name: 'old', label: 'Current', type: 'password', req: true }, { name: 'new', label: 'New', type: 'password', req: true }],
    onSubmit: async (d) => { await api('/api/password', { body: d }); closeModal(); toast('Changed'); } });
}
async function logout() { try { const t = window.KirayaApp?.pushToken?.(); if (t) await api('/api/push/unregister', { body: { token: t } }); localStorage.removeItem('kiraya_push'); } catch { /* ignore */ } await api('/api/logout', { method: 'POST' }); clearSaved(); STATE.user = null; go(''); }

async function propertiesPage() {
  setTop('Buildings & units', { back: 'more' });
  const [props, owners] = await Promise.all([api('/api/properties'), api('/api/landlords').catch(() => [])]);
  const canCombine = (p) => p.units.filter((u) => !u.merged_into && !u.combined && !u.tenant_id).length >= 2;
  view(`${props.map((p) => `<div class="card"><h2>${esc(p.name)} <span><button class="btn small" data-ep="${p.id}">Edit</button>${isOwner() && canCombine(p) ? ` <button class="btn small" data-cmb="${p.id}">🔗 Combine</button>` : ''} <button class="btn small primary" data-au="${p.id}">+ Unit</button></span></h2>
    ${p.address ? `<div class="hint" style="margin:-6px 0 8px">${esc(p.address)}</div>` : ''}<ul class="list">${p.units.filter((u) => !u.merged_into).map((u) => `<li style="flex-wrap:wrap"><div class="main"><div class="t" style="white-space:normal">${u.combined ? '🔗 ' : ''}${esc(u.name)}</div>
    ${u.combined ? `<div class="s" style="white-space:normal">Combined unit, made of: ${u.parts.map((x) => esc(x.name)).join(' + ')}${u.size_sqft ? ` · ${u.size_sqft} sq ft` : ''}</div>` : ''}
    <div class="s">Rent ${rs(u.rent)} · Deposit ${rs(u.deposit)} · ${u.tenant_name ? esc(u.tenant_name) + (u.leaving_on ? ` <span class="pill due">leaving ${niceDate(u.leaving_on)}</span>` : '') : '<span class="green">Vacant</span>'} · 🔑 ${u.landlord_name ? esc(u.landlord_name) : 'You'}</div></div><a class="btn small" href="#furniture/${u.id}">🪑</a><button class="btn small" data-eu="${u.id}">Edit</button>${u.combined && !u.tenant_id && isOwner() ? `<button class="btn small" data-split="${u.id}">Split</button>` : ''}</li>`).join('') || '<li class="muted">No units yet</li>'}</ul></div>`).join('') ||
    '<div class="empty">Add your first building — a house, PG, market or complex.</div>'}<button class="btn primary fab" id="ap">+ Building</button>`);
  const findU = (id) => { for (const p of props) for (const u of p.units) if (u.id === id) return u; };
  $$('[data-cmb]').forEach((b) => (b.onclick = () => {
    const p = props.find((x) => x.id === Number(b.dataset.cmb));
    const free = p.units.filter((u) => !u.merged_into && !u.combined && !u.tenant_id);
    const s = openModal(`<h3>Combine units in ${esc(p.name)}</h3><p class="hint" style="margin-top:-4px">Join neighbouring units to rent them as one — one tenant, one rent, one bill, one agreement. Their furniture and photos move to the combined unit. You can split it back whenever nobody rents it.</p>
      <form id="cf"><fieldset><legend>Units to join (vacant only)</legend>${free.map((u) => `<label class="check" style="padding:6px 0"><input type="checkbox" name="u${u.id}" data-r="${u.rent}" data-d="${u.deposit}" data-n="${esc(u.name)}" data-o="${u.landlord_id || 0}"> ${esc(u.name)} <span class="muted">· ${rs(u.rent)}${u.landlord_name ? ' · 🔑 ' + esc(u.landlord_name) : ''}</span></label>`).join('')}</fieldset>
      <div class="f"><label>Name of the combined unit</label><input name="name" placeholder="e.g. Shop 1 + Shop 2"></div>
      <div class="grid2"><div class="f"><label>Rent ₹</label><input name="rent" type="number" inputmode="decimal"></div><div class="f"><label>Deposit ₹</label><input name="deposit" type="number" inputmode="decimal"></div></div>
      <div class="hint" id="cfh">Tick two or more units. Rent and deposit start as their total; change them if you like.</div>
      <div class="actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" style="flex:1">Combine</button></div></form>`);
    const f = $('#cf', s); let touched = { name: false, rent: false, deposit: false };
    ['name', 'rent', 'deposit'].forEach((k) => f[k].addEventListener('input', () => { touched[k] = true; }));
    const upd = () => {
      const on = free.filter((u) => f['u' + u.id].checked);
      if (!touched.name) f.name.value = on.map((u) => u.name).join(' + ');
      if (!touched.rent) f.rent.value = on.reduce((a, u) => a + (u.rent || 0), 0) || '';
      if (!touched.deposit) f.deposit.value = on.reduce((a, u) => a + (u.deposit || 0), 0) || '';
      const owners = new Set(on.map((u) => u.landlord_id || 0));
      $('#cfh', s).innerHTML = owners.size > 1 ? '<span class="red">These units have different unit owners, so they can\'t be combined.</span>' : 'Tick two or more units. Rent and deposit start as their total; change them if you like.';
    };
    free.forEach((u) => (f['u' + u.id].onchange = upd));
    f.onsubmit = async (e) => {
      e.preventDefault();
      const unit_ids = free.filter((u) => f['u' + u.id].checked).map((u) => u.id);
      try { const r = await api('/api/units/combine', { body: { unit_ids, name: f.name.value, rent: f.rent.value, deposit: f.deposit.value } }); closeModal(); toast(`${r.name} is ready to rent`); route(); } catch (err) { fail(err); }
    };
  }));
  $$('[data-split]').forEach((b) => (b.onclick = async () => { const u = findU(Number(b.dataset.split));
    if (await confirmBox(`Split ${u.name} back into ${u.parts.map((x) => x.name).join(', ')}? Their furniture and photos go back to each unit.`, 'Split')) { await api(`/api/units/${u.id}/split`, { method: 'POST' }).catch(fail); toast('Split'); route(); } }));
  $('#ap').onclick = () => formModal({ title: 'Add building', fields: [{ name: 'name', label: 'Name', req: true, ph: 'e.g. Main Road Shops' }, { name: 'address', label: 'Address', type: 'textarea' }],
    onSubmit: async (d) => { await api('/api/properties', { body: d }); closeModal(); route(); } });
  $$('[data-ep]').forEach((b) => (b.onclick = () => { const p = props.find((x) => x.id === Number(b.dataset.ep));
    const s = formModal({ title: 'Edit building', values: p, fields: [{ name: 'name', label: 'Name', req: true }, { name: 'address', label: 'Address', type: 'textarea' }],
      extra: '<button type="button" class="btn danger small" id="dp">Delete building</button>',
      onSubmit: async (d) => { await api('/api/properties/' + p.id, { method: 'PUT', body: d }); closeModal(); route(); } });
    $('#dp', s).onclick = async () => { closeModal(); if (await confirmBox(`Delete ${p.name} and its units?`, 'Delete')) { await api('/api/properties/' + p.id, { method: 'DELETE' }).catch(fail); route(); } }; }));
  const unitFields = [{ name: 'name', label: 'Unit name', req: true, ph: 'e.g. Room 3, Flat 2B, Shop 4' }, { name: 'rent', label: 'Usual rent ₹', type: 'number' }, { name: 'deposit', label: 'Usual deposit ₹', type: 'number' }, { name: 'notes', label: 'Notes', ph: 'e.g. 2BHK, 1st floor' },
    { name: 'landlord_id', label: 'Owned by', type: 'select', options: [['', 'Me (main owner)'], ...owners.map((o) => [o.id, o.name])], hint: 'Rent from this unit goes to its owner. Add owners in More → Unit owners.' }];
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
      <div class="s">${niceDate(e.date)}${e.created_by && e.created_by !== 'Owner' ? ' · by ' + esc(e.created_by) : ''}${e.pname ? ' · ' + esc(e.pname) : ''}${e.unit_label ? ' · ' + esc(e.unit_label) : ''}${e.note ? ' · ' + esc(e.note) : ''}${e.ticket_id ? ` · <a href="#ticket/${e.ticket_id}">repair</a>` : ''}</div></div>
      ${isOwner() ? `<button class="btn small danger" data-del="${e.id}">✕</button>` : ''}</li>`).join('') || '<li class="empty">No expenses this month</li>'}</ul></div>${can('expenses') ? '<button class="btn primary fab" id="add">+ Expense</button>' : ''}`);
  $('#em').onchange = (e) => { EXP_MONTH = e.target.value || thisMonth(); route(); };
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this expense?', 'Delete')) { await api('/api/expenses/' + b.dataset.del, { method: 'DELETE' }); route(); } }));
  if ($('#add')) $('#add').onclick = () => formModal({ title: 'Add expense', values: { date: todayStr(), category: 'Repair' },
    fields: [{ name: 'amount', label: 'Amount ₹', type: 'number', req: true }, { name: 'category', label: 'Category', type: 'select', options: EXPENSE_CATS.map((c) => [c, c]) },
      isLandlord() ? { name: 'unit_id', label: 'For unit', type: 'select', options: props.flatMap((p) => p.units.map((u) => [u.id, `${p.name} – ${u.name}`])) }
        : { name: 'property_id', label: 'Building', type: 'select', options: [['', '— All / general —'], ...props.map((p) => [p.id, p.name])] }, { name: 'date', label: 'Date', type: 'date' }, { name: 'note', label: 'Note', ph: 'Paid to, what for' }],
    onSubmit: async (d) => { await api('/api/expenses', { body: d }); closeModal(); route(); } });
}

let REP_YEAR = todayStr().slice(0, 4); let REP_OWNER = '';
async function reportsPage() {
  setTop('Reports', { back: 'more' });
  const owners = isOwner() ? await api('/api/landlords').catch(() => []) : [];
  const r = await api('/api/reports?year=' + REP_YEAR + (REP_OWNER ? '&landlord=' + REP_OWNER : ''));
  const sum = (k) => r.months.reduce((a, m) => a + m[k], 0);
  const yrs = []; for (let y = Number(todayStr().slice(0, 4)); y >= Number(todayStr().slice(0, 4)) - 5; y--) yrs.push(y);
  view(`<div class="row" style="margin-bottom:12px"><select id="yr" style="flex:1">${yrs.map((y) => `<option ${String(y) === REP_YEAR ? 'selected' : ''}>${y}</option>`).join('')}</select>
    ${owners.length ? `<select id="ro" style="flex:1"><option value="">All units</option><option value="main" ${REP_OWNER === 'main' ? 'selected' : ''}>My units only</option>${owners.map((o) => `<option value="${o.id}" ${String(REP_OWNER) === String(o.id) ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>` : ''}</div>
    <div class="stats"><div class="stat"><div class="k">Collected</div><div class="v green">${rs(sum('collected'))}</div></div><div class="stat"><div class="k">Spent</div><div class="v">${rs(sum('expenses'))}</div></div>
      <div class="stat hero"><div class="k">Net income ${r.year}</div><div class="v">${rs(sum('collected') - sum('expenses'))}</div></div></div>
    <div class="card"><h2>Month by month</h2><table class="tbl"><tr><th>Month</th><th>Billed</th><th>Collected</th><th>Spent</th><th>Net</th></tr>
      ${r.months.filter((m) => m.billed || m.collected || m.expenses).map((m) => `<tr><td>${monthName(m.period)}</td><td>${rs(m.billed)}</td><td>${rs(m.collected)}</td><td>${rs(m.expenses)}</td><td class="${m.collected - m.expenses < 0 ? 'red' : ''}">${rs(m.collected - m.expenses)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No data</td></tr>'}</table></div>
    ${r.byOwner?.length > 1 ? `<div class="card"><h2>Collected by unit owner</h2><table class="tbl">${r.byOwner.map((p) => `<tr><td>${esc(p.name)}</td><td>${rs(p.collected)}</td></tr>`).join('')}</table></div>` : ''}
    ${r.byProperty.length ? `<div class="card"><h2>Collected by building</h2><table class="tbl">${r.byProperty.map((p) => `<tr><td>${esc(p.name)}</td><td>${rs(p.collected)}</td></tr>`).join('')}</table></div>` : ''}
    ${r.byCategory.length ? `<div class="card"><h2>Spending by category</h2><table class="tbl">${r.byCategory.map((c) => `<tr><td>${esc(c.category)}</td><td>${rs(c.total)}</td></tr>`).join('')}</table></div>` : ''}`);
  $('#yr').onchange = (e) => { REP_YEAR = e.target.value; route(); };
  $('#ro') && ($('#ro').onchange = (e) => { REP_OWNER = e.target.value; route(); });
}

async function remindersPage() {
  setTop('Send reminders', { back: 'more' });
  const list = await api('/api/reminders');
  view(`<button class="btn primary block" id="pushall" style="margin-bottom:10px">🔔 Send app notification to all ${list.length} with dues</button><p class="hint" style="margin-top:0">Or one by one: each button opens WhatsApp or SMS on your phone with the message ready — just press send. The message has the amount and your UPI ID.</p>
    <div class="card" style="padding:4px 14px"><ul class="list">${list.map((r) => `<li><div class="main"><div class="t">${esc(r.name)}</div><div class="s">Due ${rs(r.balance)}</div></div>
      <a class="btn small wa" target="_blank" href="${esc(r.whatsapp)}" data-sent>WhatsApp</a><a class="btn small" href="${esc(r.sms)}" data-sent>SMS</a></li>`).join('') || '<li class="empty">Nobody has dues 🎉</li>'}</ul></div>
    ${list[0] ? `<div class="card"><h2>Message preview</h2><pre style="white-space:pre-wrap;font:inherit;font-size:14px;margin:0">${esc(list[0].text)}</pre></div>` : ''}`);
  $$('[data-sent]').forEach((a) => a.addEventListener('click', () => { a.closest('li').style.opacity = 0.45; }));
  $('#pushall').onclick = async () => { try { const r = await api('/api/reminders/push', { method: 'POST' }); toast(r.configured ? `Sent to ${r.sent} tenants (those with the Android app)` : 'Set up push notifications first (More → Push notifications)', !r.configured); } catch (e) { fail(e); } };
}

async function settingsPage() {
  setTop('Settings', { back: 'more' });
  const s = await api('/api/settings');
  for (const [f] of TENANT_FEATURE_LIST) s['tf_' + f] = (s.tenant_features || '').split(',').includes(f);
  view(`<div class="card"><form id="stf">${[
    { legend: 'Business', fields: [{ name: 'business_name', label: 'Business / building name' }, { name: 'owner_name', label: 'Owner name (on bills)' }, { name: 'owner_phone', label: 'Owner phone (on bills)', type: 'tel' }] },
    { legend: 'UPI — where tenants pay', fields: [{ name: 'upi_id', label: 'UPI ID', ph: 'name@okhdfcbank', hint: 'Shown as a QR on every bill and in the tenant app' }, { name: 'upi_name', label: 'Name on UPI account' }] },
    { legend: 'Monthly bills', cols: true, fields: [
      { name: 'rent_in_advance', label: 'When is rent due?', type: 'select', full: true, options: [['1', 'In advance (Dec rent due in Nov)'], ['0', 'In the month (Dec rent due in Dec)']] },
      { name: 'default_due_day', label: 'Default due day', type: 'number', step: 1, hint: 'With advance rent: day of the month before' }, { name: 'elec_rate', label: 'Electricity ₹ per unit', type: 'number' },
      { name: 'auto_generate', label: 'Make bills automatically', type: 'select', options: [['1', 'Yes'], ['0', 'No, I will tap “Make bills”']] },
      { name: 'bill_lead_days', label: 'Make bill this many days before due', type: 'number', step: 1 }] },
    { legend: 'Late fee', cols: true, fields: [
      { name: 'late_fee_type', label: 'Type', type: 'select', options: [['none', 'No late fee'], ['flat', 'Fixed amount once'], ['percent', '% of rent once'], ['per_day', 'Amount per day late']], full: true },
      { name: 'late_fee_amount', label: 'Amount (₹ or %)', type: 'number' }, { name: 'grace_days', label: 'Grace days after due', type: 'number', step: 1 },
      { name: 'late_fee_cap', label: 'Maximum late fee ₹ (0 = no limit)', type: 'number', full: true }] },
    { legend: 'Show to tenants', fields: [...TENANT_FEATURE_LIST.map(([f, l, h]) => ({ name: 'tf_' + f, label: l, type: 'checkbox', hint: h }))] },
    { legend: 'Gate & visitors', fields: [{ name: 'visitor_approval', label: 'Tenant must OK before the guard lets in…', type: 'select', options: [['guests', 'Guests, service & others (deliveries and cabs go straight in)'], ['all', 'Everyone, including deliveries and cabs'], ['none', 'Nobody — guard decides']] }] },
    { legend: 'Property website', fields: [{ name: 'website', label: 'Public website of your vacant places', type: 'select', options: [['0', 'Off'], ['1', 'On — anyone with the link (and Google) can see it']] },
      { name: 'website_tagline', label: 'Short line under your name', ph: 'e.g. Rooms, flats & shops in Ajeetgarh' }, { name: 'website_about', label: 'About (shown at the top)', type: 'textarea' },
      { name: 'website_facilities', label: 'Building facilities', ph: 'e.g. 24h water, power backup, CCTV, parking, lift' }, { name: 'website_phone', label: 'Phone shown on the website', type: 'tel', hint: 'Blank = owner phone' },
      { name: 'website_map', label: 'Google Maps link (optional)' }, { name: 'token_amount', label: 'Token to reserve ₹ (0 = no reserve button)', type: 'number' }, { name: 'reserve_days', label: 'Hold a reserved place for (days)', type: 'number', step: 1 }] },
    { legend: 'New tenant check-in', fields: [{ name: 'checkin', label: 'Ask new tenants to check in themselves in the app', type: 'select', options: [['1', 'Yes'], ['0', 'No']] },
      { name: 'house_rules', label: 'House rules (tenants accept these at check-in)', type: 'textarea', ph: 'e.g.\nGate closes at 11 pm.\nNo loud music after 10 pm.\nVisitors must sign in at the gate.\nKeep the stairs and parking clear.' }] },
    { legend: 'Notice to leave', cols: true, fields: [{ name: 'notice_days', label: 'Notice period (days)', type: 'number', step: 1 }, { name: 'tenant_notice', label: 'Tenants can give notice in their app', type: 'select', options: [['1', 'Yes'], ['0', 'No']] }] },
    { legend: 'Rent agreements', cols: true, fields: [{ name: 'agreement_law', label: 'State law', type: 'select', full: true, options: [['rajasthan', 'Rajasthan (Rent Control Act 2001)'], ['mta', 'State with Model Tenancy Act'], ['general', 'Other state (general)']] }, { name: 'agreement_city', label: 'City / town (place of signing, courts)', full: true }] },
    { legend: 'Email — forgotten PIN / password', fields: [{ name: 'owner_email', label: 'Your email (owner)', type: 'email', hint: 'Your password reset code comes here' },
      { name: 'smtp_user', label: 'Send emails from (Gmail address)', type: 'email', ph: 'yourname@gmail.com' },
      { name: 'smtp_pass', label: 'Gmail app password', type: 'password', ph: s.smtp_pass_set ? 'Saved — leave blank to keep' : '16 letters from Google', hint: 'Not your normal Gmail password. Turn on 2-Step Verification in your Google account, then open myaccount.google.com/apppasswords, make one named Kiraya and paste it here.' },
      { name: 'smtp_host', label: 'SMTP server (Gmail: smtp.gmail.com)' }, { name: 'smtp_port', label: 'SMTP port (Gmail: 465)', type: 'number', step: 1 }] },
    { legend: 'App & receipts', fields: [{ name: 'app_link', label: 'Kiraya Android app download link', hint: 'Sent to new tenants with their PIN' }, { name: 'receipt_footer', label: 'Footer on bills & receipts' }] },
  ].map((f) => fieldHtml(f, s)).join('')}<button class="btn primary block">Save settings</button></form></div>`);
  const wsf = $$('#stf fieldset').find((f) => f.querySelector('legend')?.textContent === 'Property website');
  wsf?.querySelector('legend').insertAdjacentHTML('afterend', `<p class="hint" style="margin-top:0">Shows units marked “Show in listings” (More → Vacant units & photos) that are vacant or whose tenant is leaving, with photos, rent and facilities. Visitors can enquire, book a visit, or pay a token by UPI to reserve; you get them in More → Enquiries. <b>Note:</b> the website link shows your server address to the public.</p>${s.website === '1' ? '<div class="actions" style="margin-top:0"><a class="btn small" href="/homes" target="_blank">Open website</a><button type="button" class="btn small" id="wsshare">Share link</button></div>' : ''}`);
  $('#wsshare') && ($('#wsshare').onclick = () => share(`${STATE.business || 'Our'} places for rent: ${location.origin}/homes`));
  // Branding: logo + colour (above the other settings)
  $('#stf').insertAdjacentHTML('afterbegin', `<fieldset><legend>Your branding</legend><p class="hint" style="margin-top:0">Your logo and colour on the app, bills, receipts, To-let brochures and the property website.</p>
    <div style="display:flex;gap:12px;align-items:center"><img id="lgprev" src="${s.logo ? '/brand/logo?v=' + encodeURIComponent(s.logo) : '/icon.svg'}" alt="" style="width:64px;height:64px;object-fit:contain;border:1px solid var(--line);border-radius:12px;background:#fff">
      <div class="actions" style="margin:0;flex-wrap:wrap"><label class="btn small" style="cursor:pointer">Upload logo<input type="file" accept="image/png,image/jpeg" id="lgfile" hidden></label>${s.logo ? '<button type="button" class="btn small" id="lgdel">Remove</button>' : ''}</div></div>
    <div class="f" style="margin-top:12px"><label>Colour</label><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${['#0f5c4d', '#1f5fa8', '#7b2d8e', '#b3261e', '#c25e00', '#8a6d00', '#2f3e46', '#d81b60'].map((c) => `<button type="button" data-col="${c}" title="${c}" style="width:34px;height:34px;border-radius:50%;border:3px solid ${c === (s.brand_color || '#0f5c4d') ? 'var(--ink)' : 'transparent'};background:${c};cursor:pointer"></button>`).join('')}
      <input type="color" name="brand_color" value="${esc(s.brand_color || '#0f5c4d')}" style="width:44px;height:36px;padding:0;border:0;background:none"></div><div class="hint">Use a darker colour: white text sits on it.</div></div></fieldset>`);
  const colIn = $('#stf [name=brand_color]');
  $$('[data-col]').forEach((b) => (b.onclick = () => { colIn.value = b.dataset.col; colIn.dispatchEvent(new Event('input')); }));
  colIn.oninput = () => { applyBrand(colIn.value, s.logo); $$('[data-col]').forEach((b) => (b.style.borderColor = b.dataset.col === colIn.value ? 'var(--ink)' : 'transparent')); };
  $('#lgfile').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const r = await api('/api/settings/logo', { body: { logo: await imageToDataUrl(f, 512, 'image/png') } }); s.logo = r.logo; STATE.logo = r.logo; $('#lgprev').src = '/brand/logo?v=' + r.logo; applyBrand(colIn.value, r.logo); toast('Logo saved'); } catch (err) { fail(err); } };
  $('#lgdel') && ($('#lgdel').onclick = async () => { await api('/api/settings/logo', { method: 'DELETE' }); s.logo = ''; STATE.logo = ''; $('#lgprev').src = '/icon.svg'; applyBrand(colIn.value, ''); $('#lgdel').remove(); toast('Logo removed'); });
  const emf = $$('#stf fieldset').find((f) => f.querySelector('legend')?.textContent === 'Email — forgotten PIN / password');
  emf?.querySelector('legend').insertAdjacentHTML('afterend', `<p class="hint" style="margin-top:0">Lets you, your staff, unit owners and tenants reset a forgotten PIN / password with a code sent to the email in their profile. Status: <b>${s.smtp_user && s.smtp_pass_set ? 'set up' : 'not set up'}</b></p>`);
  emf?.insertAdjacentHTML('beforeend', '<button type="button" class="btn small" id="mtest">Save & send test email</button>');
  $('#mtest') && ($('#mtest').onclick = async () => { if (!(await saveAll(true))) return; toast('Sending…'); try { const r = await api('/api/email/test', { body: {} }); toast('Test email sent to ' + r.to); } catch (err) { fail(err); } });
  const tfs = $$('#stf fieldset').find((f) => f.querySelector('legend')?.textContent === 'Show to tenants');
  tfs?.querySelector('legend').insertAdjacentHTML('afterend', '<p class="hint" style="margin-top:0">Ticked = tenants see it in their app. Not ticked = only you and your staff can use it, and tenants get no notifications for it. Rent, bills, payments, deposit, repairs and their profile are always shown.</p>');
  const saveAll = async (quiet) => { try { const body = readForm($('#stf'));
      body.tenant_features = TENANT_FEATURE_LIST.map(([f]) => f).filter((f) => body['tf_' + f]).join(',');
      for (const k of Object.keys(body)) if (k.startsWith('tf_')) delete body[k];
      const r = await api('/api/settings', { method: 'PUT', body }); STATE.business = r.business_name; STATE.advance = r.rent_in_advance !== '0'; STATE.dueDay = Number(r.default_due_day) || 25; STATE.tenant_features = (r.tenant_features || '').split(',').filter(Boolean); if (!quiet) toast('Settings saved'); if (r.smtp_pass_set) { const pw = $('#stf [name=smtp_pass]'); pw.value = ''; pw.placeholder = 'Saved — leave blank to keep'; } return true; } catch (err) { fail(err); return false; } };
  $('#stf').onsubmit = (e) => { e.preventDefault(); saveAll(); };
}

// ---------- unit owners (main owner only) ----------
async function landlordsPage() {
  setTop('Unit owners', { back: 'more' });
  const [list, props] = await Promise.all([api('/api/landlords'), api('/api/properties')]);
  view(`<p class="hint" style="margin-top:0">If some flats or shops in the building belong to other people, add them here. Each gets their own login and sees only their units, and their tenants pay rent to their UPI ID. Gate, staff, settings and building features stay with you.</p>
    ${list.map((l) => `<div class="card"><h2>${esc(l.name)} ${l.has_login ? '<span class="pill paid">login</span>' : ''}</h2>
      <dl class="kv"><dt>Mobile</dt><dd>${esc(l.phone) || '—'}</dd><dt>UPI</dt><dd>${esc(l.upi_id) || '<span class="red">not set — tenants see your UPI</span>'}</dd>
      <dt>Units</dt><dd>${l.unit_labels.map(esc).join('<br>') || '—'}</dd><dt>Tenants</dt><dd>${l.tenant_count}</dd><dt>Dues to collect</dt><dd>${rs(l.outstanding)}</dd></dl>
      <div class="actions"><button class="btn small" data-le="${l.id}">Edit</button><button class="btn small" data-lp="${l.id}">${l.has_login ? 'New PIN' : 'Give login'}</button>${l.has_login ? `<button class="btn small" data-lnl="${l.id}">Remove login</button>` : ''}<button class="btn small danger" data-ld="${l.id}">Remove</button></div></div>`).join('') || '<div class="empty">No other unit owners. All units are yours.</div>'}
    <button class="btn primary fab" id="addl">+ Unit owner</button>`);
  const form = (l) => {
    const mine = new Set((l?.units || []).map((u) => u.id));
    formModal({ title: l ? `Edit ${l.name}` : 'Add unit owner', values: { ...(l || {}), ...Object.fromEntries(props.flatMap((p) => p.units.map((u) => ['u' + u.id, mine.has(u.id)]))) },
      fields: [{ legend: 'Owner', cols: true, fields: [{ name: 'name', label: 'Name', req: true, full: true }, { name: 'phone', label: 'Mobile (login)', type: 'tel' }, { name: 'email', label: 'Email', type: 'email' }] },
        { legend: 'Rent is paid to', cols: true, fields: [{ name: 'upi_id', label: 'UPI ID', ph: 'name@okaxis' }, { name: 'upi_name', label: 'Name on UPI' }] },
        { legend: 'Owns these units', fields: props.flatMap((p) => p.units.map((u) => ({ name: 'u' + u.id, label: `${p.name} – ${u.name}${u.landlord_name && !mine.has(u.id) ? ` (now ${u.landlord_name})` : ''}${u.tenant_name ? ' · ' + u.tenant_name : ''}`, type: 'checkbox' }))) },
        { name: 'address', label: 'Address', type: 'textarea' }, { name: 'notes', label: 'Notes', type: 'textarea' }],
      onSubmit: async (d) => { d.unit_ids = props.flatMap((p) => p.units.map((u) => u.id)).filter((id) => d['u' + id]);
        await api('/api/landlords' + (l ? '/' + l.id : ''), { method: l ? 'PUT' : 'POST', body: d }); closeModal(); toast('Saved'); route(); } });
  };
  $('#addl').onclick = () => form(null);
  $$('[data-le]').forEach((b) => (b.onclick = () => form(list.find((x) => String(x.id) === b.dataset.le))));
  $$('[data-lp]').forEach((b) => (b.onclick = async () => { const l = list.find((x) => String(x.id) === b.dataset.lp); try { const r = await api(`/api/landlords/${l.id}/pin`, { method: 'POST' }); showLogin(l.name, l.phone, r.pin, 'landlord', () => route()); } catch (e) { fail(e); } }));
  $$('[data-lnl]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Remove this owner\'s login?', 'Remove login')) { await api(`/api/landlords/${b.dataset.lnl}/login`, { method: 'DELETE' }); route(); } }));
  $$('[data-ld]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Remove this unit owner? Their units become yours again. Tenants, bills and payments are kept.', 'Remove')) { await api('/api/landlords/' + b.dataset.ld, { method: 'DELETE' }); route(); } }));
}

// ---------- staff & salaries ----------
let STAFF_ALL = false;
async function staffPage() {
  setTop('Staff & salaries', { back: 'more', actions: isOwner() ? `<button id="sall">${STAFF_ALL ? 'Current only' : 'Show past'}</button>` : '' });
  const list = await api('/api/staff' + (STAFF_ALL ? '?all=1' : ''));
  const due = list.filter((x) => x.active).reduce((a, x) => a + Math.max(0, x.salary - x.paid_this_month), 0);
  const total = list.filter((x) => x.active).reduce((a, x) => a + x.salary, 0);
  view(`<div class="stats"><div class="stat"><div class="k">Monthly salaries</div><div class="v">${rs(total)}</div></div><div class="stat"><div class="k">Still to pay · ${monthName(thisMonth())}</div><div class="v ${due > 0 ? 'red' : 'green'}">${rs(due)}</div></div></div>
    <div class="card" style="padding:4px 14px"><ul class="list">${list.map((x) => {
      const st = !x.salary ? '' : x.paid_this_month >= x.salary ? 'paid' : x.paid_this_month > 0 ? 'partial' : 'due';
      return `<li class="tap" onclick="go('member/${x.id}')">${avatar(x.name, x.photo, x.verify_status === 'verified')}<div class="main"><div class="t">${esc(x.name)} ${x.active ? '' : pill('left')}${x.has_login ? ' <span class="pill">login</span>' : ''}</div>
      <div class="s">${esc(x.job)}${x.pname ? ' · ' + esc(x.pname) : ''} · ${rs(x.salary)}/month</div></div>${x.active && st ? pill(st) : ''}</li>`; }).join('') ||
      '<li class="empty">Add your guards, sweepers, manager and other staff to track their salaries. Give a login to anyone who should use the app.</li>'}</ul></div>
    ${isOwner() ? '<button class="btn primary fab" id="adds">+ Add staff</button>' : ''}`);
  $('#sall') && ($('#sall').onclick = () => { STAFF_ALL = !STAFF_ALL; route(); });
  $('#adds') && ($('#adds').onclick = () => staffForm());
}
async function staffForm(x) {
  const props = await api('/api/properties');
  const perms = (x?.perms || '').split(',');
  const v = x ? { ...x } : { job: 'Guard', pay_day: 1, joined: todayStr() };
  for (const [p] of PERM_INFO) v['perm_' + p] = perms.includes(p);
  formModal({
    title: x ? `Edit ${x.name}` : 'Add staff', submit: x ? 'Save' : 'Add', values: v,
    fields: [
      { legend: 'Person', cols: true, fields: [{ name: 'name', label: 'Full name', req: true, full: true }, { name: 'phone', label: 'Mobile', type: 'tel', hint: 'Needed for an app login' },
        { name: 'job', label: 'Work', type: 'select', options: JOBS.map((j) => [j, j]) }, { name: 'property_id', label: 'Building', type: 'select', options: [['', '— All —'], ...props.map((p) => [p.id, p.name])] },
        { name: 'joined', label: 'Joined on', type: 'date' }] },
      { legend: 'Salary', cols: true, fields: [{ name: 'salary', label: 'Monthly salary ₹', type: 'number' }, { name: 'pay_day', label: 'Paid on day', type: 'number', step: 1 }] },
      { legend: 'If they get an app login, they can…', fields: PERM_INFO.map(([p, l]) => ({ name: 'perm_' + p, label: l, type: 'checkbox' })) },
      { name: 'notes', label: 'Notes', type: 'textarea', ph: 'Address, ID, shift timings…' },
    ],
    onSubmit: async (d) => {
      d.perms = PERM_INFO.map(([p]) => p).filter((p) => d['perm_' + p]);
      if (x) { await api('/api/staff/' + x.id, { method: 'PUT', body: d }); closeModal(); toast('Saved'); route(); }
      else { const r = await api('/api/staff', { body: d }); closeModal(); toast('Staff added'); go('member/' + r.id); }
    },
  });
}
async function memberPage(id) {
  const x = await api('/api/staff/' + id);
  setTop(x.name, { back: 'staff' });
  const perms = (x.perms || '').split(',').filter(Boolean);
  const left = Math.max(0, x.salary - x.paid_this_month);
  view(`<div class="stats"><div class="stat hero"><div class="k">${esc(x.job)} · salary ${monthName(x.period)}</div><div class="v">${x.salary ? (left > 0 ? rs(left) + ' to pay' : 'Paid ✓') : 'No fixed salary'}</div>
      <div class="k">${rs(x.paid_this_month)} paid of ${rs(x.salary)}</div></div></div>
    <div class="actions" style="margin:-2px 0 14px">${x.active ? '<button class="btn primary" id="paysal">Pay salary</button>' : ''}${x.phone ? `<a class="btn" href="tel:+91${esc(x.phone)}">Call</a><a class="btn wa" target="_blank" href="https://wa.me/91${esc(x.phone)}">WhatsApp</a>` : ''}</div>
    <div class="card"><dl class="kv"><dt>Mobile</dt><dd>${esc(x.phone) || '—'}</dd><dt>Work</dt><dd>${esc(x.job)}</dd><dt>Building</dt><dd>${esc(x.pname || 'All')}</dd>
      <dt>Salary</dt><dd>${rs(x.salary)} / month, paid on ${x.pay_day}</dd><dt>Joined</dt><dd>${niceDate(x.joined) || '—'}</dd>${x.left_on ? `<dt>Left</dt><dd>${niceDate(x.left_on)}</dd>` : ''}
      ${isOwner() ? `<dt>App login</dt><dd>${x.has_login ? 'Yes' : 'No'}</dd><dt>Can do</dt><dd>${perms.length ? perms.map((p) => esc(p)).join(', ') : 'Nothing'}</dd>` : ''}${x.notes ? `<dt>Notes</dt><dd>${esc(x.notes)}</dd>` : ''}</dl>
      ${isOwner() ? `<div class="actions"><button class="btn" id="eds">Edit</button>${x.active ? `<button class="btn" id="pin">${x.has_login ? 'New login PIN' : 'Give app login'}</button>${x.has_login ? '<button class="btn" id="nolog">Remove login</button>' : ''}<button class="btn danger" id="leave">Left the job</button>` : '<button class="btn" id="rejoin">Rejoined</button>'}</div>` : ''}</div>
    <div id="pfbox" class="loading">Loading profile…</div>
    <div class="card"><h2>Salary paid</h2><ul class="list">${x.salaries.map((e) => `<li><div class="main"><div class="t">${rs(e.amount)} · ${monthName(e.period)}</div><div class="s">${niceDate(e.date)} · ${esc(e.note.split(' — ')[1] || '')}${e.created_by ? ' · by ' + esc(e.created_by) : ''}</div></div></li>`).join('') || '<li class="muted">Nothing paid yet</li>'}</ul></div>`);
  profileView('staff', x.id, $('#pfbox'), () => route());
  $('#paysal') && ($('#paysal').onclick = () => formModal({ title: `Pay ${x.name}`, submit: 'Save payment', values: { period: x.period, kind: 'salary', amount: left || x.salary, date: todayStr(), method: 'cash' },
    fields: [{ name: 'period', label: 'For month', type: 'month' }, { name: 'kind', label: 'Type', type: 'select', options: [['salary', 'Salary'], ['advance', 'Advance'], ['bonus', 'Bonus / extra']] },
      { name: 'amount', label: 'Amount ₹', type: 'number', req: true }, { name: 'date', label: 'Paid on', type: 'date' },
      { name: 'method', label: 'Mode', type: 'select', options: [['cash', 'Cash'], ['UPI', 'UPI'], ['bank', 'Bank transfer']] }, { name: 'note', label: 'Note (optional)' }],
    onSubmit: async (d) => { await api(`/api/staff/${x.id}/salary`, { body: d }); closeModal(); toast('Salary saved (also added to expenses)'); route(); } }));
  $('#eds') && ($('#eds').onclick = () => staffForm(x));
  $('#pin') && ($('#pin').onclick = async () => {
    if (!perms.length && !(await confirmBox('This person has no permissions ticked yet, so the app will show them nothing. Give a login anyway?', 'Yes'))) return;
    try { const r = await api(`/api/staff/${x.id}/pin`, { method: 'POST' }); showLogin(x.name, x.phone, r.pin, 'staff', () => route()); } catch (e) { fail(e); }
  });
  $('#nolog') && ($('#nolog').onclick = async () => { if (await confirmBox(`Remove ${x.name}'s app login?`, 'Remove')) { await api(`/api/staff/${x.id}/login`, { method: 'DELETE' }); route(); } });
  $('#leave') && ($('#leave').onclick = () => formModal({ title: `${x.name} left the job`, submit: 'Save', values: { left_on: todayStr() }, extra: '<p class="hint">Their app login is removed. Salary history is kept.</p>',
    fields: [{ name: 'left_on', label: 'Last day', type: 'date' }], onSubmit: async (d) => { await api(`/api/staff/${x.id}/leave`, { body: d }); closeModal(); go('staff'); } }));
  $('#rejoin') && ($('#rejoin').onclick = async () => { await api(`/api/staff/${x.id}/rejoin`, { method: 'POST' }); route(); });
}

// ---------- gate (guards) ----------
let GATE_POLL = null; let GATE_UNITS = null;
async function gateUnits() { if (!GATE_UNITS) GATE_UNITS = await api('/api/gate/units'); return GATE_UNITS; }
const unitOpts = (units) => [['', '— Choose flat / unit —'], ...units.map((u) => [u.id, `${u.pname} – ${u.name}${u.tenant ? ' · ' + u.tenant : ' · (vacant)'}`])];
function visitorRow(v, actions = '') {
  const [ic, kl] = VKIND[v.kind] || ['➕', v.kind];
  return `<li><div class="avatar-wrap"><div class="avatar">${v.photo ? `<img src="/uploads/${esc(v.photo)}" alt="" loading="lazy">` : ic}</div></div>
    <div class="main"><div class="t">${esc(v.name)}${v.company && v.company !== v.name ? ` · ${esc(v.company)}` : ''} ${vpill(v.status)}</div>
    <div class="s">${kl}${v.people > 1 ? ` ×${v.people}` : ''} → ${esc(v.unit_label || 'Building')}${v.vehicle_no ? ' · ' + esc(v.vehicle_no) : ''} · came ${hhmm(v.arrived_at)}${v.exit_at ? ' · out ' + hhmm(v.exit_at) : ''}${v.pass_id ? ' · 🎫 pass' : ''}${v.decided_by && v.status !== 'waiting' ? ' · ' + esc(v.decided_by) : ''}</div></div>${actions}</li>`;
}
async function gatePage() {
  setTop('Gate', { actions: '<button id="glog">Log</button>' });
  GATE_UNITS = null;
  view(`<div class="actions" id="gbtns" style="margin:0 0 12px"></div><div class="card"><h2>Pass or daily-help code</h2><form id="pcf" class="row"><input name="code" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="6-digit code" style="flex:1;font-size:22px;letter-spacing:6px;text-align:center"><button class="btn primary">Check</button></form></div>
    <div class="card"><h2>New entry</h2><div class="row" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${Object.entries(VKIND).map(([k, [ic, l]]) => `<button class="btn" data-k="${k}" style="flex-direction:column;min-height:72px"><span style="font-size:24px">${ic}</span>${l}</button>`).join('')}</div></div>
    <div id="glists"><div class="loading">Loading…</div></div>`);
  $('#glog').onclick = () => go('visitors');
  $$('[data-k]').forEach((b) => (b.onclick = () => walkinForm(b.dataset.k)));
  $('#pcf').onsubmit = async (e) => {
    e.preventDefault(); const code = e.target.code.value.trim(); if (code.length < 6) return toast('Enter the 6-digit code', true);
    try { const h = await api('/api/helpers/code', { body: { code } }); if (h) helperCard(h); else await passCheck(code); e.target.reset(); } catch (err) { fail(err); }
  };
  $('#gbtns').innerHTML = '<a class="btn" href="#helpers" style="flex:1">🧹 Daily help</a><button class="btn" id="vsearch" style="flex:1">🚗 Find vehicle</button>';
  $('#vsearch').onclick = vehicleSearch;
  const draw = async () => {
    if (location.hash !== '#gate') return clearInterval(GATE_POLL);
    const g = await api('/api/gate').catch(() => null); if (!g || !$('#glists')) return;
    DOTS.gate = g.waiting.length; setTabs(OWNER_TABS(DOTS), 'gate');
    $('#glists').innerHTML = `
      ${g.waiting.length ? `<div class="card" style="border-color:var(--amber)"><h2>Waiting for tenant's OK</h2><ul class="list">${g.waiting.map((v) => visitorRow(v, `<div style="display:flex;flex-direction:column;gap:4px"><button class="btn small primary" data-ga="${v.id}">Let in</button><button class="btn small" data-gd="${v.id}">Send back</button></div>`)).join('')}</ul><p class="hint">The tenant gets an Allow / Deny prompt in their app. If they OK it on the phone, tap Let in.</p></div>` : ''}
      ${g.at_gate.length ? `<div class="card"><h2>Kept at the gate</h2><ul class="list">${g.at_gate.map((v) => visitorRow(v, `<button class="btn small" data-gc="${v.id}">Collected</button>`)).join('')}</ul></div>` : ''}
      <div class="card"><h2>Inside now <small>${g.inside.length}</small></h2><ul class="list">${g.inside.map((v) => visitorRow(v, `<button class="btn small primary" data-gx="${v.id}">Exit</button>`)).join('') || '<li class="muted">Nobody inside</li>'}</ul></div>
      <div class="card"><h2>Today <small>${g.today.length} entries</small></h2><ul class="list">${g.today.filter((v) => ['left', 'denied', 'collected'].includes(v.status)).slice(0, 30).map((v) => visitorRow(v)).join('') || '<li class="muted">—</li>'}</ul></div>`;
    const actv = (sel, action, msg) => $$(sel).forEach((b) => (b.onclick = async () => { try { await api(`/api/visitors/${b.dataset[Object.keys(b.dataset)[0]]}/${action}`, { method: 'POST' }); if (msg) toast(msg); draw(); } catch (err) { fail(err); draw(); } }));
    actv('[data-ga]', 'allow', 'Let in'); actv('[data-gd]', 'deny', 'Sent back'); actv('[data-gx]', 'exit', 'Exit marked'); actv('[data-gc]', 'collected', 'Marked collected');
  };
  clearInterval(GATE_POLL); GATE_POLL = setInterval(draw, 6000); draw();
}
async function walkinForm(kind) {
  const units = await gateUnits();
  const [ic, kl] = VKIND[kind];
  const sheet = formModal({
    title: `${ic} ${kl} at the gate`, submit: 'Save entry', values: { kind, people: 1, company: kind === 'delivery' ? 'Swiggy' : '' },
    fields: [
      ...(kind === 'delivery' ? [{ name: 'company', label: 'From', type: 'select', options: COMPANIES.map((c) => [c, c]) }] : kind === 'cab' ? [{ name: 'company', label: 'Cab company', ph: 'Ola, Uber, Rapido…' }] : []),
      { name: 'unit_id', label: 'Going to', type: 'select', options: unitOpts(units) },
      { legend: 'Person', cols: true, fields: [{ name: 'name', label: kind === 'delivery' ? 'Delivery person name' : 'Name', full: true }, { name: 'phone', label: 'Mobile', type: 'tel' },
        { name: 'people', label: 'How many people', type: 'number', step: 1 }, { name: 'vehicle_no', label: 'Vehicle no.', full: true, ph: 'e.g. RJ14 AB 1234' }] },
      { name: 'photo', label: 'Photo (optional)', type: 'file', capture: true },
      ...(kind === 'delivery' ? [{ name: 'leave_at_gate', label: 'Keep the parcel at the gate (delivery person doesn\'t go in)', type: 'checkbox' }] : []),
      { name: 'skip_approval', label: 'Tenant already said OK on the phone', type: 'checkbox' },
      { name: 'note', label: 'Note' },
    ],
    onSubmit: async (d) => {
      d.kind = kind;
      const r = await api('/api/visitors', { body: d }); closeModal();
      if (r.status === 'waiting') {
        const s2 = openModal(`<h3>Asked ${esc(r.tenant.name)} to OK</h3><p>They get a prompt in the Kiraya app. This screen updates when they answer.</p>
          <div class="actions"><a class="btn" href="tel:+91${esc(r.tenant.phone)}">Call ${esc(r.tenant.name.split(' ')[0])}</a><button class="btn primary" style="flex:1" id="okw">OK</button></div>`);
        $('#okw', s2).onclick = closeModal;
      } else toast(r.status === 'at_gate' ? 'Parcel kept at gate' : 'Entry saved');
      route();
    },
  });
  return sheet;
}
async function passCheck(code) {
  const r = await api('/api/passes/check', { body: { code } });
  const p = r.pass;
  if (!r.ok) {
    openModal(`<h3 class="red">✗ Not valid</h3><p style="font-size:17px">${esc(r.reason)}</p>${p ? `<p class="muted">${esc(p.name)} → ${esc(p.unit_label || 'Building')}</p>` : ''}<div class="actions"><button class="btn primary block" onclick="closeModal()">OK</button></div>`);
    return;
  }
  const [ic, kl] = VKIND[p.kind] || ['➕', ''];
  formModal({
    title: '✓ Valid pass', submit: 'Let in', values: { people: p.people },
    extra: '',
    fields: [{ name: 'people', label: 'How many people', type: 'number', step: 1 }, { name: 'vehicle_no', label: 'Vehicle no. (optional)' }, { name: 'photo', label: 'Photo (optional)', type: 'file', capture: true }],
    onSubmit: async (d) => { await api('/api/passes/use', { body: { ...d, code } }); closeModal(); toast(`${p.name} let in`); route(); },
  });
  $('#modal .sheet h3').insertAdjacentHTML('afterend', `<div class="card" style="background:var(--green-2);border-color:var(--green)"><div style="font-size:19px;font-weight:700">${ic} ${esc(p.name)}${p.company ? ' · ' + esc(p.company) : ''}</div>
    <div>${kl}${p.people > 1 ? ' ×' + p.people : ''} → <b>${esc(p.unit_label || 'Building')}</b>${p.tenant ? ' (' + esc(p.tenant) + ')' : ''}</div><div class="hint">Invited by ${esc(p.created_by)} · ${p.regular ? 'regular pass' : 'one-time pass'}${p.phone ? ' · ' + esc(p.phone) : ''}</div></div>`);
}

// ---------- visitor log & passes (owner / gate) ----------
let VLOG = { tab: 'today', date: null };
async function visitorLogPage() {
  setTop('Visitors', { back: isOwner() ? 'more' : 'gate', actions: '<button id="newpass">+ Pass</button>' });
  const date = VLOG.date || todayStr();
  let body;
  if (VLOG.tab === 'passes') {
    const ps = await api('/api/passes?all=1');
    body = passList(ps, true);
  } else {
    const list = await api('/api/visitors' + (VLOG.tab === 'inside' ? '?status=inside' : '?date=' + date));
    body = `${VLOG.tab === 'today' ? `<input type="date" id="vd" value="${date}" style="margin-bottom:12px">` : ''}
      <div class="card" style="padding:4px 14px"><ul class="list">${list.map((v) => visitorRow(v)).join('') || '<li class="empty">No visitors</li>'}</ul></div>`;
  }
  view(`<div class="seg"><button data-v="today" class="${VLOG.tab === 'today' ? 'on' : ''}">By day</button><button data-v="inside" class="${VLOG.tab === 'inside' ? 'on' : ''}">Inside now</button><button data-v="passes" class="${VLOG.tab === 'passes' ? 'on' : ''}">Passes</button></div>${body}`);
  $$('[data-v]').forEach((b) => (b.onclick = () => { VLOG.tab = b.dataset.v; route(); }));
  $('#vd') && ($('#vd').onchange = (e) => { VLOG.date = e.target.value; route(); });
  $('#newpass').onclick = async () => passForm(await gateUnits());
  bindPassButtons();
}

// ---------- passes (shared) ----------
function passValidity(p) {
  if (p.regular) {
    const days = p.days ? p.days.split(',').map((d) => WEEKDAYS.find(([k]) => k === d)?.[1]).filter(Boolean).join(', ') : 'Every day';
    return `${days}${p.time_from ? ` · ${p.time_from}–${p.time_to || '23:59'}` : ''} · till ${niceDate(p.valid_to.slice(0, 10))}`;
  }
  return p.valid_from.slice(0, 10) === p.valid_to.slice(0, 10) ? `${niceDate(p.valid_from.slice(0, 10))}, ${p.valid_from.slice(11)}–${p.valid_to.slice(11)}` : `${niceDate(p.valid_from.slice(0, 10))} ${p.valid_from.slice(11)} → ${niceDate(p.valid_to.slice(0, 10))} ${p.valid_to.slice(11)}`;
}
function passList(ps, showUnit) {
  return `<div class="card" style="padding:4px 14px"><ul class="list">${ps.map((p) => {
    const [ic, kl] = VKIND[p.kind] || ['➕', ''];
    const st = p.status === 'active' ? (p.expired ? 'expired' : p.valid_now ? 'valid now' : 'active') : p.status;
    return `<li><div class="avatar">${ic}</div><div class="main"><div class="t">${esc(p.name)} <span class="pill ${st === 'valid now' ? 'paid' : st === 'active' ? 'partial' : ''}">${esc(st)}</span></div>
      <div class="s">${p.regular ? 'Regular' : 'One-time'} ${kl.toLowerCase()}${showUnit ? ' → ' + esc(p.unit_label || 'Building') : ''} · ${esc(passValidity(p))}${p.uses ? ` · used ${p.uses}×` : ''}</div>
      ${p.status === 'active' && !p.expired ? `<div style="font-size:20px;font-weight:800;letter-spacing:4px;margin-top:2px">${esc(p.code)}</div>` : ''}</div>
      ${p.status === 'active' && !p.expired ? `<div style="display:flex;flex-direction:column;gap:4px"><button class="btn small wa" data-psh="${p.id}">Share</button><button class="btn small" data-pcx="${p.id}">Cancel</button></div>` : ''}</li>`;
  }).join('') || '<li class="empty">No passes yet. Make a pass so your guest, maid or delivery can walk in with a code.</li>'}</ul></div>`;
}
let PASS_CACHE = [];
function bindPassButtons() {
  $$('[data-pcx]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Cancel this pass? The code will stop working.', 'Cancel pass')) { await api('/api/passes/' + b.dataset.pcx, { method: 'DELETE' }).catch(fail); route(); } }));
  $$('[data-psh]').forEach((b) => (b.onclick = async () => {
    const all = await api('/api/passes'); const p = all.find((x) => String(x.id) === b.dataset.psh); if (p) sharePass(p);
  }));
}
function sharePass(p) {
  const who = STATE.user.role === 'tenant' ? STATE.user.name : STATE.business;
  const text = `Namaste ${p.name}, ${who} has made a gate pass for you${p.unit_label ? ` to ${p.unit_label}` : ''}, ${STATE.business}.\n\nShow this code to the guard: *${p.code}*\nValid: ${passValidity(p)}`;
  if (p.phone) window.open(`https://wa.me/91${p.phone}?text=${encodeURIComponent(text)}`, '_blank'); else share(text);
}
function passForm(units) {
  const tomorrow = (() => { const d = new Date(); d.setMonth(d.getMonth() + 3); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
  const nowLocal = (() => { const d = new Date(); return `${todayStr()}T${pad(d.getHours())}:${pad(d.getMinutes())}`; })();
  const sheet = formModal({
    title: 'Make a gate pass', submit: 'Make pass', values: { regular: '0', kind: 'guest', people: 1, valid_from: nowLocal, valid_to: `${todayStr()}T23:59`, till: tomorrow, time_from: '07:00', time_to: '11:00' },
    fields: [
      ...(units ? [{ name: 'unit_id', label: 'For flat / unit', type: 'select', options: [['', '— Building / owner —'], ...units.map((u) => [u.id, `${u.pname} – ${u.name}${u.tenant ? ' · ' + u.tenant : ''}`])] }] : []),
      { name: 'regular', label: 'Pass type', type: 'select', options: [['0', 'One visit (guest, delivery, cab)'], ['1', 'Regular — maid, cook, milkman, driver, tutor']] },
      { name: 'kind', label: 'Who', type: 'select', options: Object.entries(VKIND).map(([k, [ic, l]]) => [k, `${ic} ${l}`]) },
      { legend: 'Visitor', cols: true, fields: [{ name: 'name', label: 'Name', req: true, full: true }, { name: 'phone', label: 'Mobile (to send the pass)', type: 'tel' }, { name: 'people', label: 'People', type: 'number', step: 1 }, { name: 'company', label: 'Company (for deliveries)', full: true, ph: 'e.g. Amazon' }] },
      { legend: 'When (one visit)', cols: true, fields: [{ name: 'valid_from', label: 'From', type: 'datetime-local', full: true }, { name: 'valid_to', label: 'Till', type: 'datetime-local', full: true }] },
      { legend: 'When (regular)', cols: true, fields: [...WEEKDAYS.map(([k, l]) => ({ name: 'd' + k, label: l, type: 'checkbox' })), { name: 'time_from', label: 'From time', type: 'time' }, { name: 'time_to', label: 'To time', type: 'time' }, { name: 'till', label: 'Pass valid till', type: 'date', full: true }] },
      { name: 'note', label: 'Note for the guard (optional)' },
    ],
    onSubmit: async (d) => {
      const reg = d.regular === '1';
      const body = { unit_id: d.unit_id, regular: reg, kind: d.kind, name: d.name, phone: d.phone, people: d.people, company: d.company, note: d.note };
      if (reg) Object.assign(body, { days: WEEKDAYS.map(([k]) => k).filter((k) => d['d' + k]), time_from: d.time_from, time_to: d.time_to, valid_from: todayStr(), valid_to: d.till + ' 23:59' });
      else Object.assign(body, { valid_from: d.valid_from, valid_to: d.valid_to });
      const r = await api('/api/passes', { body }); closeModal();
      const p = (await api('/api/passes')).find((x) => x.id === r.id);
      const s2 = openModal(`<h3>Pass ready</h3><p>${esc(p.name)} shows this code at the gate:</p><p style="font-size:40px;font-weight:800;letter-spacing:8px;text-align:center;margin:6px 0">${esc(p.code)}</p>
        <p class="hint" style="text-align:center">${esc(passValidity(p))}</p><div class="actions"><button class="btn wa" id="shp">Send on WhatsApp</button><button class="btn primary" style="flex:1" id="okp">Done</button></div>`);
      $('#shp', s2).onclick = () => sharePass(p); $('#okp', s2).onclick = () => { closeModal(); route(); };
    },
  });
  const fs = $$('fieldset', sheet); const oneFs = fs.find((f) => f.textContent.includes('When (one visit)')); const regFs = fs.find((f) => f.textContent.includes('When (regular)'));
  const sel = $('[name=regular]', sheet);
  const sync = () => { const reg = sel.value === '1'; oneFs.hidden = reg; regFs.hidden = !reg; if (reg && $('[name=kind]', sheet).value === 'guest') $('[name=kind]', sheet).value = 'service'; };
  sel.onchange = sync; sync();
  WEEKDAYS.slice(0, 6).forEach(([k]) => { $(`[name=d${k}]`, sheet).checked = true; });
}

// ---------- tenant: visitors ----------
let VWATCH = null; const VSEEN = new Set();
function startVisitorWatch() {
  if (VWATCH) return;
  const check = async () => {
    if (!STATE.user || STATE.user.role !== 'tenant') { clearInterval(VWATCH); VWATCH = null; return; }
    const w = await api('/api/visitors?status=waiting').catch(() => null); if (!w || OFFLINE) return;
    const fresh = w.filter((v) => !VSEEN.has(v.id));
    fresh.forEach((v) => VSEEN.add(v.id));
    if (fresh.length && $('#modal').hidden) { navigator.vibrate?.([300, 150, 300]); approvalPrompt(fresh[0]); }
  };
  VWATCH = setInterval(check, 8000); check();
}
function approvalPrompt(v) {
  const [ic, kl] = VKIND[v.kind] || ['➕', ''];
  const s = openModal(`<h3>${ic} Someone is at the gate</h3>
    ${v.photo ? `<img class="photo" src="/uploads/${esc(v.photo)}" alt="" style="max-height:260px;margin:0 auto 10px">` : ''}
    <div style="font-size:20px;font-weight:700">${esc(v.name)}${v.company && v.company !== v.name ? ' · ' + esc(v.company) : ''}</div>
    <div class="muted">${kl}${v.people > 1 ? ` · ${v.people} people` : ''}${v.phone ? ' · ' + esc(v.phone) : ''}${v.vehicle_no ? ' · ' + esc(v.vehicle_no) : ''} · ${hhmm(v.arrived_at)}</div>
    <div class="actions" style="margin-top:16px"><button class="btn danger" data-a="deny" style="flex:1">✗ Deny</button>${v.kind === 'delivery' ? '<button class="btn" data-a="leave_at_gate" style="flex:1">Keep at gate</button>' : ''}<button class="btn primary" data-a="allow" style="flex:1">✓ Allow</button></div>`);
  $$('[data-a]', s).forEach((b) => (b.onclick = async () => { try { await api(`/api/visitors/${v.id}/${b.dataset.a}`, { method: 'POST' }); toast(b.dataset.a === 'deny' ? 'Denied' : 'Guard informed'); } catch (e) { fail(e); } closeModal(); if (location.hash === '#visitors' || location.hash === '') route(); }));
}
async function myVisitors() {
  setTop('Visitors');
  const [waiting, passes, hist] = await Promise.all([api('/api/visitors?status=waiting'), api('/api/passes'), api('/api/visitors')]);
  view(`${waiting.length ? `<div class="card" style="border-color:var(--amber)"><h2>At the gate now</h2><ul class="list">${waiting.map((v) => visitorRow(v, `<button class="btn small primary" data-open="${v.id}">Answer</button>`)).join('')}</ul></div>` : ''}
    <button class="btn primary block" id="np" style="margin-bottom:12px">+ Make a gate pass</button>
    <p class="hint" style="margin-top:-4px">Expecting a guest, delivery or cab? Make a pass and send them the code, and the guard lets them in without calling you. Use a regular pass for a maid, cook, milkman or driver.</p>
    <h3 style="font-size:15px;margin:16px 2px 8px">My passes</h3>${passList(passes, false)}
    <h3 style="font-size:15px;margin:16px 2px 8px">Visitor history</h3>
    <div class="card" style="padding:4px 14px"><ul class="list">${hist.filter((v) => v.status !== 'waiting').map((v) => `${visitorRow(v).replace('came ', niceDate(v.arrived_at.slice(0, 10)) + ' ')}`).join('') || '<li class="empty">No visitors yet</li>'}</ul></div>`);
  $('#np').onclick = () => passForm(null);
  $$('[data-open]').forEach((b) => (b.onclick = () => approvalPrompt(waiting.find((v) => String(v.id) === b.dataset.open))));
  bindPassButtons();
}

// ---------- profile & verification (tenants and staff) ----------
const VS_LABEL = { pending: 'Not verified yet', verified: 'Verified', rejected: 'Rejected' };
const PS_LABEL = { not_done: 'Not done', submitted: 'Submitted to police', verified: 'Police verified' };
function ageOf(dob) { if (!dob) return ''; const b = new Date(dob), n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a; }
function thumb(file, label) {
  if (!file) return '';
  return /\.pdf$/i.test(file) ? `<a href="/uploads/${esc(file)}" target="_blank">📄 ${esc(label)}</a>` : `<a href="/uploads/${esc(file)}" target="_blank"><img src="/uploads/${esc(file)}" alt="${esc(label)}" loading="lazy"></a>`;
}
async function profileView(type, id, el, reload) {
  const p = await api(`/api/profile/${type}/${id}`);
  const self = STATE.user.role === 'tenant';
  const famLines = (p.family || '').split('\n').map((x) => x.trim()).filter(Boolean);
  el.className = '';
  el.innerHTML = `
  <div class="card"><div class="pf-head"><div class="pf-photo">${p.photo ? `<a href="/uploads/${esc(p.photo)}" target="_blank"><img src="/uploads/${esc(p.photo)}" alt=""></a>` : esc(initials(p.name))}</div>
    <div style="flex:1;min-width:0"><div style="font-size:19px;font-weight:700">${esc(p.name)}</div><div class="muted" style="font-size:14px">${esc(p.phone)}${type === 'staff' ? ' · ' + esc(p.job) : ''}</div>
      <div style="margin-top:6px">${pill(p.verify_status)} <span class="pill ${p.police_status === 'verified' ? 'paid' : p.police_status === 'submitted' ? 'partial' : ''}">${PS_LABEL[p.police_status]}</span></div></div></div>
    <div class="hint" style="margin-top:10px">Profile ${p.complete}% complete</div><div class="bar"><i style="width:${p.complete}%"></i></div>
    ${p.verify_note ? `<p style="font-size:14px" class="${p.verify_status === 'rejected' ? 'red' : 'muted'}">${esc(p.verify_note)}</p>` : ''}
    ${p.verified_by && p.verify_status !== 'pending' ? `<div class="hint">${VS_LABEL[p.verify_status]} by ${esc(p.verified_by)} · ${niceDate(p.verified_at)}</div>` : ''}
    <div class="actions">${p.can_edit ? '<label class="btn small" style="cursor:pointer">📷 Take photo<input type="file" accept="image/*" capture="user" class="pfph" hidden></label><label class="btn small" style="cursor:pointer">🖼️ Choose photo<input type="file" accept="image/*" class="pfph" hidden></label><button class="btn small" id="pfedit">Edit details</button>' : ''}
      ${p.can_verify ? '<button class="btn small primary" id="pfver">Verify</button>' : ''}<a class="btn small" target="_blank" href="/api/profile/${type}/${id}/pdf">Profile PDF</a></div></div>

  <div class="card"><h2>Personal details</h2><dl class="kv">
    <dt>Father's / husband's name</dt><dd>${esc(p.father_name) || '—'}</dd>
    <dt>Date of birth</dt><dd>${p.dob ? `${niceDate(p.dob)} (${ageOf(p.dob)} yrs)` : '—'}</dd><dt>Gender</dt><dd>${esc(p.gender) || '—'}</dd>
    <dt>Mobile</dt><dd>${esc(p.phone)}${p.alt_phone ? '<br>' + esc(p.alt_phone) : ''}</dd><dt>Email</dt><dd>${esc(p.email) || '—'}</dd>
    <dt>Permanent address</dt><dd style="white-space:pre-wrap">${esc(p.perm_address) || '—'}</dd>
    ${type === 'tenant' ? `<dt>Occupation</dt><dd>${esc(p.occupation) || '—'}</dd><dt>Work / college address</dt><dd style="white-space:pre-wrap">${esc(p.work_address) || '—'}</dd><dt>People living</dt><dd>${esc(p.members)}</dd>` : `<dt>Joined</dt><dd>${niceDate(p.joined) || '—'}</dd>`}
    <dt>Vehicle number</dt><dd>${esc(p.vehicle_no) || '—'}</dd>
    ${type === 'tenant' ? `<dt>Parent / guardian</dt><dd>${p.guardian_name ? `${esc(p.guardian_name)}${p.guardian_relation ? ' (' + esc(p.guardian_relation) + ')' : ''}${p.guardian_phone ? `<br><a href="tel:+91${esc(p.guardian_phone)}">${esc(p.guardian_phone)}</a>` : ''}` : '—'}</dd>` : ''}
    <dt>Emergency contact</dt><dd>${p.emergency_name ? `${esc(p.emergency_name)}${p.emergency_relation ? ' (' + esc(p.emergency_relation) + ')' : ''}<br>${p.emergency_phone ? `<a href="tel:+91${esc(p.emergency_phone)}">${esc(p.emergency_phone)}</a>` : ''}` : '—'}</dd>
    ${type === 'tenant' ? `<dt>Family members</dt><dd>${famLines.length ? famLines.map(esc).join('<br>') : '—'}</dd>` : ''}
    ${p.can_verify && p.notes ? `<dt>Private notes</dt><dd style="white-space:pre-wrap">${esc(p.notes)}</dd>` : ''}</dl></div>

  <div class="card"><h2>ID & verification documents ${p.can_docs ? '<button class="btn small primary" id="pfadd">+ Add</button>' : ''}</h2>
    ${p.docs.length ? `<div class="docs">${p.docs.map((d) => `<div class="doc"><div class="thumbs">${thumb(d.file, 'Front')}${thumb(d.file_back, 'Back')}</div>
      <div class="info"><div class="t">${esc(d.doc_type)} ${pill(d.status)}</div>${d.doc_number ? `<div>No. ${esc(d.doc_number)}</div>` : ''}
      <div class="hint">Added by ${esc(d.uploaded_by)} · ${niceDate(d.created_at)}${d.verified_by && d.status !== 'pending' ? ` · ${d.status} by ${esc(d.verified_by)}` : ''}</div>
      ${d.note ? `<div class="${d.status === 'rejected' ? 'red' : 'muted'}" style="font-size:13px">${esc(d.note)}</div>` : ''}
      <div class="actions" style="margin-top:6px">${p.can_verify && d.status !== 'verified' ? `<button class="btn small primary" data-dok="${d.id}">✓ OK</button>` : ''}${p.can_verify && d.status !== 'rejected' ? `<button class="btn small" data-drej="${d.id}">Reject</button>` : ''}${p.can_delete_docs ? `<button class="btn small danger" data-ddel="${d.id}">✕</button>` : ''}</div></div></div>`).join('')}</div>`
      : `<div class="muted" style="font-size:14px">${self ? 'Upload your Aadhaar card (front and back) and any other ID. The owner will check them.' : 'No documents yet. Add Aadhaar, PAN, police verification form and others.'}</div>`}</div>`;

  const again = () => (reload ? reload() : route());
  $$('.pfph', el).forEach((inp) => (inp.onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { await api(`/api/profile/${type}/${id}/photo`, { body: { photo: await imageToDataUrl(f, 800) } }); toast('Photo saved'); again(); } catch (err) { fail(err); }
  }));
  $('#pfedit', el) && ($('#pfedit', el).onclick = () => formModal({
    title: 'Edit details', values: p,
    fields: [
      { legend: 'Personal', cols: true, fields: [{ name: 'father_name', label: "Father's / husband's name", full: true }, { name: 'dob', label: 'Date of birth', type: 'date' },
        { name: 'gender', label: 'Gender', type: 'select', options: [['', '—'], ['Male', 'Male'], ['Female', 'Female'], ['Other', 'Other']] },
        { name: 'alt_phone', label: 'Other phone', type: 'tel' }, { name: 'email', label: 'Email', type: 'email' }] },
      { name: 'perm_address', label: 'Permanent (home town) address', type: 'textarea' },
      ...(type === 'tenant' ? [{ name: 'occupation', label: 'Occupation', ph: 'e.g. Teacher at XYZ school, student, business' }, { name: 'work_address', label: 'Work / college address', type: 'textarea' }] : []),
      { name: 'vehicle_no', label: 'Vehicle number(s)', ph: 'e.g. RJ14 AB 1234' },
      { legend: 'Emergency contact', cols: true, fields: [{ name: 'emergency_name', label: 'Name' }, { name: 'emergency_relation', label: 'Relation' }, { name: 'emergency_phone', label: 'Phone', type: 'tel', full: true }] },
      ...(type === 'tenant' ? [{ legend: 'Parent / local guardian', cols: true, fields: [{ name: 'guardian_name', label: 'Name' }, { name: 'guardian_relation', label: 'Relation' }, { name: 'guardian_phone', label: 'Phone', type: 'tel', full: true }] }] : []),
      ...(type === 'tenant' ? [{ name: 'family', label: 'Family members living here', type: 'textarea', ph: 'One per line, e.g.\nSunita – wife – 32\nAarav – son – 6' }] : []),
      ...(self ? [] : [{ name: 'notes', label: 'Private notes (only owner/staff see)', type: 'textarea' }]),
    ],
    onSubmit: async (d) => { await api(`/api/profile/${type}/${id}`, { method: 'PUT', body: d }); closeModal(); toast('Saved'); again(); },
  }));
  $('#pfadd', el) && ($('#pfadd', el).onclick = () => formModal({
    title: 'Add document', submit: 'Upload', values: { doc_type: p.docs.some((d) => d.doc_type === 'Aadhaar card') ? 'PAN card' : 'Aadhaar card' },
    extra: '<p class="hint">Tip: lay the card flat in good light, fill the frame and keep all four corners visible. Make sure the text is sharp before uploading.</p>',
    fields: [{ name: 'doc_type', label: 'Document', type: 'select', options: p.doc_types.map((x) => [x, x]) }, { name: 'doc_number', label: 'Document / reference number', ph: 'e.g. Aadhaar 1234 5678 9012' },
      { name: 'file', label: 'Front side', type: 'doc' }, { name: 'file_back', label: 'Back side (optional)', type: 'doc' }],
    onSubmit: async (d) => { if (!d.file) throw new Error('Add a photo or PDF of the document'); await api(`/api/profile/${type}/${id}/docs`, { body: d }); closeModal(); toast('Document uploaded'); again(); },
  }));
  $$('[data-dok]', el).forEach((b) => (b.onclick = async () => { await api('/api/docs/' + b.dataset.dok, { method: 'PUT', body: { status: 'verified' } }).catch(fail); again(); }));
  $$('[data-drej]', el).forEach((b) => (b.onclick = () => formModal({ title: 'Reject document', submit: 'Reject', fields: [{ name: 'note', label: 'Why? (the tenant will see this)', ph: 'e.g. Photo is blurry, please upload again' }],
    onSubmit: async (d) => { await api('/api/docs/' + b.dataset.drej, { method: 'PUT', body: { status: 'rejected', note: d.note } }); closeModal(); again(); } })));
  $$('[data-ddel]', el).forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this document for ever?', 'Delete')) { await api('/api/docs/' + b.dataset.ddel, { method: 'DELETE' }).catch(fail); again(); } }));
  $('#pfver', el) && ($('#pfver', el).onclick = () => formModal({
    title: `Verify ${p.name}`, submit: 'Save', values: { verify_status: p.verify_status === 'pending' ? 'verified' : p.verify_status, verify_note: p.verify_note, police_status: p.police_status, police_ref: p.police_ref, police_date: p.police_date },
    extra: `<p class="hint">${p.docs.filter((d) => d.status === 'pending').length} document(s) still to check. Profile ${p.complete}% complete.</p>`,
    fields: [{ name: 'verify_status', label: 'Identity check', type: 'select', options: [['verified', '✓ Verified — details and ID are correct'], ['pending', 'Not checked yet'], ['rejected', '✗ Rejected — something is wrong']] },
      { name: 'verify_note', label: 'Note (shown to the person)', ph: 'e.g. Please upload Aadhaar back side' },
      { legend: 'Police verification', cols: true, fields: [{ name: 'police_status', label: 'Status', type: 'select', full: true, options: [['not_done', 'Not done'], ['submitted', 'Form submitted to police'], ['verified', 'Verified by police']] },
        { name: 'police_ref', label: 'Reference / receipt no.' }, { name: 'police_date', label: 'Date', type: 'date' }] }],
    onSubmit: async (d) => { await api(`/api/profile/${type}/${id}/verify`, { method: 'PUT', body: d }); closeModal(); toast('Saved'); again(); },
  }));
}

// ---------- Google Drive backup ----------
let GD_POLL = null;
async function backupPage() {
  setTop('Google Drive backup', { back: 'more' });
  clearInterval(GD_POLL);
  const g = await api('/api/gdrive');
  const when = (iso) => iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never';
  const steps = `<ol style="padding-left:20px;line-height:1.7;margin:0 0 12px;font-size:14.5px">
    <li>On a computer, open <b>console.cloud.google.com</b> with your Google account and create a project named <b>Kiraya</b>.</li>
    <li>Search for <b>Google Drive API</b> and click <b>Enable</b>.</li>
    <li>Open <b>Google Auth Platform → Branding</b> (OAuth consent screen): app name Kiraya, your email, audience <b>External</b>. Then go to <b>Audience</b> and press <b>Publish app</b>. If you skip publishing, Google signs Kiraya out every 7 days.</li>
    <li>Open <b>Clients → Create client</b>, type <b>TVs and Limited Input devices</b>, name Kiraya.</li>
    <li>Copy the <b>Client ID</b> and <b>Client secret</b> into the boxes below.</li></ol>`;
  const configForm = (open) => `<details ${open ? 'open' : ''}><summary style="cursor:pointer;font-weight:600;margin-bottom:10px">${g.has_client ? 'Google app keys (saved)' : 'Step 1 — Google app keys (one time)'}</summary>${steps}
    <form id="gcf">${fieldHtml({ name: 'client_id', label: 'Client ID' }, { client_id: g.client_id })}${fieldHtml({ name: 'client_secret', label: 'Client secret', type: 'password', ph: g.has_client ? 'Saved — leave blank to keep' : '' }, {})}
    <button class="btn primary">Save keys</button></form></details>`;
  view(`
    <div class="card"><h2>Status ${g.connected ? pill('connected') : '<span class="pill due">not connected</span>'}</h2>
      <dl class="kv"><dt>Last backup</dt><dd>${when(g.last_backup)}</dd><dt>Schedule</dt><dd>${g.connected ? (g.auto === 'off' ? 'Off' : g.auto === 'weekly' ? 'Every Sunday 2:30 am' : 'Every night 2:30 am') : '—'}</dd><dt>Keeps</dt><dd>Last ${esc(g.keep)} backups</dd></dl>
      ${g.last_error ? `<p class="red" style="font-size:14px">${esc(g.last_error)}</p>` : ''}
      <p class="hint">Each backup is a .zip with all tenants, bills, payments, expenses and repair photos, saved in a <b>Kiraya Backups</b> folder in your Google Drive. Kiraya can only see the files it puts there.</p>
      ${g.connected ? `<div class="actions"><button class="btn primary" id="now">Back up now</button><button class="btn danger" id="disc">Disconnect</button></div>` : ''}</div>
    ${g.connected ? `<div class="card"><h2>Schedule</h2><form id="sch"><div class="grid2">${fieldHtml({ name: 'auto', label: 'Back up', type: 'select', options: [['daily', 'Every night'], ['weekly', 'Every Sunday'], ['off', 'Only when I tap']] }, g)}${fieldHtml({ name: 'keep', label: 'Backups to keep', type: 'number', step: 1 }, g)}</div><button class="btn">Save</button></form></div>
      <div class="card"><h2>Backups in Google Drive</h2><div id="files" class="muted">Loading…</div></div>
      <div class="card">${configForm(false)}</div>`
    : `<div class="card">${configForm(!g.has_client)}</div>
      <div class="card"><h2>${g.has_client ? 'Step 2 — ' : ''}Connect Google Drive</h2>${g.has_client ? `<p class="hint" style="margin-top:0">Kiraya shows a short code. Open <b>google.com/device</b> on any phone or computer, enter the code and allow access.</p><button class="btn primary" id="conn">Connect Google Drive</button><div id="pair"></div>` : '<p class="muted">Save the Google app keys first.</p>'}</div>`}`);

  $('#gcf').onsubmit = async (e) => { e.preventDefault(); try { await api('/api/gdrive/config', { method: 'PUT', body: readForm(e.target) }); toast('Keys saved'); route(); } catch (err) { fail(err); } };
  $('#sch') && ($('#sch').onsubmit = async (e) => { e.preventDefault(); try { await api('/api/gdrive/config', { method: 'PUT', body: readForm(e.target) }); toast('Saved'); route(); } catch (err) { fail(err); } });
  $('#now') && ($('#now').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Backing up…';
    try { const r = await api('/api/gdrive/backup', { method: 'POST' }); toast(`Backed up (${(r.size / 1024 / 1024).toFixed(1)} MB)`); } catch (err) { fail(err); }
    route();
  });
  $('#disc') && ($('#disc').onclick = async () => { if (await confirmBox('Stop backing up to Google Drive? Backups already in Drive stay there.', 'Disconnect')) { await api('/api/gdrive', { method: 'DELETE' }); route(); } });
  $('#conn') && ($('#conn').onclick = async (e) => {
    e.target.disabled = true;
    try {
      const p = await api('/api/gdrive/connect', { method: 'POST' });
      $('#pair').innerHTML = `<div style="text-align:center;margin-top:14px"><div class="hint">Your code</div>
        <div style="font-size:32px;font-weight:800;letter-spacing:4px;margin:4px 0 10px">${esc(p.user_code)}</div>
        <div class="actions" style="justify-content:center"><button class="btn" id="cpc">Copy code</button><a class="btn primary" target="_blank" href="${esc(p.verification_url)}">Open google.com/device</a></div>
        <p class="hint">Waiting for you to allow access… this page updates by itself.</p></div>`;
      $('#cpc').onclick = () => { navigator.clipboard?.writeText(p.user_code); toast('Code copied'); };
      GD_POLL = setInterval(async () => {
        if (location.hash !== '#backup') return clearInterval(GD_POLL);
        const st = await api('/api/gdrive').catch(() => null); if (!st) return;
        if (st.connected) { clearInterval(GD_POLL); toast('Google Drive connected — first backup started'); setTimeout(route, 2500); }
        else if (st.pairing.state === 'error') { clearInterval(GD_POLL); fail(new Error(st.pairing.message)); route(); }
      }, 3000);
    } catch (err) { fail(err); e.target.disabled = false; }
  });
  if (g.connected) {
    try {
      const files = await api('/api/gdrive/files');
      $('#files').outerHTML = `<ul class="list">${files.map((f) => `<li><div class="main"><div class="t">${when(f.createdTime)}</div><div class="s">${(Number(f.size || 0) / 1024 / 1024).toFixed(2)} MB</div></div>
        <button class="btn small" data-restore="${esc(f.id)}" data-when="${esc(when(f.createdTime))}">Restore</button></li>`).join('') || '<li class="muted">No backups yet</li>'}</ul>`;
      $$('[data-restore]').forEach((b) => (b.onclick = async () => {
        if (!(await confirmBox(`Replace ALL current Kiraya data with the backup from ${b.dataset.when}? Anything entered after that will be lost. (A copy of the current data is kept on the server.)`, 'Restore'))) return;
        try {
          await api('/api/gdrive/restore', { body: { id: b.dataset.restore } });
          view('<div class="empty">Restoring… Kiraya is restarting. This takes about 20 seconds.</div>');
          setTimeout(() => location.reload(), 20000);
        } catch (err) { fail(err); }
      }));
    } catch (err) { $('#files').textContent = err.message; }
  }
}

// ================= TENANT =================
let MY = null;
async function loadMy() { MY = await api('/api/my'); return MY; }
/** Tenant renting several units: choose which unit's rent, bills and repairs to see. */
function unitSwitch() {
  const ids = STATE.user?.tenancies || [];
  if (ids.length < 2) return '';
  setTimeout(async () => {
    const box = $('#uswitch'); if (!box) return;
    const r = await api('/api/me/units').catch(() => null); if (!r) return;
    box.innerHTML = `<div class="hint" style="margin:0 0 6px">Your units</div><div class="seg" style="margin:0">${r.units.map((u) => `<button data-tu="${u.tenant_id}" class="${u.tenant_id === r.active ? 'on' : ''}">${esc((u.unit_label || '').split(' - ').pop())}${u.balance > 0 ? ` · <b>${rs(u.balance)}</b>` : ''}</button>`).join('')}</div>`;
    $$('[data-tu]', box).forEach((b) => (b.onclick = async () => { if (b.classList.contains('on')) return; await api('/api/me/unit', { body: { tenant_id: Number(b.dataset.tu) } }); clearSaved(); await boot(); route(); }));
  });
  return '<div id="uswitch" class="card" style="padding:10px 14px"></div>';
}
async function myHome() {
  const m = await loadMy();
  setTop(m.business.name, { actions: tf('sos') ? '<button id="sosb" style="background:#c62828">SOS</button>' : '' }); $('#sosb') && ($('#sosb').onclick = raiseSos);
  const notices = tf('notices') ? (await api('/api/notices').catch(() => [])).filter((n) => !n.read_by_me).slice(0, 3) : [];
  const bal = m.ledger.balance; const last = m.ledger.bills[0];
  const pending = m.payments.filter((p) => p.status === 'pending');
  const ck = m.checkin?.enabled && !m.checkin.done ? `<div class="card" style="border-left:4px solid var(--brand)"><h2>👋 Welcome! Complete your check-in</h2><div class="hint" style="margin-top:-4px">Add your details, photo and ID card so the owner can verify you. It takes about 2 minutes.</div><button class="btn primary" onclick="go('checkin')">Start check-in</button></div>` : '';
  view(`${ck}${unitSwitch()}<div class="stats"><div class="stat hero"><div class="k">Namaste ${esc(m.tenant.name.split(' ')[0])} · ${esc(m.tenant.unit_label)}</div>
      <div class="v">${bal > 0 ? rs(bal) : bal < 0 ? rs(-bal) + ' advance' : 'All paid ✓'}</div><div class="k">${bal > 0 ? 'Amount due' + (last ? ` · ${monthName(last.period)} bill due ${niceDate(last.due_date)}` : '') : 'Nothing to pay right now'}</div></div></div>
    ${notices.map((n) => `<a href="#notices" class="card" style="display:block;text-decoration:none;color:inherit;border-color:var(--brand)"><div class="hint">📢 New notice · ${niceDate(n.created_at.slice(0, 10))}</div><div style="font-weight:700;margin-top:2px">${esc(n.title)}</div>${n.body ? `<div class="muted" style="font-size:14px;margin-top:2px">${esc(n.body.slice(0, 140))}${n.body.length > 140 ? '…' : ''}</div>` : ''}</a>`).join('')}
    ${!ck && m.profile.verify_status !== 'verified' && m.profile.complete < 100 ? `<div class="card" style="border-color:var(--amber)"><h2>Complete your profile <small>${m.profile.complete}%</small></h2>
      <div class="hint" style="margin-top:-4px">${m.profile.verify_status === 'rejected' ? 'The owner asked you to correct something.' : 'Add your photo, details and Aadhaar card for verification.'}</div><a class="btn primary" href="#account" style="margin-top:10px">Open my profile</a></div>` : ''}
    ${bal > 0 && m.business.upi_id ? `<div class="card"><h2>Pay rent</h2>
      <a class="btn primary block" href="${esc(m.upi_link)}">Pay ${rs(bal)} with UPI app</a>
      <p class="hint" style="text-align:center">Opens Google Pay / PhonePe / Paytm. Or scan from another phone:</p>
      <img class="qr" src="/api/upi-qr?amount=${bal}&note=${encodeURIComponent('Rent ' + m.tenant.name)}" alt="UPI QR code">
      <p style="text-align:center;margin:4px 0">UPI ID: <b>${esc(m.business.upi_id)}</b> <button class="btn small" id="cpupi">Copy</button></p>
      <button class="btn block" id="paid" style="margin-top:10px">I've paid — tell owner</button></div>` : ''}
    ${m.deposit.to_collect > 0 ? `<div class="card"><h2>Security deposit <small class="red">${rs(m.deposit.to_collect)} still to pay</small></h2>
      <dl class="kv">${depRows(m.deposit)}</dl>
      ${m.business.upi_id ? `<div class="actions"><a class="btn primary" href="${esc(m.deposit_upi_link)}">Pay ${rs(m.deposit.to_collect)} deposit with UPI</a><button class="btn" id="dpaid">I've paid the deposit</button></div>` : ''}</div>` : ''}
    ${pending.length ? `<div class="card"><h2>Waiting for owner to confirm</h2><ul class="list">${pending.map((p) => `<li><div class="main"><div class="t">${rs(p.amount)}${p.purpose === 'deposit' ? ' · deposit' : ''}</div><div class="s">UTR ${esc(p.ref)} · ${niceDate(p.date)}</div></div>${pill('pending')}</li>`).join('')}</ul></div>` : ''}
    ${last ? `<div class="card"><h2>${monthName(last.period)} bill ${pill(last.status)}</h2><dl class="kv"><dt>Rent for ${monthName(last.period)}</dt><dd>${rs(last.rent)}</dd>
      ${last.elec_rate ? `<dt>Electricity used in ${monthName(last.usage_period)} (${last.elec_curr == null ? 'reading pending' : last.elec_units + ' units'})</dt><dd>${rs(last.elec_amount)}</dd>` : ''}${last.water ? `<dt>Water</dt><dd>${rs(last.water)}</dd>` : ''}
      ${last.maintenance ? `<dt>Maintenance</dt><dd>${rs(last.maintenance)}</dd>` : ''}${last.other ? `<dt>${esc(last.other_note || 'Other')}</dt><dd>${rs(last.other)}</dd>` : ''}${last.late_fee ? `<dt>Late fee</dt><dd class="red">${rs(last.late_fee)}</dd>` : ''}
      <dt><b>Total</b></dt><dd><b>${rs(last.total)}</b></dd></dl><div class="actions"><a class="btn small" target="_blank" href="/api/bills/${last.id}/pdf">Download bill</a></div></div>` : ''}
    <div class="card"><h2>Owner</h2><div class="row"><div class="grow" style="flex:1">${esc(m.business.owner_name)}</div>
      ${m.business.owner_phone ? `<a class="btn small" href="tel:+91${esc(m.business.owner_phone)}">Call</a><a class="btn small wa" target="_blank" href="https://wa.me/91${esc(m.business.owner_phone)}">WhatsApp</a>` : ''}</div>
      <div class="actions"><button class="btn block" onclick="go('repairs')">🔧 Report a problem in my unit</button></div></div>`);
  $('#cpupi') && ($('#cpupi').onclick = () => { navigator.clipboard?.writeText(m.business.upi_id); toast('UPI ID copied'); });
  $('#dpaid') && ($('#dpaid').onclick = () => formModal({ title: 'Tell owner you paid the deposit', submit: 'Send', values: { amount: m.deposit.to_collect, date: todayStr() },
    extra: '<p class="hint">Find the UTR / UPI Ref. No. (12 digits) in your payment app under the payment details.</p>',
    fields: [{ name: 'amount', label: 'Deposit amount paid ₹', type: 'number', req: true }, { name: 'ref', label: 'UTR / UPI reference number', req: true, ph: '12-digit number' }, { name: 'date', label: 'Paid on', type: 'date' }],
    onSubmit: async (d) => { await api('/api/my/payments', { body: { ...d, purpose: 'deposit' } }); closeModal(); toast('Sent — owner will confirm'); route(); } }));
  $('#paid') && ($('#paid').onclick = () => formModal({ title: 'Tell owner you paid', submit: 'Send', values: { amount: bal, date: todayStr() },
    extra: '<p class="hint">Find the UTR / UPI Ref. No. (12 digits) in your payment app under the payment details.</p>',
    fields: [{ name: 'amount', label: 'Amount paid ₹', type: 'number', req: true }, { name: 'ref', label: 'UTR / UPI reference number', req: true, ph: '12-digit number' }, { name: 'date', label: 'Paid on', type: 'date' }, { name: 'note', label: 'Note (optional)' }],
    onSubmit: async (d) => { await api('/api/my/payments', { body: d }); closeModal(); toast('Sent — owner will confirm'); route(); } }));
}
async function myBills() {
  const m = await loadMy(); setTop('My bills & receipts');
  view(`${unitSwitch()}<div class="seg"><button class="on" data-s="b">Bills</button><button data-s="p">Payments</button></div><div id="sec"></div>`);
  const secs = {
    b: () => `${(m.ledger.charges || []).length ? `<div class="card" style="padding:4px 14px"><ul class="list">${m.ledger.charges.slice().reverse().map((c) => `<li><div class="main"><div class="t">${esc(c.note)} ${pill(c.status)}</div><div class="s">Extra charge · ${niceDate(c.date)}</div></div><div class="amt">${rs(c.amount)}</div></li>`).join('')}</ul></div>` : ''}<div class="card" style="padding:4px 14px"><ul class="list">${m.ledger.bills.map((b) => `<li><div class="main"><div class="t">${monthName(b.period)} ${pill(b.status)}</div><div class="s">Due ${niceDate(b.due_date)}${b.balance > 0 && b.balance < b.total ? ' · left ' + rs(b.balance) : ''}</div></div>
      <div class="amt">${rs(b.total)}</div><a class="btn small" target="_blank" href="/api/bills/${b.id}/pdf">PDF</a></li>`).join('') || '<li class="empty">No bills yet</li>'}</ul></div>`,
    p: () => `<div class="card" style="padding:4px 14px"><ul class="list">${m.payments.map((p) => `<li><div class="main"><div class="t">${rs(p.amount)} ${p.purpose === 'deposit' ? '<span class="pill partial">deposit</span>' : ''} ${p.status !== 'confirmed' ? pill(p.status) : ''}</div><div class="s">${niceDate(p.date)} · ${esc(p.method.toUpperCase())}${p.ref ? ' · ' + esc(p.ref) : ''}</div></div>
      ${p.status === 'confirmed' ? `<a class="btn small" target="_blank" href="/api/payments/${p.id}/pdf">Receipt</a>` : ''}</li>`).join('') || '<li class="empty">No payments yet</li>'}</ul></div>`,
  };
  const show = (k) => { $$('[data-s]').forEach((b) => b.classList.toggle('on', b.dataset.s === k)); $('#sec').innerHTML = secs[k](); };
  $$('[data-s]').forEach((b) => (b.onclick = () => show(b.dataset.s))); show('b');
}
async function myRepairs() {
  const m = await loadMy(); setTop('Repairs');
  view(`${unitSwitch()}<button class="btn primary block" id="new" style="margin-bottom:12px">+ Report a problem</button>
    <div class="card" style="padding:4px 14px"><ul class="list">${m.tickets.map((k) => `<li class="tap" onclick="go('ticket/${k.id}')"><div class="main"><div class="t">${esc(k.title)}</div><div class="s">${esc(k.category)} · ${niceDate(k.created_at)}</div></div>${pill(k.status)}</li>`).join('') ||
    '<li class="empty">Leaking tap? No power? Broken lock? Report it here with a photo and track it until it is fixed.</li>'}</ul></div>`);
  $('#new').onclick = () => ticketForm();
}
async function myAccount() {
  const m = await loadMy(); const t = m.tenant; setTop('My account');
  view(`<div id="pfbox" class="loading">Loading…</div><div class="card"><h2>Rent & deposit</h2><dl class="kv"><dt>Name</dt><dd>${esc(t.name)}</dd><dt>Mobile</dt><dd>${esc(t.phone)}</dd><dt>Unit</dt><dd>${esc(t.unit_label)}</dd><dt>Moved in</dt><dd>${niceDate(t.move_in) || '—'}</dd>
    <dt>Rent</dt><dd>${rs(t.rent)} / month, ${dueText(t.due_day || m.business.default_due_day, m.business.rent_in_advance)}</dd>${depRows(m.deposit)}
    <dt>Agreement</dt><dd>${niceDate(t.agreement_start) || '—'} → ${niceDate(t.agreement_end) || '—'}</dd></dl>
    ${t.unit_id ? `<div class="actions"><a class="btn small" href="#furniture/${t.unit_id}">🪑 Furniture & fittings</a></div>` : ''}</div>
    ${t.leaving_on ? `<div class="card" style="border-left:4px solid #e6a700"><h2 style="font-size:15px">📦 You are leaving on ${niceDate(t.leaving_on)}</h2><div class="hint" style="margin-top:-4px">Notice given ${niceDate(t.notice_on)}. Please clear your dues and hand over the keys on that day.</div>${t.notice_by === 'tenant' ? '<div class="actions"><button class="btn small" id="nwd">Withdraw notice — I am staying</button></div>' : ''}</div>`
      : m.notice?.allowed ? '<div class="actions" style="margin:0 0 10px"><button class="btn small" id="ngive">📦 Give notice to leave</button></div>' : ''}
    <h3 style="font-size:15px;margin:14px 2px 8px">Rent agreement</h3><div id="myag"></div>
    <h3 style="font-size:15px;margin:14px 2px 8px">Inspection reports</h3><div id="myins"></div>
    ${appUpdateCard()}<div class="card"><div class="actions"><button class="btn" id="pw">Change PIN</button><button class="btn danger" id="lo">Log out</button></div></div>`); bindAppUpdate();
  $('#pw').onclick = changePassword; $('#lo').onclick = logout;
  profileView('tenant', STATE.user.tenant_id, $('#pfbox'), () => myAccount());
  $('#ngive') && ($('#ngive').onclick = () => noticeForm(t.id, t.name, true, m.notice.days));
  $('#nwd') && ($('#nwd').onclick = async () => { if (await confirmBox('Withdraw your notice? You will continue to stay.', 'Withdraw')) { await api(`/api/tenants/${t.id}/notice`, { method: 'DELETE' }).catch(fail); clearSaved(); toast('Notice withdrawn'); route(); } });
  agreementsSection({ id: t.id }, $('#myag')); inspectionsSection({ id: t.id, unit_id: t.unit_id }, $('#myins'));
}

// ================= COMMUNITY & BUILDING =================
const isManager = () => isOwner() || (STATE.user?.role === 'staff' && can('tenants'));
const backTo = () => (STATE.user.role === 'tenant' ? 'community' : 'more');

// ---------- tenant community hub ----------
async function communityHub() {
  setTop(TENANT_TABS().find((t) => t[0] === 'community')[2], { actions: tf('sos') ? '<button id="sosb" style="background:#c62828">SOS</button>' : '' }); $('#sosb') && ($('#sosb').onclick = raiseSos);
  const [notices, polls, posts] = await Promise.all([tf('notices') ? api('/api/notices').catch(() => []) : [], tf('polls') ? api('/api/polls').catch(() => []) : [], tf('board') ? api('/api/posts').catch(() => []) : []]);
  const unread = notices.filter((n) => !n.read_by_me).length; const openPolls = polls.filter((p) => !p.closed && !p.mine.length).length;
  const items = [['notices', '📢', 'Notice board', unread ? `${unread} new` : 'Notices from the owner'], ['polls', '🗳️', 'Polls', openPolls ? `${openPolls} waiting for your vote` : 'Vote on building matters'],
    ['bookings', '📅', 'Book hall & amenities', 'Banquet hall, terrace, guest room…'], ['helpers', '🧹', 'My daily help', 'Maid, cook, driver — entry code & attendance'],
    ['parking', '🚗', 'My parking', 'Your slot and vehicle'], ['board', '🏘️', 'Community board', `Lost & found, for sale, chat${posts.length ? ` · ${posts.filter((p) => p.status === 'open').length} posts` : ''}`],
    ['vacancies', '🏠', 'To-let in the building', 'Empty units — share with friends'], ['repairs', '🔧', 'Repairs', 'Report a problem in your unit'], ['sos', '🚨', 'SOS', 'Emergency alarm to guard & owner']]
    .filter(([h]) => h === 'repairs' || tf({ notices: 'notices', polls: 'polls', bookings: 'bookings', helpers: 'helpers', parking: 'parking', board: 'board', sos: 'sos', vacancies: 'vacancies' }[h]));
  view(`<div class="card" style="padding:4px 14px"><ul class="list">${items.map(([h, ic, t, sub]) => `<li class="tap" onclick="go('${h}')"><div class="avatar">${ic}</div><div class="main"><div class="t">${t}</div><div class="s ${/new|waiting/.test(sub) ? 'red' : ''}">${sub}</div></div><span class="muted">›</span></li>`).join('')}</ul></div>`);
}

// ---------- notices ----------
async function noticesPage() {
  setTop('Notice board', { back: backTo() });
  const list = await api('/api/notices'); const M = isManager();
  view(`${list.map((n) => `<div class="card" ${n.pinned ? 'style="border-color:var(--brand)"' : ''}><h2>${n.pinned ? '📌 ' : ''}${esc(n.title)} ${!n.read_by_me && !M ? '<span class="pill due">new</span>' : ''}</h2>
      ${n.body ? `<div style="white-space:pre-wrap;font-size:15px">${esc(n.body)}</div>` : ''}${n.photo ? `<img class="photo" src="/uploads/${esc(n.photo)}" alt="">` : ''}
      <div class="hint" style="margin-top:8px">${esc(n.created_by)} · ${niceDate(n.created_at.slice(0, 10))} ${n.created_at.slice(11)}</div>
      ${M ? `<div class="actions"><button class="btn small" data-reads="${n.id}">Read by ${n.reads} of ${n.audience}</button><button class="btn small" data-pin="${n.id}" data-p="${n.pinned ? 0 : 1}">${n.pinned ? 'Unpin' : '📌 Pin'}</button><button class="btn small danger" data-del="${n.id}">Delete</button></div>` : ''}</div>`).join('') || '<div class="empty">No notices yet</div>'}
    ${M ? '<button class="btn primary fab" id="addn">+ Notice</button>' : ''}`);
  const unread = list.filter((n) => !n.read_by_me).map((n) => n.id); if (unread.length) api('/api/notices/read', { body: { ids: unread } }).catch(() => {});
  $('#addn') && ($('#addn').onclick = () => formModal({ title: 'New notice', submit: 'Post to all tenants', fields: [{ name: 'title', label: 'Title', req: true, ph: 'e.g. Water supply off on Sunday' }, { name: 'body', label: 'Details', type: 'textarea' }, { name: 'photo', label: 'Photo (optional)', type: 'file' }, { name: 'pinned', label: 'Pin to top', type: 'checkbox' }],
    onSubmit: async (d) => { await api('/api/notices', { body: d }); closeModal(); toast('Posted — tenants are notified'); route(); } }));
  $$('[data-reads]').forEach((b) => (b.onclick = async () => { const r = await api(`/api/notices/${b.dataset.reads}/reads`); openModal(`<h3>Read by</h3><ul class="list">${r.map((x) => `<li><div class="main">${esc(x.name)}</div><span class="muted">${esc(x.read_at)}</span></li>`).join('') || '<li class="muted">Nobody yet</li>'}</ul><div class="actions"><button class="btn primary block" onclick="closeModal()">OK</button></div>`); }));
  $$('[data-pin]').forEach((b) => (b.onclick = async () => { await api('/api/notices/' + b.dataset.pin, { method: 'PUT', body: { pinned: b.dataset.p === '1' } }); route(); }));
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this notice?', 'Delete')) { await api('/api/notices/' + b.dataset.del, { method: 'DELETE' }); route(); } }));
}

// ---------- polls ----------
async function pollsPage() {
  setTop('Polls', { back: backTo() });
  const list = await api('/api/polls'); const M = isManager(); const canVote = STATE.user.role === 'tenant' || M;
  view(`${list.map((p) => {
    const total = p.options.reduce((a, o) => a + (o.votes || 0), 0); const voted = p.mine.length > 0;
    return `<div class="card" data-poll="${p.id}"><h2>${esc(p.question)} ${p.closed ? pill('closed') : ''}</h2>
      <div class="hint" style="margin:-6px 0 10px">${p.multi ? 'Choose one or more' : 'Choose one'}${p.closes_at ? ` · closes ${esc(p.closes_at)}` : ''}${p.anonymous ? ' · anonymous' : ''} · ${p.voters} voted</div>
      ${p.options.map((o, i) => {
        const pct = o.votes != null && total ? Math.round((o.votes / total) * 100) : 0;
        return `<label class="check" style="display:block;border:1px solid ${p.mine.includes(i) ? 'var(--brand)' : 'var(--line)'};border-radius:10px;padding:10px;margin-bottom:6px;cursor:pointer">
          <span style="display:flex;align-items:center;gap:8px">${!p.closed && canVote ? `<input type="${p.multi ? 'checkbox' : 'radio'}" name="o${p.id}" value="${i}" ${p.mine.includes(i) ? 'checked' : ''}>` : ''}<span style="flex:1">${esc(o.text)}</span>${o.votes != null ? `<b>${o.votes}</b> <span class="muted">${pct}%</span>` : ''}</span>
          ${o.votes != null ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}${o.names?.length ? `<div class="hint">${o.names.map(esc).join(', ')}</div>` : ''}</label>`;
      }).join('')}
      <div class="actions">${!p.closed && canVote ? `<button class="btn small primary" data-vote="${p.id}">${voted ? 'Change vote' : 'Vote'}</button>` : ''}${M && !p.closed ? `<button class="btn small" data-close="${p.id}">Close poll</button>` : ''}${M ? `<button class="btn small danger" data-pdel="${p.id}">Delete</button>` : ''}</div></div>`;
  }).join('') || '<div class="empty">No polls yet</div>'}${M ? '<button class="btn primary fab" id="addp">+ Poll</button>' : ''}`);
  $$('[data-vote]').forEach((b) => (b.onclick = async () => {
    const id = b.dataset.vote; const picks = $$(`[name=o${id}]:checked`).map((x) => Number(x.value));
    if (!picks.length) return toast('Choose an option', true);
    try { await api(`/api/polls/${id}/vote`, { body: { options: picks } }); toast('Vote saved'); route(); } catch (e) { fail(e); }
  }));
  $$('[data-close]').forEach((b) => (b.onclick = async () => { await api(`/api/polls/${b.dataset.close}/close`, { method: 'POST' }); route(); }));
  $$('[data-pdel]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this poll and its votes?', 'Delete')) { await api('/api/polls/' + b.dataset.pdel, { method: 'DELETE' }); route(); } }));
  $('#addp') && ($('#addp').onclick = () => formModal({ title: 'New poll', submit: 'Start poll', fields: [{ name: 'question', label: 'Question', req: true, ph: 'e.g. Which colour for the building?' },
    { name: 'options', label: 'Options — one per line', type: 'textarea', ph: 'Cream\nWhite\nLight blue' }, { name: 'multi', label: 'People can choose more than one', type: 'checkbox' },
    { name: 'anonymous', label: 'Anonymous (don\'t show who voted what)', type: 'checkbox' }, { name: 'closes_at', label: 'Closes on (optional)', type: 'datetime-local' }],
    onSubmit: async (d) => { await api('/api/polls', { body: d }); closeModal(); toast('Poll started — tenants are notified'); route(); } }));
}

// ---------- community board ----------
const POSTK = { general: ['💬', 'Chat'], lost: ['🔎', 'Lost'], found: ['📦', 'Found'], sale: ['🏷️', 'For sale / free'], recommend: ['👍', 'Recommendation'] };
let BOARD_KIND = '';
async function boardPage() {
  setTop('Community board', { back: backTo() });
  const list = await api('/api/posts' + (BOARD_KIND ? '?kind=' + BOARD_KIND : ''));
  view(`<div class="seg"><button data-bk="" class="${!BOARD_KIND ? 'on' : ''}">All</button>${Object.entries(POSTK).map(([k, [ic, l]]) => `<button data-bk="${k}" class="${BOARD_KIND === k ? 'on' : ''}">${ic} ${l.split(' ')[0]}</button>`).join('')}</div>
    ${list.map((p) => `<div class="card tap" style="cursor:pointer;${p.status === 'closed' ? 'opacity:.6' : ''}" onclick="go('post/${p.id}')"><div class="hint">${POSTK[p.kind][0]} ${POSTK[p.kind][1]}${p.status === 'closed' ? ' · ' + (p.kind === 'lost' || p.kind === 'found' ? 'returned ✓' : p.kind === 'sale' ? 'sold ✓' : 'closed') : ''}</div>
      <div style="white-space:pre-wrap;margin:4px 0;font-size:15px">${esc(p.text.slice(0, 300))}${p.text.length > 300 ? '…' : ''}</div>${p.photo ? `<img class="photo" src="/uploads/${esc(p.photo)}" alt="" style="max-height:220px;object-fit:cover;width:100%">` : ''}
      <div class="hint" style="margin-top:6px">${esc(p.author)}${p.unit_label ? ' · ' + esc(p.unit_label) : ''} · ${niceDate(p.created_at.slice(0, 10))} · 💬 ${p.comments}</div></div>`).join('') || '<div class="empty">Nothing here yet. Lost something? Selling a cooler? Need a good electrician? Post it.</div>'}
    <button class="btn primary fab" id="addpost">+ Post</button>`);
  $$('[data-bk]').forEach((b) => (b.onclick = () => { BOARD_KIND = b.dataset.bk; route(); }));
  $('#addpost').onclick = () => formModal({ title: 'New post', submit: 'Post', values: { kind: BOARD_KIND || 'general' }, fields: [{ name: 'kind', label: 'Type', type: 'select', options: Object.entries(POSTK).map(([k, [ic, l]]) => [k, `${ic} ${l}`]) },
    { name: 'text', label: 'Write', type: 'textarea', req: true, ph: 'e.g. Lost a black wallet near the stairs this morning' }, { name: 'photo', label: 'Photo (optional)', type: 'file' }],
    onSubmit: async (d) => { await api('/api/posts', { body: d }); closeModal(); route(); } });
}
async function postPage(id) {
  const p = await api('/api/posts/' + id);
  setTop(POSTK[p.kind][1], { back: 'board' });
  view(`<div class="card"><div class="hint">${esc(p.author)}${p.unit_label ? ' · ' + esc(p.unit_label) : ''} · ${niceDate(p.created_at.slice(0, 10))} ${p.created_at.slice(11)} ${p.status === 'closed' ? pill('closed') : ''}</div>
      <div style="white-space:pre-wrap;margin:8px 0;font-size:16px">${esc(p.text)}</div>${p.photo ? `<a href="/uploads/${esc(p.photo)}" target="_blank"><img class="photo" src="/uploads/${esc(p.photo)}" alt=""></a>` : ''}
      ${p.can_delete ? `<div class="actions">${p.status !== 'closed' ? `<button class="btn small" id="pclose">${p.kind === 'lost' || p.kind === 'found' ? 'Returned ✓' : p.kind === 'sale' ? 'Sold ✓' : 'Close'}</button>` : ''}<button class="btn small danger" id="pdel">Delete</button></div>` : ''}</div>
    <div class="card"><h2>Replies</h2><div class="thread">${p.comments.map((c) => `<div class="msg"><div class="who">${esc(c.author)} · ${esc(c.created_at.slice(11))} ${niceDate(c.created_at.slice(0, 10))}</div>${esc(c.text)}</div>`).join('') || '<div class="muted">No replies yet</div>'}</div>
      <form id="cf" class="row" style="margin-top:8px"><input name="text" placeholder="Write a reply…" style="flex:1"><button class="btn primary">Send</button></form></div>`);
  $('#cf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/api/posts/${p.id}/comments`, { body: readForm(e.target) }); route(); } catch (err) { fail(err); } };
  $('#pclose') && ($('#pclose').onclick = async () => { await api(`/api/posts/${p.id}/close`, { method: 'POST' }); route(); });
  $('#pdel') && ($('#pdel').onclick = async () => { if (await confirmBox('Delete this post?', 'Delete')) { await api('/api/posts/' + p.id, { method: 'DELETE' }); go('board'); } });
}

// ---------- SOS ----------
async function raiseSos() {
  const kinds = [['Medical', '🚑'], ['Fire', '🔥'], ['Theft / intruder', '🚓'], ['Lift stuck', '🛗'], ['Other emergency', '🚨']];
  const s = openModal(`<h3 class="red">🚨 Send SOS?</h3><p>The guard, the owner and all staff get an alarm with your name, flat and phone number.</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${kinds.map(([k, ic]) => `<button class="btn" data-sk="${esc(k)}" style="min-height:64px;flex-direction:column;border-color:var(--red)"><span style="font-size:22px">${ic}</span>${esc(k)}</button>`).join('')}</div>
    <input id="sosnote" placeholder="Note (optional) e.g. 2nd floor, back side" style="margin-top:10px"><p class="hint">In danger to life, also call <a href="tel:112">112</a>.</p>
    <div class="actions"><button class="btn block" onclick="closeModal()">Cancel</button></div>`);
  $$('[data-sk]', s).forEach((b) => (b.onclick = async () => {
    try { const r = await api('/api/sos', { body: { kind: b.dataset.sk, note: $('#sosnote').value } }); closeModal(); toast(r.again ? 'SOS already sent — help is being alerted' : 'SOS sent — guard and owner are alerted'); go('sos'); } catch (e) { fail(e); }
  }));
}
async function sosPage() {
  const responder = STATE.user.role !== 'tenant';
  setTop('SOS', { back: backTo() });
  const list = await api('/api/sos' + (responder ? '?all=1' : ''));
  view(`<button class="btn block" id="raise" style="background:#c62828;color:#fff;border:0;min-height:64px;font-size:20px;margin-bottom:14px">🚨 Send SOS</button>
    <div class="card" style="padding:4px 14px"><ul class="list">${list.map((x) => `<li><div class="main"><div class="t">${esc(x.kind)} · ${esc(x.name)} ${pill(x.status === 'open' ? 'urgent' : x.status === 'acked' ? 'in_progress' : 'resolved')}</div>
      <div class="s">${esc(x.unit_label)} · ${esc(x.created_at)}${x.note ? ' · ' + esc(x.note) : ''}${x.acked_by ? ` · taken by ${esc(x.acked_by)} ${esc((x.acked_at || '').slice(11))}` : ''}${x.resolved_by ? ` · resolved by ${esc(x.resolved_by)}` : ''}</div></div>
      ${x.status !== 'resolved' ? `<div style="display:flex;flex-direction:column;gap:4px">${responder && x.phone ? `<a class="btn small" href="tel:+91${esc(x.phone)}">Call</a>` : ''}${responder && x.status === 'open' ? `<button class="btn small primary" data-ack="${x.id}">I'm going</button>` : ''}<button class="btn small" data-res="${x.id}">Resolved</button></div>` : ''}</li>`).join('') || '<li class="empty">No SOS alerts</li>'}</ul></div>`);
  $('#raise').onclick = raiseSos;
  $$('[data-ack]').forEach((b) => (b.onclick = async () => { await api(`/api/sos/${b.dataset.ack}/ack`, { method: 'POST' }).catch(fail); route(); }));
  $$('[data-res]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Mark this SOS as resolved?', 'Resolved')) { await api(`/api/sos/${b.dataset.res}/resolve`, { method: 'POST' }).catch(fail); route(); } }));
}
// Owner & staff: loud full-screen alarm while an SOS is open and not yet taken
let SOSW = null; const SOS_SEEN = new Set(); let SOS_AUDIO = null;
function alarm(on) {
  if (!on) { if (SOS_AUDIO) { clearInterval(SOS_AUDIO.t); SOS_AUDIO.ctx.close().catch(() => {}); SOS_AUDIO = null; } return; }
  if (SOS_AUDIO) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const beep = () => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = 'square'; o.frequency.value = 880; g.gain.value = 0.25; o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.35); navigator.vibrate?.([400, 200, 400]); };
    beep(); SOS_AUDIO = { ctx, t: setInterval(beep, 900) };
  } catch { /* no audio */ }
}
function startSosWatch() {
  if (SOSW) return;
  const check = async () => {
    if (!STATE.user || STATE.user.role === 'tenant') { clearInterval(SOSW); SOSW = null; alarm(false); return; }
    const list = await api('/api/sos').catch(() => null); if (!list || OFFLINE) return;
    const fresh = list.filter((x) => x.status === 'open' && !SOS_SEEN.has(x.id) && x.user_id !== STATE.user.id);
    if (!fresh.length) return;
    const x = fresh[0]; SOS_SEEN.add(x.id); alarm(true);
    const s = openModal(`<div style="background:#c62828;color:#fff;margin:-18px -16px 0;padding:22px 16px;border-radius:18px 18px 0 0;text-align:center"><div style="font-size:44px">🚨</div><div style="font-size:24px;font-weight:800">SOS — ${esc(x.kind)}</div>
      <div style="font-size:18px;margin-top:6px">${esc(x.name)} · ${esc(x.unit_label)}</div>${x.note ? `<div style="margin-top:4px">${esc(x.note)}</div>` : ''}<div style="opacity:.85;margin-top:4px">${esc(x.created_at.slice(11))}</div></div>
      <div class="actions" style="margin-top:14px">${x.phone ? `<a class="btn" href="tel:+91${esc(x.phone)}" style="flex:1">📞 Call</a>` : ''}<button class="btn primary" id="sack" style="flex:1">I'm going</button></div>
      <button class="btn block" id="sclose" style="margin-top:8px">Silence</button>`);
    $('#sack', s).onclick = async () => { alarm(false); await api(`/api/sos/${x.id}/ack`, { method: 'POST' }).catch(() => {}); closeModal(); go('sos'); };
    $('#sclose', s).onclick = () => { alarm(false); closeModal(); };
  };
  SOSW = setInterval(check, 10000); check();
}

// ---------- daily help ----------
const HELP_KINDS = ['Maid', 'Cook', 'Driver', 'Nanny', 'Milkman', 'Newspaper', 'Car cleaner', 'Tutor', 'Gardener', 'Other'];
const HICON = { Maid: '🧹', Cook: '🍳', Driver: '🚗', Nanny: '👶', Milkman: '🥛', Newspaper: '📰', 'Car cleaner': '🧽', Tutor: '📚', Gardener: '🌱', Other: '👤' };
function helperCard(h) {
  const s = openModal(`<h3>${HICON[h.kind] || '👤'} Daily help</h3><div class="pf-head"><div class="pf-photo" style="width:72px;height:72px;font-size:24px">${h.photo ? `<img src="/uploads/${esc(h.photo)}" alt="">` : esc(initials(h.name))}</div>
    <div><div style="font-size:19px;font-weight:700">${esc(h.name)}</div><div class="muted">${esc(h.kind)} · works in ${h.unit_labels.map(esc).join(', ') || '—'}</div>${h.inside ? `<div class="green">Inside since ${esc(h.in_since.slice(11))}</div>` : ''}</div></div>
    <div class="actions" style="margin-top:14px"><button class="btn block" onclick="closeModal()" style="flex:1">Close</button><button class="btn primary" id="hio" style="flex:2">${h.inside ? 'Mark OUT' : 'Let IN'}</button></div>`);
  $('#hio', s).onclick = async () => { try { await api(`/api/helpers/${h.id}/${h.inside ? 'out' : 'in'}`, { method: 'POST' }); closeModal(); toast(`${h.name} ${h.inside ? 'out' : 'in'}`); route(); } catch (e) { fail(e); } };
}
async function helpersPage() {
  const gateSide = STATE.user.role !== 'tenant';
  setTop(gateSide ? 'Daily help' : 'My daily help', { back: gateSide ? (isOwner() ? 'more' : 'gate') : 'community' });
  const list = await api('/api/helpers');
  view(`${gateSide ? '<input id="hq" type="search" placeholder="Search name, work or flat" style="margin-bottom:12px">' : '<p class="hint" style="margin-top:0">Add your maid, cook, driver or milkman. They get a permanent 6-digit code to show at the gate, and you get notified when they come in. Same person working in other flats? Just add them with the same mobile number.</p>'}
    <div class="card" style="padding:4px 14px"><ul class="list" id="hl">${list.map((h) => `<li data-s="${esc((h.name + ' ' + h.kind + ' ' + h.unit_labels.join(' ')).toLowerCase())}"><div class="avatar-wrap"><div class="avatar">${h.photo ? `<img src="/uploads/${esc(h.photo)}" alt="">` : HICON[h.kind] || '👤'}</div></div>
      <div class="main tap" data-att="${h.id}"><div class="t">${esc(h.name)} ${h.inside ? '<span class="pill paid">inside</span>' : ''}</div><div class="s">${esc(h.kind)}${gateSide ? ' · ' + (h.unit_labels.map(esc).join(', ') || 'no flat') : ''} · code <b>${esc(h.code)}</b>${h.today.length ? ` · today ${h.today.map((x) => `${x.in_at.slice(11)}–${x.out_at ? x.out_at.slice(11) : '…'}`).join(', ')}` : ''}</div></div>
      ${gateSide ? `<button class="btn small ${h.inside ? '' : 'primary'}" data-io="${h.id}" data-dir="${h.inside ? 'out' : 'in'}">${h.inside ? 'Out' : 'In'}</button>` : `<button class="btn small" data-hsh="${h.id}">Share code</button>`}</li>`).join('') || '<li class="empty">No daily help added</li>'}</ul></div>
    <button class="btn primary fab" id="addh">+ Add</button>`);
  $('#hq') && ($('#hq').oninput = (e) => { const q = e.target.value.toLowerCase(); $$('#hl li[data-s]').forEach((li) => (li.hidden = !li.dataset.s.includes(q))); });
  $$('[data-io]').forEach((b) => (b.onclick = async () => { try { await api(`/api/helpers/${b.dataset.io}/${b.dataset.dir}`, { method: 'POST' }); route(); } catch (e) { fail(e); } }));
  $$('[data-hsh]').forEach((b) => (b.onclick = () => { const h = list.find((x) => String(x.id) === b.dataset.hsh); shareHelperCode(h); }));
  $$('[data-att]').forEach((el) => (el.onclick = () => helperAttendance(list.find((x) => String(x.id) === el.dataset.att), gateSide)));
  $('#addh').onclick = async () => {
    const units = gateSide ? await gateUnits() : null;
    formModal({ title: 'Add daily help', submit: 'Add', values: { kind: 'Maid' }, fields: [{ name: 'name', label: 'Name', req: true }, { name: 'phone', label: 'Mobile', type: 'tel', hint: 'Same mobile = same person across flats' },
      { name: 'kind', label: 'Work', type: 'select', options: HELP_KINDS.map((k) => [k, `${HICON[k]} ${k}`]) }, { name: 'photo', label: 'Photo', type: 'file', capture: true },
      ...(units ? [{ legend: 'Works in', fields: units.map((u) => ({ name: 'u' + u.id, label: `${u.pname} – ${u.name}${u.tenant ? ' · ' + u.tenant : ''}`, type: 'checkbox' })) }] : [])],
      onSubmit: async (d) => {
        if (units) d.unit_ids = units.filter((u) => d['u' + u.id]).map((u) => u.id);
        const h = await api('/api/helpers', { body: d }); closeModal();
        const s2 = openModal(`<h3>${esc(h.name)} added</h3><p>Their gate code:</p><p style="font-size:40px;font-weight:800;letter-spacing:8px;text-align:center;margin:4px 0">${esc(h.code)}</p><p class="hint" style="text-align:center">Works for every flat they serve. Same code every day.</p>
          <div class="actions">${h.phone ? '<button class="btn wa" id="hs">Send on WhatsApp</button>' : ''}<button class="btn primary" style="flex:1" id="hok">Done</button></div>`);
        $('#hs', s2) && ($('#hs', s2).onclick = () => shareHelperCode(h)); $('#hok', s2).onclick = () => { closeModal(); route(); };
      } });
  };
}
function shareHelperCode(h) {
  const text = `Namaste ${h.name}, your gate entry code for ${STATE.business} is *${h.code}*. Show it to the guard every time you come.`;
  if (h.phone) window.open(`https://wa.me/91${h.phone}?text=${encodeURIComponent(text)}`, '_blank'); else share(text);
}
async function helperAttendance(h, gateSide, month) {
  month = month || thisMonth();
  const r = await api(`/api/helpers/${h.id}/attendance?month=${month}`);
  const [y, m] = month.split('-').map(Number); const dim = new Date(y, m, 0).getDate(); const first = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const cells = [...Array(first).fill('<div></div>'), ...Array.from({ length: dim }, (_, i) => { const d = `${month}-${pad(i + 1)}`; const x = r.days[d];
    return `<div title="${x ? x.map((v) => `${v.in}–${v.out || '…'}`).join(', ') : ''}" style="aspect-ratio:1;border-radius:8px;display:grid;place-items:center;font-size:13px;${x ? 'background:var(--green);color:#fff;font-weight:700' : d < todayStr() ? 'background:var(--red-2);color:var(--red)' : 'background:var(--bg)'}">${i + 1}</div>`; })];
  const s = openModal(`<h3>${esc(h.name)} · ${monthName(month)}</h3><div class="row" style="margin-bottom:8px"><button class="btn small" id="pm">‹</button><div style="flex:1;text-align:center"><b>${r.present}</b> days present</div><button class="btn small" id="nm">›</button></div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;font-size:11px;text-align:center;color:var(--muted)">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<div>${x}</div>`).join('')}${cells.join('')}</div>
    <ul class="list" style="margin-top:10px">${Object.entries(r.days).reverse().slice(0, 10).map(([d, v]) => `<li><div class="main">${niceDate(d)}</div><span class="muted">${v.map((x) => `${x.in}–${x.out || '…'}`).join(', ')}</span></li>`).join('')}</ul>
    <div class="actions">${gateSide && isOwner() ? '<button class="btn small danger" id="hdel">Remove</button>' : !gateSide ? '<button class="btn small danger" id="hrm">Remove from my flat</button>' : ''}<button class="btn small" id="hnc">New code</button><button class="btn primary" style="flex:1" onclick="closeModal()">Close</button></div>`);
  const shift = (n) => { const d = new Date(y, m - 1 + n, 1); helperAttendance(h, gateSide, `${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };
  $('#pm', s).onclick = () => shift(-1); $('#nm', s).onclick = () => shift(1);
  $('#hnc', s).onclick = async () => { if (await confirmBox(`Give ${h.name} a new code? The old one stops working.`, 'New code')) { const r2 = await api(`/api/helpers/${h.id}/newcode`, { method: 'POST' }); toast('New code: ' + r2.code); route(); } };
  $('#hrm', s) && ($('#hrm', s).onclick = async () => { closeModal(); if (await confirmBox(`Stop ${h.name} from coming to your flat?`, 'Remove')) { await api(`/api/helpers/${h.id}?unit=mine`, { method: 'DELETE' }); route(); } });
  $('#hdel', s) && ($('#hdel', s).onclick = async () => { closeModal(); if (await confirmBox(`Remove ${h.name} completely? Their code stops working.`, 'Remove')) { await api(`/api/helpers/${h.id}`, { method: 'DELETE' }); route(); } });
}

// ---------- parking ----------
async function vehicleSearch() {
  const s = openModal(`<h3>🚗 Find a vehicle</h3><input id="vq" placeholder="Type part of the number, e.g. 1234" autocomplete="off" style="font-size:20px;letter-spacing:2px"><ul class="list" id="vr" style="margin-top:8px"></ul><div class="actions"><button class="btn block" onclick="closeModal()">Close</button></div>`);
  let t; $('#vq', s).focus();
  $('#vq', s).oninput = (e) => { clearTimeout(t); t = setTimeout(async () => { const r = await api('/api/vehicles/search?q=' + encodeURIComponent(e.target.value)).catch(() => []);
    $('#vr', s).innerHTML = r.map((x) => `<li><div class="main"><div class="t">${esc(x.vehicle_no)} · ${esc(x.who)}</div><div class="s">${esc(x.where)} · ${esc(x.type)}</div></div>${x.phone ? `<a class="btn small" href="tel:+91${esc(x.phone)}">Call</a>` : ''}</li>`).join('') || (e.target.value.length >= 3 ? '<li class="muted">Not found — not a resident vehicle</li>' : ''); }, 250); };
}
async function parkingPage() {
  const tenant = STATE.user.role === 'tenant';
  setTop(tenant ? 'My parking' : 'Parking', { back: tenant ? 'community' : 'more', actions: tenant ? '' : '<button id="vs">Find vehicle</button>' });
  const list = await api('/api/parking');
  view(`<div class="card" style="padding:4px 14px"><ul class="list">${list.map((x) => `<li><div class="avatar">${x.kind === 'Bike' ? '🏍️' : '🚗'}</div><div class="main"><div class="t">${esc(x.name)}${x.pname ? ' · ' + esc(x.pname) : ''}</div>
      <div class="s">${x.vehicle_no ? `<b>${esc(x.vehicle_no)}</b> · ` : ''}${tenant ? '' : (x.unit_label ? esc(x.unit_label) + (x.tenant ? ' · ' + esc(x.tenant.name) : '') : '<span class="green">free</span>')}${x.notes ? ' · ' + esc(x.notes) : ''}</div></div>
      ${isOwner() || tenant ? `<button class="btn small" data-ps="${x.id}">Edit</button>` : ''}</li>`).join('') || `<li class="empty">${tenant ? 'No parking slot given to your flat' : 'No parking slots yet'}</li>`}</ul></div>
    ${isOwner() ? '<button class="btn primary fab" id="addps">+ Slot</button>' : ''}`);
  $('#vs') && ($('#vs').onclick = vehicleSearch);
  const form = async (x) => {
    if (tenant) return formModal({ title: `Vehicle in ${x.name}`, values: x, fields: [{ name: 'vehicle_no', label: 'Vehicle number', ph: 'RJ14 AB 1234' }], onSubmit: async (d) => { await api('/api/parking/' + x.id, { method: 'PUT', body: d }); closeModal(); route(); } });
    const [props, units] = await Promise.all([api('/api/properties'), gateUnits()]);
    const s = formModal({ title: x ? `Edit ${x.name}` : 'Add parking slot', values: x || { kind: 'Car' }, fields: [{ name: 'name', label: 'Slot name / number', req: true, ph: 'e.g. P-1, Basement 4' },
      { name: 'kind', label: 'For', type: 'select', options: [['Car', '🚗 Car'], ['Bike', '🏍️ Bike'], ['Other', 'Other']] }, { name: 'property_id', label: 'Building', type: 'select', options: [['', '—'], ...props.map((p) => [p.id, p.name])] },
      { name: 'unit_id', label: 'Given to flat', type: 'select', options: [['', '— Free —'], ...units.map((u) => [u.id, `${u.pname} – ${u.name}${u.tenant ? ' · ' + u.tenant : ''}`])] }, { name: 'vehicle_no', label: 'Vehicle number' }, { name: 'notes', label: 'Notes' }],
      extra: x ? '<button type="button" class="btn small danger" id="psdel">Delete slot</button>' : '',
      onSubmit: async (d) => { await api('/api/parking' + (x ? '/' + x.id : ''), { method: x ? 'PUT' : 'POST', body: d }); closeModal(); route(); } });
    $('#psdel', s) && ($('#psdel', s).onclick = async () => { closeModal(); if (await confirmBox('Delete this slot?', 'Delete')) { await api('/api/parking/' + x.id, { method: 'DELETE' }); route(); } });
  };
  $$('[data-ps]').forEach((b) => (b.onclick = () => form(list.find((x) => String(x.id) === b.dataset.ps))));
  $('#addps') && ($('#addps').onclick = () => form(null));
}

// ---------- hall & amenity booking ----------
let BK_TAB = 'book';
async function bookingsPage() {
  const M = isManager();
  setTop('Hall & amenity booking', { back: backTo() });
  const [amen, mine] = await Promise.all([api('/api/amenities' + (isOwner() ? '?all=1' : '')), api('/api/bookings' + (M ? '' : ''))]);
  if (M && BK_TAB === 'book') BK_TAB = 'requests';
  const priceTxt = (a) => (a.charge ? `${rs(a.charge)} ${a.charge_per === 'hour' ? 'per hour' : 'per booking'}` : 'Free');
  const bkRow = (b) => `<li><div class="main"><div class="t" style="white-space:normal">${esc(b.amenity)} · ${niceDate(b.date)} ${esc(b.start)}–${esc(b.end)} ${pill(b.status === 'approved' ? 'confirmed' : b.status)}</div>
    <div class="s">${M ? esc(b.booked_by) + (b.unit_label ? ' · ' + esc(b.unit_label) : '') + ' · ' : ''}${b.people ? b.people + ' people · ' : ''}${esc(b.purpose || '')}${b.charge ? ` · ${rs(b.charge)}` : ''}${b.note ? ' · ' + esc(b.note) : ''}</div></div>
    <div style="display:flex;flex-direction:column;gap:4px">${M && b.status === 'pending' ? `<button class="btn small primary" data-bap="${b.id}">Approve</button><button class="btn small" data-brj="${b.id}">Reject</button>` : ''}${['pending', 'approved'].includes(b.status) && b.date >= todayStr() ? `<button class="btn small" data-bcx="${b.id}">Cancel</button>` : ''}</div></li>`;
  let body = '';
  if (M) {
    const sets = { requests: mine.filter((b) => b.status === 'pending'), upcoming: mine.filter((b) => b.status === 'approved' && b.date >= todayStr()).reverse(), all: mine };
    body = `<div class="seg">${[['requests', `Requests (${sets.requests.length})`], ['upcoming', 'Upcoming'], ['all', 'All'], ['manage', 'Amenities']].map(([k, l]) => `<button data-bt="${k}" class="${BK_TAB === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (BK_TAB === 'manage') body += `<div class="card" style="padding:4px 14px"><ul class="list">${amen.map((a) => `<li><div class="main"><div class="t">${esc(a.name)} ${a.active ? '' : pill('off')}</div><div class="s">${esc(a.open_from)}–${esc(a.open_to)} · ${priceTxt(a)}${a.needs_approval ? ' · needs approval' : ''}${a.max_hours ? ` · max ${a.max_hours}h` : ''}</div></div>${isOwner() ? `<button class="btn small" data-aed="${a.id}">Edit</button>` : ''}</li>`).join('') || '<li class="empty">Add your banquet hall, terrace, guest room, community hall…</li>'}</ul></div>${isOwner() ? '<button class="btn primary fab" id="adda">+ Amenity</button>' : ''}`;
    else body += `<div class="card" style="padding:4px 14px"><ul class="list">${sets[BK_TAB].map(bkRow).join('') || '<li class="empty">Nothing here</li>'}</ul></div><button class="btn primary fab" id="bookfor">+ Book</button>`;
  } else {
    body = `${amen.map((a) => `<div class="card"><h2>${esc(a.name)} <button class="btn small primary" data-book="${a.id}">Book</button></h2>${a.description ? `<div style="font-size:14px">${esc(a.description)}</div>` : ''}
        <div class="hint">${esc(a.open_from)}–${esc(a.open_to)} · ${priceTxt(a)}${a.max_hours ? ` · up to ${a.max_hours} hours` : ''}${a.needs_approval ? ' · owner approves' : ''}</div>${a.rules ? `<div class="hint" style="white-space:pre-wrap">Rules: ${esc(a.rules)}</div>` : ''}</div>`).join('') || '<div class="empty">Nothing to book yet</div>'}
      <h3 style="font-size:15px;margin:16px 2px 8px">My bookings</h3><div class="card" style="padding:4px 14px"><ul class="list">${mine.map(bkRow).join('') || '<li class="empty">No bookings</li>'}</ul></div>`;
  }
  view(body);
  $$('[data-bt]').forEach((b) => (b.onclick = () => { BK_TAB = b.dataset.bt; route(); }));
  const act = (sel, a, note) => $$(sel).forEach((b) => (b.onclick = async () => {
    let n = '';
    if (note) { n = prompt(note) ?? null; if (n === null) return; }
    else if (a === 'cancel' && !(await confirmBox('Cancel this booking?', 'Cancel booking'))) return;
    try { await api(`/api/bookings/${b.dataset[Object.keys(b.dataset)[0]]}/${a}`, { body: { note: n } }); route(); } catch (e) { fail(e); }
  }));
  act('[data-bap]', 'approve'); act('[data-brj]', 'reject', 'Reason (the tenant will see this)'); act('[data-bcx]', 'cancel');
  $$('[data-book]').forEach((b) => (b.onclick = () => bookForm(amen.find((a) => String(a.id) === b.dataset.book))));
  $('#bookfor') && ($('#bookfor').onclick = async () => { const ts = await api('/api/tenants'); const a = amen.filter((x) => x.active); if (!a.length) return toast('Add an amenity first', true); bookForm(a[0], ts, a); });
  $$('[data-aed]').forEach((b) => (b.onclick = () => amenityForm(amen.find((a) => String(a.id) === b.dataset.aed))));
  $('#adda') && ($('#adda').onclick = () => amenityForm(null));
}
function bookForm(a, tenants, amenList) {
  const s = formModal({ title: `Book ${a.name}`, submit: 'Book', values: { amenity_id: a.id, date: todayStr(), start: a.open_from > '10:00' ? a.open_from : '10:00', end: '12:00' },
    fields: [...(amenList ? [{ name: 'amenity_id', label: 'What', type: 'select', options: amenList.map((x) => [x.id, x.name]) }, { name: 'tenant_id', label: 'For', type: 'select', options: [['', '— Owner / building use —'], ...tenants.map((t) => [t.id, `${t.name} · ${t.unit_label}`])] }] : []),
      { name: 'date', label: 'Date', type: 'date' }, { legend: 'Time', cols: true, fields: [{ name: 'start', label: 'From', type: 'time' }, { name: 'end', label: 'To', type: 'time' }] },
      { name: 'people', label: 'Expected guests', type: 'number', step: 1 }, { name: 'purpose', label: 'Purpose', ph: 'e.g. Birthday party' }],
    extra: `<div id="cal" class="hint"></div><p class="hint">Open ${esc(a.open_from)}–${esc(a.open_to)}.${a.charge ? ` Charge ${rs(a.charge)} ${a.charge_per === 'hour' ? 'per hour' : 'per booking'}, added to the rent account.` : ''}</p>`,
    onSubmit: async (d) => { if (!amenList) d.amenity_id = a.id; const r = await api('/api/bookings', { body: d }); closeModal(); toast(r.status === 'pending' ? 'Request sent — owner will approve' : `Booked${r.charge ? ` · ${rs(r.charge)} added to account` : ''}`); route(); } });
  const showCal = async () => {
    const id = $('[name=amenity_id]', s)?.value || a.id; const date = $('[name=date]', s).value;
    const c = await api(`/api/amenities/${id}/calendar?from=${date}`).catch(() => []);
    $('#cal', s).innerHTML = c.length ? `<b>Already booked on this day:</b> ${c.map((x) => `${x.start}–${x.end} (${esc(x.who)}${x.status === 'pending' ? ', pending' : ''})`).join(' · ')}` : 'Free all day on this date ✓';
  };
  $('[name=date]', s).onchange = showCal; $('[name=amenity_id]', s) && ($('[name=amenity_id]', s).onchange = showCal); showCal();
}
function amenityForm(a) {
  formModal({ title: a ? `Edit ${a.name}` : 'Add amenity', values: a || { open_from: '08:00', open_to: '22:00', charge_per: 'booking', needs_approval: true, active: true },
    fields: [{ name: 'name', label: 'Name', req: true, ph: 'e.g. Banquet hall, Terrace, Guest room' }, { name: 'description', label: 'Description', type: 'textarea' },
      { legend: 'Timing', cols: true, fields: [{ name: 'open_from', label: 'Open from', type: 'time' }, { name: 'open_to', label: 'Open till', type: 'time' }, { name: 'max_hours', label: 'Max hours per booking (0 = no limit)', type: 'number', full: true }] },
      { legend: 'Charges', cols: true, fields: [{ name: 'charge', label: 'Charge ₹', type: 'number' }, { name: 'charge_per', label: 'Per', type: 'select', options: [['booking', 'Booking'], ['hour', 'Hour']] }] },
      { name: 'rules', label: 'Rules', type: 'textarea', ph: 'e.g. No loud music after 10 pm. Clean up after use.' },
      { name: 'needs_approval', label: 'I approve each booking', type: 'checkbox' }, { name: 'active', label: 'Open for booking', type: 'checkbox' }],
    onSubmit: async (d) => { await api('/api/amenities' + (a ? '/' + a.id : ''), { method: a ? 'PUT' : 'POST', body: d }); closeModal(); toast('Saved'); route(); } });
}

// ---------- push notifications ----------
async function pushPage() {
  setTop('Push notifications', { back: 'more' });
  const p = await api('/api/push');
  view(`<div class="card"><h2>Status ${p.configured ? pill('connected') : '<span class="pill due">not connected</span>'}</h2>
    <dl class="kv"><dt>Firebase project</dt><dd>${esc(p.project_id) || '—'}</dd><dt>Phones registered</dt><dd>${p.devices}</dd><dt>Your phones</dt><dd>${p.my_devices}</dd></dl>
    <p class="hint">Sends alerts to phones with the Kiraya Android app, even when it's closed: someone at the gate, SOS, payments, new bills, repairs, notices, bookings.</p>
    ${p.configured ? '<div class="actions"><button class="btn primary" id="ptest">Send me a test</button><button class="btn danger" id="pdel">Turn off</button></div>' : ''}</div>
    <div class="card"><h2>${p.configured ? 'Replace key' : 'Set up (one time, free)'}</h2>
    <ol style="padding-left:20px;line-height:1.7;margin:0 0 12px;font-size:14.5px">
      <li>On a computer open <b>console.firebase.google.com</b> → <b>Create a project</b> named Kiraya (Google Analytics not needed).</li>
      <li>Click the <b>Android</b> icon to add an app. Package name: <b>app.kiraya.rent</b>. Download <b>google-services.json</b>.</li>
      <li>In GitHub (repo Kiraya → Settings → Secrets → Actions) add a secret <b>GOOGLE_SERVICES_JSON</b> and paste the whole file. Then run the Android app build again and install the new app.</li>
      <li>In Firebase: <b>Project settings → Service accounts → Generate new private key</b>. Open the downloaded file, copy everything and paste it below.</li></ol>
    <form id="pf"><textarea name="service_account" placeholder='{ "type": "service_account", "project_id": … }' style="min-height:120px;font-family:monospace;font-size:12px"></textarea><button class="btn primary block" style="margin-top:8px">Save key</button></form></div>`);
  $('#pf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/api/push', { method: 'PUT', body: readForm(e.target) }); toast('Connected to ' + r.project_id); route(); } catch (err) { fail(err); } };
  $('#ptest') && ($('#ptest').onclick = async () => { try { await api('/api/push/test', { method: 'POST' }); toast('Sent — check your phone'); } catch (e) { fail(e); } });
  $('#pdel') && ($('#pdel').onclick = async () => { if (await confirmBox('Turn off push notifications?', 'Turn off')) { await api('/api/push', { method: 'DELETE' }); route(); } });
}
/** In the Android app: hand the phone's push token to the server for the logged-in user. */
let PUSH_TRIES = 0;
function registerPush() {
  const k = window.KirayaApp; if (!k || typeof k.pushToken !== 'function' || !STATE.user) return;
  const token = k.pushToken();
  const key = `${STATE.user.id}:${token}`;
  if (!token) { if (PUSH_TRIES++ < 6) setTimeout(registerPush, 5000); return; }
  let last = ''; try { last = localStorage.getItem('kiraya_push') || ''; } catch { /* ignore */ }
  if (last === key) return;
  api('/api/push/register', { body: { token } }).then(() => { try { localStorage.setItem('kiraya_push', key); } catch { /* ignore */ } }).catch(() => {});
}


// ---------- vacant units: photos, details, To-let brochure ----------
const listingTitle = (v) => `${v.kind ? v.kind + ' · ' : ''}${v.pname} – ${v.name}`;
const listingChips = (v) => [v.size_sqft ? `${v.size_sqft} sq ft` : '', v.floor ? `Floor: ${v.floor}` : '', v.furnishing, v.available_from && v.available_from > todayStr() ? `From ${niceDate(v.available_from)}` : 'Available now'].filter(Boolean);
function shareListing(v) {
  const text = [`🏠 *TO LET* — ${listingTitle(v)}`, `Rent ${rs(v.rent)}/month${v.deposit ? ` · Deposit ${rs(v.deposit)}` : ''}`, listingChips(v).join(' · '),
    v.features ? `Features: ${v.features}` : '', v.preferred ? `Preferred: ${v.preferred}` : '', v.listing_desc || '', v.address ? `Address: ${v.pname}, ${v.address}` : '',
    `Contact: ${v.contact.name}${v.contact.phone ? ' ' + v.contact.phone : ''}`].filter(Boolean).join('\n');
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}
function photoViewer(photos, start) {
  let i = start || 0;
  const draw = () => {
    const p = photos[i];
    const s = openModal(`<div style="position:relative;margin:-18px -16px 0;background:#000;border-radius:18px 18px 0 0;text-align:center">
      <img src="/uploads/${esc(p.file)}" alt="" style="max-width:100%;max-height:70vh;display:block;margin:0 auto">
      ${photos.length > 1 ? `<button class="icon-btn" id="pv" style="position:absolute;left:4px;top:45%;color:#fff;font-size:32px">‹</button><button class="icon-btn" id="nx" style="position:absolute;right:4px;top:45%;color:#fff;font-size:32px">›</button>` : ''}</div>
      <div class="row" style="margin-top:10px"><div class="grow" style="flex:1">${esc(p.caption || '')}</div><span class="muted">${i + 1} / ${photos.length}</span></div>
      <div class="actions"><button class="btn primary block" onclick="closeModal()">Close</button></div>`);
    $('#pv', s) && ($('#pv', s).onclick = () => { i = (i - 1 + photos.length) % photos.length; draw(); });
    $('#nx', s) && ($('#nx', s).onclick = () => { i = (i + 1) % photos.length; draw(); });
  };
  draw();
}
async function vacanciesPage() {
  const tenant = STATE.user.role === 'tenant';
  setTop(tenant ? 'To-let in the building' : 'Vacant units & photos', { back: tenant ? 'community' : 'more' });
  const list = await api('/api/vacancies');
  view(`${tenant ? '<p class="hint" style="margin-top:0">Know someone looking for a place? Share these with them.</p>' : '<p class="hint" style="margin-top:0">Add photos and details for each empty unit, then share the To-let brochure (photos included) on WhatsApp.</p>'}
    ${list.map((v) => `<div class="card" style="padding:0;overflow:hidden">
      ${v.cover ? `<img src="/uploads/${esc(v.cover)}" alt="" data-pv="${v.id}" style="width:100%;height:210px;object-fit:cover;display:block;cursor:pointer">`
        : `<div style="height:110px;display:grid;place-items:center;background:var(--bg);color:var(--muted)">${v.can_manage ? '📷 No photos yet' : 'No photos'}</div>`}
      ${v.photos.length > 1 ? `<div style="display:flex;gap:6px;overflow-x:auto;padding:6px 6px 0">${v.photos.slice(1, 12).map((p, i) => `<img src="/uploads/${esc(p.file)}" alt="" loading="lazy" data-pv="${v.id}" data-i="${i + 1}" style="width:72px;height:56px;object-fit:cover;border-radius:6px;flex:none;cursor:pointer">`).join('')}</div>` : ''}
      <div style="padding:12px 14px"><div style="font-weight:700;font-size:16px">${esc(listingTitle(v))} ${!v.show_listing && !tenant ? '<span class="pill">hidden from tenants</span>' : ''}</div>
        <div style="font-size:18px;font-weight:800;color:var(--brand);margin-top:2px">${rs(v.rent)}<span class="muted" style="font-size:13px;font-weight:400"> / month${v.deposit ? ` · deposit ${rs(v.deposit)}` : ''}</span></div>
        <div class="hint">${listingChips(v).map(esc).join(' · ')}${v.leaving_on ? ` · tenant leaving ${niceDate(v.leaving_on)}` : v.vacant_since ? ` · empty since ${niceDate(v.vacant_since)}` : ''}</div>
        ${v.features ? `<div style="font-size:14px;margin-top:4px">${esc(v.features)}</div>` : ''}
        <div class="actions">${v.can_manage ? `<a class="btn small primary" href="#unit/${v.id}">📷 Photos & details</a>` : `<a class="btn small" href="#unit/${v.id}">See all</a>`}
          <button class="btn small wa" data-sh="${v.id}">Share</button><a class="btn small" target="_blank" href="/api/units/${v.id}/brochure.pdf">Brochure PDF</a>
          ${can('tenants') ? `<button class="btn small" data-at="${v.id}">+ Tenant</button>` : ''}${tenant && v.contact.phone ? `<a class="btn small" href="tel:+91${esc(v.contact.phone)}">Call owner</a>` : ''}</div></div></div>`).join('')
      || '<div class="empty">No vacant units right now 🎉</div>'}`);
  $$('[data-pv]').forEach((im) => (im.onclick = () => photoViewer(list.find((v) => String(v.id) === im.dataset.pv).photos, Number(im.dataset.i || 0))));
  $$('[data-sh]').forEach((b) => (b.onclick = () => shareListing(list.find((v) => String(v.id) === b.dataset.sh))));
  $$('[data-at]').forEach((b) => (b.onclick = () => tenantForm(null, Number(b.dataset.at))));
}
async function unitListingPage(id) {
  const v = await api(`/api/units/${id}/listing`);
  setTop(`${v.pname} – ${v.name}`, { back: 'vacancies' });
  view(`<div class="card"><h2>Photos <small>${v.photos.length}</small>${v.can_manage ? ' <label class="btn small primary" style="cursor:pointer">+ Add photos<input type="file" accept="image/*" multiple id="addph" hidden></label>' : ''}</h2>
      ${v.photos.length ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">${v.photos.map((p, i) => `<div style="position:relative">
        <img src="/uploads/${esc(p.file)}" alt="" loading="lazy" data-i="${i}" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;display:block;cursor:pointer">
        ${i === 0 ? '<span class="pill paid" style="position:absolute;left:4px;top:4px">cover</span>' : ''}
        ${v.can_manage ? `<div style="position:absolute;right:4px;bottom:4px;display:flex;gap:4px">${i ? `<button class="btn small" data-cov="${p.id}" style="min-height:28px;padding:2px 6px">⭐</button>` : ''}<button class="btn small" data-cap="${p.id}" style="min-height:28px;padding:2px 6px">✎</button><button class="btn small danger" data-del="${p.id}" style="min-height:28px;padding:2px 6px">✕</button></div>` : ''}</div>`).join('')}</div>`
      : `<div class="muted">${v.can_manage ? 'Add photos of every room, kitchen, bathroom, balcony and the building front. The first photo is the cover.' : 'No photos'}</div>`}
      <div id="upl" class="hint"></div></div>
    <div class="card"><h2>${esc(listingTitle(v))} ${v.vacant ? pill('vacant') : v.leaving_on ? '<span class="pill partial">tenant leaving</span>' : '<span class="pill partial">occupied</span>'}</h2>
      <div style="font-size:20px;font-weight:800;color:var(--brand)">${rs(v.rent)}<span class="muted" style="font-size:13px;font-weight:400"> / month${v.deposit ? ` · deposit ${rs(v.deposit)}` : ''}</span></div>
      <dl class="kv" style="margin-top:8px"><dt>Type</dt><dd>${esc(v.kind) || '—'}</dd><dt>Area</dt><dd>${v.size_sqft ? v.size_sqft + ' sq ft' : '—'}</dd><dt>Floor</dt><dd>${esc(v.floor) || '—'}</dd>
        <dt>Furnishing</dt><dd>${esc(v.furnishing) || '—'}</dd><dt>Available</dt><dd>${v.available_from && v.available_from > todayStr() ? niceDate(v.available_from) : 'Now'}</dd>
        <dt>Features</dt><dd>${esc(v.features) || '—'}</dd><dt>Preferred</dt><dd>${esc(v.preferred) || 'Anyone'}</dd><dt>Contact</dt><dd>${esc(v.contact.name)}${v.contact.phone ? '<br>' + esc(v.contact.phone) : ''}</dd>
        ${v.can_manage ? `<dt>Tenants see it</dt><dd>${v.show_listing ? 'Yes (if To-let is switched on for tenants)' : 'No'}</dd>` : ''}</dl>
      ${v.listing_desc ? `<p style="white-space:pre-wrap;font-size:15px">${esc(v.listing_desc)}</p>` : ''}
      <div class="actions">${v.can_manage ? '<button class="btn" id="edl">Edit details</button>' : ''}<button class="btn wa" id="shl">Share on WhatsApp</button><a class="btn" target="_blank" href="/api/units/${v.id}/brochure.pdf">Brochure PDF</a>
        ${!v.can_manage && v.contact.phone ? `<a class="btn" href="tel:+91${esc(v.contact.phone)}">Call owner</a>` : ''}</div></div>`);
  $$('[data-i]').forEach((im) => (im.onclick = () => photoViewer(v.photos, Number(im.dataset.i))));
  $('#shl').onclick = () => shareListing(v);
  $('#addph') && ($('#addph').onchange = async (e) => {
    const files = [...e.target.files]; let n = 0;
    for (const f of files) {
      $('#upl').textContent = `Uploading ${++n} of ${files.length}…`;
      try { await api(`/api/units/${v.id}/photos`, { body: { photo: await imageToDataUrl(f, 1600) } }); } catch (err) { fail(err); break; }
    }
    toast(`${n} photo${n === 1 ? '' : 's'} added`); route();
  });
  $$('[data-cov]').forEach((b) => (b.onclick = async () => { await api('/api/unit-photos/' + b.dataset.cov, { method: 'PUT', body: { cover: true } }).catch(fail); route(); }));
  $$('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this photo?', 'Delete')) { await api('/api/unit-photos/' + b.dataset.del, { method: 'DELETE' }).catch(fail); route(); } }));
  $$('[data-cap]').forEach((b) => (b.onclick = () => { const p = v.photos.find((x) => String(x.id) === b.dataset.cap);
    formModal({ title: 'Photo caption', values: p, fields: [{ name: 'caption', label: 'Caption', ph: 'e.g. Kitchen, Master bedroom' }], onSubmit: async (d) => { await api('/api/unit-photos/' + p.id, { method: 'PUT', body: d }); closeModal(); route(); } }); }));
  $('#edl') && ($('#edl').onclick = () => formModal({ title: 'Listing details', values: v,
    fields: [{ legend: 'Unit', cols: true, fields: [{ name: 'kind', label: 'Type', type: 'select', options: [['', '—'], ...v.kinds.map((k) => [k, k])] }, { name: 'size_sqft', label: 'Area (sq ft)', type: 'number' },
        { name: 'floor', label: 'Floor', ph: 'e.g. Ground, 1st' }, { name: 'furnishing', label: 'Furnishing', type: 'select', options: [['', '—'], ...v.furnishings.map((k) => [k, k])] }] },
      { legend: 'Rent', cols: true, fields: [{ name: 'rent', label: 'Rent ₹ / month', type: 'number' }, { name: 'deposit', label: 'Deposit ₹', type: 'number' }, { name: 'available_from', label: 'Available from', type: 'date', full: true }] },
      { name: 'features', label: 'Features', ph: 'e.g. Attached bathroom, balcony, 24h water, parking, lift' }, { name: 'preferred', label: 'Preferred tenants', ph: 'e.g. Family, working professionals' },
      { name: 'listing_desc', label: 'Description', type: 'textarea' }, { name: 'show_listing', label: 'Show to tenants in the To-let list (when switched on in Settings)', type: 'checkbox' }],
    onSubmit: async (d) => { await api(`/api/units/${v.id}/listing`, { method: 'PUT', body: d }); closeModal(); toast('Saved'); route(); } }));
}

// ---------- Android app updates ----------
const inApp = () => typeof window.KirayaApp?.appVersion === 'function';
function langSwitch() {
  const hi = typeof KIRAYA_LANG !== 'undefined' && KIRAYA_LANG === 'hi';
  return `<div class="seg langseg" data-notr style="margin:0"><button type="button" class="${hi ? '' : 'on'}" onclick="kirayaSetLang('en')">English</button><button type="button" class="${hi ? 'on' : ''}" onclick="kirayaSetLang('hi')">हिंदी</button></div>`;
}
const lockable = () => inApp() && typeof window.KirayaApp.lockAvailable === 'function' && window.KirayaApp.lockAvailable();
function recoveryCard() {
  if (STATE.recoveryEmail !== false) return '';
  const owner = isOwner();
  return `<div class="card" style="border-left:4px solid #e6a700"><h2 style="font-size:15px">📧 Add your email</h2><div class="hint" style="margin-top:-4px">${owner ? 'Save your email and set up email sending in <a href="#settings">Settings → Email</a>, so you can reset a forgotten password.' : isLandlord() ? 'Ask the main owner to add your email, so you can reset a forgotten PIN.' : 'Add your email in your profile (Edit details) so you can reset a forgotten PIN yourself.'}</div></div>`;
}
function appUpdateCard() {
  const prefs = recoveryCard() + `<div class="card"><h2>Language <small>भाषा</small></h2>${langSwitch()}
    ${lockable() ? `<label class="check" style="margin-top:14px"><input type="checkbox" id="applock" ${window.KirayaApp.lockEnabled() ? 'checked' : ''}> <span><b>App lock</b> — ask for fingerprint, face or phone PIN when the app opens</span></label>` : ''}</div>`;
  if (!inApp()) return prefs;
  return prefs + `<div class="card"><h2>Kiraya app <small>version ${esc(window.KirayaApp.appVersion())}</small></h2><div class="hint" style="margin-top:-4px">The app checks for updates by itself once a day.</div><div class="actions"><button class="btn" id="chkupd">Check for updates</button></div></div>`;
}
function bindAppUpdate() {
  $('#chkupd') && ($('#chkupd').onclick = () => { window.KirayaApp.checkUpdate(); toast('Checking…'); });
  $('#applock') && ($('#applock').onchange = (e) => { window.KirayaApp.setLock(e.target.checked); });
}
// Called by the Android app after it asks for the fingerprint when switching the lock
window.kirayaLockResult = (on, msg) => { const c = $('#applock'); if (c) c.checked = !!on; if (msg) toast(msg.replace(/^!/, ''), msg.startsWith('!')); };

// ================= FURNITURE, INSPECTIONS, AGREEMENTS, VENDORS, MAINTENANCE =================
const CONDS = ['new', 'good', 'fair', 'poor', 'damaged', 'missing'];
const condPill = (c) => `<span class="pill ${{ new: 'paid', good: 'paid', fair: 'partial', poor: 'due', damaged: 'overdue', missing: 'overdue' }[c] || ''}">${esc(c)}</span>`;
const ITEM_PRESETS = { Bedroom: ['Bed', 'Mattress', 'Wardrobe', 'Ceiling fan', 'AC', 'Curtains', 'Side table'], 'Living room': ['Sofa', 'Centre table', 'TV unit', 'Ceiling fan', 'Curtains', 'Shoe rack'],
  Kitchen: ['Gas stove', 'Chimney', 'Refrigerator', 'Water purifier (RO)', 'Kitchen cabinets', 'Exhaust fan'], Bathroom: ['Geyser', 'Mirror', 'Exhaust fan', 'Shower'],
  General: ['Inverter', 'Washing machine', 'Dining table', 'Chairs', 'Cooler', 'Light fittings', 'Door keys'] };

// ---------- furniture & fittings (per unit) ----------
async function furniturePage(unitId) {
  const r = await api(`/api/units/${unitId}/items`);
  const tenant = STATE.user.role === 'tenant';
  setTop('Furniture & fittings', { back: tenant ? 'account' : 'properties' });
  const rooms = [...new Set(r.items.map((i) => i.room))];
  view(`<div class="card"><h2>${esc(r.unit_label)} <small>${r.items.length} items${r.value && !tenant ? ' · worth ' + rs(r.value) : ''}</small></h2>
      <div class="hint" style="margin-top:-4px">What is given with the unit. It goes into the rent agreement (Schedule II) and the move-in / move-out checklist.</div></div>
    ${rooms.map((room) => `<div class="card" style="padding:4px 14px"><h2 style="margin:10px 0 0">${esc(room)}</h2><ul class="list">${r.items.filter((i) => i.room === room).map((i) => `<li>
      <div class="avatar" style="border-radius:10px">${i.photo ? `<img src="/uploads/${esc(i.photo)}" alt="">` : '🪑'}</div><div class="main"><div class="t">${esc(i.name)}${i.qty > 1 ? ` ×${i.qty}` : ''} ${condPill(i.condition)}</div>
      <div class="s">${i.value && !tenant ? rs(i.value) + ' each' : ''}${i.notes ? (i.value && !tenant ? ' · ' : '') + esc(i.notes) : ''}</div></div>${r.can_manage ? `<button class="btn small" data-ie="${i.id}">Edit</button>` : ''}</li>`).join('')}</ul></div>`).join('')
      || '<div class="empty">Nothing listed yet</div>'}
    ${r.can_manage ? '<div class="actions" style="position:sticky;bottom:calc(var(--tabs-h) + 10px)"><button class="btn" id="quick" style="flex:1">Quick add common items</button><button class="btn primary" id="addi" style="flex:1">+ Item</button></div>' : ''}`);
  const form = (it) => {
    const s = formModal({ title: it ? 'Edit item' : 'Add item', values: it || { room: 'Bedroom', qty: 1, condition: 'good' },
      fields: [{ legend: 'Item', cols: true, fields: [{ name: 'room', label: 'Room', ph: 'Bedroom, Kitchen…', full: true }, { name: 'name', label: 'Item', req: true, full: true }, { name: 'qty', label: 'Qty', type: 'number', step: 1 },
        { name: 'condition', label: 'Condition', type: 'select', options: CONDS.map((c) => [c, c]) }, { name: 'value', label: 'Value ₹ (each)', type: 'number', full: true }] },
        { name: 'notes', label: 'Notes', ph: 'Brand, model, colour' }, { name: 'photo', label: 'Photo', type: 'file', capture: true }],
      extra: it ? '<button type="button" class="btn small danger" id="idel">Delete item</button>' : '',
      onSubmit: async (d) => { await api(it ? '/api/unit-items/' + it.id : `/api/units/${unitId}/items`, { method: it ? 'PUT' : 'POST', body: d }); closeModal(); route(); } });
    $('#idel', s) && ($('#idel', s).onclick = async () => { closeModal(); if (await confirmBox('Delete this item?', 'Delete')) { await api('/api/unit-items/' + it.id, { method: 'DELETE' }); route(); } });
  };
  $('#addi') && ($('#addi').onclick = () => form(null));
  $$('[data-ie]').forEach((b) => (b.onclick = () => form(r.items.find((i) => String(i.id) === b.dataset.ie))));
  $('#quick') && ($('#quick').onclick = () => {
    const s = openModal(`<h3>Tick what this unit has</h3><form id="qf">${Object.entries(ITEM_PRESETS).map(([room, items]) => `<fieldset><legend>${esc(room)}</legend><div class="grid2">${items.map((n) => `<label class="check"><input type="checkbox" name="${esc(room)}|${esc(n)}"> ${esc(n)}</label>`).join('')}</div></fieldset>`).join('')}
      <div class="actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" style="flex:1">Add ticked</button></div></form>`);
    $('#qf', s).onsubmit = async (e) => { e.preventDefault(); const items = [...e.target.elements].filter((x) => x.checked).map((x) => { const [room, name] = x.name.split('|'); return { room, name }; });
      if (!items.length) return toast('Tick some items', true); await api(`/api/units/${unitId}/items`, { body: { items } }); closeModal(); toast(`${items.length} items added`); route(); };
  });
}

// ---------- inspections ----------
async function inspectionsSection(t, el) {
  const list = await api(`/api/tenants/${t.id}/inspections`);
  const canM = STATE.user.role !== 'tenant';
  el.innerHTML = `<div class="card" style="padding:4px 14px"><ul class="list">${list.map((i) => `<li class="tap" onclick="go('inspection/${i.id}')"><div class="avatar">${i.kind === 'move_in' ? '📥' : '📤'}</div>
      <div class="main"><div class="t" style="white-space:normal">${i.kind === 'move_in' ? 'Move-in' : 'Move-out'} · ${niceDate(i.date)} ${pill(i.status === 'signed' ? 'confirmed' : i.status === 'done' ? 'partial' : 'pending')}</div>
      <div class="s">${i.status === 'signed' ? 'Accepted by tenant' : i.status === 'done' ? 'Waiting for tenant to accept' : 'Draft'}${i.deductions ? ' · deductions ' + rs(i.deductions) : ''}</div></div><span class="muted">›</span></li>`).join('')
      || `<li class="empty">${canM ? 'Do a move-in inspection when the tenant gets the keys: check every room and item, add photos. At move-out the same list is checked again, side by side.' : 'No inspection reports yet'}</li>`}</ul></div>
    ${canM ? `<div class="actions"><button class="btn primary" data-newins="move_in">+ Move-in inspection</button><button class="btn" data-newins="move_out">+ Move-out inspection</button>${t.unit_id ? `<a class="btn" href="#furniture/${t.unit_id}">🪑 Furniture list</a>` : ''}</div>` : ''}`;
  $$('[data-newins]', el).forEach((b) => (b.onclick = async () => { const r = await api(`/api/tenants/${t.id}/inspections`, { body: { kind: b.dataset.newins } }).catch(fail); if (r) go('inspection/' + r.id); }));
}
async function inspectionPage(id) {
  const i = await api('/api/inspections/' + id);
  const canM = i.can_manage; const tenant = STATE.user.role === 'tenant';
  setTop(`${i.kind === 'move_in' ? 'Move-in' : 'Move-out'} inspection`, { back: tenant ? 'account' : `tenant/${i.tenant_id}` });
  const rooms = [...new Set(i.items.map((x) => x.room))];
  view(`<div class="card"><h2>${esc(i.tenant_name)} · ${esc(i.unit_label)} ${pill(i.status === 'signed' ? 'confirmed' : i.status === 'done' ? 'partial' : 'pending')}</h2>
      <dl class="kv"><dt>Date</dt><dd>${niceDate(i.date)}</dd><dt>Meter reading</dt><dd>${i.meter_reading ?? '—'}</dd><dt>Keys</dt><dd>${esc(i.keys) || '—'}</dd>${i.notes ? `<dt>Notes</dt><dd>${esc(i.notes)}</dd>` : ''}
      ${i.kind === 'move_out' ? `<dt>Deductions</dt><dd class="${i.deductions ? 'red' : ''}"><b>${rs(i.deductions)}</b></dd>` : ''}${i.status === 'signed' ? `<dt>Accepted</dt><dd>${esc(i.sign_name)} · ${esc(i.signed_at)}${i.tenant_comment ? `<br>"${esc(i.tenant_comment)}"` : ''}</dd>` : ''}</dl>
      ${i.kind === 'move_out' && i.move_in ? `<div class="hint">Compared with the move-in report of ${niceDate(i.move_in.date)}.</div>` : ''}
      <div class="actions">${canM ? `<button class="btn small" id="ied">Edit details</button>${i.status === 'draft' ? '<button class="btn small primary" id="idone">Finish — send to tenant</button>' : ''}<button class="btn small" id="iadd">+ Add item</button>` : ''}
        <a class="btn small" target="_blank" href="/api/inspections/${i.id}/pdf">PDF report</a>${tenant && i.status === 'done' ? '<button class="btn small primary" id="isign">Accept report</button>' : ''}${canM && isOwner() ? '<button class="btn small danger" id="idel">Delete</button>' : ''}</div></div>
    ${rooms.map((room) => `<div class="card" style="padding:4px 14px"><h2 style="margin:10px 0 0">${esc(room)}</h2><ul class="list">${i.items.filter((x) => x.room === room).map((x) => `<li style="align-items:flex-start">
      <div class="main"><div class="t" style="white-space:normal">${esc(x.name)}${x.qty > 1 ? ` ×${x.qty}` : ''} ${condPill(x.condition)}${x.before && x.before.condition !== x.condition ? ` <span class="hint">(was ${esc(x.before.condition)})</span>` : ''}</div>
        ${x.note ? `<div class="s">${esc(x.note)}</div>` : ''}${x.deduction ? `<div class="s red">Deduction ${rs(x.deduction)}</div>` : ''}
        ${x.photos.length || x.before?.photos.length ? `<div style="display:flex;gap:4px;margin-top:6px;flex-wrap:wrap">${(x.before?.photos || []).map((f) => `<a href="/uploads/${esc(f)}" target="_blank" title="At move-in" style="position:relative"><img src="/uploads/${esc(f)}" style="width:58px;height:58px;object-fit:cover;border-radius:6px;opacity:.75"><span style="position:absolute;left:2px;bottom:2px;font-size:9px;background:#000a;color:#fff;padding:0 3px;border-radius:3px">before</span></a>`).join('')}${x.photos.map((f) => `<a href="/uploads/${esc(f)}" target="_blank"><img src="/uploads/${esc(f)}" style="width:58px;height:58px;object-fit:cover;border-radius:6px"></a>`).join('')}</div>` : ''}</div>
      ${canM && i.status !== 'signed' ? `<div style="display:flex;flex-direction:column;gap:4px"><button class="btn small" data-xe="${x.id}">Check</button><label class="btn small" style="cursor:pointer">📷<input type="file" accept="image/*" capture="environment" data-xp="${x.id}" hidden></label></div>` : ''}</li>`).join('')}</ul></div>`).join('')}`);
  const again = () => route();
  $$('[data-xe]').forEach((b) => (b.onclick = () => { const x = i.items.find((y) => String(y.id) === b.dataset.xe);
    formModal({ title: x.name, values: x, extra: x.before ? `<p class="hint">At move-in: ${esc(x.before.condition)}${x.before.note ? ' · ' + esc(x.before.note) : ''}</p>` : '',
      fields: [{ name: 'condition', label: 'Condition now', type: 'select', options: CONDS.map((c) => [c, c]) }, { name: 'qty', label: 'Quantity', type: 'number', step: 1 }, { name: 'note', label: 'Note', ph: 'e.g. scratch on left door' },
        ...(i.kind === 'move_out' ? [{ name: 'deduction', label: 'Deduct from deposit ₹', type: 'number', hint: 'Only for damage beyond normal wear and tear' }] : [])],
      extra2: '', onSubmit: async (d) => { await api('/api/inspection-items/' + x.id, { method: 'PUT', body: d }); closeModal(); again(); } }); }));
  $$('[data-xp]').forEach((inp) => (inp.onchange = async () => { const f = inp.files[0]; if (!f) return; toast('Uploading…'); try { await api(`/api/inspection-items/${inp.dataset.xp}/photos`, { body: { photo: await imageToDataUrl(f, 1400) } }); again(); } catch (e) { fail(e); } }));
  $('#ied') && ($('#ied').onclick = () => formModal({ title: 'Inspection details', values: i, fields: [{ name: 'date', label: 'Date', type: 'date' }, { name: 'meter_reading', label: 'Meter reading', type: 'number' }, { name: 'keys', label: 'Keys handed over', ph: 'e.g. 2 main door, 1 almirah' }, { name: 'notes', label: 'Notes', type: 'textarea' }],
    onSubmit: async (d) => { await api('/api/inspections/' + i.id, { method: 'PUT', body: d }); closeModal(); again(); } }));
  $('#idone') && ($('#idone').onclick = async () => { if (await confirmBox('Finish this report? The tenant can then see it and accept it in their app.', 'Finish')) { await api('/api/inspections/' + i.id, { method: 'PUT', body: { status: 'done' } }); toast('Sent to tenant'); again(); } });
  $('#iadd') && ($('#iadd').onclick = () => formModal({ title: 'Add item to check', values: { room: 'General' }, fields: [{ name: 'room', label: 'Room' }, { name: 'name', label: 'Item', req: true }, { name: 'qty', label: 'Qty', type: 'number', step: 1 }],
    onSubmit: async (d) => { await api(`/api/inspections/${i.id}/items`, { body: d }); closeModal(); again(); } }));
  $('#isign') && ($('#isign').onclick = () => formModal({ title: 'Accept inspection report', submit: 'I accept', extra: '<p class="hint">By accepting, you agree this report shows the condition of the unit and its items. Add remarks if anything is different.</p>',
    fields: [{ name: 'comment', label: 'Remarks (optional)', type: 'textarea' }], onSubmit: async (d) => { await api(`/api/inspections/${i.id}/sign`, { body: d }); closeModal(); toast('Accepted'); again(); } }));
  $('#idel') && ($('#idel').onclick = async () => { if (await confirmBox('Delete this inspection report?', 'Delete')) { await api('/api/inspections/' + i.id, { method: 'DELETE' }); go(`tenant/${i.tenant_id}`); } });
}

// ---------- rent agreement maker ----------
async function agreementsSection(t, el) {
  const list = await api(`/api/tenants/${t.id}/agreements`);
  const canM = STATE.user.role !== 'tenant';
  const upl = (a) => `<li style="flex-wrap:wrap"><div class="avatar">📎</div><div class="main"><div class="t" style="white-space:normal">${a.start ? `${niceDate(a.start)} → ${niceDate(a.end)}` : 'Rent agreement'} <span class="pill">Uploaded</span>${canM && a.status === 'private' ? ' <span class="pill due">Hidden from tenant</span>' : ''}</div>
      <div class="s">${a.note ? esc(a.note) + ' · ' : ''}Uploaded by ${esc(a.created_by)} · ${niceDate(a.created_at.slice(0, 10))}</div></div>
      <div class="actions" style="width:100%;margin:6px 0 4px;justify-content:flex-end"><a class="btn small primary" target="_blank" href="/api/agreements/${a.id}/pdf">PDF</a>${canM ? `<button class="btn small" data-ashare="${a.id}" data-on="${a.status === 'private' ? 1 : 0}">${a.status === 'private' ? 'Show to tenant' : 'Hide from tenant'}</button><button class="btn small danger" data-adel="${a.id}">✕</button>` : ''}</div></li>`;
  el.innerHTML = `<div class="card" style="padding:4px 14px"><ul class="list">${list.map((a) => a.source === 'upload' ? upl(a) : `<li style="flex-wrap:wrap"><div class="avatar">📜</div><div class="main"><div class="t" style="white-space:normal">${niceDate(a.start)} → ${niceDate(a.end)} ${a.status === 'draft' ? '<span class="pill partial">Draft</span>' : canM ? '<span class="pill paid">Final</span>' : ''}</div>
      <div class="s">${a.status === 'draft' ? `Not final yet — you can still change it${a.updated_at ? ' · edited ' + niceDate(a.updated_at.slice(0, 10)) : ''}` : `Made by ${esc(a.created_by)} · ${niceDate((a.finalised_at || a.created_at).slice(0, 10))}`}</div></div>
      <div class="actions" style="width:100%;margin:6px 0 4px;justify-content:flex-end">${a.status === 'draft' ? `<button class="btn small primary" data-aed="${a.id}">✏️ Edit</button><a class="btn small" target="_blank" href="/api/agreements/${a.id}/pdf">Preview PDF</a><button class="btn small" data-afin="${a.id}">✓ Finalise</button>`
        : `<a class="btn small primary" target="_blank" href="/api/agreements/${a.id}/pdf">PDF</a>${canM ? `<button class="btn small" data-acopy="${a.id}">Copy to new draft</button>` : ''}`}${canM ? `<button class="btn small danger" data-adel="${a.id}">✕</button>` : ''}</div></li>`).join('') || '<li class="empty">No rent agreement made in Kiraya yet</li>'}</ul></div>
    ${canM ? '<div class="actions"><button class="btn primary" id="newagr" style="flex:1">📜 Make rent agreement</button><button class="btn" id="upagr" style="flex:1">📎 Upload agreement</button></div>' : ''}`;
  const again = () => agreementsSection(t, el);
  $('#upagr', el) && ($('#upagr', el).onclick = () => uploadAgreement(t, again));
  $$('[data-ashare]', el).forEach((b) => (b.onclick = async () => { await api(`/api/agreements/${b.dataset.ashare}/share`, { body: { share: b.dataset.on === '1' } }).catch(fail); again(); }));
  $('#newagr', el) && ($('#newagr', el).onclick = () => go(`agreement/${t.id}`));
  $$('[data-aed]', el).forEach((b) => (b.onclick = () => go(`agreement/${t.id}/${b.dataset.aed}`)));
  $$('[data-afin]', el).forEach((b) => (b.onclick = async () => { if (await confirmBox('Finalise this agreement? After this it can\'t be changed, and the tenant can see and download it.', 'Finalise')) { await api(`/api/agreements/${b.dataset.afin}/finalise`, { method: 'POST' }).catch(fail); toast('Agreement is final'); again(); } }));
  $$('[data-acopy]', el).forEach((b) => (b.onclick = async () => { const r = await api(`/api/agreements/${b.dataset.acopy}/copy`, { method: 'POST' }).catch(fail); if (r) go(`agreement/${t.id}/${r.id}`); }));
  $$('[data-adel]', el).forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this saved agreement?', 'Delete')) { await api('/api/agreements/' + b.dataset.adel, { method: 'DELETE' }); again(); } }));
}
// ---------- enquiries (website, calls, walk-ins) ----------
const ENQ_L = { new: 'New', contacted: 'Contacted', visit_booked: 'Visit booked', visited: 'Visited', reserved: 'Token paid — reserved', converted: 'Became tenant', closed: 'Closed' };
const ENQ_PILL = { new: 'due', contacted: 'partial', visit_booked: 'partial', visited: 'partial', reserved: 'paid', converted: 'paid', closed: '' };
let ENQ_TAB = 'open';
async function enquiriesPage() {
  setTop('Enquiries', { back: 'more', actions: '<button id="addq">+ Add</button>' });
  const r = await api('/api/enquiries');
  const open = (e) => !['converted', 'closed'].includes(e.status);
  const list = r.enquiries.filter((e) => (ENQ_TAB === 'open' ? open(e) : !open(e)));
  view(`${r.website ? '' : `<div class="card"><div class="hint" style="margin:0">Turn on your <b>property website</b> in Settings to get enquiries, visit bookings and token payments from people searching online. You can also add calls and walk-ins here.</div></div>`}
    <div class="seg"><button data-q="open" class="${ENQ_TAB === 'open' ? 'on' : ''}">Open (${r.enquiries.filter(open).length})</button><button data-q="done" class="${ENQ_TAB === 'done' ? 'on' : ''}">Done</button></div>
    <div class="card" style="padding:4px 14px"><ul class="list">${list.map((e) => `<li style="flex-wrap:wrap"><div class="avatar">${e.kind === 'reserve' ? '💰' : e.kind === 'visit' ? '📅' : '🏠'}</div>
      <div class="main tap" data-eq="${e.id}"><div class="t" style="white-space:normal">${esc(e.name)} <span class="pill ${ENQ_PILL[e.status]}">${ENQ_L[e.status]}</span></div>
      <div class="s" style="white-space:normal">${esc(e.unit_label || 'Any unit')}${e.visit_date ? ` · visit ${niceDate(e.visit_date)} ${esc(e.visit_time || '')}` : ''}${e.kind === 'reserve' ? ` · token ${rs(e.token_amount)}${e.utr ? ' · UTR ' + esc(e.utr) : ''}` : ''} · ${niceDate(e.created_at.slice(0, 10))}</div>
      ${e.message ? `<div class="s" style="white-space:normal">“${esc(e.message)}”</div>` : ''}${e.note ? `<div class="s" style="white-space:normal">📝 ${esc(e.note)}</div>` : ''}</div>
      <div class="actions" style="width:100%;margin:6px 0 4px;justify-content:flex-end"><a class="btn small" href="tel:+91${esc(e.phone)}">Call</a><a class="btn small wa" target="_blank" href="https://wa.me/91${esc(e.phone)}?text=${encodeURIComponent(`Namaste ${e.name}, this is ${STATE.business || ''} about ${e.unit_label || 'your enquiry'}.`)}">WhatsApp</a>${open(e) && e.unit_id ? `<button class="btn small primary" data-mk="${e.id}">Make tenant</button>` : ''}</div></li>`).join('') || `<li class="empty">${ENQ_TAB === 'open' ? 'No open enquiries' : 'Nothing here yet'}</li>`}</ul></div>`);
  $$('[data-q]').forEach((b) => (b.onclick = () => { ENQ_TAB = b.dataset.q; route(); }));
  $$('[data-eq]').forEach((el) => (el.onclick = () => { const e = r.enquiries.find((x) => x.id === Number(el.dataset.eq));
    formModal({ title: `${e.name} · ${e.phone}`, values: e, submit: 'Save',
      extra: e.kind === 'reserve' ? `<p class="hint">They say they paid a token of ${rs(e.token_amount)}${e.utr ? ` (UTR ${esc(e.utr)})` : ''}. Check your UPI app, then set status to <b>Token paid — reserved</b>: the unit shows as reserved on the website for the reserve period.</p>` : '',
      fields: [{ name: 'status', label: 'Status', type: 'select', options: r.statuses.map((x) => [x, ENQ_L[x]]) }, { name: 'visit_date', label: 'Visit date', type: 'date' }, { name: 'visit_time', label: 'Visit time' }, { name: 'note', label: 'Notes', type: 'textarea' }],
      onSubmit: async (d) => { await api('/api/enquiries/' + e.id, { method: 'PUT', body: d }); closeModal(); toast('Saved'); route(); } }); }));
  $$('[data-mk]').forEach((b) => (b.onclick = async () => { const e = r.enquiries.find((x) => x.id === Number(b.dataset.mk));
    TENANT_PREFILL = { name: e.name, phone: e.phone, unit_id: e.unit_id }; await api('/api/enquiries/' + e.id, { method: 'PUT', body: { status: 'converted' } }); await tenantForm(null, e.unit_id); TENANT_PREFILL = null; }));
  $('#addq').onclick = async () => {
    const vac = await api('/api/vacancies').catch(() => []);
    formModal({ title: 'Add an enquiry', values: {}, fields: [{ name: 'name', label: 'Name', req: true }, { name: 'phone', label: 'Mobile', type: 'tel', req: true },
      { name: 'unit_id', label: 'Interested in', type: 'select', options: [['', 'Any unit'], ...vac.map((v) => [v.id, `${v.pname} – ${v.name} (${rs(v.rent)})`])] },
      { name: 'visit_date', label: 'Visit date (if booked)', type: 'date' }, { name: 'visit_time', label: 'Visit time' }, { name: 'message', label: 'Notes', type: 'textarea' }],
      onSubmit: async (d) => { await api('/api/enquiries', { body: d }); closeModal(); toast('Added'); route(); } });
  };
}
/** Self check-in for a new tenant: details, family & contacts, photo, ID, house rules. */
async function checkinPage(stepArg) {
  const m = await loadMy(); const tid = m.tenant.id;
  let step = Number(stepArg) || 1;
  const p = await api(`/api/profile/tenant/${tid}`);
  setTop('Check-in', { back: '' });
  const bar = (n) => `<div style="display:flex;gap:4px;margin-bottom:12px">${[1, 2, 3, 4, 5].map((i) => `<div style="flex:1;height:6px;border-radius:3px;background:${i <= n ? 'var(--brand)' : 'var(--line)'}"></div>`).join('')}</div><div class="hint" style="margin:-4px 0 10px">Step ${n} of 5</div>`;
  const next = () => go(`checkin/${step + 1}`);
  const formStep = (title, intro, fields) => {
    view(`${bar(step)}<div class="card"><h2>${title}</h2><p class="hint" style="margin-top:-4px">${intro}</p><form id="cf">${fields.map((f) => fieldHtml(f, p)).join('')}
      <div class="actions">${step > 1 ? `<button type="button" class="btn" onclick="go('checkin/${step - 1}')">Back</button>` : ''}<button class="btn primary" style="flex:1">Next</button></div></form></div>`);
    $('#cf').onsubmit = async (e) => { e.preventDefault(); try { await api(`/api/profile/tenant/${tid}`, { method: 'PUT', body: readForm(e.target) }); next(); } catch (err) { fail(err); } };
  };
  if (step === 1) return formStep('About you', `Namaste ${esc(m.tenant.name.split(' ')[0])}! The owner needs these details for your rent agreement and police verification.`, [
    { name: 'father_name', label: "Father's / husband's name", req: true }, { name: 'dob', label: 'Date of birth', type: 'date' },
    { name: 'gender', label: 'Gender', type: 'select', options: [['', '—'], ['Male', 'Male'], ['Female', 'Female'], ['Other', 'Other']] }, { name: 'email', label: 'Email (to reset a forgotten PIN)', type: 'email' },
    { name: 'occupation', label: 'Occupation', ph: 'e.g. teacher, student, business' }, { name: 'work_address', label: 'Work / college address', type: 'textarea' },
    { name: 'perm_address', label: 'Permanent (home town) address', type: 'textarea', req: true }]);
  if (step === 2) return formStep('Family & contacts', 'Who lives with you, and whom to call in an emergency.', [
    { name: 'family', label: 'Family members living with you', type: 'textarea', ph: 'One per line, e.g.\nSunita – wife – 32\nAarav – son – 6' },
    { legend: 'Parent / local guardian (for students)', cols: true, fields: [{ name: 'guardian_name', label: 'Name' }, { name: 'guardian_relation', label: 'Relation' }, { name: 'guardian_phone', label: 'Phone', type: 'tel', full: true }] },
    { legend: 'Emergency contact', cols: true, fields: [{ name: 'emergency_name', label: 'Name', req: true }, { name: 'emergency_relation', label: 'Relation' }, { name: 'emergency_phone', label: 'Phone', type: 'tel', req: true, full: true }] },
    { name: 'vehicle_no', label: 'Vehicle number(s)', ph: 'e.g. RJ14 AB 1234' }]);
  if (step === 3) {
    view(`${bar(3)}<div class="card"><h2>Your photo</h2><p class="hint" style="margin-top:-4px">A clear photo of your face, like a passport photo.</p>
      <div style="text-align:center;margin:10px 0">${p.photo ? `<img src="/uploads/${esc(p.photo)}" style="width:140px;height:140px;border-radius:50%;object-fit:cover">` : '<div class="avatar" style="width:140px;height:140px;font-size:54px;margin:auto">🙂</div>'}</div>
      <div class="actions"><label class="btn" style="flex:1;cursor:pointer">📷 Take photo<input type="file" accept="image/*" capture="user" class="ckph" hidden></label><label class="btn" style="flex:1;cursor:pointer">🖼️ Choose photo<input type="file" accept="image/*" class="ckph" hidden></label></div>
      <div class="actions"><button class="btn" onclick="go('checkin/2')">Back</button><button class="btn primary" style="flex:1" id="nx" ${p.photo ? '' : 'disabled'}>Next</button></div></div>`);
    $$('.ckph').forEach((inp) => (inp.onchange = async () => { const f = inp.files[0]; if (!f) return; toast('Uploading…'); try { await api(`/api/profile/tenant/${tid}/photo`, { body: { photo: await imageToDataUrl(f, 800) } }); route(); } catch (err) { fail(err); } }));
    $('#nx').onclick = next; return;
  }
  if (step === 4) {
    const hasId = p.docs.some((d) => /aadhaar|voter|driving|passport/i.test(d.doc_type));
    view(`${bar(4)}<div class="card"><h2>ID proof</h2><p class="hint" style="margin-top:-4px">Aadhaar card front and back (or voter ID, driving licence or passport). Lay it flat in good light with all four corners visible.</p>
      ${p.docs.map((d) => `<div class="hint">✓ ${esc(d.doc_type)} uploaded ${pill(d.status)}</div>`).join('')}
      <form id="df">${fieldHtml({ name: 'doc_type', label: 'Document', type: 'select', options: p.doc_types.map((x) => [x, x]) }, { doc_type: hasId ? 'PAN card' : 'Aadhaar card' })}
        ${fieldHtml({ name: 'doc_number', label: 'Number on the card', ph: 'e.g. 1234 5678 9012' }, {})}${fieldHtml({ name: 'file', label: 'Front side', type: 'doc' }, {})}${fieldHtml({ name: 'file_back', label: 'Back side', type: 'doc' }, {})}
        <button class="btn block" id="up">Upload this document</button></form>
      <div class="actions"><button class="btn" onclick="go('checkin/3')">Back</button><button class="btn primary" style="flex:1" id="nx" ${hasId ? '' : 'disabled'}>Next</button></div></div>`);
    // same camera / gallery pickers as the document form
    $$('.docpick').forEach((box) => { const ins = $$('input[type=file]', box); ins.forEach((inp) => (inp.onchange = () => { const f = inp.files[0]; if (!f) return; ins.forEach((o) => { if (o !== inp) o.value = ''; }); $('.docprev', box).innerHTML = f.type.startsWith('image/') ? `<img src="${URL.createObjectURL(f)}" style="max-width:100%;max-height:160px;border-radius:8px">` : `✓ ${esc(f.name)}`; })); });
    $('#df').onsubmit = async (e) => {
      e.preventDefault(); const d = readForm(e.target);
      for (const el of $$('#df input[type=file]')) if (el.files[0]) d[el.name] = await fileToDataUrl(el.files[0]);
      if (!d.file) return toast('Take a photo of the front side', true);
      const b = $('#up'); b.disabled = true; b.textContent = 'Uploading…';
      try { await api(`/api/profile/tenant/${tid}/docs`, { body: d }); toast('Uploaded'); route(); } catch (err) { fail(err); b.disabled = false; b.textContent = 'Upload this document'; }
    };
    $('#nx').onclick = next; return;
  }
  const rules = m.checkin.rules;
  view(`${bar(5)}<div class="card"><h2>${rules ? 'House rules' : 'All done?'}</h2>
    ${rules ? `<div style="white-space:pre-wrap;background:var(--bg);border-radius:10px;padding:12px;font-size:15px;line-height:1.5" data-notr>${esc(rules)}</div><label class="check" style="margin-top:12px"><input type="checkbox" id="acc"> I have read and accept the house rules</label>` : '<p>Tap Finish to send your details to the owner for verification.</p>'}
    <div class="actions"><button class="btn" onclick="go('checkin/4')">Back</button><button class="btn primary" style="flex:1" id="fin">Finish check-in</button></div></div>`);
  $('#fin').onclick = async () => {
    try { await api('/api/me/checkin', { body: { accept_rules: $('#acc')?.checked || false } }); clearSaved();
      view(`<div class="card" style="text-align:center"><div style="font-size:54px">✅</div><h2>Check-in complete</h2><p class="hint">Thank you! The owner will check your ID and details.</p><button class="btn primary" onclick="go('')">Go to home</button></div>`);
    } catch (err) { fail(err); }
  };
}
/** Notice to leave: tenant in their app, or the owner recording it. */
function noticeForm(tenantId, name, self, days = 30) {
  const min = new Date(); min.setDate(min.getDate() + days);
  const def = `${min.getFullYear()}-${String(min.getMonth() + 1).padStart(2, '0')}-${String(min.getDate()).padStart(2, '0')}`;
  formModal({ title: self ? 'Give notice to leave' : `${name} is leaving`, submit: self ? 'Send notice' : 'Save notice', values: { leaving_on: def },
    extra: `<p class="hint">${self ? `Your agreement asks for <b>${days} days'</b> notice. The owner gets a message straight away; you can withdraw it later if your plans change.` : `Notice period: ${days} days (Settings). The unit is listed as available from the day after.`}</p>`,
    fields: [{ name: 'leaving_on', label: self ? 'I will leave on' : 'Leaving on', type: 'date', req: true }, { name: 'reason', label: 'Reason (optional)', ph: self ? 'e.g. job transfer' : '' }],
    onSubmit: async (d) => {
      const r = await api(`/api/tenants/${tenantId}/notice`, { body: d });
      closeModal(); toast(r.short ? `Saved — this is less than ${r.notice_days} days' notice` : 'Notice saved', r.short); clearSaved(); route();
    } });
}
/** Upload an agreement made outside Kiraya (on paper, at a lawyer's, another app): a PDF, or photos of its pages. */
function uploadAgreement(t, after) {
  const s = openModal(`<h3>Upload rent agreement</h3><p class="hint" style="margin-top:-4px">For an agreement made outside Kiraya. Choose its PDF, or take / choose photos of every page in order: they are joined into one PDF.</p>
    <form id="uf"><div class="f"><label>PDF or photos of the pages</label><input type="file" id="ufiles" accept="application/pdf,image/jpeg,image/png" multiple></div><div id="ulist" class="hint"></div>
      <div class="grid2"><div class="f"><label>Agreement from</label><input type="date" name="start" value="${esc(t.agreement_start || '')}"></div><div class="f"><label>Agreement till</label><input type="date" name="end" value="${esc(t.agreement_end || '')}"></div></div>
      <div class="f"><label>Note (optional)</label><input name="note" placeholder="e.g. Notarised, e-stamp no. RJ123…"></div>
      <label class="check"><input type="checkbox" name="share" checked> Tenant can see and download it</label>
      <label class="check"><input type="checkbox" name="update_tenant" checked> Also update the tenant's agreement dates</label>
      <div class="actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" style="flex:1" id="ugo">Upload</button></div></form>`);
  let picked = [];
  const inp = $('#ufiles', s);
  inp.onchange = () => {
    picked = picked.concat([...inp.files]); inp.value = '';
    $('#ulist', s).innerHTML = picked.length ? `${picked.length} file${picked.length > 1 ? 's' : ''}: ${picked.map((f, i) => `${i + 1}. ${esc(f.name)}`).join(', ')} <a href="#" id="uclr">clear</a>${picked.some((f) => f.type.startsWith('image')) ? '<br>Add more photos with the button above if pages are missing.' : ''}` : '';
    $('#uclr', s) && ($('#uclr', s).onclick = (e) => { e.preventDefault(); picked = []; inp.onchange(); });
  };
  $('#uf', s).onsubmit = async (e) => {
    e.preventDefault();
    if (!picked.length) return toast('Choose the PDF or page photos', true);
    const btn = $('#ugo', s); btn.disabled = true; btn.textContent = 'Uploading…';
    try {
      const files = [];
      for (const f of picked) files.push(await fileToDataUrl(f));
      await api(`/api/tenants/${t.id}/agreements/upload`, { body: { ...readForm(e.target), files } });
      closeModal(); toast('Agreement uploaded'); after();
    } catch (err) { fail(err); btn.disabled = false; btn.textContent = 'Upload'; }
  };
}
async function agreementPage(arg) {
  const [tenantId, firstId] = String(arg).split('~');
  let agrId = firstId ? Number(firstId) : null;
  setTop(agrId ? 'Edit rent agreement' : 'Rent agreement', { back: `tenant/${tenantId}/agreements` });
  let st = await api(agrId ? `/api/agreements/${agrId}` : `/api/tenants/${tenantId}/agreement-draft`);
  if (st.status === 'final') {
    view(`<div class="card"><h2>This agreement is final</h2><p class="hint">A finalised agreement can't be changed. Make a copy as a new draft to correct or renew it.</p>
      <div class="actions"><a class="btn" target="_blank" href="/api/agreements/${agrId}/pdf">PDF</a><button class="btn primary" id="cp">Copy to new draft</button></div></div>`);
    $('#cp').onclick = async () => { const r = await api(`/api/agreements/${agrId}/copy`, { method: 'POST' }); go(`agreement/${tenantId}/${r.id}`); };
    return;
  }
  // Clauses you changed by hand are kept (by clause) when other details change; everything else is rebuilt.
  // Changing the language rebuilds every clause in the new language, so one agreement is never half English, half Hindi.
  const edits = new Map(); // generated clause title -> { title, text } as you edited it
  const merge = (list) => list.map((c) => (edits.has(c.title) ? { ...edits.get(c.title), key: c.title } : { ...c, key: c.title }));
  if (agrId && st.generated) {
    const gen = new Map(st.generated.map((c) => [c.title, c.text]));
    for (const c of st.clauses) if (gen.get(c.title) !== c.text) edits.set(c.title, { title: c.title, text: c.text });
  }
  st.clauses = merge(st.clauses);
  const unitOpts = st.data.group_options || [];
  const F = [
    ...(unitOpts.length > 1 ? [{ legend: 'Units in this agreement', fields: unitOpts.map((o) => ({ name: 'inc_' + o.tenant_id, label: `${o.label} · ${rs(o.rent)}`, type: 'checkbox', disabled: !o.same_owner || o.tenant_id === Number(tenantId), hint: !o.same_owner ? 'Different unit owner — needs its own agreement' : o.tenant_id === Number(tenantId) ? 'This tenancy' : '' })) }] : []),
    { legend: 'Agreement', cols: true, fields: [{ name: 'lang', label: 'Language of agreement', type: 'select', full: true, options: [['en', 'English'], ['hi', 'हिंदी (Hindi)']] }, { name: 'purpose', label: 'Premises use', type: 'select', options: [['residential', 'Residential'], ['commercial', 'Commercial / shop / office']] },
      { name: 'law', label: 'State law', type: 'select', options: [['rajasthan', 'Rajasthan (Rent Control Act 2001)'], ['mta', 'State with Model Tenancy Act'], ['general', 'Other state (general)']] },
      { name: 'city', label: 'Place of signing', req: true }, { name: 'date', label: 'Date of signing', type: 'date' }] },
    { legend: 'Owner', cols: true, fields: [{ name: 'owner_name', label: 'Name', full: true }, { name: 'owner_relation', label: 'Relation', type: 'select', options: [['S/o', 'S/o (son of)'], ['D/o', 'D/o (daughter of)'], ['W/o', 'W/o (wife of)']] }, { name: 'owner_father', label: 'Father\'s / husband\'s name' },
      { name: 'owner_age', label: 'Age', type: 'number', step: 1 }, { name: 'owner_phone', label: 'Mobile', type: 'tel' }, { name: 'owner_address', label: 'Address', type: 'textarea', full: true }, { name: 'owner_id', label: 'PAN / Aadhaar (optional)', full: true }] },
    { legend: 'Tenant', cols: true, fields: [{ name: 'tenant_name', label: 'Name', full: true }, { name: 'tenant_relation', label: 'Relation', type: 'select', options: [['S/o', 'S/o'], ['D/o', 'D/o'], ['W/o', 'W/o']] }, { name: 'tenant_father', label: 'Father\'s / husband\'s name' },
      { name: 'tenant_age', label: 'Age', type: 'number', step: 1 }, { name: 'tenant_occupation', label: 'Occupation' }, { name: 'tenant_address', label: 'Permanent address', type: 'textarea', full: true }, { name: 'tenant_id', label: 'Aadhaar / ID no.', full: true },
      { name: 'members', label: 'People living', type: 'number', step: 1 }, { name: 'family', label: 'Family members', ph: 'Names' }, { name: 'business', label: 'Business (for shops)', full: true }] },
    { legend: 'Premises', cols: true, fields: [{ name: 'unit', label: 'Unit', full: true }, { name: 'address', label: 'Full address', type: 'textarea', full: true }, { name: 'area', label: 'Area (sq ft)', type: 'number' }, { name: 'parking', label: 'Parking' }] },
    { legend: 'Term', cols: true, fields: [{ name: 'start', label: 'Starts on', type: 'date' }, { name: 'months', label: 'Months', type: 'number', step: 1, hint: '11 = no registration needed' },
      { name: 'notice_days', label: 'Notice period (days)', type: 'number', step: 1 }, { name: 'lockin', label: 'Lock-in (months)', type: 'number', step: 1 }] },
    { legend: 'Money', cols: true, fields: [{ name: 'rent', label: 'Rent ₹ / month', type: 'number' }, { name: 'due_day', label: 'Due on day', type: 'number', step: 1 }, { name: 'advance', label: 'Rent paid in advance', type: 'checkbox', full: true },
      { name: 'hike_pct', label: 'Increase %', type: 'number' }, { name: 'hike_months', label: 'Every (months)', type: 'number', step: 1 }, { name: 'deposit', label: 'Security deposit ₹', type: 'number' }, { name: 'refund_days', label: 'Refund within (days)', type: 'number', step: 1 },
      { name: 'elec', label: 'Electricity', type: 'select', options: [['meter', 'Sub-meter, per unit'], ['own', 'Own connection (tenant pays board)'], ['included', 'Included in rent']] }, { name: 'elec_rate', label: '₹ per unit', type: 'number' },
      { name: 'water', label: 'Water ₹ / month', type: 'number' }, { name: 'maintenance', label: 'Maintenance ₹ / month', type: 'number' }, { name: 'late_fee', label: 'Late fee', full: true }, { name: 'upi', label: 'UPI ID' }, { name: 'bank', label: 'Bank a/c & IFSC' }] },
    { legend: 'GST', fields: [{ name: 'gst', label: 'Tenant\'s GST registration at this address', type: 'select', options: [['none', 'Not allowed / not needed'], ['tenant', 'Allowed — all GST liability on the tenant']],
        hint: 'Adds a clause that the owner and property are not liable for the tenant\'s GST, with indemnity, and a consent letter page for the GST portal' },
      { name: 'owner_gst', label: 'Are you (owner) registered under GST?', type: 'select', options: [['no', 'No'], ['yes', 'Yes — I charge GST on rent']] },
      { name: 'gst_consent', label: 'Add the GST consent letter (NOC) page', type: 'checkbox' }] },
    { legend: 'Rules', cols: true, fields: [{ name: 'pets', label: 'Pets', type: 'select', options: [['ask', 'With permission'], ['no', 'Not allowed']] }, { name: 'guest_days', label: 'Guests may stay (days)', type: 'number', step: 1 }] },
    { legend: 'Stamp paper & witnesses', cols: true, fields: [{ name: 'stamp', label: 'Stamp paper value / e-stamp no.', full: true }, { name: 'costs_by', label: 'Stamp & registration paid by', type: 'select', full: true, options: [['equal', 'Both equally'], ['tenant', 'Tenant'], ['owner', 'Owner']] },
      { name: 'witness1', label: 'Witness 1 name' }, { name: 'witness1_address', label: 'Witness 1 address' }, { name: 'witness2', label: 'Witness 2 name' }, { name: 'witness2_address', label: 'Witness 2 address' }] },
    { name: 'extra', label: 'Additional terms (optional)', type: 'textarea', ph: 'Each paragraph becomes a clause' },
  ];
  const draw = () => {
    view(`<div class="card"><div class="hint" style="margin:0">Filled in from the tenant's profile and rent details. Check everything, read the legal checks, edit any clause, then save to get the PDF. This is a drafting aid, not legal advice; have a lawyer or notary look at it if unsure.</div></div>
      <div class="card"><h2>Legal checks</h2><ul class="list" id="chk">${chkHtml(st.checks)}</ul></div>
      <div class="card"><form id="agf">${F.map((f) => fieldHtml(f, { ...st.data, ...incVals() })).join('')}</form><div class="hint" style="margin-top:8px">Clauses update by themselves when you change these details.${edits.size ? ` ${edits.size} clause${edits.size > 1 ? 's' : ''} you edited by hand ${edits.size > 1 ? 'are' : 'is'} kept as you wrote ${edits.size > 1 ? 'them' : 'it'}.` : ''}</div>${edits.size ? '<button class="btn block" id="refresh">↺ Undo my clause edits</button>' : ''}</div>
      <div class="card"><h2>Clauses <small>${st.clauses.length}</small></h2><div id="cls">${st.clauses.map((c, n) => `<div class="f"><label>${n + 1}. ${edits.has(c.key) ? '<span class="pill partial" title="Edited by you">edited</span> ' : ''}<input value="${esc(c.title)}" data-ct="${n}" style="display:inline-block;width:auto;min-height:30px;padding:4px 8px"></label><textarea data-cx="${n}" style="min-height:110px">${esc(c.text)}</textarea></div>`).join('')}</div></div>
      <div class="card" style="position:sticky;bottom:calc(var(--tabs-h) + 8px);z-index:5;box-shadow:0 -4px 16px #0002">
        <div class="hint" style="margin:0 0 8px">${agrId ? `<span class="pill partial">Draft</span> Saved — you can keep changing it until you finalise.` : 'Save as a draft first: you can check the PDF and keep editing. Finalise when everything is right.'}</div>
        <label class="check"><input type="checkbox" id="updt" ${st.data.update_tenant === false ? '' : 'checked'}> Also update the tenant's agreement dates (when finalised)</label>
        <div class="actions"><button class="btn" id="savedraft" style="flex:1">💾 Save draft</button><button class="btn" id="prev" style="flex:1">👁️ Preview PDF</button></div>
        <button class="btn primary block" id="fin" style="margin-top:8px">✓ Finalise agreement</button></div>`);
    for (const o of st.data.group_options || []) { const c = $(`#agf [name=inc_${o.tenant_id}]`); if (c && (!o.same_owner || o.tenant_id === Number(tenantId))) c.disabled = true; }
    $$('#cls textarea, #cls input').forEach((x) => x.addEventListener('input', () => {
      const n = Number(x.dataset.ct ?? x.dataset.cx);
      edits.set(st.clauses[n].key, { title: $(`[data-ct="${n}"]`).value, text: $(`[data-cx="${n}"]`).value });
    }));
    $('#refresh') && ($('#refresh').onclick = async () => { if (await confirmBox('Undo your changes to the clause text and rebuild all clauses from the details?', 'Undo edits')) { edits.clear(); refresh(); } });
    $$('#agf input, #agf select, #agf textarea').forEach((x) => x.addEventListener('change', async () => {
      if (x.name === 'lang') {
        if (edits.size && !(await confirmBox(`Switch the agreement to ${x.value === 'hi' ? 'Hindi' : 'English'}? All clauses are rewritten in that language, so your ${edits.size} hand-edited clause${edits.size > 1 ? 's' : ''} will be replaced.`, 'Switch language'))) { x.value = st.data.lang; return; }
        edits.clear();
      }
      refresh();
    }));
    $('#savedraft').onclick = () => save(false).then((ok) => ok && toast('Draft saved'));
    $('#prev').onclick = async () => {
      const ok = await save(false); if (!ok) return;
      const s = openModal(`<h3>Draft saved</h3><p class="hint">The PDF shows a <b>DRAFT</b> mark on every page until you finalise it.</p><div class="actions"><a class="btn primary" target="_blank" href="/api/agreements/${agrId}/pdf" style="flex:1">Open draft PDF</a><button class="btn" id="cls2">Keep editing</button></div>`);
      $('#cls2', s).onclick = closeModal;
    };
    $('#fin').onclick = async () => {
      if (!(await confirmBox('Finalise this agreement? After this it can\'t be changed, the DRAFT mark is removed, and the tenant can see and download it.', 'Finalise'))) return;
      if (!(await save(true))) return;
      const s = openModal(`<h3>Agreement is final</h3><p>Print it on stamp paper / e-stamp, sign every page (owner, tenant and two witnesses), then get it notarised${Number($('[name=months]').value) > 11 ? ' and <b>registered at the Sub-Registrar</b>' : ''}.</p>
        <div class="actions"><a class="btn primary" target="_blank" href="/api/agreements/${agrId}/pdf" style="flex:1">Open PDF</a><button class="btn" id="okag">Done</button></div>`);
      $('#okag', s).onclick = () => { closeModal(); go(`tenant/${tenantId}/agreements`); };
    };
  };
  const chkHtml = (cs) => cs.map((c) => `<li><div class="main"><div class="s" style="color:var(--ink);font-size:14px">${c.level === 'warn' ? '⚠️' : 'ℹ️'} ${esc(c.text)}</div></div></li>`).join('');
  const incVals = () => Object.fromEntries((st.data.group_options || []).map((o) => ['inc_' + o.tenant_id, (st.data.tenancies || []).includes(o.tenant_id)]));
  const formData = () => { const f = readForm($('#agf')); for (const o of st.data.group_options || []) if (o.tenant_id === Number(tenantId)) f['inc_' + o.tenant_id] = true; return { ...f, units_key: st.data.units_key }; };
  async function refresh() {
    const y = window.scrollY;
    try { const r = await api(`/api/tenants/${tenantId}/agreement-preview`, { body: { data: formData() } }); st = { ...st, ...r, clauses: merge(r.clauses) }; } catch (e) { fail(e); }
    draw(); window.scrollTo(0, y);
  }
  async function save(finalise) {
    const clauses = st.clauses.map((c, n) => ({ title: $(`[data-ct="${n}"]`).value, text: $(`[data-cx="${n}"]`).value }));
    const body = { data: formData(), clauses, update_tenant: $('#updt').checked, finalise };
    try {
      const r = await api(agrId ? `/api/agreements/${agrId}` : `/api/tenants/${tenantId}/agreements`, { method: agrId ? 'PUT' : 'POST', body });
      if (!agrId) { agrId = r.id; history.replaceState(null, '', `#agreement/${tenantId}/${agrId}`); setTop('Edit rent agreement', { back: `tenant/${tenantId}/agreements` }); }
      st.clauses = clauses.map((c, n) => ({ ...c, key: st.clauses[n].key }));
      if (!finalise) { const y = window.scrollY; draw(); window.scrollTo(0, y); }
      return true;
    } catch (e) { fail(e); return false; }
  }
  draw();
}

// ---------- vendors ----------
const TRADE_ICON = { Plumber: '🚰', Electrician: '💡', Carpenter: '🪚', Painter: '🎨', Mason: '🧱', 'AC / cooler repair': '❄️', 'RO / water purifier': '💧', 'Pest control': '🐜', Cleaning: '🧽', 'Lift service': '🛗', 'Generator / inverter': '🔋', 'CCTV / intercom': '📹', Internet: '🌐', 'Tank cleaning': '🛢️', Welder: '🔥', Gardener: '🌱', Other: '🧰' };
const stars = (n) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');
async function vendorsPage() {
  setTop('Vendors', { back: 'more' });
  const r = await api('/api/vendors'); const canM = isOwner() || can('repairs');
  view(`<input id="vq" type="search" placeholder="Search name, work or area" style="margin-bottom:12px">
    <div class="card" style="padding:4px 14px"><ul class="list" id="vl">${r.vendors.map((v) => `<li data-s="${esc((v.name + ' ' + v.trade + ' ' + v.area).toLowerCase())}"><div class="avatar">${TRADE_ICON[v.trade] || '🧰'}</div>
      <div class="main tap" data-vd="${v.id}"><div class="t">${esc(v.name)} <span style="color:#e6a700">${stars(v.rating)}</span></div><div class="s">${esc(v.trade)}${v.area ? ' · ' + esc(v.area) : ''}${v.rate_note ? ' · ' + esc(v.rate_note) : ''} · ${v.jobs} jobs${v.paid ? ' · paid ' + rs(v.paid) : ''}</div></div>
      ${v.phone ? `<a class="btn small" href="tel:+91${esc(v.phone)}">Call</a><a class="btn small wa" target="_blank" href="https://wa.me/91${esc(v.phone)}">WA</a>` : ''}</li>`).join('') || '<li class="empty">Add the plumber, electrician, painter and others you call, so anyone can find them.</li>'}</ul></div>
    ${canM ? '<button class="btn primary fab" id="addv">+ Vendor</button>' : ''}`);
  $('#vq').oninput = (e) => { const q = e.target.value.toLowerCase(); $$('#vl li[data-s]').forEach((li) => (li.hidden = !li.dataset.s.includes(q))); };
  $('#addv') && ($('#addv').onclick = () => vendorForm(null, r.trades));
  $$('[data-vd]').forEach((el) => (el.onclick = () => vendorDetail(Number(el.dataset.vd), r.trades, canM)));
}
function vendorForm(v, trades) {
  const s = formModal({ title: v ? `Edit ${v.name}` : 'Add vendor', values: v || { trade: 'Plumber', rating: 0 },
    fields: [{ name: 'name', label: 'Name', req: true }, { name: 'phone', label: 'Mobile', type: 'tel' }, { name: 'trade', label: 'Work', type: 'select', options: trades.map((t) => [t, `${TRADE_ICON[t] || ''} ${t}`]) },
      { name: 'area', label: 'Area / shop' }, { name: 'rate_note', label: 'Rates', ph: 'e.g. ₹300 visit, ₹500/day' }, { name: 'rating', label: 'Rating', type: 'select', options: [[0, '—'], [5, '★★★★★ Excellent'], [4, '★★★★ Good'], [3, '★★★ OK'], [2, '★★ Poor'], [1, '★ Bad']] }, { name: 'notes', label: 'Notes', type: 'textarea' }],
    extra: v ? '<button type="button" class="btn small danger" id="vdel">Remove vendor</button>' : '',
    onSubmit: async (d) => { await api('/api/vendors' + (v ? '/' + v.id : ''), { method: v ? 'PUT' : 'POST', body: d }); closeModal(); route(); } });
  $('#vdel', s) && ($('#vdel', s).onclick = async () => { closeModal(); if (await confirmBox(`Remove ${v.name}?`, 'Remove')) { await api('/api/vendors/' + v.id, { method: 'DELETE' }); route(); } });
}
async function vendorDetail(id, trades, canM) {
  const v = await api('/api/vendors/' + id);
  const s = openModal(`<h3>${TRADE_ICON[v.trade] || '🧰'} ${esc(v.name)} <span style="color:#e6a700;font-size:15px">${stars(v.rating)}</span></h3>
    <dl class="kv"><dt>Work</dt><dd>${esc(v.trade)}</dd><dt>Mobile</dt><dd>${esc(v.phone) || '—'}</dd>${v.area ? `<dt>Area</dt><dd>${esc(v.area)}</dd>` : ''}${v.rate_note ? `<dt>Rates</dt><dd>${esc(v.rate_note)}</dd>` : ''}<dt>Paid so far</dt><dd>${rs(v.paid)}</dd>${v.notes ? `<dt>Notes</dt><dd>${esc(v.notes)}</dd>` : ''}</dl>
    <h3 style="font-size:15px;margin-top:14px">Jobs</h3><ul class="list">${[...v.tickets.map((t) => `<li class="tap" onclick="closeModal();go('ticket/${t.id}')"><div class="main"><div class="t">🔧 ${esc(t.title)}</div><div class="s">${esc(t.unit_label)} · ${niceDate(t.created_at.slice(0, 10))}</div></div>${pill(t.status)}</li>`),
      ...v.work.map((w) => `<li><div class="main"><div class="t">🗓️ ${esc(w.title)}</div><div class="s">${niceDate(w.done_on)}${w.cost ? ' · ' + rs(w.cost) : ''}</div></div></li>`)].join('') || '<li class="muted">No jobs yet</li>'}</ul>
    <div class="actions">${canM ? '<button class="btn" id="ved">Edit</button>' : ''}${v.phone ? `<a class="btn" href="tel:+91${esc(v.phone)}">Call</a>` : ''}<button class="btn primary" style="flex:1" onclick="closeModal()">Close</button></div>`);
  $('#ved', s) && ($('#ved', s).onclick = () => vendorForm(v, trades));
}
async function assignVendor(k) {
  const r = await api('/api/vendors');
  const s = formModal({ title: 'Give this job to', submit: 'Assign', values: { vendor_id: k.vendor?.id || '' },
    fields: [{ name: 'vendor_id', label: 'Vendor', type: 'select', options: [['', '— nobody —'], ...r.vendors.map((v) => [v.id, `${TRADE_ICON[v.trade] || ''} ${v.name} · ${v.trade}${v.rating ? ' ' + stars(v.rating) : ''}`])] }],
    extra: r.vendors.length ? '<p class="hint">They get the job details on WhatsApp, and the tenant is told who is coming.</p>' : '<p class="hint">No vendors yet — add them in More → Vendors.</p>',
    onSubmit: async (d) => { const x = await api(`/api/tickets/${k.id}/vendor`, { body: d }); closeModal(); if (x.whatsapp) window.open(x.whatsapp, '_blank'); route(); } });
  return s;
}

// ---------- maintenance calendar ----------
const MAINT_PRESETS = [['Water tank cleaning', 'Cleaning', 'quarterly'], ['RO / water filter change', 'Repair', 'quarterly'], ['Pest control', 'Cleaning', 'quarterly'], ['Generator / DG servicing', 'Repair', 'half_yearly'],
  ['Lift AMC / servicing', 'Repair', 'monthly'], ['Fire extinguisher refill', 'Repair', 'yearly'], ['Electrical safety check', 'Electrical', 'yearly'], ['Septic tank cleaning', 'Cleaning', 'yearly'],
  ['CCTV check', 'Repair', 'monthly'], ['Inverter battery water', 'Repair', 'quarterly'], ['Painting (common areas)', 'Painting', 'yearly'], ['Property tax', 'Property tax', 'yearly'], ['Building insurance renewal', 'Insurance', 'yearly']];
const FREQ_L = { once: 'One time', weekly: 'Every week', monthly: 'Every month', quarterly: 'Every 3 months', half_yearly: 'Every 6 months', yearly: 'Every year', days: 'Every N days' };
async function maintenancePage() {
  setTop('Maintenance calendar', { back: 'more' });
  const list = await api('/api/maintenance');
  const groups = [['overdue', '🔴 Overdue'], ['due', '🟠 Due soon'], ['ok', '🟢 Later']];
  view(`${groups.map(([k, l]) => { const g = list.filter((t) => t.state === k); return g.length ? `<h3 style="font-size:15px;margin:14px 2px 8px">${l}</h3><div class="card" style="padding:4px 14px"><ul class="list">${g.map((t) => `<li>
      <div class="main tap" data-mt="${t.id}"><div class="t" style="white-space:normal">${esc(t.title)}</div><div class="s">${k === 'ok' ? 'Next ' : 'Due '}${niceDate(t.next_due)} · ${FREQ_L[t.frequency] === 'Every N days' ? `every ${t.every_days} days` : FREQ_L[t.frequency]} · ${esc(t.where)}${t.vendor ? ' · ' + esc(t.vendor.name) : ''}${t.last_done ? ' · last ' + niceDate(t.last_done) : ''}</div></div>
      <button class="btn small ${k !== 'ok' ? 'primary' : ''}" data-md="${t.id}">Done</button></li>`).join('')}</ul></div>` : ''; }).join('')
    || '<div class="empty">Add regular jobs like water-tank cleaning, lift and generator servicing, fire extinguishers, property tax. Kiraya reminds you before each is due.</div>'}
    <div class="actions" style="position:sticky;bottom:calc(var(--tabs-h) + 10px)"><button class="btn" id="mpre" style="flex:1">Add common jobs</button><button class="btn primary" id="madd" style="flex:1">+ Job</button></div>`);
  const [props, vendors] = await Promise.all([api('/api/properties').catch(() => []), api('/api/vendors').then((r) => r.vendors).catch(() => [])]);
  const form = (t) => {
    const s = formModal({ title: t?.id ? 'Edit job' : 'New maintenance job', values: t || { frequency: 'yearly', next_due: todayStr(), remind_days: 7, category: 'Repair' },
      fields: [{ name: 'title', label: 'What', req: true, ph: 'e.g. Water tank cleaning' }, { legend: 'When', cols: true, fields: [{ name: 'frequency', label: 'Repeat', type: 'select', options: Object.entries(FREQ_L) }, { name: 'every_days', label: 'N days (if every N days)', type: 'number', step: 1 },
        { name: 'next_due', label: 'Next due', type: 'date' }, { name: 'remind_days', label: 'Remind days before', type: 'number', step: 1 }] },
        { name: 'property_id', label: 'Building', type: 'select', options: [['', '— All —'], ...props.map((p) => [p.id, p.name])] },
        { name: 'vendor_id', label: 'Usual vendor', type: 'select', options: [['', '—'], ...vendors.map((v) => [v.id, `${v.name} · ${v.trade}`])] },
        { legend: 'Cost', cols: true, fields: [{ name: 'est_cost', label: 'About ₹', type: 'number' }, { name: 'category', label: 'Expense category', type: 'select', options: EXPENSE_CATS.map((c) => [c, c]) }] }, { name: 'notes', label: 'Notes', type: 'textarea' }],
      extra: t?.id ? '<button type="button" class="btn small danger" id="mdel">Delete job</button>' : '',
      onSubmit: async (d) => { await api('/api/maintenance' + (t?.id ? '/' + t.id : ''), { method: t?.id ? 'PUT' : 'POST', body: d }); closeModal(); route(); } });
    $('#mdel', s) && ($('#mdel', s).onclick = async () => { closeModal(); if (await confirmBox('Delete this job and its history?', 'Delete')) { await api('/api/maintenance/' + t.id, { method: 'DELETE' }); route(); } });
  };
  $('#madd').onclick = () => form(null);
  $('#mpre').onclick = () => {
    const s = openModal(`<h3>Common building jobs</h3><p class="hint">Tick the ones your building needs; set dates and vendors after.</p><form id="mp">${MAINT_PRESETS.map(([n, , f], k) => `<label class="check" style="padding:6px 0"><input type="checkbox" name="p${k}"> ${esc(n)} <span class="muted">· ${FREQ_L[f]}</span></label>`).join('')}
      <div class="actions"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" style="flex:1">Add ticked</button></div></form>`);
    $('#mp', s).onsubmit = async (e) => { e.preventDefault(); const picks = MAINT_PRESETS.filter((_, k) => e.target['p' + k].checked); if (!picks.length) return toast('Tick some jobs', true);
      for (const [title, category, frequency] of picks) await api('/api/maintenance', { body: { title, category, frequency, next_due: todayStr() } }).catch(fail); closeModal(); toast(`${picks.length} jobs added — set their dates`); route(); };
  };
  $$('[data-mt]').forEach((el) => (el.onclick = async () => {
    const t = await api('/api/maintenance/' + el.dataset.mt);
    const s = openModal(`<h3>${esc(t.title)}</h3><dl class="kv"><dt>Next due</dt><dd>${niceDate(t.next_due)}</dd><dt>Repeat</dt><dd>${FREQ_L[t.frequency]}</dd><dt>Where</dt><dd>${esc(t.where)}</dd>${t.vendor ? `<dt>Vendor</dt><dd>${esc(t.vendor.name)}${t.vendor.phone ? ` · <a href="tel:+91${esc(t.vendor.phone)}">${esc(t.vendor.phone)}</a>` : ''}</dd>` : ''}${t.est_cost ? `<dt>About</dt><dd>${rs(t.est_cost)}</dd>` : ''}${t.notes ? `<dt>Notes</dt><dd>${esc(t.notes)}</dd>` : ''}</dl>
      <h3 style="font-size:15px;margin-top:14px">History</h3><ul class="list">${t.logs.map((l) => `<li><div class="main"><div class="t">${niceDate(l.done_on)}${l.cost ? ' · ' + rs(l.cost) : ''}</div><div class="s">${esc(l.done_by)}${l.vendor_name ? ' · ' + esc(l.vendor_name) : ''}${l.note ? ' · ' + esc(l.note) : ''}</div></div>${l.photo ? `<a href="/uploads/${esc(l.photo)}" target="_blank" class="avatar" style="border-radius:8px"><img src="/uploads/${esc(l.photo)}"></a>` : ''}</li>`).join('') || '<li class="muted">Not done yet</li>'}</ul>
      <div class="actions"><button class="btn" id="med">Edit</button><button class="btn primary" style="flex:1" onclick="closeModal()">Close</button></div>`);
    $('#med', s).onclick = () => form(t);
  }));
  $$('[data-md]').forEach((b) => (b.onclick = () => { const t = list.find((x) => String(x.id) === b.dataset.md);
    formModal({ title: `Done: ${t.title}`, submit: 'Mark done', values: { done_on: todayStr(), cost: t.est_cost || '', vendor_id: t.vendor?.id || '', add_expense: true },
      fields: [{ name: 'done_on', label: 'Done on', type: 'date' }, { name: 'cost', label: 'Cost ₹', type: 'number' }, { name: 'vendor_id', label: 'Done by', type: 'select', options: [['', '— staff / self —'], ...vendors.map((v) => [v.id, v.name])] },
        { name: 'add_expense', label: 'Add the cost to expenses', type: 'checkbox' }, { name: 'note', label: 'Note' }, { name: 'photo', label: 'Photo / bill', type: 'file', capture: true }],
      onSubmit: async (d) => { const r = await api(`/api/maintenance/${t.id}/done`, { body: d }); closeModal(); toast(r.next_due ? `Next due ${niceDate(r.next_due)}` : 'Done'); route(); } }); }));
}
function maintCard(d) {
  if (!d.maint_due?.length) return '';
  return `<div class="card"><h2>🗓️ Maintenance due <a class="btn small" href="#maintenance">Calendar</a></h2><ul class="list">${d.maint_due.slice(0, 6).map((t) => `<li class="tap" onclick="go('maintenance')"><div class="main"><div class="t">${esc(t.title)}</div><div class="s">${esc(t.where)}${t.vendor ? ' · ' + esc(t.vendor.name) : ''}</div></div><div class="${t.state === 'overdue' ? 'red' : ''}" style="font-size:13px;text-align:right">${t.state === 'overdue' ? 'Overdue<br>' : ''}${niceDate(t.next_due)}</div></li>`).join('')}</ul></div>`;
}

// ---------- start ----------
window.go = go;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
(() => { const p = new URLSearchParams(location.search).get('open'); if (p) { history.replaceState(null, '', '/#' + p); } })();
window.kirayaOpen = (path) => go(path || '');
boot().catch(fail);
