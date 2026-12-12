'use strict';

const fs = require('node:fs');
const path = require('node:path');
const DATABASE = 'rpe.sqlite3';
const KEYS = ['kasutajad.json', 'too/andmed.json'];

function openStorage(dir) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(dir, DATABASE));
  db.exec(`PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS rakenduse_andmed (
      nimi TEXT PRIMARY KEY,
      sisu TEXT NOT NULL CHECK (json_valid(sisu))
    ) STRICT`);
  const get = db.prepare('SELECT sisu FROM rakenduse_andmed WHERE nimi = ?');
  const put = db.prepare('INSERT INTO rakenduse_andmed (nimi, sisu) VALUES (?, ?) ON CONFLICT(nimi) DO UPDATE SET sisu = excluded.sisu');
  return {
    read(key, legacy) {
      const row = get.get(key);
      if (row) return JSON.parse(row.sisu);
      const value = legacy();
      if (value !== null && value !== undefined) put.run(key, JSON.stringify(value));
      return value;
    },
    write(key, value) { put.run(key, JSON.stringify(value)); },
    restore(files) {
      const changes = KEYS.filter(key => files.has(key));
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const key of changes) put.run(key, files.get(key).toString('utf8'));
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  };
}

function backupRows(dir) {
  const file = path.join(dir, DATABASE);
  if (!fs.existsSync(file)) return [];
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare('SELECT nimi, sisu FROM rakenduse_andmed').all()
      .filter(row => KEYS.includes(row.nimi)).map(row => [row.nimi, Buffer.from(row.sisu)]);
  } finally { db.close(); }
}

module.exports = { DATABASE, openStorage, backupRows };
