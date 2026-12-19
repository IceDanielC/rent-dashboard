import Database from 'better-sqlite3'
import { dataFile } from './storage'
import fs from 'fs'

const DB_PATH = dataFile('rent.db')
const CSV_PATH = dataFile('rent_records.csv')

let _db: Database.Database | null = null

export function getDb(): Database.Database {
  if (_db) return _db
  const db = new Database(DB_PATH, { timeout: 5000 })
  db.pragma('journal_mode = WAL')
  try {
    db.transaction(() => initDb(db)).immediate()
  } catch (e) {
    db.close()
    throw e
  }
  _db = db
  return _db
}

function initDb(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS records (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      msg_time      TEXT,
      msg_type      TEXT,
      order_no      TEXT UNIQUE,
      item_name     TEXT,
      wear_level    TEXT,
      wear_value    REAL,
      income        REAL,
      actual_income REAL,
      lease_days    INTEGER,
      order_status  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_msg_time    ON records(msg_time);
    CREATE INDEX IF NOT EXISTS idx_msg_type    ON records(msg_type);
    CREATE INDEX IF NOT EXISTS idx_wear_level  ON records(wear_level);
    CREATE INDEX IF NOT EXISTS idx_order_status ON records(order_status);
    CREATE INDEX IF NOT EXISTS idx_item_name   ON records(item_name);
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS assets (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      item_name   TEXT NOT NULL,
      wear_value  REAL NOT NULL,
      buy_time    TEXT NOT NULL,
      buy_price   REAL NOT NULL,
      sell_price  REAL NOT NULL DEFAULT 0,
      sell_time   TEXT NOT NULL DEFAULT ''
    );
  `)
  // 兼容旧数据库：若列不存在则补加
  const cols = db.prepare('PRAGMA table_info(assets)').all() as { name: string }[]
  if (!cols.some((c) => c.name === 'sell_price')) {
    db.exec('ALTER TABLE assets ADD COLUMN sell_price REAL NOT NULL DEFAULT 0')
  }
  if (!cols.some((c) => c.name === 'sell_time')) {
    db.exec(`ALTER TABLE assets ADD COLUMN sell_time TEXT NOT NULL DEFAULT ''`)
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS watchlist (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      item_name     TEXT NOT NULL,
      wear          TEXT NOT NULL DEFAULT '',
      watch_price   REAL NOT NULL DEFAULT 0,
      watch_rent    REAL NOT NULL DEFAULT 0,
      template_id   INTEGER,
      created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
  `)
  // 兼容旧数据库：补加 hash_name 列
  const wlCols = db.prepare('PRAGMA table_info(watchlist)').all() as { name: string }[]
  if (!wlCols.some((c) => c.name === 'hash_name')) {
    db.exec("ALTER TABLE watchlist ADD COLUMN hash_name TEXT NOT NULL DEFAULT ''")
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS buy_orders (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no          TEXT UNIQUE NOT NULL,
      commodity_name    TEXT NOT NULL DEFAULT '',
      exterior_name     TEXT NOT NULL DEFAULT '',
      abrade            TEXT NOT NULL DEFAULT '',
      icon_url          TEXT NOT NULL DEFAULT '',
      type_name         TEXT NOT NULL DEFAULT '',
      rarity_name       TEXT NOT NULL DEFAULT '',
      rarity_color      TEXT NOT NULL DEFAULT '',
      total_amount      INTEGER NOT NULL DEFAULT 0,
      finish_order_time INTEGER,
      create_order_time INTEGER,
      seller_user_name  TEXT NOT NULL DEFAULT '',
      synced_at         TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_buy_orders_name   ON buy_orders(commodity_name);
    CREATE INDEX IF NOT EXISTS idx_buy_orders_abrade ON buy_orders(abrade);
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS sell_manual_prices (
      order_no   TEXT PRIMARY KEY,
      buy_price  REAL NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS sell_manual_sell_prices (
      order_no   TEXT PRIMARY KEY,
      sell_price REAL NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS sell_manual_orders (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      commodity_name TEXT NOT NULL,
      exterior_name  TEXT NOT NULL DEFAULT '',
      abrade         TEXT NOT NULL DEFAULT '',
      sell_price_fen INTEGER NOT NULL,
      buy_price_fen  INTEGER NOT NULL DEFAULT 0,
      finish_time    INTEGER NOT NULL,
      created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE IF NOT EXISTS admin_sessions(id TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS job_locks(name TEXT PRIMARY KEY, owner TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS pricing_log(id TEXT PRIMARY KEY, batch TEXT, state TEXT, price TEXT, updated INTEGER);
    CREATE TABLE IF NOT EXISTS price_history(batch TEXT PRIMARY KEY, result TEXT);
    CREATE TABLE IF NOT EXISTS ignored_orders(order_no TEXT PRIMARY KEY, record TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS manual_edits(order_no TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS sync_map(message_id TEXT PRIMARY KEY, order_no TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS platform_sales(order_no TEXT PRIMARY KEY, name TEXT, wear TEXT, time INTEGER, asset_id TEXT);

  `)
  for (const [table, column, type] of [
    ['buy_orders', 'asset_id', 'TEXT'],
    ['records', 'asset_id', 'TEXT'],
    ['assets', 'asset_id', 'TEXT'],
    ['sell_manual_orders', 'cost_known', 'INTEGER'],
  ]) {
    const cols = db.prepare('PRAGMA table_info(' + table + ')').all() as { name: string }[]
    if (!cols.some((c) => c.name === column))
      db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + type)
  }
  db.exec('UPDATE sell_manual_orders SET cost_known=(buy_price_fen>0) WHERE cost_known IS NULL')
  if (db.prepare("SELECT 1 FROM meta WHERE key='seeded'").get()) return
  db.exec("INSERT INTO meta VALUES('seeded','1')")
  // 检查是否已有数据
  const count = (db.prepare('SELECT COUNT(*) as c FROM records').get() as { c: number }).c
  if (count > 0) return

  // 从 CSV 导入
  if (!fs.existsSync(CSV_PATH)) {
    console.warn('CSV 文件不存在:', CSV_PATH)
    return
  }

  const text = fs.readFileSync(CSV_PATH, 'utf-8').replace(/^\uFEFF/, '')
  const lines = text.trim().split('\n')
  if (lines.length < 2) return

  const insert = db.prepare(`
    INSERT OR IGNORE INTO records
      (msg_time, msg_type, order_no, item_name, wear_level, wear_value, income, actual_income, lease_days, order_status)
    VALUES
      (@msg_time, @msg_type, @order_no, @item_name, @wear_level, @wear_value, @income, @actual_income, @lease_days, @order_status)
  `)

  const insertMany = db.transaction((rows: object[]) => {
    for (const row of rows) insert.run(row)
  })

  const rows = lines
    .slice(1)
    .map((line) => {
      const cols = parseCsvLine(line)
      return {
        msg_time: cols[0] ?? '',
        msg_type: cols[1] ?? '',
        order_no: cols[2] ?? '',
        item_name: cols[3] ?? '',
        wear_level: cols[4] ?? '',
        wear_value: parseFloat(cols[5] ?? '0') || 0,
        income: parseFloat(cols[6] ?? '0') || 0,
        actual_income: parseFloat(cols[7] ?? '0') || 0,
        lease_days: parseInt(cols[8] ?? '0') || 0,
        order_status: cols[9] ?? '',
      }
    })
    .filter((r) => r.order_no)

  insertMany(rows)
  console.log(`✓ 从 CSV 导入 ${rows.length} 条记录`)
}

function parseCsvLine(line: string): string[] {
  const cols: string[] = []
  let cur = ''
  let inQ = false
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') {
      inQ = !inQ
    } else if (line[i] === ',' && !inQ) {
      cols.push(cur.trim())
      cur = ''
    } else {
      cur += line[i]
    }
  }
  cols.push(cur.trim())
  return cols
}
