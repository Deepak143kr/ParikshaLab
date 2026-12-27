import { useState } from 'react'
import {
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  Play,
  RotateCcw,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react'
import { AttemptResult, ExamId, InProgressSession, Paper, TestMode } from '../types'
import { EXAM_LIST, EXAM_PRESETS, formatNegativeMarks } from '../data/exams'
import { formatTime } from '../utils/analytics'

interface DashboardViewProps {
  papers: Paper[]
  attempts: AttemptResult[]
  sessions: InProgressSession[]
  onUploadClick: (presetExamId?: ExamId) => void
  onStartTest: (paper: Paper, mode: TestMode) => void
  onResumeSession: (session: InProgressSession) => void
  onDiscardSession: (paperId: string) => void
  onPreviewPaper: (paper: Paper) => void
  onDeletePaper: (paperId: string) => void
  onViewAttempt: (attempt: AttemptResult) => void
}

export function DashboardView({
  papers,
  attempts,
  sessions,
  onUploadClick,
  onStartTest,
  onResumeSession,
  onDiscardSession,
  onPreviewPaper,
  onDeletePaper,
  onViewAttempt,
}: DashboardViewProps) {
  const [filterExam, setFilterExam] = useState<string>('all')

  const filteredPapers =
    filterExam === 'all' ? papers : papers.filter((p) => p.examId === filterExam)

  const avgAccuracy =
    attempts.filter((a) => a.answeredKeyCount > 0).length > 0
      ? Math.round(
          attempts
            .filter((a) => a.answeredKeyCount > 0)
            .reduce((s, a) => s + a.accuracyPercent, 0) /
            attempts.filter((a) => a.answeredKeyCount > 0).length
        )
      : 0

  const totalQuestionsPracticed = attempts.reduce((s, a) => s + a.correctCount + a.wrongCount, 0)

  const latestAttemptByPaper = new Map<string, AttemptResult>()
  for (const a of attempts) {
    if (!latestAttemptByPaper.has(a.paperId)) {
      latestAttemptByPaper.set(a.paperId, a)
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 p-6 text-white shadow-lg sm:p-9">
        <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-blue-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-1/3 h-64 w-64 rounded-full bg-indigo-400/15 blur-3xl" />

        <div className="relative grid gap-6 lg:grid-cols-[1.4fr_1fr] lg:items-center">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-blue-100 backdrop-blur-sm">
              <Zap className="h-3.5 w-3.5 text-amber-300" />
              Shift Papers &bull; Chapterwise PYQ Books &bull; Instant Practice
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-4xl">
              Turn any Paper or PYQ Book into a Mock or Practice Test
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-blue-100/85 sm:text-base">
              Upload SSC CGL, SSC CHSL, RRB NTPC, or RRB Group D shift compilations <strong>or</strong>{' '}
              chapterwise PYQ books (Maths, Reasoning, GK/GS). Pick a chapter for simple instant practice
              or launch a full timed CBT mock with analytics &amp; solutions.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                onClick={() => onUploadClick()}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-slate-900 shadow-sm transition hover:bg-blue-50"
              >
                <Upload className="h-4 w-4 text-blue-600" />
                Upload Question Paper
                <ArrowRight className="h-4 w-4" />
              </button>
              {papers[0] && (
                <button
                  onClick={() => onStartTest(papers[0], 'mock')}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-3 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
                >
                  <Play className="h-4 w-4" />
                  Try Sample Mock
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'Saved Papers', value: papers.length, icon: FileText, tint: 'text-blue-300' },
              { label: 'Mocks Completed', value: attempts.length, icon: CheckCircle2, tint: 'text-emerald-300' },
              { label: 'Avg Accuracy', value: attempts.length ? `${avgAccuracy}%` : '—', icon: Award, tint: 'text-amber-300' },
              { label: 'Questions Solved', value: totalQuestionsPracticed, icon: BarChart3, tint: 'text-purple-300' },
            ].map((stat) => {
              const Icon = stat.icon
              return (
                <div
                  key={stat.label}
                  className="rounded-xl border border-white/10 bg-white/10 p-4 backdrop-blur-sm"
                >
                  <Icon className={`h-5 w-5 ${stat.tint}`} />
                  <div className="mt-2.5 text-2xl font-extrabold tabular-nums">{stat.value}</div>
                  <div className="text-xs text-blue-100/75">{stat.label}</div>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* Active / Paused Sessions */}
      {sessions.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-500">
            <Clock className="h-4 w-4 text-amber-500" />
            Resume In-Progress Tests
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            {sessions.map((s) => {
              const paper = papers.find((p) => p.id === s.paperId)
              if (!paper) return null
              const answeredCount = Object.values(s.responses).filter((r) => r.selectedOption).length
              return (
                <div
                  key={s.paperId}
                  className="flex items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                        Paused {s.mode}
                      </span>
                      <span className="text-xs font-medium text-amber-800">
                        {formatTime(s.remainingSeconds)} left
                      </span>
                    </div>
                    <h3 className="mt-1 truncate text-sm font-bold text-slate-900">{paper.title}</h3>
                    <p className="text-xs text-slate-600">
                      {answeredCount} / {s.questionIds.length} answered
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      onClick={() => onDiscardSession(s.paperId)}
                      className="rounded-lg p-2 text-slate-400 transition hover:bg-white hover:text-red-600"
                      title="Discard paused attempt"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => onResumeSession(s)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-amber-700"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Resume
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Supported Exam Presets */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Start by Exam Pattern</h2>
          <span className="text-xs font-medium text-slate-500">Click any exam to upload &amp; auto-configure</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {EXAM_LIST.map((preset) => (
            <button
              key={preset.id}
              onClick={() => onUploadClick(preset.id)}
              className="group flex flex-col rounded-xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"
            >
              <div className="flex items-center justify-between">
                <span
                  className="rounded-md px-2 py-0.5 text-[11px] font-bold text-white"
                  style={{ backgroundColor: preset.accentColor }}
                >
                  {preset.board}
                </span>
                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                  {preset.id === 'custom'
                    ? 'Flexible'
                    : `+${preset.positiveMarks} / ${preset.negativeLabel}`}
                </span>
              </div>
              <h3 className="mt-2.5 text-base font-bold text-slate-900 group-hover:text-blue-700">
                {preset.name}
              </h3>
              <p className="mt-1 text-xs text-slate-500">{preset.description}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {preset.sections.slice(0, 4).map((sec) => (
                  <span
                    key={sec.id}
                    className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                  >
                    {sec.shortName}
                    {preset.id !== 'custom' ? ` (${sec.questionCount})` : ''}
                  </span>
                ))}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Paper Library */}
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Your Question Papers</h2>
            <p className="text-xs text-slate-500">
              All uploaded papers stay saved locally in your browser via IndexedDB.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[{ id: 'all', label: 'All' }, ...EXAM_LIST.slice(0, 5).map((e) => ({ id: e.id, label: e.name }))].map(
              (tab) => (
                <button
                  key={tab.id}
                  onClick={() => setFilterExam(tab.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    filterExam === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              )
            )}
          </div>
        </div>

        {filteredPapers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <BookOpen className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-base font-bold text-slate-800">No papers for this exam yet</h3>
            <p className="mt-1 text-sm text-slate-500">
              Upload a PDF, TXT, CSV, or JSON question paper to get started.
            </p>
            <button
              onClick={() => onUploadClick(filterExam === 'all' ? undefined : (filterExam as ExamId))}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <Upload className="h-4 w-4" />
              Upload Paper
            </button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredPapers.map((paper) => {
              const preset = EXAM_PRESETS[paper.examId] || EXAM_PRESETS.custom
              const keyedCount = paper.questions.filter((q) => q.correctAnswer).length
              const lastAttempt = latestAttemptByPaper.get(paper.id)
              return (
                <div
                  key={paper.id}
                  className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="rounded px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: preset.accentColor }}
                      >
                        {preset.name}
                      </span>
                      {paper.isSample && (
                        <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                          SAMPLE
                        </span>
                      )}
                      {paper.isChapterwise && (
                        <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                          PYQ BOOK
                        </span>
                      )}
                      {keyedCount === paper.questions.length ? (
                        <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          Answer Key Ready
                        </span>
                      ) : keyedCount > 0 ? (
                        <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                          {keyedCount}/{paper.questions.length} Keyed
                        </span>
                      ) : (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          No Answer Key
                        </span>
                      )}
                    </div>
                    {!paper.isSample && (
                      <button
                        onClick={() => onDeletePaper(paper.id)}
                        className="rounded-lg p-1 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                        title="Delete paper"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <h3 className="mt-3 line-clamp-2 text-base font-bold leading-snug text-slate-900">
                    {paper.title}
                  </h3>
                  {paper.sourceFileName && (
                    <p className="mt-1 truncate text-xs text-slate-500">{paper.sourceFileName}</p>
                  )}

                  <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-center text-xs">
                    <div>
                      <div className="font-bold text-slate-900 tabular-nums">{paper.questions.length}</div>
                      <div className="text-[10px] text-slate-500">Questions</div>
                    </div>
                    <div>
                      <div className="font-bold text-slate-900 tabular-nums">
                        {paper.durationMinutes > 0 ? `${paper.durationMinutes}m` : 'Untimed'}
                      </div>
                      <div className="text-[10px] text-slate-500">Duration</div>
                    </div>
                    <div>
                      <div className="font-bold text-slate-900 tabular-nums">
                        +{paper.positiveMarks}/{formatNegativeMarks(paper.negativeMarks)}
                      </div>
                      <div className="text-[10px] text-slate-500">Marking</div>
                    </div>
                  </div>

                  {lastAttempt && (
                    <button
                      onClick={() => onViewAttempt(lastAttempt)}
                      className="mt-3 flex items-center justify-between rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2 text-xs transition hover:bg-blue-100/70"
                    >
                      <span className="font-semibold text-blue-800">
                        Last: {lastAttempt.score} / {lastAttempt.maxScore}
                        {lastAttempt.answeredKeyCount > 0 ? ` (${lastAttempt.accuracyPercent}% acc)` : ''}
                      </span>
                      <span className="font-bold text-blue-600">Analysis →</span>
                    </button>
                  )}

                  <div className="mt-auto flex items-center gap-2 pt-4">
                    <button
                      onClick={() => onStartTest(paper, 'mock')}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-blue-700"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Mock Test
                    </button>
                    <button
                      onClick={() => onStartTest(paper, 'practice')}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      Practice
                    </button>
                    <button
                      onClick={() => onPreviewPaper(paper)}
                      className="rounded-xl border border-slate-200 p-2.5 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                      title="Inspect / Edit Paper & Answer Key"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
