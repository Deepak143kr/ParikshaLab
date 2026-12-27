import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')
const DEFAULT_DATA_DIR = path.join(ROOT_DIR, 'data')
const DATA_DIR = path.resolve(process.env.DATA_DIR || DEFAULT_DATA_DIR)
const DB_PATH = path.join(DATA_DIR, 'parikshalab.sqlite')
const DIST_DIR = path.join(ROOT_DIR, 'dist')
const PORT = Number(process.env.PORT || 3001)
const HOST = process.env.HOST || '0.0.0.0'
const IS_PROD = process.env.NODE_ENV === 'production'
const IS_CUSTOM_DATA_DIR = DATA_DIR !== DEFAULT_DATA_DIR

const SESSION_COOKIE = 'parikshalab_sid'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
const MAX_BODY_BYTES = 25 * 1024 * 1024 // 25 MB for papers with cropped diagram images

fs.mkdirSync(DATA_DIR, { recursive: true })

const db = new DatabaseSync(DB_PATH)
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

// Clean expired sessions periodically
const cleanupSessions = () => {
  try {
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())
  } catch {
    // ignore
  }
}
cleanupSessions()
setInterval(cleanupSessions, 60 * 60 * 1000).unref()

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${derived}`
}

function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt:')) return false
  const parts = stored.split(':')
  if (parts.length !== 3) return false
  const [, salt, hexHash] = parts
  const expected = Buffer.from(hexHash, 'hex')
  const actual = crypto.scryptSync(password, salt, expected.length)
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function parseCookies(req) {
  const out = {}
  const header = req.headers.cookie
  if (!header) return out
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    out[k] = decodeURIComponent(v)
  }
  return out
}

function isHttpsRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
  return proto === 'https'
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...extraHeaders,
  })
  res.end(body)
}

function setSessionCookie(req, res, token) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000)
  const secureFlag = isHttpsRequest(req) ? '; Secure' : ''
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureFlag}`
  )
}

