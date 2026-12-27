import { useEffect, useState } from 'react'
import {
  AiSettings,
  AppView,
  AttemptResult,
  AuthUser,
  ExamId,
  InProgressSession,
  Paper,
  TestMode,
} from './types'
import { SAMPLE_PAPERS } from './data/samplePapers'
import {
  loadAiSettings,
  loadAttempts,
  loadPapers,
  loadSessions,
  removeAttempt,
  removePaper,
  removeSession,
  saveAiSettings,
  saveAttempt,
  savePaper,
  saveSession,
} from './utils/storage'
import {
  checkBackendHealth,
  clearRemoteData,
  deleteRemoteAttempt,
  deleteRemotePaper,
  deleteRemoteSession,
  fetchAccountData,
  fetchCurrentUser,
  importGuestDataToAccount,
  logoutUser,
  upsertRemoteAttempt,
  upsertRemotePaper,
  upsertRemoteSession,
} from './utils/api'
import { Navbar } from './components/Navbar'
import { DashboardView } from './components/DashboardView'
import { UploadView } from './components/UploadView'
import { PreviewEditorView } from './components/PreviewEditorView'
import { TestEngineView } from './components/TestEngineView'
import { ResultsView } from './components/ResultsView'
import { HistoryView } from './components/HistoryView'
import { SettingsView } from './components/SettingsView'
import { AuthModal } from './components/AuthModal'

function mergeWithSamples(userPapers: Paper[]): Paper[] {
  const sampleIds = new Set(SAMPLE_PAPERS.map((p) => p.id))
  return [...userPapers.filter((p) => !sampleIds.has(p.id)), ...SAMPLE_PAPERS]
}

