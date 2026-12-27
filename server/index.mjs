import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDatabase } from './db.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')
const DEFAULT_DATA_DIR = path.join(ROOT_DIR, 'data')
const DATA_DIR = path.resolve(process.env.DATA_DIR || DEFAULT_DATA_DIR)
const DIST_DIR = path.join(ROOT_DIR, 'dist')
const PORT = Number(process.env.PORT || 3001)
const HOST = process.env.HOST || '0.0.0.0'
const IS_PROD = process.env.NODE_ENV === 'production'

const SESSION_COOKIE = 'parikshalab_sid'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
const MAX_BODY_BYTES = 25 * 1024 * 1024 // 25 MB for papers with cropped diagram images

const db = await createDatabase({ dataDir: DATA_DIR, isProd: IS_PROD })

// Clean expired sessions periodically
const cleanupSessions = () => {
  db.cleanupExpiredSessions(Date.now()).catch(() => {})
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

async function createSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex')
  const now = Date.now()
  await db.createSession({
    tokenHash: hashToken(token),
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  })
  setSessionCookie(req, res, token)
}

async function getAuthenticatedUser(req) {
  const cookies = parseCookies(req)
  const token = cookies[SESSION_COOKIE]
  if (!token) return null
  const tokenHash = hashToken(token)
  const row = await db.getSessionUser(tokenHash)
  if (!row || row.expires_at < Date.now()) {
    if (row) await db.deleteSession(tokenHash)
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

async function requireUser(req, res) {
  const user = await getAuthenticatedUser(req)
  if (!user) {
    sendJson(res, 401, { error: 'Please sign in to access saved account data.' })
    return null
  }
  return user
}

async function handleApi(req, res, urlObj) {
  const { pathname } = urlObj
  const method = req.method || 'GET'

  try {
    if (pathname === '/api/health' && (method === 'GET' || method === 'HEAD')) {
      if (method === 'HEAD') {
        res.writeHead(200)
        res.end()
        return
      }
      const userCount = await db.countUsers()
      sendJson(res, 200, {
        ok: true,
        storage: db.kind,
        persistent: db.persistent,
        dbPath: db.displayPath,
        users: userCount,
      })
      return
    }

    // AUTH
    if (pathname === '/api/auth/me' && method === 'GET') {
      const user = await getAuthenticatedUser(req)
      sendJson(res, 200, { user })
      return
    }

    if (pathname === '/api/auth/register' && method === 'POST') {
      const body = await readJsonBody(req)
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

      const existing = await db.findUserByUsernameOrEmail(username, email)
      if (existing) {
        if (existing.email.toLowerCase() === email) {
          sendJson(res, 409, { error: 'An account with that email already exists.' })
        } else {
          sendJson(res, 409, { error: 'That username is already taken. Try another one.' })
        }
        return
      }

      const id = `usr_${crypto.randomBytes(10).toString('hex')}`
      const now = Date.now()
      await db.createUser({
        id,
        username,
        email,
        displayName,
        passwordHash: hashPassword(password),
        createdAt: now,
      })
      await createSession(req, res, id)
      sendJson(res, 201, {
        user: { id, username, email, displayName, createdAt: now },
      })
      return
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await readJsonBody(req)
      const identifier = String(body.identifier || body.email || body.username || '').trim()
      const password = String(body.password || '')
      if (!identifier || !password) {
        sendJson(res, 400, { error: 'Enter your username/email and password.' })
        return
      }
      const row = await db.findUserByUsernameOrEmail(identifier, identifier.toLowerCase())
      if (!row || !verifyPassword(password, row.password_hash)) {
        sendJson(res, 401, { error: 'Invalid username/email or password.' })
        return
      }
      await createSession(req, res, row.id)
      sendJson(res, 200, {
        user: {
          id: row.id,
          username: row.username,
          email: row.email,
          displayName: row.display_name,
          createdAt: row.created_at,
        },
      })
      return
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const cookies = parseCookies(req)
      const token = cookies[SESSION_COOKIE]
      if (token) await db.deleteSession(hashToken(token))
      clearSessionCookie(req, res)
      sendJson(res, 200, { ok: true })
      return
    }

    // USER DATA
    if (pathname === '/api/data' && method === 'GET') {
      const user = await requireUser(req, res)
      if (!user) return
      const data = await db.getUserData(user.id)
      sendJson(res, 200, data)
      return
    }

    if (pathname === '/api/data' && method === 'DELETE') {
      const user = await requireUser(req, res)
      if (!user) return
      await db.clearUserData(user.id)
      sendJson(res, 200, { ok: true })
      return
    }

    if (pathname === '/api/sync/import' && method === 'POST') {
      const user = await requireUser(req, res)
      if (!user) return
      const body = await readJsonBody(req)
      const papers = Array.isArray(body.papers) ? body.papers : []
      const attempts = Array.isArray(body.attempts) ? body.attempts : []
      const sessions = Array.isArray(body.sessions) ? body.sessions : []
      const now = Date.now()
      const imported = { papers: 0, attempts: 0, sessions: 0 }

      for (const p of papers) {
        if (!p?.id || p.isSample) continue
        await db.upsertPaper(user.id, String(p.id), JSON.stringify(p), Number(p.createdAt || now), now)
        imported.papers++
      }
      for (const a of attempts) {
        if (!a?.id) continue
        await db.upsertAttempt(
          user.id,
          String(a.id),
          String(a.paperId || ''),
          JSON.stringify(a),
          Number(a.completedAt || now)
        )
        imported.attempts++
      }
      for (const s of sessions) {
        if (!s?.paperId) continue
        await db.upsertPausedSession(user.id, String(s.paperId), JSON.stringify(s), Number(s.lastUpdatedAt || now))
        imported.sessions++
      }
      sendJson(res, 200, { ok: true, imported })
      return
    }

    // Papers CRUD
    const paperMatch = pathname.match(/^\/api\/papers\/([^/]+)$/)
    if (paperMatch) {
      const user = await requireUser(req, res)
      if (!user) return
      const paperId = decodeURIComponent(paperMatch[1])
      if (method === 'PUT') {
        const paper = await readJsonBody(req)
        const now = Date.now()
        await db.upsertPaper(user.id, paperId, JSON.stringify(paper), Number(paper.createdAt || now), now)
        sendJson(res, 200, { ok: true })
        return
      }
      if (method === 'DELETE') {
        await db.deletePaper(user.id, paperId)
        sendJson(res, 200, { ok: true })
        return
      }
    }

    // Attempts CRUD
    const attMatch = pathname.match(/^\/api\/attempts\/([^/]+)$/)
    if (attMatch) {
      const user = await requireUser(req, res)
      if (!user) return
      const attId = decodeURIComponent(attMatch[1])
      if (method === 'PUT') {
        const att = await readJsonBody(req)
        await db.upsertAttempt(
          user.id,
          attId,
          String(att.paperId || ''),
          JSON.stringify(att),
          Number(att.completedAt || Date.now())
        )
        sendJson(res, 200, { ok: true })
        return
      }
      if (method === 'DELETE') {
        await db.deleteAttempt(user.id, attId)
        sendJson(res, 200, { ok: true })
        return
      }
    }

    // Paused Sessions CRUD
    const sessMatch = pathname.match(/^\/api\/paused\/([^/]+)$/)
    if (sessMatch) {
      const user = await requireUser(req, res)
      if (!user) return
      const paperId = decodeURIComponent(sessMatch[1])
      if (method === 'PUT') {
        const s = await readJsonBody(req)
        await db.upsertPausedSession(user.id, paperId, JSON.stringify(s), Number(s.lastUpdatedAt || Date.now()))
        sendJson(res, 200, { ok: true })
        return
      }
      if (method === 'DELETE') {
        await db.deletePausedSession(user.id, paperId)
        sendJson(res, 200, { ok: true })
        return
      }
    }

    sendJson(res, 404, { error: 'API endpoint not found' })
  } catch (err) {
    console.error('API error:', pathname, err)
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal server error' })
  }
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
  console.log(`ParikshaLab server running on http://${HOST}:${PORT} (DB: ${db.kind} — ${db.displayPath})`)
})

function shutdown(signal) {
  console.log(`${signal} received, closing server and database...`)
  server.close(async () => {
    try {
      await db.close()
    } catch {
      // ignore
    }
    process.exit(0)
  })
  setTimeout(() => process.exit(0), 5000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
