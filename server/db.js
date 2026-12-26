import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
fs.mkdirSync(DATA_DIR, { recursive: true });
export const db = new DatabaseSync(path.join(DATA_DIR, 'assent.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000;
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY, wallet TEXT UNIQUE NOT NULL, free_used INTEGER NOT NULL DEFAULT 0, bonus INTEGER NOT NULL DEFAULT 0, suspended INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS agents(id TEXT PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, name TEXT NOT NULL, key_hash TEXT UNIQUE, key_hint TEXT, created INTEGER NOT NULL, revoked INTEGER);
CREATE TABLE IF NOT EXISTS mandates(id TEXT PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, agent TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, wallet TEXT NOT NULL, contract INTEGER NOT NULL DEFAULT 0, limits TEXT NOT NULL, created INTEGER NOT NULL, stopped INTEGER, start_block INTEGER NOT NULL, nonce INTEGER NOT NULL, nonce_block INTEGER NOT NULL, passport TEXT, passport_ok INTEGER, share TEXT UNIQUE);
CREATE UNIQUE INDEX IF NOT EXISTS one_active ON mandates(wallet) WHERE stopped IS NULL;
CREATE TABLE IF NOT EXISTS asks(id TEXT PRIMARY KEY, mandate TEXT NOT NULL REFERENCES mandates(id) ON DELETE CASCADE, kind TEXT NOT NULL, action TEXT NOT NULL, reason TEXT, answer TEXT NOT NULL, rules TEXT NOT NULL, problem TEXT, message TEXT NOT NULL, ai TEXT NOT NULL, price REAL, state TEXT, used INTEGER, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS asks_m ON asks(mandate, created);
CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS actions(id INTEGER PRIMARY KEY, mandate TEXT NOT NULL REFERENCES mandates(id) ON DELETE CASCADE, hash TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, usd REAL NOT NULL DEFAULT 0, block INTEGER NOT NULL, ts INTEGER NOT NULL, label TEXT, ask TEXT, UNIQUE(mandate, hash));
CREATE INDEX IF NOT EXISTS actions_m ON actions(mandate, ts);
CREATE TABLE IF NOT EXISTS days(mandate TEXT NOT NULL REFERENCES mandates(id) ON DELETE CASCADE, day TEXT NOT NULL, open REAL NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY(mandate, day));
CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY, payer TEXT NOT NULL, value TEXT NOT NULL, mandate TEXT NOT NULL, status TEXT NOT NULL, tx TEXT, ask TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, ts INTEGER, action TEXT, detail TEXT);`);

const cache = new Map();
const q = (s) => { let p = cache.get(s); if (!p) cache.set(s, (p = db.prepare(s))); return p; };
export const one = (s, ...a) => q(s).get(...a);
export const all = (s, ...a) => q(s).all(...a);
export const run = (s, ...a) => q(s).run(...a);

let depth = 0;
export function tx(fn) {
  if (depth) return fn();
  db.exec('BEGIN IMMEDIATE'); depth++;
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { depth--; }
}
export const getSetting = (k, d) => { const r = one('SELECT v FROM settings WHERE k=?', k); return r ? JSON.parse(r.v) : d; };
export const setSetting = (k, v) => run('INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v));
export const audit = (a, d = '') => run('INSERT INTO audit(ts,action,detail) VALUES(?,?,?)', Date.now(), a, String(d).slice(0, 500));
export function account(w) {
  w = w.toLowerCase();
  run('INSERT OR IGNORE INTO accounts(wallet,created) VALUES(?,?)', w, Date.now());
  return one('SELECT * FROM accounts WHERE wallet=?', w);
}
