/* Forgot PIN / password: a 6-digit code is emailed to the address saved for that login, then a new PIN or
 * password can be set. Email is sent through the owner's own email account (e.g. Gmail with an app password).
 * Emergency for the main owner (no email set up): put the new password in a file named reset-owner-password.txt
 * in the Kiraya data folder (appdata/kiraya on Unraid) and restart the container. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const { db, DATA_DIR, getSettings } = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS reset_codes (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, code_hash TEXT NOT NULL,
  expires INTEGER NOT NULL, tries INTEGER DEFAULT 0, created INTEGER NOT NULL)`);

const str = (v) => (v == null ? '' : String(v).trim());
const normPhone = (p) => str(p).replace(/\D/g, '').slice(-10);
const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(e));
const mask = (e) => { const [u, d] = e.split('@'); return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${d}`; };

function mailReady(s = getSettings()) { return !!(s.smtp_host && s.smtp_user && s.smtp_pass); }
async function sendMail(to, subject, text) {
  const s = getSettings();
  if (!mailReady(s)) throw new Error('Email sending is not set up. The owner can set it up in Settings → Email.');
  const port = Number(s.smtp_port) || 465;
  const t = nodemailer.createTransport({ host: s.smtp_host, port, secure: port === 465, auth: { user: s.smtp_user, pass: s.smtp_pass }, connectionTimeout: 15000 });
  try {
    await t.sendMail({ from: { name: s.business_name || 'Kiraya', address: s.smtp_user }, to, subject, text });
  } catch (e) {
    const m = String(e.message || e);
    if (/535|Username and Password not accepted|Invalid login|auth/i.test(m)) throw new Error('Email login was refused. For Gmail, use an App password (not your normal password).');
    if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|timeout/i.test(m)) throw new Error('Could not reach the email server. Check the server name and port.');
    throw new Error('Email could not be sent: ' + m.slice(0, 120));
  }
}

/** The email address saved for this login. */
function emailFor(u) {
  const s = getSettings();
  if (u.role === 'owner') return str(s.owner_email);
  if (u.role === 'tenant') return str(db.prepare('SELECT email FROM tenants WHERE id = ?').get(u.tenant_id)?.email);
  if (u.role === 'staff') return str(db.prepare('SELECT email FROM staff WHERE id = ?').get(u.staff_id)?.email);
  if (u.role === 'landlord') return str(db.prepare('SELECT email FROM landlords WHERE id = ?').get(u.landlord_id)?.email);
  return '';
}
const isPinLogin = (u) => u.role === 'tenant' || u.role === 'staff' || u.role === 'landlord';

