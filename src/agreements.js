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
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { DATA_DIR } = require('./db');
const { db, getSettings } = require('./db');
const HI = require('./agreement-hi');
const { unicode } = require('./pdffont'); // Hindi names, ₹ etc. print correctly in English agreements too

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
  if (d.lang === 'hi') return HI.buildClausesHi(d);
  const res = d.purpose !== 'commercial';
  const raj = d.law === 'rajasthan'; const mta = d.law === 'mta';
  const C = [];
  const add = (title, text) => { if (text) C.push({ title, text }); };
  add('Term', `This tenancy is for a period of ${d.months} (${words(d.months)}) months commencing on ${fmtDate(d.start)} and ending on ${fmtDate(d.end)}. It may be renewed for a further period only by a fresh written agreement signed by both parties, on terms then mutually agreed.${raj ? ' If the tenant continues in possession after expiry without renewal, the tenancy shall be deemed to be from month to month on the same terms for a period not exceeding six months, as provided in Section 22-C of the Rajasthan Rent Control Act, 2001, after which it shall stand expired unless renewed in writing.' : ' Holding over after expiry without a written renewal shall not create a fresh tenancy for any fixed period.'}`);
  const split = d.units_list?.length > 1 ? ` in total for all the units (${d.units_list.map((u) => `${u.label}: Rs. ${Number(u.rent).toLocaleString('en-IN')}`).join('; ')})` : '';
  add('Rent', `The Tenant shall pay a monthly rent of ${rupees(d.rent)}${split} ${d.advance ? `in advance, on or before the ${ord(d.due_day)} day of the month preceding the month for which it is due` : `on or before the ${ord(d.due_day)} day of each month`}. Rent shall be paid by ${d.pay_modes || 'by UPI, bank transfer, cheque or cash'}${d.bank ? ` to the Owner's account: ${d.bank}` : ''}${d.upi ? `${d.bank ? ' / ' : ' to '}UPI ID ${d.upi}` : ''}. The Owner shall issue a signed or electronic receipt for every payment.${raj ? ' (Section 5, Rajasthan Rent Control Act, 2001.)' : ''}`);
  if (d.hike_pct > 0) add('Revision of rent', `The rent shall be increased by ${d.hike_pct}% after every ${d.hike_months} months of the tenancy, on the rent then payable${mta ? ', with at least three months\' written notice as required in states following the Model Tenancy Act, 2021' : ''}. No other increase shall be made during the term except by mutual written agreement.${raj ? ' The parties note that under Section 7 of the Rajasthan Rent Control Act, 2001, where the Act applies, an increase above five per cent per year is void to that extent.' : ''}`);
  add('Security deposit', d.deposit > 0 ? `The Tenant has paid / shall pay an interest-free refundable security deposit of ${rupees(d.deposit)}. The deposit shall be refunded ${raj ? 'within one month' : `within ${d.refund_days} days`} of the Tenant vacating and handing over peaceful possession, after deducting only (a) unpaid rent, (b) unpaid electricity, water, maintenance and other charges, and (c) the cost of repairing damage beyond normal wear and tear, as recorded in the joint move-out inspection. The deposit shall not be adjusted against the last months' rent without the Owner's written consent.${raj ? ' (Section 22-F, Rajasthan Rent Control Act, 2001.)' : ''}` : 'No security deposit is payable under this agreement.');
  const util = [];
  if (d.elec === 'meter' && d.units_list?.length > 1) util.push(`electricity as per the separate sub-meter of each unit at ${d.elec_rate ? `Rs. ${d.elec_rate} per unit` : 'the rate charged by the electricity company'}`);
  else if (d.elec === 'meter') util.push(`electricity as per the separate sub-meter at ${d.elec_rate ? `Rs. ${d.elec_rate} per unit` : 'the rate charged by the electricity supplier'}`);
  else if (d.elec === 'own') util.push('electricity directly to the electricity supplier on the separate connection in the premises');
  else if (d.elec === 'included') util.push('no separate electricity charge, electricity being included in the rent up to fair use');
  if (d.water > 0) util.push(`water charges of ${money(d.water)} per month`);
  if (d.maintenance > 0) util.push(`common-area maintenance charges of ${money(d.maintenance)} per month`);
  add('Electricity, water and other charges', `In addition to the rent, the Tenant shall pay ${util.length ? util.join('; ') : 'the charges for all utilities consumed in the premises'}, from the date of possession till the date of vacating. Final meter readings shall be recorded at move-in and move-out. Property tax / house tax on the premises shall be paid by the Owner.`);
  if (d.late_fee) add('Late payment', `If rent or charges are not paid by the due date, a late fee of ${d.late_fee} shall be payable. Non-payment of rent for two consecutive months shall be a breach entitling the Owner to terminate this agreement by notice and recover the premises in accordance with law.`);
  add('Use of premises', res
    ? `The premises shall be used only for residential purposes by the Tenant${d.members > 1 ? ` and family members (not more than ${d.members} persons)` : d.family ? ' and family members' : ''}${d.family ? `, namely ${d.family}` : ''}. No other person shall be permitted to stay for more than ${d.guest_days || 15} days without the Owner's written consent. The premises shall not be used for any commercial, illegal or immoral purpose${raj ? ', and use of residential premises for commercial purposes is a ground for eviction under Section 9(g) of the Rajasthan Rent Control Act, 2001' : ''}.`
    : `The premises shall be used only for the business of ${d.business || '________'} by the Tenant, who shall obtain at their own cost all trade licences, GST registration and permissions required for that business and comply with all laws, fire-safety and municipal rules. The premises shall not be used for any illegal or hazardous activity or for residence.`);
  gstEn(d).forEach((c) => add(c.title, c.text));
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
/** GST: the tenant may use the address for GST registration; all GST liability stays with the tenant, never the owner or the property. */
function gstEn(d) {
  if (d.gst !== 'tenant') return [];
  const ownerReg = d.owner_gst === 'yes';
  return [{ title: 'GST registration, taxes and no liability of the Owner', text: [
    `(a) The Owner permits the Tenant to show the premises as the place of business in the Tenant's registration under the Goods and Services Tax laws${d.business ? `, for the Tenant's business of ${d.business}` : ''}, only for the period of this tenancy. This agreement and any consent letter given with it are only proof of address; they create no right, title or interest in the premises in favour of the Tenant, and do not make the Owner a partner, guarantor, agent or person liable for the Tenant's business.`,
    `(b) The Tenant alone shall be responsible for GST registration, returns, payment of tax, interest, late fees and penalties, and for any notice, inquiry, audit, inspection, search, demand or recovery under the Central, State or Integrated GST Acts relating to the Tenant's business. The Owner and the property shall not be liable for any of these.`,
    `(c) The rent is exclusive of GST. ${ownerReg ? 'The Owner is registered under GST; GST applicable on the rent shall be charged on the Owner\'s tax invoice in addition to the rent and paid by the Tenant with the rent.' : 'The Owner is not registered under GST. If the Tenant is registered, the Tenant shall itself pay any GST payable on the rent under reverse charge (Notification No. 13/2017-Central Tax (Rate), entry 5AB, as amended) and shall not deduct it from the rent.'}`,
    `(d) The Tenant shall not create or allow any charge, attachment or lien on the premises or on the Owner's belongings. The goods, stock, accounts and records in the premises belong to the Tenant alone. If any notice, demand, attachment, sealing or proceeding relating to the Tenant's business is made against the premises or the Owner, the Tenant shall get it cleared at their own cost within 15 days and shall fully indemnify the Owner against all loss, costs and legal fees. The Owner may deduct such amounts from the security deposit or recover them as arrears of rent.`,
    `(e) The Tenant shall give the Owner a copy of the GST registration certificate (GSTIN) within 30 days of getting it, and shall inform the Owner within 7 days of any GST notice received at the premises.`,
    `(f) Within 30 days of vacating or termination, the Tenant shall get the GST registration cancelled or the premises removed from it as a place of business, and give the Owner proof of this. Until such proof is given, the Owner may withhold the security deposit. The Owner's consent stands withdrawn on termination, and the Tenant agrees that the Owner may inform the GST department in writing that the Tenant no longer occupies the premises.`,
  ].join('\n') }];
}
/** True when most clause headings are in the other language (e.g. English clauses in a Hindi agreement). */
function wrongLanguage(clauses, lang) {
  if (!clauses?.length) return false;
  const hindi = clauses.filter((c) => /[\u0900-\u097F]/.test(c.title)).length;
  return lang === 'hi' ? hindi < clauses.length / 2 : hindi > clauses.length / 2;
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
  if (d.gst === 'tenant') {
    out.push({ level: 'info', text: 'GST clause: it makes the tenant alone responsible for GST and lets you recover any loss from the tenant and the deposit. It binds the tenant only; it cannot stop the GST department from acting under the law. When the tenant leaves, check their GSTIN on gst.gov.in and, if the address is still shown, write to the GST office that they have left.' });
    if (d.owner_gst !== 'yes') out.push({ level: 'info', text: 'Since 10 Oct 2024, a GST-registered tenant (normal scheme) renting non-residential premises from an unregistered owner pays 18% GST on the rent under reverse charge; composition-scheme tenants are excluded from 16 Jan 2025. You do not collect it.' });
    if (res) out.push({ level: 'warn', text: 'GST registration at a residential unit: check that local rules allow business use there. Rent for a residence taken by a GST-registered business can attract GST under reverse charge.' });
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

  /** Other current tenancies (units) of the same person; only units with the same unit owner can share an agreement. */
  function groupOptions(t, unit) {
    if (!t.group_id) return [];
    return db.prepare('SELECT t.id, t.unit_id, t.rent, u.landlord_id FROM tenants t LEFT JOIN units u ON u.id = t.unit_id WHERE t.group_id = ? AND t.active = 1 ORDER BY t.id').all(t.group_id)
      .map((g) => ({ tenant_id: g.id, label: unitLabel(g.unit_id), rent: g.rent, same_owner: (g.landlord_id || null) === (unit?.landlord_id || null) }));
  }
  /** Which of the person's units go into this agreement: from the form (inc_<id> ticks), else all with the same owner. */
  function includeFrom(b, tenantId) {
    const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
    if (!t?.group_id) return [Number(tenantId)];
    const unit = t.unit_id ? db.prepare('SELECT landlord_id FROM units WHERE id = ?').get(t.unit_id) : null;
    const opts = groupOptions(t, unit).filter((o) => o.same_owner);
    let ids;
    if (b && Object.keys(b).some((k) => k.startsWith('inc_'))) ids = opts.filter((o) => b['inc_' + o.tenant_id] === true || b['inc_' + o.tenant_id] === 'true' || o.tenant_id === Number(tenantId)).map((o) => o.tenant_id);
    else if (Array.isArray(b?.tenancies) && b.tenancies.length) ids = opts.filter((o) => b.tenancies.map(Number).includes(o.tenant_id) || o.tenant_id === Number(tenantId)).map((o) => o.tenant_id);
    else ids = opts.map((o) => o.tenant_id);
    return ids.length ? ids : [Number(tenantId)];
  }
  /** Pre-filled details for a new agreement. */
  function draft(tenantId, include) {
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
    let items = unit ? db.prepare('SELECT room, name, qty, condition FROM unit_items WHERE unit_id = ? ORDER BY room, name').all(unit.id) : [];
    // several units of the same person in one agreement
    const incl = (include && include.length ? include : [t.id]).map(Number);
    const units = incl.map((id) => {
      const x = db.prepare('SELECT * FROM tenants WHERE id = ?').get(id);
      const u = x?.unit_id ? db.prepare('SELECT u.*, p.name AS pname, p.address AS paddress FROM units u JOIN properties p ON p.id = u.property_id WHERE u.id = ?').get(x.unit_id) : null;
      return { tenant_id: id, label: u ? `${u.name}${u.floor ? ', ' + u.floor + ' floor' : ''}, ${u.pname}` : '', address: u?.paddress || '', area: Number(u?.size_sqft) || 0, furnishing: u?.furnishing || '',
        rent: x?.rent || 0, deposit: x?.deposit || 0, water: x?.water_charge || 0, maintenance: x?.maintenance_charge || 0, metered: !!x?.elec_metered, unit_id: u?.id, uname: u?.name || '' };
    });
    const multi = units.length > 1;
    if (multi) items = units.flatMap((u) => (u.unit_id ? db.prepare('SELECT room, name, qty, condition FROM unit_items WHERE unit_id = ? ORDER BY room, name').all(u.unit_id).map((i) => ({ ...i, room: `${u.uname}: ${i.room}` })) : []));
    const sum = (k) => units.reduce((a, u) => a + (Number(u[k]) || 0), 0);
    const lateFee = s.late_fee_type === 'none' ? '' : s.late_fee_type === 'flat' ? `Rs. ${s.late_fee_amount} once` : s.late_fee_type === 'percent' ? `${s.late_fee_amount}% of the monthly rent` : `Rs. ${s.late_fee_amount} per day of delay${Number(s.late_fee_cap) ? `, up to Rs. ${s.late_fee_cap}` : ''}`;
    const lateFeeHi = s.late_fee_type === 'none' ? '' : s.late_fee_type === 'flat' ? `एक बार रु. ${s.late_fee_amount}` : s.late_fee_type === 'percent' ? `मासिक किराये का ${s.late_fee_amount}%` : `देरी के प्रत्येक दिन के लिए रु. ${s.late_fee_amount}${Number(s.late_fee_cap) ? `, अधिकतम रु. ${s.late_fee_cap}` : ''}`;
    return {
      purpose: unit && /shop|office|godown|hall/i.test(`${unit.kind} ${unit.name}`) ? 'commercial' : 'residential',
      law: s.agreement_law || 'rajasthan', city: s.agreement_city || '', date: today(),
      owner_name: l?.name || s.owner_name || '', owner_relation: 'S/o', owner_father: '', owner_age: '', owner_address: l?.address || '', owner_id: '', owner_phone: l?.phone || s.owner_phone || '',
      owner_is_landlord: true,
      tenant_name: t.name, tenant_relation: t.gender === 'Female' ? 'D/o' : 'S/o', tenant_father: t.father_name || '', tenant_age: age, tenant_address: t.perm_address || '', tenant_id: aadhaar, tenant_phone: t.phone,
      tenant_occupation: t.occupation || '', members: t.members || 1, family: (t.family || '').split('\n').map((x) => x.trim()).filter(Boolean).join(', '),
      unit_parts: unit?.combined ? db.prepare('SELECT name, size_sqft FROM units WHERE merged_into = ? ORDER BY name').all(unit.id).map((x) => `${x.name}${x.size_sqft ? ` (${x.size_sqft} sq ft)` : ''}`) : [],
      unit: multi ? units.map((u) => u.label).join(' and ') : unit ? `${unit.name}${unit.floor ? ', ' + unit.floor + ' floor' : ''}, ${unit.pname}` : '', address: unit?.paddress || '',
      area: multi ? (units.every((u) => u.area) ? sum('area') : '') : unit?.size_sqft || '', furnishing: unit?.furnishing || '',
      tenancies: units.map((u) => u.tenant_id), units_key: units.map((u) => u.tenant_id).join(','), units_list: multi ? units.map(({ unit_id, uname, ...u }) => u) : [],
      group_options: groupOptions(t, unit),
      start, months, end: addMonths(start, months),
      rent: multi ? sum('rent') : t.rent, advance: s.rent_in_advance !== '0', due_day: t.due_day || Number(s.default_due_day) || 5,
      hike_pct: t.hike_pct || 0, hike_months: t.hike_months || 12, deposit: multi ? sum('deposit') : t.deposit || 0, refund_days: 30,
      elec: (multi ? units.some((u) => u.metered) : t.elec_metered) ? 'meter' : 'own', elec_rate: t.elec_rate ?? Number(s.elec_rate || 0), water: multi ? sum('water') : t.water_charge || 0, maintenance: multi ? sum('maintenance') : t.maintenance_charge || 0, late_fee: lateFee,
      upi: pay.upi_id || '', bank: '', pay_modes: 'UPI, bank transfer, cheque or cash',
      notice_days: 30, lockin: 0, guest_days: 15, pets: 'ask', parking: '', business: '',
      lang: 'en', gst: unit && /shop|office|godown|hall/i.test(`${unit.kind} ${unit.name}`) ? 'tenant' : 'none', owner_gst: 'no', gst_consent: true, late_fee_en: lateFee, late_fee_hi: lateFeeHi,
      stamp: '', costs_by: 'equal', witness1: '', witness1_address: '', witness2: '', witness2_address: '', extra: '', items,
    };
  }
  function normalise(b, base) {
    const d = { ...base, ...b };
    if (b.units_key !== base.units_key) for (const k of ['unit', 'area', 'rent', 'deposit', 'water', 'maintenance', 'elec', 'items']) d[k] = base[k]; // units added/removed
    for (const k of ['tenancies', 'units_key', 'units_list', 'group_options']) d[k] = base[k];
    for (const k of Object.keys(d)) if (k.startsWith('inc_')) delete d[k];
    for (const k of ['rent', 'deposit', 'hike_pct', 'hike_months', 'water', 'maintenance', 'notice_days', 'lockin', 'members', 'guest_days', 'refund_days', 'elec_rate', 'due_day', 'months'])
      d[k] = num(d[k], base[k]);
    d.months = Math.max(1, Math.min(120, d.months || 11));
    d.start = /^\d{4}-\d{2}-\d{2}$/.test(d.start) ? d.start : base.start;
    d.end = addMonths(d.start, d.months);
    d.advance = d.advance === true || d.advance === 'true' || d.advance === '1';
    d.owner_is_landlord = true;
    d.lang = d.lang === 'hi' ? 'hi' : 'en';
    d.gst = d.gst === 'tenant' ? 'tenant' : 'none';
    d.owner_gst = d.owner_gst === 'yes' ? 'yes' : 'no';
    d.gst_consent = d.gst_consent === true || d.gst_consent === 'true' || d.gst_consent === '1';
    // late fee wording follows the language unless it was typed by hand
    if (d.lang === 'hi' && d.late_fee === base.late_fee_en) d.late_fee = base.late_fee_hi;
    if (d.lang === 'en' && d.late_fee === base.late_fee_hi) d.late_fee = base.late_fee_en;
    d.late_fee_hi = d.late_fee;
    const PM_EN = 'UPI, bank transfer, cheque or cash', PM_HI = 'UPI, बैंक ट्रांसफ़र, चेक या नकद';
    if (d.lang === 'hi' && d.pay_modes === PM_EN) d.pay_modes = PM_HI;
    if (d.lang === 'en' && d.pay_modes === PM_HI) d.pay_modes = PM_EN;
    return d;
  }

  app.get('/api/tenants/:id/agreement-draft', anyUser, wrap((req, res) => {
    if (!canMake(req.user, req.params.id)) throw new Error('Tenant not found');
    const d = draft(Number(req.params.id), includeFrom(null, req.params.id));
    res.json({ data: d, clauses: buildClauses(d), checks: checks(d) });
  }));
  /** Re-build clauses and checks after the form changed (clauses not yet edited by hand). */
  app.post('/api/tenants/:id/agreement-preview', anyUser, wrap((req, res) => {
    if (!canMake(req.user, req.params.id)) throw new Error('Tenant not found');
    const d = normalise(req.body.data || {}, draft(Number(req.params.id), includeFrom(req.body.data, req.params.id)));
    res.json({ data: d, clauses: buildClauses(d), checks: checks(d) });
  }));
  /** Tenancies (units) an agreement covers. */
  const idsOf = (a) => [...new Set([a.tenant_id, ...String(a.tenant_ids || '').split(',').map(Number).filter(Boolean)])];
  const cleanClauses = (list, d) => {
    const c = Array.isArray(list) && list.length ? list.map((x) => ({ title: str(x.title).slice(0, 120), text: str(x.text).slice(0, 6000) })).filter((x) => x.text) : [];
    return c.length && !wrongLanguage(c, d.lang) ? c : buildClauses(d); // never save a half-English, half-Hindi agreement
  };
  const getAgr = (req, need) => {
    const a = db.prepare('SELECT * FROM agreements WHERE id = ?').get(req.params.id);
    const ok = a && idsOf(a).some((id) => (need === 'make' ? canMake(req.user, id) : canRead(req.user, id)));
    if (!ok || (req.user.role === 'tenant' && a.status !== 'final')) throw new Error('Agreement not found');
    return a;
  };
  const finalise = (a, d) => {
    db.prepare("UPDATE agreements SET status = 'final', finalised_at = datetime('now','localtime') WHERE id = ?").run(a.id);
    if (d.update_tenant) for (const id of idsOf(a)) db.prepare('UPDATE tenants SET agreement_start = ?, agreement_end = ? WHERE id = ?').run(d.start, d.end, id);
  };

  /** Save a new agreement. It stays a draft (editable) until finalised. */
  app.post('/api/tenants/:id/agreements', anyUser, wrap((req, res) => {
    const tid = Number(req.params.id);
    if (!canMake(req.user, tid)) throw new Error('Tenant not found');
    const d = normalise(req.body.data || {}, draft(tid, includeFrom(req.body.data, tid)));
    d.update_tenant = !!req.body.update_tenant;
    const clauses = cleanClauses(req.body.clauses, d);
    const id = db.prepare("INSERT INTO agreements (tenant_id, data, start, end, created_by, status, tenant_ids) VALUES (?,?,?,?,?, 'draft', ?)")
      .run(tid, JSON.stringify({ ...d, clauses }), d.start, d.end, req.user.role === 'owner' ? 'Owner' : req.user.name, d.tenancies.join(',')).lastInsertRowid;
    if (req.body.finalise) finalise({ id, tenant_id: tid, tenant_ids: d.tenancies.join(',') }, d);
    res.json({ id, status: req.body.finalise ? 'final' : 'draft' });
  }));
  /** Open a saved agreement for editing (form details + its clauses as they were saved). */
  app.get('/api/agreements/:id', anyUser, wrap((req, res) => {
    const a = getAgr(req, 'make');
    if (a.source === 'upload') throw new Error('This agreement was uploaded as a file; it can\'t be edited here');
    const { clauses, ...d } = JSON.parse(a.data);
    const base = draft(a.tenant_id, includeFrom({ tenancies: d.tenancies }, a.tenant_id));
    d.group_options = base.group_options;
    const generated = buildClauses(normalise(d, base));
    res.json({ id: a.id, tenant_id: a.tenant_id, status: a.status, generated, created_by: a.created_by, created_at: a.created_at, updated_at: a.updated_at, finalised_at: a.finalised_at,
      data: d, clauses: clauses && !wrongLanguage(clauses, d.lang) ? clauses : generated, checks: checks(d) });
  }));
  /** Change a draft. A final agreement is locked: make a new one instead. */
  app.put('/api/agreements/:id', anyUser, wrap((req, res) => {
    const a = getAgr(req, 'make');
    if (a.status !== 'draft') throw new Error('This agreement is final and can no longer be changed. Make a new one instead.');
    const d = normalise(req.body.data || {}, draft(a.tenant_id, includeFrom(req.body.data, a.tenant_id)));
    d.update_tenant = !!req.body.update_tenant;
    const clauses = cleanClauses(req.body.clauses, d);
    db.prepare("UPDATE agreements SET data = ?, start = ?, end = ?, tenant_ids = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(JSON.stringify({ ...d, clauses }), d.start, d.end, d.tenancies.join(','), a.id);
    if (req.body.finalise) finalise({ ...a, tenant_ids: d.tenancies.join(',') }, d);
    res.json({ id: a.id, status: req.body.finalise ? 'final' : 'draft' });
  }));
  app.post('/api/agreements/:id/finalise', anyUser, wrap((req, res) => {
    const a = getAgr(req, 'make');
    if (a.status !== 'draft' || a.source === 'upload') throw new Error('Already final');
    finalise(a, JSON.parse(a.data));
    res.json({ ok: true });
  }));
  /** A final agreement can be copied into a new draft (e.g. for renewal or to correct it). */
  app.post('/api/agreements/:id/copy', anyUser, wrap((req, res) => {
    const a = getAgr(req, 'make');
    if (a.source === 'upload') throw new Error('An uploaded agreement can\'t be copied; make a new one');
    const id = db.prepare("INSERT INTO agreements (tenant_id, data, start, end, created_by, status, tenant_ids) VALUES (?,?,?,?,?, 'draft', ?)")
      .run(a.tenant_id, a.data, a.start, a.end, req.user.role === 'owner' ? 'Owner' : req.user.name, a.tenant_ids || '').lastInsertRowid;
    res.json({ id });
  }));
  /** Upload an agreement made outside Kiraya: one PDF, or photos of its pages (made into one PDF). */
  app.post('/api/tenants/:id/agreements/upload', anyUser, wrap(async (req, res) => {
    const tid = Number(req.params.id);
    if (!canMake(req.user, tid)) throw new Error('Tenant not found');
    const b = req.body;
    const files = (Array.isArray(b.files) ? b.files : []).filter(Boolean);
    if (!files.length) throw new Error('Choose the agreement PDF or photos of its pages');
    if (files.length > 40) throw new Error('At most 40 pages');
    const parsed = files.map((f) => {
      const m = /^data:(image\/(jpeg|png|webp)|application\/pdf);base64,(.+)$/.exec(f);
      if (!m) throw new Error('Only a PDF or photos (JPG / PNG) can be uploaded');
      return { pdf: m[1] === 'application/pdf', type: m[2], buf: Buffer.from(m[3], 'base64') };
    });
    let out;
    if (parsed.length === 1 && parsed[0].pdf) out = parsed[0].buf;
    else {
      if (parsed.some((x) => x.pdf)) throw new Error('Upload either one PDF, or photos of the pages — not both');
      if (parsed.some((x) => x.type === 'webp')) throw new Error('Please use JPG or PNG photos');
      out = await imagesToPdf(parsed.map((x) => x.buf));
    }
    if (out.length > 25 * 1024 * 1024) throw new Error('File is too big (max 25 MB)');
    const name = `agr-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.pdf`;
    fs.writeFileSync(path.join(DATA_DIR, 'uploads', name), out);
    const start = /^\d{4}-\d{2}-\d{2}$/.test(b.start) ? b.start : null;
    const end = /^\d{4}-\d{2}-\d{2}$/.test(b.end) ? b.end : null;
    const share = b.share === true || b.share === 'true';
    const covers = includeFrom(b.tenancies ? { tenancies: b.tenancies } : null, tid); // all the person's units with the same owner, unless chosen
    const id = db.prepare("INSERT INTO agreements (tenant_id, data, start, end, created_by, status, source, file, note, finalised_at, tenant_ids) VALUES (?, '{}', ?, ?, ?, ?, 'upload', ?, ?, datetime('now','localtime'), ?)")
      .run(tid, start, end, req.user.role === 'owner' ? 'Owner' : req.user.name, share ? 'final' : 'private', name, str(b.note).slice(0, 300), covers.join(',')).lastInsertRowid;
    if (b.update_tenant && start && end) for (const x of covers) db.prepare('UPDATE tenants SET agreement_start = ?, agreement_end = ? WHERE id = ?').run(start, end, x);
    res.json({ id });
  }));
  /** Show / hide an uploaded agreement for the tenant. */
  app.post('/api/agreements/:id/share', anyUser, wrap((req, res) => {
    const a = getAgr(req, 'make');
    if (a.source !== 'upload') throw new Error('Only uploaded agreements can be hidden');
    db.prepare('UPDATE agreements SET status = ? WHERE id = ?').run(req.body.share ? 'final' : 'private', a.id);
    res.json({ ok: true });
  }));
  app.get('/api/tenants/:id/agreements', anyUser, wrap((req, res) => {
    if (!canRead(req.user, req.params.id)) throw new Error('Tenant not found');
    const tenant = req.user.role === 'tenant';
    res.json(db.prepare(`SELECT id, start, end, created_by, created_at, status, finalised_at, updated_at, source, note, tenant_ids FROM agreements WHERE (tenant_id = ? OR ',' || tenant_ids || ',' LIKE ?) ${tenant ? "AND status = 'final'" : ''} ORDER BY id DESC`).all(req.params.id, `%,${Number(req.params.id)},%`)
      .map((a) => ({ ...a, units: (a.tenant_ids || '').split(',').filter(Boolean).length > 1 ? (a.tenant_ids.split(',').map((id) => unitLabel(db.prepare('SELECT unit_id FROM tenants WHERE id = ?').get(id)?.unit_id)).filter(Boolean)) : [] })));
  }));
  app.delete('/api/agreements/:id', anyUser, wrap((req, res) => {
    const a = db.prepare('SELECT tenant_id FROM agreements WHERE id = ?').get(req.params.id);
    if (!a || !canMake(req.user, a.tenant_id)) throw new Error('Not found');
    const f = db.prepare('SELECT file FROM agreements WHERE id = ?').get(req.params.id)?.file;
    if (f) fs.rm(path.join(DATA_DIR, 'uploads', path.basename(f)), () => {});
    db.prepare('DELETE FROM agreements WHERE id = ?').run(req.params.id); res.json({ ok: true });
  }));

  app.get('/api/agreements/:id/pdf', anyUser, wrap(async (req, res) => {
    const a = getAgr(req, 'read');
    if (a.source === 'upload') {
      const name = `Rent-Agreement-${a.start || a.id}.pdf`;
      return res.type('pdf').set('Content-Disposition', `inline; filename="${name}"`).sendFile(path.join(DATA_DIR, 'uploads', path.basename(a.file)), (e) => e && !res.headersSent && res.status(404).end());
    }
    const d = JSON.parse(a.data);
    const buf = await agreementPdf(d, a.status === 'draft');
    res.type('pdf').set('Content-Disposition', `inline; filename="Rent-Agreement-${(d.tenant_name || 'tenant').replace(/[^\w]+/g, '_')}.pdf"`).send(buf);
  }));
  /** Uploaded agreement files are only opened through /api/agreements/:id/pdf. */
  return (user, file) => (/^agr-/.test(file) ? false : null);
}

const EN = {
  stampNote: '(To be printed on non-judicial stamp paper / e-stamp of appropriate value)',
  title: (res) => (res ? 'RENT AGREEMENT' : 'RENT AGREEMENT (NON-RESIDENTIAL PREMISES)'),
  made: (d) => `This Rent Agreement is made and executed at ${d.city || '________'} on ${fmtDate(d.date)}`,
  between: 'BETWEEN', and: 'AND',
  owner: (d) => `${d.owner_name || '________'}, ${d.owner_relation || 'S/o'} ${d.owner_father || '________'}${d.owner_age ? `, aged about ${d.owner_age} years` : ''}, residing at ${d.owner_address || '________'}${d.owner_id ? `, ID: ${d.owner_id}` : ''}${d.owner_phone ? `, Mobile: ${d.owner_phone}` : ''}, hereinafter called the "OWNER" (which expression shall include their heirs, legal representatives and assigns) of the ONE PART;`,
  tenant: (d) => `${d.tenant_name || '________'}, ${d.tenant_relation || 'S/o'} ${d.tenant_father || '________'}${d.tenant_age ? `, aged about ${d.tenant_age} years` : ''}${d.tenant_occupation ? `, ${d.tenant_occupation}` : ''}, permanent resident of ${d.tenant_address || '________'}${d.tenant_id ? `, Aadhaar / ID No.: ${d.tenant_id}` : ''}${d.tenant_phone ? `, Mobile: ${d.tenant_phone}` : ''}, hereinafter called the "TENANT" (which expression shall include their heirs and legal representatives) of the OTHER PART.`,
  whereas: (res) => `WHEREAS the Owner is the lawful owner of, and is in possession of, the premises described in Schedule I below (the "premises"), and the Tenant has requested the Owner to let the premises to the Tenant for ${res ? 'residential' : 'non-residential'} use, and the Owner has agreed to do so on the following terms and conditions.`,
  now: 'NOW THIS AGREEMENT WITNESSES AS FOLLOWS:',
  sch1: 'SCHEDULE I - DESCRIPTION OF THE PREMISES',
  sch1text: (d) => (d.unit_parts?.length ? `${d.unit || '________'}, being the following units joined together and let as one: ${d.unit_parts.join(', ')}${d.address ? `, at ${d.address}` : ''}${d.area ? `, total area about ${d.area} sq. ft.` : ''}, together with the fittings and fixtures therein${d.parking ? `, and parking: ${d.parking}` : ''}.` : '') || (d.units_list?.length > 1 ? `The following ${d.units_list.length} units, let together under this agreement: ${d.units_list.map((u, i) => `(${i + 1}) ${u.label}${u.address ? `, ${u.address}` : ''}${u.area ? `, about ${u.area} sq. ft.` : ''}, monthly rent Rs. ${Number(u.rent).toLocaleString('en-IN')}`).join('; ')}; each together with the fittings and fixtures therein${d.parking ? `, and parking: ${d.parking}` : ''}.` : `${d.unit || '________'}${d.address ? `, ${d.address}` : ''}${d.area ? `, having an area of about ${d.area} sq. ft.` : ''}${d.furnishing ? `, ${d.furnishing.toLowerCase()}` : ''}, together with the fittings and fixtures therein${d.parking ? `, and parking: ${d.parking}` : ''}.`),
  sch2: 'SCHEDULE II - FITTINGS, FIXTURES AND FURNITURE', cols: ['No.', 'Room', 'Item', 'Qty', 'Condition'],
  witness: 'IN WITNESS WHEREOF the parties have signed this agreement on the date and at the place first written above, having read and understood its contents.',
  ownerSig: 'OWNER', tenantSig: 'TENANT', witnesses: 'WITNESSES:', addr: 'Address: ____________________',
  footer: (i, n) => `Page ${i} of ${n}          Owner's initials: ______          Tenant's initials: ______`,
  cond: {},
};

/** Owner's consent letter for the tenant's GST registration, limited to address proof. */
function consentText(d, hi) {
  const addr = `${d.unit || '________'}${d.address ? `, ${d.address}` : ''}`;
  if (hi) return {
    title: 'GST पंजीयन हेतु सहमति पत्र (अनापत्ति प्रमाणपत्र)',
    to: 'सेवा में,\nसंबंधित अधिकारी,\nवस्तु एवं सेवा कर विभाग',
    body: [
      `मैं, ${d.owner_name || '________'}, ${HI.relHi(d.owner_relation)} ${d.owner_father || '________'}, निवासी ${d.owner_address || '________'}, परिसर ${addr} का स्वामी हूँ।`,
      `मैंने यह परिसर ${d.tenant_name || '________'}${d.business ? ` (व्यवसाय: ${d.business})` : ''} को दिनांक ${HI.fmtDateHi(d.date)} के किरायानामे द्वारा ${HI.fmtDateHi(d.start)} से ${HI.fmtDateHi(d.end)} तक किराये पर दिया है। मुझे किरायेदार द्वारा उक्त परिसर को GST पंजीयन में व्यवसाय के मुख्य स्थान के रूप में दर्शाने पर कोई आपत्ति नहीं है।`,
      'यह सहमति केवल पते के प्रमाण हेतु तथा केवल किरायेदारी की अवधि तक मान्य है, और किरायेदारी समाप्त होने पर स्वतः वापस मानी जाएगी। मैं किरायेदार के व्यवसाय में साझेदार, निदेशक, गारंटर या एजेंट नहीं हूँ। किरायेदार के किसी भी कर, ब्याज, जुर्माने, माँग या कार्यवाही के लिए मैं या मेरी संपत्ति उत्तरदायी नहीं हैं।',
      'संलग्न: स्वामित्व प्रमाण (संपत्ति कर रसीद / बिजली बिल / रजिस्ट्री की प्रति), मकान मालिक का पहचान पत्र, किरायानामे की प्रति।',
    ],
    place: `स्थान: ${d.city || '________'}`, date: `दिनांक: ${HI.fmtDateHi(d.date)}`, sign: 'हस्ताक्षर (मकान मालिक)', name: `नाम: ${d.owner_name || ''}`,
  };
  return {
    title: 'CONSENT LETTER / NO OBJECTION CERTIFICATE FOR GST REGISTRATION',
    to: 'To,\nThe Proper Officer,\nGoods and Services Tax Department',
    body: [
      `I, ${d.owner_name || '________'}, ${d.owner_relation || 'S/o'} ${d.owner_father || '________'}, residing at ${d.owner_address || '________'}, am the owner of the premises at ${addr}.`,
      `I have let these premises to ${d.tenant_name || '________'}${d.business ? ` (business: ${d.business})` : ''} under a rent agreement dated ${fmtDate(d.date)} for the period ${fmtDate(d.start)} to ${fmtDate(d.end)}. I have no objection to the tenant showing these premises as the principal place of business in their GST registration.`,
      'This consent is given only as proof of address and only for the period of the tenancy, and stands withdrawn when the tenancy ends. I am not a partner, director, guarantor or agent of the tenant\'s business. Neither I nor my property shall be liable for any tax, interest, penalty, demand or proceeding against the tenant.',
      'Enclosed: proof of ownership (property tax receipt / electricity bill / sale deed copy), owner\'s identity proof, copy of the rent agreement.',
    ],
    place: `Place: ${d.city || '________'}`, date: `Date: ${fmtDate(d.date)}`, sign: 'Signature (Owner)', name: `Name: ${d.owner_name || ''}`,
  };
}

/** Photos of agreement pages -> one PDF, each photo fitted to an A4 page. */
function imagesToPdf(bufs) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false });
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  for (const b of bufs) {
    doc.addPage({ size: 'A4', margin: 0 });
    try { doc.image(b, 12, 12, { fit: [571, 818], align: 'center', valign: 'center' }); } catch { throw new Error('One of the photos could not be read'); }
  }
  doc.end();
  return done;
}

