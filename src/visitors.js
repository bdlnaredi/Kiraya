/* Gate & visitors: walk-in visitors and deliveries logged by guards, tenant approval,
 * passes issued in advance (one-time guests, or regular ones like maids and milkmen). */
const crypto = require('crypto');
const { db, getSettings, tenantFeatureOn } = require('./db');
const { notify } = require('./push');

const KINDS = ['guest', 'delivery', 'cab', 'service', 'other'];
const pad = (n) => String(n).padStart(2, '0');
function nowStr() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
const str = (v) => (v == null ? '' : String(v).trim());
const dt = (v) => { const s = str(v).replace('T', ' ').slice(0, 16); return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s) ? s : (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + ' 00:00' : null); };
const hm = (v) => (/^\d{2}:\d{2}$/.test(str(v)) ? str(v) : '');
const normPhone = (p) => str(p).replace(/\D/g, '').slice(-10);

function register(app, { can, anyUser, wrap, unitLabel, saveImage, who }) {
  const isGate = (u) => u.role === 'owner' || (u.role === 'staff' && u.perms.includes('gate'));
  const gate = can('gate');

  function unitTenant(unitId) {
    return unitId ? db.prepare('SELECT id, name, phone FROM tenants WHERE unit_id = ? AND active = 1').get(unitId) : null;
  }
  function needsApproval(kind) {
    if (!tenantFeatureOn('visitors')) return false; // tenants can't see visitors yet, so they can't approve
    const a = getSettings().visitor_approval || 'guests';
    if (a === 'none') return false;
    if (a === 'all') return true;
    return ['guest', 'service', 'other'].includes(kind);
  }
  const decorate = (v) => ({ ...v, unit_label: unitLabel(v.unit_id) });
  function canSeeVisitor(u, v) { return isGate(u) || (u.role === 'tenant' && v.tenant_id === u.tenant_id); }

  // ---------- passes ----------
  function newCode() {
    for (let i = 0; i < 50; i++) {
      const c = String(crypto.randomInt(100000, 1000000));
      if (!db.prepare("SELECT 1 FROM passes WHERE code = ? AND status = 'active'").get(c)) return c;
    }
    throw new Error('Could not make a pass code, try again');
  }
  /** Is this pass valid right now? Returns { ok, reason }. */
  function checkPass(p) {
    if (!p) return { ok: false, reason: 'No pass with this code' };
    if (p.status === 'cancelled') return { ok: false, reason: 'This pass was cancelled' };
    if (p.status === 'used') return { ok: false, reason: 'This one-time pass was already used' };
    const now = nowStr();
    if (now < p.valid_from) return { ok: false, reason: `Pass starts on ${p.valid_from}` };
    if (now > p.valid_to) return { ok: false, reason: `Pass expired on ${p.valid_to}` };
    if (p.regular) {
      const day = String(new Date().getDay());
      if (p.days && !p.days.split(',').includes(day)) return { ok: false, reason: 'Pass is not valid today' };
      const t = now.slice(11);
      if (p.time_from && t < p.time_from) return { ok: false, reason: `Pass is valid from ${p.time_from}` };
      if (p.time_to && t > p.time_to) return { ok: false, reason: `Pass is valid till ${p.time_to}` };
    }
    if (p.unit_id && !unitTenant(p.unit_id) && p.tenant_id) return { ok: false, reason: 'The tenant who made this pass has moved out' };
    return { ok: true };
  }

  app.get('/api/passes', anyUser, wrap((req, res) => {
    const u = req.user; const all = req.query.all === '1';
    let rows;
    if (u.role === 'tenant') rows = db.prepare(`SELECT * FROM passes WHERE tenant_id = ? ${all ? '' : "AND status = 'active'"} ORDER BY id DESC LIMIT 200`).all(u.tenant_id);
    else if (isGate(u)) rows = db.prepare(`SELECT * FROM passes ${all ? '' : "WHERE status = 'active'"} ORDER BY id DESC LIMIT 300`).all();
    else throw new Error('You are not allowed to do this. Ask the owner.');
    const now = nowStr();
    res.json(rows.map((p) => ({ ...p, unit_label: unitLabel(p.unit_id), expired: p.status === 'active' && now > p.valid_to, valid_now: checkPass(p).ok })));
  }));

  app.post('/api/passes', anyUser, wrap((req, res) => {
    const u = req.user; const b = req.body || {};
    let tenantId = null; let unitId = null;
    if (u.role === 'tenant') { tenantId = u.tenant_id; unitId = db.prepare('SELECT unit_id FROM tenants WHERE id = ?').get(tenantId).unit_id; }
    else if (u.role === 'owner' || (u.role === 'staff' && u.perms.includes('gate'))) { unitId = b.unit_id ? Number(b.unit_id) : null; tenantId = unitTenant(unitId)?.id || null; }
    else throw new Error('You are not allowed to do this. Ask the owner.');
    if (!str(b.name)) throw new Error('Enter the visitor\'s name');
    const regular = b.regular ? 1 : 0;
    let from = dt(b.valid_from) || nowStr(); let to = dt(b.valid_to);
    if (!regular && !to) { const d = new Date(); d.setHours(23, 59); to = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 23:59`; if (from.slice(0, 10) > to.slice(0, 10)) to = from.slice(0, 10) + ' 23:59'; }
    if (regular && !to) throw new Error('Choose till when this regular pass is valid');
    if (to.length === 16 && to.endsWith('00:00') && b.valid_to && !/[T ]/.test(b.valid_to)) to = to.slice(0, 10) + ' 23:59';
    if (to < from) throw new Error('"Valid till" must be after "valid from"');
    const days = Array.isArray(b.days) ? b.days.filter((d) => /^[0-6]$/.test(String(d))).join(',') : str(b.days);
    const code = newCode();
    const id = db.prepare(`INSERT INTO passes (code, tenant_id, unit_id, kind, name, phone, company, people, valid_from, valid_to, regular, days, time_from, time_to, note, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(code, tenantId, unitId, KINDS.includes(b.kind) ? b.kind : 'guest', str(b.name), normPhone(b.phone), str(b.company),
      Math.max(1, Number(b.people) || 1), from, to, regular, regular ? days : '', regular ? hm(b.time_from) : '', regular ? hm(b.time_to) : '', str(b.note), u.role === 'owner' ? 'Owner' : u.name).lastInsertRowid;
    res.json({ id, code });
  }));

  app.delete('/api/passes/:id', anyUser, wrap((req, res) => {
    const p = db.prepare('SELECT * FROM passes WHERE id = ?').get(req.params.id);
    if (!p || !(isGate(req.user) || (req.user.role === 'tenant' && p.tenant_id === req.user.tenant_id))) throw new Error('Pass not found');
    db.prepare("UPDATE passes SET status = 'cancelled' WHERE id = ?").run(p.id);
    res.json({ ok: true });
  }));

  app.post('/api/passes/check', gate, wrap((req, res) => {
    const p = db.prepare('SELECT * FROM passes WHERE code = ? ORDER BY id DESC').get(str(req.body.code).replace(/\D/g, ''));
    const c = checkPass(p);
    res.json({ ...c, pass: p ? { ...p, unit_label: unitLabel(p.unit_id), tenant: unitTenant(p.unit_id)?.name || '' } : null });
  }));

  app.post('/api/passes/use', gate, wrap((req, res) => {
    const b = req.body || {};
    const p = db.prepare('SELECT * FROM passes WHERE code = ? ORDER BY id DESC').get(str(b.code).replace(/\D/g, ''));
    const c = checkPass(p); if (!c.ok) throw new Error(c.reason);
    const now = nowStr();
    const id = db.prepare(`INSERT INTO visitors (kind, name, phone, company, people, vehicle_no, unit_id, tenant_id, pass_id, photo, status, decided_by, guard, entry_at, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,'inside','Pass issued in advance',?,?,?)`).run(p.kind, p.name, p.phone, p.company, Number(b.people) || p.people, str(b.vehicle_no).toUpperCase(),
      p.unit_id, unitTenant(p.unit_id)?.id || p.tenant_id, p.id, saveImage(b.photo), who(req), now, str(b.note)).lastInsertRowid;
    db.prepare(`UPDATE passes SET uses = uses + 1, status = CASE WHEN regular = 1 THEN status ELSE 'used' END WHERE id = ?`).run(p.id);
    const tid = unitTenant(p.unit_id)?.id || p.tenant_id;
    if (tid) notify({ tenants: [tid] }, { feature: 'visitors', title: `🎫 ${p.name} has arrived`, body: 'Let in with your gate pass', path: 'visitors', channel: 'general' });
    res.json({ id });
  }));

  // ---------- walk-in visitors ----------
  app.get('/api/gate', gate, (req, res) => {
    const today = nowStr().slice(0, 10);
    const q = (where, ...a) => db.prepare(`SELECT * FROM visitors WHERE ${where} ORDER BY id DESC LIMIT 200`).all(...a).map(decorate);
    res.json({
      waiting: q("status = 'waiting'"),
      inside: q("status = 'inside'"),
      at_gate: q("status = 'at_gate'"),
      today: q("substr(arrived_at,1,10) = ?", today),
      approval: getSettings().visitor_approval,
    });
  });

  app.get('/api/gate/units', gate, (req, res) => {
    res.json(db.prepare(`SELECT u.id, u.name, p.name AS pname, t.name AS tenant, t.phone FROM units u JOIN properties p ON p.id = u.property_id
      LEFT JOIN tenants t ON t.unit_id = u.id AND t.active = 1 WHERE u.merged_into IS NULL AND u.archived = 0 ORDER BY p.name, u.name`).all());
  });

  app.post('/api/visitors', gate, wrap((req, res) => {
    const b = req.body || {};
    const kind = KINDS.includes(b.kind) ? b.kind : 'guest';
    if (!str(b.name) && !str(b.company)) throw new Error('Enter the visitor\'s name or company');
    const unitId = b.unit_id ? Number(b.unit_id) : null;
    const t = unitTenant(unitId);
    const ask = !!t && needsApproval(kind) && !b.skip_approval;
    const now = nowStr();
    const status = ask ? 'waiting' : (kind === 'delivery' && b.leave_at_gate ? 'at_gate' : 'inside');
    const id = db.prepare(`INSERT INTO visitors (kind, name, phone, company, people, vehicle_no, unit_id, tenant_id, photo, status, decided_by, guard, entry_at, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(kind, str(b.name) || str(b.company), normPhone(b.phone), str(b.company), Math.max(1, Number(b.people) || 1),
      str(b.vehicle_no).toUpperCase(), unitId, t?.id || null, saveImage(b.photo), status, ask ? '' : (b.skip_approval ? `Guard (${who(req)})` : 'No approval needed'), who(req),
      status === 'inside' ? now : null, str(b.note)).lastInsertRowid;
    const who2 = `${str(b.name) || str(b.company)}${str(b.company) && str(b.name) ? ' · ' + str(b.company) : ''}`;
    if (t && status === 'waiting') notify({ tenants: [t.id] }, { feature: 'visitors', title: `🔔 ${who2} is at the gate`, body: 'Tap to Allow or Deny', path: 'visitors', channel: 'gate', tag: `v-${id}` });
    else if (t) notify({ tenants: [t.id] }, { feature: 'visitors', title: kind === 'delivery' ? (status === 'at_gate' ? `📦 ${who2}: parcel kept at the gate` : `🛵 ${who2} is coming up`) : `${who2} is coming up`, body: '', path: 'visitors', channel: 'general' });
    res.json({ id, status, tenant: t ? { name: t.name, phone: t.phone } : null });
  }));

  function act(req, fn) {
    const v = db.prepare('SELECT * FROM visitors WHERE id = ?').get(req.params.id);
    if (!v || !canSeeVisitor(req.user, v)) throw new Error('Visitor not found');
    fn(v);
  }
  app.post('/api/visitors/:id/:action', anyUser, wrap((req, res) => {
    const a = req.params.action; const u = req.user; const by = u.role === 'owner' ? 'Owner' : u.role === 'tenant' ? `${u.name} (tenant)` : `Guard (${u.name})`;
    act(req, (v) => {
      const now = nowStr();
      if (a === 'allow' || a === 'deny') {
        if (v.status !== 'waiting') throw new Error(`Already ${v.status === 'denied' ? 'denied' : 'let in'} by ${v.decided_by}`);
        if (a === 'allow') db.prepare("UPDATE visitors SET status = ?, decided_by = ?, entry_at = ? WHERE id = ?").run(v.kind === 'delivery' && req.body?.leave_at_gate ? 'at_gate' : 'inside', by, now, v.id);
        else db.prepare("UPDATE visitors SET status = 'denied', decided_by = ?, exit_at = ? WHERE id = ?").run(by, now, v.id);
        if (u.role === 'tenant') notify({ perms: ['gate'], owner: false }, { feature: 'visitors', title: a === 'allow' ? `✅ Let in: ${v.name}` : `⛔ Don't let in: ${v.name}`, body: `${unitLabel(v.unit_id)} · ${by}`, path: 'gate', channel: 'gate' });
      } else if (a === 'leave_at_gate') {
        if (u.role === 'tenant') notify({ perms: ['gate'] }, { feature: 'visitors', title: `📦 Keep at gate: ${v.name}`, body: `${unitLabel(v.unit_id)} · ${by}`, path: 'gate', channel: 'gate' });
        db.prepare("UPDATE visitors SET status = 'at_gate', decided_by = ?, entry_at = COALESCE(entry_at, ?) WHERE id = ?").run(by, now, v.id);
      } else if (a === 'collected') {
        if (v.status !== 'at_gate') throw new Error('Nothing waiting at the gate');
        db.prepare("UPDATE visitors SET status = 'collected', exit_at = ? WHERE id = ?").run(now, v.id);
      } else if (a === 'exit') {
        if (!isGate(u)) throw new Error('Only the gate can mark exit');
        db.prepare("UPDATE visitors SET status = 'left', exit_at = ? WHERE id = ?").run(now, v.id);
      } else throw new Error('Unknown action');
    });
    res.json({ ok: true });
  }));

  app.get('/api/visitors', anyUser, wrap((req, res) => {
    const u = req.user; const where = []; const args = [];
    if (u.role === 'tenant') { where.push('tenant_id = ?'); args.push(u.tenant_id); }
    else if (!isGate(u)) throw new Error('You are not allowed to do this. Ask the owner.');
    if (req.query.status) { where.push('status = ?'); args.push(str(req.query.status)); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '')) { where.push('substr(arrived_at,1,10) = ?'); args.push(req.query.date); }
    if (req.query.unit_id) { where.push('unit_id = ?'); args.push(Number(req.query.unit_id)); }
    res.json(db.prepare(`SELECT * FROM visitors ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 300`).all(...args).map(decorate));
  }));

  /** Uploaded visitor photos: gate staff, owner, and the tenant they visited. */
  return function canOpenVisitorPhoto(u, file) {
    const v = db.prepare('SELECT tenant_id FROM visitors WHERE photo = ?').get(file);
    if (!v) return null;
    return isGate(u) || (u.role === 'tenant' && v.tenant_id === u.tenant_id);
  };
}

module.exports = { register };
