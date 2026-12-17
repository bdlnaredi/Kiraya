/* Public property website (off until the owner turns it on in Settings → Property website).
 * /homes            all units listed as available (or becoming free when a tenant is under notice)
 * /homes/<id>       one unit: photos, rent, facilities, map; enquire, book a visit, reserve with a UPI token
 * Enquiries land in the app (More → Enquiries) with a push notification. Pages are plain HTML so Google can read them. */
'use strict';
const path = require('path');
const QRCode = require('qrcode');
const { db, getSettings, DATA_DIR } = require('./db');
const { notify } = require('./push');
const { upiLink } = require('./pdf');

db.exec(`CREATE TABLE IF NOT EXISTS enquiries (
  id INTEGER PRIMARY KEY, unit_id INTEGER, name TEXT NOT NULL, phone TEXT NOT NULL, message TEXT DEFAULT '',
  kind TEXT DEFAULT 'enquiry', visit_date TEXT, visit_time TEXT, token_amount REAL DEFAULT 0, utr TEXT DEFAULT '',
  status TEXT DEFAULT 'new', note TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now','localtime')), updated_at TEXT)`);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v) => (v == null ? '' : String(v).trim());
const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const nice = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const on = () => getSettings().website === '1';
const brand = (s) => (/^#[0-9a-f]{6}$/i.test(s.brand_color || '') ? s.brand_color : '#0f5c4d');

/** Units shown on the website: marked "show in listings", not part of a combined unit, vacant or tenant leaving. */
function listed() {
  const rows = db.prepare(`SELECT u.*, p.name AS pname, p.address AS paddress FROM units u JOIN properties p ON p.id = u.property_id
    WHERE u.show_listing = 1 AND u.merged_into IS NULL AND u.archived = 0
      AND u.id NOT IN (SELECT unit_id FROM tenants WHERE active = 1 AND unit_id IS NOT NULL AND leaving_on IS NULL) ORDER BY p.name, u.rent`).all();
  return rows.map((u) => {
    const leaving = db.prepare('SELECT leaving_on FROM tenants WHERE unit_id = ? AND active = 1').get(u.id)?.leaving_on;
    let from = u.available_from || '';
    if (leaving) { const [y, m, d] = leaving.split('-').map(Number); const f = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); if (!from || from < f) from = f; }
    const photos = db.prepare('SELECT file, caption FROM unit_photos WHERE unit_id = ? ORDER BY sort, id').all(u.id).filter((p) => /\.(jpe?g|png|webp)$/i.test(p.file));
    return { ...u, from, reserved: u.reserved_until && u.reserved_until >= today(), photos };
  });
}
const title = (u) => `${u.kind ? u.kind + ' · ' : ''}${u.name}${u.pname ? ', ' + u.pname : ''}`;
const chips = (u) => [u.size_sqft ? `${u.size_sqft} sq ft` : '', u.floor ? `${u.floor} floor` : '', u.furnishing, u.preferred ? `For: ${u.preferred}` : ''].filter(Boolean);
const avail = (u) => (u.reserved ? 'Reserved' : u.from && u.from > today() ? `Available from ${nice(u.from)}` : 'Available now');

function page(s, { head, body, url, image, description }) {
  const c = brand(s);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(head)}</title><meta name="description" content="${esc(description || '')}"><meta name="theme-color" content="${c}">
