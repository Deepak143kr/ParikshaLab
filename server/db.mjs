import fs from 'node:fs'
import path from 'node:path'

/**
 * Dual-mode database adapter for ParikshaLab:
 * - If DATABASE_URL is set -> uses PostgreSQL (Neon / Supabase / Render Postgres) for permanent cloud storage!
 * - Otherwise -> uses built-in Node SQLite (node:sqlite) for zero-config local development.
 */
export async function createDatabase({ dataDir, isProd }) {
  const databaseUrl = (process.env.DATABASE_URL || '').trim()

  if (databaseUrl) {
    const { default: pg } = await import('pg')
    const isLocalHost = /@(localhost|127\.0\.0\.1)[:/]/i.test(databaseUrl)
    const pool = new pg.Pool({
      connectionString: databaseUrl,
      ssl: isLocalHost ? false : { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30000,
    })

    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        email TEXT NOT NULL,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at BIGINT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (LOWER(username));
      CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (LOWER(email));

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at BIGINT NOT NULL,
        expires_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS papers (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        data_json TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, id)
      );

      CREATE TABLE IF NOT EXISTS attempts (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        paper_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        completed_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, id)
      );

      CREATE TABLE IF NOT EXISTS paused_sessions (
        paper_id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        data_json TEXT NOT NULL,
        last_updated_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, paper_id)
      );
    `)

    return {
      kind: 'postgres',
      persistent: true,
      displayPath: 'Cloud PostgreSQL (Neon/Postgres)',
      async cleanupExpiredSessions(now) {
        await pool.query('DELETE FROM sessions WHERE expires_at < $1', [now])
      },
      async countUsers() {
        const res = await pool.query('SELECT COUNT(*)::int AS count FROM users')
        return res.rows[0]?.count ?? 0
      },
      async findUserByUsernameOrEmail(username, email) {
        const res = await pool.query(
          'SELECT id, username, email, display_name, password_hash, created_at FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2) LIMIT 1',
          [username, email]
        )
        const r = res.rows[0]
        return r ? { ...r, created_at: Number(r.created_at) } : null
      },
      async createUser({ id, username, email, displayName, passwordHash, createdAt }) {
        await pool.query(
          'INSERT INTO users (id, username, email, display_name, password_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
          [id, username, email, displayName, passwordHash, createdAt]
        )
      },
      async createSession({ tokenHash, userId, createdAt, expiresAt }) {
        await pool.query(
          'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4)',
          [tokenHash, userId, createdAt, expiresAt]
        )
      },
      async getSessionUser(tokenHash) {
        const res = await pool.query(
          `SELECT u.id, u.username, u.email, u.display_name, u.created_at, s.expires_at
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1
           LIMIT 1`,
          [tokenHash]
        )
        const r = res.rows[0]
        if (!r) return null
        return {
          ...r,
          created_at: Number(r.created_at),
          expires_at: Number(r.expires_at),
        }
      },
      async deleteSession(tokenHash) {
        await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash])
      },
      async getUserData(userId) {
        const [pRes, aRes, sRes] = await Promise.all([
          pool.query('SELECT data_json FROM papers WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
          pool.query('SELECT data_json FROM attempts WHERE user_id = $1 ORDER BY completed_at DESC', [userId]),
          pool.query('SELECT data_json FROM paused_sessions WHERE user_id = $1 ORDER BY last_updated_at DESC', [userId]),
        ])
        return {
          papers: pRes.rows.map((r) => JSON.parse(r.data_json)),
          attempts: aRes.rows.map((r) => JSON.parse(r.data_json)),
          sessions: sRes.rows.map((r) => JSON.parse(r.data_json)),
        }
      },
      async clearUserData(userId) {
        await Promise.all([
          pool.query('DELETE FROM papers WHERE user_id = $1', [userId]),
          pool.query('DELETE FROM attempts WHERE user_id = $1', [userId]),
          pool.query('DELETE FROM paused_sessions WHERE user_id = $1', [userId]),
        ])
      },
      async upsertPaper(userId, paperId, dataJson, createdAt, updatedAt) {
        await pool.query(
          `INSERT INTO papers (id, user_id, data_json, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, id) DO UPDATE SET data_json = EXCLUDED.data_json, updated_at = EXCLUDED.updated_at`,
          [paperId, userId, dataJson, createdAt, updatedAt]
        )
      },
      async deletePaper(userId, paperId) {
        await pool.query('DELETE FROM papers WHERE user_id = $1 AND id = $2', [userId, paperId])
        await pool.query('DELETE FROM paused_sessions WHERE user_id = $1 AND paper_id = $2', [userId, paperId])
      },
      async upsertAttempt(userId, attId, paperId, dataJson, completedAt) {
        await pool.query(
          `INSERT INTO attempts (id, user_id, paper_id, data_json, completed_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, id) DO UPDATE SET data_json = EXCLUDED.data_json`,
          [attId, userId, paperId, dataJson, completedAt]
        )
      },
      async deleteAttempt(userId, attId) {
        await pool.query('DELETE FROM attempts WHERE user_id = $1 AND id = $2', [userId, attId])
      },
      async upsertPausedSession(userId, paperId, dataJson, lastUpdatedAt) {
        await pool.query(
          `INSERT INTO paused_sessions (paper_id, user_id, data_json, last_updated_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id, paper_id) DO UPDATE SET data_json = EXCLUDED.data_json, last_updated_at = EXCLUDED.last_updated_at`,
          [paperId, userId, dataJson, lastUpdatedAt]
        )
      },
      async deletePausedSession(userId, paperId) {
        await pool.query('DELETE FROM paused_sessions WHERE user_id = $1 AND paper_id = $2', [userId, paperId])
      },
      async close() {
        await pool.end()
      },
    }
  }

  // Fallback: Local SQLite (for offline / local dev without DATABASE_URL)
  const { DatabaseSync } = await import('node:sqlite')
  fs.mkdirSync(dataDir, { recursive: true })
  const dbPath = path.join(dataDir, 'parikshalab.sqlite')
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS papers (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      paper_id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      completed_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS paused_sessions (
      paper_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      last_updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, paper_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `)

  const isCustomDataDir = Boolean(process.env.DATA_DIR)

  return {
    kind: 'sqlite',
    persistent: isCustomDataDir || !isProd,
    displayPath: isProd ? 'SQLite database (server)' : 'data/parikshalab.sqlite',
    async cleanupExpiredSessions(now) {
      db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now)
    },
    async countUsers() {
      return db.prepare('SELECT COUNT(*) AS count FROM users').get().count
    },
    async findUserByUsernameOrEmail(username, email) {
      return (
        db
          .prepare(
            'SELECT id, username, email, display_name, password_hash, created_at FROM users WHERE username = ? OR email = ?'
          )
          .get(username, email) || null
      )
    },
    async createUser({ id, username, email, displayName, passwordHash, createdAt }) {
      db.prepare(
        'INSERT INTO users (id, username, email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, username, email, displayName, passwordHash, createdAt)
    },
    async createSession({ tokenHash, userId, createdAt, expiresAt }) {
      db.prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
      ).run(tokenHash, userId, createdAt, expiresAt)
    },
    async getSessionUser(tokenHash) {
      return (
        db
          .prepare(
            `SELECT u.id, u.username, u.email, u.display_name, u.created_at, s.expires_at
             FROM sessions s
             JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = ?`
          )
          .get(tokenHash) || null
      )
    },
    async deleteSession(tokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash)
    },
    async getUserData(userId) {
      const papers = db
        .prepare('SELECT data_json FROM papers WHERE user_id = ? ORDER BY created_at DESC')
        .all(userId)
        .map((r) => JSON.parse(r.data_json))
      const attempts = db
        .prepare('SELECT data_json FROM attempts WHERE user_id = ? ORDER BY completed_at DESC')
        .all(userId)
        .map((r) => JSON.parse(r.data_json))
      const sessions = db
        .prepare('SELECT data_json FROM paused_sessions WHERE user_id = ? ORDER BY last_updated_at DESC')
        .all(userId)
        .map((r) => JSON.parse(r.data_json))
      return { papers, attempts, sessions }
    },
    async clearUserData(userId) {
      db.prepare('DELETE FROM papers WHERE user_id = ?').run(userId)
      db.prepare('DELETE FROM attempts WHERE user_id = ?').run(userId)
      db.prepare('DELETE FROM paused_sessions WHERE user_id = ?').run(userId)
    },
    async upsertPaper(userId, paperId, dataJson, createdAt, updatedAt) {
      db.prepare(
        `INSERT INTO papers (id, user_id, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
      ).run(paperId, userId, dataJson, createdAt, updatedAt)
    },
    async deletePaper(userId, paperId) {
      db.prepare('DELETE FROM papers WHERE user_id = ? AND id = ?').run(userId, paperId)
      db.prepare('DELETE FROM paused_sessions WHERE user_id = ? AND paper_id = ?').run(userId, paperId)
    },
    async upsertAttempt(userId, attId, paperId, dataJson, completedAt) {
      db.prepare(
        `INSERT INTO attempts (id, user_id, paper_id, data_json, completed_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, id) DO UPDATE SET data_json = excluded.data_json`
      ).run(attId, userId, paperId, dataJson, completedAt)
    },
    async deleteAttempt(userId, attId) {
      db.prepare('DELETE FROM attempts WHERE user_id = ? AND id = ?').run(userId, attId)
    },
    async upsertPausedSession(userId, paperId, dataJson, lastUpdatedAt) {
      db.prepare(
        `INSERT INTO paused_sessions (paper_id, user_id, data_json, last_updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, paper_id) DO UPDATE SET data_json = excluded.data_json, last_updated_at = excluded.last_updated_at`
      ).run(paperId, userId, dataJson, lastUpdatedAt)
    },
    async deletePausedSession(userId, paperId) {
      db.prepare('DELETE FROM paused_sessions WHERE user_id = ? AND paper_id = ?').run(userId, paperId)
    },
    async close() {
      db.close()
    },
  }
}
