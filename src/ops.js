/* Building operations: vendor directory (plumbers, electricians …) and the maintenance calendar
 * (water-tank cleaning, lift/generator servicing, fire extinguishers, property tax …). */
const { db } = require('./db');
const { notify } = require('./push');

const str = (v) => (v == null ? '' : String(v).trim());
const num = (v, d = 0) => (v === '' || v == null || isNaN(Number(v)) ? d : Number(v));
const normPhone = (p) => str(p).replace(/\D/g, '').slice(-10);
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addMonths = (s, n) => { const [y, m, dd] = s.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(Math.min(dd, dim))}`; };
const TRADES = ['Plumber', 'Electrician', 'Carpenter', 'Painter', 'Mason', 'AC / cooler repair', 'RO / water purifier', 'Pest control', 'Cleaning', 'Lift service', 'Generator / inverter', 'CCTV / intercom', 'Internet', 'Tank cleaning', 'Welder', 'Gardener', 'Other'];
const FREQ = { once: null, weekly: [7, 'd'], monthly: [1, 'm'], quarterly: [3, 'm'], half_yearly: [6, 'm'], yearly: [12, 'm'], days: null };

function nextDue(task, from) {
  if (task.frequency === 'days') return addDays(from, Math.max(1, task.every_days || 30));
  const f = FREQ[task.frequency]; if (!f) return null;
  return f[1] === 'd' ? addDays(from, f[0]) : addMonths(from, f[0]);
}

function register(app, { anyUser, wrap, saveImage, unitLabel }) {
  const canSeeVendors = (u) => u.role === 'owner' || u.role === 'landlord' || (u.role === 'staff' && (u.perms.includes('repairs') || u.perms.includes('tenants')));
  const canManageVendors = (u) => u.role === 'owner' || (u.role === 'staff' && u.perms.includes('repairs'));
  const canMaint = (u) => u.role === 'owner' || (u.role === 'staff' && u.perms.includes('repairs'));
  const must = (ok) => { if (!ok) throw new Error('You are not allowed to do this. Ask the owner.'); };
  const who = (u) => (u.role === 'owner' ? 'Owner' : u.name);

  // ---------- vendors ----------
  function vendorOut(v) {
    const jobs = db.prepare("SELECT COUNT(*) c FROM tickets WHERE vendor_id = ?").get(v.id).c + db.prepare('SELECT COUNT(*) c FROM maint_logs WHERE vendor_id = ?').get(v.id).c;
    const paid = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE vendor_id = ?').get(v.id).s;
    return { ...v, jobs, paid };
  }
  app.get('/api/vendors', anyUser, wrap((req, res) => {
    must(canSeeVendors(req.user));
    res.json({ trades: TRADES, vendors: db.prepare(`SELECT * FROM vendors ${req.query.all === '1' ? '' : 'WHERE active = 1'} ORDER BY trade, rating DESC, name`).all().map(vendorOut) });
  }));
  app.get('/api/vendors/:id', anyUser, wrap((req, res) => {
    must(canSeeVendors(req.user));
    const v = db.prepare('SELECT * FROM vendors WHERE id = ?').get(req.params.id); if (!v) throw new Error('Not found');
    const tickets = db.prepare('SELECT id, title, status, unit_id, created_at FROM tickets WHERE vendor_id = ? ORDER BY id DESC LIMIT 50').all(v.id).map((t) => ({ ...t, unit_label: unitLabel(t.unit_id) }));
    const work = db.prepare('SELECT l.*, t.title FROM maint_logs l JOIN maint_tasks t ON t.id = l.task_id WHERE l.vendor_id = ? ORDER BY l.done_on DESC LIMIT 50').all(v.id);
    const payments = req.user.role === 'landlord' ? [] : db.prepare('SELECT date, amount, category, note FROM expenses WHERE vendor_id = ? ORDER BY date DESC LIMIT 50').all(v.id);
    res.json({ ...vendorOut(v), tickets, work, payments });
  }));
  const cleanV = (b, v = {}) => ({ name: str(b.name) || v.name, phone: 'phone' in b ? normPhone(b.phone) : v.phone || '', trade: TRADES.includes(b.trade) ? b.trade : v.trade || 'Other',
    area: str(b.area ?? v.area), rate_note: str(b.rate_note ?? v.rate_note), rating: Math.max(0, Math.min(5, num(b.rating, v.rating || 0))), notes: str(b.notes ?? v.notes) });
  app.post('/api/vendors', anyUser, wrap((req, res) => {
    must(canManageVendors(req.user)); const o = cleanV(req.body || {}); if (!o.name) throw new Error('Name is required');
    res.json({ id: db.prepare('INSERT INTO vendors (name, phone, trade, area, rate_note, rating, notes) VALUES (?,?,?,?,?,?,?)').run(o.name, o.phone, o.trade, o.area, o.rate_note, o.rating, o.notes).lastInsertRowid });
  }));
  app.put('/api/vendors/:id', anyUser, wrap((req, res) => {
    must(canManageVendors(req.user)); const v = db.prepare('SELECT * FROM vendors WHERE id = ?').get(req.params.id); if (!v) throw new Error('Not found');
    const o = cleanV(req.body || {}, v);
    db.prepare('UPDATE vendors SET name=?, phone=?, trade=?, area=?, rate_note=?, rating=?, notes=? WHERE id=?').run(o.name, o.phone, o.trade, o.area, o.rate_note, o.rating, o.notes, v.id);
    res.json({ ok: true });
  }));
  app.delete('/api/vendors/:id', anyUser, wrap((req, res) => { must(canManageVendors(req.user)); db.prepare('UPDATE vendors SET active = 0 WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));

  /** Give a repair job to a vendor: saved on the request, and a ready WhatsApp message for the vendor. */
  app.post('/api/tickets/:id/vendor', anyUser, wrap((req, res) => {
    must(canSeeVendors(req.user) && (req.user.role !== 'staff' || req.user.perms.includes('repairs')));
    const k = db.prepare('SELECT * FROM tickets WHERE id = ?').get(req.params.id); if (!k) throw new Error('Request not found');
    if (req.user.role === 'landlord' && !(req.user.units || []).includes(k.unit_id)) throw new Error('Request not found');
    const v = req.body.vendor_id ? db.prepare('SELECT * FROM vendors WHERE id = ? AND active = 1').get(req.body.vendor_id) : null;
    db.prepare("UPDATE tickets SET vendor_id = ?, status = CASE WHEN status = 'open' AND ? IS NOT NULL THEN 'in_progress' ELSE status END, updated_at = datetime('now','localtime') WHERE id = ?").run(v?.id || null, v?.id || null, k.id);
    db.prepare("INSERT INTO ticket_comments (ticket_id, author_role, author_name, body) VALUES (?, 'system', 'Status', ?)").run(k.id, v ? `Given to ${v.name} (${v.trade})` : 'Vendor removed');
    const t = k.tenant_id ? db.prepare('SELECT name, phone FROM tenants WHERE id = ?').get(k.tenant_id) : null;
    const text = v ? [`Namaste ${v.name}, a repair job for you:`, `🔧 ${k.title}`, k.description ? k.description : '', `📍 ${unitLabel(k.unit_id) || 'Building'}`, t ? `Contact: ${t.name} ${t.phone}` : '', 'Please tell us when you can come.'].filter(Boolean).join('\n') : '';
    if (v && k.tenant_id) notify({ tenants: [k.tenant_id] }, { title: `🔧 ${k.title}`, body: `${v.name} (${v.trade}) will come for this repair`, path: `ticket/${k.id}`, channel: 'general' });
    res.json({ ok: true, whatsapp: v && v.phone ? `https://wa.me/91${v.phone}?text=${encodeURIComponent(text)}` : null });
  }));

  // ---------- maintenance calendar ----------
  function taskOut(t) {
    const td = today();
    const soon = addDays(td, t.remind_days || 7);
    const state = !t.active ? 'paused' : t.next_due < td ? 'overdue' : t.next_due <= soon ? 'due' : 'ok';
    const last = db.prepare('SELECT done_on, cost FROM maint_logs WHERE task_id = ? ORDER BY done_on DESC, id DESC').get(t.id);
    const v = t.vendor_id ? db.prepare('SELECT id, name, phone, trade FROM vendors WHERE id = ?').get(t.vendor_id) : null;
    const pname = t.property_id ? db.prepare('SELECT name FROM properties WHERE id = ?').get(t.property_id)?.name : '';
    return { ...t, state, last_done: last?.done_on || null, last_cost: last?.cost || 0, vendor: v, where: t.unit_id ? unitLabel(t.unit_id) : pname || 'Whole building' };
  }
  app.get('/api/maintenance', anyUser, wrap((req, res) => {
    must(canMaint(req.user));
    const rows = db.prepare(`SELECT * FROM maint_tasks ${req.query.all === '1' ? '' : 'WHERE active = 1'} ORDER BY next_due`).all().map(taskOut);
    res.json(rows);
  }));
  app.get('/api/maintenance/:id', anyUser, wrap((req, res) => {
    must(canMaint(req.user));
    const t = db.prepare('SELECT * FROM maint_tasks WHERE id = ?').get(req.params.id); if (!t) throw new Error('Not found');
    res.json({ ...taskOut(t), logs: db.prepare('SELECT l.*, v.name AS vendor_name FROM maint_logs l LEFT JOIN vendors v ON v.id = l.vendor_id WHERE l.task_id = ? ORDER BY l.done_on DESC, l.id DESC').all(t.id) });
  }));
  const cleanT = (b, t = {}) => ({
    title: str(b.title) || t.title, category: str(b.category) || t.category || 'Other', property_id: 'property_id' in b ? (b.property_id ? Number(b.property_id) : null) : t.property_id ?? null,
    unit_id: 'unit_id' in b ? (b.unit_id ? Number(b.unit_id) : null) : t.unit_id ?? null, vendor_id: 'vendor_id' in b ? (b.vendor_id ? Number(b.vendor_id) : null) : t.vendor_id ?? null,
    frequency: Object.keys(FREQ).includes(b.frequency) ? b.frequency : t.frequency || 'yearly', every_days: Math.max(0, num(b.every_days, t.every_days || 0)),
    next_due: /^\d{4}-\d{2}-\d{2}$/.test(b.next_due || '') ? b.next_due : t.next_due || today(), remind_days: Math.max(0, num(b.remind_days, t.remind_days ?? 7)),
    est_cost: num(b.est_cost, t.est_cost || 0), notes: str(b.notes ?? t.notes), active: 'active' in b ? (b.active && b.active !== '0' ? 1 : 0) : t.active ?? 1 });
  app.post('/api/maintenance', anyUser, wrap((req, res) => {
    must(canMaint(req.user)); const o = cleanT(req.body || {}); if (!o.title) throw new Error('What needs to be done?');
    const k = Object.keys(o);
    res.json({ id: db.prepare(`INSERT INTO maint_tasks (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((x) => o[x])).lastInsertRowid });
  }));
  app.put('/api/maintenance/:id', anyUser, wrap((req, res) => {
    must(canMaint(req.user)); const t = db.prepare('SELECT * FROM maint_tasks WHERE id = ?').get(req.params.id); if (!t) throw new Error('Not found');
    const o = cleanT(req.body || {}, t); const k = Object.keys(o);
    db.prepare(`UPDATE maint_tasks SET ${k.map((x) => x + ' = ?').join(', ')}, last_reminded = NULL WHERE id = ?`).run(...k.map((x) => o[x]), t.id);
    res.json({ ok: true });
  }));
  app.delete('/api/maintenance/:id', anyUser, wrap((req, res) => { must(canMaint(req.user)); db.prepare('DELETE FROM maint_tasks WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));
  /** Mark done: logs it, optionally records the cost as an expense, and moves the next due date. */
  app.post('/api/maintenance/:id/done', anyUser, wrap((req, res) => {
    must(canMaint(req.user)); const t = db.prepare('SELECT * FROM maint_tasks WHERE id = ?').get(req.params.id); if (!t) throw new Error('Not found');
    const b = req.body || {}; const doneOn = /^\d{4}-\d{2}-\d{2}$/.test(b.done_on || '') ? b.done_on : today();
    const cost = num(b.cost); const vendorId = b.vendor_id ? Number(b.vendor_id) : t.vendor_id;
    let expenseId = null;
    if (cost > 0 && b.add_expense !== false && b.add_expense !== 'false') {
      expenseId = db.prepare('INSERT INTO expenses (property_id, unit_id, category, amount, date, note, created_by, vendor_id) VALUES (?,?,?,?,?,?,?,?)')
        .run(t.property_id, t.unit_id, t.category || 'Repair', cost, doneOn, `${t.title}${str(b.note) ? ' · ' + str(b.note) : ''}`, who(req.user), vendorId || null).lastInsertRowid;
    }
    db.prepare('INSERT INTO maint_logs (task_id, done_on, cost, note, photo, done_by, vendor_id, expense_id) VALUES (?,?,?,?,?,?,?,?)')
      .run(t.id, doneOn, cost, str(b.note), saveImage(b.photo), who(req.user), vendorId || null, expenseId);
    // Keep the schedule: next date counted from the due date (or from today if it was very late)
    const base = t.next_due >= addDays(doneOn, -31) ? t.next_due : doneOn;
    const nd = nextDue(t, base);
    if (nd) db.prepare('UPDATE maint_tasks SET next_due = ?, last_reminded = NULL WHERE id = ?').run(nd <= doneOn ? nextDue(t, doneOn) : nd, t.id);
    else db.prepare('UPDATE maint_tasks SET active = 0 WHERE id = ?').run(t.id); // one-time task finished
    res.json({ ok: true, next_due: nd });
  }));

  /** Daily: remind owner & repairs staff about tasks coming due. */
  function remind() {
    const td = today();
    for (const t of db.prepare('SELECT * FROM maint_tasks WHERE active = 1 AND (last_reminded IS NULL OR last_reminded <> ?)').all(td)) {
      if (addDays(td, t.remind_days || 7) < t.next_due) continue;
      const late = t.next_due < td;
      notify({ owner: true, perms: ['repairs'] }, { title: `🗓️ ${late ? 'Overdue' : t.next_due === td ? 'Due today' : 'Coming up'}: ${t.title}`, body: `Due ${t.next_due}${t.est_cost ? ` · about Rs. ${t.est_cost}` : ''}`, path: 'maintenance', channel: 'general' });
      db.prepare('UPDATE maint_tasks SET last_reminded = ? WHERE id = ?').run(td, t.id);
    }
  }
  /** For the home screen. */
  function dueList() { return db.prepare('SELECT * FROM maint_tasks WHERE active = 1 ORDER BY next_due').all().map(taskOut).filter((t) => t.state !== 'ok'); }

  return { remind, dueList, canMaint };
}

module.exports = { register, TRADES };
