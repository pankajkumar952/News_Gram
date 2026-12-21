import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  defaultReaderSettings,
  type ReaderSettings,
  type ReaderUser,
} from "@/lib/account";

type UserRow = {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
};

type SessionRow = {
  id: string;
  email: string;
  display_name: string;
  settings_json: string;
};

let connection: DatabaseSync | undefined;

function getDatabase() {
  if (connection) return connection;
  const configuredPath = process.env.DATABASE_PATH || "data/newsroom.sqlite";
  const path = configuredPath === ":memory:"
    ? configuredPath
    : isAbsolute(configuredPath) ? configuredPath : resolve(/* turbopackIgnore: true */ process.cwd(), configuredPath);
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });

  connection = new DatabaseSync(path);
  connection.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      settings_json TEXT NOT NULL
    );
  `);
  return connection;
}

export function findUserByEmail(email: string) {
  return getDatabase().prepare(
    "SELECT id, email, display_name, password_hash FROM users WHERE email = ?",
  ).get(email) as UserRow | undefined;
}

export function createUser(id: string, email: string, displayName: string, passwordHash: string) {
  const db = getDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      "INSERT INTO users (id, email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(id, email, displayName, passwordHash, Date.now());
    db.prepare(
      "INSERT INTO user_settings (user_id, settings_json) VALUES (?, ?)",
    ).run(id, JSON.stringify(defaultReaderSettings));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function createSession(userId: string, tokenHash: string, expiresAt: number) {
  const db = getDatabase();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
  db.prepare(`
    DELETE FROM sessions
    WHERE user_id = ? AND token_hash IN (
      SELECT token_hash FROM sessions
      WHERE user_id = ?
      ORDER BY expires_at DESC
      LIMIT -1 OFFSET 9
    )
  `).run(userId, userId);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
  ).run(tokenHash, userId, expiresAt);
}

export function findSession(tokenHash: string) {
  const row = getDatabase().prepare(`
    SELECT users.id, users.email, users.display_name, user_settings.settings_json
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    JOIN user_settings ON user_settings.user_id = users.id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `).get(tokenHash, Date.now()) as SessionRow | undefined;

  if (!row) {
    getDatabase().prepare("DELETE FROM sessions WHERE token_hash = ? AND expires_at <= ?")
      .run(tokenHash, Date.now());
    return undefined;
  }

  let settings: ReaderSettings;
  try {
    const saved: unknown = JSON.parse(row.settings_json);
    settings = sanitizeSettings(saved);
  } catch (error) {
    console.error("Could not read persisted reader settings:", error);
    settings = defaultReaderSettings;
  }

  return {
    user: { id: row.id, email: row.email, displayName: row.display_name } satisfies ReaderUser,
    settings,
  };
}

export function deleteSession(tokenHash: string) {
  getDatabase().prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}

export function updateReaderSettings(userId: string, input: unknown) {
  const existing = getDatabase().prepare(
    "SELECT settings_json FROM user_settings WHERE user_id = ?",
  ).get(userId) as { settings_json: string } | undefined;
  if (!existing) throw new Error("Reader settings were not found.");

  let current: ReaderSettings;
  try {
    current = sanitizeSettings(JSON.parse(existing.settings_json));
  } catch (error) {
    console.error("Could not read persisted reader settings:", error);
    current = defaultReaderSettings;
  }

  const next = sanitizeSettings({
    ...current,
    ...(typeof input === "object" && input !== null ? input : {}),
  });
  getDatabase().prepare(
    "UPDATE user_settings SET settings_json = ? WHERE user_id = ?",
  ).run(JSON.stringify(next), userId);
  return next;
}

function sanitizeSettings(value: unknown): ReaderSettings {
  const record = typeof value === "object" && value !== null
    ? value as Record<string, unknown>
    : {};
  const interests = Array.isArray(record.interests)
    ? [...new Set(record.interests.filter((item): item is string => typeof item === "string" && item.length <= 40))].slice(0, 12)
    : [];
  const bookmarks = Array.isArray(record.bookmarks)
    ? [...new Set(record.bookmarks.filter((item): item is string => typeof item === "string" && item.length <= 180))].slice(0, 500)
    : [];
  const region = typeof record.preferredRegion === "string" && record.preferredRegion.length <= 100
    ? record.preferredRegion
    : "All India";

  return {
    bookmarks,
    liveAlerts: record.liveAlerts === true,
    interests,
    defaultFeed: record.defaultFeed === "international" ? "international" : "national",
    preferredRegion: region,
  };
}
