/* Profiles & verification for tenants and staff: photo, personal details, ID documents, police verification. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const { unicode } = require('./pdffont');
const { db, DATA_DIR, getSettings } = require('./db');

const UPLOADS = path.join(DATA_DIR, 'uploads');
const TABLE = { tenant: 'tenants', staff: 'staff' };
const EDITABLE = ['father_name', 'dob', 'gender', 'alt_phone', 'email', 'perm_address', 'occupation', 'work_address',
  'emergency_name', 'emergency_phone', 'emergency_relation', 'vehicle_no', 'family', 'id_proof', 'notes', 'guardian_name', 'guardian_phone', 'guardian_relation'];
const DOC_TYPES = ['Aadhaar card', 'PAN card', 'Voter ID', 'Driving licence', 'Passport', 'Police verification', 'Rent agreement', 'Job / college ID', 'Other'];

const str = (v) => (v == null ? '' : String(v).trim());
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
const now = () => new Date().toLocaleString('sv-SE').slice(0, 16);
const mask = (n) => { const s = str(n); return s.length <= 4 ? s : '•'.repeat(Math.min(8, s.length - 4)) + s.slice(-4); };

/** Saves a photo (jpeg/png/webp) or a PDF sent as a data: URL. */
function saveFile(dataUrl) {
  if (!dataUrl) return null;
  const m = /^data:(image\/(jpeg|png|webp)|application\/pdf);base64,(.+)$/.exec(dataUrl);
  if (!m) throw new Error('Only photos or PDF files can be uploaded');
  const ext = m[1] === 'application/pdf' ? 'pdf' : m[2] === 'jpeg' ? 'jpg' : m[2];
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length > 8 * 1024 * 1024) throw new Error('File is too big (max 8 MB)');
  const name = `doc-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS, name), buf);
  return name;
}

/** One person renting several units has one profile and one set of ID documents across all their tenancies. */
function same(type, id) {
  if (type !== 'tenant') return [Number(id)];
  const g = db.prepare('SELECT group_id FROM tenants WHERE id = ?').get(id)?.group_id;
  return g ? db.prepare('SELECT id FROM tenants WHERE group_id = ?').all(g).map((r) => r.id) : [Number(id)];
}
const inSame = (type, id) => { const ids = same(type, id); return { sql: `id IN (${ids.map(() => '?').join(',')})`, ids }; };
/** What may this user do with this profile? 'view' | 'docs' | 'edit' | 'verify' */
function allowed(user, type, id, what) {
  id = Number(id);
  if (user.role === 'owner') return true;
  const P = user.perms || [];
  if (user.role === 'tenant') return type === 'tenant' && (user.tenant_id === id || (user.tenancies || []).includes(id)) && ['view', 'docs', 'edit'].includes(what);
  if (user.role === 'landlord') { // unit owner: only tenants living in their units
    if (type !== 'tenant') return false;
    const t = db.prepare('SELECT unit_id FROM tenants WHERE id = ?').get(id);
    return !!t && (user.units || []).includes(t.unit_id);
  }
  if (user.role === 'staff') {
    if (type === 'staff' && user.staff_id === id) return ['view', 'docs'].includes(what);
    if (type === 'tenant') return P.includes('tenants') || (what === 'view' && P.includes('rent'));
    if (type === 'staff') return what === 'view' && P.includes('salary');
  }
  return false;
}
function must(user, type, id, what) {
  if (!TABLE[type]) throw new Error('Unknown profile');
  if (!allowed(user, type, id, what)) throw new Error('You are not allowed to do this. Ask the owner.');
}

function completeness(p, docs) {
  const checks = [p.photo, p.father_name, p.dob, p.perm_address, p.emergency_name && p.emergency_phone,
    docs.some((d) => /aadhaar|voter|driving|passport/i.test(d.doc_type)), p.police_status === 'verified'];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

function getProfile(user, type, id) {
  must(user, type, id, 'view');
  const p = db.prepare(`SELECT * FROM ${TABLE[type]} WHERE id = ?`).get(id);
  if (!p) throw new Error('Not found');
  const canDocs = allowed(user, type, id, 'docs');
  const fullNumbers = user.role === 'owner' || (user.role === 'tenant') || (user.role === 'staff' && user.staff_id === Number(id) && type === 'staff');
  const ids = same(type, id);
  let docs = canDocs ? db.prepare(`SELECT * FROM documents WHERE owner_type = ? AND owner_id IN (${ids.map(() => '?').join(',')}) ORDER BY id DESC`).all(type, ...ids) : [];
  docs = docs.map((d) => ({ ...d, doc_number: fullNumbers ? d.doc_number : mask(d.doc_number) }));
  const out = { type, id: p.id, name: p.name, phone: p.phone, photo: p.photo, active: p.active,
    verify_status: p.verify_status, verify_note: p.verify_note, verified_by: p.verified_by, verified_at: p.verified_at,
    police_status: p.police_status, police_ref: p.police_ref, police_date: p.police_date, docs, doc_types: DOC_TYPES,
    can_edit: allowed(user, type, id, 'edit'), can_verify: allowed(user, type, id, 'verify'), can_docs: allowed(user, type, id, 'docs'),
    can_delete_docs: user.role === 'owner' };
  for (const f of EDITABLE) out[f] = p[f] ?? '';
  if (type === 'tenant') Object.assign(out, { members: p.members, move_in: p.move_in, unit_id: p.unit_id });
  else Object.assign(out, { job: p.job, joined: p.joined });
  out.complete = completeness(out, docs);
  return out;
}

function updateProfile(user, type, id, body) {
  must(user, type, id, 'edit');
  const o = {};
  for (const f of EDITABLE) if (f in body) {
    if (type === 'staff' && f === 'id_proof') continue;
    if (user.role === 'tenant' && f === 'notes') continue; // owner's private notes
    o[f] = f === 'dob' ? date(body[f]) : str(body[f]);
  }
  const keys = Object.keys(o);
  if (!keys.length) return;
  const w = inSame(type, id);
  db.prepare(`UPDATE ${TABLE[type]} SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE ${w.sql}`).run(...keys.map((k) => o[k]), ...w.ids);
}

function setPhoto(user, type, id, dataUrl) {
  must(user, type, id, user.role === 'owner' || user.role === 'tenant' ? 'edit' : 'edit');
  if (!/^data:image\//.test(dataUrl || '')) throw new Error('Choose a photo');
  const w = inSame(type, id);
  db.prepare(`UPDATE ${TABLE[type]} SET photo = ? WHERE ${w.sql}`).run(saveFile(dataUrl), ...w.ids);
}

function addDoc(user, type, id, b) {
  must(user, type, id, 'docs');
  if (!DOC_TYPES.includes(b.doc_type)) throw new Error('Choose the document type');
  if (!b.file) throw new Error('Add a photo or PDF of the document');
  const r = db.prepare('INSERT INTO documents (owner_type, owner_id, doc_type, doc_number, file, file_back, uploaded_by) VALUES (?,?,?,?,?,?,?)')
    .run(type, id, b.doc_type, str(b.doc_number).toUpperCase(), saveFile(b.file), saveFile(b.file_back), user.role === 'owner' ? 'Owner' : user.name);
  if (b.doc_type === 'Police verification') {
    const w = inSame(type, id);
    db.prepare(`UPDATE ${TABLE[type]} SET police_status = CASE WHEN police_status = 'verified' THEN 'verified' ELSE 'submitted' END, police_ref = COALESCE(NULLIF(?, ''), police_ref) WHERE ${w.sql}`)
      .run(str(b.doc_number), ...w.ids);
  }
  // New papers mean the profile needs another look
  const w2 = inSame(type, id);
  db.prepare(`UPDATE ${TABLE[type]} SET verify_status = 'pending' WHERE ${w2.sql} AND verify_status = 'rejected'`).run(...w2.ids);
  return r.lastInsertRowid;
}

function docOwner(docId) {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId);
  if (!d) throw new Error('Document not found');
  return d;
}
function reviewDoc(user, docId, status, note) {
  const d = docOwner(docId);
  must(user, d.owner_type, d.owner_id, 'verify');
  if (!['pending', 'verified', 'rejected'].includes(status)) throw new Error('Bad status');
  db.prepare('UPDATE documents SET status = ?, note = ?, verified_by = ?, verified_at = ? WHERE id = ?')
    .run(status, str(note), user.role === 'owner' ? 'Owner' : user.name, now(), d.id);
}
function deleteDoc(user, docId) {
  const d = docOwner(docId);
  if (user.role !== 'owner') throw new Error('Only the owner can delete documents');
  for (const f of [d.file, d.file_back]) if (f) fs.unlink(path.join(UPLOADS, path.basename(f)), () => {});
  db.prepare('DELETE FROM documents WHERE id = ?').run(d.id);
}

function verify(user, type, id, b) {
  must(user, type, id, 'verify');
  const vs = ['pending', 'verified', 'rejected'].includes(b.verify_status) ? b.verify_status : null;
  const ps = ['not_done', 'submitted', 'verified'].includes(b.police_status) ? b.police_status : null;
  const by = user.role === 'owner' ? 'Owner' : user.name;
  const w = inSame(type, id);
  if (vs) db.prepare(`UPDATE ${TABLE[type]} SET verify_status = ?, verify_note = ?, verified_by = ?, verified_at = ? WHERE ${w.sql}`).run(vs, str(b.verify_note), by, now(), ...w.ids);
  if (ps) db.prepare(`UPDATE ${TABLE[type]} SET police_status = ?, police_ref = ?, police_date = ? WHERE ${w.sql}`).run(ps, str(b.police_ref), date(b.police_date), ...w.ids);
}

/** Is this user allowed to open this uploaded file? (null = file isn't a profile file) */
function canOpenFile(user, file) {
  const t = db.prepare('SELECT id FROM tenants WHERE photo = ?').get(file);
  if (t) return allowed(user, 'tenant', t.id, 'view');
  const s = db.prepare('SELECT id FROM staff WHERE photo = ?').get(file);
  if (s) return allowed(user, 'staff', s.id, 'view');
  const d = db.prepare('SELECT owner_type, owner_id FROM documents WHERE file = ? OR file_back = ?').get(file, file);
  if (d) return allowed(user, d.owner_type, d.owner_id, 'docs');
  return null;
}

/** Pending verification list for the owner's home screen. */
function pendingList() {
  const docs = db.prepare("SELECT owner_type, owner_id, COUNT(*) c FROM documents WHERE status = 'pending' GROUP BY owner_type, owner_id").all();
  const out = [];
  for (const [type, table] of Object.entries(TABLE)) {
    const seen = new Set();
    for (const p of db.prepare(`SELECT id, name, photo, verify_status, police_status${type === 'tenant' ? ', group_id' : ''} FROM ${table} WHERE active = 1 AND verify_status <> 'verified' ORDER BY id`).all()) {
      if (p.group_id) { if (seen.has(p.group_id)) continue; seen.add(p.group_id); }
      const ids = p.group_id ? same(type, p.id) : [p.id];
      const n = docs.filter((d) => d.owner_type === type && ids.includes(d.owner_id)).reduce((a, d) => a + d.c, 0);
      delete p.group_id;
      out.push({ type, ...p, pending_docs: n });
    }
  }
  return out.sort((a, b) => b.pending_docs - a.pending_docs);
}

/** One-page profile sheet (useful for police verification). */
async function profilePdf(user, type, id, unitLabel) {
  const p = getProfile(user, type, id);
  const s = getSettings();
  const d = unicode(new PDFDocument({ size: 'A4', margin: 50 }));
  const chunks = []; d.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => d.on('end', () => r(Buffer.concat(chunks))));
  d.fontSize(18).font('Helvetica-Bold').text(s.business_name || 'Kiraya');
  d.fontSize(12).font('Helvetica').fillColor('#555').text(`${type === 'tenant' ? 'Tenant' : 'Staff'} profile${p.verify_status === 'verified' ? ' - VERIFIED' : ''}`);
  d.fillColor('#000');
  const top = d.y + 10;
  if (p.photo && /\.(jpg|png)$/.test(p.photo)) { try { d.image(path.join(UPLOADS, p.photo), 405, top, { fit: [140, 170] }); } catch { /* ignore bad image */ } }
  d.y = top;
  let valW = 210;
  const row = (k, v) => {
    if (!v) return;
    const y = d.y; d.fontSize(10.5);
    const h = Math.max(d.font('Helvetica-Bold').heightOfString(k, { width: 130 }), d.font('Helvetica').heightOfString(String(v), { width: valW }));
    d.font('Helvetica-Bold').text(k, 50, y, { width: 130 }); d.font('Helvetica').text(String(v), 185, y, { width: valW });
    d.y = y + h + 5;
  };
  row('Name', p.name); row('Mobile', p.phone); row('Alternate phone', p.alt_phone); row('Email', p.email);
  row("Father's / husband's name", p.father_name); row('Date of birth', p.dob); row('Gender', p.gender);
  if (type === 'tenant') { row('Unit', unitLabel); row('Moved in', p.move_in); row('People living', p.members); }
  else { row('Work', p.job); row('Joined', p.joined); }
  d.y = Math.max(d.y, top + 180); d.x = 50; valW = 360;
  row('Permanent address', p.perm_address); row('Occupation', p.occupation); row('Work address', p.work_address);
  row('Vehicle number', p.vehicle_no); row('Emergency contact', [p.emergency_name, p.emergency_relation, p.emergency_phone].filter(Boolean).join(', '));
  row('Family members', p.family);
  row('Police verification', { not_done: 'Not done', submitted: 'Submitted', verified: 'Verified' }[p.police_status] + (p.police_ref ? ` (Ref ${p.police_ref})` : '') + (p.police_date ? ` on ${p.police_date}` : ''));
  row('Verification', `${p.verify_status}${p.verified_by ? ` by ${p.verified_by} on ${p.verified_at}` : ''}`);
  if (p.docs.length) {
    d.moveDown(0.6).font('Helvetica-Bold').fontSize(12).text('Documents', 50); d.moveDown(0.3);
    for (const doc of p.docs) row(doc.doc_type, `${doc.doc_number || '-'}  (${doc.status})`);
  }
  d.moveDown(2).font('Helvetica').fontSize(9).fillColor('#777').text(`Printed ${now()}`, 50);
  d.end();
  return done;
}

module.exports = { DOC_TYPES, getProfile, updateProfile, setPhoto, addDoc, reviewDoc, deleteDoc, verify, canOpenFile, pendingList, profilePdf, saveFile };