/** Emergency reset of the main owner's password from a file in the data folder (read once at start, then deleted). */
function fileReset() {
  const f = path.join(DATA_DIR, 'reset-owner-password.txt');
  if (!fs.existsSync(f)) return;
  const pw = fs.readFileSync(f, 'utf8').trim();
  fs.rmSync(f, { force: true });
  if (pw.length < 6) { console.log('[kiraya] reset-owner-password.txt ignored: password must be at least 6 characters'); return; }
  const o = db.prepare("SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1").get();
  if (!o) return;
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(bcrypt.hashSync(pw, 10), o.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(o.id);
  console.log('[kiraya] Owner password was reset from reset-owner-password.txt (file deleted).');
}

function register(app, { wrap, rateLimit, startSession, owner }) {
  fileReset();
  const limit = (req) => rateLimit(req);

  /** Step 1: send a code. */
  app.post('/api/forgot', wrap(async (req, res) => {
    limit(req);
    const phone = normPhone(req.body.phone);
    if (phone.length !== 10) throw new Error('Enter your 10-digit mobile number');
    const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
    const help = 'Ask the owner to give you a new PIN from Kiraya (Tenants → your name → New PIN).';
    if (!u) return res.json({ sent: false, message: `No Kiraya login was found for this number. ${help}` });
    const email = emailFor(u);
    if (!okEmail(email)) return res.json({ sent: false, message: u.role === 'owner' ? 'No recovery email is saved for the owner. See "Owner locked out?" below.' : `No email is saved in your profile, so a code can't be sent. ${help}` });
    if (!mailReady()) return res.json({ sent: false, message: u.role === 'owner' ? 'Email sending is not set up yet. See "Owner locked out?" below.' : `Email sending is not set up yet. ${help}` });
    const recent = db.prepare('SELECT COUNT(*) c FROM reset_codes WHERE user_id = ? AND created > ?').get(u.id, Date.now() - 3600e3).c;
    if (recent >= 3) throw new Error('Too many codes asked for. Try again in an hour.');
    const code = String(crypto.randomInt(100000, 1000000));
    db.prepare('INSERT INTO reset_codes (user_id, code_hash, expires, created) VALUES (?,?,?,?)').run(u.id, bcrypt.hashSync(code, 8), Date.now() + 15 * 60e3, Date.now());
    const s = getSettings(); const what = isPinLogin(u) ? 'PIN' : 'password';
    await sendMail(email, `${code} is your ${s.business_name || 'Kiraya'} ${what} reset code`,
      `Namaste ${u.name},\n\nYour code to set a new Kiraya ${what} is: ${code}\nIt works for 15 minutes.\n\nIf you did not ask for this, ignore this email; your ${what} stays the same.\n\n`
      + `नमस्ते ${u.name},\nनया ${what === 'PIN' ? 'पिन' : 'पासवर्ड'} बनाने का कोड: ${code}\nयह 15 मिनट तक मान्य है। अगर आपने यह नहीं माँगा, तो इस ईमेल को अनदेखा करें।\n\n— ${s.business_name || 'Kiraya'}`);
    res.json({ sent: true, to: mask(email), pin: isPinLogin(u) });
  }));

  /** Step 2: check the code and set the new PIN / password; logs in. */
  app.post('/api/forgot/reset', wrap(async (req, res) => {
    limit(req);
    const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(normPhone(req.body.phone));
    const code = str(req.body.code).replace(/\D/g, '');
    const nw = str(req.body.new);
    const bad = new Error('Wrong or expired code. Ask for a new code.');
    if (!u) throw bad;
    const rows = db.prepare('SELECT * FROM reset_codes WHERE user_id = ? AND expires > ? AND tries < 5 ORDER BY id DESC').all(u.id, Date.now());
    const hit = rows.find((r) => bcrypt.compareSync(code, r.code_hash));
    if (!hit) { for (const r of rows) db.prepare('UPDATE reset_codes SET tries = tries + 1 WHERE id = ?').run(r.id); throw bad; }
    if (isPinLogin(u) ? !/^\d{4,8}$/.test(nw) : nw.length < 6) throw new Error(isPinLogin(u) ? 'PIN must be 4 to 8 digits' : 'Password must be at least 6 characters');
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(bcrypt.hashSync(nw, 10), u.id);
    db.prepare('DELETE FROM reset_codes WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); // log out every other phone
    const email = emailFor(u);
    sendMail(email, 'Your Kiraya PIN / password was changed', `Namaste ${u.name},\n\nYour Kiraya ${isPinLogin(u) ? 'PIN' : 'password'} was just changed using a code sent to this email (${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}).\nIf this was not you, contact the owner at once.\n\nआपका किराया ${isPinLogin(u) ? 'पिन' : 'पासवर्ड'} अभी बदला गया है। अगर यह आपने नहीं किया, तो तुरंत मालिक से संपर्क करें।`).catch(() => {});
    startSession(res, u.id);
    res.json({ ok: true });
  }));

  /** Settings → Email: send a test message to the owner's email. */
  app.post('/api/email/test', owner, wrap(async (req, res) => {
    const s = getSettings();
    const to = okEmail(req.body?.to) ? str(req.body.to) : str(s.owner_email);
    if (!okEmail(to)) throw new Error('Save your email (Owner email) first');
    await sendMail(to, 'Kiraya test email', 'Email from Kiraya works. Tenants and staff can now reset a forgotten PIN by email.\n\nकिराया से ईमेल चालू है।');
    res.json({ ok: true, to });
  }));

  return { emailFor, mailReady, okEmail, mask };
}

module.exports = { register, sendMail, mailReady };
