/* Furniture & fittings per unit, and move-in / move-out inspections with photos, condition, deductions and tenant sign-off. */
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { unicode } = require('./pdffont');
const { db, DATA_DIR, getSettings } = require('./db');

const UPLOADS = path.join(DATA_DIR, 'uploads');
const str = (v) => (v == null ? '' : String(v).trim());
const num = (v, d = 0) => (v === '' || v == null || isNaN(Number(v)) ? d : Number(v));
const CONDS = ['new', 'good', 'fair', 'poor', 'damaged', 'missing'];
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Things to check in every unit, even without a furniture list. */
const STANDARD = [['General', 'Main door & lock'], ['General', 'Walls & paint'], ['General', 'Floor / tiles'], ['General', 'Windows & glass'],
  ['General', 'Lights & switches'], ['General', 'Fans'], ['General', 'Plug points'], ['Kitchen', 'Kitchen sink & tap'], ['Kitchen', 'Kitchen platform'],
  ['Bathroom', 'Toilet / WC'], ['Bathroom', 'Wash basin & taps'], ['Bathroom', 'Geyser'], ['Bathroom', 'Bathroom tiles & drain']];

function register(app, { anyUser, wrap, saveImage, unitLabel, tenantOk }) {
  const manager = (u) => u.role === 'owner' || (u.role === 'staff' && u.perms.includes('tenants')) || u.role === 'landlord';
  const unitOk = (u, unitId) => u.role !== 'landlord' || (u.units || []).includes(Number(unitId));
  const canManageUnit = (u, unitId) => manager(u) && unitOk(u, unitId);
  const tenantUnit = (tid) => db.prepare('SELECT unit_id FROM tenants WHERE id = ?').get(tid)?.unit_id;
  const canSeeUnit = (u, unitId) => canManageUnit(u, unitId) || (u.role === 'tenant' && tenantUnit(u.tenant_id) === Number(unitId));
  const canManageTenant = (u, tid) => manager(u) && tenantOk(u, tid);
  const canSeeTenant = (u, tid) => canManageTenant(u, tid) || (u.role === 'tenant' && u.tenant_id === Number(tid));
  const who = (u) => (u.role === 'owner' ? 'Owner' : u.name);

  // ---------- furniture & fittings ----------
  app.get('/api/units/:id/items', anyUser, wrap((req, res) => {
    if (!canSeeUnit(req.user, req.params.id)) throw new Error('Unit not found');
    const items = db.prepare('SELECT * FROM unit_items WHERE unit_id = ? ORDER BY room, name').all(req.params.id);
    res.json({ unit_label: unitLabel(Number(req.params.id)), items, value: items.reduce((a, i) => a + (i.value || 0) * (i.qty || 1), 0), can_manage: canManageUnit(req.user, req.params.id), conditions: CONDS });
  }));
  app.post('/api/units/:id/items', anyUser, wrap((req, res) => {
    if (!canManageUnit(req.user, req.params.id)) throw new Error('Unit not found');
    const list = Array.isArray(req.body.items) ? req.body.items : [req.body];
    const st = db.prepare('INSERT INTO unit_items (unit_id, room, name, qty, condition, value, photo, notes) VALUES (?,?,?,?,?,?,?,?)');
    let n = 0;
    db.transaction(() => { for (const b of list) { if (!str(b.name)) continue; st.run(req.params.id, str(b.room) || 'General', str(b.name), Math.max(1, num(b.qty, 1)), CONDS.includes(b.condition) ? b.condition : 'good', num(b.value), saveImage(b.photo), str(b.notes)); n++; } })();
    if (!n) throw new Error('Enter the item name');
    res.json({ added: n });
  }));
  function itemAnd(req, fn) {
    const it = db.prepare('SELECT * FROM unit_items WHERE id = ?').get(req.params.id);
    if (!it || !canManageUnit(req.user, it.unit_id)) throw new Error('Item not found');
    return fn(it);
  }
  app.put('/api/unit-items/:id', anyUser, wrap((req, res) => itemAnd(req, (it) => {
    const b = req.body || {};
    db.prepare('UPDATE unit_items SET room=?, name=?, qty=?, condition=?, value=?, notes=?, photo=COALESCE(?, photo) WHERE id=?')
      .run(str(b.room) || it.room, str(b.name) || it.name, Math.max(1, num(b.qty, it.qty)), CONDS.includes(b.condition) ? b.condition : it.condition, num(b.value, it.value), str(b.notes ?? it.notes), saveImage(b.photo), it.id);
    res.json({ ok: true });
  })));
  app.delete('/api/unit-items/:id', anyUser, wrap((req, res) => itemAnd(req, (it) => { db.prepare('DELETE FROM unit_items WHERE id = ?').run(it.id); res.json({ ok: true }); })));

  // ---------- inspections ----------
  function full(id) {
    const i = db.prepare('SELECT * FROM inspections WHERE id = ?').get(id);
    if (!i) return null;
    const t = db.prepare('SELECT name, phone FROM tenants WHERE id = ?').get(i.tenant_id) || {};
    i.tenant_name = t.name; i.unit_label = unitLabel(i.unit_id);
    i.items = db.prepare('SELECT * FROM inspection_items WHERE inspection_id = ? ORDER BY sort, id').all(i.id).map((x) => ({ ...x, photos: JSON.parse(x.photos || '[]') }));
    i.deductions = i.items.reduce((a, x) => a + (x.deduction || 0), 0);
    if (i.kind === 'move_out') {
      const mi = db.prepare("SELECT id, date FROM inspections WHERE tenant_id = ? AND kind = 'move_in' ORDER BY id DESC").get(i.tenant_id);
      if (mi) {
        const before = db.prepare('SELECT * FROM inspection_items WHERE inspection_id = ?').all(mi.id).map((x) => ({ ...x, photos: JSON.parse(x.photos || '[]') }));
        i.move_in = { id: mi.id, date: mi.date };
        for (const x of i.items) x.before = before.find((b) => b.room === x.room && b.name === x.name) || null;
      }
    }
    return i;
  }
  const insAnd = (req, fn, need = 'manage') => {
    const i = db.prepare('SELECT * FROM inspections WHERE id = ?').get(req.params.id);
    if (!i || !(need === 'manage' ? canManageTenant(req.user, i.tenant_id) : canSeeTenant(req.user, i.tenant_id))) throw new Error('Inspection not found');
    if (req.user.role === 'tenant' && i.status === 'draft') throw new Error('Inspection not found');
    return fn(i);
  };

  app.get('/api/tenants/:id/inspections', anyUser, wrap((req, res) => {
    if (!canSeeTenant(req.user, req.params.id)) throw new Error('Tenant not found');
    const tenantView = req.user.role === 'tenant'; // tenants only see finished reports
    res.json(db.prepare(`SELECT id, kind, date, status, signed_at, done_by FROM inspections WHERE tenant_id = ? ${tenantView ? "AND status <> 'draft'" : ''} ORDER BY id DESC`).all(req.params.id)
      .map((i) => ({ ...i, deductions: db.prepare('SELECT COALESCE(SUM(deduction),0) s FROM inspection_items WHERE inspection_id = ?').get(i.id).s })));
  }));
  app.post('/api/tenants/:id/inspections', anyUser, wrap((req, res) => {
    const tid = Number(req.params.id);
    if (!canManageTenant(req.user, tid)) throw new Error('Tenant not found');
    const kind = req.body.kind === 'move_out' ? 'move_out' : 'move_in';
    const t = db.prepare('SELECT unit_id, last_reading FROM tenants WHERE id = ?').get(tid);
    const id = db.prepare('INSERT INTO inspections (tenant_id, unit_id, kind, date, meter_reading, done_by) VALUES (?,?,?,?,?,?)')
      .run(tid, t.unit_id, kind, today(), t.last_reading || null, who(req.user)).lastInsertRowid;
    const st = db.prepare('INSERT INTO inspection_items (inspection_id, item_id, room, name, qty, condition, sort) VALUES (?,?,?,?,?,?,?)');
    let sort = 0;
    db.transaction(() => {
      const prev = kind === 'move_out' ? db.prepare("SELECT id FROM inspections WHERE tenant_id = ? AND kind = 'move_in' ORDER BY id DESC").get(tid) : null;
      if (prev) { // same checklist as at move-in, condition to be re-checked
        for (const x of db.prepare('SELECT * FROM inspection_items WHERE inspection_id = ? ORDER BY sort, id').all(prev.id)) st.run(id, x.item_id, x.room, x.name, x.qty, x.condition, sort++);
      } else {
        for (const [room, name] of STANDARD) st.run(id, null, room, name, 1, 'good', sort++);
        for (const it of t.unit_id ? db.prepare('SELECT * FROM unit_items WHERE unit_id = ? ORDER BY room, name').all(t.unit_id) : []) st.run(id, it.id, it.room, it.name, it.qty, it.condition, sort++);
      }
    })();
    res.json({ id });
  }));
  app.get('/api/inspections/:id', anyUser, wrap((req, res) => insAnd(req, (i) => res.json({ ...full(i.id), can_manage: canManageTenant(req.user, i.tenant_id), conditions: CONDS }), 'see')));
  app.put('/api/inspections/:id', anyUser, wrap((req, res) => insAnd(req, (i) => {
    if (i.status === 'signed' && req.user.role !== 'owner') throw new Error('Already signed by the tenant');
    const b = req.body || {};
    db.prepare('UPDATE inspections SET date=?, meter_reading=?, keys=?, notes=?, status=? WHERE id=?')
      .run(/^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : i.date, b.meter_reading === '' || b.meter_reading == null ? i.meter_reading : num(b.meter_reading), str(b.keys ?? i.keys), str(b.notes ?? i.notes),
        ['draft', 'done'].includes(b.status) ? b.status : i.status, i.id);
    res.json({ ok: true });
  })));
  app.delete('/api/inspections/:id', anyUser, wrap((req, res) => insAnd(req, (i) => { db.prepare('DELETE FROM inspections WHERE id = ?').run(i.id); res.json({ ok: true }); })));
  app.post('/api/inspections/:id/items', anyUser, wrap((req, res) => insAnd(req, (i) => {
    if (!str(req.body.name)) throw new Error('Enter what to check');
    const sort = db.prepare('SELECT COALESCE(MAX(sort),0)+1 s FROM inspection_items WHERE inspection_id = ?').get(i.id).s;
    res.json({ id: db.prepare('INSERT INTO inspection_items (inspection_id, room, name, qty, condition, sort) VALUES (?,?,?,?,?,?)').run(i.id, str(req.body.room) || 'General', str(req.body.name), Math.max(1, num(req.body.qty, 1)), 'good', sort).lastInsertRowid });
  })));
  function lineAnd(req, fn) {
    const x = db.prepare('SELECT * FROM inspection_items WHERE id = ?').get(req.params.id); if (!x) throw new Error('Not found');
    req.params.id = x.inspection_id;
    return insAnd(req, (i) => fn(x, i));
  }
  app.put('/api/inspection-items/:id', anyUser, wrap((req, res) => lineAnd(req, (x) => {
    const b = req.body || {};
    db.prepare('UPDATE inspection_items SET condition=?, note=?, qty=?, deduction=? WHERE id=?')
      .run(CONDS.includes(b.condition) ? b.condition : x.condition, str(b.note ?? x.note), Math.max(0, num(b.qty, x.qty)), Math.max(0, num(b.deduction, x.deduction)), x.id);
    res.json({ ok: true });
  })));
  app.delete('/api/inspection-items/:id', anyUser, wrap((req, res) => lineAnd(req, (x) => { db.prepare('DELETE FROM inspection_items WHERE id = ?').run(x.id); res.json({ ok: true }); })));
  app.post('/api/inspection-items/:id/photos', anyUser, wrap((req, res) => lineAnd(req, (x) => {
    const ph = JSON.parse(x.photos || '[]'); if (ph.length >= 6) throw new Error('6 photos per item at most');
    const f = saveImage(req.body.photo); if (!f) throw new Error('Choose a photo');
    ph.push(f); db.prepare('UPDATE inspection_items SET photos = ? WHERE id = ?').run(JSON.stringify(ph), x.id);
    res.json({ ok: true });
  })));
  app.delete('/api/inspection-items/:id/photos/:n', anyUser, wrap((req, res) => {
    const n = Number(req.params.n);
    return lineAnd(req, (x) => { const ph = JSON.parse(x.photos || '[]'); const [f] = ph.splice(n, 1); if (f) fs.unlink(path.join(UPLOADS, path.basename(f)), () => {}); db.prepare('UPDATE inspection_items SET photos = ? WHERE id = ?').run(JSON.stringify(ph), x.id); res.json({ ok: true }); });
  }));
  /** Tenant agrees with the report (or adds their remarks). */
  app.post('/api/inspections/:id/sign', anyUser, wrap((req, res) => insAnd(req, (i) => {
    if (req.user.role !== 'tenant') throw new Error('Only the tenant signs the report');
    if (i.status === 'draft') throw new Error('The owner has not finished this report yet');
    db.prepare("UPDATE inspections SET status = 'signed', signed_at = datetime('now','localtime'), sign_name = ?, tenant_comment = ? WHERE id = ?").run(req.user.name, str(req.body.comment), i.id);
    res.json({ ok: true });
  }, 'see')));

  app.get('/api/inspections/:id/pdf', anyUser, wrap(async (req, res) => {
    const i0 = db.prepare('SELECT * FROM inspections WHERE id = ?').get(req.params.id);
    if (!i0 || !canSeeTenant(req.user, i0.tenant_id) || (req.user.role === 'tenant' && i0.status === 'draft')) throw new Error('Inspection not found');
    const i = full(i0.id); const s = getSettings();
    const d = unicode(new PDFDocument({ size: 'A4', margin: 40 }));
    const chunks = []; d.on('data', (c) => chunks.push(c)); const done = new Promise((r) => d.on('end', () => r(Buffer.concat(chunks))));
    d.font('Helvetica-Bold').fontSize(17).text(`${i.kind === 'move_in' ? 'Move-in' : 'Move-out'} inspection report`);
    d.font('Helvetica').fontSize(10).fillColor('#555').text(`${s.business_name} · ${i.unit_label} · Tenant: ${i.tenant_name} · Date: ${i.date}${i.meter_reading != null ? ` · Meter: ${i.meter_reading}` : ''}${i.keys ? ` · Keys: ${i.keys}` : ''}`).fillColor('#000');
    if (i.notes) d.moveDown(0.3).fontSize(10).text(`Notes: ${i.notes}`);
    d.moveDown(0.6);
    let room = null;
    for (const x of i.items) {
      if (d.y > 700) d.addPage();
      if (x.room !== room) { room = x.room; d.moveDown(0.3).font('Helvetica-Bold').fontSize(12).fillColor('#0f5c4d').text(room).fillColor('#000'); }
      const y = d.y;
      d.font('Helvetica-Bold').fontSize(10).text(`${x.name}${x.qty > 1 ? ` x${x.qty}` : ''}`, 50, y, { width: 200 });
      d.font('Helvetica').text(x.condition.toUpperCase() + (x.before && x.before.condition !== x.condition ? `  (move-in: ${x.before.condition})` : ''), 260, y, { width: 160 });
      if (x.deduction) d.text(`Deduction Rs. ${x.deduction}`, 430, y, { width: 125, align: 'right' });
      d.y = Math.max(d.y, y + 13);
      if (x.note) d.fontSize(9).fillColor('#444').text(x.note, 50, d.y, { width: 500 }).fillColor('#000');
      const ph = x.photos.filter((f) => /\.(jpe?g|png)$/i.test(f)).slice(0, 4);
      if (ph.length) {
        if (d.y > 680) d.addPage();
        const yy = d.y + 3;
        ph.forEach((f, k) => { try { d.image(path.join(UPLOADS, path.basename(f)), 50 + k * 125, yy, { fit: [118, 88] }); } catch { /* bad image */ } });
        d.y = yy + 94;
      }
      d.moveDown(0.25);
    }
    if (i.deductions) { d.moveDown(0.5).font('Helvetica-Bold').fontSize(12).text(`Total deductions: Rs. ${i.deductions.toLocaleString('en-IN')}`); }
    d.moveDown(1.2).font('Helvetica').fontSize(10);
    d.text(i.status === 'signed' ? `Accepted by tenant ${i.sign_name} on ${i.signed_at}${i.tenant_comment ? ` with remarks: "${i.tenant_comment}"` : ''}` : 'Tenant signature: ____________________          Owner signature: ____________________');
    d.end();
    const buf = await done;
    res.type('pdf').set('Content-Disposition', `inline; filename="Inspection-${i.kind}-${(i.tenant_name || '').replace(/[^\w]+/g, '_')}.pdf"`).send(buf);
  }));

  /** Uploaded photos of fittings and inspections. */
  return function canOpenInspectionPhoto(u, file) {
    const it = db.prepare('SELECT unit_id FROM unit_items WHERE photo = ?').get(file);
    if (it) return canSeeUnit(u, it.unit_id);
    const x = db.prepare("SELECT i.tenant_id FROM inspection_items x JOIN inspections i ON i.id = x.inspection_id WHERE x.photos LIKE '%' || ? || '%'").get(file);
    if (x) return canSeeTenant(u, x.tenant_id);
    return null;
  };
}

module.exports = { register };
