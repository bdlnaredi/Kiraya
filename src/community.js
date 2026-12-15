/* Building community: notice board (with read status), polls, lost & found / chat posts, SOS emergency alarm. */
const { db } = require('./db');
const { notify } = require('./push');

const str = (v) => (v == null ? '' : String(v).trim());
const POST_KINDS = ['general', 'lost', 'found', 'sale', 'recommend'];
const SOS_KINDS = ['Medical', 'Fire', 'Theft / intruder', 'Lift stuck', 'Other emergency'];

function register(app, { owner, anyUser, wrap, saveImage, unitLabel }) {
  const manager = (u) => u.role === 'owner' || (u.role === 'staff' && u.perms.includes('tenants'));
  const mustManage = (u) => { if (!manager(u)) throw new Error('You are not allowed to do this. Ask the owner.'); };
  const byName = (u) => (u.role === 'owner' ? 'Owner' : u.name);
  function myUnit(u) {
    if (u.role !== 'tenant') return { unit_id: null, label: u.role === 'owner' ? 'Owner' : u.role === 'landlord' ? 'Unit owner' : 'Staff' };
    const t = db.prepare('SELECT unit_id FROM tenants WHERE id = ?').get(u.tenant_id);
    return { unit_id: t?.unit_id || null, label: unitLabel(t?.unit_id) };
  }

  // ---------- notices ----------
  app.get('/api/notices', anyUser, (req, res) => {
    const u = req.user; const isM = manager(u);
    const tenantsCount = db.prepare("SELECT COUNT(*) c FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.role = 'tenant' AND t.active = 1").get().c;
    const rows = db.prepare(`SELECT n.*, (SELECT COUNT(*) FROM notice_reads r JOIN users x ON x.id = r.user_id WHERE r.notice_id = n.id AND x.role = 'tenant') AS reads,
      EXISTS (SELECT 1 FROM notice_reads r WHERE r.notice_id = n.id AND r.user_id = ?) AS read_by_me FROM notices n ORDER BY n.pinned DESC, n.id DESC LIMIT 100`).all(u.id);
    res.json(rows.map((n) => ({ ...n, read_by_me: !!n.read_by_me, reads: isM ? n.reads : undefined, audience: isM ? tenantsCount : undefined })));
  });
  app.get('/api/notices/:id/reads', anyUser, wrap((req, res) => {
    mustManage(req.user);
    res.json(db.prepare(`SELECT t.name, r.read_at FROM notice_reads r JOIN users u ON u.id = r.user_id JOIN tenants t ON t.id = u.tenant_id WHERE r.notice_id = ? ORDER BY r.read_at`).all(req.params.id)
      .map((r) => ({ ...r })));
  }));
  app.post('/api/notices', anyUser, wrap((req, res) => {
    mustManage(req.user); const b = req.body || {};
    if (!str(b.title)) throw new Error('Write a title');
    const id = db.prepare('INSERT INTO notices (title, body, photo, pinned, created_by) VALUES (?,?,?,?,?)').run(str(b.title), str(b.body), saveImage(b.photo), b.pinned ? 1 : 0, byName(req.user)).lastInsertRowid;
    notify({ tenants: 'all', allStaff: true, except: req.user.id }, { feature: 'notices', title: `📢 ${str(b.title)}`, body: str(b.body).slice(0, 200), path: 'notices', channel: 'general' });
    res.json({ id });
  }));
  app.post('/api/notices/read', anyUser, wrap((req, res) => {
    const ids = (req.body.ids || []).map(Number).filter(Boolean);
    const st = db.prepare('INSERT OR IGNORE INTO notice_reads (notice_id, user_id) VALUES (?, ?)');
    db.transaction(() => ids.forEach((id) => st.run(id, req.user.id)))();
    res.json({ ok: true });
  }));
  app.put('/api/notices/:id', anyUser, wrap((req, res) => { mustManage(req.user); db.prepare('UPDATE notices SET pinned = ? WHERE id = ?').run(req.body.pinned ? 1 : 0, req.params.id); res.json({ ok: true }); }));
  app.delete('/api/notices/:id', anyUser, wrap((req, res) => { mustManage(req.user); db.prepare('DELETE FROM notices WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));

  // ---------- polls ----------
  function pollOut(p, u) {
    const opts = JSON.parse(p.options);
    const votes = db.prepare('SELECT v.option_idx, v.user_id, x.name FROM poll_votes v LEFT JOIN users x ON x.id = v.user_id WHERE v.poll_id = ?').all(p.id);
    const mine = votes.filter((v) => v.user_id === u.id).map((v) => v.option_idx);
    const closed = p.status !== 'open' || (p.closes_at && p.closes_at < new Date().toLocaleString('sv-SE').slice(0, 16));
    const showResults = manager(u) || mine.length > 0 || closed;
    const voters = new Set(votes.map((v) => v.user_id)).size;
    return { id: p.id, question: p.question, multi: !!p.multi, anonymous: !!p.anonymous, closes_at: p.closes_at, closed, created_by: p.created_by, created_at: p.created_at,
      mine, voters, options: opts.map((o, i) => ({ text: o, votes: showResults ? votes.filter((v) => v.option_idx === i).length : null,
        names: showResults && !p.anonymous && manager(u) ? votes.filter((v) => v.option_idx === i).map((v) => v.name) : undefined })) };
  }
  app.get('/api/polls', anyUser, (req, res) => res.json(db.prepare('SELECT * FROM polls ORDER BY id DESC LIMIT 50').all().map((p) => pollOut(p, req.user))));
  app.post('/api/polls', anyUser, wrap((req, res) => {
    mustManage(req.user); const b = req.body || {};
    const opts = (Array.isArray(b.options) ? b.options : str(b.options).split('\n')).map(str).filter(Boolean);
    if (!str(b.question)) throw new Error('Write the question');
    if (opts.length < 2) throw new Error('Give at least 2 options, one per line');
    const closes = str(b.closes_at).replace('T', ' ').slice(0, 16) || null;
    const id = db.prepare('INSERT INTO polls (question, options, multi, anonymous, closes_at, created_by) VALUES (?,?,?,?,?,?)')
      .run(str(b.question), JSON.stringify(opts.slice(0, 10)), b.multi ? 1 : 0, b.anonymous ? 1 : 0, closes, byName(req.user)).lastInsertRowid;
    notify({ tenants: 'all', except: req.user.id }, { feature: 'polls', title: '🗳️ New poll', body: str(b.question), path: 'polls', channel: 'general' });
    res.json({ id });
  }));
  app.post('/api/polls/:id/vote', anyUser, wrap((req, res) => {
    const p = db.prepare('SELECT * FROM polls WHERE id = ?').get(req.params.id); if (!p) throw new Error('Poll not found');
    const out = pollOut(p, req.user); if (out.closed) throw new Error('This poll is closed');
    if (req.user.role !== 'tenant' && !manager(req.user)) throw new Error('Only tenants can vote');
    let picks = (Array.isArray(req.body.options) ? req.body.options : [req.body.option]).map(Number).filter((i) => i >= 0 && i < out.options.length);
    if (!picks.length) throw new Error('Choose an option');
    if (!p.multi) picks = picks.slice(0, 1);
    db.transaction(() => {
      db.prepare('DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?').run(p.id, req.user.id);
      const st = db.prepare('INSERT INTO poll_votes (poll_id, user_id, option_idx) VALUES (?,?,?)');
      for (const i of new Set(picks)) st.run(p.id, req.user.id, i);
    })();
    res.json(pollOut(p, req.user));
  }));
  app.post('/api/polls/:id/close', anyUser, wrap((req, res) => { mustManage(req.user); db.prepare("UPDATE polls SET status = 'closed' WHERE id = ?").run(req.params.id); res.json({ ok: true }); }));
  app.delete('/api/polls/:id', anyUser, wrap((req, res) => { mustManage(req.user); db.prepare('DELETE FROM polls WHERE id = ?').run(req.params.id); res.json({ ok: true }); }));

  // ---------- community posts (lost & found, chat, for sale, recommendations) ----------
  app.get('/api/posts', anyUser, (req, res) => {
    const kind = POST_KINDS.includes(req.query.kind) ? req.query.kind : null;
    const rows = db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM post_comments c WHERE c.post_id = p.id) AS comments FROM posts p ${kind ? 'WHERE p.kind = ?' : ''} ORDER BY p.id DESC LIMIT 100`).all(...(kind ? [kind] : []));
    res.json(rows.map((p) => ({ ...p, mine: p.user_id === req.user.id, can_delete: p.user_id === req.user.id || req.user.role === 'owner' })));
  });
  app.get('/api/posts/:id', anyUser, wrap((req, res) => {
    const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id); if (!p) throw new Error('Post not found');
    p.comments = db.prepare('SELECT * FROM post_comments WHERE post_id = ? ORDER BY id').all(p.id);
    res.json({ ...p, mine: p.user_id === req.user.id, can_delete: p.user_id === req.user.id || req.user.role === 'owner' });
  }));
  app.post('/api/posts', anyUser, wrap((req, res) => {
    const b = req.body || {}; if (!str(b.text)) throw new Error('Write something');
    const kind = POST_KINDS.includes(b.kind) ? b.kind : 'general';
    const id = db.prepare('INSERT INTO posts (user_id, author, unit_label, kind, text, photo) VALUES (?,?,?,?,?,?)')
      .run(req.user.id, byName(req.user), myUnit(req.user).label, kind, str(b.text).slice(0, 2000), saveImage(b.photo)).lastInsertRowid;
    if (kind === 'lost' || kind === 'found') notify({ tenants: 'all', allStaff: true, except: req.user.id }, { feature: 'board', title: kind === 'lost' ? '🔎 Lost' : '📦 Found', body: str(b.text).slice(0, 160), path: 'community', channel: 'general' });
    res.json({ id });
  }));
  app.post('/api/posts/:id/comments', anyUser, wrap((req, res) => {
    const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id); if (!p) throw new Error('Post not found');
    if (!str(req.body.text)) throw new Error('Write something');
    db.prepare('INSERT INTO post_comments (post_id, user_id, author, text) VALUES (?,?,?,?)').run(p.id, req.user.id, `${byName(req.user)}${req.user.role === 'tenant' ? ' · ' + myUnit(req.user).label : ''}`, str(req.body.text).slice(0, 1000));
    if (p.user_id && p.user_id !== req.user.id) notify({ users: [p.user_id] }, { feature: 'board', title: `💬 ${byName(req.user)} replied`, body: str(req.body.text).slice(0, 160), path: `post/${p.id}`, channel: 'general' });
    res.json({ ok: true });
  }));
  app.post('/api/posts/:id/close', anyUser, wrap((req, res) => {
    const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!p || !(p.user_id === req.user.id || req.user.role === 'owner')) throw new Error('Post not found');
    db.prepare("UPDATE posts SET status = 'closed' WHERE id = ?").run(p.id); res.json({ ok: true });
  }));
  app.delete('/api/posts/:id', anyUser, wrap((req, res) => {
    const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!p || !(p.user_id === req.user.id || req.user.role === 'owner')) throw new Error('Post not found');
    db.prepare('DELETE FROM posts WHERE id = ?').run(p.id); res.json({ ok: true });
  }));

  // ---------- SOS ----------
  const sosResponder = (u) => u.role === 'owner' || u.role === 'staff';
  app.post('/api/sos', anyUser, wrap((req, res) => {
    const u = req.user; const kind = SOS_KINDS.includes(req.body.kind) ? req.body.kind : 'Other emergency';
    const recent = db.prepare("SELECT id FROM sos WHERE user_id = ? AND status <> 'resolved' AND created_at >= strftime('%Y-%m-%d %H:%M','now','localtime','-10 minutes')").get(u.id);
    if (recent) return res.json({ id: recent.id, again: true });
    const unit = myUnit(u);
    const id = db.prepare('INSERT INTO sos (user_id, name, phone, unit_id, kind, note) VALUES (?,?,?,?,?,?)').run(u.id, u.name, u.phone, unit.unit_id, kind, str(req.body.note)).lastInsertRowid;
    notify({ owner: true, allStaff: true, except: u.id }, { feature: 'sos', title: `🚨 SOS — ${kind}`, body: `${u.name} · ${unit.label}${str(req.body.note) ? ' · ' + str(req.body.note) : ''} · ${u.phone}`, path: 'sos', channel: 'sos', tag: `sos-${id}` });
    res.json({ id });
  }));
  app.get('/api/sos', anyUser, (req, res) => {
    const u = req.user;
    const rows = sosResponder(u)
      ? db.prepare(`SELECT * FROM sos ${req.query.all === '1' ? '' : "WHERE status <> 'resolved'"} ORDER BY id DESC LIMIT 100`).all()
      : db.prepare('SELECT * FROM sos WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(u.id);
    res.json(rows.map((s) => ({ ...s, unit_label: unitLabel(s.unit_id) || (s.unit_id ? '' : 'Staff / owner') })));
  });
  app.post('/api/sos/:id/:action', anyUser, wrap((req, res) => {
    const s = db.prepare('SELECT * FROM sos WHERE id = ?').get(req.params.id); if (!s) throw new Error('Not found');
    const u = req.user; const by = byName(u);
    if (req.params.action === 'ack') {
      if (!sosResponder(u)) throw new Error('Not allowed');
      if (!s.acked_by) {
        db.prepare("UPDATE sos SET status = 'acked', acked_by = ?, acked_at = strftime('%Y-%m-%d %H:%M','now','localtime') WHERE id = ?").run(by, s.id);
        notify({ users: [s.user_id] }, { feature: 'sos', title: '🚨 Help is coming', body: `${by} is on the way`, path: '', channel: 'sos' });
        notify({ owner: true, allStaff: true, except: u.id }, { feature: 'sos', title: `SOS taken by ${by}`, body: `${s.name} · ${s.kind}`, path: 'sos', channel: 'general', tag: `sos-${s.id}` });
      }
    } else if (req.params.action === 'resolve') {
      if (!(sosResponder(u) || s.user_id === u.id)) throw new Error('Not allowed');
      db.prepare("UPDATE sos SET status = 'resolved', resolved_by = ?, resolved_at = strftime('%Y-%m-%d %H:%M','now','localtime') WHERE id = ?").run(by, s.id);
    } else throw new Error('Unknown action');
    res.json({ ok: true });
  }));
}

module.exports = { register, SOS_KINDS };
