/* Rent agreement maker.
 * Builds a complete rent agreement from the tenant's details, following Indian law:
 *  - Transfer of Property Act 1882 (s.105-108 lease, notice, rights & duties), Indian Contract Act 1872
 *  - Registration Act 1908 s.17(1)(d): a lease above one year / year-to-year must be registered (hence 11-month agreements)
 *  - Indian Stamp Act 1899 / state stamp acts (e.g. Rajasthan Stamp Act 1998): agreement must be on stamp paper / e-stamp
 *  - Rajasthan Rent Control Act 2001 (as amended 2017): written agreement & joint intimation to the Rent Authority (s.22-B),
 *    holding over month-to-month up to 6 months (s.22-C), deposit refund within one month (s.22-F), rent increase 5% a year
 *    unless agreed (s.7), repairs (s.24), amenities not to be cut (s.23), receipts & bank details (s.5)
 *  - Model Tenancy Act 2021 (for states that adopted it): deposit cap 2 months (residential) / 6 months (non-residential),
 *    Rent Authority intimation within two months, 24 hours' notice for entry, overstay compensation
 * The person can edit every clause before printing. This is a drafting aid, not legal advice. */
const PDFDocument = require('pdfkit');
const { db, getSettings } = require('./db');

const str = (v) => (v == null ? '' : String(v).trim());
const num = (v, d = 0) => (v === '' || v == null || isNaN(Number(v)) ? d : Number(v));
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtDate = (s) => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '________');
const money = (n) => 'Rs. ' + (Number(n) || 0).toLocaleString('en-IN') + '/-';
function addMonths(date, n) { const [y, m, d] = date.split('-').map(Number); const x = new Date(y, m - 1 + n, d); x.setDate(x.getDate() - 1); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; }
/** Whole months from start to end (end = last day of the term, so 1 Jun - 30 Apr = 11). */
function monthsBetween(a, b) { const e = new Date(b + 'T00:00:00'); e.setDate(e.getDate() + 1); const [ay, am, ad] = a.split('-').map(Number); let m = (e.getFullYear() - ay) * 12 + (e.getMonth() + 1 - am); if (e.getDate() < ad) m -= 1; return m; }

/** Indian number words: 1,25,000 -> "One Lakh Twenty Five Thousand" */
function words(n) {
  n = Math.round(Number(n) || 0);
  if (!n) return 'Zero';
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const t = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (x) => (x < 20 ? a[x] : `${t[Math.floor(x / 10)]}${x % 10 ? ' ' + a[x % 10] : ''}`);
  const three = (x) => `${x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : ''}${x % 100 ? two(x % 100) : ''}`;
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thou = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thou) parts.push(`${two(thou)} Thousand`);
  if (n) parts.push(three(n));
  return parts.join(' ');
}
const rupees = (n) => `${money(n)} (Rupees ${words(n)} only)`;

