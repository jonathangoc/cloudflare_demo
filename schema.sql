-- ─────────────────────────────────────────────────────────────────────────────
-- D1 Schema — cf-demo-users database
-- Deploy: wrangler d1 execute cf-demo-users --file=schema.sql
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE,
  -- SHA-256 hex digest of the password.
  -- Production systems MUST use a proper KDF (e.g. bcrypt / Argon2).
  -- Cloudflare Workers do not ship bcrypt; use a WASM port or
  -- offload hashing to a Durable Object that can use Node.js compat.
  password_hash TEXT    NOT NULL,
  email         TEXT,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  last_login    TEXT
);

-- ─── Seed Data ────────────────────────────────────────────────────────────────
-- Passwords are SHA-256 hashes (hex). Compute your own with:
--   echo -n "yourpassword" | sha256sum
--
-- demo  / password123  →  ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f
-- admin / admin123     →  240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9

INSERT OR IGNORE INTO users (username, password_hash, email) VALUES
  ('demo',  'ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f', 'demo@example.com'),
  ('admin', '240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9', 'admin@example.com');
