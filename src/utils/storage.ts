import { AiSettings, AttemptResult, InProgressSession, Paper } from '../types'

const DB_NAME = 'parikshalab_db'
const DB_VERSION = 1

const STORES = {
  PAPERS: 'papers',
  ATTEMPTS: 'attempts',
  SESSIONS: 'sessions',
} as const

const AI_SETTINGS_PREFIX = 'parikshalab_ai_settings_v2:'
const LEGACY_AI_SETTINGS_KEY = 'parikshalab_ai_settings_v1'
const BOOKMARKS_KEY = 'parikshalab_bookmarks_v1'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORES.PAPERS)) {
        db.createObjectStore(STORES.PAPERS, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(STORES.ATTEMPTS)) {
        db.createObjectStore(STORES.ATTEMPTS, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(STORES.SESSIONS)) {
        db.createObjectStore(STORES.SESSIONS, { keyPath: 'paperId' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openDb()
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly')
      const req = tx.objectStore(storeName).getAll()
      req.onsuccess = () => resolve((req.result || []) as T[])
      req.onerror = () => reject(req.error)
    })
  } catch {
    return []
  }
}

async function putInStore<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    tx.objectStore(storeName).put(value)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function deleteFromStore(storeName: string, key: string): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    tx.objectStore(storeName).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function loadPapers(): Promise<Paper[]> {
  const list = await getAllFromStore<Paper>(STORES.PAPERS)
  return list.sort((a, b) => b.createdAt - a.createdAt)
}

export async function savePaper(paper: Paper): Promise<void> {
  await putInStore(STORES.PAPERS, paper)
}

export async function removePaper(paperId: string): Promise<void> {
  await deleteFromStore(STORES.PAPERS, paperId)
}

export async function loadAttempts(): Promise<AttemptResult[]> {
  const list = await getAllFromStore<AttemptResult>(STORES.ATTEMPTS)
  return list.sort((a, b) => b.completedAt - a.completedAt)
}

export async function saveAttempt(attempt: AttemptResult): Promise<void> {
  await putInStore(STORES.ATTEMPTS, attempt)
}

export async function removeAttempt(attemptId: string): Promise<void> {
  await deleteFromStore(STORES.ATTEMPTS, attemptId)
}

export async function loadSessions(): Promise<InProgressSession[]> {
  const list = await getAllFromStore<InProgressSession>(STORES.SESSIONS)
  return list.sort((a, b) => b.lastUpdatedAt - a.lastUpdatedAt)
}

export async function saveSession(session: InProgressSession): Promise<void> {
  await putInStore(STORES.SESSIONS, session)
}

export async function removeSession(paperId: string): Promise<void> {
  await deleteFromStore(STORES.SESSIONS, paperId)
}

export function defaultAiSettings(): AiSettings {
  return {
    provider: 'gemini',
    apiKey: '',
    model: 'gemini-3.5-flash-lite',
    baseUrl: '',
    fallback: {
      enabled: false,
      provider: 'groq',
      apiKey: '',
      model: 'llama-3.3-70b-versatile',
      baseUrl: '',
    },
  }
}

export function loadAiSettings(scope = 'guest'): AiSettings {
  try {
    const raw =
      localStorage.getItem(AI_SETTINGS_PREFIX + scope) ||
      (scope === 'guest' ? localStorage.getItem(LEGACY_AI_SETTINGS_KEY) : null)
    if (raw) {
      const parsed = JSON.parse(raw) as AiSettings
      // Auto-upgrade legacy deprecated gemini-2.5-flash to gemini-3.5-flash-lite
      const upgradedModel =
        parsed.provider === 'gemini' && (!parsed.model || parsed.model === 'gemini-2.5-flash')
          ? 'gemini-3.5-flash-lite'
          : parsed.model
      return {
        ...defaultAiSettings(),
        ...parsed,
        model: upgradedModel,
        fallback: {
          ...defaultAiSettings().fallback!,
          ...(parsed.fallback || {}),
        },
      }
    }
  } catch {
    // ignore
  }
  return defaultAiSettings()
}

export function saveAiSettings(settings: AiSettings, scope = 'guest'): void {
  try {
    localStorage.setItem(AI_SETTINGS_PREFIX + scope, JSON.stringify(settings))
  } catch {
    // ignore
  }
}

export function loadBookmarks(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export function saveBookmarks(map: Record<string, boolean>): void {
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(map))
  } catch {
    // ignore
  }
}
