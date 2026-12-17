const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const cron = require('node-cron');
const QRCode = require('qrcode');
const { db, DATA_DIR, getSettings, setSettings, PERMS, LANDLORD_PERMS, PROFILE_COLS, TENANT_FEATURES, tenantFeatureOn } = require('./db');
const B = require('./billing');
const { billPdf, receiptPdf, upiLink, money } = require('./pdf');
const G = require('./gdrive');
const PR = require('./profiles');
const VIS = require('./visitors');
const PUSH = require('./push');
const COMM = require('./community');
const HELP = require('./helpers');
const AMEN = require('./amenities');
const LIST = require('./listings');
const RECOVERY = require('./recovery');
const NOTICE = require('./notice');
const WEBSITE = require('./website');
const AGR = require('./agreements');
const INS = require('./inspections');
const OPS = require('./ops');
const { notify } = PUSH;

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '40mb' })); // scanned agreements can be many photos
app.use(cookieParser());
app.use(express.static(path.join(__dirname, '..', 'public')));

const UPLOADS = path.join(DATA_DIR, 'uploads');
const wrap = (fn) => (req, res) => {
  const fail = (e) => { if (!res.headersSent) res.status(400).json({ error: e.message }); };
  try { Promise.resolve(fn(req, res)).catch(fail); } catch (e) { fail(e); }
};
const num = (v, d = 0) => (v === '' || v == null || isNaN(Number(v)) ? d : Number(v));
const str = (v) => (v == null ? '' : String(v).trim());
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
const normPhone = (p) => str(p).replace(/\D/g, '').slice(-10);

// ---------- same tenant, several units ----------
/** All tenancies of the same person (by group). activeOnly = only current ones. */
function groupIds(tenantId, activeOnly) {
  const t = db.prepare('SELECT id, group_id FROM tenants WHERE id = ?').get(tenantId);
  if (!t) return [];
  if (!t.group_id) return [t.id];
  return db.prepare(`SELECT id FROM tenants WHERE group_id = ?${activeOnly ? ' AND active = 1' : ''} ORDER BY id`).all(t.group_id).map((r) => r.id);
}
/** The login (users row) that belongs to this tenancy or to any other tenancy of the same person. */
function loginOf(tenantId) {
  const ids = groupIds(tenantId);
  return ids.length ? db.prepare(`SELECT * FROM users WHERE role = 'tenant' AND tenant_id IN (${ids.map(() => '?').join(',')})`).get(...ids) : null;
}

// ---------- auth ----------
function currentUser(req) {
  const tok = req.cookies.kiraya;
  if (!tok) return null;
  const u = db.prepare(`SELECT u.id, u.role, u.name, u.phone, u.tenant_id, u.staff_id, u.landlord_id, st.perms, st.active AS staff_active, l.active AS landlord_active, s.tenant_id AS chosen_tid
    FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN staff st ON st.id = u.staff_id LEFT JOIN landlords l ON l.id = u.landlord_id WHERE s.token = ?`).get(tok);
  if (!u) return null;
  if (u.role === 'staff' && !u.staff_active) return null;
  if (u.role === 'landlord' && !u.landlord_active) return null;
  u.perms = u.role === 'owner' ? [...PERMS] : u.role === 'staff' ? (u.perms || '').split(',').filter(Boolean) : u.role === 'landlord' ? [...LANDLORD_PERMS] : [];
  if (u.role === 'landlord') u.units = db.prepare('SELECT id FROM units WHERE landlord_id = ?').all(u.landlord_id).map((r) => r.id);
  if (u.role === 'tenant') {
    // A tenant renting several units sees one unit at a time and can switch
    u.tenancies = groupIds(u.tenant_id, true);
    if (u.chosen_tid && u.tenancies.includes(u.chosen_tid)) u.tenant_id = u.chosen_tid;
  }
  delete u.staff_active; delete u.landlord_active; delete u.chosen_tid;
  return u;
}
const auth = (role) => (req, res, next) => {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Please log in' });
  if (role && u.role !== role) return res.status(403).json({ error: 'You are not allowed to do this. Ask the owner.' });
  req.user = u; next();
};
const owner = auth('owner');
/** Owner, or staff who were given at least one of these permissions. */
const can = (...perms) => (req, res, next) => {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Please log in' });
  if (u.role === 'owner' || (['staff', 'landlord'].includes(u.role) && perms.some((p) => u.perms.includes(p)))) { req.user = u; return next(); }
  res.status(403).json({ error: 'You are not allowed to do this. Ask the owner.' });
};
const staffOrOwner = can(...PERMS);
const who = (req) => (['staff', 'landlord'].includes(req.user.role) ? req.user.name : 'Owner');
// ---- unit owners see and change only their own units ----
const scoped = (u) => u?.role === 'landlord';
const unitOk = (u, unitId) => !scoped(u) || (!!unitId && u.units.includes(Number(unitId)));
const tenantOk = (u, tenantId) => { if (!scoped(u)) return true; const t = db.prepare('SELECT unit_id FROM tenants WHERE id = ?').get(tenantId); return !!t && unitOk(u, t.unit_id); };
/** Extra SQL (" AND col IN (…)") limiting rows to the user's units. */
const inUnits = (u, col) => (scoped(u) ? { sql: ` AND ${col} IN (${u.units.length ? u.units.map(() => '?').join(',') : 'NULL'})`, args: [...u.units] } : { sql: '', args: [] });
const mustTenant = (req, tenantId) => { if (!tenantOk(req.user, tenantId)) throw new Error('Tenant not found'); };
/** Unit owner of a tenant's unit (null = the main owner). */
function landlordOfTenant(tenantId) {
  return db.prepare('SELECT l.* FROM tenants t JOIN units u ON u.id = t.unit_id JOIN landlords l ON l.id = u.landlord_id WHERE t.id = ? AND l.active = 1').get(tenantId) || null;
}
const landlordUsers = (tenantId) => { const l = landlordOfTenant(tenantId); return l ? db.prepare("SELECT id FROM users WHERE role = 'landlord' AND landlord_id = ?").all(l.id).map((r) => r.id) : []; };
/** Settings as seen for this tenant's money: their unit owner's UPI and name when the unit has one. */
function payeeFor(tenantId) {
  const s = getSettings(); const l = tenantId ? landlordOfTenant(tenantId) : null;
  if (!l) return s;
  return { ...s, upi_id: l.upi_id || s.upi_id, upi_name: l.upi_id ? (l.upi_name || l.name) : s.upi_name, owner_name: l.name, owner_phone: l.phone || s.owner_phone };
}
const anyUser = auth();
function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, userId);
  res.cookie('kiraya', token, { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 180 });
}
const attempts = new Map();
function rateLimit(req) {
  const k = req.ip; const now = Date.now();
  const a = (attempts.get(k) || []).filter((t) => now - t < 15 * 60 * 1000);
  if (a.length >= 10) throw new Error('Too many attempts. Try again in 15 minutes.');
  a.push(now); attempts.set(k, a);
}
const RECOVERY_EMAIL = (u) => {
  const s = getSettings();
  const e = u.role === 'owner' ? s.owner_email : u.role === 'tenant' ? db.prepare('SELECT email FROM tenants WHERE id = ?').get(u.tenant_id)?.email
    : u.role === 'staff' ? db.prepare('SELECT email FROM staff WHERE id = ?').get(u.staff_id)?.email : db.prepare('SELECT email FROM landlords WHERE id = ?').get(u.landlord_id)?.email;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
};
const ownerExists = () => !!db.prepare("SELECT 1 FROM users WHERE role = 'owner'").get();

app.get('/api/status', (req, res) => {
  const s = getSettings();
  const cu = currentUser(req);
  res.json({ setup_needed: !ownerExists(), user: cu, recovery_email: cu ? !!RECOVERY_EMAIL(cu) : undefined, business_name: s.business_name, brand_color: s.brand_color || '', logo: s.logo || '', checkin: s.checkin !== '0', app_link: s.app_link, tenant_features: TENANT_FEATURES.filter(tenantFeatureOn), rent_in_advance: B.isAdvance(s), default_due_day: Number(s.default_due_day) || 25 });
});

app.post('/api/setup', wrap((req, res) => {
  if (ownerExists()) throw new Error('Already set up');
  const { business_name, name, phone, password, upi_id, upi_name, email } = req.body;
  if (!str(name) || normPhone(phone).length !== 10 || str(password).length < 6) throw new Error('Name, 10-digit phone and a password of at least 6 characters are needed');
  const id = db.prepare("INSERT INTO users (role, name, phone, pass_hash) VALUES ('owner', ?, ?, ?)")
    .run(str(name), normPhone(phone), bcrypt.hashSync(password, 10)).lastInsertRowid;
  setSettings({ business_name: str(business_name) || 'My Rentals', owner_name: str(name), owner_phone: normPhone(phone), upi_id: str(upi_id), upi_name: str(upi_name) || str(name), owner_email: str(email) });
  startSession(res, id);
  res.json({ ok: true });
}));

app.post('/api/login', wrap((req, res) => {
  rateLimit(req);
  const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(normPhone(req.body.phone));
  if (!u || !bcrypt.compareSync(str(req.body.password), u.pass_hash)) throw new Error('Wrong phone number or password/PIN');
  if (u.role === 'tenant') {
    if (!groupIds(u.tenant_id, true).length) throw new Error('This tenant account is closed');
  }
  if (u.role === 'staff') {
    const st = db.prepare('SELECT active FROM staff WHERE id = ?').get(u.staff_id);
    if (!st || !st.active) throw new Error('This staff login is closed');
  }
  if (u.role === 'landlord') {
    const l = db.prepare('SELECT active FROM landlords WHERE id = ?').get(u.landlord_id);
    if (!l || !l.active) throw new Error('This owner login is closed');
  }
  startSession(res, u.id);
  res.json({ ok: true, role: u.role });
}));

app.post('/api/logout', (req, res) => {
  if (req.cookies.kiraya) db.prepare('DELETE FROM sessions WHERE token = ?').run(req.cookies.kiraya);
  res.clearCookie('kiraya'); res.json({ ok: true });
});

app.post('/api/password', anyUser, wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(str(req.body.old), u.pass_hash)) throw new Error('Current password/PIN is wrong');
  if (str(req.body.new).length < 4) throw new Error('New password/PIN must be at least 4 characters');
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(bcrypt.hashSync(str(req.body.new), 10), u.id);
  res.json({ ok: true });
}));

// ---------- helpers ----------
function unitLabel(unitId) {
  if (!unitId) return '';
  const r = db.prepare('SELECT u.name, p.name AS pname FROM units u JOIN properties p ON p.id = u.property_id WHERE u.id = ?').get(unitId);
  return r ? `${r.pname} - ${r.name}` : '';
}
function tenantSummary(t) {
  const L = B.tenantLedger(t.id);
  const overdue = L.bills.filter((b) => b.status === 'overdue').reduce((a, b) => a + b.balance, 0);
  return { ...t, unit_label: unitLabel(t.unit_id), balance: L.balance, overdue: B.r2(overdue), dep: B.depositInfo(t), units_count: t.group_id ? db.prepare('SELECT COUNT(*) c FROM tenants WHERE group_id = ? AND active = 1').get(t.group_id).c : 1 };
}
function reminderFor(t) {
  const s = payeeFor(t.id); const L = B.tenantLedger(t.id);
  const last = L.bills[L.bills.length - 1];
  const lines = [`Namaste ${t.name},`];
  if (last) lines.push(`Your bill for ${last.period} is ${money(last.total)} (due ${last.due_date}).`);
  lines.push(`Total amount due: ${money(L.balance)}.`);
  const dep = B.depositInfo(t);
  if (dep.to_collect > 0) lines.push(`Security deposit still to pay: ${money(dep.to_collect)}.`);
  if (s.upi_id) lines.push(`Pay by UPI to ${s.upi_id}.`);
  lines.push('View your bill and pay in the Kiraya app.');
  lines.push(`- ${s.owner_name && landlordOfTenant(t.id) ? s.owner_name + ', ' : ''}${s.business_name}`);
  const text = lines.join('\n');
  const ph = '91' + normPhone(t.phone);
  return { text, balance: L.balance + (dep.to_collect || 0), whatsapp: `https://wa.me/${ph}?text=${encodeURIComponent(text)}`, sms: `sms:+${ph}?body=${encodeURIComponent(text)}` };
}
function saveImage(dataUrl) {
  if (!dataUrl) return null;
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataUrl);
  if (!m) throw new Error('Photo must be an image');
  const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(UPLOADS, name), Buffer.from(m[2], 'base64'));
  return name;
}
function canSeeTenant(req, tenantId) { return req.user.role === 'owner' || (req.user.role === 'staff' && req.user.perms.includes('rent')) || (scoped(req.user) && tenantOk(req.user, tenantId)) || req.user.tenant_id === tenantId; }

