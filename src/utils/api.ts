import { AttemptResult, AuthUser, InProgressSession, Paper } from '../types'

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`)
  }
  return data as T
}

export async function checkBackendHealth(): Promise<{ ok: boolean; dbPath?: string }> {
  try {
    return await apiFetch<{ ok: boolean; dbPath?: string }>('/api/health')
  } catch {
    return { ok: false }
  }
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  try {
    const data = await apiFetch<{ user: AuthUser | null }>('/api/auth/me')
    return data.user
  } catch {
    return null
  }
}

export async function registerUser(input: {
  username: string
  email: string
  password: string
  displayName?: string
}): Promise<AuthUser> {
  const data = await apiFetch<{ user: AuthUser }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return data.user
}

export async function loginUser(input: {
  identifier: string
  password: string
}): Promise<AuthUser> {
  const data = await apiFetch<{ user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return data.user
}

export async function logoutUser(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' })
}

export async function fetchAccountData(): Promise<{
  papers: Paper[]
  attempts: AttemptResult[]
  sessions: InProgressSession[]
}> {
  return await apiFetch('/api/data')
}

export async function importGuestDataToAccount(payload: {
  papers: Paper[]
  attempts: AttemptResult[]
  sessions: InProgressSession[]
}): Promise<{ imported: { papers: number; attempts: number; sessions: number } }> {
  return await apiFetch('/api/sync/import', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function upsertRemotePaper(paper: Paper): Promise<void> {
  await apiFetch(`/api/papers/${encodeURIComponent(paper.id)}`, {
    method: 'PUT',
    body: JSON.stringify(paper),
  })
}

export async function deleteRemotePaper(paperId: string): Promise<void> {
  await apiFetch(`/api/papers/${encodeURIComponent(paperId)}`, { method: 'DELETE' })
}

export async function upsertRemoteAttempt(attempt: AttemptResult): Promise<void> {
  await apiFetch(`/api/attempts/${encodeURIComponent(attempt.id)}`, {
    method: 'PUT',
    body: JSON.stringify(attempt),
  })
}

export async function deleteRemoteAttempt(attemptId: string): Promise<void> {
  await apiFetch(`/api/attempts/${encodeURIComponent(attemptId)}`, { method: 'DELETE' })
}

export async function upsertRemoteSession(session: InProgressSession): Promise<void> {
  await apiFetch(`/api/paused/${encodeURIComponent(session.paperId)}`, {
    method: 'PUT',
    body: JSON.stringify(session),
  })
}

export async function deleteRemoteSession(paperId: string): Promise<void> {
  await apiFetch(`/api/paused/${encodeURIComponent(paperId)}`, { method: 'DELETE' })
}

export async function clearRemoteData(): Promise<void> {
  await apiFetch('/api/data', { method: 'DELETE' })
}