function agreementPdf(d, isDraft = false) {
  const hi = d.lang === 'hi';
  const T = hi ? HI.PDF_HI : EN;
  const doc = unicode(new PDFDocument({ size: 'A4', margins: { top: 60, bottom: 60, left: 60, right: 60 }, bufferPages: true }));
  const fs = 10.5;
  const lg = hi ? 3.5 : 2.2;
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  const W = 475;
  const para = (t, o = {}) => doc.font(o.bold ? 'B' : 'R').fontSize(o.size || fs).text(t, { align: o.align || 'justify', lineGap: lg, width: W, ...o });
  const res = d.purpose !== 'commercial';
  doc.font('R').fontSize(9).fillColor('#666').text(T.stampNote, { align: 'center' }).fillColor('#000');
  doc.moveDown(1.2);
  para(T.title(res), { bold: true, size: 17, align: 'center' });
  doc.moveDown(1);
  para(T.made(d));
  doc.moveDown(0.6); para(T.between, { bold: true, align: 'center' }); doc.moveDown(0.4);
  para(T.owner(d));
  doc.moveDown(0.6); para(T.and, { bold: true, align: 'center' }); doc.moveDown(0.4);
  para(T.tenant(d));
  doc.moveDown(0.8);
  para(T.whereas(res));
  doc.moveDown(0.6); para(T.now, { bold: true }); doc.moveDown(0.4);
  (d.clauses && !wrongLanguage(d.clauses, d.lang) ? d.clauses : buildClauses(d)).forEach((c, i) => {
    if (doc.y > 720) doc.addPage();
    doc.font('B').fontSize(fs).text(`${i + 1}. ${c.title}${hi ? '। ' : '. '}`, { continued: true, align: 'justify', lineGap: lg, width: W }).font('R').text(c.text, { align: 'justify', lineGap: lg, width: W });
    doc.moveDown(0.45);
  });
  doc.moveDown(0.6);
  if (doc.y > 650) doc.addPage();
  para(T.sch1, { bold: true });
  para(T.sch1text(d));
  doc.moveDown(0.6);
  if (d.items?.length) {
    if (doc.y > 640) doc.addPage();
    para(T.sch2, { bold: true }); doc.moveDown(0.2);
    const x = doc.x; let y = doc.y;
    const cols = [[x, 30], [x + 30, 120], [x + 150, 200], [x + 350, 45], [x + 395, 80]].map((c, i) => [...c, T.cols[i]]);
    const rowH = 20;
    const row = (vals, bold) => { cols.forEach(([cx, w], i) => doc.font(bold ? 'B' : 'R').fontSize(9.5).text(String(vals[i]), cx + 3, y + 4, { width: w - 6, lineBreak: false, ellipsis: true })); doc.rect(x, y, 475, rowH).strokeColor('#999').stroke(); y += rowH; if (y > 760) { doc.addPage(); y = doc.y; } };
    row(cols.map((c) => c[2]), true);
    d.items.forEach((it, i) => row([i + 1, it.room, it.name, it.qty, T.cond[it.condition] || it.condition]));
    doc.x = x; doc.y = y + 10;
  }
  if (doc.y > 600) doc.addPage();
  doc.moveDown(0.8);
  para(T.witness);
  doc.moveDown(2.2);
  const yS = doc.y;
  doc.font('B').fontSize(11).text(T.ownerSig, 60, yS).text(T.tenantSig, 340, yS);
  doc.font('R').text(`(${d.owner_name || ''})`, 60, yS + 16).text(`(${d.tenant_name || ''})`, 340, yS + 16);
  doc.moveDown(3);
  const yW = doc.y;
  doc.font('B').text(T.witnesses, 60, yW);
  doc.font('R').text(`1. ${d.witness1 || '____________________'}`, 60, yW + 40).text(d.witness1_address || T.addr, 60, yW + 56, { width: 220 });
  doc.text(`2. ${d.witness2 || '____________________'}`, 340, yW + 40).text(d.witness2_address || T.addr, 340, yW + 56, { width: 200 });
  const agreementPages = doc.bufferedPageRange().count;
  // GST consent letter as a separate page (owner signs it; the tenant uploads it on the GST portal)
  if (d.gst === 'tenant' && d.gst_consent !== false) {
    const L = consentText(d, hi);
    doc.addPage();
    doc.x = 60; doc.y = 70;
    para(L.title, { bold: true, size: 14, align: 'center' });
    doc.moveDown(1.5);
    para(L.to, { align: 'left' });
    doc.moveDown(1);
    L.body.forEach((b) => { para(b); doc.moveDown(0.7); });
    doc.moveDown(1.5);
    const y0 = doc.y;
    doc.font('R').fontSize(fs).text(L.place, 60, y0).text(L.date, 60, y0 + 20);
    doc.text(L.sign, 340, y0 + 40).text(L.name, 340, y0 + 60);
  }
  // DRAFT mark on every page until it is finalised
  if (isDraft) {
    const all = doc.bufferedPageRange().count;
    for (let i = 0; i < all; i++) {
      doc.switchToPage(i);
      const bm = doc.page.margins.bottom; doc.page.margins.bottom = 0;
      const mark = hi ? 'मसौदा  DRAFT' : 'DRAFT';
      doc.save().translate(297, 421).rotate(-45).font('B').fontSize(hi ? 64 : 96).fillColor('#c0392b').fillOpacity(0.2);
      const w = doc.widthOfString(mark);
      doc.text(mark, -w / 2, hi ? -45 : -55, { width: w + 20, lineBreak: false, align: 'left', characterSpacing: 0, wordSpacing: 0, continued: false }).restore();
      doc.fillOpacity(1).fillColor('#000'); doc.page.margins.bottom = bm;
    }
  }
  // page numbers + initials line on the agreement pages
  for (let i = 0; i < agreementPages; i++) {
    doc.switchToPage(i);
    const bm = doc.page.margins.bottom; doc.page.margins.bottom = 0; // writing in the margin must not start a new page
    doc.font('R').fontSize(8.5).fillColor('#666').text(T.footer(i + 1, agreementPages), 60, 805, { width: 475, align: 'center', lineBreak: false });
    doc.fillColor('#000'); doc.page.margins.bottom = bm;
  }
  doc.end();
  return done;
}

module.exports = { register, buildClauses, checks, words };