function clearSessionCookie(req, res) {
  const secureFlag = isHttpsRequest(req) ? '; Secure' : ''
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`
  )
}

function createSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex')
  const now = Date.now()
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(hashToken(token), userId, now, now + SESSION_TTL_MS)
  setSessionCookie(req, res, token)
}

function getAuthenticatedUser(req) {
  const cookies = parseCookies(req)
  const token = cookies[SESSION_COOKIE]
  if (!token) return null
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.email, u.display_name, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(hashToken(token))
  if (!row || row.expires_at < Date.now()) {
    if (row) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
    return null
  }
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    createdAt: row.created_at,
  }
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request payload too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
}

function serveStatic(req, res, pathname) {
  if (!fs.existsSync(DIST_DIR)) {
    sendJson(res, 404, { error: 'Frontend build not found. Run npm run dev:all or npm run build.' })
    return
  }
  const safePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  let filePath = path.resolve(DIST_DIR, safePath)
  if (!filePath.startsWith(DIST_DIR + path.sep) && filePath !== DIST_DIR) {
    res.writeHead(403)
    res.end('Forbidden')
    return
  }
  let isFallback = false
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html')
    isFallback = true
  }
  const ext = path.extname(filePath).toLowerCase()
  const isHashedAsset = !isFallback && pathname.startsWith('/assets/')
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  fs.createReadStream(filePath).pipe(res)
}

function requireUser(req, res) {
  const user = getAuthenticatedUser(req)
  if (!user) {
    sendJson(res, 401, { error: 'Please sign in to access saved account data.' })
    return null
  }
  return user
}

function handleApi(req, res, urlObj) {
  const { pathname } = urlObj
  const method = req.method || 'GET'

  if (pathname === '/api/health' && (method === 'GET' || method === 'HEAD')) {
    const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count
    if (method === 'HEAD') {
      res.writeHead(200)
      res.end()
      return true
    }
    sendJson(res, 200, {
      ok: true,
      storage: 'sqlite',
      persistent: IS_CUSTOM_DATA_DIR || !IS_PROD,
      dbPath: IS_PROD ? 'SQLite database (server)' : 'data/parikshalab.sqlite',
      users: userCount,
    })
    return true
  }

  // AUTH
  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = getAuthenticatedUser(req)
    sendJson(res, 200, { user })
    return true
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    readJsonBody(req)
      .then((body) => {
        const username = String(body.username || '').trim()
        const email = String(body.email || '').trim().toLowerCase()
        const password = String(body.password || '')
        const displayName = String(body.displayName || username).trim() || username

        if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) {
          sendJson(res, 400, { error: 'Username must be 3–30 characters (letters, numbers, _, ., -).' })
          return
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          sendJson(res, 400, { error: 'Please enter a valid email address.' })
          return
        }
        if (password.length < 6) {
          sendJson(res, 400, { error: 'Password must be at least 6 characters long.' })
          return
        }

        const existingUser = db
          .prepare('SELECT id, username, email FROM users WHERE username = ? OR email = ?')
          .get(username, email)
        if (existingUser) {
          if (existingUser.email.toLowerCase() === email) {
            sendJson(res, 409, { error: 'An account with that email already exists.' })
          } else {
            sendJson(res, 409, { error: 'That username is already taken. Try another one.' })
          }
          return
        }

        const id = `usr_${crypto.randomBytes(10).toString('hex')}`
        const now = Date.now()
        db.prepare(
          `INSERT INTO users (id, username, email, display_name, password_hash, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(id, username, email, displayName, hashPassword(password), now)

        createSession(req, res, id)
        sendJson(res, 201, {
          user: { id, username, email, displayName, createdAt: now },
        })
      })
      .catch((err) => sendJson(res, 400, { error: err.message }))
    return true
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    readJsonBody(req)
      .then((body) => {
        const identifier = String(body.identifier || body.email || body.username || '').trim()
        const password = String(body.password || '')
        if (!identifier || !password) {
          sendJson(res, 400, { error: 'Enter your username/email and password.' })
          return
        }
        const row = db
          .prepare(
            'SELECT id, username, email, display_name, password_hash, created_at FROM users WHERE email = ? OR username = ?'
          )
          .get(identifier.toLowerCase(), identifier)
        if (!row || !verifyPassword(password, row.password_hash)) {
          sendJson(res, 401, { error: 'Invalid username/email or password.' })
          return
        }
        createSession(req, res, row.id)
        sendJson(res, 200, {
          user: {
            id: row.id,
            username: row.username,
            email: row.email,
            displayName: row.display_name,
            createdAt: row.created_at,
          },
        })
      })
      .catch((err) => sendJson(res, 400, { error: err.message }))
    return true
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const cookies = parseCookies(req)
    const token = cookies[SESSION_COOKIE]
    if (token) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
    }
    clearSessionCookie(req, res)
    sendJson(res, 200, { ok: true })
    return true
  }

  // USER DATA
  if (pathname === '/api/data' && method === 'GET') {
    const user = requireUser(req, res)
    if (!user) return true
    const papers = db
      .prepare('SELECT data_json FROM papers WHERE user_id = ? ORDER BY created_at DESC')
      .all(user.id)
      .map((r) => JSON.parse(r.data_json))
    const attempts = db
      .prepare('SELECT data_json FROM attempts WHERE user_id = ? ORDER BY completed_at DESC')
      .all(user.id)
      .map((r) => JSON.parse(r.data_json))
    const sessions = db
      .prepare('SELECT data_json FROM paused_sessions WHERE user_id = ? ORDER BY last_updated_at DESC')
      .all(user.id)
      .map((r) => JSON.parse(r.data_json))
    sendJson(res, 200, { papers, attempts, sessions })
    return true
  }

  if (pathname === '/api/data' && method === 'DELETE') {
    const user = requireUser(req, res)
    if (!user) return true
    db.prepare('DELETE FROM papers WHERE user_id = ?').run(user.id)
    db.prepare('DELETE FROM attempts WHERE user_id = ?').run(user.id)
    db.prepare('DELETE FROM paused_sessions WHERE user_id = ?').run(user.id)
    sendJson(res, 200, { ok: true })
    return true
  }

  if (pathname === '/api/sync/import' && method === 'POST') {
    const user = requireUser(req, res)
    if (!user) return true
    readJsonBody(req)
      .then((body) => {
        const papers = Array.isArray(body.papers) ? body.papers : []
        const attempts = Array.isArray(body.attempts) ? body.attempts : []
        const sessions = Array.isArray(body.sessions) ? body.sessions : []
        const now = Date.now()
        const upsertPaper = db.prepare(
          `INSERT INTO papers (id, user_id, data_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
        )
        const upsertAttempt = db.prepare(
          `INSERT INTO attempts (id, user_id, paper_id, data_json, completed_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, id) DO UPDATE SET data_json = excluded.data_json`
        )
        const upsertSession = db.prepare(
          `INSERT INTO paused_sessions (paper_id, user_id, data_json, last_updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, paper_id) DO UPDATE SET data_json = excluded.data_json, last_updated_at = excluded.last_updated_at`
        )
        let imported = { papers: 0, attempts: 0, sessions: 0 }
        for (const p of papers) {
          if (!p?.id || p.isSample) continue
          upsertPaper.run(String(p.id), user.id, JSON.stringify(p), Number(p.createdAt || now), now)
          imported.papers++
        }
        for (const a of attempts) {
          if (!a?.id) continue
          upsertAttempt.run(String(a.id), user.id, String(a.paperId || ''), JSON.stringify(a), Number(a.completedAt || now))
          imported.attempts++
        }
        for (const s of sessions) {
          if (!s?.paperId) continue
          upsertSession.run(String(s.paperId), user.id, JSON.stringify(s), Number(s.lastUpdatedAt || now))
          imported.sessions++
        }
        sendJson(res, 200, { ok: true, imported })
      })
      .catch((err) => sendJson(res, 400, { error: err.message }))
    return true
  }

  // Papers CRUD
  const paperMatch = pathname.match(/^\/api\/papers\/([^/]+)$/)
  if (paperMatch) {
    const user = requireUser(req, res)
    if (!user) return true
    const paperId = decodeURIComponent(paperMatch[1])
    if (method === 'PUT') {
      readJsonBody(req)
        .then((paper) => {
          const now = Date.now()
          db.prepare(
            `INSERT INTO papers (id, user_id, data_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(user_id, id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
          ).run(paperId, user.id, JSON.stringify(paper), Number(paper.createdAt || now), now)
          sendJson(res, 200, { ok: true })
        })
        .catch((err) => sendJson(res, 400, { error: err.message }))
      return true
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM papers WHERE user_id = ? AND id = ?').run(user.id, paperId)
      db.prepare('DELETE FROM paused_sessions WHERE user_id = ? AND paper_id = ?').run(user.id, paperId)
      sendJson(res, 200, { ok: true })
      return true
    }
  }

  // Attempts CRUD
  const attMatch = pathname.match(/^\/api\/attempts\/([^/]+)$/)
  if (attMatch) {
    const user = requireUser(req, res)
    if (!user) return true
    const attId = decodeURIComponent(attMatch[1])
    if (method === 'PUT') {
      readJsonBody(req)
        .then((att) => {
          db.prepare(
            `INSERT INTO attempts (id, user_id, paper_id, data_json, completed_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(user_id, id) DO UPDATE SET data_json = excluded.data_json`
          ).run(attId, user.id, String(att.paperId || ''), JSON.stringify(att), Number(att.completedAt || Date.now()))
          sendJson(res, 200, { ok: true })
        })
        .catch((err) => sendJson(res, 400, { error: err.message }))
      return true
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM attempts WHERE user_id = ? AND id = ?').run(user.id, attId)
      sendJson(res, 200, { ok: true })
      return true
    }
  }

  // Paused Sessions CRUD
  const sessMatch = pathname.match(/^\/api\/paused\/([^/]+)$/)
  if (sessMatch) {
    const user = requireUser(req, res)
    if (!user) return true
    const paperId = decodeURIComponent(sessMatch[1])
    if (method === 'PUT') {
      readJsonBody(req)
        .then((s) => {
          db.prepare(
            `INSERT INTO paused_sessions (paper_id, user_id, data_json, last_updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(user_id, paper_id) DO UPDATE SET data_json = excluded.data_json, last_updated_at = excluded.last_updated_at`
          ).run(paperId, user.id, JSON.stringify(s), Number(s.lastUpdatedAt || Date.now()))
          sendJson(res, 200, { ok: true })
        })
        .catch((err) => sendJson(res, 400, { error: err.message }))
      return true
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM paused_sessions WHERE user_id = ? AND paper_id = ?').run(user.id, paperId)
      sendJson(res, 200, { ok: true })
      return true
    }
  }

  sendJson(res, 404, { error: 'API endpoint not found' })
  return true
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  if (urlObj.pathname.startsWith('/api/')) {
    handleApi(req, res, urlObj)
    return
  }
  serveStatic(req, res, urlObj.pathname)
})

server.listen(PORT, HOST, () => {
  console.log(`ParikshaLab server running on http://${HOST}:${PORT} (SQLite: ${DB_PATH})`)
})

function shutdown(signal) {
  console.log(`${signal} received, closing server and SQLite database...`)
  server.close(() => {
    try {
      db.close()
    } catch {
      // ignore
    }
    process.exit(0)
  })
  setTimeout(() => process.exit(0), 5000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
