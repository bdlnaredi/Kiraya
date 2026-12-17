const { db, getSettings } = require('./db');

const pad = (n) => String(n).padStart(2, '0');
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function currentPeriod() { return today().slice(0, 7); }
function daysInMonth(period) { const [y, m] = period.split('-').map(Number); return new Date(y, m, 0).getDate(); }
function monthsBetween(a, b) { // whole months from date a to date b
  const [ay, am, ad] = a.split('-').map(Number); const [by, bm, bd] = b.split('-').map(Number);
  let m = (by - ay) * 12 + (bm - am); if (bd < ad) m -= 1; return m;
}
function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1 + n, 1);
  const dim = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(Math.min(d, dim))}`;
}
function shiftPeriod(p, n) { const [y, m] = p.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
const prevPeriod = (p) => shiftPeriod(p, -1);
const nextPeriod = (p) => shiftPeriod(p, 1);
const isAdvance = (s) => (s || getSettings()).rent_in_advance !== '0';
/** Month whose electricity a bill charges: always the last COMPLETE month before the bill is made, so its meter
 *  reading can be on the bill. Rent in advance: the January bill (due late December) charges November;
 *  monthly rent: the January bill (due early January) charges December. */
const usagePeriod = (period, s) => shiftPeriod(period, isAdvance(s) ? -2 : -1);
/** The bill month that charges a given month's electricity. */
const billForUsage = (usage, s) => shiftPeriod(usage, isAdvance(s) ? 2 : 1);
/** Due date of a tenant's bill. Advance: day N of the month BEFORE the bill's month (Dec rent due 25 Nov). */
function dueDateFor(t, period, s) {
  const adv = isAdvance(s);
  const day = Number(t.due_day) || Number(s.default_due_day) || (adv ? 25 : 5);
  const dp = adv ? prevPeriod(period) : period;
  let due = `${dp}-${pad(Math.min(day, daysInMonth(dp)))}`;
  if (t.move_in && due < t.move_in) due = t.move_in; // first bill can't be due before they move in
  return due;
}
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function recalcBill(id) {
  const b = db.prepare('SELECT * FROM bills WHERE id = ?').get(id);
  if (!b) return;
  const total = r2(b.rent + b.elec_amount + b.water + b.maintenance + b.other + b.late_fee);
  db.prepare('UPDATE bills SET total = ? WHERE id = ?').run(total, id);
}

/** Apply yearly (or every N months) rent increase if due. Returns current rent. */
function applyHike(t, period) {
  if (!t.hike_pct || !t.hike_months) return t.rent;
  const base = t.rent_revised_on || t.agreement_start || t.move_in;
  if (!base) return t.rent;
  const periodStart = `${period}-01`;
  let rent = t.rent; let revised = base; let changed = false;
  while (monthsBetween(revised, periodStart) >= t.hike_months) {
    revised = addMonths(revised, t.hike_months);
    rent = Math.round(rent * (1 + t.hike_pct / 100));
    changed = true;
  }
  if (changed) db.prepare('UPDATE tenants SET rent = ?, rent_revised_on = ? WHERE id = ?').run(rent, revised, t.id);
  return rent;
}

/** Create bills for every active tenant for a period (YYYY-MM). Safe to run many times.
 *  With onlyDueSoon, a tenant's bill is made only once its due date is within bill_lead_days. */
function generateBills(period = currentPeriod(), { onlyDueSoon = false } = {}) {
  const s = getSettings();
  const lastDay = `${period}-${pad(daysInMonth(period))}`;
  const tenants = db.prepare(`SELECT * FROM tenants WHERE active = 1 AND (move_in IS NULL OR move_in <= ?)`).all(lastDay);
  const exists = db.prepare('SELECT id FROM bills WHERE tenant_id = ? AND period = ?');
  const ins = db.prepare(`INSERT INTO bills (tenant_id, period, rent, elec_prev, elec_rate, water, maintenance, due_date)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  let created = 0;
  const tx = db.transaction(() => {
    for (const t of tenants) {
      if (exists.get(t.id, period)) continue;
      if (t.leaving_on && t.leaving_on < `${period}-01`) continue; // leaving before this month starts: no bill
      const due = dueDateFor(t, period, s);
      if (onlyDueSoon) {
        const lead = Number(s.bill_lead_days || 7);
        const makeFrom = new Date(due); makeFrom.setDate(makeFrom.getDate() - lead);
        if (new Date(today()) < makeFrom) continue;
      }
      let rent = applyHike(t, period);
      // First month pro-rata if they moved in mid-month
      if (t.move_in && t.move_in.slice(0, 7) === period) {
        const day = Number(t.move_in.slice(8, 10));
        if (day > 1) { const dim = daysInMonth(period); rent = Math.round(rent * (dim - day + 1) / dim); }
      }
      const rate = t.elec_rate != null && t.elec_rate !== '' ? t.elec_rate : Number(s.elec_rate || 0);
      const info = ins.run(t.id, period, rent, t.elec_metered ? t.last_reading : null, t.elec_metered ? rate : 0,
        t.water_charge || 0, t.maintenance_charge || 0, due);
      recalcBill(info.lastInsertRowid);
      // a reading entered before this bill existed goes on it now
      if (t.elec_metered && t.next_reading != null && t.next_reading >= Number(t.last_reading || 0)) {
        setReading(info.lastInsertRowid, t.next_reading);
        db.prepare('UPDATE tenants SET next_reading = NULL, next_reading_on = NULL WHERE id = ?').run(t.id);
      }
      created++;
    }
  });
  tx();
  return created;
}

