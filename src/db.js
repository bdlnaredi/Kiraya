const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

// A restore staged from Google Drive is applied here, before the database is opened.
(function applyPendingRestore() {
  const zipPath = path.join(DATA_DIR, 'restore-pending.zip');
  if (!fs.existsSync(zipPath)) return;
  try {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(zipPath);
    const dbFile = path.join(DATA_DIR, 'kiraya.db');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    if (fs.existsSync(dbFile)) fs.renameSync(dbFile, path.join(DATA_DIR, `before-restore-${stamp}.db`));
    for (const ext of ['-wal', '-shm']) if (fs.existsSync(dbFile + ext)) fs.unlinkSync(dbFile + ext);
    fs.writeFileSync(dbFile, zip.getEntry('kiraya.db').getData());
    for (const e of zip.getEntries()) {
      if (e.isDirectory || !e.entryName.startsWith('uploads/')) continue;
      const name = path.basename(e.entryName);
      fs.writeFileSync(path.join(DATA_DIR, 'uploads', name), e.getData());
    }
    console.log('[kiraya] restored backup from Google Drive');
  } catch (e) {
    console.error('[kiraya] restore failed, keeping current data', e);
  } finally {
    fs.renameSync(zipPath, path.join(DATA_DIR, `restore-done-${Date.now()}.zip`));
  }
})();