<meta property="og:title" content="${esc(head)}"><meta property="og:description" content="${esc(description || '')}">${image ? `<meta property="og:image" content="${esc(image)}">` : ''}${url ? `<link rel="canonical" href="${esc(url)}">` : ''}
${s.logo ? '<link rel="icon" href="/brand/logo">' : '<link rel="icon" href="/icon.svg">'}
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif;background:#f6f5f2;color:#1d2421;line-height:1.45}
a{color:${c}}header{background:${c};color:#fff;padding:18px 16px}header .in,main{max-width:980px;margin:0 auto}header a{color:#fff;text-decoration:none}
.brand{display:flex;gap:12px;align-items:center}.brand img{width:48px;height:48px;border-radius:10px;background:#fff;object-fit:contain;padding:3px}.brand h1{margin:0;font-size:22px}.brand p{margin:2px 0 0;opacity:.85;font-size:14px}
main{padding:16px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px}
.card{background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e6e2da;text-decoration:none;color:inherit;display:block}
.card .ph{aspect-ratio:4/3;background:#ddd center/cover no-repeat}.card .b{padding:12px 14px}.card h2{font-size:17px;margin:0 0 4px}
.rent{font-size:20px;font-weight:800;color:${c}}.muted{color:#6b736f;font-size:14px}.chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.chip{background:#f1efe9;border-radius:999px;padding:3px 10px;font-size:13px}
.tag{display:inline-block;font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;background:#e5f4ea;color:#1e7a3c}.tag.res{background:#fdf1d8;color:#8a5a00}
.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}.gal img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px}.gal img:first-child{grid-column:1/-1;aspect-ratio:16/9}
.box{background:#fff;border:1px solid #e6e2da;border-radius:14px;padding:16px;margin:16px 0}
.btn{display:inline-block;padding:12px 18px;border-radius:12px;border:0;font-weight:700;font-size:16px;text-decoration:none;cursor:pointer;background:#ecebe6;color:#1d2421}
.btn.p{background:${c};color:#fff}.btn.wa{background:#1fa855;color:#fff}.row{display:flex;gap:10px;flex-wrap:wrap}
label{display:block;font-size:14px;color:#555;margin:10px 0 4px}input,textarea,select{width:100%;padding:11px;border:1px solid #d9d5cc;border-radius:10px;font:inherit;background:#fbfaf8}
dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0}dt{color:#6b736f}dd{margin:0}
.tabs{display:flex;gap:6px;margin-bottom:6px}.tabs button{flex:1;padding:10px;border-radius:10px;border:1px solid #d9d5cc;background:#fff;font:inherit;cursor:pointer}.tabs button.on{background:${c};color:#fff;border-color:${c}}
footer{text-align:center;color:#888;font-size:13px;padding:24px}.hp{position:absolute;left:-5000px}
</style></head><body><header><div class="in"><a class="brand" href="/homes">${s.logo ? '<img src="/brand/logo" alt="">' : ''}<div><h1>${esc(s.business_name || 'Homes for rent')}</h1>${s.website_tagline ? `<p>${esc(s.website_tagline)}</p>` : ''}</div></a></div></header>
<main>${body}</main><footer>${esc(s.business_name || '')}${s.website_phone || s.owner_phone ? ` · <a href="tel:+91${esc(str(s.website_phone || s.owner_phone).replace(/\D/g, '').slice(-10))}">${esc(s.website_phone || s.owner_phone)}</a>` : ''}</footer></body></html>`;
}

function register(app, { rateLimit, can, anyUser, wrap, unitLabel }) {
  const origin = (req) => `${req.protocol}://${req.get('host')}`;
  const phoneOf = (s) => str(s.website_phone || s.owner_phone).replace(/\D/g, '').slice(-10);
  const off = (res) => res.status(404).type('html').send('<h1>Not found</h1>');

  app.get('/homes', (req, res) => {
    if (!on()) return off(res);
    const s = getSettings(); const L = listed();
    const kinds = [...new Set(L.map((u) => u.kind).filter(Boolean))];
    const k = str(req.query.type);
    const list = k ? L.filter((u) => u.kind === k) : L;
    res.type('html').send(page(s, { head: `${s.business_name || 'Homes'} — rooms, flats & shops for rent`, url: origin(req) + '/homes',
      description: `${L.length} place${L.length === 1 ? '' : 's'} for rent${s.website_about ? '. ' + s.website_about.slice(0, 140) : ''}`, image: L[0]?.photos[0] ? origin(req) + '/homes/photo/' + L[0].photos[0].file : '',
      body: `${s.website_about ? `<p style="white-space:pre-wrap;margin-top:0">${esc(s.website_about)}</p>` : ''}
        ${kinds.length > 1 ? `<div class="chips"><a class="chip" href="/homes" ${!k ? 'style="background:#1d2421;color:#fff"' : ''}>All</a>${kinds.map((x) => `<a class="chip" href="/homes?type=${encodeURIComponent(x)}" ${k === x ? 'style="background:#1d2421;color:#fff"' : ''}>${esc(x)}</a>`).join('')}</div>` : ''}
        ${list.length ? `<div class="grid">${list.map((u) => `<a class="card" href="/homes/${u.id}"><div class="ph" style="background-image:url('${u.photos[0] ? '/homes/photo/' + encodeURIComponent(u.photos[0].file) : '/icon.svg'}')"></div>
          <div class="b"><span class="tag ${u.reserved ? 'res' : ''}">${esc(avail(u))}</span><h2 style="margin-top:6px">${esc(title(u))}</h2><div class="rent">${inr(u.rent)} <span class="muted">/ month</span></div>
          <div class="chips">${chips(u).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div></div></a>`).join('')}</div>`
          : '<div class="box">Nothing is available right now. Please check again soon, or call us.</div>'}` }));
  });

  app.get('/homes/photo/:file', (req, res) => {
    if (!on()) return off(res);
    const f = path.basename(req.params.file);
    const ok = listed().some((u) => u.photos.some((p) => p.file === f));
    if (!ok) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=3600').sendFile(path.join(DATA_DIR, 'uploads', f));
  });

  app.get('/homes/:id', async (req, res) => {
    if (!on()) return off(res);
    const s = getSettings();
    const u = listed().find((x) => x.id === Number(req.params.id));
    if (!u) return res.status(404).type('html').send(page(s, { head: 'Not available', body: '<div class="box">This place is no longer available. <a href="/homes">See other places</a></div>' }));
    const tel = phoneOf(s); const token = Number(s.token_amount) || 0;
    const wa = tel ? `https://wa.me/91${tel}?text=${encodeURIComponent(`Namaste, I saw ${title(u)} (${inr(u.rent)}/month) on your website. Is it available?`)}` : '';
    const sent = req.query.sent;
    const map = s.website_map || (u.paddress ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(u.paddress)}` : '');
    const tok = token && !u.reserved && s.upi_id ? await QRCode.toDataURL(upiLink(s, token, `Token ${u.name}`), { margin: 1, width: 220 }) : '';
    const tomorrow = (() => { const d = new Date(Date.now() + 864e5); return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); })();
    res.type('html').send(page(s, { head: `${title(u)} for rent — ${inr(u.rent)}/month`, url: `${origin(req)}/homes/${u.id}`, image: u.photos[0] ? `${origin(req)}/homes/photo/${u.photos[0].file}` : '',
      description: `${title(u)} for rent at ${inr(u.rent)} a month${u.size_sqft ? `, ${u.size_sqft} sq ft` : ''}${u.furnishing ? `, ${u.furnishing}` : ''}. ${avail(u)}.`,
      body: `<p><a href="/homes">← All places</a></p>
        ${sent ? `<div class="box" style="border-color:#1e7a3c;background:#eef8f1"><b>✓ ${sent === 'reserve' ? 'Thank you! We will confirm your token payment and call you.' : sent === 'visit' ? 'Visit request sent. We will call you to confirm the time.' : 'Thank you! We will call you soon.'}</b></div>` : ''}
        ${u.photos.length ? `<div class="gal">${u.photos.map((p) => `<img src="/homes/photo/${encodeURIComponent(p.file)}" alt="${esc(p.caption || u.name)}" loading="lazy">`).join('')}</div>` : ''}
        <div class="box"><span class="tag ${u.reserved ? 'res' : ''}">${esc(avail(u))}</span><h2 style="margin:8px 0 4px">${esc(title(u))}</h2><div class="rent">${inr(u.rent)} <span class="muted">/ month</span></div>
          <dl style="margin-top:10px">${u.deposit ? `<dt>Deposit</dt><dd>${inr(u.deposit)}</dd>` : ''}${u.size_sqft ? `<dt>Area</dt><dd>${u.size_sqft} sq ft</dd>` : ''}${u.floor ? `<dt>Floor</dt><dd>${esc(u.floor)}</dd>` : ''}${u.furnishing ? `<dt>Furnishing</dt><dd>${esc(u.furnishing)}</dd>` : ''}${u.preferred ? `<dt>Suitable for</dt><dd>${esc(u.preferred)}</dd>` : ''}${u.features ? `<dt>Facilities</dt><dd>${esc(u.features)}</dd>` : ''}${s.website_facilities ? `<dt>Building</dt><dd>${esc(s.website_facilities)}</dd>` : ''}${u.paddress ? `<dt>Address</dt><dd>${esc(u.paddress)}${map ? ` · <a href="${esc(map)}" target="_blank" rel="noopener">Map</a>` : ''}</dd>` : ''}</dl>
          ${u.listing_desc ? `<p style="white-space:pre-wrap">${esc(u.listing_desc)}</p>` : ''}
          <div class="row" style="margin-top:12px">${tel ? `<a class="btn p" href="tel:+91${tel}">📞 Call</a>` : ''}${wa ? `<a class="btn wa" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div></div>
        ${u.reserved ? '' : `<div class="box"><div class="tabs"><button class="on" data-t="enquiry">Enquire</button><button data-t="visit">Book a visit</button>${tok ? '<button data-t="reserve">Reserve</button>' : ''}</div>
          <form method="post" action="/homes/${u.id}/enquire" id="ef"><input type="hidden" name="kind" value="enquiry"><input class="hp" name="website" tabindex="-1" autocomplete="off">
            <label>Your name</label><input name="name" required maxlength="80"><label>Mobile number</label><input name="phone" type="tel" required pattern="[0-9+ ]{10,14}" maxlength="14">
            <div data-k="visit" hidden><label>Visit date</label><input name="visit_date" type="date" min="${tomorrow}"><label>Time</label><select name="visit_time"><option>Morning (9–12)</option><option>Afternoon (12–4)</option><option>Evening (4–8)</option></select></div>
            <div data-k="reserve" hidden><p>Pay a token of <b>${inr(token)}</b> to hold this place for ${Number(s.reserve_days) || 7} days. It is adjusted in your first rent or deposit.</p>
              ${tok ? `<div style="text-align:center"><img src="${tok}" alt="UPI QR" width="200" height="200"><div class="muted">Scan with any UPI app · UPI ID: ${esc(s.upi_id)}</div><a class="btn" style="margin-top:8px" href="${esc(upiLink(s, token, `Token ${u.name}`))}">Pay with UPI app</a></div>` : ''}
              <label>UTR / UPI reference number (after paying)</label><input name="utr" maxlength="30" placeholder="12-digit number"></div>
            <label>Message (optional)</label><textarea name="message" rows="3" maxlength="500" placeholder="How many people, when you want to move in…"></textarea>
            <button class="btn p" style="width:100%;margin-top:12px">Send</button></form></div>
        <script>document.querySelectorAll('.tabs button').forEach(function(b){b.onclick=function(){document.querySelectorAll('.tabs button').forEach(function(x){x.classList.toggle('on',x===b)});var k=b.dataset.t;document.querySelector('[name=kind]').value=k;document.querySelectorAll('[data-k]').forEach(function(d){d.hidden=d.dataset.k!==k});var v=document.querySelector('[name=visit_date]');v.required=k==='visit';var t=document.querySelector('[name=utr]');if(t)t.required=k==='reserve';}});</script>`}` }));
  });

  app.post('/homes/:id/enquire', require('express').urlencoded({ extended: false, limit: '20kb' }), wrap((req, res) => {
    if (!on()) return off(res);
    const b = req.body || {};
    if (b.website) return res.redirect(303, `/homes/${Number(req.params.id)}?sent=1`); // bots fill the hidden field
    rateLimit(req);
    const u = listed().find((x) => x.id === Number(req.params.id));
    if (!u) return res.redirect(303, '/homes');
    const name = str(b.name).slice(0, 80); const phone = str(b.phone).replace(/\D/g, '').slice(-10);
    if (!name || phone.length !== 10) return res.status(400).type('html').send(page(getSettings(), { head: 'Check your details', body: '<div class="box">Please enter your name and a 10-digit mobile number. <a href="javascript:history.back()">Go back</a></div>' }));
    const kind = ['visit', 'reserve'].includes(b.kind) ? b.kind : 'enquiry';
    const s = getSettings();
    db.prepare('INSERT INTO enquiries (unit_id, name, phone, message, kind, visit_date, visit_time, token_amount, utr) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(u.id, name, phone, str(b.message).slice(0, 500), kind, kind === 'visit' && isDate(b.visit_date) ? b.visit_date : null, kind === 'visit' ? str(b.visit_time).slice(0, 30) : null,
        kind === 'reserve' ? Number(s.token_amount) || 0 : 0, kind === 'reserve' ? str(b.utr).slice(0, 30) : '');
    notify({ owner: true, perms: ['tenants'] }, { title: kind === 'reserve' ? `💰 Token paid for ${u.name}?` : kind === 'visit' ? `📅 Visit request: ${u.name}` : `🏠 New enquiry: ${u.name}`,
      body: `${name} · ${phone}${kind === 'visit' && b.visit_date ? ` · ${nice(b.visit_date)} ${str(b.visit_time)}` : ''}${kind === 'reserve' ? ` · UTR ${str(b.utr)}` : ''}`, path: 'enquiries', channel: 'general' });
    res.redirect(303, `/homes/${u.id}?sent=${kind}`);
  }));

  app.get('/robots.txt', (req, res) => res.type('text').send(on() ? `User-agent: *\nAllow: /homes\nDisallow: /\nSitemap: ${origin(req)}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n'));
  app.get('/sitemap.xml', (req, res) => {
    if (!on()) return off(res);
    res.type('xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin(req)}/homes</loc></url>${listed().map((u) => `<url><loc>${origin(req)}/homes/${u.id}</loc></url>`).join('')}</urlset>`);
  });

  // ---- enquiries in the app ----
  const STATUSES = ['new', 'contacted', 'visit_booked', 'visited', 'reserved', 'converted', 'closed'];
  app.get('/api/enquiries', can('tenants'), (req, res) => {
    const rows = db.prepare('SELECT * FROM enquiries ORDER BY CASE status WHEN \'new\' THEN 0 ELSE 1 END, id DESC LIMIT 300').all();
    res.json({ statuses: STATUSES, website: on(), enquiries: rows.map((e) => ({ ...e, unit_label: e.unit_id ? unitLabel(e.unit_id) : '' })) });
  });
  app.put('/api/enquiries/:id', can('tenants'), wrap((req, res) => {
    const e = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(req.params.id); if (!e) throw new Error('Not found');
    const st = STATUSES.includes(req.body.status) ? req.body.status : e.status;
    db.prepare("UPDATE enquiries SET status = ?, note = ?, visit_date = ?, visit_time = ?, updated_at = datetime('now','localtime') WHERE id = ?")
      .run(st, str(req.body.note ?? e.note).slice(0, 500), isDate(req.body.visit_date) ? req.body.visit_date : e.visit_date, str(req.body.visit_time ?? e.visit_time).slice(0, 30), e.id);
    // token confirmed: hold the unit for the reserve period
    if (st === 'reserved' && e.unit_id) { const d = new Date(Date.now() + (Number(getSettings().reserve_days) || 7) * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); db.prepare('UPDATE units SET reserved_until = ? WHERE id = ?').run(d, e.unit_id); }
    if (['closed', 'converted'].includes(st) && e.status === 'reserved' && e.unit_id) db.prepare('UPDATE units SET reserved_until = NULL WHERE id = ?').run(e.unit_id);
    res.json({ ok: true });
  }));
  app.delete('/api/enquiries/:id', can('tenants'), wrap((req, res) => { db.prepare('DELETE FROM enquiries WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));
  /** Owner adds an enquiry received by phone / walk-in. */
  app.post('/api/enquiries', can('tenants'), wrap((req, res) => {
    const b = req.body; const phone = str(b.phone).replace(/\D/g, '').slice(-10);
    if (!str(b.name) || phone.length !== 10) throw new Error('Name and 10-digit mobile needed');
    const id = db.prepare('INSERT INTO enquiries (unit_id, name, phone, message, kind, visit_date, visit_time, status) VALUES (?,?,?,?,?,?,?,?)')
      .run(Number(b.unit_id) || null, str(b.name), phone, str(b.message), isDate(b.visit_date) ? 'visit' : 'enquiry', isDate(b.visit_date) ? b.visit_date : null, str(b.visit_time) || null, isDate(b.visit_date) ? 'visit_booked' : 'new').lastInsertRowid;
    res.json({ id });
  }));
  return { newCount: () => db.prepare("SELECT COUNT(*) c FROM enquiries WHERE status = 'new'").get().c };
}
module.exports = { register };
