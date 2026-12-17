const PDFDocument = require('pdfkit');
const { unicode } = require('./pdffont');
const QRCode = require('qrcode');
const { getSettings } = require('./db');

const money = (n) => 'Rs. ' + (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function upiLink(s, amount, note) {
  if (!s.upi_id) return '';
  const p = new URLSearchParams({ pa: s.upi_id, pn: s.upi_name || s.business_name, cu: 'INR' });
  if (amount > 0) p.set('am', Number(amount).toFixed(2));
  if (note) p.set('tn', note.slice(0, 50));
  return 'upi://pay?' + p.toString().replace(/\+/g, '%20');
}

/** Your logo (Settings → Branding) at the top right of bills, receipts and brochures. */
function logo(doc, s, x, y, size) {
  if (!s.logo) return false;
  try { doc.image(require('path').join(require('./db').DATA_DIR, 'uploads', require('path').basename(s.logo)), x, y, { fit: [size, size], align: 'right' }); return true; } catch { return false; }
}
const brand = (s) => (/^#[0-9a-f]{6}$/i.test(s.brand_color || '') ? s.brand_color : '#0f5c4d');
function header(doc, s, title) {
  logo(doc, s, 485, 42, 60);
  doc.fontSize(20).font('Helvetica-Bold').fillColor(brand(s)).text(s.business_name || 'Kiraya', 50, 50, { align: 'left', width: 420 }).fillColor('#000');
  doc.fontSize(9).font('Helvetica').fillColor('#555')
    .text([s.owner_name, s.owner_phone].filter(Boolean).join('  |  '));
  doc.moveDown(0.5).fillColor('#000').fontSize(14).font('Helvetica-Bold').text(title);
  doc.moveTo(50, doc.y + 4).lineTo(545, doc.y + 4).strokeColor('#ccc').stroke();
  doc.moveDown(1);
}

function row(doc, label, value, bold) {
  const y = doc.y;
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(11).text(label, 50, y, { width: 330 });
  doc.text(value, 380, y, { width: 165, align: 'right' });
  doc.moveDown(0.4);
}

function toBuffer(doc) {
  return new Promise((resolve) => { const c = []; doc.on('data', (d) => c.push(d)); doc.on('end', () => resolve(Buffer.concat(c))); doc.end(); });
}

async function billPdf(bill, tenant, unitLabel, balance, depositDue, payee) {
  const s = payee || getSettings();
  const { usagePeriod } = require('./billing');
  const mn = (p) => { const [y, m] = p.split('-'); return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'short', year: 'numeric' }); };
  const d =unicode(new PDFDocument({ size: 'A4', margin: 50 }));
  header(d, s, `Rent Bill - ${mn(bill.period)}`);
  d.fontSize(11).font('Helvetica');
  row(d, 'Tenant', tenant.name); row(d, 'Phone', tenant.phone); row(d, 'Unit', unitLabel || '-');
  row(d, 'Due date', bill.due_date || '-'); d.moveDown(0.5);
  row(d, `Rent for ${mn(bill.period)}`, money(bill.rent));
  if (bill.elec_rate) row(d, `Electricity used in ${mn(usagePeriod(bill.period, s))} ${bill.elec_curr == null ? '(reading pending)' : `(${bill.elec_prev ?? 0} -> ${bill.elec_curr} = ${bill.elec_units} units x ${bill.elec_rate})`}`, money(bill.elec_amount));
  if (bill.water) row(d, 'Water', money(bill.water));
  if (bill.maintenance) row(d, 'Maintenance', money(bill.maintenance));
  if (bill.other) row(d, `Other${bill.other_note ? ' - ' + bill.other_note : ''}`, money(bill.other));
  if (bill.late_fee) row(d, 'Late fee', money(bill.late_fee));
  d.moveTo(50, d.y).lineTo(545, d.y).strokeColor('#ccc').stroke(); d.moveDown(0.4);
  row(d, 'Bill total', money(bill.total), true);
  if (balance != null) row(d, 'Total outstanding (all months)', money(balance), true);
  if (depositDue > 0) row(d, 'Security deposit still to pay', money(depositDue), true);
  const pay = balance != null && balance > 0 ? balance : bill.total;
  const link = upiLink(s, pay, `Rent ${bill.period} ${tenant.name}`);
  if (link) {
    const png = await QRCode.toBuffer(link, { width: 300, margin: 1 });
    d.moveDown(1); const y = d.y;
    d.image(png, 50, y, { width: 140 });
    d.font('Helvetica-Bold').fontSize(12).text('Scan to pay with any UPI app', 210, y + 20);
    d.font('Helvetica').fontSize(10).text(`UPI ID: ${s.upi_id}`, 210, y + 42).text(`Amount: ${money(pay)}`, 210, y + 58);
    d.y = y + 150;
  }
  d.moveDown(1).fontSize(9).fillColor('#777').text(s.receipt_footer || '', 50);
  return toBuffer(d);
}

async function receiptPdf(p, tenant, unitLabel, balance, isDeposit, payee) {
  const s = payee || getSettings();
  const d = unicode(new PDFDocument({ size: 'A4', margin: 50 }));
  header(d, s, `${isDeposit ? 'Security Deposit' : 'Payment'} Receipt #${p.id}`);
  row(d, 'Received from', tenant.name); row(d, 'Phone', tenant.phone); row(d, 'Unit', unitLabel || '-');
  row(d, 'Date', p.date); row(d, 'Mode', p.method.toUpperCase() + (p.ref ? `  (Ref: ${p.ref})` : ''));
  if (p.note) row(d, 'Note', p.note);
  d.moveDown(0.5); row(d, 'Amount received', money(p.amount), true);
  if (balance != null) row(d, isDeposit ? 'Deposit still to pay' : 'Balance outstanding after this', money(balance), true);
  d.moveDown(2).fontSize(10).font('Helvetica').text(`For ${s.business_name}`, { align: 'right' });
  d.moveDown(1).fontSize(9).fillColor('#777').text(s.receipt_footer || '', 50);
  return toBuffer(d);
}

module.exports = { logo, brand, billPdf, receiptPdf, upiLink, money };