export function App() {
  const [view, setView] = useState<AppView>('dashboard')
  const [papers, setPapers] = useState<Paper[]>(SAMPLE_PAPERS)
  const [attempts, setAttempts] = useState<AttemptResult[]>([])
  const [sessions, setSessions] = useState<InProgressSession[]>([])

  const [user, setUser] = useState<AuthUser | null>(null)
  const [backendAvailable, setBackendAvailable] = useState(false)
  const [dbPath, setDbPath] = useState<string | undefined>(undefined)
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | null>(null)

  const [aiSettings, setAiSettings] = useState<AiSettings>(() => loadAiSettings('guest'))

  const [uploadPresetExam, setUploadPresetExam] = useState<ExamId | undefined>(undefined)
  const [activePaperId, setActivePaperId] = useState<string | null>(null)
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null)
  const [activeTestConfig, setActiveTestConfig] = useState<{
    paperId: string
    mode: TestMode
    questionIds?: string[]
    isSubAttempt?: boolean
    subAttemptLabel?: string
    resumeSession?: InProgressSession | null
  } | null>(null)

  const [toast, setToast] = useState<string | null>(null)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 3600)
  }

  const loadLocalGuestData = async () => {
    const [storedPapers, storedAttempts, storedSessions] = await Promise.all([
      loadPapers(),
      loadAttempts(),
      loadSessions(),
    ])
    setPapers(mergeWithSamples(storedPapers))
    setAttempts(storedAttempts)
    setSessions(storedSessions)
    setAiSettings(loadAiSettings('guest'))
  }

  const loadSignedInAccountData = async (account: AuthUser) => {
    const data = await fetchAccountData()
    setPapers(mergeWithSamples(data.papers))
    setAttempts(data.attempts)
    setSessions(data.sessions)
    setAiSettings(loadAiSettings(account.id))
  }

  // Initial load: detect SQLite backend + restore session or fallback to guest IndexedDB
  useEffect(() => {
    ;(async () => {
      const health = await checkBackendHealth()
      setBackendAvailable(health.ok)
      setDbPath(health.dbPath)

      if (health.ok) {
        const currentUser = await fetchCurrentUser()
        if (currentUser) {
          setUser(currentUser)
          try {
            await loadSignedInAccountData(currentUser)
            return
          } catch {
            // fallback to guest if fetch fails
          }
        }
      }
      await loadLocalGuestData()
    })()
  }, [])

  const activePaper = papers.find((p) => p.id === activePaperId) || null
  const activeAttempt = attempts.find((a) => a.id === activeAttemptId) || null
  const guestItemCount =
    !user ? papers.filter((p) => !p.isSample).length + attempts.length : 0

  const handleAuthenticated = async (account: AuthUser, shouldImportGuest: boolean) => {
    if (shouldImportGuest) {
      const [localPapers, localAttempts, localSessions] = await Promise.all([
        loadPapers(),
        loadAttempts(),
        loadSessions(),
      ])
      const res = await importGuestDataToAccount({
        papers: localPapers,
        attempts: localAttempts,
        sessions: localSessions,
      })
      showToast(
        `Welcome ${account.displayName}! Synced ${res.imported.papers} papers & ${res.imported.attempts} tests.`
      )
    } else {
      showToast(`Signed in as ${account.displayName} (@${account.username}).`)
    }
    setUser(account)
    await loadSignedInAccountData(account)
  }

  const handleLogout = async () => {
    try {
      await logoutUser()
    } catch {
      // ignore
    }
    setUser(null)
    setActivePaperId(null)
    setActiveAttemptId(null)
    setActiveTestConfig(null)
    setView('dashboard')
    await loadLocalGuestData()
    showToast('Signed out. Switched back to Guest mode.')
  }

  const handlePaperUpdate = async (updated: Paper) => {
    setPapers((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
    if (updated.isSample) return
    if (user) {
      await upsertRemotePaper(updated).catch(() => showToast('Warning: could not sync paper to server.'))
    } else {
      await savePaper(updated)
    }
  }

  const handlePaperReady = async (paper: Paper, launch: 'preview' | 'mock' | 'practice' = 'preview') => {
    setPapers((prev) => [paper, ...prev.filter((p) => p.id !== paper.id)])
    if (user) {
      await upsertRemotePaper(paper).catch(() => showToast('Warning: could not save paper to server.'))
    } else {
      await savePaper(paper)
    }
    setActivePaperId(paper.id)
    showToast(`Imported "${paper.title}" (${paper.questions.length} Qs)`)
    if (launch === 'preview') {
      setView('preview')
    } else {
      handleStartTest(paper, launch)
    }
  }

  const handleBatchPapersAdded = async (newPapers: Paper[]) => {
    setPapers((prev) => [...newPapers, ...prev])
    for (const p of newPapers) {
      if (user) {
        await upsertRemotePaper(p).catch(() => {})
      } else {
        await savePaper(p)
      }
    }
    showToast(`Saved ${newPapers.length} shift papers${user ? ' to your account' : ' locally'}!`)
    setView('dashboard')
  }

  const handleDeletePaper = async (paperId: string) => {
    setPapers((prev) => prev.filter((p) => p.id !== paperId))
    setSessions((prev) => prev.filter((s) => s.paperId !== paperId))
    if (user) {
      await deleteRemotePaper(paperId).catch(() => {})
    } else {
      await removePaper(paperId)
      await removeSession(paperId)
    }
    showToast('Paper removed.')
  }

  const handleStartTest = (
    paper: Paper,
    mode: TestMode,
    questionIds?: string[],
    isSubAttempt?: boolean,
    subAttemptLabel?: string
  ) => {
    setActivePaperId(paper.id)
    setActiveTestConfig({
      paperId: paper.id,
      mode,
      questionIds,
      isSubAttempt,
      subAttemptLabel,
      resumeSession: null,
    })
    setView('test')
  }

  const handleResumeSession = (session: InProgressSession) => {
    const paper = papers.find((p) => p.id === session.paperId)
    if (!paper) return
    setActivePaperId(paper.id)
    setActiveTestConfig({
      paperId: paper.id,
      mode: session.mode,
      questionIds: session.questionIds,
      isSubAttempt: session.isSubAttempt,
      subAttemptLabel: session.subAttemptLabel,
      resumeSession: session,
    })
    setView('test')
  }

  const handleSaveSession = async (session: InProgressSession) => {
    setSessions((prev) => [session, ...prev.filter((s) => s.paperId !== session.paperId)])
    if (user) {
      await upsertRemoteSession(session).catch(() => {})
    } else {
      await saveSession(session)
    }
  }

  const handleDiscardSession = async (paperId: string) => {
    setSessions((prev) => prev.filter((s) => s.paperId !== paperId))
    if (user) {
      await deleteRemoteSession(paperId).catch(() => {})
    } else {
      await removeSession(paperId)
    }
  }

  const handleFinishTest = async (attempt: AttemptResult) => {
    setAttempts((prev) => [attempt, ...prev])
    setSessions((prev) => prev.filter((s) => s.paperId !== attempt.paperId))
    if (user) {
      await upsertRemoteAttempt(attempt).catch(() => showToast('Warning: test save failed.'))
      await deleteRemoteSession(attempt.paperId).catch(() => {})
    } else {
      await saveAttempt(attempt)
      await removeSession(attempt.paperId)
    }
    setActivePaperId(attempt.paperId)
    setActiveAttemptId(attempt.id)
    setActiveTestConfig(null)
    setView('results')
  }

  const handleUpdateAttempt = async (updated: AttemptResult) => {
    setAttempts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
    if (user) {
      await upsertRemoteAttempt(updated).catch(() => {})
    } else {
      await saveAttempt(updated)
    }
  }

  const handleDeleteAttempt = async (attemptId: string) => {
    setAttempts((prev) => prev.filter((a) => a.id !== attemptId))
    if (user) {
      await deleteRemoteAttempt(attemptId).catch(() => {})
    } else {
      await removeAttempt(attemptId)
    }
  }

  const handleClearAllData = async () => {
    if (user) {
      await clearRemoteData().catch(() => {})
    } else {
      const uploaded = papers.filter((p) => !p.isSample)
      for (const p of uploaded) await removePaper(p.id)
      for (const a of attempts) await removeAttempt(a.id)
      for (const s of sessions) await removeSession(s.paperId)
    }
    setPapers(SAMPLE_PAPERS)
    setAttempts([])
    setSessions([])
    showToast('Cleared uploaded papers & history.')
  }

  // Fullscreen CBT test view hides global navbar for authentic focus
  if (view === 'test' && activeTestConfig) {
    const testPaper = papers.find((p) => p.id === activeTestConfig.paperId)
    if (testPaper) {
      return (
        <TestEngineView
          paper={testPaper}
          mode={activeTestConfig.mode}
          questionIds={activeTestConfig.questionIds}
          isSubAttempt={activeTestConfig.isSubAttempt}
          subAttemptLabel={activeTestConfig.subAttemptLabel}
          initialSession={activeTestConfig.resumeSession}
          onSaveSession={handleSaveSession}
          onFinish={handleFinishTest}
          onExit={() => {
            showToast(
              user ? 'Progress saved to your account.' : 'Progress saved locally — resume anytime.'
            )
            setView('dashboard')
          }}
        />
      )
    }
  }

  return (
    <div className="min-h-screen bg-[#f4f6fa] text-slate-900">
      <Navbar
        view={view}
        onNavigate={(v) => {
          if (v === 'upload') setUploadPresetExam(undefined)
          setView(v)
        }}
        aiSettings={aiSettings}
        attemptCount={attempts.length}
        user={user}
        backendAvailable={backendAvailable}
        onOpenAuth={(mode) => setAuthModalMode(mode)}
        onLogout={handleLogout}
      />

      <main className="pb-16">
        {view === 'dashboard' && (
          <DashboardView
            papers={papers}
            attempts={attempts}
            sessions={sessions}
            onUploadClick={(presetId) => {
              setUploadPresetExam(presetId)
              setView('upload')
            }}
            onStartTest={(paper, mode) => handleStartTest(paper, mode)}
            onResumeSession={handleResumeSession}
            onDiscardSession={handleDiscardSession}
            onPreviewPaper={(paper) => {
              setActivePaperId(paper.id)
              setView('preview')
            }}
            onDeletePaper={handleDeletePaper}
            onViewAttempt={(attempt) => {
              setActivePaperId(attempt.paperId)
              setActiveAttemptId(attempt.id)
              setView('results')
            }}
          />
        )}

        {view === 'upload' && (
          <UploadView
            initialExamId={uploadPresetExam}
            onPaperReady={handlePaperReady}
            onBatchPapersAdded={handleBatchPapersAdded}
          />
        )}

        {view === 'preview' && activePaper && (
          <PreviewEditorView
            paper={activePaper}
            aiSettings={aiSettings}
            onUpdatePaper={handlePaperUpdate}
            onStartTest={(p, mode) => handleStartTest(p, mode)}
            onBack={() => setView('dashboard')}
            onOpenSettings={() => setView('settings')}
          />
        )}

        {view === 'results' && activeAttempt && activePaper && (
          <ResultsView
            attempt={activeAttempt}
            paper={activePaper}
            aiSettings={aiSettings}
            onUpdatePaper={handlePaperUpdate}
            onUpdateAttempt={handleUpdateAttempt}
            onReattempt={(qIds, mode, label) => handleStartTest(activePaper, mode, qIds, true, label)}
            onBack={() => setView('dashboard')}
            onOpenSettings={() => setView('settings')}
          />
        )}

        {view === 'history' && (
          <HistoryView
            attempts={attempts}
            onOpenAttempt={(a) => {
              setActivePaperId(a.paperId)
              setActiveAttemptId(a.id)
              setView('results')
            }}
            onDeleteAttempt={handleDeleteAttempt}
          />
        )}

        {view === 'settings' && (
          <SettingsView
            key={user?.id || 'guest'}
            settings={aiSettings}
            onSave={(s) => {
              setAiSettings(s)
              saveAiSettings(s, user?.id || 'guest')
              showToast('AI Solver settings saved.')
            }}
            onClearAllData={handleClearAllData}
            paperCount={papers.filter((p) => !p.isSample).length}
            attemptCount={attempts.length}
            user={user}
            backendAvailable={backendAvailable}
            dbPath={dbPath}
            onOpenAuth={(mode) => setAuthModalMode(mode)}
          />
        )}
      </main>

      {authModalMode && (
        <AuthModal
          initialMode={authModalMode}
          guestItemCount={guestItemCount}
          backendAvailable={backendAvailable}
          onClose={() => setAuthModalMode(null)}
          onAuthenticated={handleAuthenticated}
        />
      )}

      {toast && (
        <div className="no-print fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}

export default App