// ---------- settings ----------
const SECRET_KEYS = ['push_service_account', 'smtp_pass'];
const publicSettings = () => { const s = getSettings(); return { ...Object.fromEntries(Object.entries(s).filter(([k]) => !k.startsWith('gdrive_') && !SECRET_KEYS.includes(k))), smtp_pass_set: !!s.smtp_pass }; };
app.get('/api/settings', owner, (req, res) => res.json(publicSettings()));
// ---------- branding: logo + colour ----------
app.post('/api/settings/logo', owner, wrap((req, res) => {
  const old = getSettings().logo;
  const name = saveImage(req.body.logo);
  setSettings({ logo: name });
  if (old) fs.rm(path.join(UPLOADS, path.basename(old)), () => {});
  res.json({ logo: name });
}));
app.delete('/api/settings/logo', owner, wrap((req, res) => {
  const old = getSettings().logo;
  setSettings({ logo: '' });
  if (old) fs.rm(path.join(UPLOADS, path.basename(old)), () => {});
  res.json({ ok: true });
}));
/** The logo is public: the login screen and the property website show it. */
app.get('/brand/logo', (req, res) => {
  const l = getSettings().logo;
  if (!l) return res.redirect('/icon.svg');
  res.set('Cache-Control', 'public, max-age=86400').sendFile(path.join(UPLOADS, path.basename(l)), (e) => e && !res.headersSent && res.redirect('/icon.svg'));
});
app.put('/api/settings', owner, wrap((req, res) => {
  const b = { ...(req.body || {}) };
  if (!str(b.smtp_pass)) delete b.smtp_pass; else b.smtp_pass = str(b.smtp_pass).replace(/\s+/g, ''); // blank = keep; Gmail app passwords are shown with spaces
  delete b.smtp_pass_set; delete b.logo; // the logo has its own upload
  if ('brand_color' in b) b.brand_color = /^#[0-9a-f]{6}$/i.test(str(b.brand_color)) ? str(b.brand_color).toLowerCase() : '';
  setSettings(Object.fromEntries(Object.entries(b).filter(([k]) => !k.startsWith('gdrive_') && k !== 'push_service_account')));
  res.json(publicSettings());
}));

