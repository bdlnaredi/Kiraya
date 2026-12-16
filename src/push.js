/* Push notifications through Firebase Cloud Messaging (HTTP v1).
 * The owner pastes a Firebase service-account key in Settings; without it everything here quietly does nothing.
 * Messages are data-only, so the Kiraya Android app decides how they look (and never shows the server address). */
const crypto = require('crypto');
const { db, getSettings, setSettings, tenantFeatureOn } = require('./db');

let cached = { token: null, exp: 0, key: '' };

function account() {
  try {
    const a = JSON.parse(getSettings().push_service_account || '');
    return a.client_email && a.private_key && a.project_id ? a : null;
  } catch { return null; }
}

function setAccount(json) {
  let a;
  try { a = typeof json === 'string' ? JSON.parse(json) : json; } catch { throw new Error('That is not a valid key file. Paste the whole JSON file you downloaded from Firebase.'); }
  if (!a || a.type !== 'service_account' || !a.client_email || !a.private_key || !a.project_id) throw new Error('This is not a Firebase service account key. In Firebase: Project settings → Service accounts → Generate new private key.');
  try { crypto.createPrivateKey(a.private_key); } catch { throw new Error('The private key inside the file is damaged'); }
  setSettings({ push_service_account: JSON.stringify({ type: a.type, project_id: a.project_id, client_email: a.client_email, private_key: a.private_key }) });
  cached = { token: null, exp: 0, key: '' };
  return a.project_id;
}

async function accessToken(a) {
  if (cached.token && cached.key === a.client_email && Date.now() < cached.exp) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iss: a.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const jwt = `${unsigned}.${crypto.sign('RSA-SHA256', Buffer.from(unsigned), a.private_key).toString('base64url')}`;
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.error || 'Google refused the Firebase key');
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000, key: a.client_email };
  return cached.token;
}

/** Send to these users' phones. msg = { title, body, path (screen to open), channel: general|gate|sos } */
async function sendToUsers(userIds, msg) {
  const a = account();
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!a || !ids.length) return { sent: 0 };
  const tokens = db.prepare(`SELECT token FROM push_tokens WHERE user_id IN (${ids.map(() => '?').join(',')})`).all(...ids).map((r) => r.token);
  if (!tokens.length) return { sent: 0 };
  const t = await accessToken(a);
  let sent = 0;
  await Promise.all(tokens.map(async (token) => {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
      method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token, android: { priority: 'HIGH', ttl: msg.channel === 'sos' ? '1800s' : '86400s' },
        data: { title: String(msg.title || 'Kiraya').slice(0, 120), body: String(msg.body || '').slice(0, 400), path: String(msg.path || ''), channel: msg.channel || 'general', tag: String(msg.tag || '') } } }),
    }).catch(() => null);
    if (!r) return;
    if (r.ok) { sent++; return; }
    const j = await r.json().catch(() => ({}));
    const code = j.error?.details?.find?.((d) => d.errorCode)?.errorCode || j.error?.status;
    if (r.status === 404 || code === 'UNREGISTERED' || code === 'INVALID_ARGUMENT') db.prepare('DELETE FROM push_tokens WHERE token = ?').run(token);
  }));
  return { sent };
}

// ---------- who should get it ----------
const owners = () => db.prepare("SELECT id FROM users WHERE role = 'owner'").all().map((r) => r.id);
const staffWith = (...perms) => db.prepare("SELECT u.id, s.perms FROM users u JOIN staff s ON s.id = u.staff_id WHERE u.role = 'staff' AND s.active = 1").all()
  .filter((r) => !perms.length || perms.some((p) => (r.perms || '').split(',').includes(p))).map((r) => r.id);
const tenantUsers = (tenantIds) => {
  const all = tenantIds === 'all';
  const ids = all ? [] : [...new Set(tenantIds.filter(Boolean))];
  if (!all && !ids.length) return [];
  if (all) return db.prepare("SELECT u.id FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.role = 'tenant' AND t.active = 1").all().map((r) => r.id);
  // a person renting several units has one login, kept on one of their tenancies
  const q = ids.map(() => '?').join(',');
  const withGroup = db.prepare(`SELECT id FROM tenants WHERE id IN (${q}) OR (group_id IS NOT NULL AND group_id IN (SELECT group_id FROM tenants WHERE id IN (${q})))`).all(...ids, ...ids).map((r) => r.id);
  return [...new Set(db.prepare(`SELECT u.id FROM users u WHERE u.role = 'tenant' AND u.tenant_id IN (${withGroup.map(() => '?').join(',')})`).all(...withGroup).map((r) => r.id))];
};

/** Fire-and-forget notify. to = { owner: true, perms: ['gate'], allStaff: true, tenants: [ids] | 'all', users: [ids], except: userId } */
function notify(to, msg) {
  const hidden = msg.feature && !tenantFeatureOn(msg.feature); // feature not shown to tenants: don't tell them
  if (hidden) {
    to = { ...to, tenants: null };
    if (to.users?.length) { const t = new Set(db.prepare("SELECT id FROM users WHERE role = 'tenant'").all().map((r) => r.id)); to.users = to.users.filter((id) => !t.has(id)); }
  }
  const ids = [
    ...(to.owner ? owners() : []),
    ...(to.perms ? staffWith(...to.perms) : []),
    ...(to.allStaff ? staffWith() : []),
    ...(to.tenants ? tenantUsers(to.tenants) : []),
    ...(to.users || []),
  ].filter((id) => id !== to.except);
  sendToUsers(ids, msg).catch((e) => console.error('[kiraya] push failed:', e.message));
}

function register(app, { owner, anyUser, wrap }) {
  app.post('/api/push/register', anyUser, wrap((req, res) => {
    const token = String(req.body.token || '').trim();
    if (token.length < 20 || token.length > 4096) throw new Error('Bad token');
    db.prepare(`INSERT INTO push_tokens (token, user_id, updated_at) VALUES (?, ?, datetime('now','localtime'))
      ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, updated_at = excluded.updated_at`).run(token, req.user.id);
    res.json({ ok: true });
  }));
  app.post('/api/push/unregister', anyUser, wrap((req, res) => { db.prepare('DELETE FROM push_tokens WHERE token = ?').run(String(req.body.token || '')); res.json({ ok: true }); }));
  app.get('/api/push', owner, (req, res) => {
    const a = account();
    res.json({ configured: !!a, project_id: a?.project_id || '', devices: db.prepare('SELECT COUNT(*) c FROM push_tokens').get().c,
      my_devices: db.prepare('SELECT COUNT(*) c FROM push_tokens WHERE user_id = ?').get(req.user.id).c });
  });
  app.put('/api/push', owner, wrap((req, res) => res.json({ project_id: setAccount(req.body.service_account) })));
  app.delete('/api/push', owner, wrap((req, res) => { setSettings({ push_service_account: '' }); cached = { token: null, exp: 0, key: '' }; res.json({ ok: true }); }));
  app.post('/api/push/test', owner, wrap(async (req, res) => {
    if (!account()) throw new Error('Add the Firebase key first');
    const r = await sendToUsers([req.user.id], { title: 'Kiraya test', body: 'Push notifications are working 🎉', path: '', channel: 'general' });
    if (!r.sent) throw new Error('No phone got it. Open the Kiraya Android app once (logged in as owner) and allow notifications, then try again.');
    res.json(r);
  }));
}

module.exports = { notify, sendToUsers, register, account };
