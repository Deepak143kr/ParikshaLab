import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Bookmark,
  CheckCircle2,
  Clock,
  Download,
  FileKey2,
  Loader2,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  XCircle,
  Zap,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AiSettings, AttemptResult, OptionKey, Paper, Question, TestMode } from '../types'
import { EXAM_PRESETS, formatNegativeMarks } from '../data/exams'
import {
  computeAnalytics,
  exportAttemptCsv,
  formatSecondsShort,
  formatTime,
} from '../utils/analytics'
import { parseAnswerKeyText } from '../utils/pdfParser'
import { explainSingleQuestion, solveQuestionsWithAi } from '../utils/aiSolver'

interface ResultsViewProps {
  attempt: AttemptResult
  paper: Paper
  aiSettings: AiSettings
  onUpdatePaper: (updated: Paper) => void
  onUpdateAttempt: (updated: AttemptResult) => void
  onReattempt: (questionIds: string[], mode: TestMode, label: string) => void
  onBack: () => void
  onOpenSettings: () => void
}

type ReviewFilter = 'all' | 'correct' | 'wrong' | 'unattempted' | 'marked' | 'bookmarked' | 'no-key'

export function ResultsView({
  attempt,
  paper,
  aiSettings,
  onUpdatePaper,
  onUpdateAttempt,
  onReattempt,
  onBack,
  onOpenSettings,
}: ResultsViewProps) {
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all')
  const [sectionFilter, setSectionFilter] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [showKeyBox, setShowKeyBox] = useState(false)
  const [keyInput, setKeyInput] = useState('')
  const [keyMsg, setKeyMsg] = useState('')
  const [explainingId, setExplainingId] = useState<string | null>(null)
  const [bulkSolving, setBulkSolving] = useState(false)
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0 })
  const [bulkStatus, setBulkStatus] = useState('')
  const [aiError, setAiError] = useState('')

  const preset = EXAM_PRESETS[paper.examId] || EXAM_PRESETS.custom

  // Compute LIVE analytics so editing/pasting an answer key immediately re-scores everything!
  const analytics = useMemo(
    () =>
      computeAnalytics(
        paper,
        attempt.responses,
        attempt.questionIds,
        attempt.timeTakenSeconds,
        attempt.durationAllottedSeconds
      ),
    [paper, attempt]
  )

  const qMap = useMemo(() => new Map(paper.questions.map((q) => [q.id, q])), [paper.questions])
  const attemptQuestions = useMemo(
    () => attempt.questionIds.map((id) => qMap.get(id)).filter((q): q is Question => Boolean(q)),
    [attempt.questionIds, qMap]
  )

  const uniqueSections = useMemo(
    () => Array.from(new Set(attemptQuestions.map((q) => q.section))),
    [attemptQuestions]
  )

  const timeChartData = useMemo(() => {
    return attemptQuestions.slice(0, 100).map((q, idx) => {
      const r = attempt.responses[q.id]
      const sel = r?.selectedOption
      const status = !sel
        ? 'unattempted'
        : !q.correctAnswer
          ? 'pending'
          : sel === q.correctAnswer
            ? 'correct'
            : 'wrong'
      return {
        label: `Q${idx + 1}`,
        seconds: Math.round(r?.timeSpentSeconds || 0),
        status,
      }
    })
  }, [attemptQuestions, attempt.responses])

  const filteredQuestions = useMemo(() => {
    return attemptQuestions.filter((q) => {
      const r = attempt.responses[q.id]
      const sel = r?.selectedOption
      const hasKey = Boolean(q.correctAnswer)
      if (sectionFilter !== 'all' && q.section !== sectionFilter) return false
      if (searchQuery.trim()) {
        const s = searchQuery.toLowerCase()
        const matchText =
          q.text.toLowerCase().includes(s) ||
          (q.topic || '').toLowerCase().includes(s) ||
          q.options.some((o) => o.text.toLowerCase().includes(s))
        if (!matchText) return false
      }
      if (reviewFilter === 'correct') return Boolean(sel && hasKey && sel === q.correctAnswer)
      if (reviewFilter === 'wrong') return Boolean(sel && hasKey && sel !== q.correctAnswer)
      if (reviewFilter === 'unattempted') return !sel
      if (reviewFilter === 'marked') return r?.status === 'marked' || r?.status === 'answered-marked'
      if (reviewFilter === 'bookmarked') return Boolean(r?.bookmarked)
      if (reviewFilter === 'no-key') return !hasKey
      return true
    })
  }, [attemptQuestions, attempt.responses, sectionFilter, searchQuery, reviewFilter])

  const wrongIds = useMemo(
    () =>
      attemptQuestions
        .filter((q) => {
          const sel = attempt.responses[q.id]?.selectedOption
          return sel && q.correctAnswer && sel !== q.correctAnswer
        })
        .map((q) => q.id),
    [attemptQuestions, attempt.responses]
  )

  const wrongAndSkippedIds = useMemo(
    () =>
      attemptQuestions
        .filter((q) => {
          const sel = attempt.responses[q.id]?.selectedOption
          return !sel || (q.correctAnswer && sel !== q.correctAnswer)
        })
        .map((q) => q.id),
    [attemptQuestions, attempt.responses]
  )

  const handleApplyKey = () => {
    const map = parseAnswerKeyText(keyInput)
    const count = Object.keys(map).length
    if (count === 0) {
      setKeyMsg('Could not parse any answer pairs. Try format like: 1.A 2.C 3.B 4.D')
      return
    }
    const questions = paper.questions.map((q) =>
      map[q.number] ? { ...q, correctAnswer: map[q.number], answerSource: 'answer-key' as const } : q
    )
    const updatedPaper: Paper = {
      ...paper,
      questions,
      hasAnswerKey: questions.some((q) => Boolean(q.correctAnswer)),
    }
    onUpdatePaper(updatedPaper)
    // Sync snapshot on attempt
    const newAnalytics = computeAnalytics(
      updatedPaper,
      attempt.responses,
      attempt.questionIds,
      attempt.timeTakenSeconds,
      attempt.durationAllottedSeconds
    )
    onUpdateAttempt({
      ...attempt,
      score: newAnalytics.netScore,
      maxScore: newAnalytics.maxScore,
      correctCount: newAnalytics.correct,
      wrongCount: newAnalytics.wrong,
      unattemptedCount: newAnalytics.unattempted,
      accuracyPercent: newAnalytics.accuracyPercent,
      hasAllAnswers: newAnalytics.keyed === newAnalytics.total,
      answeredKeyCount: newAnalytics.keyed,
    })
    setKeyMsg(`Applied ${count} answers & re-calculated your score!`)
    setKeyInput('')
  }

  const handleManualKeyChange = (qId: string, ans: OptionKey) => {
    const questions = paper.questions.map((q) =>
      q.id === qId ? { ...q, correctAnswer: ans, answerSource: 'manual' as const } : q
    )
    const updatedPaper: Paper = { ...paper, questions, hasAnswerKey: true }
    onUpdatePaper(updatedPaper)
    const na = computeAnalytics(
      updatedPaper,
      attempt.responses,
      attempt.questionIds,
      attempt.timeTakenSeconds,
      attempt.durationAllottedSeconds
    )
    onUpdateAttempt({
      ...attempt,
      score: na.netScore,
      maxScore: na.maxScore,
      correctCount: na.correct,
      wrongCount: na.wrong,
      unattemptedCount: na.unattempted,
      accuracyPercent: na.accuracyPercent,
      hasAllAnswers: na.keyed === na.total,
      answeredKeyCount: na.keyed,
    })
  }

  const handleExplainOne = async (q: Question) => {
    if (!aiSettings.apiKey.trim()) {
      onOpenSettings()
      return
    }
    setAiError('')
    setExplainingId(q.id)
    try {
      const patch = await explainSingleQuestion(q, aiSettings, preset.name)
      const questions = paper.questions.map((item) => (item.id === q.id ? { ...item, ...patch } : item))
      onUpdatePaper({
        ...paper,
        questions,
        hasAnswerKey: questions.some((x) => Boolean(x.correctAnswer)),
      })
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to generate AI solution.')
    } finally {
      setExplainingId(null)
    }
  }

  const handleBulkExplain = async () => {
    if (!aiSettings.apiKey.trim()) {
      onOpenSettings()
      return
    }
    const targets = attemptQuestions.filter((q) => !q.explanation || !q.correctAnswer)
    if (targets.length === 0) return
    setAiError('')
    setBulkSolving(true)
    setBulkProgress({ done: 0, total: targets.length })
    try {
      const resMap = await solveQuestionsWithAi(
        targets,
        aiSettings,
        preset.name,
        (done, total) => setBulkProgress({ done, total }),
        (msg) => setBulkStatus(msg)
      )
      const questions = paper.questions.map((q) => {
        const patch = resMap.get(q.id)
        return patch ? { ...q, ...patch } : q
      })
      const updatedPaper = {
        ...paper,
        questions,
        hasAnswerKey: questions.some((x) => Boolean(x.correctAnswer)),
      }
      onUpdatePaper(updatedPaper)
      const na = computeAnalytics(
        updatedPaper,
        attempt.responses,
        attempt.questionIds,
        attempt.timeTakenSeconds,
        attempt.durationAllottedSeconds
      )
      onUpdateAttempt({
        ...attempt,
        score: na.netScore,
        maxScore: na.maxScore,
        correctCount: na.correct,
        wrongCount: na.wrong,
        unattemptedCount: na.unattempted,
        accuracyPercent: na.accuracyPercent,
        hasAllAnswers: na.keyed === na.total,
        answeredKeyCount: na.keyed,
      })
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Bulk AI explanation failed.')
    } finally {
      setBulkSolving(false)
      setBulkStatus('')
    }
  }

  const toggleBookmark = (qId: string) => {
    const prev = attempt.responses[qId] || {
      selectedOption: null,
      status: 'not-visited' as const,
      timeSpentSeconds: 0,
      visitedCount: 0,
    }
    onUpdateAttempt({
      ...attempt,
      responses: {
        ...attempt.responses,
        [qId]: { ...prev, bookmarked: !prev.bookmarked },
      },
    })
  }

  const updateNote = (qId: string, note: string) => {
    const prev = attempt.responses[qId] || {
      selectedOption: null,
      status: 'not-visited' as const,
      timeSpentSeconds: 0,
      visitedCount: 0,
    }
    onUpdateAttempt({
      ...attempt,
      responses: {
        ...attempt.responses,
        [qId]: { ...prev, note },
      },
    })
  }

  const hasMissingKey = analytics.keyed < analytics.total

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Top Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-slate-600 hover:bg-slate-200/60 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => exportAttemptCsv(paper, attempt)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Report
          </button>
          <button
            onClick={() => onReattempt(paper.questions.map((q) => q.id), 'mock', `${paper.title} (Retake)`)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Retake Full Mock
          </button>
        </div>
      </div>

      {/* Missing Answer Key Banner */}
      {hasMissingKey && (
        <div className="no-print rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <h3 className="text-sm font-bold text-amber-950">
                  {analytics.total - analytics.keyed} of {analytics.total} questions don&apos;t have an official answer key yet
                </h3>
                <p className="text-xs text-amber-800">
                  Paste your answer key or click AI Auto-Solve to immediately calculate your exact score &amp; accuracy.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                onClick={() => setShowKeyBox((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700"
              >
                <FileKey2 className="h-3.5 w-3.5" />
                Paste Answer Key
              </button>
              <button
                disabled={bulkSolving}
                onClick={handleBulkExplain}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
              >
                {bulkSolving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {bulkSolving ? `Solving ${bulkProgress.done}/${bulkProgress.total}` : 'Auto-Solve with AI'}
              </button>
            </div>
          </div>

          {showKeyBox && (
            <div className="mt-3 space-y-2 border-t border-amber-200 pt-3">
              <textarea
                rows={3}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="1.A  2.C  3.B  4.D  5.A  ..."
                className="w-full rounded-xl border border-amber-300 bg-white p-3 font-mono text-xs outline-none focus:border-amber-500"
              />
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-700">{keyMsg}</span>
                <button
                  onClick={handleApplyKey}
                  className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  Apply &amp; Re-Score
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Scorecard Hero */}
      <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="rounded px-2 py-0.5 text-[11px] font-bold text-white"
                style={{ backgroundColor: preset.accentColor }}
              >
                {preset.name}
              </span>
              <span className="rounded bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-blue-100">
                {attempt.mode === 'mock' ? 'CBT Mock Report' : 'Practice Report'}
              </span>
              {attempt.subAttemptLabel && (
                <span className="rounded bg-amber-400/20 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                  {attempt.subAttemptLabel}
                </span>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">{paper.title}</h1>
            <p className="mt-1 text-xs text-blue-100/75">
              Completed {new Date(attempt.completedAt).toLocaleString()} &bull; Marking: +{paper.positiveMarks} /{' '}
              {formatNegativeMarks(paper.negativeMarks)}
            </p>
          </div>
          <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-center backdrop-blur-sm">
            <Award className="mx-auto h-5 w-5 text-amber-300" />
            <div className="mt-1 text-xs font-bold text-amber-200">{analytics.estimatedBand}</div>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="col-span-2 rounded-xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm sm:col-span-1 lg:col-span-2">
            <div className="text-xs font-medium text-blue-100/80">Total Score</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-3xl font-extrabold tabular-nums sm:text-4xl">{analytics.netScore}</span>
              <span className="text-sm font-semibold text-blue-200">/ {analytics.maxScore}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-3 text-[11px] font-semibold">
              <span className="text-emerald-300">+{analytics.positiveScore}</span>
              <span className="text-rose-300">−{analytics.negativePenalty} neg.</span>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/10 p-4">
            <Target className="h-4 w-4 text-emerald-300" />
            <div className="mt-2 text-2xl font-extrabold tabular-nums">{analytics.accuracyPercent}%</div>
            <div className="text-[11px] text-blue-100/75">Accuracy</div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/10 p-4">
            <CheckCircle2 className="h-4 w-4 text-sky-300" />
            <div className="mt-2 text-2xl font-extrabold tabular-nums">
              {analytics.attempted}/{analytics.total}
            </div>
            <div className="text-[11px] text-blue-100/75">Attempted ({analytics.attemptRatePercent}%)</div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/10 p-4">
            <Clock className="h-4 w-4 text-amber-300" />
            <div className="mt-2 text-2xl font-extrabold tabular-nums">
              {formatTime(analytics.timeTakenSeconds)}
            </div>
            <div className="text-[11px] text-blue-100/75">
              of {formatTime(analytics.durationAllottedSeconds)}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/10 p-4">
            <Zap className="h-4 w-4 text-purple-300" />
            <div className="mt-2 text-2xl font-extrabold tabular-nums">
              {formatSecondsShort(analytics.avgTimePerAttempted)}
            </div>
            <div className="text-[11px] text-blue-100/75">Avg Time / Attempt</div>
          </div>
        </div>

        {/* Status pills strip */}
        <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5" /> {analytics.correct} Correct
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 px-3 py-1 text-rose-200">
            <XCircle className="h-3.5 w-3.5" /> {analytics.wrong} Incorrect
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-500/30 px-3 py-1 text-slate-200">
            {analytics.unattempted} Unattempted
          </span>
          {wrongAndSkippedIds.length > 0 && (
            <button
              onClick={() =>
                onReattempt(wrongAndSkippedIds, 'practice', `Mistake Drill (${wrongAndSkippedIds.length} Qs)`)
              }
              className="no-print ml-auto inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1 text-xs font-bold text-slate-900 transition hover:bg-blue-50"
            >
              <RotateCcw className="h-3.5 w-3.5 text-blue-600" />
              Practice Wrong &amp; Skipped ({wrongAndSkippedIds.length})
            </button>
          )}
        </div>
      </section>

      {/* Speed & Smart Insights Row */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-800">Fast &amp; Correct (&le;30s)</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-emerald-900 tabular-nums">
            {analytics.fastCorrect}
          </div>
          <p className="mt-0.5 text-[11px] text-emerald-700">Strong concepts &amp; reflex recall</p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-800">Silly Mistakes (&le;15s Wrong)</span>
            <Zap className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-amber-900 tabular-nums">
            {analytics.sillyMistakes}
          </div>
          <p className="mt-0.5 text-[11px] text-amber-700">Read carefully before locking answers</p>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-rose-800">Time Traps (&gt;90s Wrong)</span>
            <TrendingDown className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-rose-900 tabular-nums">
            {analytics.timeTraps}
          </div>
          <p className="mt-0.5 text-[11px] text-rose-700">Skip faster &amp; revisit at the end</p>
        </div>

        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-indigo-800">Weakest Section</span>
            <Target className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-1.5 truncate text-base font-extrabold text-indigo-950">
            {analytics.weakestSection ? analytics.weakestSection.section : '—'}
          </div>
          <p className="mt-0.5 text-[11px] text-indigo-700">
            {analytics.weakestSection
              ? `${analytics.weakestSection.accuracy}% accuracy • Score ${analytics.weakestSection.score}/${analytics.weakestSection.maxScore}`
              : 'Add answer key to identify'}
          </p>
        </div>
      </section>

      {/* Section-wise Breakdown Table & Charts */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-bold text-slate-900">Section-wise Breakdown</h2>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.sectionStats} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="section"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickFormatter={(v: string) => (v.length > 14 ? `${v.slice(0, 12)}…` : v)}
                />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="correct" name="Correct" stackId="a" fill="#16a34a" radius={[0, 0, 0, 0]} />
                <Bar dataKey="wrong" name="Wrong" stackId="a" fill="#ef4444" radius={[0, 0, 0, 0]} />
                <Bar dataKey="unattempted" name="Skipped" stackId="a" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-bold text-slate-900">Time Spent per Question (seconds)</h2>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={timeChartData} margin={{ top: 8, right: 8, left: -16, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }}
                  formatter={(v: number) => [`${v}s`, 'Time Spent']}
                />
                <Bar dataKey="seconds" radius={[3, 3, 0, 0]}>
                  {timeChartData.map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={
                        entry.status === 'correct'
                          ? '#16a34a'
                          : entry.status === 'wrong'
                            ? '#ef4444'
                            : entry.status === 'pending'
                              ? '#3b82f6'
                              : '#cbd5e1'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-[11px] font-medium text-slate-500">
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" /> Correct
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-red-500" /> Wrong
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" /> Skipped
            </span>
          </div>
        </div>
      </section>

      {/* Section Summary Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Section</th>
                <th className="px-3 py-3 text-center">Total</th>
                <th className="px-3 py-3 text-center">Correct</th>
                <th className="px-3 py-3 text-center">Wrong</th>
                <th className="px-3 py-3 text-center">Skipped</th>
                <th className="px-3 py-3 text-center">Score</th>
                <th className="px-3 py-3 text-center">Accuracy</th>
                <th className="px-4 py-3 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {analytics.sectionStats.map((s) => (
                <tr key={s.section} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3 font-bold text-slate-900">{s.section}</td>
                  <td className="px-3 py-3 text-center tabular-nums text-slate-600">{s.total}</td>
                  <td className="px-3 py-3 text-center font-bold tabular-nums text-emerald-700">{s.correct}</td>
                  <td className="px-3 py-3 text-center font-bold tabular-nums text-rose-600">{s.wrong}</td>
                  <td className="px-3 py-3 text-center tabular-nums text-slate-500">{s.unattempted}</td>
                  <td className="px-3 py-3 text-center font-extrabold tabular-nums text-slate-900">
                    {s.score} / {s.maxScore}
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
                        s.accuracy >= 75
                          ? 'bg-emerald-50 text-emerald-700'
                          : s.accuracy >= 50
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {s.accuracy}%
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-600">
                    {formatSecondsShort(s.timeSpentSeconds)} ({s.avgTimePerQuestion}s/Q)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Complete Solutions & Answer Key Review */}
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">Complete Paper Solutions &amp; Review</h2>
            <p className="text-xs text-slate-500">
              Compare every answer, read explanations, add personal notes, or click AI Explain on any question.
            </p>
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            {wrongIds.length > 0 && (
              <button
                onClick={() => onReattempt(wrongIds, 'practice', `Only Wrong (${wrongIds.length} Qs)`)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry Wrong ({wrongIds.length})
              </button>
            )}
            <button
              disabled={bulkSolving}
              onClick={handleBulkExplain}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {bulkSolving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {bulkSolving
                ? bulkStatus || `Generating ${bulkProgress.done}/${bulkProgress.total}...`
                : 'Generate All AI Solutions'}
            </button>
          </div>
        </div>

        {aiError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
            {aiError}
          </div>
        )}

        {/* Filters */}
        <div className="no-print flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', `All (${attemptQuestions.length})`],
                ['wrong', `Wrong (${analytics.wrong})`],
                ['correct', `Correct (${analytics.correct})`],
                ['unattempted', `Skipped (${analytics.unattempted})`],
                ['marked', `Marked (${analytics.markedCount + analytics.answeredMarkedCount})`],
                ['bookmarked', 'Bookmarked'],
                ...(hasMissingKey ? [['no-key', `Missing Key (${analytics.total - analytics.keyed})`]] : []),
              ] as [ReviewFilter, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setReviewFilter(id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  reviewFilter === id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {uniqueSections.length > 1 && (
              <select
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none"
              >
                <option value="all">All Sections</option>
                {uniqueSections.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search question..."
                className="w-44 rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Question Review Cards */}
        <div className="space-y-4">
          {filteredQuestions.map((q) => {
            const resp = attempt.responses[q.id]
            const sel = resp?.selectedOption
            const hasKey = Boolean(q.correctAnswer)
            const isCorrect = Boolean(sel && hasKey && sel === q.correctAnswer)
            const isWrong = Boolean(sel && hasKey && sel !== q.correctAnswer)
            const borderColor = isCorrect
              ? 'border-emerald-200'
              : isWrong
                ? 'border-rose-200'
                : 'border-slate-200'

            return (
              <article
                key={q.id}
                className={`print-break-inside-avoid rounded-2xl border ${borderColor} bg-white p-5 shadow-2xs`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-slate-900 px-2.5 py-0.5 text-xs font-extrabold text-white tabular-nums">
                      Q{q.number}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                      {q.section}
                    </span>
                    {q.topic && (
                      <span className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                        {q.topic}
                      </span>
                    )}
                    {q.sourceShiftDate && (
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {q.sourceShiftDate}
                      </span>
                    )}
                    {isCorrect && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> +{paper.positiveMarks}
                      </span>
                    )}
                    {isWrong && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                        <XCircle className="h-3.5 w-3.5" /> {formatNegativeMarks(paper.negativeMarks)}
                      </span>
                    )}
                    {!sel && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                        Unattempted
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                      <Clock className="h-3 w-3 text-slate-400" />
                      {formatSecondsShort(resp?.timeSpentSeconds || 0)}
                    </span>
                    <button
                      onClick={() => toggleBookmark(q.id)}
                      className={`no-print rounded-lg p-1 ${
                        resp?.bookmarked ? 'text-amber-500' : 'text-slate-300 hover:text-amber-500'
                      }`}
                      title="Bookmark"
                    >
                      <Bookmark className={`h-4 w-4 ${resp?.bookmarked ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                </div>

                <p className="mt-3 whitespace-pre-wrap text-sm font-medium leading-relaxed text-slate-900">
                  {q.text}
                </p>

                {q.imageDataUrl && (
                  <img
                    src={q.imageDataUrl}
                    alt={`Question ${q.number}`}
                    className="mt-3 max-h-72 rounded-xl border border-slate-200 object-contain"
                  />
                )}

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {q.options.map((opt) => {
                    const isOptCorrect = q.correctAnswer === opt.key
                    const isOptSelected = sel === opt.key
                    let cls = 'border-slate-200 bg-slate-50/50 text-slate-700'
                    let badgeCls = 'bg-slate-200 text-slate-700'
                    if (isOptCorrect) {
                      cls = 'border-emerald-400 bg-emerald-50 text-emerald-950 font-semibold'
                      badgeCls = 'bg-emerald-600 text-white'
                    } else if (isOptSelected && hasKey && !isOptCorrect) {
                      cls = 'border-rose-400 bg-rose-50 text-rose-950 font-semibold'
                      badgeCls = 'bg-rose-600 text-white'
                    } else if (isOptSelected && !hasKey) {
                      cls = 'border-blue-400 bg-blue-50 text-blue-950 font-semibold'
                      badgeCls = 'bg-blue-600 text-white'
                    }
                    return (
                      <div
                        key={opt.key}
                        className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${cls}`}
                      >
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${badgeCls}`}
                        >
                          {opt.key}
                        </span>
                        <span className="flex-1">{opt.text}</span>
                        {isOptCorrect && (
                          <span className="shrink-0 text-[10px] font-bold uppercase text-emerald-700">
                            Correct
                          </span>
                        )}
                        {isOptSelected && !isOptCorrect && (
                          <span className="shrink-0 text-[10px] font-bold uppercase text-rose-700">
                            Your Choice
                          </span>
                        )}
                        {isOptSelected && isOptCorrect && (
                          <span className="shrink-0 text-[10px] font-bold uppercase text-emerald-700">
                            ✓ Yours
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>

                {/* Explanation & Quick Actions */}
                <div className="mt-3 space-y-2">
                  {q.explanation ? (
                    <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs leading-relaxed text-slate-800">
                      <span className="font-extrabold text-blue-900">
                        {q.shortcut ? 'Smart Approach: ' : 'Solution: '}
                      </span>
                      {q.explanation}
                      {q.shortcut && q.shortcut !== q.explanation && (
                        <div className="mt-1.5 font-semibold text-indigo-800">
                          ⚡ Shortcut: {q.shortcut}
                        </div>
                      )}
                      {q.extraNote && (
                        <div className="mt-1.5 text-slate-700">
                          <span className="font-bold text-indigo-700">● Revision Note: </span>
                          {q.extraNote}
                        </div>
                      )}
                    </div>
                  ) : null}

                  <div className="no-print flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!hasKey && (
                        <div className="flex items-center gap-1 text-[11px] text-slate-500">
                          <span>Set answer:</span>
                          {(['A', 'B', 'C', 'D'] as OptionKey[]).map((k) => (
                            <button
                              key={k}
                              onClick={() => handleManualKeyChange(q.id, k)}
                              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-700"
                            >
                              {k}
                            </button>
                          ))}
                        </div>
                      )}
                      {!q.explanation && (
                        <button
                          disabled={explainingId === q.id}
                          onClick={() => handleExplainOne(q)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                        >
                          {explainingId === q.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Sparkles className="h-3 w-3" />
                          )}
                          Explain with AI
                        </button>
                      )}
                    </div>

                    <input
                      type="text"
                      value={resp?.note || ''}
                      onChange={(e) => updateNote(q.id, e.target.value)}
                      placeholder="Add personal revision note..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] outline-none focus:border-blue-500 focus:bg-white sm:w-64"
                    />
                  </div>
                </div>
              </article>
            )
          })}

          {filteredQuestions.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              No questions match your current filter.
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
