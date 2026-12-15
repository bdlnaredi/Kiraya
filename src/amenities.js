/* Amenity / hall booking (banquet hall, terrace, guest room, parking …) and extra charges on a tenant's account. */
const { db } = require('./db');
const { notify } = require('./push');

const str = (v) => (v == null ? '' : String(v).trim());
const num = (v, d = 0) => (v === '' || v == null || isNaN(Number(v)) ? d : Number(v));
const hm = (v) => (/^\d{2}:\d{2}$/.test(str(v)) ? str(v) : null);
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : null);
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const nowHm = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const r2 = (n) => Math.round(n * 100) / 100;

function register(app, { owner, anyUser, can, wrap, unitLabel, tenantOk }) {
  const manager = (u) => u.role === 'owner' || (u.role === 'staff' && u.perms.includes('tenants'));
  const who = (u) => (u.role === 'owner' ? 'Owner' : u.name);
  const A_FIELDS = ['name', 'description', 'open_from', 'open_to', 'charge', 'charge_per', 'deposit', 'needs_approval', 'max_hours', 'active', 'rules'];
  function cleanA(b) {
    const o = {};
    for (const f of A_FIELDS) if (f in b) {
      if (['charge', 'deposit', 'max_hours'].includes(f)) o[f] = num(b[f]);
      else if (['needs_approval', 'active'].includes(f)) o[f] = b[f] && b[f] !== '0' ? 1 : 0;
      else if (['open_from', 'open_to'].includes(f)) o[f] = hm(b[f]) || (f === 'open_from' ? '00:00' : '23:59');
      else if (f === 'charge_per') o[f] = ['booking', 'hour', 'day'].includes(b[f]) ? b[f] : 'booking';
      else o[f] = str(b[f]);
    }
    return o;
  }
  const priceOf = (a, start, end) => {
    const hours = (mins(end) - mins(start)) / 60;
    return r2(a.charge_per === 'hour' ? a.charge * hours : a.charge);
  };

  app.get('/api/amenities', anyUser, (req, res) => {
    res.json(db.prepare(`SELECT * FROM amenities ${manager(req.user) && req.query.all === '1' ? '' : 'WHERE active = 1'} ORDER BY name`).all());
  });
  app.post('/api/amenities', owner, wrap((req, res) => {
    const o = cleanA(req.body || {}); if (!o.name) throw new Error('Name is required');
    const k = Object.keys(o);
    res.json({ id: db.prepare(`INSERT INTO amenities (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((x) => o[x])).lastInsertRowid });
  }));
  app.put('/api/amenities/:id', owner, wrap((req, res) => {
    const o = cleanA(req.body || {}); const k = Object.keys(o);
    if (k.length) db.prepare(`UPDATE amenities SET ${k.map((x) => x + ' = ?').join(', ')} WHERE id = ?`).run(...k.map((x) => o[x]), req.params.id);
    res.json({ ok: true });
  }));
  app.delete('/api/amenities/:id', owner, wrap((req, res) => { db.prepare('UPDATE amenities SET active = 0 WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));

  /** Calendar: who has it when (tenants only see their own names). */
  app.get('/api/amenities/:id/calendar', anyUser, wrap((req, res) => {
    const from = day(req.query.from) || today();
    const to = day(req.query.to) || from;
    const rows = db.prepare("SELECT * FROM bookings WHERE amenity_id = ? AND status IN ('pending','approved') AND date BETWEEN ? AND ? ORDER BY date, start").all(req.params.id, from, to);
    res.json(rows.map((b) => ({ id: b.id, date: b.date, start: b.start, end: b.end, status: b.status,
      who: manager(req.user) || b.tenant_id === req.user.tenant_id ? b.booked_by : 'Booked' })));
  }));

  function out(b) {
    const a = db.prepare('SELECT name FROM amenities WHERE id = ?').get(b.amenity_id);
    const t = b.tenant_id ? db.prepare('SELECT name, phone, unit_id FROM tenants WHERE id = ?').get(b.tenant_id) : null;
    return { ...b, amenity: a?.name || '?', tenant: t?.name || '', phone: t?.phone || '', unit_label: t ? unitLabel(t.unit_id) : '' };
  }
  app.get('/api/bookings', anyUser, wrap((req, res) => {
    const u = req.user; const where = []; const args = [];
    if (u.role === 'tenant') { where.push('tenant_id = ?'); args.push(u.tenant_id); }
    else if (!manager(u)) throw new Error('You are not allowed to do this. Ask the owner.');
    if (req.query.status) { where.push('status = ?'); args.push(str(req.query.status)); }
    if (req.query.upcoming === '1') { where.push('date >= ?'); args.push(today()); }
    res.json(db.prepare(`SELECT * FROM bookings ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY date ${req.query.upcoming === '1' ? 'ASC' : 'DESC'}, start LIMIT 300`).all(...args).map(out));
  }));

  function addCharge(b, a) {
    if (!b.tenant_id || !(b.charge > 0) || b.charge_id) return;
    const id = db.prepare("INSERT INTO charges (tenant_id, date, amount, note, source) VALUES (?,?,?,?,'booking')")
      .run(b.tenant_id, today(), b.charge, `${a.name} booking ${b.date} ${b.start}–${b.end}`).lastInsertRowid;
    db.prepare('UPDATE bookings SET charge_id = ? WHERE id = ?').run(id, b.id);
  }
  const dropCharge = (b) => { if (b.charge_id) db.prepare('DELETE FROM charges WHERE id = ?').run(b.charge_id); db.prepare('UPDATE bookings SET charge_id = NULL WHERE id = ?').run(b.id); };

  app.post('/api/bookings', anyUser, wrap((req, res) => {
    const u = req.user; const b = req.body || {};
    const a = db.prepare('SELECT * FROM amenities WHERE id = ? AND active = 1').get(b.amenity_id); if (!a) throw new Error('Choose what to book');
    let tenantId = null;
    if (u.role === 'tenant') tenantId = u.tenant_id;
    else if (manager(u)) tenantId = b.tenant_id ? Number(b.tenant_id) : null;
    else throw new Error('You are not allowed to do this. Ask the owner.');
    const date = day(b.date); const start = hm(b.start); const end = hm(b.end);
    if (!date || !start || !end) throw new Error('Choose the date, start and end time');
    if (mins(end) <= mins(start)) throw new Error('End time must be after start time');
    if (date < today() || (date === today() && start < nowHm())) throw new Error('That time has already passed');
    if (start < a.open_from || end > a.open_to) throw new Error(`${a.name} can be booked between ${a.open_from} and ${a.open_to}`);
    if (a.max_hours > 0 && (mins(end) - mins(start)) / 60 > a.max_hours) throw new Error(`You can book ${a.name} for at most ${a.max_hours} hours`);
    const clash = db.prepare("SELECT start, end FROM bookings WHERE amenity_id = ? AND date = ? AND status IN ('pending','approved') AND start < ? AND end > ?").get(a.id, date, end, start);
    if (clash) throw new Error(`Already booked ${clash.start}–${clash.end}. Choose another time.`);
    const auto = !a.needs_approval || manager(u);
    const charge = tenantId ? priceOf(a, start, end) : 0;
    const name = tenantId ? db.prepare('SELECT name FROM tenants WHERE id = ?').get(tenantId)?.name : who(u);
    const id = db.prepare('INSERT INTO bookings (amenity_id, tenant_id, booked_by, date, start, end, people, purpose, status, charge) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(a.id, tenantId, name, date, start, end, Math.max(0, num(b.people)), str(b.purpose), auto ? 'approved' : 'pending', charge).lastInsertRowid;
    const bk = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
    if (auto) addCharge(bk, a);
    if (!auto) notify({ owner: true, perms: ['tenants'] }, { feature: 'bookings', title: `📅 Booking request: ${a.name}`, body: `${name} · ${date} ${start}–${end}${str(b.purpose) ? ' · ' + str(b.purpose) : ''}`, path: 'bookings', channel: 'general' });
    res.json({ id, status: bk.status, charge });
  }));

  app.post('/api/bookings/:id/:action', anyUser, wrap((req, res) => {
    const u = req.user; const bk = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id); if (!bk) throw new Error('Booking not found');
    const a = db.prepare('SELECT * FROM amenities WHERE id = ?').get(bk.amenity_id);
    const act = req.params.action;
    if (act === 'cancel') {
      if (!(manager(u) || (u.role === 'tenant' && bk.tenant_id === u.tenant_id))) throw new Error('Booking not found');
      if (!['pending', 'approved'].includes(bk.status)) throw new Error('This booking is already ' + bk.status);
      if (u.role === 'tenant' && (bk.date < today() || (bk.date === today() && bk.start <= nowHm()))) throw new Error('This booking has already started. Ask the owner.');
      db.prepare("UPDATE bookings SET status = 'cancelled', note = ? WHERE id = ?").run(str(req.body?.note) || `Cancelled by ${who(u)}`, bk.id);
      dropCharge(bk);
      if (u.role === 'tenant') notify({ owner: true }, { feature: 'bookings', title: `Booking cancelled: ${a.name}`, body: `${bk.booked_by} · ${bk.date} ${bk.start}–${bk.end}`, path: 'bookings', channel: 'general' });
    } else if (act === 'approve' || act === 'reject') {
      if (!manager(u)) throw new Error('You are not allowed to do this. Ask the owner.');
      if (bk.status !== 'pending') throw new Error('This booking is already ' + bk.status);
      if (act === 'approve') {
        db.prepare("UPDATE bookings SET status = 'approved', note = ? WHERE id = ?").run(str(req.body?.note), bk.id);
        addCharge(db.prepare('SELECT * FROM bookings WHERE id = ?').get(bk.id), a);
      } else db.prepare("UPDATE bookings SET status = 'rejected', note = ? WHERE id = ?").run(str(req.body?.note), bk.id);
      notify({ tenants: [bk.tenant_id] }, { title: act === 'approve' ? `✅ ${a.name} booked` : `❌ ${a.name} booking not approved`,
        body: `${bk.date} ${bk.start}–${bk.end}${act === 'approve' && bk.charge ? ` · ₹${bk.charge} added to your account` : ''}${str(req.body?.note) ? ' · ' + str(req.body.note) : ''}`, path: 'bookings', channel: 'general' });
    } else throw new Error('Unknown action');
    res.json({ ok: true });
  }));

  // ---------- one-off charges on a tenant's account ----------
  app.post('/api/tenants/:id/charges', can('rent'), wrap((req, res) => {
    const b = req.body || {}; if (!(num(b.amount) > 0)) throw new Error('Enter the amount');
    if (!tenantOk(req.user, req.params.id)) throw new Error('Tenant not found');
    if (!str(b.note)) throw new Error('Write what it is for');
    const id = db.prepare("INSERT INTO charges (tenant_id, date, amount, note, source) VALUES (?,?,?,?,'manual')").run(req.params.id, day(b.date) || today(), num(b.amount), str(b.note)).lastInsertRowid;
    notify({ tenants: [Number(req.params.id)] }, { title: 'New charge on your account', body: `${str(b.note)} · ₹${num(b.amount)}`, path: 'bills', channel: 'general' });
    res.json({ id });
  }));
  app.delete('/api/charges/:id', owner, wrap((req, res) => {
    db.prepare("UPDATE bookings SET charge_id = NULL WHERE charge_id = ?").run(req.params.id);
    db.prepare('DELETE FROM charges WHERE id = ?').run(req.params.id); res.json({ ok: true });
  }));
}

module.exports = { register };
