/* Notice period: a tenant (in their app) or the owner records that the tenant will leave on a date.
 * The tenant is then "under notice": shown on the home screen and Buildings, and the unit is listed as
 * available from the day after they leave. */
'use strict';
const { db, getSettings } = require('./db');
const B = require('./billing');
const { notify } = require('./push');

const str = (v) => (v == null ? '' : String(v).trim());
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const addDays = (d, n) => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10); };
const noticeDays = () => Math.max(0, Number(getSettings().notice_days) || 30);

function register(app, { anyUser, wrap, unitLabel, tenantOk, landlordUsers }) {
  const canAct = (u, tid) => (u.role === 'tenant' ? u.tenant_id === tid : (u.role === 'owner' || (u.perms || []).includes('tenants')) && tenantOk(u, tid));

  /** Give notice: { leaving_on, reason }. */
  app.post('/api/tenants/:id/notice', anyUser, wrap((req, res) => {
    const tid = Number(req.params.id);
    if (!canAct(req.user, tid)) throw new Error('Tenant not found');
    const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tid);
    if (!t?.active) throw new Error('This tenant has already moved out');
    const s = getSettings();
    if (req.user.role === 'tenant' && s.tenant_notice === '0') throw new Error('Please tell the owner directly that you are leaving');
    const leaving = str(req.body.leaving_on);
    if (!isDate(leaving)) throw new Error('Choose the date you will leave');
    const td = B.today();
    if (leaving < td) throw new Error('The leaving date can\'t be in the past');
    const minDate = addDays(td, noticeDays());
    const short = leaving < minDate;
    db.prepare("UPDATE tenants SET notice_on = ?, leaving_on = ?, notice_reason = ?, notice_by = ? WHERE id = ?")
      .run(td, leaving, str(req.body.reason).slice(0, 300), req.user.role === 'tenant' ? 'tenant' : req.user.name, tid);
    const when = new Date(leaving + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    if (req.user.role === 'tenant') notify({ owner: true, perms: ['tenants'], users: landlordUsers(tid) }, { title: `📦 ${t.name} is leaving on ${when}`, body: `${unitLabel(t.unit_id)}${short ? ` · short notice (less than ${noticeDays()} days)` : ''}${req.body.reason ? ' · ' + str(req.body.reason).slice(0, 80) : ''}`, path: `tenant/${tid}`, channel: 'general' });
    else notify({ tenants: [tid] }, { title: '📦 Notice recorded', body: `Your leaving date is ${when}. Please clear dues and hand over the keys on that day.`, path: 'account', channel: 'general' });
    res.json({ ok: true, short, min_date: minDate, notice_days: noticeDays() });
  }));
  /** Withdraw the notice (the tenant stays). */
  app.delete('/api/tenants/:id/notice', anyUser, wrap((req, res) => {
    const tid = Number(req.params.id);
    if (!canAct(req.user, tid)) throw new Error('Tenant not found');
    const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tid);
    if (!t?.leaving_on) throw new Error('No notice to withdraw');
    if (req.user.role === 'tenant' && t.notice_by !== 'tenant') throw new Error('The owner recorded this notice; please ask them to cancel it');
    db.prepare('UPDATE tenants SET notice_on = NULL, leaving_on = NULL, notice_reason = NULL, notice_by = NULL WHERE id = ?').run(tid);
    if (req.user.role === 'tenant') notify({ owner: true, perms: ['tenants'], users: landlordUsers(tid) }, { title: `↩️ ${t.name} is staying`, body: `Notice to leave was withdrawn · ${unitLabel(t.unit_id)}`, path: `tenant/${tid}`, channel: 'general' });
    else notify({ tenants: [tid] }, { title: '↩️ Notice cancelled', body: 'Your notice to leave was cancelled by the owner.', path: 'account', channel: 'general' });
    res.json({ ok: true });
  }));

  /** Daily: remind the owner the day before and on the leaving day. */
  function remind() {
    const td = B.today(); const tm = addDays(td, 1);
    for (const t of db.prepare('SELECT id, name, unit_id, leaving_on FROM tenants WHERE active = 1 AND leaving_on IN (?, ?)').all(td, tm)) {
      notify({ owner: true, perms: ['tenants'], users: landlordUsers(t.id) }, { title: `📦 ${t.name} leaves ${t.leaving_on === td ? 'today' : 'tomorrow'}`, body: `${unitLabel(t.unit_id)} · do the move-out inspection, take the meter reading and settle the deposit`, path: `tenant/${t.id}`, channel: 'general' });
    }
  }
  return { remind, noticeDays };
}
module.exports = { register };
