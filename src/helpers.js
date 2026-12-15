/* Daily help (maid, cook, driver, milkman …): permanent entry code, flats they work in, in/out at the gate, monthly attendance.
 * Parking slots: assigned to flats, vehicle numbers, vehicle search for the guard. */
const crypto = require('crypto');
const { db } = require('./db');
const { notify } = require('./push');

const str = (v) => (v == null ? '' : String(v).trim());
const normPhone = (p) => str(p).replace(/\D/g, '').slice(-10);
const pad = (n) => String(n).padStart(2, '0');
function now() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
const HELP_KINDS = ['Maid', 'Cook', 'Driver', 'Nanny', 'Milkman', 'Newspaper', 'Car cleaner', 'Tutor', 'Gardener', 'Other'];

function register(app, { owner, anyUser, wrap, saveImage, unitLabel }) {
  const isGate = (u) => u.role === 'owner' || (u.role === 'staff' && u.perms.includes('gate'));
  const tenantUnit = (u) => (u.role === 'tenant' ? db.prepare('SELECT unit_id FROM tenants WHERE id = ?').get(u.tenant_id)?.unit_id : null);
  const who = (u) => (u.role === 'owner' ? 'Owner' : u.name);

  function newCode() {
    for (let i = 0; i < 50; i++) {
      const c = String(crypto.randomInt(100000, 1000000));
      if (!db.prepare('SELECT 1 FROM helpers WHERE code = ?').get(c) && !db.prepare("SELECT 1 FROM passes WHERE code = ? AND status = 'active'").get(c)) return c;
    }
    throw new Error('Could not make a code, try again');
  }
  function helperOut(h, showCode) {
    const units = db.prepare('SELECT unit_id FROM helper_units WHERE helper_id = ?').all(h.id).map((r) => r.unit_id);
    const open = db.prepare('SELECT * FROM helper_attendance WHERE helper_id = ? AND out_at IS NULL ORDER BY id DESC').get(h.id);
    const today = now().slice(0, 10);
    const todayRows = db.prepare('SELECT in_at, out_at FROM helper_attendance WHERE helper_id = ? AND date = ? ORDER BY id').all(h.id, today);
    return { ...h, code: showCode ? h.code : undefined, units, unit_labels: units.map(unitLabel), inside: !!open, in_since: open?.in_at || null, today: todayRows };
  }
  function canSee(u, h) {
    if (isGate(u)) return true;
    const unit = tenantUnit(u);
    return !!unit && !!db.prepare('SELECT 1 FROM helper_units WHERE helper_id = ? AND unit_id = ?').get(h.id, unit);
  }

  app.get('/api/helpers', anyUser, wrap((req, res) => {
    const u = req.user;
    if (isGate(u)) return res.json(db.prepare(`SELECT * FROM helpers ${req.query.all === '1' ? '' : 'WHERE active = 1'} ORDER BY kind, name`).all().map((h) => helperOut(h, true)));
    const unit = tenantUnit(u); if (!unit) throw new Error('You are not allowed to do this. Ask the owner.');
    res.json(db.prepare('SELECT h.* FROM helpers h JOIN helper_units x ON x.helper_id = h.id WHERE x.unit_id = ? AND h.active = 1 ORDER BY h.name').all(unit).map((h) => helperOut(h, true)));
  }));

  app.post('/api/helpers', anyUser, wrap((req, res) => {
    const u = req.user; const b = req.body || {};
    if (!isGate(u) && u.role !== 'tenant') throw new Error('You are not allowed to do this. Ask the owner.');
    if (!str(b.name)) throw new Error('Enter the name');
    const phone = normPhone(b.phone);
    const unitIds = u.role === 'tenant' ? [tenantUnit(u)].filter(Boolean) : (b.unit_ids || []).map(Number).filter(Boolean);
    // Same person already registered (by mobile)? Just add this flat to them.
    let h = phone ? db.prepare('SELECT * FROM helpers WHERE phone = ? AND active = 1').get(phone) : null;
    if (!h) {
      const id = db.prepare('INSERT INTO helpers (name, phone, kind, photo, code, added_by, notes) VALUES (?,?,?,?,?,?,?)')
        .run(str(b.name), phone, HELP_KINDS.includes(b.kind) ? b.kind : 'Other', saveImage(b.photo), newCode(), who(u), str(b.notes)).lastInsertRowid;
      h = db.prepare('SELECT * FROM helpers WHERE id = ?').get(id);
    } else if (b.photo && !h.photo) db.prepare('UPDATE helpers SET photo = ? WHERE id = ?').run(saveImage(b.photo), h.id);
    const st = db.prepare('INSERT OR IGNORE INTO helper_units (helper_id, unit_id) VALUES (?, ?)');
    for (const unitId of unitIds) st.run(h.id, unitId);
    res.json(helperOut(db.prepare('SELECT * FROM helpers WHERE id = ?').get(h.id), true));
  }));

  app.put('/api/helpers/:id', anyUser, wrap((req, res) => {
    const u = req.user; if (!isGate(u)) throw new Error('Only the owner or the gate can edit daily help');
    const b = req.body || {}; const h = db.prepare('SELECT * FROM helpers WHERE id = ?').get(req.params.id); if (!h) throw new Error('Not found');
    db.prepare('UPDATE helpers SET name = ?, phone = ?, kind = ?, notes = ?, photo = COALESCE(?, photo) WHERE id = ?')
      .run(str(b.name) || h.name, normPhone(b.phone), HELP_KINDS.includes(b.kind) ? b.kind : h.kind, str(b.notes), saveImage(b.photo), h.id);
    if (Array.isArray(b.unit_ids)) {
      db.prepare('DELETE FROM helper_units WHERE helper_id = ?').run(h.id);
      const st = db.prepare('INSERT OR IGNORE INTO helper_units (helper_id, unit_id) VALUES (?, ?)');
      for (const x of b.unit_ids.map(Number).filter(Boolean)) st.run(h.id, x);
    }
    res.json({ ok: true });
  }));
  app.post('/api/helpers/:id/newcode', anyUser, wrap((req, res) => {
    const h = db.prepare('SELECT * FROM helpers WHERE id = ?').get(req.params.id);
    if (!h || !canSee(req.user, h)) throw new Error('Not found');
    const code = newCode(); db.prepare('UPDATE helpers SET code = ? WHERE id = ?').run(code, h.id); res.json({ code });
  }));
  /** Tenant: stop this person from coming to my flat. Owner/gate: remove them completely. */
  app.delete('/api/helpers/:id', anyUser, wrap((req, res) => {
    const u = req.user; const h = db.prepare('SELECT * FROM helpers WHERE id = ?').get(req.params.id); if (!h) throw new Error('Not found');
    if (isGate(u) && req.query.unit !== 'mine') { db.prepare('UPDATE helpers SET active = 0 WHERE id = ?').run(h.id); return res.json({ ok: true }); }
    const unit = tenantUnit(u); if (!unit) throw new Error('Not found');
    db.prepare('DELETE FROM helper_units WHERE helper_id = ? AND unit_id = ?').run(h.id, unit);
    res.json({ ok: true });
  }));

  app.post('/api/helpers/code', anyUser, wrap((req, res) => {
    if (!isGate(req.user)) throw new Error('Not allowed');
    const h = db.prepare('SELECT * FROM helpers WHERE code = ? AND active = 1').get(str(req.body.code).replace(/\D/g, ''));
    res.json(h ? helperOut(h, false) : null);
  }));
  app.post('/api/helpers/:id/:dir', anyUser, wrap((req, res) => {
    if (!['in', 'out'].includes(req.params.dir)) throw new Error('Unknown action');
    const u = req.user; if (!isGate(u)) throw new Error('Only the gate can mark daily help in/out');
    const h = db.prepare('SELECT * FROM helpers WHERE id = ? AND active = 1').get(req.params.id); if (!h) throw new Error('Not found');
    const open = db.prepare('SELECT * FROM helper_attendance WHERE helper_id = ? AND out_at IS NULL ORDER BY id DESC').get(h.id);
    const t = now();
    if (req.params.dir === 'in') {
      if (open) throw new Error(`${h.name} is already inside since ${open.in_at.slice(11)}`);
      db.prepare('INSERT INTO helper_attendance (helper_id, date, in_at, guard) VALUES (?,?,?,?)').run(h.id, t.slice(0, 10), t, who(u));
      const tenants = db.prepare('SELECT t.id FROM tenants t JOIN helper_units x ON x.unit_id = t.unit_id WHERE x.helper_id = ? AND t.active = 1').all(h.id).map((r) => r.id);
      notify({ tenants }, { feature: 'helpers', title: `${h.kind === 'Maid' ? '🧹' : '👤'} ${h.name} came in`, body: `${h.kind} · ${t.slice(11)}`, path: 'helpers', channel: 'general' });
    } else {
      if (!open) throw new Error(`${h.name} is not inside`);
      db.prepare('UPDATE helper_attendance SET out_at = ? WHERE id = ?').run(t, open.id);
    }
    res.json(helperOut(db.prepare('SELECT * FROM helpers WHERE id = ?').get(h.id), false));
  }));

  app.get('/api/helpers/:id/attendance', anyUser, wrap((req, res) => {
    const h = db.prepare('SELECT * FROM helpers WHERE id = ?').get(req.params.id);
    if (!h || !canSee(req.user, h)) throw new Error('Not found');
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : now().slice(0, 7);
    const rows = db.prepare('SELECT date, in_at, out_at FROM helper_attendance WHERE helper_id = ? AND substr(date,1,7) = ? ORDER BY id').all(h.id, month);
    const days = {};
    for (const r of rows) (days[r.date] = days[r.date] || []).push({ in: r.in_at?.slice(11), out: r.out_at?.slice(11) || null });
    res.json({ helper: helperOut(h, true), month, days, present: Object.keys(days).length });
  }));

  // ---------- parking ----------
  app.get('/api/parking', anyUser, wrap((req, res) => {
    const u = req.user;
    let rows;
    if (isGate(u)) rows = db.prepare('SELECT s.*, p.name AS pname FROM parking_slots s LEFT JOIN properties p ON p.id = s.property_id ORDER BY p.name, s.name').all();
    else { const unit = tenantUnit(u); rows = unit ? db.prepare('SELECT s.*, p.name AS pname FROM parking_slots s LEFT JOIN properties p ON p.id = s.property_id WHERE s.unit_id = ? ORDER BY s.name').all(unit) : []; }
    res.json(rows.map((s) => ({ ...s, unit_label: unitLabel(s.unit_id), tenant: s.unit_id ? db.prepare('SELECT name, phone FROM tenants WHERE unit_id = ? AND active = 1').get(s.unit_id) || null : null })));
  }));
  app.post('/api/parking', owner, wrap((req, res) => {
    const b = req.body || {}; if (!str(b.name)) throw new Error('Slot name/number is required');
    res.json({ id: db.prepare('INSERT INTO parking_slots (name, property_id, kind, unit_id, vehicle_no, notes) VALUES (?,?,?,?,?,?)')
      .run(str(b.name), b.property_id || null, ['Car', 'Bike', 'Other'].includes(b.kind) ? b.kind : 'Car', b.unit_id || null, str(b.vehicle_no).toUpperCase(), str(b.notes)).lastInsertRowid });
  }));
  app.put('/api/parking/:id', anyUser, wrap((req, res) => {
    const u = req.user; const b = req.body || {}; const s = db.prepare('SELECT * FROM parking_slots WHERE id = ?').get(req.params.id); if (!s) throw new Error('Not found');
    if (u.role === 'owner') {
      db.prepare('UPDATE parking_slots SET name = ?, property_id = ?, kind = ?, unit_id = ?, vehicle_no = ?, notes = ? WHERE id = ?')
        .run(str(b.name) || s.name, b.property_id || null, ['Car', 'Bike', 'Other'].includes(b.kind) ? b.kind : s.kind, b.unit_id || null, str(b.vehicle_no).toUpperCase(), str(b.notes), s.id);
    } else if (u.role === 'tenant' && s.unit_id && s.unit_id === tenantUnit(u)) {
      db.prepare('UPDATE parking_slots SET vehicle_no = ? WHERE id = ?').run(str(b.vehicle_no).toUpperCase(), s.id); // tenants may only change the vehicle in their slot
    } else throw new Error('You are not allowed to do this. Ask the owner.');
    res.json({ ok: true });
  }));
  app.delete('/api/parking/:id', owner, wrap((req, res) => { db.prepare('DELETE FROM parking_slots WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));

  /** Guard: whose vehicle is this? Looks at parking slots, tenant & staff profiles and today's visitors. */
  app.get('/api/vehicles/search', anyUser, wrap((req, res) => {
    if (!isGate(req.user)) throw new Error('Not allowed');
    const q = str(req.query.q).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (q.length < 3) return res.json([]);
    const like = `%${q.split('').join('%')}%`;
    const norm = "REPLACE(REPLACE(REPLACE(UPPER(vehicle_no),' ',''),'-',''),'.','')";
    const out = [];
    for (const s of db.prepare(`SELECT * FROM parking_slots WHERE ${norm} LIKE ?`).all(like)) {
      const t = s.unit_id ? db.prepare('SELECT name, phone FROM tenants WHERE unit_id = ? AND active = 1').get(s.unit_id) : null;
      out.push({ vehicle_no: s.vehicle_no, who: t?.name || '—', phone: t?.phone || '', where: `${unitLabel(s.unit_id) || 'No flat'} · slot ${s.name}`, type: 'Resident (parking slot)' });
    }
    for (const t of db.prepare(`SELECT name, phone, unit_id, vehicle_no FROM tenants WHERE active = 1 AND ${norm} LIKE ?`).all(like)) out.push({ vehicle_no: t.vehicle_no, who: t.name, phone: t.phone, where: unitLabel(t.unit_id), type: 'Resident' });
    for (const s of db.prepare(`SELECT name, phone, job, vehicle_no FROM staff WHERE active = 1 AND ${norm} LIKE ?`).all(like)) out.push({ vehicle_no: s.vehicle_no, who: s.name, phone: s.phone, where: s.job, type: 'Staff' });
    for (const v of db.prepare(`SELECT name, phone, unit_id, vehicle_no, status, arrived_at FROM visitors WHERE ${norm} LIKE ? ORDER BY id DESC LIMIT 5`).all(like)) out.push({ vehicle_no: v.vehicle_no, who: v.name, phone: v.phone, where: unitLabel(v.unit_id), type: `Visitor · ${v.status} · ${v.arrived_at}` });
    res.json(out.slice(0, 20));
  }));
}

module.exports = { register, HELP_KINDS };
