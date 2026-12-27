import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Flag,
  HelpCircle,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Send,
  Timer,
  XCircle,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react'
import {
  AttemptResult,
  InProgressSession,
  OptionKey,
  Paper,
  Question,
  QuestionResponse,
  QuestionVisitStatus,
  TestMode,
} from '../types'
import { EXAM_PRESETS, formatNegativeMarks } from '../data/exams'
import { buildAttemptResult, formatTime } from '../utils/analytics'

interface TestEngineViewProps {
  paper: Paper
  mode: TestMode
  questionIds?: string[]
  isSubAttempt?: boolean
  subAttemptLabel?: string
  initialSession?: InProgressSession | null
  onSaveSession: (session: InProgressSession) => void
  onFinish: (attempt: AttemptResult) => void
  onExit: () => void
}

function createInitialResponse(): QuestionResponse {
  return {
    selectedOption: null,
    status: 'not-visited',
    timeSpentSeconds: 0,
    visitedCount: 0,
  }
}

export function TestEngineView({
  paper,
  mode,
  questionIds: propQuestionIds,
  isSubAttempt,
  subAttemptLabel,
  initialSession,
  onSaveSession,
  onFinish,
  onExit,
}: TestEngineViewProps) {
  const questionIds = useMemo(
    () =>
      initialSession?.questionIds?.length
        ? initialSession.questionIds
        : propQuestionIds?.length
          ? propQuestionIds
          : paper.questions.map((q) => q.id),
    [initialSession, propQuestionIds, paper.questions]
  )

  const qMap = useMemo(() => new Map(paper.questions.map((q) => [q.id, q])), [paper.questions])
  const questions = useMemo(
    () => questionIds.map((id) => qMap.get(id)).filter((q): q is Question => Boolean(q)),
    [questionIds, qMap]
  )

  const sections = useMemo(() => {
    const names: string[] = []
    for (const q of questions) {
      if (!names.includes(q.section)) names.push(q.section)
    }
    return names
  }, [questions])

  const preset = EXAM_PRESETS[paper.examId] || EXAM_PRESETS.custom
  const isUntimed = mode === 'practice' || paper.durationMinutes === 0
  const durationAllottedSeconds = useMemo(() => {
    if (paper.durationMinutes === 0) return 0
    if (isSubAttempt) {
      return Math.max(120, Math.round(questions.length * ((paper.durationMinutes * 60) / Math.max(1, paper.questions.length))))
    }
    return paper.durationMinutes * 60
  }, [isSubAttempt, questions.length, paper.durationMinutes, paper.questions.length])

  const [startedAt] = useState<number>(initialSession?.startedAt || Date.now())
  const [remainingSeconds, setRemainingSeconds] = useState<number>(
    initialSession?.remainingSeconds ?? durationAllottedSeconds
  )
  const [elapsedActiveSeconds, setElapsedActiveSeconds] = useState<number>(
    initialSession?.elapsedActiveSeconds ?? 0
  )

  const [sectionRemainingSeconds, setSectionRemainingSeconds] = useState<Record<string, number>>(() => {
    if (initialSession?.sectionRemainingSeconds && Object.keys(initialSession.sectionRemainingSeconds).length) {
      return initialSession.sectionRemainingSeconds
    }
    const init: Record<string, number> = {}
    const perSec = Math.round(durationAllottedSeconds / Math.max(1, sections.length))
    for (const s of sections) {
      const bp = paper.sections.find((ps) => ps.name === s)
      init[s] = bp?.durationMinutes && !isSubAttempt ? bp.durationMinutes * 60 : perSec
    }
    return init
  })

  const [lockedSections, setLockedSections] = useState<string[]>(initialSession?.lockedSections || [])
  const [currentIdx, setCurrentIdx] = useState<number>(initialSession?.currentQuestionIndex ?? 0)
  const [responses, setResponses] = useState<Record<string, QuestionResponse>>(() => {
    if (initialSession?.responses) return initialSession.responses
    const init: Record<string, QuestionResponse> = {}
    for (const q of questions) {
      init[q.id] = createInitialResponse()
    }
    if (questions[0]) {
      init[questions[0].id] = {
        ...init[questions[0].id],
        status: 'not-answered',
        visitedCount: 1,
      }
    }
    return init
  })

  const [draftSelection, setDraftSelection] = useState<OptionKey | null>(
    questions[initialSession?.currentQuestionIndex ?? 0]
      ? (initialSession?.responses?.[questions[initialSession?.currentQuestionIndex ?? 0].id]?.selectedOption ?? null)
      : null
  )

  const [paletteOpen, setPaletteOpen] = useState(true)
  const [fontScale, setFontScale] = useState<'sm' | 'base' | 'lg'>('base')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [isPaused, setIsPaused] = useState(false)
  const [showSubmitModal, setShowSubmitModal] = useState(false)
  const [showShortcutsModal, setShowShortcutsModal] = useState(false)

  const finishedRef = useRef(false)
  const currentQ = questions[currentIdx]
  const currentSection = currentQ?.section || sections[0]
  const currentResp = currentQ ? responses[currentQ.id] || createInitialResponse() : createInitialResponse()

  // Keep latest values in refs for auto-save & submit callbacks
  const stateRef = useRef({
    remainingSeconds,
    currentIdx,
    currentSection,
    sectionRemainingSeconds,
    lockedSections,
    responses,
    elapsedActiveSeconds,
  })
  stateRef.current = {
    remainingSeconds,
    currentIdx,
    currentSection,
    sectionRemainingSeconds,
    lockedSections,
    responses,
    elapsedActiveSeconds,
  }

  const finishExam = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    const st = stateRef.current
    // Commit current draft selection if user clicked an option right before time ran out
    const finalResponses = { ...st.responses }
    if (currentQ && draftSelection && !finalResponses[currentQ.id]?.selectedOption) {
      finalResponses[currentQ.id] = {
        ...(finalResponses[currentQ.id] || createInitialResponse()),
        selectedOption: draftSelection,
        status: finalResponses[currentQ.id]?.status === 'marked' ? 'answered-marked' : 'answered',
      }
    }
    const result = buildAttemptResult(
      paper,
      mode,
      startedAt,
      st.elapsedActiveSeconds,
      durationAllottedSeconds,
      finalResponses,
      questionIds,
      isSubAttempt,
      subAttemptLabel
    )
    onFinish(result)
  }, [currentQ, draftSelection, paper, mode, startedAt, durationAllottedSeconds, questionIds, isSubAttempt, subAttemptLabel, onFinish])

  // Main 1-second timer (overall + optional sectional + active per-question time!)
  useEffect(() => {
    if (isPaused || showSubmitModal) return
    const timer = window.setInterval(() => {
      setElapsedActiveSeconds((s) => s + 1)

      // Increment time on current question
      if (currentQ) {
        setResponses((prev) => {
          const cur = prev[currentQ.id] || createInitialResponse()
          return {
            ...prev,
            [currentQ.id]: { ...cur, timeSpentSeconds: cur.timeSpentSeconds + 1 },
          }
        })
      }

      if (mode === 'mock' && paper.durationMinutes > 0) {
        setRemainingSeconds((prev) => {
          if (prev <= 1) {
            window.setTimeout(finishExam, 50)
            return 0
          }
          return prev - 1
        })

        if (paper.sectionalLock && sections.length > 1) {
          setSectionRemainingSeconds((prev) => {
            const left = prev[currentSection] ?? 0
            if (left <= 1) {
              // Lock current section and jump to next unlocked section!
              setLockedSections((ls) => (ls.includes(currentSection) ? ls : [...ls, currentSection]))
              const nextSec = sections.find((s) => s !== currentSection && !lockedSections.includes(s))
              if (nextSec) {
                const targetIdx = questions.findIndex((q) => q.section === nextSec)
                if (targetIdx >= 0) {
                  setCurrentIdx(targetIdx)
                  setDraftSelection(stateRef.current.responses[questions[targetIdx].id]?.selectedOption ?? null)
                }
              } else {
                window.setTimeout(finishExam, 50)
              }
              return { ...prev, [currentSection]: 0 }
            }
            return { ...prev, [currentSection]: left - 1 }
          })
        }
      }
    }, 1000)

    return () => window.clearInterval(timer)
  }, [isPaused, showSubmitModal, currentQ, mode, paper.sectionalLock, sections, currentSection, lockedSections, questions, finishExam])

  // Auto-save paused session every 10 seconds
  useEffect(() => {
    const id = window.setInterval(() => {
      if (finishedRef.current) return
      const st = stateRef.current
      onSaveSession({
        paperId: paper.id,
        mode,
        startedAt,
        remainingSeconds: st.remainingSeconds,
        currentQuestionIndex: st.currentIdx,
        currentSection: st.currentSection,
        sectionRemainingSeconds: st.sectionRemainingSeconds,
        lockedSections: st.lockedSections,
        responses: st.responses,
        questionIds,
        isSubAttempt,
        subAttemptLabel,
        elapsedActiveSeconds: st.elapsedActiveSeconds,
        lastUpdatedAt: Date.now(),
      })
    }, 10000)
    return () => window.clearInterval(id)
  }, [paper.id, mode, startedAt, questionIds, isSubAttempt, subAttemptLabel, onSaveSession])

  const goToIndex = useCallback(
    (nextIdx: number, commitDraft = false) => {
      if (nextIdx < 0 || nextIdx >= questions.length) return
      const targetQ = questions[nextIdx]
      if (paper.sectionalLock && lockedSections.includes(targetQ.section)) return

      setResponses((prev) => {
        const next = { ...prev }
        if (currentQ) {
          const cur = next[currentQ.id] || createInitialResponse()
          if (commitDraft) {
            const hasOpt = draftSelection !== null
            next[currentQ.id] = {
              ...cur,
              selectedOption: draftSelection,
              status: hasOpt ? 'answered' : 'not-answered',
            }
          } else if (cur.status === 'not-visited') {
            next[currentQ.id] = { ...cur, status: 'not-answered', visitedCount: cur.visitedCount + 1 }
          }
        }
        const targ = next[targetQ.id] || createInitialResponse()
        if (targ.status === 'not-visited') {
          next[targetQ.id] = { ...targ, status: 'not-answered', visitedCount: targ.visitedCount + 1 }
        } else {
          next[targetQ.id] = { ...targ, visitedCount: targ.visitedCount + 1 }
        }
        return next
      })

      setCurrentIdx(nextIdx)
      setDraftSelection(responses[targetQ.id]?.selectedOption ?? null)
    },
    [questions, paper.sectionalLock, lockedSections, currentQ, draftSelection, responses]
  )

  const handleSelectOption = (key: OptionKey) => {
    setDraftSelection(key)
    if (mode === 'practice' && currentQ) {
      // Practice mode immediately commits & reveals answer!
      setResponses((prev) => ({
        ...prev,
        [currentQ.id]: {
          ...(prev[currentQ.id] || createInitialResponse()),
          selectedOption: key,
          status: 'answered',
        },
      }))
    }
  }

  const handleSaveAndNext = useCallback(() => {
    if (!currentQ) return
    const hasOpt = draftSelection !== null
    setResponses((prev) => ({
      ...prev,
      [currentQ.id]: {
        ...(prev[currentQ.id] || createInitialResponse()),
        selectedOption: draftSelection,
        status: hasOpt ? 'answered' : 'not-answered',
      },
    }))
    if (currentIdx + 1 < questions.length) {
      const nextQ = questions[currentIdx + 1]
      if (!(paper.sectionalLock && lockedSections.includes(nextQ.section))) {
        setCurrentIdx(currentIdx + 1)
        setDraftSelection(responses[nextQ.id]?.selectedOption ?? null)
        setResponses((prev) => {
          const t = prev[nextQ.id] || createInitialResponse()
          if (t.status === 'not-visited') {
            return { ...prev, [nextQ.id]: { ...t, status: 'not-answered', visitedCount: 1 } }
          }
          return prev
        })
      }
    }
  }, [currentQ, draftSelection, currentIdx, questions, paper.sectionalLock, lockedSections, responses])

  const handleMarkAndNext = useCallback(() => {
    if (!currentQ) return
    const hasOpt = draftSelection !== null
    setResponses((prev) => ({
      ...prev,
      [currentQ.id]: {
        ...(prev[currentQ.id] || createInitialResponse()),
        selectedOption: draftSelection,
        status: hasOpt ? 'answered-marked' : 'marked',
      },
    }))
    if (currentIdx + 1 < questions.length) {
      const nextQ = questions[currentIdx + 1]
      if (!(paper.sectionalLock && lockedSections.includes(nextQ.section))) {
        setCurrentIdx(currentIdx + 1)
        setDraftSelection(responses[nextQ.id]?.selectedOption ?? null)
      }
    }
  }, [currentQ, draftSelection, currentIdx, questions, paper.sectionalLock, lockedSections, responses])

  const handleClear = useCallback(() => {
    setDraftSelection(null)
    if (!currentQ) return
    setResponses((prev) => ({
      ...prev,
      [currentQ.id]: {
        ...(prev[currentQ.id] || createInitialResponse()),
        selectedOption: null,
        status: 'not-answered',
      },
    }))
  }, [currentQ])

  const toggleBookmark = () => {
    if (!currentQ) return
    setResponses((prev) => ({
      ...prev,
      [currentQ.id]: {
        ...(prev[currentQ.id] || createInitialResponse()),
        bookmarked: !prev[currentQ.id]?.bookmarked,
      },
    }))
  }

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
        setIsFullscreen(true)
      } else {
        await document.exitFullscreen()
        setIsFullscreen(false)
      }
    } catch {
      // ignore
    }
  }

  const handlePauseAndExit = () => {
    const st = stateRef.current
    onSaveSession({
      paperId: paper.id,
      mode,
      startedAt,
      remainingSeconds: st.remainingSeconds,
      currentQuestionIndex: st.currentIdx,
      currentSection: st.currentSection,
      sectionRemainingSeconds: st.sectionRemainingSeconds,
      lockedSections: st.lockedSections,
      responses: st.responses,
      questionIds,
      isSubAttempt,
      subAttemptLabel,
      elapsedActiveSeconds: st.elapsedActiveSeconds,
      lastUpdatedAt: Date.now(),
    })
    onExit()
  }

  // Keyboard shortcuts for speed
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showSubmitModal || isPaused) return
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      const k = e.key.toUpperCase()
      if (['1', 'A'].includes(k)) handleSelectOption('A')
      else if (['2', 'B'].includes(k)) handleSelectOption('B')
      else if (['3', 'C'].includes(k)) handleSelectOption('C')
      else if (['4', 'D'].includes(k)) handleSelectOption('D')
      else if (k === 'ENTER' || k === 'N') handleSaveAndNext()
      else if (k === 'P') goToIndex(currentIdx - 1)
      else if (k === 'M') handleMarkAndNext()
      else if (k === 'X') handleClear()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  // Counts for palette legend
  const counts = useMemo(() => {
    const c = { answered: 0, notAnswered: 0, notVisited: 0, marked: 0, answeredMarked: 0 }
    for (const q of questions) {
      const st: QuestionVisitStatus = responses[q.id]?.status || 'not-visited'
      if (st === 'answered') c.answered++
      else if (st === 'not-answered') c.notAnswered++
      else if (st === 'marked') c.marked++
      else if (st === 'answered-marked') c.answeredMarked++
      else c.notVisited++
    }
    return c
  }, [questions, responses])

  const practiceStats = useMemo(() => {
    let correct = 0
    let wrong = 0
    for (const q of questions) {
      const sel = responses[q.id]?.selectedOption
      if (sel && q.correctAnswer) {
        if (sel === q.correctAnswer) correct++
        else wrong++
      }
    }
    const total = correct + wrong
    return {
      correct,
      wrong,
      accuracy: total > 0 ? Math.round((correct / total) * 100) : 0,
    }
  }, [questions, responses])

  const practiceRevealed = mode === 'practice' && Boolean(currentResp.selectedOption)
  const timerColor =
    isUntimed
      ? 'text-slate-900 bg-slate-100 border-slate-200'
      : remainingSeconds < 60
        ? 'text-red-700 bg-red-50 border-red-300 animate-pulse'
        : remainingSeconds < 300
          ? 'text-amber-700 bg-amber-50 border-amber-300'
          : 'text-slate-900 bg-slate-100 border-slate-200'

  const textSizeClass = fontScale === 'sm' ? 'text-sm' : fontScale === 'lg' ? 'text-lg' : 'text-[15px]'

  const sectionQuestions = useMemo(
    () => questions.map((q, idx) => ({ q, idx })).filter(({ q }) => q.section === currentSection),
    [questions, currentSection]
  )

  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-900 select-none">
      {/* Authentic CBT Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3 shadow-2xs sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="shrink-0 rounded-md px-2 py-1 text-[10px] font-extrabold text-white"
            style={{ backgroundColor: preset.accentColor }}
          >
            {preset.name}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-xs font-bold text-slate-900 sm:text-sm">
              {subAttemptLabel || paper.title}
            </h1>
            <div className="hidden text-[10px] font-medium text-slate-500 sm:block">
              {mode === 'mock' ? 'Live CBT Mock Mode' : 'Practice Mode (Instant Solutions)'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {mode === 'practice' && (practiceStats.correct + practiceStats.wrong > 0) && (
            <div className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold tabular-nums sm:flex">
              <span className="text-emerald-700">✓ {practiceStats.correct}</span>
              <span className="text-rose-600">✗ {practiceStats.wrong}</span>
              <span className="text-slate-500">{practiceStats.accuracy}%</span>
            </div>
          )}

          {/* Timer */}
          <div className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-bold tabular-nums sm:text-sm ${timerColor}`}>
            <Timer className="h-4 w-4 shrink-0" />
            <span>{isUntimed ? formatTime(elapsedActiveSeconds) : formatTime(remainingSeconds)}</span>
          </div>

          {paper.sectionalLock && mode === 'mock' && (
            <div className="hidden items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-mono text-xs font-bold text-indigo-800 md:flex">
              <Lock className="h-3.5 w-3.5" />
              Sec: {formatTime(sectionRemainingSeconds[currentSection] ?? 0)}
            </div>
          )}

          {/* Font size controls */}
          <div className="hidden items-center rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-bold sm:flex">
            {(['sm', 'base', 'lg'] as const).map((sz, i) => (
              <button
                key={sz}
                onClick={() => setFontScale(sz)}
                className={`px-2 py-1 transition ${
                  fontScale === sz ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-200'
                } ${i === 0 ? 'rounded-l-md' : i === 2 ? 'rounded-r-md' : ''}`}
              >
                {sz === 'sm' ? 'A-' : sz === 'base' ? 'A' : 'A+'}
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowShortcutsModal(true)}
            className="hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 md:inline-flex"
            title="Keyboard shortcuts"
          >
            <HelpCircle className="h-4 w-4" />
          </button>

          <button
            onClick={toggleFullscreen}
            className="hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 sm:inline-flex"
            title="Toggle fullscreen"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            onClick={() => setIsPaused((p) => !p)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Pause className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Pause</span>
          </button>

          <button
            onClick={() => setPaletteOpen((v) => !v)}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
            title="Toggle question palette"
          >
            {paletteOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Section Tabs Bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-slate-200 bg-slate-50 px-3 py-1.5 sm:px-5">
        <div className="flex items-center gap-1.5">
          {sections.map((sec) => {
            const isActive = sec === currentSection
            const isLocked = paper.sectionalLock && lockedSections.includes(sec)
            const secQs = questions.filter((q) => q.section === sec)
            const secAns = secQs.filter((q) => responses[q.id]?.selectedOption).length
            return (
              <button
                key={sec}
                disabled={isLocked}
                onClick={() => {
                  const idx = questions.findIndex((q) => q.section === sec)
                  if (idx >= 0) goToIndex(idx)
                }}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  isLocked
                    ? 'cursor-not-allowed bg-slate-200 text-slate-400'
                    : isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-blue-50'
                }`}
              >
                {isLocked && <Lock className="h-3 w-3" />}
                <span>{sec}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                    isActive ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {secAns}/{secQs.length}
                </span>
              </button>
            )
          })}
        </div>

        <button
          onClick={() => setShowSubmitModal(true)}
          className="hidden shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 sm:inline-flex"
        >
          <Send className="h-3.5 w-3.5" />
          Submit Test
        </button>
      </div>

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Question Canvas */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
          {/* Question Sub-Header */}
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 sm:px-7">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-extrabold text-white tabular-nums">
                Question {currentIdx + 1} of {questions.length}
              </span>
              {currentQ?.topic && (
                <span className="hidden rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 sm:inline">
                  {currentQ.topic}
                </span>
              )}
              {currentQ?.sourceShiftDate && (
                <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  {currentQ.sourceShiftDate}
                </span>
              )}
              <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 tabular-nums">
                +{paper.positiveMarks}
              </span>
              <span className="rounded bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700 tabular-nums">
                {formatNegativeMarks(paper.negativeMarks)}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 font-mono text-xs font-semibold text-slate-600 tabular-nums">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                {formatTime(currentResp.timeSpentSeconds)}
              </span>
              <button
                onClick={toggleBookmark}
                className={`rounded-lg p-1.5 transition ${
                  currentResp.bookmarked
                    ? 'bg-amber-50 text-amber-500'
                    : 'text-slate-400 hover:bg-slate-100 hover:text-amber-500'
                }`}
                title="Bookmark question"
              >
                <Bookmark className={`h-4 w-4 ${currentResp.bookmarked ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>

          {/* Question Body */}
          <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-8 sm:py-7">
            {currentQ ? (
              <div className="mx-auto max-w-3xl space-y-6 select-text">
                <p className={`whitespace-pre-wrap font-medium leading-relaxed text-slate-900 ${textSizeClass}`}>
                  {currentQ.text}
                </p>

                {currentQ.imageDataUrl && (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2 shadow-2xs">
                    <img
                      src={currentQ.imageDataUrl}
                      alt={`Diagram for Question ${currentQ.number}`}
                      className="mx-auto max-h-80 object-contain"
                    />
                  </div>
                )}

                <div className="space-y-3">
                  {currentQ.options.map((opt) => {
                    const isSelected = draftSelection === opt.key
                    const isCorrectKey = currentQ.correctAnswer === opt.key

                    let cardStyle = 'border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/40'
                    let badgeStyle = 'bg-slate-100 text-slate-700'

                    if (practiceRevealed && currentQ.correctAnswer) {
                      if (isCorrectKey) {
                        cardStyle = 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500'
                        badgeStyle = 'bg-emerald-600 text-white'
                      } else if (isSelected && !isCorrectKey) {
                        cardStyle = 'border-red-400 bg-red-50 ring-1 ring-red-400'
                        badgeStyle = 'bg-red-600 text-white'
                      }
                    } else if (isSelected) {
                      cardStyle = 'border-blue-600 bg-blue-50 ring-1 ring-blue-600'
                      badgeStyle = 'bg-blue-600 text-white'
                    }

                    return (
                      <button
                        key={opt.key}
                        onClick={() => handleSelectOption(opt.key)}
                        className={`flex w-full items-center gap-3.5 rounded-xl border p-4 text-left transition ${cardStyle}`}
                      >
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${badgeStyle}`}
                        >
                          {opt.key}
                        </span>
                        <span className={`flex-1 font-medium text-slate-800 ${textSizeClass}`}>{opt.text}</span>
                        {practiceRevealed && currentQ.correctAnswer && isCorrectKey && (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                        )}
                        {practiceRevealed && currentQ.correctAnswer && isSelected && !isCorrectKey && (
                          <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                        )}
                      </button>
                    )
                  })}
                </div>

                {/* Practice Mode Instant Explanation */}
                {practiceRevealed && (
                  <div
                    className={`rounded-2xl border p-4 text-sm ${
                      !currentQ.correctAnswer
                        ? 'border-slate-200 bg-slate-50 text-slate-700'
                        : draftSelection === currentQ.correctAnswer
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                          : 'border-red-200 bg-red-50 text-red-950'
                    }`}
                  >
                    <div className="font-extrabold">
                      {!currentQ.correctAnswer
                        ? 'Answer key not set for this question yet.'
                        : draftSelection === currentQ.correctAnswer
                          ? `Correct! Option ${currentQ.correctAnswer}`
                          : `Incorrect — Correct Answer is Option ${currentQ.correctAnswer}`}
                    </div>
                    {currentQ.explanation && (
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                        <strong className="text-slate-900">
                          {currentQ.shortcut ? 'Smart Approach: ' : 'Solution: '}
                        </strong>
                        {currentQ.explanation}
                      </p>
                    )}
                    {currentQ.shortcut && currentQ.shortcut !== currentQ.explanation && (
                      <p className="mt-1.5 rounded-lg bg-white/70 px-2.5 py-1.5 text-xs font-medium text-indigo-800">
                        <strong>Shortcut: </strong>
                        {currentQ.shortcut}
                      </p>
                    )}
                    {currentQ.extraNote && (
                      <p className="mt-1.5 rounded-lg bg-white/80 px-2.5 py-1.5 text-xs font-medium text-slate-700">
                        <strong className="text-indigo-700">● Revision Note: </strong>
                        {currentQ.extraNote}
                      </p>
                    )}
                    {currentIdx < questions.length - 1 && (
                      <div className="mt-3 flex justify-end">
                        <button
                          onClick={handleSaveAndNext}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-slate-800"
                        >
                          Next Question
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* Authentic Bottom Action Bar */}
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2.5 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleMarkAndNext}
                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-300 bg-purple-50 px-3 py-2 text-xs font-bold text-purple-800 transition hover:bg-purple-100"
              >
                <Flag className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Mark for Review &amp; Next</span>
                <span className="sm:hidden">Mark</span>
              </button>
              <button
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
              >
                <Eraser className="h-3.5 w-3.5" />
                Clear
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                disabled={currentIdx === 0}
                onClick={() => goToIndex(currentIdx - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
                Prev
              </button>
              {currentIdx < questions.length - 1 ? (
                <button
                  onClick={handleSaveAndNext}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700"
                >
                  Save &amp; Next
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  onClick={() => {
                    handleSaveAndNext()
                    setShowSubmitModal(true)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                >
                  <Send className="h-3.5 w-3.5" />
                  Finish &amp; Submit
                </button>
              )}
            </div>
          </footer>
        </main>

        {/* Question Palette Sidebar */}
        {paletteOpen && (
          <aside className="flex w-72 shrink-0 flex-col border-l border-slate-200 bg-slate-50 max-md:fixed max-md:inset-y-0 max-md:right-0 max-md:z-40 max-md:shadow-2xl">
            <div className="border-b border-slate-200 bg-white p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Question Palette
                </h2>
                <button
                  onClick={() => setPaletteOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 md:hidden"
                >
                  <PanelRightClose className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-2 text-[11px] font-medium text-slate-600">
                <div className="flex items-center gap-2">
                  <span className="cbt-badge-answered flex h-6 w-6 shrink-0 items-center justify-center text-[10px] font-bold">
                    {counts.answered}
                  </span>
                  <span>Answered</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="cbt-badge-not-answered flex h-6 w-6 shrink-0 items-center justify-center text-[10px] font-bold">
                    {counts.notAnswered}
                  </span>
                  <span>Not Answered</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="cbt-badge-not-visited flex h-6 w-6 shrink-0 items-center justify-center text-[10px] font-bold">
                    {counts.notVisited}
                  </span>
                  <span>Not Visited</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="cbt-badge-marked flex h-6 w-6 shrink-0 items-center justify-center text-[10px] font-bold">
                    {counts.marked}
                  </span>
                  <span>Marked</span>
                </div>
                <div className="col-span-2 flex items-center gap-2">
                  <span className="cbt-badge-marked relative flex h-6 w-6 shrink-0 items-center justify-center text-[10px] font-bold">
                    {counts.answeredMarked}
                    <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-white bg-emerald-500" />
                  </span>
                  <span>Answered &amp; Marked (Evaluated)</span>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5">
              <div className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {currentSection}
              </div>
              <div className="grid grid-cols-5 gap-2">
                {sectionQuestions.map(({ q, idx }) => {
                  const st = responses[q.id]?.status || 'not-visited'
                  const isCurrent = idx === currentIdx
                  const cls =
                    st === 'answered'
                      ? 'cbt-badge-answered'
                      : st === 'not-answered'
                        ? 'cbt-badge-not-answered'
                        : st === 'marked' || st === 'answered-marked'
                          ? 'cbt-badge-marked'
                          : 'cbt-badge-not-visited'
                  return (
                    <button
                      key={q.id}
                      onClick={() => goToIndex(idx)}
                      className={`relative flex h-9 w-full items-center justify-center text-xs font-bold tabular-nums transition hover:opacity-90 ${cls} ${
                        isCurrent ? 'ring-2 ring-blue-600 ring-offset-2' : ''
                      }`}
                    >
                      {idx + 1}
                      {st === 'answered-marked' && (
                        <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-white bg-emerald-500" />
                      )}
                      {responses[q.id]?.bookmarked && (
                        <span className="absolute -left-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-400" />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="border-t border-slate-200 bg-white p-3.5">
              <button
                onClick={() => setShowSubmitModal(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700"
              >
                <Send className="h-4 w-4" />
                Submit Test
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* Pause Overlay */}
      {isPaused && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600">
              <Pause className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-extrabold text-slate-900">Test Paused</h2>
            <p className="mt-1 text-xs text-slate-500">
              Your timer and progress are frozen. You can resume now or exit and continue later.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                onClick={() => setIsPaused(false)}
                className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
              >
                Resume Test
              </button>
              <button
                onClick={handlePauseAndExit}
                className="w-full rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Save &amp; Exit to Dashboard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-extrabold text-slate-900">Submit Test Summary</h2>
            <p className="mt-1 text-xs text-slate-500">
              Review your attempt count before submitting for final evaluation &amp; full analytics.
            </p>

            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Section</th>
                    <th className="px-2 py-2 text-center">Ans</th>
                    <th className="px-2 py-2 text-center">Unans</th>
                    <th className="px-2 py-2 text-center">Marked</th>
                    <th className="px-2 py-2 text-center">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sections.map((sec) => {
                    const sqs = questions.filter((q) => q.section === sec)
                    const ans = sqs.filter((q) => responses[q.id]?.selectedOption).length
                    const mk = sqs.filter(
                      (q) => responses[q.id]?.status === 'marked' || responses[q.id]?.status === 'answered-marked'
                    ).length
                    return (
                      <tr key={sec}>
                        <td className="px-3 py-2 font-semibold text-slate-800">{sec}</td>
                        <td className="px-2 py-2 text-center font-bold text-emerald-700">{ans}</td>
                        <td className="px-2 py-2 text-center font-bold text-slate-500">{sqs.length - ans}</td>
                        <td className="px-2 py-2 text-center font-bold text-purple-700">{mk}</td>
                        <td className="px-2 py-2 text-center font-bold text-slate-900">{sqs.length}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                onClick={() => setShowSubmitModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Keep Attempting
              </button>
              <button
                onClick={finishExam}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
              >
                Yes, Submit &amp; See Analysis
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Modal */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setShowShortcutsModal(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-extrabold text-slate-900">Keyboard Shortcuts</h3>
            <div className="mt-3 space-y-2 text-xs text-slate-600">
              {[
                ['1–4 or A–D', 'Select option A / B / C / D'],
                ['Enter or N', 'Save & Next'],
                ['P', 'Previous Question'],
                ['M', 'Mark for Review & Next'],
                ['X', 'Clear selected option'],
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between">
                  <kbd className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800 ring-1 ring-slate-200">
                    {k}
                  </kbd>
                  <span>{desc}</span>
                </div>
              ))}
            </div>
            <button
              onClick={() => setShowShortcutsModal(false)}
              className="mt-4 w-full rounded-lg bg-slate-900 py-2 text-xs font-bold text-white"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
