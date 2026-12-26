-- Tradición Performer Inventory — Cloudflare D1 Schema
-- Replaces Google Sheets (Inventory & Profiles) completely

CREATE TABLE IF NOT EXISTS performers (
  email TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pin TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Dancer',
  gender TEXT DEFAULT '',
  excluded INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inventory_items (
  row_index INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  pic_url TEXT DEFAULT '',
  cost TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT '-',
  notes TEXT DEFAULT '',
  assigned TEXT DEFAULT '',
  type TEXT DEFAULT 'General',
  location TEXT DEFAULT '',
  sex TEXT DEFAULT '',
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_inventory_assigned ON inventory_items(assigned);
CREATE INDEX IF NOT EXISTS idx_inventory_item_id ON inventory_items(item_id);
CREATE INDEX IF NOT EXISTS idx_inventory_type ON inventory_items(type);

CREATE TABLE IF NOT EXISTS daily_change_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  item_id TEXT NOT NULL,
  description TEXT NOT NULL,
  field_changed TEXT NOT NULL,
  old_value TEXT NOT NULL,
  new_value TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  digest_sent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_changelog_digest_sent ON daily_change_log(digest_sent);

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS uploaded_images (
  image_key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL DEFAULT 'image/jpeg',
  data_base64 TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
