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

const PERMS = ['rent', 'tenants', 'repairs', 'salary', 'expenses', 'gate'];

const DEFAULT_SETTINGS = {
  business_name: 'My Rentals',
  owner_name: '',
  owner_phone: '',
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
  visitor_approval: 'guests', // all | guests | none — whose entry the tenant must approve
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

module.exports = { db, DATA_DIR, getSettings, setSettings, PERMS, PROFILE_COLS };