/** The clauses, built from the details. Each item is one numbered clause (title + text). */
function buildClauses(d) {
  const res = d.purpose !== 'commercial';
  const raj = d.law === 'rajasthan'; const mta = d.law === 'mta';
  const C = [];
  const add = (title, text) => { if (text) C.push({ title, text }); };
  add('Term', `This tenancy is for a period of ${d.months} (${words(d.months)}) months commencing on ${fmtDate(d.start)} and ending on ${fmtDate(d.end)}. It may be renewed for a further period only by a fresh written agreement signed by both parties, on terms then mutually agreed.${raj ? ' If the tenant continues in possession after expiry without renewal, the tenancy shall be deemed to be from month to month on the same terms for a period not exceeding six months, as provided in Section 22-C of the Rajasthan Rent Control Act, 2001, after which it shall stand expired unless renewed in writing.' : ' Holding over after expiry without a written renewal shall not create a fresh tenancy for any fixed period.'}`);
  add('Rent', `The Tenant shall pay a monthly rent of ${rupees(d.rent)} ${d.advance ? `in advance, on or before the ${ord(d.due_day)} day of the month preceding the month for which it is due` : `on or before the ${ord(d.due_day)} day of each month`}. Rent shall be paid ${d.pay_modes || 'by UPI, bank transfer, cheque or cash'}${d.bank ? ` to the Owner's account: ${d.bank}` : ''}${d.upi ? `${d.bank ? ' / ' : ' to '}UPI ID ${d.upi}` : ''}. The Owner shall issue a signed or electronic receipt for every payment.${raj ? ' (Section 5, Rajasthan Rent Control Act, 2001.)' : ''}`);
  if (d.hike_pct > 0) add('Revision of rent', `The rent shall be increased by ${d.hike_pct}% after every ${d.hike_months} months of the tenancy, on the rent then payable${mta ? ', with at least three months\' written notice as required in states following the Model Tenancy Act, 2021' : ''}. No other increase shall be made during the term except by mutual written agreement.${raj ? ' The parties note that under Section 7 of the Rajasthan Rent Control Act, 2001, where the Act applies, an increase above five per cent per year is void to that extent.' : ''}`);
  add('Security deposit', d.deposit > 0 ? `The Tenant has paid / shall pay an interest-free refundable security deposit of ${rupees(d.deposit)}. The deposit shall be refunded ${raj ? 'within one month' : `within ${d.refund_days} days`} of the Tenant vacating and handing over peaceful possession, after deducting only (a) unpaid rent, (b) unpaid electricity, water, maintenance and other charges, and (c) the cost of repairing damage beyond normal wear and tear, as recorded in the joint move-out inspection. The deposit shall not be adjusted against the last months' rent without the Owner's written consent.${raj ? ' (Section 22-F, Rajasthan Rent Control Act, 2001.)' : ''}` : 'No security deposit is payable under this agreement.');
  const util = [];
  if (d.elec === 'meter') util.push(`electricity as per the separate sub-meter at ${d.elec_rate ? `Rs. ${d.elec_rate} per unit` : 'the rate charged by the electricity supplier'}`);
  else if (d.elec === 'own') util.push('electricity directly to the electricity supplier on the separate connection in the premises');
  else if (d.elec === 'included') util.push('no separate electricity charge, electricity being included in the rent up to fair use');
  if (d.water > 0) util.push(`water charges of ${money(d.water)} per month`);
  if (d.maintenance > 0) util.push(`common-area maintenance charges of ${money(d.maintenance)} per month`);
  add('Electricity, water and other charges', `In addition to the rent, the Tenant shall pay ${util.length ? util.join('; ') : 'the charges for all utilities consumed in the premises'}, from the date of possession till the date of vacating. Final meter readings shall be recorded at move-in and move-out. Property tax / house tax on the premises shall be paid by the Owner.`);
  if (d.late_fee) add('Late payment', `If rent or charges are not paid by the due date, a late fee of ${d.late_fee} shall be payable. Non-payment of rent for two consecutive months shall be a breach entitling the Owner to terminate this agreement by notice and recover the premises in accordance with law.`);
  add('Use of premises', res
    ? `The premises shall be used only for residential purposes by the Tenant${d.members > 1 ? ` and family members (not more than ${d.members} persons)` : ''}${d.family ? ` namely ${d.family}` : ''}. No other person shall be permitted to stay for more than ${d.guest_days || 15} days without the Owner's written consent. The premises shall not be used for any commercial, illegal or immoral purpose${raj ? ', and use of residential premises for commercial purposes is a ground for eviction under Section 9(g) of the Rajasthan Rent Control Act, 2001' : ''}.`
    : `The premises shall be used only for the business of ${d.business || '________'} by the Tenant, who shall obtain at their own cost all trade licences, GST registration and permissions required for that business and comply with all laws, fire-safety and municipal rules. The premises shall not be used for any illegal or hazardous activity or for residence.`);
  add('No subletting', 'The Tenant shall not sublet, assign, transfer or part with possession of the premises or any part of it, or take in any paying guest or partner, without the prior written consent of the Owner.');
  add('Repairs and maintenance', `The Tenant shall keep the premises clean and in good condition and shall carry out at their own cost day-to-day minor repairs (such as bulbs, tube lights, fuses, switches, tap washers, drainage blockages caused by use, and broken glass) and repair any damage caused by the Tenant, their family, staff or visitors. The Owner shall carry out at their own cost structural and major repairs (roof leakage, wall cracks, main plumbing and wiring, seepage) within a reasonable time of written intimation by the Tenant.${raj ? ' Unless otherwise provided here, Section 24 of the Rajasthan Rent Control Act, 2001 shall apply to essential repairs.' : ''}`);
  add('No alterations', 'The Tenant shall not make any structural addition or alteration, break walls, drill into structural members, or install any permanent fixture without the Owner\'s prior written consent. Any removable fixtures installed by the Tenant may be removed on vacating, restoring the premises to its original condition.');
  add('Fittings and furniture', d.items?.length ? 'The fittings, fixtures and furniture listed in Schedule II are handed over with the premises in the condition recorded in the joint move-in inspection report. The Tenant shall return them in the same condition, subject to normal wear and tear, and shall bear the cost of repair or replacement of anything lost or damaged.' : 'The premises is let without furniture. All fittings existing in the premises at the time of handing over, as recorded in the move-in inspection, shall be returned in the same condition, subject to normal wear and tear.');
  add('Owner\'s access', `The Owner or their authorised person may enter the premises for inspection, repairs or showing it to prospective tenants or buyers, at reasonable hours after giving at least 24 hours' prior notice, except in an emergency.`);
  add('Owner\'s obligations', `The Owner confirms being the lawful owner${d.owner_is_landlord ? '' : ' / authorised person'} of the premises with the right to let it out, shall allow the Tenant quiet and peaceful enjoyment of the premises on payment of rent and observance of these terms, shall not cut off or withhold any essential supply or service such as water and electricity${raj ? ' (Section 23, Rajasthan Rent Control Act, 2001)' : ''}, and shall pay all taxes, cesses and dues on the property.`);
  add('Tenant verification', 'The Tenant shall give the Owner self-attested copies of identity and address proof and passport-size photographs of all adult occupants for police verification, and the Owner shall submit the tenant verification to the local police station / online portal as required by local police orders. The Tenant confirms that the particulars given are true.');
  add('Rules and conduct', `The Tenant shall follow the building rules, shall not cause nuisance or annoyance to neighbours, shall not store any explosive, inflammable or hazardous goods, and shall not keep anything that overloads the structure.${d.pets === 'no' ? ' Pets shall not be kept without the Owner\'s written consent.' : ''}${d.parking ? ` The Tenant is allotted parking: ${d.parking}.` : ''}`);
  add('Notice and termination', `Either party may terminate this agreement by giving ${d.notice_days} (${words(d.notice_days)}) days' written notice to the other${d.lockin > 0 ? `, provided that neither party shall terminate during the lock-in period of the first ${d.lockin} months; if the Tenant vacates during the lock-in period, rent for the remaining lock-in period shall be payable` : ''}. The Owner may also terminate this agreement on any breach of its terms by the Tenant, including non-payment of rent, subletting, misuse or damage of the premises, by giving 15 days' written notice to remedy the breach, and thereafter seek recovery of possession in accordance with law${raj ? ' (Section 9, Rajasthan Rent Control Act, 2001)' : ''}.`);
  add('Handing back possession', 'On expiry or termination, the Tenant shall hand over vacant and peaceful possession of the premises with all keys, fittings and furniture, after clearing all dues and final utility bills. A joint move-out inspection shall be carried out and recorded, and deductions, if any, shall be supported by that record.');
  add('Overstay', `If the Tenant fails to vacate after expiry or termination, the Tenant shall be liable to pay, in addition to other remedies of the Owner, compensation for use and occupation at ${mta ? 'twice the monthly rent for the first two months and four times the monthly rent thereafter, as provided in the Model Tenancy Act, 2021' : 'twice the monthly rent'} for the period of such overstay.`);
  add('Damage and loss', 'If the premises or any part of it is destroyed or rendered substantially unfit for use by fire, flood, earthquake, riot or other cause beyond the Tenant\'s control, the Tenant may, by notice, terminate this agreement, and rent shall not be payable from the date the premises became unfit (Section 108(e), Transfer of Property Act, 1882). The Tenant shall be responsible for their own belongings and shall indemnify the Owner against any claim arising from the acts of the Tenant, their family, staff or visitors.');
  add('Stamp duty and registration', `This agreement is executed on non-judicial stamp paper / e-stamp${d.stamp ? ` of ${d.stamp}` : ''} as required under the applicable Stamp Act.${d.months > 11 ? ' As the term exceeds eleven months, this agreement shall be registered with the Sub-Registrar under Section 17(1)(d) of the Registration Act, 1908.' : ''} The stamp duty and registration charges shall be borne by ${d.costs_by === 'tenant' ? 'the Tenant' : d.costs_by === 'owner' ? 'the Owner' : 'the Owner and the Tenant in equal shares'}.${raj ? ' The parties shall jointly furnish particulars of this tenancy to the Rent Authority as required by Section 22-B of the Rajasthan Rent Control Act, 2001.' : mta ? ' The parties shall jointly intimate this agreement to the Rent Authority within two months of its execution, as required by the Model Tenancy Act, 2021 as adopted in the State.' : ''}`);
  add('Notices', `All notices under this agreement shall be in writing and given by hand against acknowledgement, registered post, email or WhatsApp to the addresses and numbers given above, and shall be deemed received on delivery.`);
  add('Governing law and disputes', `This agreement is governed by the laws of India${raj ? ', including the Rajasthan Rent Control Act, 2001 where applicable to the premises' : mta ? ' and the tenancy law of the State' : ''}. The parties shall first try to settle any dispute amicably; failing that, the dispute shall be decided by the ${raj || mta ? 'Rent Authority / Rent Tribunal or competent court' : 'competent court'} having jurisdiction at ${d.city || '________'}.`);
  if (str(d.extra)) for (const para of str(d.extra).split(/\n\s*\n/)) add('Additional terms', para.trim());
  add('Entire agreement', 'This agreement, with its schedules and the move-in inspection report, is the entire agreement between the parties. Any change shall be valid only if made in writing and signed by both parties. If any clause is held invalid, the remaining clauses shall continue in force.');
  return C;
}
function ord(n) { n = Number(n) || 1; const s = ['th', 'st', 'nd', 'rd']; const v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

/** Legal checks shown before printing. */
function checks(d) {
  const out = [];
  const res = d.purpose !== 'commercial';
  if (d.months > 11) out.push({ level: 'warn', text: `Term is ${d.months} months. A lease above one year must be registered at the Sub-Registrar (Registration Act 1908, s.17(1)(d)), with higher stamp duty. Most agreements are kept to 11 months and renewed.` });
  if (d.law === 'rajasthan') {
    const yearly = d.hike_pct > 0 && d.hike_months > 0 ? (d.hike_pct * 12) / d.hike_months : 0;
    if (yearly > 5.0001) out.push({ level: 'warn', text: `Rent increase works out to about ${yearly.toFixed(1)}% a year. Under s.7 of the Rajasthan Rent Control Act 2001, an increase above 5% a year is void (where the Act applies to your area and rent level).` });
    out.push({ level: 'info', text: 'Rajasthan Rent Control Act s.22-B: the tenancy particulars must be given jointly to the Rent Authority, which registers it. The Act applies in District HQ and notified municipal areas, and not to premises above certain rent levels (s.3). Check whether it covers your town.' });
    if (d.deposit > d.rent) out.push({ level: 'info', text: 'Rajasthan s.22-F allows one month\'s rent as deposit unless agreed otherwise. A higher deposit is fine when it is written in the agreement, as this one is.' });
  }
  if (d.law === 'mta') {
    const cap = res ? 2 : 6;
    if (d.deposit > d.rent * cap) out.push({ level: 'warn', text: `Deposit is more than ${cap} months' rent. The Model Tenancy Act caps it at ${cap} months for ${res ? 'residential' : 'non-residential'} premises.` });
    out.push({ level: 'info', text: 'Model Tenancy Act states: intimate the agreement to the Rent Authority within two months.' });
  }
  if (!d.owner_name || !d.tenant_name) out.push({ level: 'warn', text: 'Owner and tenant names are required.' });
  if (!d.tenant_address) out.push({ level: 'warn', text: 'Tenant\'s permanent address is missing (fill it in their profile or below).' });
  if (!d.witness1 || !d.witness2) out.push({ level: 'info', text: 'Two witnesses with addresses should sign.' });
  out.push({ level: 'info', text: 'Print on stamp paper / e-stamp of the value required in your state (in Rajasthan, buy e-stamp through an authorised vendor or the e-Panjiyan portal), sign every page, and get it notarised or registered.' });
  return out;
}

function register(app, { anyUser, wrap, unitLabel, payeeFor, tenantOk }) {
  const canMake = (u, tenantId) => (u.role === 'owner' || (u.role === 'staff' && u.perms.includes('tenants')) || u.role === 'landlord') && tenantOk(u, tenantId);
  const canRead = (u, tenantId) => canMake(u, tenantId) || (u.role === 'tenant' && u.tenant_id === Number(tenantId));

  /** Pre-filled details for a new agreement. */
  function draft(tenantId) {
    const s = getSettings();
    const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
    if (!t) throw new Error('Tenant not found');
    const unit = t.unit_id ? db.prepare('SELECT u.*, p.name AS pname, p.address AS paddress FROM units u JOIN properties p ON p.id = u.property_id WHERE u.id = ?').get(t.unit_id) : null;
    const l = unit?.landlord_id ? db.prepare('SELECT * FROM landlords WHERE id = ?').get(unit.landlord_id) : null;
    const pay = payeeFor(t.id);
    const aadhaar = db.prepare("SELECT doc_number FROM documents WHERE owner_type = 'tenant' AND owner_id = ? AND doc_type = 'Aadhaar card' ORDER BY status = 'verified' DESC, id DESC").get(t.id)?.doc_number || '';
    const start = t.agreement_start || t.move_in || today();
    const months = t.agreement_end ? Math.max(1, monthsBetween(start, t.agreement_end)) : 11;
    const age = t.dob ? Math.floor((Date.now() - new Date(t.dob)) / 31557600000) : '';
    const items = unit ? db.prepare('SELECT room, name, qty, condition FROM unit_items WHERE unit_id = ? ORDER BY room, name').all(unit.id) : [];
    const lateFee = s.late_fee_type === 'none' ? '' : s.late_fee_type === 'flat' ? `Rs. ${s.late_fee_amount} once` : s.late_fee_type === 'percent' ? `${s.late_fee_amount}% of the monthly rent` : `Rs. ${s.late_fee_amount} per day of delay${Number(s.late_fee_cap) ? `, up to Rs. ${s.late_fee_cap}` : ''}`;
    return {
      purpose: unit && /shop|office|godown|hall/i.test(`${unit.kind} ${unit.name}`) ? 'commercial' : 'residential',
      law: s.agreement_law || 'rajasthan', city: s.agreement_city || '', date: today(),
      owner_name: l?.name || s.owner_name || '', owner_relation: 'S/o', owner_father: '', owner_age: '', owner_address: l?.address || '', owner_id: '', owner_phone: l?.phone || s.owner_phone || '',
      owner_is_landlord: true,
      tenant_name: t.name, tenant_relation: t.gender === 'Female' ? 'D/o' : 'S/o', tenant_father: t.father_name || '', tenant_age: age, tenant_address: t.perm_address || '', tenant_id: aadhaar, tenant_phone: t.phone,
      tenant_occupation: t.occupation || '', members: t.members || 1, family: (t.family || '').split('\n').map((x) => x.trim()).filter(Boolean).join(', '),
      unit: unit ? `${unit.name}${unit.floor ? ', ' + unit.floor + ' floor' : ''}, ${unit.pname}` : '', address: unit?.paddress || '', area: unit?.size_sqft || '', furnishing: unit?.furnishing || '',
      start, months, end: addMonths(start, months),
      rent: t.rent, advance: s.rent_in_advance !== '0', due_day: t.due_day || Number(s.default_due_day) || 5,
      hike_pct: t.hike_pct || 0, hike_months: t.hike_months || 12, deposit: t.deposit || 0, refund_days: 30,
      elec: t.elec_metered ? 'meter' : 'own', elec_rate: t.elec_rate ?? Number(s.elec_rate || 0), water: t.water_charge || 0, maintenance: t.maintenance_charge || 0, late_fee: lateFee,
      upi: pay.upi_id || '', bank: '', pay_modes: 'UPI, bank transfer, cheque or cash',
      notice_days: 30, lockin: 0, guest_days: 15, pets: 'ask', parking: '', business: '',
      stamp: '', costs_by: 'equal', witness1: '', witness1_address: '', witness2: '', witness2_address: '', extra: '', items,
    };
  }
  function normalise(b, base) {
    const d = { ...base, ...b };
    for (const k of ['rent', 'deposit', 'hike_pct', 'hike_months', 'water', 'maintenance', 'notice_days', 'lockin', 'members', 'guest_days', 'refund_days', 'elec_rate', 'due_day', 'months'])
      d[k] = num(d[k], base[k]);
    d.months = Math.max(1, Math.min(120, d.months || 11));
    d.start = /^\d{4}-\d{2}-\d{2}$/.test(d.start) ? d.start : base.start;
    d.end = addMonths(d.start, d.months);
    d.advance = d.advance === true || d.advance === 'true' || d.advance === '1';
    d.owner_is_landlord = true;
    return d;
  }

  app.get('/api/tenants/:id/agreement-draft', anyUser, wrap((req, res) => {
    if (!canMake(req.user, req.params.id)) throw new Error('Tenant not found');
    const d = draft(Number(req.params.id));
    res.json({ data: d, clauses: buildClauses(d), checks: checks(d) });
  }));
  /** Re-build clauses and checks after the form changed (clauses not yet edited by hand). */
  app.post('/api/tenants/:id/agreement-preview', anyUser, wrap((req, res) => {
    if (!canMake(req.user, req.params.id)) throw new Error('Tenant not found');
    const d = normalise(req.body.data || {}, draft(Number(req.params.id)));
    res.json({ data: d, clauses: buildClauses(d), checks: checks(d) });
  }));
  app.post('/api/tenants/:id/agreements', anyUser, wrap((req, res) => {
    const tid = Number(req.params.id);
    if (!canMake(req.user, tid)) throw new Error('Tenant not found');
    const d = normalise(req.body.data || {}, draft(tid));
    const clauses = Array.isArray(req.body.clauses) && req.body.clauses.length ? req.body.clauses.map((c) => ({ title: str(c.title).slice(0, 80), text: str(c.text).slice(0, 4000) })).filter((c) => c.text) : buildClauses(d);
    const id = db.prepare('INSERT INTO agreements (tenant_id, data, start, end, created_by) VALUES (?,?,?,?,?)')
      .run(tid, JSON.stringify({ ...d, clauses }), d.start, d.end, req.user.role === 'owner' ? 'Owner' : req.user.name).lastInsertRowid;
    if (req.body.update_tenant) db.prepare('UPDATE tenants SET agreement_start = ?, agreement_end = ? WHERE id = ?').run(d.start, d.end, tid);
    res.json({ id });
  }));
  app.get('/api/tenants/:id/agreements', anyUser, wrap((req, res) => {
    if (!canRead(req.user, req.params.id)) throw new Error('Tenant not found');
    res.json(db.prepare('SELECT id, start, end, created_by, created_at FROM agreements WHERE tenant_id = ? ORDER BY id DESC').all(req.params.id));
  }));
  app.delete('/api/agreements/:id', anyUser, wrap((req, res) => {
    const a = db.prepare('SELECT tenant_id FROM agreements WHERE id = ?').get(req.params.id);
    if (!a || !canMake(req.user, a.tenant_id)) throw new Error('Not found');
    db.prepare('DELETE FROM agreements WHERE id = ?').run(req.params.id); res.json({ ok: true });
  }));

  app.get('/api/agreements/:id/pdf', anyUser, wrap(async (req, res) => {
    const a = db.prepare('SELECT * FROM agreements WHERE id = ?').get(req.params.id);
    if (!a || !canRead(req.user, a.tenant_id)) throw new Error('Not found');
    const d = JSON.parse(a.data);
    const buf = await agreementPdf(d);
    res.type('pdf').set('Content-Disposition', `inline; filename="Rent-Agreement-${(d.tenant_name || 'tenant').replace(/[^\w]+/g, '_')}.pdf"`).send(buf);
  }));
}

function agreementPdf(d) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 60, bottom: 60, left: 60, right: 60 }, bufferPages: true });
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  const W = 475;
  const para = (t, o = {}) => doc.font(o.bold ? 'Times-Bold' : 'Times-Roman').fontSize(o.size || 11.5).text(t, { align: o.align || 'justify', lineGap: 2.5, width: W, ...o });
  const res = d.purpose !== 'commercial';
  doc.font('Times-Roman').fontSize(9).fillColor('#666').text('(To be printed on non-judicial stamp paper / e-stamp of appropriate value)', { align: 'center' }).fillColor('#000');
  doc.moveDown(1.2);
  para(res ? 'RENT AGREEMENT' : 'RENT AGREEMENT (NON-RESIDENTIAL PREMISES)', { bold: true, size: 17, align: 'center' });
  doc.moveDown(1);
  para(`This Rent Agreement is made and executed at ${d.city || '________'} on ${fmtDate(d.date)}`);
  doc.moveDown(0.6); para('BETWEEN', { bold: true, align: 'center' }); doc.moveDown(0.4);
  para(`${d.owner_name || '________'}, ${d.owner_relation || 'S/o'} ${d.owner_father || '________'}${d.owner_age ? `, aged about ${d.owner_age} years` : ''}, residing at ${d.owner_address || '________'}${d.owner_id ? `, ID: ${d.owner_id}` : ''}${d.owner_phone ? `, Mobile: ${d.owner_phone}` : ''}, hereinafter called the "OWNER" (which expression shall include their heirs, legal representatives and assigns) of the ONE PART;`);
  doc.moveDown(0.6); para('AND', { bold: true, align: 'center' }); doc.moveDown(0.4);
  para(`${d.tenant_name || '________'}, ${d.tenant_relation || 'S/o'} ${d.tenant_father || '________'}${d.tenant_age ? `, aged about ${d.tenant_age} years` : ''}${d.tenant_occupation ? `, ${d.tenant_occupation}` : ''}, permanent resident of ${d.tenant_address || '________'}${d.tenant_id ? `, Aadhaar / ID No.: ${d.tenant_id}` : ''}${d.tenant_phone ? `, Mobile: ${d.tenant_phone}` : ''}, hereinafter called the "TENANT" (which expression shall include their heirs and legal representatives) of the OTHER PART.`);
  doc.moveDown(0.8);
  para(`WHEREAS the Owner is the lawful owner of, and is in possession of, the premises described in Schedule I below (the "premises"), and the Tenant has requested the Owner to let the premises to the Tenant for ${res ? 'residential' : 'non-residential'} use, and the Owner has agreed to do so on the following terms and conditions.`);
  doc.moveDown(0.6); para('NOW THIS AGREEMENT WITNESSES AS FOLLOWS:', { bold: true }); doc.moveDown(0.4);
  (d.clauses || buildClauses(d)).forEach((c, i) => {
    if (doc.y > 720) doc.addPage();
    doc.font('Times-Bold').fontSize(11.5).text(`${i + 1}. ${c.title}. `, { continued: true, align: 'justify', lineGap: 2.5, width: W }).font('Times-Roman').text(c.text, { align: 'justify', lineGap: 2.5, width: W });
    doc.moveDown(0.45);
  });
  doc.moveDown(0.6);
  if (doc.y > 650) doc.addPage();
  para('SCHEDULE I - DESCRIPTION OF THE PREMISES', { bold: true });
  para(`${d.unit || '________'}${d.address ? `, ${d.address}` : ''}${d.area ? `, having an area of about ${d.area} sq. ft.` : ''}${d.furnishing ? `, ${d.furnishing.toLowerCase()}` : ''}, together with the fittings and fixtures therein${d.parking ? `, and parking: ${d.parking}` : ''}.`);
  doc.moveDown(0.6);
  if (d.items?.length) {
    if (doc.y > 640) doc.addPage();
    para('SCHEDULE II - FITTINGS, FIXTURES AND FURNITURE', { bold: true }); doc.moveDown(0.2);
    const x = doc.x; let y = doc.y;
    const cols = [[x, 30, 'No.'], [x + 30, 120, 'Room'], [x + 150, 200, 'Item'], [x + 350, 45, 'Qty'], [x + 395, 80, 'Condition']];
    const rowH = 17;
    const row = (vals, bold) => { cols.forEach(([cx, w], i) => doc.font(bold ? 'Times-Bold' : 'Times-Roman').fontSize(10.5).text(String(vals[i]), cx + 3, y + 4, { width: w - 6, lineBreak: false, ellipsis: true })); doc.rect(x, y, 475, rowH).strokeColor('#999').stroke(); y += rowH; if (y > 760) { doc.addPage(); y = doc.y; } };
    row(cols.map((c) => c[2]), true);
    d.items.forEach((it, i) => row([i + 1, it.room, it.name, it.qty, it.condition]));
    doc.x = x; doc.y = y + 10;
  }
  if (doc.y > 600) doc.addPage();
  doc.moveDown(0.8);
  para('IN WITNESS WHEREOF the parties have signed this agreement on the date and at the place first written above, having read and understood its contents.');
  doc.moveDown(2.2);
  const yS = doc.y;
  doc.font('Times-Bold').fontSize(11).text('OWNER', 60, yS).text('TENANT', 340, yS);
  doc.font('Times-Roman').text(`(${d.owner_name || ''})`, 60, yS + 16).text(`(${d.tenant_name || ''})`, 340, yS + 16);
  doc.moveDown(3);
  const yW = doc.y;
  doc.font('Times-Bold').text('WITNESSES:', 60, yW);
  doc.font('Times-Roman').text(`1. ${d.witness1 || '____________________'}`, 60, yW + 40).text(d.witness1_address || 'Address: ____________________', 60, yW + 56, { width: 220 });
  doc.text(`2. ${d.witness2 || '____________________'}`, 340, yW + 40).text(d.witness2_address || 'Address: ____________________', 340, yW + 56, { width: 200 });
  // page numbers + initials line on every page
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const bm = doc.page.margins.bottom; doc.page.margins.bottom = 0; // writing in the margin must not start a new page
    doc.font('Times-Roman').fontSize(8.5).fillColor('#666').text(`Page ${i + 1} of ${range.count}          Owner's initials: ______          Tenant's initials: ______`, 60, 805, { width: 475, align: 'center', lineBreak: false });
    doc.fillColor('#000'); doc.page.margins.bottom = bm;
  }
  doc.end();
  return done;
}

module.exports = { register, buildClauses, checks, words };