const db = new Database(path.join(DATA_DIR, 'kiraya.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('owner','tenant','staff')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id INTEGER REFERENCES staff(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  rent REAL DEFAULT 0,
  deposit REAL DEFAULT 0,
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT DEFAULT '',
  id_proof TEXT DEFAULT '',
  members INTEGER DEFAULT 1,
  move_in TEXT,
  move_out TEXT,
  active INTEGER DEFAULT 1,
  rent REAL DEFAULT 0,
  rent_revised_on TEXT,
  hike_pct REAL DEFAULT 0,
  hike_months INTEGER DEFAULT 12,
  due_day INTEGER DEFAULT 0,
  water_charge REAL DEFAULT 0,
  maintenance_charge REAL DEFAULT 0,
  elec_metered INTEGER DEFAULT 1,
  elec_rate REAL,
  last_reading REAL DEFAULT 0,
  deposit REAL DEFAULT 0,
  deposit_paid REAL DEFAULT 0,
  deposit_refunded REAL DEFAULT 0,
  deposit_note TEXT DEFAULT '',
  agreement_start TEXT,
  agreement_end TEXT,
  opening_balance REAL DEFAULT 0,
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  rent REAL DEFAULT 0,
  elec_prev REAL,
  elec_curr REAL,
  elec_units REAL DEFAULT 0,
  elec_rate REAL DEFAULT 0,
  elec_amount REAL DEFAULT 0,
  water REAL DEFAULT 0,
  maintenance REAL DEFAULT 0,
  other REAL DEFAULT 0,
  other_note TEXT DEFAULT '',
  late_fee REAL DEFAULT 0,
  total REAL DEFAULT 0,
  due_date TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE (tenant_id, period)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  date TEXT NOT NULL,
  method TEXT DEFAULT 'cash',
  ref TEXT DEFAULT '',
  note TEXT DEFAULT '',
  status TEXT DEFAULT 'confirmed' CHECK (status IN ('confirmed','pending','rejected')),
  submitted_by TEXT DEFAULT 'owner',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY,
  property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  ticket_id INTEGER REFERENCES tickets(id) ON DELETE SET NULL,
  category TEXT DEFAULT 'Repair',
  amount REAL NOT NULL,
  date TEXT NOT NULL,
  note TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  category TEXT DEFAULT 'Other',
  priority TEXT DEFAULT 'normal',
  status TEXT DEFAULT 'open',
  photo TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime')),
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  job TEXT DEFAULT 'Guard',
  salary REAL DEFAULT 0,
  pay_day INTEGER DEFAULT 1,
  property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  joined TEXT,
  left_on TEXT,
  active INTEGER DEFAULT 1,
  perms TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS ticket_comments (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_role TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body TEXT DEFAULT '',
  photo TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
`);

// ---------- upgrades for databases made by older versions ----------
function addColumn(table, col, def) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
if (!db.prepare("SELECT sql FROM sqlite_master WHERE name = 'users'").get().sql.includes("'staff'")) {
  db.pragma('foreign_keys = OFF');
  db.exec(`BEGIN;
    CREATE TABLE users_new (id INTEGER PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('owner','tenant','staff')), name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL, tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
      staff_id INTEGER REFERENCES staff(id) ON DELETE CASCADE, created_at TEXT DEFAULT (datetime('now','localtime')));
    INSERT INTO users_new (id, role, name, phone, pass_hash, tenant_id, created_at) SELECT id, role, name, phone, pass_hash, tenant_id, created_at FROM users;
    DROP TABLE users; ALTER TABLE users_new RENAME TO users; COMMIT;`);
  db.pragma('foreign_keys = ON');
}
addColumn('expenses', 'staff_id', 'INTEGER REFERENCES staff(id) ON DELETE SET NULL');
addColumn('expenses', 'period', 'TEXT');
addColumn('expenses', 'created_by', "TEXT DEFAULT ''");
addColumn('payments', 'received_by', "TEXT DEFAULT ''");
addColumn('payments', 'purpose', "TEXT DEFAULT 'rent'"); // rent | deposit

// Profiles & verification (tenants and staff)
const PROFILE_COLS = {
  photo: 'TEXT', father_name: "TEXT DEFAULT ''", dob: 'TEXT', gender: "TEXT DEFAULT ''", alt_phone: "TEXT DEFAULT ''", email: "TEXT DEFAULT ''",
  perm_address: "TEXT DEFAULT ''", occupation: "TEXT DEFAULT ''", work_address: "TEXT DEFAULT ''",
  emergency_name: "TEXT DEFAULT ''", emergency_phone: "TEXT DEFAULT ''", emergency_relation: "TEXT DEFAULT ''",
  vehicle_no: "TEXT DEFAULT ''", family: "TEXT DEFAULT ''",
  guardian_name: "TEXT DEFAULT ''", guardian_phone: "TEXT DEFAULT ''", guardian_relation: "TEXT DEFAULT ''", // parent / local guardian (students, PGs)
  verify_status: "TEXT DEFAULT 'pending'", verify_note: "TEXT DEFAULT ''", verified_by: "TEXT DEFAULT ''", verified_at: 'TEXT',
  police_status: "TEXT DEFAULT 'not_done'", police_ref: "TEXT DEFAULT ''", police_date: 'TEXT',
};
for (const t of ['tenants', 'staff']) for (const [c, d] of Object.entries(PROFILE_COLS)) addColumn(t, c, d);
db.exec(`CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('tenant','staff')),
  owner_id INTEGER NOT NULL,
  doc_type TEXT NOT NULL,
  doc_number TEXT DEFAULT '',
  file TEXT,
  file_back TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
  note TEXT DEFAULT '',
  uploaded_by TEXT DEFAULT '',
  verified_by TEXT DEFAULT '',
  verified_at TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
)`);

db.exec(`
CREATE TABLE IF NOT EXISTS passes (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  kind TEXT DEFAULT 'guest',
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  company TEXT DEFAULT '',
  people INTEGER DEFAULT 1,
  valid_from TEXT NOT NULL,
  valid_to TEXT NOT NULL,
  regular INTEGER DEFAULT 0,
  days TEXT DEFAULT '',
  time_from TEXT DEFAULT '',
  time_to TEXT DEFAULT '',
  uses INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active',
  note TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS passes_code ON passes(code);
CREATE TABLE IF NOT EXISTS visitors (
  id INTEGER PRIMARY KEY,
  kind TEXT DEFAULT 'guest',
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  company TEXT DEFAULT '',
  people INTEGER DEFAULT 1,
  vehicle_no TEXT DEFAULT '',
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  pass_id INTEGER REFERENCES passes(id) ON DELETE SET NULL,
  photo TEXT,
  status TEXT DEFAULT 'waiting',
  decided_by TEXT DEFAULT '',
  note TEXT DEFAULT '',
  guard TEXT DEFAULT '',
  arrived_at TEXT DEFAULT (strftime('%Y-%m-%d %H:%M','now','localtime')),
  entry_at TEXT,
  exit_at TEXT
);
CREATE INDEX IF NOT EXISTS visitors_status ON visitors(status);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS push_tokens (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, updated_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT DEFAULT '', photo TEXT, pinned INTEGER DEFAULT 0, property_id INTEGER,
  created_by TEXT DEFAULT '', created_at TEXT DEFAULT (strftime('%Y-%m-%d %H:%M','now','localtime')));
CREATE TABLE IF NOT EXISTS notice_reads (notice_id INTEGER NOT NULL REFERENCES notices(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, read_at TEXT DEFAULT (strftime('%Y-%m-%d %H:%M','now','localtime')), PRIMARY KEY (notice_id, user_id));
CREATE TABLE IF NOT EXISTS polls (
  id INTEGER PRIMARY KEY, question TEXT NOT NULL, options TEXT NOT NULL, multi INTEGER DEFAULT 0, anonymous INTEGER DEFAULT 0, closes_at TEXT,
  status TEXT DEFAULT 'open', created_by TEXT DEFAULT '', created_at TEXT DEFAULT (strftime('%Y-%m-%d %H:%M','now','localtime')));
CREATE TABLE IF NOT EXISTS poll_votes (poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, option_idx INTEGER NOT NULL, voted_at TEXT DEFAULT (strftime('%Y-%m-%d %H:%M','now','localtime')), PRIMARY KEY (poll_id, user_id, option_idx));
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY, user_id INTEGER, author TEXT NOT NULL, unit_label TEXT DEFAULT '', kind TEXT DEFAULT 'general', text TEXT NOT NULL, photo TEXT,
  status TEXT DEFAULT 'open', created_at TEXT DEFAULT (strftime('%Y-%m-%d %H:%M','now','localtime')));
CREATE TABLE IF NOT EXISTS post_comments (id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id INTEGER, author TEXT NOT NULL, text TEXT NOT NULL,
  created_at TEXT DEFAULT (strftime('%Y-%m-%d %H:%M','now','localtime')));
CREATE TABLE IF NOT EXISTS sos (
  id INTEGER PRIMARY KEY, user_id INTEGER, name TEXT NOT NULL, phone TEXT DEFAULT '', unit_id INTEGER, kind TEXT DEFAULT 'Emergency', note TEXT DEFAULT '',
  status TEXT DEFAULT 'open', acked_by TEXT DEFAULT '', acked_at TEXT, resolved_by TEXT DEFAULT '', resolved_at TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%d %H:%M','now','localtime')));
CREATE TABLE IF NOT EXISTS helpers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT DEFAULT '', kind TEXT DEFAULT 'Maid', photo TEXT, code TEXT NOT NULL, active INTEGER DEFAULT 1,
  added_by TEXT DEFAULT '', notes TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS helper_units (helper_id INTEGER NOT NULL REFERENCES helpers(id) ON DELETE CASCADE, unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE, PRIMARY KEY (helper_id, unit_id));
CREATE TABLE IF NOT EXISTS helper_attendance (
  id INTEGER PRIMARY KEY, helper_id INTEGER NOT NULL REFERENCES helpers(id) ON DELETE CASCADE, date TEXT NOT NULL, in_at TEXT, out_at TEXT, guard TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS parking_slots (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL, kind TEXT DEFAULT 'Car',
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL, vehicle_no TEXT DEFAULT '', notes TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS amenities (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT '', open_from TEXT DEFAULT '06:00', open_to TEXT DEFAULT '22:00',
  charge REAL DEFAULT 0, charge_per TEXT DEFAULT 'booking', deposit REAL DEFAULT 0, needs_approval INTEGER DEFAULT 1, max_hours REAL DEFAULT 0, active INTEGER DEFAULT 1, rules TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY, amenity_id INTEGER NOT NULL REFERENCES amenities(id) ON DELETE CASCADE, tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  booked_by TEXT DEFAULT '', date TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, people INTEGER DEFAULT 0, purpose TEXT DEFAULT '',
  status TEXT DEFAULT 'pending', charge REAL DEFAULT 0, charge_id INTEGER, note TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS charges (
  id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, date TEXT NOT NULL, amount REAL NOT NULL, note TEXT DEFAULT '',
  source TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now','localtime')));
`);

// ---------- vacant unit listings & photos ----------
db.exec(`CREATE TABLE IF NOT EXISTS unit_photos (
  id INTEGER PRIMARY KEY, unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE, file TEXT NOT NULL, caption TEXT DEFAULT '',
  sort INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now','localtime')))`);
for (const [c, d] of Object.entries({ kind: "TEXT DEFAULT ''", size_sqft: 'REAL DEFAULT 0', floor: "TEXT DEFAULT ''", furnishing: "TEXT DEFAULT ''",
  available_from: 'TEXT', listing_desc: "TEXT DEFAULT ''", features: "TEXT DEFAULT ''", preferred: "TEXT DEFAULT ''", show_listing: 'INTEGER DEFAULT 1' })) addColumn('units', c, d);

// ---------- furniture & fittings, inspections, agreements, vendors, maintenance calendar ----------
db.exec(`
CREATE TABLE IF NOT EXISTS unit_items (
  id INTEGER PRIMARY KEY, unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE, room TEXT DEFAULT 'General', name TEXT NOT NULL,
  qty INTEGER DEFAULT 1, condition TEXT DEFAULT 'good', value REAL DEFAULT 0, photo TEXT, notes TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS inspections (
  id INTEGER PRIMARY KEY, tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE, unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('move_in','move_out')), date TEXT NOT NULL, status TEXT DEFAULT 'draft', meter_reading REAL, keys TEXT DEFAULT '',
  notes TEXT DEFAULT '', done_by TEXT DEFAULT '', signed_at TEXT, sign_name TEXT DEFAULT '', tenant_comment TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS inspection_items (
  id INTEGER PRIMARY KEY, inspection_id INTEGER NOT NULL REFERENCES inspections(id) ON DELETE CASCADE, item_id INTEGER, room TEXT DEFAULT 'General',
  name TEXT NOT NULL, qty INTEGER DEFAULT 1, condition TEXT DEFAULT 'good', note TEXT DEFAULT '', photos TEXT DEFAULT '[]', deduction REAL DEFAULT 0, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS agreements (
  id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, data TEXT NOT NULL, start TEXT, end TEXT,
  created_by TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS vendors (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT DEFAULT '', trade TEXT DEFAULT 'Other', area TEXT DEFAULT '', rate_note TEXT DEFAULT '',
  rating INTEGER DEFAULT 0, notes TEXT DEFAULT '', active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS maint_tasks (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT DEFAULT 'Other', property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL, vendor_id INTEGER REFERENCES vendors(id) ON DELETE SET NULL,
  frequency TEXT DEFAULT 'yearly', every_days INTEGER DEFAULT 0, next_due TEXT NOT NULL, remind_days INTEGER DEFAULT 7, est_cost REAL DEFAULT 0,
  notes TEXT DEFAULT '', active INTEGER DEFAULT 1, last_reminded TEXT, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS maint_logs (
  id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES maint_tasks(id) ON DELETE CASCADE, done_on TEXT NOT NULL, cost REAL DEFAULT 0,
  note TEXT DEFAULT '', photo TEXT, done_by TEXT DEFAULT '', vendor_id INTEGER, expense_id INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')));
`);
addColumn('agreements', 'status', "TEXT DEFAULT 'final'"); // draft = can still be edited; final = locked
addColumn('agreements', 'finalised_at', 'TEXT');
addColumn('agreements', 'updated_at', 'TEXT');
// Self check-in in the tenant app (details, photo, ID, house rules)
addColumn('tenants', 'checkin_at', 'TEXT');
addColumn('tenants', 'rules_accepted_at', 'TEXT');
addColumn('units', 'reserved_until', 'TEXT'); // token paid on the website: held until this date
// Notice to leave
addColumn('tenants', 'notice_on', 'TEXT');
addColumn('tenants', 'leaving_on', 'TEXT');
addColumn('tenants', 'notice_reason', 'TEXT');
addColumn('tenants', 'notice_by', 'TEXT');
// Meter reading taken before the bill it belongs to exists: kept here and put on that bill when it is made
addColumn('tenants', 'next_reading', 'REAL');
addColumn('tenants', 'next_reading_on', 'TEXT');
// Combined units: several units (e.g. Shop 1 + Shop 2) joined into one rentable unit; split back later
addColumn('units', 'merged_into', 'INTEGER'); // set on each part: the combined unit it belongs to
addColumn('units', 'combined', 'INTEGER DEFAULT 0'); // 1 = this unit is made of other units
addColumn('units', 'archived', 'INTEGER DEFAULT 0'); // a combined unit that was split again (kept for history)
addColumn('unit_items', 'origin_unit_id', 'INTEGER'); // furniture moved into a combined unit, and where it came from
addColumn('unit_photos', 'origin_unit_id', 'INTEGER');
// Same person renting more than one unit: one tenancy per unit, all sharing a group_id and one login
addColumn('tenants', 'group_id', 'INTEGER');
addColumn('sessions', 'tenant_id', 'INTEGER'); // which of their units a tenant is looking at
addColumn('agreements', 'tenant_ids', "TEXT DEFAULT ''"); // all tenancies (units) one agreement covers
addColumn('agreements', 'source', "TEXT DEFAULT 'app'"); // app = made in Kiraya; upload = PDF / scan of an agreement made outside
addColumn('agreements', 'file', 'TEXT');
addColumn('agreements', 'note', "TEXT DEFAULT ''");
addColumn('tickets', 'vendor_id', 'INTEGER REFERENCES vendors(id) ON DELETE SET NULL');
addColumn('expenses', 'vendor_id', 'INTEGER REFERENCES vendors(id) ON DELETE SET NULL');

// ---------- unit owners (flats/shops in the building owned by other people) ----------
db.exec(`CREATE TABLE IF NOT EXISTS landlords (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT DEFAULT '', email TEXT DEFAULT '', upi_id TEXT DEFAULT '', upi_name TEXT DEFAULT '',
  address TEXT DEFAULT '', notes TEXT DEFAULT '', active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now','localtime')))`);
addColumn('units', 'landlord_id', 'INTEGER REFERENCES landlords(id) ON DELETE SET NULL');
if (!db.prepare("SELECT sql FROM sqlite_master WHERE name = 'users'").get().sql.includes("'landlord'")) {
  db.pragma('foreign_keys = OFF');
  db.exec(`BEGIN;
    CREATE TABLE users_new (id INTEGER PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('owner','tenant','staff','landlord')), name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL, tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
      staff_id INTEGER REFERENCES staff(id) ON DELETE CASCADE, landlord_id INTEGER REFERENCES landlords(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT (datetime('now','localtime')));
    INSERT INTO users_new (id, role, name, phone, pass_hash, tenant_id, staff_id, created_at) SELECT id, role, name, phone, pass_hash, tenant_id, staff_id, created_at FROM users;
    DROP TABLE users; ALTER TABLE users_new RENAME TO users; COMMIT;`);
  db.pragma('foreign_keys = ON');
}

const PERMS = ['rent', 'tenants', 'repairs', 'salary', 'expenses', 'gate'];
/** What a unit owner may do — always limited to their own units. */
const LANDLORD_PERMS = ['rent', 'tenants', 'repairs', 'expenses'];

const DEFAULT_SETTINGS = {
  business_name: 'My Rentals',
  owner_name: '',
  owner_phone: '',
  notice_days: '30', tenant_notice: '1', checkin: '1', house_rules: '', website: '0', website_tagline: '', website_about: '', website_phone: '', website_facilities: '', website_map: '', token_amount: '0', reserve_days: '7', brand_color: '', logo: '',
  owner_email: '', smtp_host: 'smtp.gmail.com', smtp_port: '465', smtp_user: '', smtp_pass: '',
  upi_id: '',
  upi_name: '',
  rent_in_advance: '1', // 1 = a month's bill is due BEFORE that month starts
  default_due_day: '25',
  bill_lead_days: '7',
  gdrive_client_id: '',
  gdrive_client_secret: '',
  gdrive_refresh_token: '',
  gdrive_folder_id: '',
  gdrive_auto: 'daily', // daily | weekly | off
  gdrive_keep: '30',
  gdrive_last_backup: '',
  gdrive_last_error: '',
  elec_rate: '8',
  late_fee_type: 'flat', // flat | percent | per_day | none
  late_fee_amount: '200',
  late_fee_cap: '1000',
  grace_days: '3',
  auto_generate: '1',
  app_link: 'https://github.com/bdlnaredi/kiraya/releases/latest/download/Kiraya.apk',
  receipt_footer: 'Thank you!',
  agreement_clauses: '', // blank = Kiraya's standard clauses
  agreement_city: '',
  agreement_law: 'rajasthan', // rajasthan | mta | general
  push_service_account: '', // Firebase service account JSON (never sent to the browser)
  visitor_approval: 'guests', // all | guests | none — whose entry the tenant must approve
  tenant_features: '', // building features tenants can see, e.g. 'visitors,notices'. Empty = owner & staff only
};

function getSettings() {
  const s = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) s[r.key] = r.value;
  return s;
}
function setSettings(obj) {
  const st = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const tx = db.transaction((o) => { for (const [k, v] of Object.entries(o)) if (k in DEFAULT_SETTINGS) st.run(k, String(v ?? '')); });
  tx(obj);
}

/** Building features that can be hidden from tenants (owner & staff always have them). */
const TENANT_FEATURES = ['visitors', 'notices', 'polls', 'board', 'bookings', 'helpers', 'parking', 'sos', 'vacancies'];
const tenantFeatureOn = (f) => (getSettings().tenant_features || '').split(',').includes(f);

module.exports = { db, DATA_DIR, getSettings, setSettings, PERMS, LANDLORD_PERMS, PROFILE_COLS, TENANT_FEATURES, tenantFeatureOn };