/** Save a meter reading on a bill and recompute electricity. */
function setReading(billId, curr) {
  const b = db.prepare('SELECT * FROM bills WHERE id = ?').get(billId);
  if (!b) throw new Error('Bill not found');
  curr = Number(curr);
  const prev = Number(b.elec_prev || 0);
  if (curr < prev) throw new Error(`Reading ${curr} is less than previous reading ${prev}`);
  const units = r2(curr - prev);
  db.prepare('UPDATE bills SET elec_curr = ?, elec_units = ?, elec_amount = ? WHERE id = ?')
    .run(curr, units, r2(units * b.elec_rate), billId);
  recalcBill(billId);
  // Move the tenant's meter forward only if this is their latest bill
  const latest = db.prepare('SELECT id FROM bills WHERE tenant_id = ? ORDER BY period DESC LIMIT 1').get(b.tenant_id);
  if (latest && latest.id === b.id) db.prepare('UPDATE tenants SET last_reading = ? WHERE id = ?').run(curr, b.tenant_id);
}

/** The month whose electricity is being read now (the month just ended) and the bill month it goes on. */
function readingTarget(s = getSettings()) {
  const usage = prevPeriod(currentPeriod());
  return { usage, period: billForUsage(usage, s) };
}
/** Enter a meter reading for a tenant: goes on the bill that charges last month's electricity,
 *  or is kept until that bill is made. */
function enterReading(tenantId, value) {
  const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
  if (!t || !t.active) throw new Error('Tenant not found');
  if (!t.elec_metered) throw new Error(`${t.name}: electricity is not billed by meter (turn it on in Edit)`);
  const v = Number(value);
  if (!Number.isFinite(v) || v < 0) throw new Error('Enter the reading shown on the meter');
  const { period } = readingTarget();
  const bill = db.prepare('SELECT * FROM bills WHERE tenant_id = ? AND period = ?').get(t.id, period);
  if (bill && bill.elec_rate > 0) {
    setReading(bill.id, v);
    db.prepare('UPDATE tenants SET next_reading = NULL, next_reading_on = NULL WHERE id = ?').run(t.id);
    return { on: 'bill', period, bill_id: bill.id };
  }
  if (v < Number(t.last_reading || 0)) throw new Error(`${t.name}: reading ${v} is less than the previous reading ${t.last_reading}`);
  db.prepare('UPDATE tenants SET next_reading = ?, next_reading_on = ? WHERE id = ?').run(v, today(), t.id);
  return { on: 'kept', period };
}
/** Meter readings to take now, for every metered tenant. */
function readingsList(tenantIds) {
  const { usage, period } = readingTarget();
  return { usage_period: usage, bill_period: period, tenants: tenantIds.map((id) => {
    const t = db.prepare('SELECT id, name, unit_id, last_reading, next_reading, next_reading_on FROM tenants WHERE id = ?').get(id);
    const bill = db.prepare('SELECT id, elec_prev, elec_curr, elec_units, elec_amount, elec_rate FROM bills WHERE tenant_id = ? AND period = ?').get(id, period);
    const onBill = bill && bill.elec_rate > 0;
    return { tenant_id: id, name: t.name, unit_id: t.unit_id, prev: onBill ? Number(bill.elec_prev || 0) : Number(t.last_reading || 0),
      value: onBill ? bill.elec_curr : t.next_reading, bill_id: onBill ? bill.id : null, units: onBill ? bill.elec_units : null, amount: onBill ? bill.elec_amount : null,
      done: onBill ? bill.elec_curr != null : t.next_reading != null };
  }) };
}