// ---------- dashboard ----------
/** The month whose bills matter now: next month once its (advance) bills exist. */
function activePeriod() {
  const cur = B.currentPeriod(); const nxt = B.nextPeriod(cur);
  return B.isAdvance() && db.prepare('SELECT 1 FROM bills WHERE period = ?').get(nxt) ? nxt : cur;
}
app.get('/api/dashboard', staffOrOwner, (req, res) => {
  const P = req.user.perms; const isOwner = req.user.role === 'owner';
  const send = res.json.bind(res);
  res.json = (d) => {
    if (!P.includes('rent')) for (const k of ['billed', 'collected', 'outstanding', 'overdue', 'pending_payments', 'deposits_pending', 'readings_pending', 'expiring', 'bills_generated']) delete d[k];
    if (!P.includes('repairs')) d.open_tickets = [];
    if (!isOwner) { delete d.gdrive; if (!P.includes('expenses')) delete d.expenses; if (!P.includes('tenants')) d.vacant = []; }
    if (scoped(req.user)) { d.landlord = db.prepare('SELECT name, upi_id FROM landlords WHERE id = ?').get(req.user.landlord_id); d.unit_count = req.user.units.length; }
    d.salaries_due = P.includes('salary') ? salariesDue() : [];
    d.verify_pending = isOwner ? PR.pendingList() : P.includes('tenants') ? PR.pendingList().filter((x) => x.type === 'tenant' && tenantOk(req.user, x.id)) : [];
    if (isOwner || P.includes('gate')) {
      const today = B.today();
      d.visitors = { today: db.prepare('SELECT COUNT(*) c FROM visitors WHERE substr(arrived_at,1,10) = ?').get(today).c,
        inside: db.prepare("SELECT COUNT(*) c FROM visitors WHERE status = 'inside'").get().c,
        waiting: db.prepare("SELECT COUNT(*) c FROM visitors WHERE status = 'waiting'").get().c };
    }
    d.maint_due = ops.canMaint(req.user) ? ops.dueList() : [];
    d.sos = scoped(req.user) ? 0 : db.prepare("SELECT COUNT(*) c FROM sos WHERE status <> 'resolved'").get().c;
    d.bookings_pending = (isOwner || (P.includes('tenants') && !scoped(req.user))) ? db.prepare("SELECT COUNT(*) c FROM bookings WHERE status = 'pending'").get().c : 0;
    d.push_configured = isOwner ? !!PUSH.account() : undefined;
    d.perms = P; d.role = req.user.role;
    return send(d);
  };
  const period = B.currentPeriod(); const td = B.today(); const ap = activePeriod();
  const tu = inUnits(req.user, 't.unit_id'); const uu = inUnits(req.user, 'u.id'); const ku = inUnits(req.user, 'k.unit_id'); const eu = inUnits(req.user, 'unit_id');
  const tenants = db.prepare(`SELECT t.* FROM tenants t WHERE t.active = 1${tu.sql}`).all(...tu.args).map(tenantSummary);
  const billed = db.prepare(`SELECT COALESCE(SUM(b.total),0) s FROM bills b JOIN tenants t ON t.id = b.tenant_id WHERE b.period = ?${tu.sql}`).get(period, ...tu.args).s;
  const collected = db.prepare(`SELECT COALESCE(SUM(p.amount),0) s FROM payments p JOIN tenants t ON t.id = p.tenant_id WHERE p.status='confirmed' AND COALESCE(p.purpose,'rent')='rent' AND substr(p.date,1,7) = ?${tu.sql}`).get(period, ...tu.args).s;
  const expenses = db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE substr(date,1,7) = ?${eu.sql}`).get(period, ...eu.args).s;
  const in30 = B.addMonths(td, 1);
  res.json({
    period,
    billed, collected, expenses,
    outstanding: B.r2(tenants.reduce((a, t) => a + Math.max(0, t.balance), 0)),
    overdue: tenants.filter((t) => t.overdue > 0).sort((a, b) => b.overdue - a.overdue),
    tenant_count: tenants.length,
    deposits_pending: tenants.filter((t) => t.dep.to_collect > 0).map((t) => ({ id: t.id, name: t.name, unit_label: t.unit_label, ...t.dep })),
    pending_payments: db.prepare(`SELECT p.*, t.name FROM payments p JOIN tenants t ON t.id = p.tenant_id WHERE p.status='pending'${tu.sql} ORDER BY p.created_at`).all(...tu.args),
    open_tickets: db.prepare(`SELECT k.*, t.name AS tenant_name FROM tickets k LEFT JOIN tenants t ON t.id = k.tenant_id WHERE k.status IN ('open','in_progress')${ku.sql} ORDER BY CASE k.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, k.created_at`).all(...ku.args)
      .map((k) => ({ ...k, unit_label: unitLabel(k.unit_id) })),
    enquiries_new: req.user.role === 'owner' || (req.user.perms || []).includes('tenants') ? website.newCount() : 0,
    under_notice: tenants.filter((t) => t.leaving_on).sort((a, b) => a.leaving_on.localeCompare(b.leaving_on)).map((t) => ({ id: t.id, name: t.name, unit_label: t.unit_label, leaving_on: t.leaving_on, notice_by: t.notice_by })),
    expiring: tenants.filter((t) => t.agreement_end && t.agreement_end <= in30 && !t.leaving_on).map((t) => ({ id: t.id, name: t.name, unit_label: t.unit_label, agreement_end: t.agreement_end })),
    vacant: db.prepare(`SELECT u.*, p.name AS pname, (SELECT file FROM unit_photos ph WHERE ph.unit_id = u.id ORDER BY sort, id LIMIT 1) AS cover, (SELECT COUNT(*) FROM unit_photos ph WHERE ph.unit_id = u.id) AS photo_count FROM units u JOIN properties p ON p.id=u.property_id WHERE u.merged_into IS NULL AND u.archived = 0 AND u.id NOT IN (SELECT unit_id FROM tenants WHERE active=1 AND unit_id IS NOT NULL)${uu.sql}`).all(...uu.args),
    ...(() => { // meter readings for last month's electricity, from the 1st of the month
      const ids = db.prepare(`SELECT t.id FROM tenants t WHERE t.active = 1 AND t.elec_metered = 1${tu.sql}`).all(...tu.args).map((r) => r.id);
      const r = B.readingsList(ids);
      return { readings_pending: r.tenants.filter((x) => !x.done).length, readings_period: r.bill_period, usage_period: r.usage_period };
    })(),
    rent_in_advance: B.isAdvance(),
    gdrive: { connected: G.status().connected, last_backup: getSettings().gdrive_last_backup, last_error: getSettings().gdrive_last_error },
    bills_generated: !!db.prepare('SELECT 1 FROM bills WHERE period = ?').get(period),
  });
});

// ---------- properties & units ----------
app.get('/api/properties', can('rent', 'tenants', 'repairs', 'expenses'), (req, res) => {
  const props = db.prepare('SELECT * FROM properties ORDER BY name').all();
  const uu = inUnits(req.user, 'u.id');
  const units = db.prepare(`SELECT u.*, t.id AS tenant_id, t.name AS tenant_name, t.leaving_on, l.name AS landlord_name FROM units u
    LEFT JOIN tenants t ON t.unit_id = u.id AND t.active = 1 LEFT JOIN landlords l ON l.id = u.landlord_id WHERE u.archived = 0${uu.sql} ORDER BY u.name`).all(...uu.args);
  for (const u of units) if (u.combined) u.parts = units.filter((x) => x.merged_into === u.id).map((x) => ({ id: x.id, name: x.name, rent: x.rent, size_sqft: x.size_sqft }));
  res.json(props.map((p) => ({ ...p, units: units.filter((u) => u.property_id === p.id) })).filter((p) => !scoped(req.user) || p.units.length));
});
app.post('/api/properties', owner, wrap((req, res) => {
  if (!str(req.body.name)) throw new Error('Name is required');
  res.json({ id: db.prepare('INSERT INTO properties (name, address) VALUES (?, ?)').run(str(req.body.name), str(req.body.address)).lastInsertRowid });
}));
app.put('/api/properties/:id', owner, wrap((req, res) => {
  db.prepare('UPDATE properties SET name = ?, address = ? WHERE id = ?').run(str(req.body.name), str(req.body.address), req.params.id); res.json({ ok: true });
}));
app.delete('/api/properties/:id', owner, wrap((req, res) => {
  const busy = db.prepare('SELECT 1 FROM tenants t JOIN units u ON u.id=t.unit_id WHERE u.property_id=? AND t.active=1').get(req.params.id);
  if (busy) throw new Error('Move out the tenants in this property first');
  db.prepare('DELETE FROM properties WHERE id = ?').run(req.params.id); res.json({ ok: true });
}));
app.post('/api/units', owner, wrap((req, res) => {
  const b = req.body; if (!str(b.name) || !b.property_id) throw new Error('Unit name and property are required');
  res.json({ id: db.prepare('INSERT INTO units (property_id, name, rent, deposit, notes, landlord_id) VALUES (?,?,?,?,?,?)').run(b.property_id, str(b.name), num(b.rent), num(b.deposit), str(b.notes), b.landlord_id || null).lastInsertRowid });
}));
app.put('/api/units/:id', owner, wrap((req, res) => {
  const b = req.body;
  db.prepare('UPDATE units SET name=?, rent=?, deposit=?, notes=?, landlord_id=? WHERE id=?').run(str(b.name), num(b.rent), num(b.deposit), str(b.notes), b.landlord_id || null, req.params.id); res.json({ ok: true });
}));
app.delete('/api/units/:id', owner, wrap((req, res) => {
  if (db.prepare('SELECT 1 FROM tenants WHERE unit_id=? AND active=1').get(req.params.id)) throw new Error('A tenant is living in this unit');
  const u = db.prepare('SELECT * FROM units WHERE id = ?').get(req.params.id);
  if (u?.merged_into) throw new Error('This unit is part of a combined unit. Split it first.');
  if (u?.combined) { splitUnit(u); return res.json({ ok: true }); } // deleting a combined unit = splitting it
  db.prepare('DELETE FROM units WHERE id = ?').run(req.params.id); res.json({ ok: true });
}));

// ---------- combined units ----------
/** Join vacant units of one building into one rentable unit. Their furniture and photos move to it. */
app.post('/api/units/combine', owner, wrap((req, res) => {
  const ids = [...new Set((req.body.unit_ids || []).map(Number).filter(Boolean))];
  if (ids.length < 2) throw new Error('Choose at least two units to combine');
  const parts = ids.map((id) => db.prepare('SELECT * FROM units WHERE id = ?').get(id));
  if (parts.some((u) => !u || u.archived)) throw new Error('Unit not found');
  if (parts.some((u) => u.merged_into || u.combined)) throw new Error('A unit that is already combined can\'t be combined again. Split it first.');
  if (new Set(parts.map((u) => u.property_id)).size > 1) throw new Error('Only units in the same building can be combined');
  if (new Set(parts.map((u) => u.landlord_id || 0)).size > 1) throw new Error('These units have different unit owners, so they can\'t be combined');
  const busy = parts.filter((u) => db.prepare('SELECT 1 FROM tenants WHERE unit_id = ? AND active = 1').get(u.id));
  if (busy.length) throw new Error(`${busy.map((u) => u.name).join(', ')} ${busy.length > 1 ? 'have' : 'has'} a tenant. Only vacant units can be combined.`);
  const sum = (k) => parts.reduce((a, u) => a + (Number(u[k]) || 0), 0);
  const first = parts[0];
  const same = (k) => (parts.every((u) => (u[k] || '') === (first[k] || '')) ? first[k] || '' : '');
  const name = str(req.body.name) || parts.map((u) => u.name).join(' + ');
  const id = db.transaction(() => {
    const cid = db.prepare(`INSERT INTO units (property_id, name, rent, deposit, notes, landlord_id, kind, size_sqft, floor, furnishing, combined, show_listing)
      VALUES (?,?,?,?,?,?,?,?,?,?,1,?)`).run(first.property_id, name, req.body.rent != null && req.body.rent !== '' ? num(req.body.rent) : sum('rent'),
      req.body.deposit != null && req.body.deposit !== '' ? num(req.body.deposit) : sum('deposit'), str(req.body.notes), first.landlord_id || null, same('kind'), parts.every((u) => Number(u.size_sqft) > 0) ? sum('size_sqft') : 0, same('floor'), same('furnishing'),
      parts.some((u) => u.show_listing) ? 1 : 0).lastInsertRowid;
    for (const u of parts) {
      db.prepare('UPDATE units SET merged_into = ? WHERE id = ?').run(cid, u.id);
      db.prepare("UPDATE unit_items SET origin_unit_id = unit_id, unit_id = ?, room = ? || ': ' || room WHERE unit_id = ?").run(cid, u.name, u.id);
      db.prepare('UPDATE unit_photos SET origin_unit_id = unit_id, unit_id = ? WHERE unit_id = ?').run(cid, u.id);
    }
    return cid;
  })();
  res.json({ id, name });
}));
/** Split a combined unit back into its parts (only when no one rents it). Past tenants keep its name in their history. */
function splitUnit(c) {
  if (db.prepare('SELECT 1 FROM tenants WHERE unit_id = ? AND active = 1').get(c.id)) throw new Error('Someone rents this combined unit. Move them out first.');
  const parts = db.prepare('SELECT * FROM units WHERE merged_into = ?').all(c.id);
  db.transaction(() => {
    for (const u of parts) {
      const pre = u.name + ': ';
      for (const it of db.prepare('SELECT id, room FROM unit_items WHERE unit_id = ? AND origin_unit_id = ?').all(c.id, u.id))
        db.prepare('UPDATE unit_items SET unit_id = ?, origin_unit_id = NULL, room = ? WHERE id = ?').run(u.id, it.room.startsWith(pre) ? it.room.slice(pre.length) || 'General' : it.room, it.id);
      db.prepare('UPDATE unit_photos SET unit_id = ?, origin_unit_id = NULL WHERE unit_id = ? AND origin_unit_id = ?').run(u.id, c.id, u.id);
    }
    // things added to the combined unit itself go to its first part
    if (parts[0]) { db.prepare('UPDATE unit_items SET unit_id = ? WHERE unit_id = ?').run(parts[0].id, c.id); db.prepare('UPDATE unit_photos SET unit_id = ? WHERE unit_id = ?').run(parts[0].id, c.id); }
    db.prepare('UPDATE units SET merged_into = NULL WHERE merged_into = ?').run(c.id);
    const used = db.prepare('SELECT 1 FROM tenants WHERE unit_id = ?').get(c.id);
    if (used) db.prepare('UPDATE units SET archived = 1, show_listing = 0 WHERE id = ?').run(c.id); // keep for past tenants' history
    else db.prepare('DELETE FROM units WHERE id = ?').run(c.id);
  })();
}
app.post('/api/units/:id/split', owner, wrap((req, res) => {
  const c = db.prepare('SELECT * FROM units WHERE id = ?').get(req.params.id);
  if (!c?.combined || c.archived) throw new Error('This is not a combined unit');
  splitUnit(c);
  res.json({ ok: true });
}));

// ---------- tenants ----------
const TENANT_FIELDS = ['unit_id', 'name', 'phone', 'email', 'id_proof', 'members', 'move_in', 'rent', 'hike_pct', 'hike_months', 'due_day',
  'water_charge', 'maintenance_charge', 'elec_metered', 'elec_rate', 'last_reading', 'deposit', 'deposit_paid', 'agreement_start', 'agreement_end', 'opening_balance', 'notes'];
function cleanTenant(b) {
  const o = {};
  for (const f of TENANT_FIELDS) {
    if (!(f in b)) continue;
    if (['name', 'email', 'id_proof', 'notes'].includes(f)) o[f] = str(b[f]);
    else if (f === 'phone') o[f] = normPhone(b[f]);
    else if (['move_in', 'agreement_start', 'agreement_end'].includes(f)) o[f] = date(b[f]);
    else if (f === 'elec_rate') o[f] = b[f] === '' || b[f] == null ? null : num(b[f]);
    else if (f === 'unit_id') o[f] = b[f] ? Number(b[f]) : null;
    else if (f === 'elec_metered') o[f] = b[f] ? 1 : 0;
    else o[f] = num(b[f]);
  }
  return o;
}
app.get('/api/tenants', can('rent', 'tenants', 'repairs'), (req, res) => {
  const all = req.query.all === '1'; const tu = inUnits(req.user, 'unit_id');
  res.json(db.prepare(`SELECT * FROM tenants WHERE ${all ? '1=1' : 'active = 1'}${tu.sql} ORDER BY active DESC, name`).all(...tu.args).map(tenantSummary));
});
app.get('/api/tenants/:id', can('rent', 'tenants'), wrap((req, res) => {
  const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.params.id);
  if (!t || !tenantOk(req.user, t.id)) throw new Error('Tenant not found');
  const L = B.tenantLedger(t.id);
  res.json({
    ...t, unit_label: unitLabel(t.unit_id), ledger: L, dep: B.depositInfo(t),
    moveout_deductions: db.prepare("SELECT COALESCE(SUM(x.deduction),0) s FROM inspection_items x WHERE x.inspection_id = (SELECT id FROM inspections WHERE tenant_id = ? AND kind = 'move_out' ORDER BY id DESC LIMIT 1)").get(t.id).s,
    all_payments: db.prepare('SELECT * FROM payments WHERE tenant_id = ? ORDER BY date DESC, id DESC').all(t.id),
    tickets: db.prepare('SELECT * FROM tickets WHERE tenant_id = ? ORDER BY created_at DESC').all(t.id),
    has_login: !!loginOf(t.id),
    group: t.group_id ? db.prepare('SELECT id, name, unit_id, active, rent FROM tenants WHERE group_id = ? AND id <> ? ORDER BY active DESC, id').all(t.group_id, t.id).map((g) => ({ ...g, unit_label: unitLabel(g.unit_id) })) : [],
    reminder: reminderFor(t),
  });
}));
app.post('/api/tenants', can('tenants'), wrap((req, res) => {
  const o = cleanTenant(req.body);
  const same = req.body.same_as ? db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.body.same_as) : null;
  if (req.body.same_as) {
    // Another unit for an existing tenant: same person, same login, their profile copied
    if (!same || !tenantOk(req.user, same.id)) throw new Error('Tenant not found');
    o.name = same.name; o.phone = same.phone;
    for (const k of [...Object.keys(PROFILE_COLS), 'email', 'id_proof', 'members']) if (!(k in o) && same[k] != null) o[k] = same[k]; // one person, one profile (incl. verification)
    if (scoped(req.user) && !unitOk(req.user, o.unit_id)) throw new Error('Choose one of your units');
    if (!o.unit_id) throw new Error('Choose the unit');
    if (db.prepare('SELECT 1 FROM tenants WHERE unit_id=? AND active=1').get(o.unit_id)) throw new Error('That unit already has a tenant');
    if (db.prepare('SELECT 1 FROM units WHERE id = ? AND (merged_into IS NOT NULL OR archived = 1)').get(o.unit_id)) throw new Error('That unit is part of a combined unit. Choose the combined unit instead.');
    if (!o.rent) o.rent = db.prepare('SELECT rent FROM units WHERE id=?').get(o.unit_id)?.rent || 0;
    o.rent_revised_on = o.agreement_start || o.move_in || B.today();
    const gid = same.group_id || same.id;
    const id = db.transaction(() => {
      if (!same.group_id) db.prepare('UPDATE tenants SET group_id = ? WHERE id = ?').run(gid, same.id);
      o.group_id = gid;
      const keys = Object.keys(o);
      return db.prepare(`INSERT INTO tenants (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => o[k])).lastInsertRowid;
    })();
    return res.json({ id, linked: true });
  }
  if (!o.name || (o.phone || '').length !== 10) throw new Error('Name and 10-digit phone are required');
  if (scoped(req.user) && !unitOk(req.user, o.unit_id)) throw new Error('Choose one of your units');
  if (o.unit_id && db.prepare('SELECT 1 FROM tenants WHERE unit_id=? AND active=1').get(o.unit_id)) throw new Error('That unit already has a tenant');
  if (o.unit_id && db.prepare('SELECT 1 FROM units WHERE id = ? AND (merged_into IS NOT NULL OR archived = 1)').get(o.unit_id)) throw new Error('That unit is part of a combined unit. Choose the combined unit instead.');
  if (db.prepare('SELECT 1 FROM users WHERE phone = ?').get(o.phone)) throw new Error('This phone number is already used by another login');
  if (!o.rent && o.unit_id) o.rent = db.prepare('SELECT rent FROM units WHERE id=?').get(o.unit_id)?.rent || 0;
  o.rent_revised_on = o.agreement_start || o.move_in || B.today();
  const keys = Object.keys(o);
  const pin = String(crypto.randomInt(1000, 10000));
  const id = db.transaction(() => {
    const tid = db.prepare(`INSERT INTO tenants (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => o[k])).lastInsertRowid;
    db.prepare("INSERT INTO users (role, name, phone, pass_hash, tenant_id) VALUES ('tenant', ?, ?, ?, ?)").run(o.name, o.phone, bcrypt.hashSync(pin, 10), tid);
    return tid;
  })();
  res.json({ id, pin });
}));
app.put('/api/tenants/:id', can('tenants'), wrap((req, res) => {
  const o = cleanTenant(req.body); const id = Number(req.params.id);
  mustTenant(req, id);
  if (scoped(req.user) && 'unit_id' in o && !unitOk(req.user, o.unit_id)) throw new Error('Choose one of your units');
  if (o.unit_id && db.prepare('SELECT 1 FROM tenants WHERE unit_id=? AND active=1 AND id<>?').get(o.unit_id, id)) throw new Error('That unit already has a tenant');
  const grp = groupIds(id);
  const lg = loginOf(id);
  if (o.phone && db.prepare('SELECT 1 FROM users WHERE phone = ? AND id <> ?').get(o.phone, lg?.id ?? -1)) throw new Error('This phone number is already used by another login');
  const keys = Object.keys(o);
  if (keys.length) db.prepare(`UPDATE tenants SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`).run(...keys.map((k) => o[k]), id);
  // the same person's other units keep the same name and phone
  if ((o.phone || o.name) && grp.length > 1) db.prepare(`UPDATE tenants SET name = COALESCE(?, name), phone = COALESCE(?, phone) WHERE id IN (${grp.map(() => '?').join(',')})`).run(o.name || null, o.phone || null, ...grp);
  if ((o.phone || o.name) && lg) db.prepare('UPDATE users SET phone = COALESCE(?, phone), name = COALESCE(?, name) WHERE id = ?').run(o.phone || null, o.name || null, lg.id);
  res.json({ ok: true });
}));
/** The same person already has a separate tenancy (made earlier with another phone): join it to this one. */
app.post('/api/tenants/:id/link', can('tenants'), wrap((req, res) => {
  const id = Number(req.params.id); const other = Number(req.body.other_id);
  mustTenant(req, id); mustTenant(req, other);
  if (id === other) throw new Error('Choose another tenancy');
  const a = db.prepare('SELECT * FROM tenants WHERE id = ?').get(id);
  const b = db.prepare('SELECT * FROM tenants WHERE id = ?').get(other);
  if (!a || !b) throw new Error('Tenant not found');
  if (a.group_id && a.group_id === b.group_id) throw new Error('Already linked');
  const keep = loginOf(id) || loginOf(other);
  const drop = loginOf(other);
  const gid = a.group_id || a.id;
  db.transaction(() => {
    if (!a.group_id) db.prepare('UPDATE tenants SET group_id = ? WHERE id = ?').run(gid, a.id);
    const moving = b.group_id ? db.prepare('SELECT id FROM tenants WHERE group_id = ?').all(b.group_id).map((r) => r.id) : [b.id];
    db.prepare(`UPDATE tenants SET group_id = ?, name = ?, phone = ? WHERE id IN (${moving.map(() => '?').join(',')})`).run(gid, a.name, a.phone, ...moving);
    // one profile for the person: fill each detail from whichever tenancy has it, on all of them
    const all = db.prepare('SELECT * FROM tenants WHERE group_id = ? ORDER BY id').all(gid);
    for (const k of [...Object.keys(PROFILE_COLS), 'email']) {
      const v = [a, ...all].map((x) => x[k]).find((x) => x != null && x !== '' && x !== 'pending' && x !== 'not_done') ?? a[k];
      db.prepare(`UPDATE tenants SET ${k} = ? WHERE group_id = ?`).run(v ?? null, gid);
    }
    if (drop && keep && drop.id !== keep.id) { db.prepare('DELETE FROM users WHERE id = ?').run(drop.id); } // one login for the person
  })();
  res.json({ ok: true });
}));
/** Separate one unit from the person's other units (it will need its own phone and PIN to log in). */
app.post('/api/tenants/:id/unlink', can('tenants'), wrap((req, res) => {
  const id = Number(req.params.id); mustTenant(req, id);
  const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(id);
  if (!t?.group_id) throw new Error('This tenancy is not linked');
  const others = db.prepare('SELECT id FROM tenants WHERE group_id = ? AND id <> ?').all(t.group_id, id).map((r) => r.id);
  const u = loginOf(id);
  db.transaction(() => {
    db.prepare('UPDATE tenants SET group_id = NULL WHERE id = ?').run(id);
    if (u && u.tenant_id === id && others.length) db.prepare('UPDATE users SET tenant_id = ? WHERE id = ?').run(others[0], u.id); // login stays with the other units
    if (others.length === 1) db.prepare('UPDATE tenants SET group_id = NULL WHERE id = ?').run(others[0]);
    else if (t.group_id === id && others.length) db.prepare('UPDATE tenants SET group_id = ? WHERE group_id = ?').run(others[0], id);
  })();
  res.json({ ok: true, needs_login: true });
}));
/** Tenant app: the units this person rents, and which one they are looking at. */
/** Self check-in: the tenant has filled in their details, photo and ID, and accepts the house rules. */
app.post('/api/me/checkin', auth('tenant'), wrap((req, res) => {
  const tid = req.user.tenant_id;
  const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tid);
  const ids = groupIds(tid);
  const q = ids.map(() => '?').join(',');
  const missing = [];
  if (!t.photo) missing.push('your photo');
  if (!str(t.father_name)) missing.push("father's / husband's name");
  if (!str(t.perm_address)) missing.push('permanent address');
  if (!str(t.emergency_name) || !str(t.emergency_phone)) missing.push('emergency contact');
  if (!db.prepare(`SELECT 1 FROM documents WHERE owner_type = 'tenant' AND owner_id IN (${q}) AND doc_type IN ('Aadhaar card','Voter ID','Driving licence','Passport')`).get(...ids)) missing.push('an ID document (Aadhaar or other)');
  if (missing.length) throw new Error('Still needed: ' + missing.join(', '));
  if (str(getSettings().house_rules) && !req.body.accept_rules) throw new Error('Please read and accept the house rules');
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  db.prepare(`UPDATE tenants SET checkin_at = ?, rules_accepted_at = ?, verify_status = CASE WHEN verify_status = 'verified' THEN 'verified' ELSE 'pending' END WHERE id IN (${q})`).run(now, getSettings().house_rules ? now : null, ...ids);
  notify({ owner: true, perms: ['tenants'], users: landlordUsers(tid) }, { title: `✅ ${t.name} completed check-in`, body: `${unitLabel(t.unit_id)} · details, photo and ID added — please verify`, path: `tenant/${tid}/profile`, channel: 'general' });
  res.json({ ok: true });
}));
app.get('/api/me/units', auth('tenant'), (req, res) => {
  res.json({ active: req.user.tenant_id, units: req.user.tenancies.map((id) => {
    const t = db.prepare('SELECT id, unit_id, rent FROM tenants WHERE id = ?').get(id);
    return { tenant_id: id, unit_label: unitLabel(t.unit_id), rent: t.rent, balance: B.tenantLedger(id).balance };
  }) });
});
app.post('/api/me/unit', auth('tenant'), wrap((req, res) => {
  const tid = Number(req.body.tenant_id);
  if (!req.user.tenancies.includes(tid)) throw new Error('Unit not found');
  db.prepare('UPDATE sessions SET tenant_id = ? WHERE token = ?').run(tid, req.cookies.kiraya);
  res.json({ ok: true });
}));
app.post('/api/tenants/:id/pin', can('tenants'), wrap((req, res) => {
  mustTenant(req, req.params.id);
  const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.params.id); if (!t) throw new Error('Tenant not found');
  const pin = String(crypto.randomInt(1000, 10000)); const hash = bcrypt.hashSync(pin, 10);
  const u = loginOf(t.id);
  if (u) { db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hash, u.id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); }
  else db.prepare("INSERT INTO users (role, name, phone, pass_hash, tenant_id) VALUES ('tenant', ?, ?, ?, ?)").run(t.name, t.phone, hash, t.id);
  res.json({ pin });
}));
app.post('/api/tenants/:id/moveout', can('tenants'), wrap((req, res) => {
  mustTenant(req, req.params.id);
  const b = req.body;
  db.prepare('UPDATE tenants SET active = 0, move_out = ?, deposit_refunded = ?, deposit_note = ?, leaving_on = NULL, notice_on = NULL WHERE id = ?')
    .run(date(b.move_out) || B.today(), num(b.deposit_refunded), str(b.deposit_note), req.params.id);
  const u = loginOf(req.params.id);
  const still = groupIds(req.params.id, true);
  if (u && still.length) {
    // still renting another unit: the login moves there
    if (!still.includes(u.tenant_id)) db.prepare('UPDATE users SET tenant_id = ? WHERE id = ?').run(still[0], u.id);
    db.prepare('UPDATE sessions SET tenant_id = NULL WHERE user_id = ? AND tenant_id = ?').run(u.id, Number(req.params.id));
  } else if (u) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  res.json({ ok: true });
}));
app.delete('/api/tenants/:id', owner, wrap((req, res) => { db.prepare('DELETE FROM tenants WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));
app.get('/api/tenants/:id/reminder', can('rent'), wrap((req, res) => {
  mustTenant(req, req.params.id);
  const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.params.id); if (!t) throw new Error('Tenant not found');
  res.json(reminderFor(t));
}));
app.get('/api/reminders', can('rent'), (req, res) => {
  const tu = inUnits(req.user, 'unit_id');
  const list = db.prepare(`SELECT * FROM tenants WHERE active = 1${tu.sql} ORDER BY name`).all(...tu.args).map((t) => ({ id: t.id, name: t.name, ...reminderFor(t) }));
  res.json(list.filter((r) => r.balance > 0));
});

// ---------- bills ----------
app.get('/api/bills', can('rent'), (req, res) => {
  const period = /^\d{4}-\d{2}$/.test(req.query.period || '') ? req.query.period : activePeriod();
  const tu = inUnits(req.user, 't.unit_id');
  const bills = db.prepare(`SELECT b.*, t.name, t.unit_id, t.phone FROM bills b JOIN tenants t ON t.id = b.tenant_id WHERE b.period = ?${tu.sql} ORDER BY t.name`).all(period, ...tu.args);
  const statusCache = {};
  for (const b of bills) {
    if (!statusCache[b.tenant_id]) statusCache[b.tenant_id] = B.tenantLedger(b.tenant_id).bills;
    const lb = statusCache[b.tenant_id].find((x) => x.id === b.id);
    Object.assign(b, { status: lb.status, balance: lb.balance, paid_amount: lb.paid_amount, usage_period: lb.usage_period, unit_label: unitLabel(b.unit_id) });
  }
  res.json({ period, bills, usage_period: B.usagePeriod(period), rent_in_advance: B.isAdvance() });
});
app.get('/api/bills/:id', can('rent'), wrap((req, res) => {
  const b = db.prepare('SELECT b.*, t.name, t.unit_id FROM bills b JOIN tenants t ON t.id = b.tenant_id WHERE b.id = ?').get(req.params.id);
  if (!b || !unitOk(req.user, b.unit_id)) throw new Error('Bill not found');
  const lb = B.tenantLedger(b.tenant_id).bills.find((x) => x.id === b.id);
  res.json({ ...b, status: lb.status, balance: lb.balance, paid_amount: lb.paid_amount, usage_period: lb.usage_period, unit_label: unitLabel(b.unit_id) });
}));
app.post('/api/bills/generate', can('rent'), wrap((req, res) => {
  const period = /^\d{4}-\d{2}$/.test(req.body.period || '') ? req.body.period : B.currentPeriod();
  const created = B.generateBills(period);
  if (created) notifyNewBills(period);
  res.json({ created });
}));
app.put('/api/bills/:id', can('rent'), wrap((req, res) => {
  const b = req.body; const cur = db.prepare('SELECT * FROM bills WHERE id = ?').get(req.params.id); if (!cur || !tenantOk(req.user, cur.tenant_id)) throw new Error('Bill not found');
  db.prepare('UPDATE bills SET rent=?, water=?, maintenance=?, other=?, other_note=?, late_fee=?, elec_rate=?, due_date=? WHERE id=?')
    .run(num(b.rent, cur.rent), num(b.water, cur.water), num(b.maintenance, cur.maintenance), num(b.other, cur.other), str(b.other_note ?? cur.other_note),
      num(b.late_fee, cur.late_fee), num(b.elec_rate, cur.elec_rate), date(b.due_date) || cur.due_date, cur.id);
  if ('elec_prev' in b && b.elec_prev !== '' && b.elec_prev != null) db.prepare('UPDATE bills SET elec_prev = ? WHERE id = ?').run(num(b.elec_prev), cur.id);
  // the current reading typed in the bill form (was ignored before, leaving electricity at 0)
  const curr = 'elec_curr' in b && b.elec_curr !== '' && b.elec_curr != null ? num(b.elec_curr) : cur.elec_curr;
  if (curr != null) B.setReading(cur.id, curr); else B.recalcBill(cur.id);
  res.json({ ok: true });
}));
/** Meter readings for every metered tenant: last month's electricity, put on the bill that charges it. */
app.get('/api/readings', can('rent'), (req, res) => {
  const tu = inUnits(req.user, 't.unit_id');
  const ids = db.prepare(`SELECT t.id FROM tenants t WHERE t.active = 1 AND t.elec_metered = 1${tu.sql} ORDER BY t.name`).all(...tu.args).map((r) => r.id);
  const r = B.readingsList(ids);
  r.tenants.forEach((x) => { x.unit_label = unitLabel(x.unit_id); });
  res.json({ ...r, rent_in_advance: B.isAdvance() });
});
app.post('/api/readings', can('rent'), wrap((req, res) => {
  const out = []; const errors = [];
  for (const [tid, v] of Object.entries(req.body.readings || {})) {
    if (v === '' || v == null) continue;
    if (!tenantOk(req.user, Number(tid))) continue;
    try { out.push({ tenant_id: Number(tid), ...B.enterReading(Number(tid), v) }); } catch (e) { errors.push(e.message); }
  }
  res.json({ saved: out.length, on_bill: out.filter((x) => x.on === 'bill').length, kept: out.filter((x) => x.on === 'kept').length, errors });
}));
app.post('/api/bills/:id/reading', can('rent'), wrap((req, res) => {
  const bl = db.prepare('SELECT tenant_id FROM bills WHERE id = ?').get(req.params.id); if (!bl || !tenantOk(req.user, bl.tenant_id)) throw new Error('Bill not found');
  B.setReading(req.params.id, num(req.body.curr)); res.json({ ok: true }); }));
app.delete('/api/bills/:id', owner, wrap((req, res) => { db.prepare('DELETE FROM bills WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));
app.get('/api/bills/:id/pdf', anyUser, wrap(async (req, res) => {
  const b = db.prepare('SELECT * FROM bills WHERE id = ?').get(req.params.id);
  if (!b || !canSeeTenant(req, b.tenant_id)) throw new Error('Bill not found');
  const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(b.tenant_id);
  const bal = B.tenantLedger(t.id).balance;
  const buf = await billPdf(b, t, unitLabel(t.unit_id), bal, B.depositInfo(t).to_collect, payeeFor(t.id));
  res.type('pdf').set('Content-Disposition', `inline; filename="Bill-${b.period}-${t.name.replace(/[^\w]+/g, '_')}.pdf"`).send(buf);
}));

// ---------- payments ----------
app.get('/api/payments', can('rent'), (req, res) => {
  const where = []; const args = [];
  if (req.query.status) { where.push('p.status = ?'); args.push(req.query.status); }
  if (/^\d{4}-\d{2}$/.test(req.query.month || '')) { where.push('substr(p.date,1,7) = ?'); args.push(req.query.month); }
  if (scoped(req.user)) { const tu = inUnits(req.user, 't.unit_id'); where.push('1=1' + tu.sql); args.push(...tu.args); }
  res.json(db.prepare(`SELECT p.*, t.name FROM payments p JOIN tenants t ON t.id = p.tenant_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.date DESC, p.id DESC LIMIT 500`).all(...args));
});
app.post('/api/payments', can('rent'), wrap((req, res) => {
  const b = req.body; if (!b.tenant_id || !(num(b.amount) > 0)) throw new Error('Tenant and amount are required');
  mustTenant(req, b.tenant_id);
  const purpose = b.purpose === 'deposit' ? 'deposit' : 'rent';
  const id = db.prepare("INSERT INTO payments (tenant_id, amount, date, method, ref, note, status, submitted_by, received_by, purpose) VALUES (?,?,?,?,?,?,'confirmed',?,?,?)")
    .run(b.tenant_id, num(b.amount), date(b.date) || B.today(), str(b.method) || 'cash', str(b.ref), str(b.note), req.user.role, who(req), purpose).lastInsertRowid;
  res.json({ id });
}));
app.post('/api/payments/:id/:action', can('rent'), wrap((req, res) => {
  if (!['confirm', 'reject'].includes(req.params.action)) throw new Error('Bad action');
  const pm0 = db.prepare('SELECT tenant_id FROM payments WHERE id = ?').get(req.params.id); if (!pm0) throw new Error('Payment not found');
  mustTenant(req, pm0.tenant_id);
  db.prepare('UPDATE payments SET status = ? WHERE id = ?').run(req.params.action === 'confirm' ? 'confirmed' : 'rejected', req.params.id);
  const pm = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
  if (pm) notify({ tenants: [pm.tenant_id] }, req.params.action === 'confirm'
    ? { title: `✅ Payment of ${money(pm.amount)} received`, body: 'Your receipt is in the app', path: 'bills', channel: 'general' }
    : { title: `Payment of ${money(pm.amount)} not found`, body: `UTR ${pm.ref} — please check with the owner`, path: 'bills', channel: 'general' });
  res.json({ ok: true });
}));
app.delete('/api/payments/:id', owner, wrap((req, res) => { db.prepare('DELETE FROM payments WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));
app.get('/api/payments/:id/pdf', anyUser, wrap(async (req, res) => {
  const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
  if (!p || !canSeeTenant(req, p.tenant_id) || p.status !== 'confirmed') throw new Error('Receipt not available');
  const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(p.tenant_id);
  let buf;
  if (p.purpose === 'deposit') buf = await receiptPdf(p, t, unitLabel(t.unit_id), B.depositInfo(t).to_collect, true, payeeFor(t.id));
  else {
    const L = B.tenantLedger(t.id);
    const after = L.entries.find((e) => e.type === 'payment' && e.id === p.id);
    buf = await receiptPdf(p, t, unitLabel(t.unit_id), after ? after.balance : L.balance, false, payeeFor(t.id));
  }
  res.type('pdf').set('Content-Disposition', `inline; filename="Receipt-${p.id}.pdf"`).send(buf);
}));

app.get('/api/upi-qr', anyUser, wrap(async (req, res) => {
  const tid = req.user.role === 'tenant' ? req.user.tenant_id : (req.query.tenant_id && tenantOk(req.user, req.query.tenant_id) ? Number(req.query.tenant_id) : null);
  const link = upiLink(payeeFor(tid), num(req.query.amount), str(req.query.note));
  if (!link) throw new Error('Owner has not set a UPI ID yet');
  res.type('png').send(await QRCode.toBuffer(link, { width: 360, margin: 1 }));
}));

// ---------- expenses ----------
app.get('/api/expenses', can('expenses', 'salary'), (req, res) => {
  const m = /^\d{4}(-\d{2})?$/.test(req.query.month || '') ? req.query.month : null;
  const where = []; const args = [];
  if (m) { where.push('e.date LIKE ?'); args.push(m + '%'); }
  if (req.user.role === 'staff' && !req.user.perms.includes('expenses')) where.push("e.category = 'Salary'");
  if (scoped(req.user)) { const eu = inUnits(req.user, 'e.unit_id'); where.push('1=1' + eu.sql); args.push(...eu.args); }
  res.json(db.prepare(`SELECT e.*, p.name AS pname FROM expenses e LEFT JOIN properties p ON p.id = e.property_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.date DESC, e.id DESC LIMIT 500`)
    .all(...args).map((e) => ({ ...e, unit_label: unitLabel(e.unit_id) })));
});
app.post('/api/expenses', can('expenses', 'repairs'), wrap((req, res) => {
  const b = req.body; if (!(num(b.amount) > 0)) throw new Error('Amount is required');
  if (req.user.role === 'staff' && !req.user.perms.includes('expenses') && !b.ticket_id) throw new Error('You can only add repair costs');
  if (scoped(req.user)) {
    if (!b.unit_id && req.user.units.length === 1) b.unit_id = req.user.units[0];
    if (!unitOk(req.user, b.unit_id)) throw new Error('Choose which of your units this expense is for');
  }
  let vendorId = b.vendor_id || null;
  if (!vendorId && b.ticket_id) vendorId = db.prepare('SELECT vendor_id FROM tickets WHERE id = ?').get(b.ticket_id)?.vendor_id || null;
  res.json({ id: db.prepare('INSERT INTO expenses (property_id, unit_id, ticket_id, category, amount, date, note, created_by, vendor_id) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(b.property_id || null, b.unit_id || null, b.ticket_id || null, str(b.category) || 'Other', num(b.amount), date(b.date) || B.today(), str(b.note), who(req), vendorId).lastInsertRowid });
}));
app.delete('/api/expenses/:id', owner, wrap((req, res) => { db.prepare('DELETE FROM expenses WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));

// ---------- maintenance tickets ----------
function ticketDetail(id) {
  const k = db.prepare('SELECT k.*, t.name AS tenant_name, t.phone AS tenant_phone FROM tickets k LEFT JOIN tenants t ON t.id = k.tenant_id WHERE k.id = ?').get(id);
  if (!k) return null;
  k.unit_label = unitLabel(k.unit_id);
  k.comments = db.prepare('SELECT * FROM ticket_comments WHERE ticket_id = ? ORDER BY id').all(id);
  k.expenses = db.prepare('SELECT * FROM expenses WHERE ticket_id = ?').all(id);
  k.vendor = k.vendor_id ? db.prepare('SELECT id, name, phone, trade FROM vendors WHERE id = ?').get(k.vendor_id) : null;
  return k;
}
app.get('/api/tickets', can('repairs'), (req, res) => {
  const st = req.query.status; const ku = inUnits(req.user, 'k.unit_id');
  const rows = db.prepare(`SELECT k.*, t.name AS tenant_name FROM tickets k LEFT JOIN tenants t ON t.id = k.tenant_id
    WHERE ${st === 'active' ? "k.status IN ('open','in_progress')" : st ? 'k.status = ?' : '1=1'}${ku.sql} ORDER BY k.updated_at DESC LIMIT 300`)
    .all(...(st && st !== 'active' ? [st] : []), ...ku.args);
  res.json(rows.map((k) => ({ ...k, unit_label: unitLabel(k.unit_id) })));
});
app.post('/api/tickets', anyUser, wrap((req, res) => {
  const b = req.body; if (!str(b.title)) throw new Error('Please describe the problem');
  let tenantId = null, unitId = b.unit_id || null;
  if (req.user.role === 'staff' && !req.user.perms.includes('repairs')) throw new Error('You are not allowed to do this. Ask the owner.');
  if (req.user.role === 'tenant') { tenantId = req.user.tenant_id; unitId = db.prepare('SELECT unit_id FROM tenants WHERE id=?').get(tenantId).unit_id; }
  else if (b.tenant_id) { tenantId = Number(b.tenant_id); mustTenant(req, tenantId); unitId = unitId || db.prepare('SELECT unit_id FROM tenants WHERE id=?').get(tenantId)?.unit_id; }
  if (scoped(req.user) && !unitOk(req.user, unitId)) throw new Error('Choose one of your tenants');
  const prio = ['low', 'normal', 'high', 'urgent'].includes(b.priority) ? b.priority : 'normal';
  const id = db.prepare('INSERT INTO tickets (tenant_id, unit_id, title, description, category, priority, photo) VALUES (?,?,?,?,?,?,?)')
    .run(tenantId, unitId, str(b.title), str(b.description), str(b.category) || 'Other', prio, saveImage(b.photo)).lastInsertRowid;
  if (req.user.role === 'tenant') notify({ owner: true, perms: ['repairs'], users: landlordUsers(tenantId) }, { title: `🔧 ${prio === 'urgent' ? 'URGENT: ' : ''}${str(b.title)}`, body: `${req.user.name} · ${unitLabel(unitId)}`, path: `ticket/${id}`, channel: prio === 'urgent' ? 'gate' : 'general' });
  res.json({ id });
}));
app.get('/api/tickets/:id', anyUser, wrap((req, res) => {
  const k = ticketDetail(req.params.id);
  if (!k || (req.user.role === 'tenant' && k.tenant_id !== req.user.tenant_id) || (req.user.role === 'staff' && !req.user.perms.includes('repairs')) || !unitOk(req.user, k.unit_id)) throw new Error('Request not found');
  res.json(k);
}));
app.put('/api/tickets/:id', can('repairs'), wrap((req, res) => {
  const st = req.body.status; if (!['open', 'in_progress', 'resolved', 'closed'].includes(st)) throw new Error('Bad status');
  const tk0 = db.prepare('SELECT unit_id FROM tickets WHERE id = ?').get(req.params.id); if (!tk0 || !unitOk(req.user, tk0.unit_id)) throw new Error('Request not found');
  db.prepare("UPDATE tickets SET status = ?, updated_at = datetime('now','localtime'), resolved_at = CASE WHEN ? IN ('resolved','closed') THEN datetime('now','localtime') ELSE NULL END WHERE id = ?")
    .run(st, st, req.params.id);
  db.prepare("INSERT INTO ticket_comments (ticket_id, author_role, author_name, body) VALUES (?, 'system', 'Status', ?)").run(req.params.id, `Status changed to ${st.replace('_', ' ')}`);
  const tk = db.prepare('SELECT tenant_id, title FROM tickets WHERE id = ?').get(req.params.id);
  if (tk?.tenant_id) notify({ tenants: [tk.tenant_id] }, { title: `🔧 ${tk.title}`, body: st === 'resolved' ? 'Marked fixed ✓' : `Now: ${st.replace('_', ' ')}`, path: `ticket/${req.params.id}`, channel: 'general' });
  res.json({ ok: true });
}));
app.post('/api/tickets/:id/comments', anyUser, wrap((req, res) => {
  const k = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id);
  if (!k || (req.user.role === 'tenant' && k.tenant_id !== req.user.tenant_id) || (req.user.role === 'staff' && !req.user.perms.includes('repairs')) || !unitOk(req.user, k.unit_id)) throw new Error('Request not found');
  if (!str(req.body.body) && !req.body.photo) throw new Error('Write a message');
  db.prepare('INSERT INTO ticket_comments (ticket_id, author_role, author_name, body, photo) VALUES (?,?,?,?,?)')
    .run(k.id, req.user.role, req.user.name, str(req.body.body), saveImage(req.body.photo));
  // tenant reopening a resolved ticket
  if (req.user.role === 'tenant' && k.status === 'resolved') db.prepare("UPDATE tickets SET status='open' WHERE id=?").run(k.id);
  if (req.user.role === 'tenant') notify({ owner: true, perms: ['repairs'], users: landlordUsers(k.tenant_id) }, { title: `💬 ${req.user.name}: ${k.title}`, body: str(req.body.body).slice(0, 160), path: `ticket/${k.id}`, channel: 'general' });
  else if (k.tenant_id) notify({ tenants: [k.tenant_id] }, { title: `💬 Update: ${k.title}`, body: str(req.body.body).slice(0, 160), path: `ticket/${k.id}`, channel: 'general' });
  db.prepare("UPDATE tickets SET updated_at = datetime('now','localtime') WHERE id = ?").run(k.id);
  res.json({ ok: true });
}));
app.get('/uploads/:file', anyUser, (req, res) => {
  const f = path.basename(req.params.file);
  const prof = canOpenAgreementFile(req.user, f) ?? PR.canOpenFile(req.user, f) ?? canOpenVisitorPhoto(req.user, f) ?? canOpenUnitPhoto(req.user, f) ?? canOpenInspectionPhoto(req.user, f); // profile, ID and visitor photos have their own rules
  if (prof === false) return res.status(404).end();
  if (prof === true) return res.set('Cache-Control', 'private, max-age=86400').sendFile(path.join(UPLOADS, f), (e) => e && res.status(404).end());
  if (req.user.role === 'staff' && !req.user.perms.includes('repairs')) return res.status(404).end();
  if (scoped(req.user)) {
    const ok = db.prepare('SELECT k.unit_id FROM tickets k WHERE k.photo = ? OR EXISTS (SELECT 1 FROM ticket_comments c WHERE c.ticket_id = k.id AND c.photo = ?)').get(f, f);
    if (!ok || !unitOk(req.user, ok.unit_id)) return res.status(404).end();
  }
  if (req.user.role === 'tenant') {
    const ok = db.prepare(`SELECT 1 FROM tickets k WHERE k.tenant_id = ? AND (k.photo = ? OR EXISTS (SELECT 1 FROM ticket_comments c WHERE c.ticket_id = k.id AND c.photo = ?))`).get(req.user.tenant_id, f, f);
    if (!ok) return res.status(404).end();
  }
  res.sendFile(path.join(UPLOADS, f), (e) => e && res.status(404).end());
});

// ---------- gate & visitors ----------
// Building features switched off for tenants: only owner & staff may use them
const FEATURE_PATHS = [['/api/visitors', 'visitors'], ['/api/passes', 'visitors'], ['/api/notices', 'notices'], ['/api/polls', 'polls'], ['/api/posts', 'board'],
  ['/api/bookings', 'bookings'], ['/api/amenities', 'bookings'], ['/api/helpers', 'helpers'], ['/api/parking', 'parking'], ['/api/sos', 'sos']];
app.use((req, res, next) => {
  const hit = FEATURE_PATHS.find(([p]) => req.path === p || req.path.startsWith(p + '/'));
  if (!hit || tenantFeatureOn(hit[1])) return next();
  const u = currentUser(req);
  if (u?.role === 'tenant') return res.status(403).json({ error: 'This is not turned on yet.' });
  next();
});
const canOpenVisitorPhoto = VIS.register(app, { can, anyUser, wrap, unitLabel, saveImage, who });
PUSH.register(app, { owner, anyUser, wrap });
COMM.register(app, { owner, anyUser, wrap, saveImage, unitLabel });
HELP.register(app, { owner, anyUser, wrap, saveImage, unitLabel });
AMEN.register(app, { owner, anyUser, can, wrap, unitLabel, tenantOk });
const canOpenUnitPhoto = LIST.register(app, { anyUser, wrap, saveImage });
RECOVERY.register(app, { wrap, rateLimit, startSession, owner });
const website = WEBSITE.register(app, { rateLimit, can, anyUser, wrap, unitLabel });
const notice = NOTICE.register(app, { anyUser, wrap, unitLabel, tenantOk, landlordUsers });
const canOpenAgreementFile = AGR.register(app, { anyUser, wrap, unitLabel, payeeFor, tenantOk });
const canOpenInspectionPhoto = INS.register(app, { anyUser, wrap, saveImage, unitLabel, tenantOk });
const ops = OPS.register(app, { anyUser, wrap, saveImage, unitLabel });

// ---------- profiles & verification ----------
const profileType = (req) => { if (!['tenant', 'staff'].includes(req.params.type)) throw new Error('Unknown profile'); return req.params.type; };
app.get('/api/profile/:type/:id', anyUser, wrap((req, res) => res.json(PR.getProfile(req.user, profileType(req), Number(req.params.id)))));
app.put('/api/profile/:type/:id', anyUser, wrap((req, res) => { PR.updateProfile(req.user, profileType(req), Number(req.params.id), req.body || {}); res.json({ ok: true }); }));
app.post('/api/profile/:type/:id/photo', anyUser, wrap((req, res) => { PR.setPhoto(req.user, profileType(req), Number(req.params.id), req.body.photo); res.json({ ok: true }); }));
app.post('/api/profile/:type/:id/docs', anyUser, wrap((req, res) => res.json({ id: PR.addDoc(req.user, profileType(req), Number(req.params.id), req.body || {}) })));
app.put('/api/profile/:type/:id/verify', anyUser, wrap((req, res) => { PR.verify(req.user, profileType(req), Number(req.params.id), req.body || {}); res.json({ ok: true }); }));
app.get('/api/profile/:type/:id/pdf', anyUser, wrap(async (req, res) => {
  const type = profileType(req); const id = Number(req.params.id);
  const unit = type === 'tenant' ? unitLabel(db.prepare('SELECT unit_id FROM tenants WHERE id = ?').get(id)?.unit_id) : '';
  const buf = await PR.profilePdf(req.user, type, id, unit);
  res.type('pdf').set('Content-Disposition', `inline; filename="Profile-${type}-${id}.pdf"`).send(buf);
}));
app.put('/api/docs/:id', anyUser, wrap((req, res) => { PR.reviewDoc(req.user, Number(req.params.id), req.body.status, req.body.note); res.json({ ok: true }); }));
app.delete('/api/docs/:id', anyUser, wrap((req, res) => { PR.deleteDoc(req.user, Number(req.params.id)); res.json({ ok: true }); }));

// ---------- unit owners ----------
function landlordOut(l) {
  const units = db.prepare('SELECT u.id, u.name, p.name AS pname FROM units u JOIN properties p ON p.id = u.property_id WHERE u.landlord_id = ? ORDER BY p.name, u.name').all(l.id);
  const tenants = db.prepare('SELECT t.* FROM tenants t JOIN units u ON u.id = t.unit_id WHERE u.landlord_id = ? AND t.active = 1').all(l.id).map(tenantSummary);
  return { ...l, units, unit_labels: units.map((u) => `${u.pname} - ${u.name}`), tenant_count: tenants.length,
    outstanding: B.r2(tenants.reduce((a, t) => a + Math.max(0, t.balance), 0)), has_login: !!db.prepare("SELECT 1 FROM users WHERE role = 'landlord' AND landlord_id = ?").get(l.id) };
}
app.get('/api/landlords', owner, (req, res) => res.json(db.prepare(`SELECT * FROM landlords ${req.query.all === '1' ? '' : 'WHERE active = 1'} ORDER BY name`).all().map(landlordOut)));
function saveLandlordUnits(id, unitIds) {
  if (!Array.isArray(unitIds)) return;
  db.transaction(() => {
    db.prepare('UPDATE units SET landlord_id = NULL WHERE landlord_id = ?').run(id);
    const st = db.prepare('UPDATE units SET landlord_id = ? WHERE id = ?');
    for (const u of unitIds.map(Number).filter(Boolean)) st.run(id, u);
  })();
}
app.post('/api/landlords', owner, wrap((req, res) => {
  const b = req.body || {}; if (!str(b.name)) throw new Error('Name is required');
  const id = db.prepare('INSERT INTO landlords (name, phone, email, upi_id, upi_name, address, notes) VALUES (?,?,?,?,?,?,?)')
    .run(str(b.name), normPhone(b.phone), str(b.email), str(b.upi_id), str(b.upi_name), str(b.address), str(b.notes)).lastInsertRowid;
  saveLandlordUnits(id, b.unit_ids);
  res.json({ id });
}));
app.put('/api/landlords/:id', owner, wrap((req, res) => {
  const b = req.body || {}; const id = Number(req.params.id);
  const l = db.prepare('SELECT * FROM landlords WHERE id = ?').get(id); if (!l) throw new Error('Not found');
  const phone = 'phone' in b ? normPhone(b.phone) : l.phone;
  if (phone && db.prepare("SELECT 1 FROM users WHERE phone = ? AND NOT (role = 'landlord' AND landlord_id = ?)").get(phone, id)) throw new Error('This phone number is already used by another login');
  db.prepare('UPDATE landlords SET name=?, phone=?, email=?, upi_id=?, upi_name=?, address=?, notes=? WHERE id=?')
    .run(str(b.name) || l.name, phone, str(b.email ?? l.email), str(b.upi_id ?? l.upi_id), str(b.upi_name ?? l.upi_name), str(b.address ?? l.address), str(b.notes ?? l.notes), id);
  db.prepare("UPDATE users SET phone = ?, name = ? WHERE role = 'landlord' AND landlord_id = ?").run(phone || 'x', str(b.name) || l.name, id);
  saveLandlordUnits(id, b.unit_ids);
  res.json({ ok: true });
}));
app.post('/api/landlords/:id/pin', owner, wrap((req, res) => {
  const l = db.prepare('SELECT * FROM landlords WHERE id = ? AND active = 1').get(req.params.id); if (!l) throw new Error('Not found');
  if (normPhone(l.phone).length !== 10) throw new Error('Add a 10-digit mobile number for this owner first');
  if (db.prepare("SELECT 1 FROM users WHERE phone = ? AND NOT (role = 'landlord' AND landlord_id = ?)").get(l.phone, l.id)) throw new Error('This phone number is already used by another login');
  const pin = String(crypto.randomInt(100000, 1000000)); const hash = bcrypt.hashSync(pin, 10);
  const u = db.prepare("SELECT id FROM users WHERE role = 'landlord' AND landlord_id = ?").get(l.id);
  if (u) { db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hash, u.id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); }
  else db.prepare("INSERT INTO users (role, name, phone, pass_hash, landlord_id) VALUES ('landlord', ?, ?, ?, ?)").run(l.name, l.phone, hash, l.id);
  res.json({ pin });
}));
app.delete('/api/landlords/:id/login', owner, wrap((req, res) => { db.prepare("DELETE FROM users WHERE role = 'landlord' AND landlord_id = ?").run(req.params.id); res.json({ ok: true }); }));
app.delete('/api/landlords/:id', owner, wrap((req, res) => {
  // Their units go back to the main owner; history (bills, payments) stays with the tenants
  db.prepare('UPDATE units SET landlord_id = NULL WHERE landlord_id = ?').run(req.params.id);
  db.prepare("DELETE FROM users WHERE role = 'landlord' AND landlord_id = ?").run(req.params.id);
  db.prepare('UPDATE landlords SET active = 0 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------- staff (guards, sweepers, managers …) & salaries ----------
const STAFF_FIELDS = ['name', 'phone', 'job', 'salary', 'pay_day', 'property_id', 'joined', 'notes'];
function cleanStaff(b) {
  const o = {};
  for (const f of STAFF_FIELDS) if (f in b) {
    if (['salary', 'pay_day'].includes(f)) o[f] = num(b[f]);
    else if (f === 'phone') o[f] = normPhone(b[f]);
    else if (f === 'joined') o[f] = date(b[f]);
    else if (f === 'property_id') o[f] = b[f] ? Number(b[f]) : null;
    else o[f] = str(b[f]);
  }
  if ('perms' in b) o.perms = (Array.isArray(b.perms) ? b.perms : String(b.perms || '').split(',')).filter((p) => PERMS.includes(p)).join(',');
  return o;
}
function salaryPaid(staffId, period) {
  return db.prepare("SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE staff_id = ? AND category = 'Salary' AND period = ?").get(staffId, period).s;
}
function salariesDue() {
  const p = B.currentPeriod();
  return db.prepare('SELECT * FROM staff WHERE active = 1 AND salary > 0 ORDER BY pay_day, name').all()
    .map((st) => ({ id: st.id, name: st.name, job: st.job, salary: st.salary, pay_day: st.pay_day, paid: salaryPaid(st.id, p), period: p }))
    .filter((st) => st.paid < st.salary);
}
app.get('/api/staff', can('salary'), (req, res) => {
  const p = B.currentPeriod(); const isOwner = req.user.role === 'owner';
  const all = req.query.all === '1';
  res.json(db.prepare(`SELECT s.*, p.name AS pname, u.id AS login_id FROM staff s LEFT JOIN properties p ON p.id = s.property_id LEFT JOIN users u ON u.staff_id = s.id
    ${all ? '' : 'WHERE s.active = 1'} ORDER BY s.active DESC, s.job, s.name`).all()
    .map((s) => ({ ...s, has_login: !!s.login_id, login_id: undefined, perms: isOwner ? s.perms : undefined, paid_this_month: salaryPaid(s.id, p), period: p })));
});
app.get('/api/staff/:id', can('salary'), wrap((req, res) => {
  const s = db.prepare('SELECT s.*, p.name AS pname FROM staff s LEFT JOIN properties p ON p.id = s.property_id WHERE s.id = ?').get(req.params.id);
  if (!s) throw new Error('Staff not found');
  s.has_login = !!db.prepare('SELECT 1 FROM users WHERE staff_id = ?').get(s.id);
  s.salaries = db.prepare("SELECT * FROM expenses WHERE staff_id = ? AND category = 'Salary' ORDER BY date DESC, id DESC").all(s.id);
  s.paid_this_month = salaryPaid(s.id, B.currentPeriod()); s.period = B.currentPeriod();
  if (req.user.role !== 'owner') delete s.perms;
  res.json(s);
}));
app.post('/api/staff', owner, wrap((req, res) => {
  const o = cleanStaff(req.body); if (!o.name) throw new Error('Name is required');
  const keys = Object.keys(o);
  res.json({ id: db.prepare(`INSERT INTO staff (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => o[k])).lastInsertRowid });
}));
app.put('/api/staff/:id', owner, wrap((req, res) => {
  const o = cleanStaff(req.body); const id = Number(req.params.id);
  if (o.phone && db.prepare('SELECT 1 FROM users WHERE phone = ? AND (staff_id IS NULL OR staff_id <> ?)').get(o.phone, id)) throw new Error('This phone number is already used by another login');
  const keys = Object.keys(o);
  if (keys.length) db.prepare(`UPDATE staff SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`).run(...keys.map((k) => o[k]), id);
  if (o.phone || o.name) db.prepare('UPDATE users SET phone = COALESCE(?, phone), name = COALESCE(?, name) WHERE staff_id = ?').run(o.phone || null, o.name || null, id);
  res.json({ ok: true });
}));
app.post('/api/staff/:id/pin', owner, wrap((req, res) => {
  const s = db.prepare('SELECT * FROM staff WHERE id = ?').get(req.params.id); if (!s) throw new Error('Staff not found');
  if (normPhone(s.phone).length !== 10) throw new Error('Add a 10-digit mobile number for this person first');
  if (db.prepare('SELECT 1 FROM users WHERE phone = ? AND (staff_id IS NULL OR staff_id <> ?)').get(s.phone, s.id)) throw new Error('This phone number is already used by another login');
  const pin = String(crypto.randomInt(100000, 1000000)); const hash = bcrypt.hashSync(pin, 10);
  const u = db.prepare('SELECT id FROM users WHERE staff_id = ?').get(s.id);
  if (u) { db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hash, u.id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); }
  else db.prepare("INSERT INTO users (role, name, phone, pass_hash, staff_id) VALUES ('staff', ?, ?, ?, ?)").run(s.name, s.phone, hash, s.id);
  res.json({ pin });
}));
app.delete('/api/staff/:id/login', owner, wrap((req, res) => { db.prepare('DELETE FROM users WHERE staff_id = ?').run(req.params.id); res.json({ ok: true }); }));
app.post('/api/staff/:id/leave', owner, wrap((req, res) => {
  db.prepare('UPDATE staff SET active = 0, left_on = ? WHERE id = ?').run(date(req.body.left_on) || B.today(), req.params.id);
  db.prepare('DELETE FROM users WHERE staff_id = ?').run(req.params.id);
  res.json({ ok: true });
}));
app.post('/api/staff/:id/rejoin', owner, wrap((req, res) => { db.prepare('UPDATE staff SET active = 1, left_on = NULL WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));
app.post('/api/staff/:id/salary', can('salary'), wrap((req, res) => {
  const s = db.prepare('SELECT * FROM staff WHERE id = ?').get(req.params.id); if (!s) throw new Error('Staff not found');
  const b = req.body; if (!(num(b.amount) > 0)) throw new Error('Enter the amount paid');
  const period = /^\d{4}-\d{2}$/.test(b.period || '') ? b.period : B.currentPeriod();
  const kind = ['salary', 'advance', 'bonus'].includes(b.kind) ? b.kind : 'salary';
  const note = `${s.job} ${s.name} — ${kind} ${period}${str(b.method) ? ' · ' + str(b.method) : ''}${str(b.note) ? ' · ' + str(b.note) : ''}`;
  const id = db.prepare("INSERT INTO expenses (property_id, staff_id, period, category, amount, date, note, created_by) VALUES (?,?,?,'Salary',?,?,?,?)")
    .run(s.property_id, s.id, period, num(b.amount), date(b.date) || B.today(), note, who(req)).lastInsertRowid;
  res.json({ id });
}));

// ---------- tenant portal ----------
app.get('/api/my', auth('tenant'), (req, res) => {
  const s = payeeFor(req.user.tenant_id);
  const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.user.tenant_id);
  const L = B.tenantLedger(t.id);
  res.json({
    deposit: B.depositInfo(t),
    profile: { complete: PR.getProfile(req.user, 'tenant', t.id).complete, verify_status: t.verify_status, photo: t.photo },
    deposit_upi_link: upiLink(s, B.depositInfo(t).to_collect, `Deposit ${t.name}`),
    tenant: { id: t.id, unit_id: t.unit_id, name: t.name, phone: t.phone, unit_label: unitLabel(t.unit_id), rent: t.rent, deposit: t.deposit, deposit_paid: t.deposit_paid, agreement_start: t.agreement_start, agreement_end: t.agreement_end, due_day: t.due_day, move_in: t.move_in, leaving_on: t.leaving_on, notice_on: t.notice_on, notice_by: t.notice_by },
    notice: { days: Number(getSettings().notice_days) || 30, allowed: getSettings().tenant_notice !== '0' },
    checkin: { enabled: getSettings().checkin !== '0', done: !!t.checkin_at, at: t.checkin_at, rules: getSettings().house_rules || '' },
    business: { rent_in_advance: B.isAdvance(s), default_due_day: Number(s.default_due_day) || 25, name: s.business_name, owner_name: s.owner_name, owner_phone: s.owner_phone, upi_id: s.upi_id, upi_name: s.upi_name },
    ledger: { balance: L.balance, bills: L.bills.slice().reverse(), charges: L.charges, entries: L.entries },
    payments: db.prepare('SELECT * FROM payments WHERE tenant_id = ? ORDER BY date DESC, id DESC').all(t.id),
    tickets: db.prepare('SELECT * FROM tickets WHERE tenant_id = ? ORDER BY updated_at DESC').all(t.id),
    upi_link: upiLink(s, L.balance > 0 ? L.balance : 0, `Rent ${t.name}`),
  });
});
app.post('/api/my/payments', auth('tenant'), wrap((req, res) => {
  const b = req.body; if (!(num(b.amount) > 0)) throw new Error('Enter the amount you paid');
  if (str(b.ref).length < 4) throw new Error('Enter the UPI transaction / UTR number from your payment app');
  const id = db.prepare("INSERT INTO payments (tenant_id, amount, date, method, ref, note, status, submitted_by, purpose) VALUES (?,?,?,?,?,?,'pending','tenant',?)")
    .run(req.user.tenant_id, num(b.amount), date(b.date) || B.today(), 'upi', str(b.ref), str(b.note), b.purpose === 'deposit' ? 'deposit' : 'rent').lastInsertRowid;
  notify(landlordOfTenant(req.user.tenant_id) ? { users: landlordUsers(req.user.tenant_id) } : { owner: true, perms: ['rent'] }, { title: `₹ ${req.user.name} says they paid ${money(num(b.amount))}`, body: `${b.purpose === 'deposit' ? 'Deposit · ' : ''}UTR ${str(b.ref)} — check your bank and confirm`, path: 'payments', channel: 'general' });
  res.json({ id });
}));

// ---------- reports, export, backup ----------
const ownerOrLandlord = (req, res, next) => { const u = currentUser(req); if (!u) return res.status(401).json({ error: 'Please log in' }); if (!['owner', 'landlord'].includes(u.role)) return res.status(403).json({ error: 'You are not allowed to do this. Ask the owner.' }); req.user = u; next(); };
app.get('/api/reports', ownerOrLandlord, (req, res) => {
  const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : B.today().slice(0, 4);
  const tu = inUnits(req.user, 't.unit_id'); const eu = inUnits(req.user, 'unit_id'); const uu = inUnits(req.user, 'u.id');
  const lid = req.query.landlord; // owner: one unit owner's figures ('main' = units without an owner)
  const lf = req.user.role === 'owner' && lid ? (lid === 'main' ? { sql: ' AND t.unit_id IN (SELECT id FROM units WHERE landlord_id IS NULL)', e: ' AND unit_id IN (SELECT id FROM units WHERE landlord_id IS NULL)', u: ' AND u.landlord_id IS NULL', args: [] }
    : { sql: ' AND t.unit_id IN (SELECT id FROM units WHERE landlord_id = ?)', e: ' AND unit_id IN (SELECT id FROM units WHERE landlord_id = ?)', u: ' AND u.landlord_id = ?', args: [Number(lid)] }) : { sql: '', e: '', u: '', args: [] };
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const p = `${year}-${String(m).padStart(2, '0')}`;
    months.push({
      period: p,
      billed: db.prepare(`SELECT COALESCE(SUM(b.total),0) s FROM bills b JOIN tenants t ON t.id = b.tenant_id WHERE b.period = ?${tu.sql}${lf.sql}`).get(p, ...tu.args, ...lf.args).s,
      collected: db.prepare(`SELECT COALESCE(SUM(p.amount),0) s FROM payments p JOIN tenants t ON t.id = p.tenant_id WHERE p.status='confirmed' AND COALESCE(p.purpose,'rent')='rent' AND substr(p.date,1,7)=?${tu.sql}${lf.sql}`).get(p, ...tu.args, ...lf.args).s,
      expenses: db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE substr(date,1,7)=?${eu.sql}${lf.e}`).get(p, ...eu.args, ...lf.args).s,
    });
  }
  const byCategory = db.prepare(`SELECT category, SUM(amount) total FROM expenses WHERE substr(date,1,4)=?${eu.sql}${lf.e} GROUP BY category ORDER BY total DESC`).all(year, ...eu.args, ...lf.args);
  const byProperty = db.prepare(`SELECT p.name, COALESCE(SUM(pay.amount),0) collected FROM properties p
    JOIN units u ON u.property_id = p.id LEFT JOIN tenants t ON t.unit_id = u.id
    LEFT JOIN payments pay ON pay.tenant_id = t.id AND pay.status='confirmed' AND COALESCE(pay.purpose,'rent')='rent' AND substr(pay.date,1,4)=? WHERE 1=1${uu.sql}${lf.u} GROUP BY p.id ORDER BY p.name`).all(year, ...uu.args, ...lf.args);
  const byOwner = req.user.role === 'owner' && !lid ? db.prepare(`SELECT COALESCE(l.name, 'Main owner') AS name, COALESCE(SUM(pay.amount),0) collected FROM units u LEFT JOIN landlords l ON l.id = u.landlord_id
    LEFT JOIN tenants t ON t.unit_id = u.id LEFT JOIN payments pay ON pay.tenant_id = t.id AND pay.status='confirmed' AND COALESCE(pay.purpose,'rent')='rent' AND substr(pay.date,1,4)=?
    GROUP BY u.landlord_id ORDER BY l.name`).all(year) : [];
  res.json({ year, months, byCategory, byProperty, byOwner });
});
function csv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}
app.get('/api/export/:kind', owner, (req, res) => {
  const q = {
    payments: "SELECT p.id, p.date, t.name AS tenant, COALESCE(p.purpose,'rent') AS for_what, p.amount, p.method, p.ref, p.status, p.received_by, p.note FROM payments p JOIN tenants t ON t.id=p.tenant_id ORDER BY p.date",
    bills: 'SELECT b.period, t.name AS tenant, b.rent, b.elec_units, b.elec_amount, b.water, b.maintenance, b.other, b.late_fee, b.total, b.due_date FROM bills b JOIN tenants t ON t.id=b.tenant_id ORDER BY b.period, t.name',
    expenses: 'SELECT e.date, p.name AS property, e.category, e.amount, e.note FROM expenses e LEFT JOIN properties p ON p.id=e.property_id ORDER BY e.date',
    tenants: "SELECT t.id, t.name, t.phone, t.email, t.move_in, t.move_out, t.active, t.rent, t.deposit, t.deposit_paid + COALESCE((SELECT SUM(amount) FROM payments p WHERE p.tenant_id=t.id AND p.status='confirmed' AND p.purpose='deposit'),0) AS deposit_received, t.deposit_refunded, t.agreement_start, t.agreement_end FROM tenants t ORDER BY t.name",
  }[req.params.kind];
  if (!q) return res.status(404).end();
  res.type('text/csv').set('Content-Disposition', `attachment; filename="kiraya-${req.params.kind}.csv"`).send(csv(db.prepare(q).all()));
});
app.get('/api/backup', owner, wrap(async (req, res) => {
  const buf = await G.makeZip();
  res.type('application/zip').set('Content-Disposition', `attachment; filename="Kiraya-backup-${B.today()}.zip"`).send(buf);
}));

// ---------- Google Drive backup ----------
app.get('/api/gdrive', owner, (req, res) => res.json(G.status()));
app.put('/api/gdrive/config', owner, wrap((req, res) => {
  const b = req.body; const o = {};
  if (b.client_id !== undefined) o.gdrive_client_id = str(b.client_id);
  if (str(b.client_secret)) o.gdrive_client_secret = str(b.client_secret); // blank = keep the saved one
  if (['daily', 'weekly', 'off'].includes(b.auto)) o.gdrive_auto = b.auto;
  if (b.keep !== undefined) o.gdrive_keep = String(Math.max(1, Math.min(365, num(b.keep, 30))));
  setSettings(o); res.json(G.status());
}));
app.post('/api/gdrive/connect', owner, wrap(async (req, res) => res.json(await G.startPairing())));
app.post('/api/gdrive/backup', owner, wrap(async (req, res) => res.json(await G.backup())));
app.get('/api/gdrive/files', owner, wrap(async (req, res) => res.json(await G.list())));
app.post('/api/gdrive/restore', owner, wrap(async (req, res) => {
  await G.restore(str(req.body.id));
  res.json({ ok: true });
  setTimeout(() => process.exit(0), 800); // Docker restarts Kiraya, which applies the restore
}));
app.delete('/api/gdrive', owner, wrap((req, res) => { G.disconnect(); res.json(G.status()); }));

app.get('/healthz', (req, res) => res.send('ok'));
app.get(/^\/(?!api|uploads).*/, (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

/** Tell tenants about bills made in the last few minutes for this month. */
function notifyNewBills(period) {
  const rows = db.prepare("SELECT tenant_id, total, due_date FROM bills WHERE period = ? AND created_at >= datetime('now','localtime','-5 minutes')").all(period);
  const [y, m] = period.split('-'); const name = new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long' });
  for (const r of rows) notify({ tenants: [r.tenant_id] }, { title: `🧾 ${name} bill: ${money(r.total)}`, body: `Due ${r.due_date}. Tap to pay by UPI.`, path: '', channel: 'general' });
}
// Reminder push to everyone with dues (owner/rent staff)
app.post('/api/reminders/push', can('rent'), wrap((req, res) => {
  let n = 0;
  const tu = inUnits(req.user, 'unit_id');
  for (const t of db.prepare(`SELECT * FROM tenants WHERE active = 1${tu.sql}`).all(...tu.args)) {
    const r = reminderFor(t); if (!(r.balance > 0)) continue;
    notify({ tenants: [t.id] }, { title: `Rent reminder: ${money(r.balance)} due`, body: 'Tap to pay by UPI in the app', path: '', channel: 'general' }); n++;
  }
  res.json({ sent: n, configured: !!PUSH.account() });
}));

// ---------- scheduled jobs ----------
function dailyJobs() {
  try { notice.remind(); } catch (e) { console.error('[kiraya] notice reminders:', e.message); }
  try {
    if (getSettings().auto_generate === '1' && ownerExists()) {
      const cur = B.currentPeriod();
      // This month's bills for anyone still missing one, and next month's bills once they are due soon (rent in advance)
      const n1 = B.generateBills(cur); const n2 = B.isAdvance() ? B.generateBills(B.nextPeriod(cur), { onlyDueSoon: true }) : 0;
      if (n1) notifyNewBills(cur); if (n2) notifyNewBills(B.nextPeriod(cur));
      if (n1 + n2) console.log(`[kiraya] made ${n1 + n2} bills`);
    }
    const f = B.applyLateFees(); if (f) console.log(`[kiraya] late fee applied on ${f} bills`);
    ops.remind();
  } catch (e) { console.error('[kiraya] daily job failed', e); }
}
cron.schedule('5 6 * * *', dailyJobs);
// Google Drive backup at 02:30 (daily, or Sundays when weekly)
cron.schedule('30 2 * * *', () => {
  const s = getSettings();
  if (!s.gdrive_refresh_token || s.gdrive_auto === 'off') return;
  if (s.gdrive_auto === 'weekly' && new Date().getDay() !== 0) return;
  G.backup().then((r) => console.log(`[kiraya] Google Drive backup ${r.name}`)).catch((e) => console.error('[kiraya] Google Drive backup failed:', e.message));
});
dailyJobs();

const PORT = process.env.PORT || 8098;
app.listen(PORT, () => console.log(`[kiraya] running on port ${PORT}`));
