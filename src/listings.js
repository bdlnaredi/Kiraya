/* Vacant units: photo gallery and listing details, plus a shareable "To-let" brochure (PDF with photos).
 * Nothing here is public: there is no page with the server address to hand out. */
const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');
const { unicode } = require('./pdffont');
const { db, DATA_DIR, getSettings, tenantFeatureOn } = require('./db');

const UPLOADS = path.join(DATA_DIR, 'uploads');
const str = (v) => (v == null ? '' : String(v).trim());
const num = (v, d = 0) => (v === '' || v == null || isNaN(Number(v)) ? d : Number(v));
const KINDS = ['Room', '1 RK', '1 BHK', '2 BHK', '3 BHK', '4 BHK', 'Shop', 'Office', 'Godown', 'Hall', 'PG bed', 'Other'];
const FURNISH = ['Unfurnished', 'Semi-furnished', 'Fully furnished'];
const money = (n) => 'Rs. ' + (Number(n) || 0).toLocaleString('en-IN');

function register(app, { anyUser, wrap, saveImage }) {
  /** Who may manage a unit's listing: owner, its unit owner, staff with the Tenants permission. */
  const canManage = (u, unit) => u.role === 'owner' || (u.role === 'staff' && u.perms.includes('tenants')) || (u.role === 'landlord' && unit && unit.landlord_id === u.landlord_id);
  /** Who may look at vacancies: owner, staff with rent/tenants, unit owners (their own), tenants when switched on. */
  const canView = (u, unit) => canManage(u, unit) || (u.role === 'staff' && u.perms.includes('rent')) || (u.role === 'tenant' && tenantFeatureOn('vacancies') && unit?.show_listing);
  const getUnit = (id) => db.prepare('SELECT u.*, p.name AS pname, p.address AS paddress FROM units u JOIN properties p ON p.id = u.property_id WHERE u.id = ?').get(id);
  const isVacant = (id) => !db.prepare('SELECT 1 FROM tenants WHERE unit_id = ? AND active = 1').get(id);
  function contactFor(unit) {
    const s = getSettings();
    const l = unit.landlord_id ? db.prepare('SELECT name, phone FROM landlords WHERE id = ? AND active = 1').get(unit.landlord_id) : null;
    return { name: l?.name || s.owner_name || s.business_name, phone: l?.phone || s.owner_phone || '' };
  }
  function out(unit, u) {
    const photos = db.prepare('SELECT id, file, caption FROM unit_photos WHERE unit_id = ? ORDER BY sort, id').all(unit.id);
    const t = db.prepare('SELECT move_out FROM tenants WHERE unit_id = ? ORDER BY move_out DESC').get(unit.id);
    // a tenant under notice: the unit is free from the day after they leave
    const leaving = db.prepare('SELECT leaving_on FROM tenants WHERE unit_id = ? AND active = 1 AND leaving_on IS NOT NULL').get(unit.id)?.leaving_on || null;
    const freeFrom = leaving ? (() => { const [y, m, d] = leaving.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); })() : null;
    if (freeFrom && (!unit.available_from || unit.available_from < freeFrom)) unit = { ...unit, available_from: freeFrom };
    return { leaving_on: leaving, id: unit.id, name: unit.name, pname: unit.pname, address: unit.paddress, rent: unit.rent, deposit: unit.deposit, kind: unit.kind, size_sqft: unit.size_sqft,
      floor: unit.floor, furnishing: unit.furnishing, available_from: unit.available_from, listing_desc: unit.listing_desc, features: unit.features, preferred: unit.preferred,
      show_listing: !!unit.show_listing, notes: canManage(u, unit) ? unit.notes : undefined, vacant: isVacant(unit.id), vacant_since: t?.move_out || null,
      photos, cover: photos[0]?.file || null, contact: contactFor(unit), can_manage: canManage(u, unit) };
  }

  app.get('/api/vacancies', anyUser, wrap((req, res) => {
    const u = req.user;
    if (u.role === 'tenant' && !tenantFeatureOn('vacancies')) throw new Error('This is not turned on yet.');
    const rows = db.prepare(`SELECT u.*, p.name AS pname, p.address AS paddress FROM units u JOIN properties p ON p.id = u.property_id
      WHERE u.merged_into IS NULL AND u.archived = 0 AND u.id NOT IN (SELECT unit_id FROM tenants WHERE active = 1 AND unit_id IS NOT NULL AND leaving_on IS NULL) ORDER BY p.name, u.name`).all();
    res.json(rows.filter((x) => canView(u, x)).map((x) => out(x, u)));
  }));

  app.get('/api/units/:id/listing', anyUser, wrap((req, res) => {
    const unit = getUnit(req.params.id);
    if (!unit || !canView(req.user, unit)) throw new Error('Unit not found');
    res.json({ ...out(unit, req.user), kinds: KINDS, furnishings: FURNISH });
  }));

  app.put('/api/units/:id/listing', anyUser, wrap((req, res) => {
    const unit = getUnit(req.params.id); if (!unit || !canManage(req.user, unit)) throw new Error('Unit not found');
    const b = req.body || {};
    db.prepare(`UPDATE units SET kind=?, size_sqft=?, floor=?, furnishing=?, available_from=?, listing_desc=?, features=?, preferred=?, show_listing=?,
      rent=?, deposit=? WHERE id=?`).run(KINDS.includes(b.kind) ? b.kind : '', num(b.size_sqft), str(b.floor), FURNISH.includes(b.furnishing) ? b.furnishing : '',
      /^\d{4}-\d{2}-\d{2}$/.test(b.available_from || '') ? b.available_from : null, str(b.listing_desc), str(b.features), str(b.preferred), b.show_listing ? 1 : 0,
      num(b.rent, unit.rent), num(b.deposit, unit.deposit), unit.id);
    res.json({ ok: true });
  }));

  app.post('/api/units/:id/photos', anyUser, wrap((req, res) => {
    const unit = getUnit(req.params.id); if (!unit || !canManage(req.user, unit)) throw new Error('Unit not found');
    if (db.prepare('SELECT COUNT(*) c FROM unit_photos WHERE unit_id = ?').get(unit.id).c >= 30) throw new Error('30 photos per unit at most');
    const file = saveImage(req.body.photo); if (!file) throw new Error('Choose a photo');
    const sort = db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 s FROM unit_photos WHERE unit_id = ?').get(unit.id).s;
    res.json({ id: db.prepare('INSERT INTO unit_photos (unit_id, file, caption, sort) VALUES (?,?,?,?)').run(unit.id, file, str(req.body.caption), sort).lastInsertRowid });
  }));
  function photoAnd(req, fn) {
    const ph = db.prepare('SELECT * FROM unit_photos WHERE id = ?').get(req.params.id); if (!ph) throw new Error('Photo not found');
    const unit = getUnit(ph.unit_id); if (!canManage(req.user, unit)) throw new Error('Photo not found');
    fn(ph);
  }
  app.put('/api/unit-photos/:id', anyUser, wrap((req, res) => photoAnd(req, (ph) => {
    if (req.body.cover) { db.prepare('UPDATE unit_photos SET sort = sort + 1 WHERE unit_id = ?').run(ph.unit_id); db.prepare('UPDATE unit_photos SET sort = 0 WHERE id = ?').run(ph.id); }
    if ('caption' in (req.body || {})) db.prepare('UPDATE unit_photos SET caption = ? WHERE id = ?').run(str(req.body.caption), ph.id);
    res.json({ ok: true });
  })));
  app.delete('/api/unit-photos/:id', anyUser, wrap((req, res) => photoAnd(req, (ph) => {
    db.prepare('DELETE FROM unit_photos WHERE id = ?').run(ph.id);
    fs.unlink(path.join(UPLOADS, path.basename(ph.file)), () => {});
    res.json({ ok: true });
  })));

  /** To-let brochure: photos and details, to forward on WhatsApp. */
  app.get('/api/units/:id/brochure.pdf', anyUser, wrap(async (req, res) => {
    const unit = getUnit(req.params.id); if (!unit || !canView(req.user, unit)) throw new Error('Unit not found');
    const L = out(unit, req.user); const s = getSettings();
    const d = unicode(new PDFDocument({ size: 'A4', margin: 40 }));
    const chunks = []; d.on('data', (c) => chunks.push(c)); const done = new Promise((r) => d.on('end', () => r(Buffer.concat(chunks))));
    const P = require('./pdf');
    d.rect(0, 0, 595, 90).fill(P.brand(s));
    if (s.logo) { d.roundedRect(497, 13, 64, 64, 8).fill('#fff'); P.logo(d, s, 500, 16, 58); }
    d.fillColor('#fff').font('Helvetica-Bold').fontSize(26).text('TO LET', 40, 22);
    d.font('Helvetica').fontSize(13).text(`${L.kind ? L.kind + ' - ' : ''}${L.pname} - ${L.name}`, 40, 56);
    d.fillColor('#000'); d.y = 110;
    const img = (f, x, y, w, h) => { try { if (/\.(jpe?g|png)$/i.test(f)) d.image(path.join(UPLOADS, path.basename(f)), x, y, { fit: [w, h], align: 'center', valign: 'center' }); } catch { /* skip bad image */ } };
    const ph = L.photos.filter((p) => /\.(jpe?g|png)$/i.test(p.file));
    if (ph[0]) { img(ph[0].file, 40, 105, 515, 290); d.y = 405; }
    const small = ph.slice(1, 4);
    if (small.length) { small.forEach((p, i) => img(p.file, 40 + i * 175, d.y, 165, 115)); d.y += 125; }
    const row = (k, v) => { if (!v) return; const y = d.y; d.font('Helvetica-Bold').fontSize(11.5).text(k, 40, y, { width: 150 }); d.font('Helvetica').text(String(v), 190, y, { width: 365 }); d.y = Math.max(d.y, y + 16) + 3; };
    d.font('Helvetica-Bold').fontSize(20).fillColor(require('./pdf').brand(s)).text(`${money(L.rent)} / month`, 40, d.y); d.fillColor('#000'); d.moveDown(0.4);
    row('Security deposit', L.deposit ? money(L.deposit) : '');
    row('Type', L.kind); row('Area', L.size_sqft ? `${L.size_sqft} sq ft` : ''); row('Floor', L.floor); row('Furnishing', L.furnishing);
    row('Available from', L.available_from ? new Date(L.available_from).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Now');
    row('Features', L.features); row('Preferred', L.preferred); row('Address', [L.pname, L.address].filter(Boolean).join(', '));
    if (L.listing_desc) { d.moveDown(0.3); d.font('Helvetica').fontSize(11).text(L.listing_desc, 40, d.y, { width: 515 }); d.moveDown(0.5); }
    d.moveDown(0.6); d.rect(40, d.y, 515, 46).fill('#e7f1ee'); d.fillColor('#0f5c4d').font('Helvetica-Bold').fontSize(14)
      .text(`Contact: ${L.contact.name}${L.contact.phone ? '  ' + L.contact.phone : ''}`, 52, d.y + 15);
    d.page.margins.bottom = 0; // footer sits in the margin; must not start a new page
    d.fillColor('#777').font('Helvetica').fontSize(9).text(s.business_name || '', 40, 805, { lineBreak: false });
    d.end();
    const buf = await done;
    res.type('pdf').set('Content-Disposition', `inline; filename="To-let-${(L.pname + '-' + L.name).replace(/[^\w]+/g, '_')}.pdf"`).send(buf);
  }));

  /** Unit photos in /uploads: whoever may view that unit's listing. */
  return function canOpenUnitPhoto(u, file) {
    const ph = db.prepare('SELECT unit_id FROM unit_photos WHERE file = ?').get(file);
    if (!ph) return null;
    return !!canView(u, getUnit(ph.unit_id));
  };
}

module.exports = { register };
