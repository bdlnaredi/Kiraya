/* Google Drive backup.
 * Sign-in uses Google's device flow: Kiraya shows a short code, the owner opens google.com/device
 * on any phone or PC and enters it. No redirect address is needed, so the server address is never used or shown.
 * Scope drive.file: Kiraya can only see the files it created itself (its own backup folder). */
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { db, DATA_DIR, getSettings, setSettings } = require('./db');

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'Kiraya Backups';
let accessToken = null; let accessExpires = 0;
let pairing = null; // { device_code, user_code, verification_url, expires_at, interval, state, message }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function stamp() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; }

const NET = 'Could not reach Google. Check that the Unraid server has internet.';
async function net(url, opts) { try { return await fetch(url, opts); } catch { throw new Error(NET); } }
async function form(url, params) {
  const r = await net(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}

// ---------- sign in ----------
async function startPairing() {
  const s = getSettings();
  if (!s.gdrive_client_id || !s.gdrive_client_secret) throw new Error('Enter the Google Client ID and Client secret first');
  const { ok, j } = await form('https://oauth2.googleapis.com/device/code', { client_id: s.gdrive_client_id, scope: SCOPE });
  if (!ok) throw new Error(`Google refused: ${j.error_description || j.error || 'check the Client ID'}. The OAuth client type must be "TVs and Limited Input devices".`);
  pairing = { device_code: j.device_code, user_code: j.user_code, verification_url: j.verification_url || 'https://www.google.com/device',
    expires_at: Date.now() + j.expires_in * 1000, interval: (j.interval || 5) * 1000, state: 'pending', message: '' };
  pollPairing(pairing);
  return { user_code: pairing.user_code, verification_url: pairing.verification_url, expires_in: j.expires_in };
}

async function pollPairing(p) {
  const s = getSettings();
  while (pairing === p && Date.now() < p.expires_at) {
    await sleep(p.interval);
    if (pairing !== p) return;
    try {
      const { ok, j } = await form('https://oauth2.googleapis.com/token', {
        client_id: s.gdrive_client_id, client_secret: s.gdrive_client_secret, device_code: p.device_code,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
      if (ok && j.refresh_token) {
        setSettings({ gdrive_refresh_token: j.refresh_token, gdrive_folder_id: '', gdrive_last_error: '' });
        accessToken = j.access_token; accessExpires = Date.now() + (j.expires_in - 60) * 1000;
        p.state = 'connected';
        backup().catch(() => {}); // first backup right away
        return;
      }
      if (j.error === 'authorization_pending') continue;
      if (j.error === 'slow_down') { p.interval += 5000; continue; }
      p.state = 'error';
      p.message = j.error === 'access_denied' ? 'You pressed Cancel on the Google page.' : (j.error_description || j.error || 'Google sign-in failed');
      return;
    } catch (e) { /* network blip: keep trying */ }
  }
  if (pairing === p && p.state === 'pending') { p.state = 'error'; p.message = 'The code expired. Tap Connect again.'; }
}

function pairingStatus() { return pairing ? { state: pairing.state, message: pairing.message } : { state: 'none' }; }

async function token() {
  if (accessToken && Date.now() < accessExpires) return accessToken;
  const s = getSettings();
  if (!s.gdrive_refresh_token) throw new Error('Google Drive is not connected');
  const { ok, j } = await form('https://oauth2.googleapis.com/token', {
    client_id: s.gdrive_client_id, client_secret: s.gdrive_client_secret, refresh_token: s.gdrive_refresh_token, grant_type: 'refresh_token' });
  if (!ok) {
    if (j.error === 'invalid_grant') { setSettings({ gdrive_refresh_token: '' }); throw new Error('Google access was removed or expired. Connect Google Drive again. (If this keeps happening every 7 days, publish the app in Google Cloud: OAuth consent screen → Publish app.)'); }
    throw new Error(j.error_description || j.error || 'Could not refresh Google access');
  }
  accessToken = j.access_token; accessExpires = Date.now() + (j.expires_in - 60) * 1000;
  return accessToken;
}

async function drive(url, opts = {}) {
  const t = await token();
  const r = await net(url.startsWith('http') ? url : 'https://www.googleapis.com/drive/v3' + url, { ...opts, headers: { Authorization: `Bearer ${t}`, ...(opts.headers || {}) } });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(`Google Drive: ${j.error?.message || r.status}`);
  }
  return r;
}

async function folderId() {
  const s = getSettings();
  if (s.gdrive_folder_id) {
    try {
      const r = await drive(`/files/${s.gdrive_folder_id}?fields=id,trashed`);
      const j = await r.json(); if (!j.trashed) return j.id;
    } catch { /* deleted: make a new one */ }
  }
  const q = encodeURIComponent(`name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const found = await (await drive(`/files?q=${q}&fields=files(id)`)).json();
  let id = found.files?.[0]?.id;
  if (!id) {
    const r = await drive('/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }) });
    id = (await r.json()).id;
  }
  setSettings({ gdrive_folder_id: id });
  return id;
}

// ---------- backup ----------
/** Zip with a consistent copy of the database plus all repair photos. */
async function makeZip() {
  const tmp = path.join(DATA_DIR, `tmp-${Date.now()}.db`);
  await db.backup(tmp);
  const zip = new AdmZip();
  zip.addLocalFile(tmp, '', 'kiraya.db');
  fs.unlinkSync(tmp);
  const up = path.join(DATA_DIR, 'uploads');
  if (fs.existsSync(up)) zip.addLocalFolder(up, 'uploads');
  zip.addFile('kiraya-backup.json', Buffer.from(JSON.stringify({ app: 'kiraya', made: new Date().toISOString() })));
  return zip.toBuffer();
}

let running = false;
async function backup() {
  if (running) throw new Error('A backup is already running');
  running = true;
  try {
    const buf = await makeZip();
    const parent = await folderId();
    const name = `Kiraya-backup-${stamp()}.zip`;
    const init = await drive('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/zip', 'X-Upload-Content-Length': String(buf.length) },
      body: JSON.stringify({ name, parents: [parent], mimeType: 'application/zip' }) });
    const loc = init.headers.get('location');
    const t = await token();
    const put = await net(loc, { method: 'PUT', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/zip', 'Content-Length': String(buf.length) }, body: buf });
    if (!put.ok) throw new Error(`Upload failed (${put.status})`);
    await prune(parent);
    setSettings({ gdrive_last_backup: new Date().toISOString(), gdrive_last_error: '' });
    return { name, size: buf.length };
  } catch (e) {
    setSettings({ gdrive_last_error: `${new Date().toLocaleString('en-IN')}: ${e.message}` });
    throw e;
  } finally { running = false; }
}

async function list() {
  const parent = await folderId();
  const q = encodeURIComponent(`'${parent}' in parents and trashed=false`);
  const j = await (await drive(`/files?q=${q}&orderBy=createdTime desc&pageSize=200&fields=files(id,name,size,createdTime)`)).json();
  return j.files || [];
}

async function prune(parent) {
  const keep = Math.max(1, Number(getSettings().gdrive_keep) || 30);
  const files = await list();
  for (const f of files.slice(keep)) await drive(`/files/${f.id}`, { method: 'DELETE' }).catch(() => {});
}

/** Download a backup and stage it; it replaces the data when Kiraya restarts. */
async function restore(fileId) {
  const r = await drive(`/files/${encodeURIComponent(fileId)}?alt=media`);
  const buf = Buffer.from(await r.arrayBuffer());
  let zip;
  try { zip = new AdmZip(buf); } catch { throw new Error('That file is not a Kiraya backup'); }
  if (!zip.getEntry('kiraya.db')) throw new Error('That file is not a Kiraya backup');
  fs.writeFileSync(path.join(DATA_DIR, 'restore-pending.zip'), buf);
}

function disconnect() {
  const s = getSettings();
  if (s.gdrive_refresh_token) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(s.gdrive_refresh_token), { method: 'POST' }).catch(() => {});
  setSettings({ gdrive_refresh_token: '', gdrive_folder_id: '' });
  accessToken = null; pairing = null;
}

function status() {
  const s = getSettings();
  return {
    has_client: !!(s.gdrive_client_id && s.gdrive_client_secret),
    client_id: s.gdrive_client_id,
    connected: !!s.gdrive_refresh_token,
    auto: s.gdrive_auto, keep: s.gdrive_keep,
    last_backup: s.gdrive_last_backup, last_error: s.gdrive_last_error,
    pairing: pairingStatus(),
  };
}

module.exports = { startPairing, pairingStatus, backup, list, restore, disconnect, status, makeZip };