/** Ledger: bills + confirmed payments, oldest first, with paid status per bill (FIFO). */
function tenantLedger(tenantId) {
  const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
  const bills = db.prepare('SELECT * FROM bills WHERE tenant_id = ? ORDER BY period').all(tenantId);
  // Extra charges (hall/amenity bookings, one-off charges) are owed like bills
  const charges = db.prepare('SELECT * FROM charges WHERE tenant_id = ? ORDER BY date, id').all(tenantId);
  const payments = db.prepare("SELECT * FROM payments WHERE tenant_id = ? AND status = 'confirmed' AND COALESCE(purpose,'rent') = 'rent' ORDER BY date, id").all(tenantId);
  const paid = payments.reduce((a, p) => a + p.amount, 0);
  let pool = paid - (t.opening_balance || 0);
  const td = today(); const st = getSettings();
  // Payments clear the oldest dues first (bills by month start, charges by date)
  const dues = [...bills.map((b) => ({ k: `${b.period}-01`, b })), ...charges.map((c) => ({ k: c.date, c }))].sort((x, y) => (x.k < y.k ? -1 : x.k > y.k ? 1 : 0));
  for (const d of dues) {
    const x = d.b || d.c; const amt = d.b ? x.total : x.amount;
    const covered = Math.max(0, Math.min(amt, pool));
    pool -= covered;
    x.paid_amount = r2(covered);
    x.balance = r2(amt - covered);
    if (d.b) { x.usage_period = usagePeriod(x.period, st); x.status = x.balance <= 0.009 ? 'paid' : (x.due_date < td ? 'overdue' : (covered > 0 ? 'partial' : 'due')); }
    else x.status = x.balance <= 0.009 ? 'paid' : 'due';
  }
  const billed = bills.reduce((a, b) => a + b.total, 0) + charges.reduce((a, c) => a + c.amount, 0) + (t.opening_balance || 0);
  const entries = [
    ...(t.opening_balance ? [{ type: 'opening', date: t.move_in || '', label: 'Opening balance', debit: t.opening_balance, credit: 0 }] : []),
    ...bills.map((b) => ({ type: 'bill', id: b.id, date: `${b.period}-01`, label: `Bill ${b.period}`, debit: b.total, credit: 0 })),
    ...charges.map((c) => ({ type: 'charge', id: c.id, date: c.date, label: c.note || 'Extra charge', debit: c.amount, credit: 0 })),
    ...payments.map((p) => ({ type: 'payment', id: p.id, date: p.date, label: `Paid (${p.method}${p.ref ? ' ' + p.ref : ''})`, debit: 0, credit: p.amount })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.type === 'payment' ? 1 : -1));
  let run = 0; for (const e of entries) { run += e.debit - e.credit; e.balance = r2(run); }
  return { bills, charges, payments, billed: r2(billed), paid: r2(paid), balance: r2(billed - paid), entries };
}

/** Add late fees to unpaid bills past due date + grace days. */
function applyLateFees() {
  const s = getSettings();
  if (s.late_fee_type === 'none' || !Number(s.late_fee_amount)) return 0;
  const grace = Number(s.grace_days || 0); const amt = Number(s.late_fee_amount); const cap = Number(s.late_fee_cap || 0);
  const td = today(); let changed = 0;
  for (const t of db.prepare('SELECT id FROM tenants').all()) {
    const { bills } = tenantLedger(t.id);
    for (const b of bills) {
      if (b.balance <= 0.009 || !b.due_date) continue;
      const lateDays = Math.floor((new Date(td) - new Date(b.due_date)) / 86400000) - grace;
      if (lateDays <= 0) continue;
      let fee;
      if (s.late_fee_type === 'flat') fee = amt;
      else if (s.late_fee_type === 'percent') fee = r2(b.rent * amt / 100);
      else fee = amt * lateDays; // per_day
      if (cap > 0) fee = Math.min(fee, cap);
      if (fee > b.late_fee) {
        db.prepare('UPDATE bills SET late_fee = ? WHERE id = ?').run(fee, b.id);
        recalcBill(b.id); changed++;
      }
    }
  }
  return changed;
}

/** Security deposit: agreed, received (before Kiraya + deposit payments), still to collect, refunded, now held. */
function depositInfo(t) {
  const extra = db.prepare("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE tenant_id = ? AND status = 'confirmed' AND purpose = 'deposit'").get(t.id).s;
  const received = r2((t.deposit_paid || 0) + extra);
  return { agreed: r2(t.deposit || 0), received, to_collect: r2(Math.max(0, (t.deposit || 0) - received)),
    refunded: r2(t.deposit_refunded || 0), held: r2(Math.max(0, received - (t.deposit_refunded || 0))) };
}

module.exports = { readingTarget, enterReading, readingsList, billForUsage, depositInfo, prevPeriod, nextPeriod, isAdvance, usagePeriod, dueDateFor, today, currentPeriod, generateBills, setReading, recalcBill, tenantLedger, applyLateFees, r2, addMonths };
