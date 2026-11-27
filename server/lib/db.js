'use strict';

const fs = require('node:fs');
const path = require('node:path');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (error) {
  throw new Error(
    'Модуль node:sqlite недоступен. Нужен Node.js 22.5+ (в старых версиях — запуск с флагом --experimental-sqlite).'
  );
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  daily_limit INTEGER NOT NULL DEFAULT 5,
  status TEXT NOT NULL DEFAULT 'active',
  plan TEXT NOT NULL DEFAULT 'free',
  unlimited INTEGER NOT NULL DEFAULT 0,
  plan_expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  guest_session_id TEXT,
  title TEXT NOT NULL,
  source_text TEXT NOT NULL,
  source_format TEXT NOT NULL DEFAULT 'paste',
  char_count INTEGER NOT NULL,
  seo_keys TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  style_id TEXT,
  tone_params TEXT,
  seo_keys TEXT,
  seo_report TEXT,
  result_text TEXT NOT NULL,
  model TEXT,
  prompt_version TEXT,
  is_current INTEGER NOT NULL DEFAULT 1,
  uniqueness_percent REAL,
  uniqueness_status TEXT,
  uniqueness_provider TEXT,
  uniqueness_checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS uniqueness_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  similarity_percent REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS uniqueness_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'textru',
  status TEXT NOT NULL DEFAULT 'pending',
  text_uid TEXT,
  error_code TEXT,
  error_message TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS generation_jobs (
  id TEXT PRIMARY KEY,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  guest_session_id TEXT,
  style_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'rewrite',
  seo_keys TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  progress INTEGER NOT NULL DEFAULT 0,
  processed INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  version_id INTEGER REFERENCES versions(id) ON DELETE SET NULL,
  error_code TEXT,
  error_message TEXT,
  provider TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS fact_check_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  entities_found TEXT NOT NULL DEFAULT '[]',
  entities_missing TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'ok',
  checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS usage_counters (
  session_key TEXT NOT NULL,
  date TEXT NOT NULL,
  generations_used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (session_key, date)
);

CREATE TABLE IF NOT EXISTS consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT,
  type TEXT NOT NULL,
  accepted_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS styles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  instructions TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_versions_document ON versions(document_id);
CREATE INDEX IF NOT EXISTS idx_sources_version ON uniqueness_sources(version_id);
CREATE INDEX IF NOT EXISTS idx_checks_version ON uniqueness_checks(version_id);
CREATE INDEX IF NOT EXISTS idx_jobs_document ON generation_jobs(document_id);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON generation_jobs(status);
CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(user_id, guest_session_id);
CREATE INDEX IF NOT EXISTS idx_facts_version ON fact_check_reports(version_id);
`;

const STYLE_SEED = [
  [
    'expert',
    'Экспертный',
    'Точно, аргументированно, без воды',
    'Пиши точно и аргументированно, как профильный эксперт. Термины оставляй, но поясняй в скобках при первом употреблении. Структурируй: тезис → обоснование. Без разговорных оборотов, без воды и без эмодзи.',
  ],
  [
    'business',
    'Деловой',
    'Сухо, по делу, вежливо',
    'Пиши сухо, по делу, вежливо. Короткие абзацы, нейтральная лексика, никакого сленга и эмодзи. Избегай канцелярита, но сохраняй официальный тон.',
  ],
  [
    'conversational',
    'Разговорный',
    'Как рассказывают коллеге',
    'Пиши так, как рассказывают коллеге: живой ритм, короткие предложения, можно обращаться к читателю и задавать вопросы. Без канцелярита и штампов, но без панибратства.',
  ],
  [
    'simple',
    'Простой и понятный',
    'Объясняет сложное простыми словами',
    'Объясняй сложное простыми словами: заменяй термины бытовыми формулировками, дроби длинные предложения, убирай вводные конструкции. Смысл не упрощай — только форму.',
  ],
  [
    'friendly',
    'Дружелюбный',
    'Тёплый, поддерживающий тон',
    'Пиши тепло и поддерживающе, на «вы». Мягкие формулировки, акцент на «мы вместе», допустимы умеренные эмодзи (не больше двух на текст). Не сюсюкай.',
  ],
];

/**
 * Добавляет колонку, если её ещё нет: базы, созданные до появления
 * тарифов, получают новые поля без потери данных.
 */
function ensureColumn(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (columns.some((item) => item.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

function migrate(db) {
  ensureColumn(db, 'users', 'plan', "TEXT NOT NULL DEFAULT 'free'");
  ensureColumn(db, 'users', 'unlimited', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'users', 'plan_expires_at', 'TEXT');
}

function openDatabase(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new DatabaseSync(filePath);
  db.exec(SCHEMA);
  migrate(db);

  const insertStyle = db.prepare(
    `INSERT INTO styles (id, name, description, instructions, sort_order)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       instructions = excluded.instructions,
       sort_order = excluded.sort_order`
  );
  STYLE_SEED.forEach((row, index) => insertStyle.run(row[0], row[1], row[2], row[3], index));

  return db;
}

module.exports = { openDatabase };
