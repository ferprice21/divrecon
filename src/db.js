'use strict';
// Opens the file-backed SQLite database, applies the schema and makes sure the
// fictional accounts exist. Used by the server and by the setup scripts.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..');
const DEFAULT_DB_FILE = path.join(ROOT, 'data', 'divrecon.db');
const SCHEMA_FILE = path.join(ROOT, 'db', 'schema.sql');
const SAMPLE_FILE = path.join(ROOT, 'data', 'sample-data.json');

function resolveDbFile() {
  return process.env.DB_FILE ? path.resolve(process.env.DB_FILE) : DEFAULT_DB_FILE;
}

function openDatabase(file = resolveDbFile()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('foreign_keys = ON');   // off by default in SQLite: must be set per connection
  db.exec(fs.readFileSync(SCHEMA_FILE, 'utf8'));
  ensureAccounts(db);
  return db;
}

function loadSampleData() {
  return JSON.parse(fs.readFileSync(SAMPLE_FILE, 'utf8'));
}

function ensureAccounts(db) {
  const { accounts } = loadSampleData();
  const insert = db.prepare('INSERT OR IGNORE INTO accounts (code, name) VALUES (?, ?)');
  db.transaction(() => accounts.forEach((a) => insert.run(a.code, a.name)))();
}

module.exports = { openDatabase, resolveDbFile, loadSampleData };
