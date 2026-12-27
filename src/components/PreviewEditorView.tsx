import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  FileKey2,
  ImageIcon,
  Loader2,
  Play,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { AiSettings, OptionKey, Paper, Question, TestMode } from '../types'
import { EXAM_PRESETS, formatNegativeMarks } from '../data/exams'
import { parseAnswerKeyText } from '../utils/pdfParser'
import { solveQuestionsWithAi } from '../utils/aiSolver'

interface PreviewEditorViewProps {
  paper: Paper
  aiSettings: AiSettings
  onUpdatePaper: (updated: Paper) => void
  onStartTest: (paper: Paper, mode: TestMode) => void
  onBack: () => void
  onOpenSettings: () => void
}

const OPTION_KEYS: OptionKey[] = ['A', 'B', 'C', 'D']

export function PreviewEditorView({
  paper,
  aiSettings,
  onUpdatePaper,
  onStartTest,
  onBack,
  onOpenSettings,
}: PreviewEditorViewProps) {
  const [filter, setFilter] = useState<'all' | 'missing-ans' | 'missing-exp' | 'images'>('all')
  const [sectionFilter, setSectionFilter] = useState<string>('all')
  const [showKeyModal, setShowKeyModal] = useState(false)
  const [keyInput, setKeyInput] = useState('')
  const [solving, setSolving] = useState(false)
  const [solveProgress, setSolveProgress] = useState({ done: 0, total: 0 })
  const [solveStatus, setSolveStatus] = useState('')
  const [aiError, setAiError] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)

  const preset = EXAM_PRESETS[paper.examId] || EXAM_PRESETS.custom
  const keyedCount = useMemo(() => paper.questions.filter((q) => q.correctAnswer).length, [paper.questions])
  const expCount = useMemo(() => paper.questions.filter((q) => q.explanation).length, [paper.questions])
  const imgCount = useMemo(() => paper.questions.filter((q) => q.imageDataUrl).length, [paper.questions])

  const uniqueSections = useMemo(
    () => Array.from(new Set(paper.questions.map((q) => q.section))),
    [paper.questions]
  )

  const visibleQuestions = useMemo(() => {
    return paper.questions.filter((q) => {
      if (sectionFilter !== 'all' && q.section !== sectionFilter) return false
      if (filter === 'missing-ans') return !q.correctAnswer
      if (filter === 'missing-exp') return !q.explanation
      if (filter === 'images') return Boolean(q.imageDataUrl)
      return true
    })
  }, [paper.questions, filter, sectionFilter])

  const updateQuestion = (qId: string, patch: Partial<Question>) => {
    const questions = paper.questions.map((q) => (q.id === qId ? { ...q, ...patch } : q))
    onUpdatePaper({
      ...paper,
      questions,
      hasAnswerKey: questions.some((q) => Boolean(q.correctAnswer)),
    })
  }

  const deleteQuestion = (qId: string) => {
    const questions = paper.questions.filter((q) => q.id !== qId)
    onUpdatePaper({
      ...paper,
      questions,
      sections: Array.from(new Set(questions.map((q) => q.section))).map((name) => ({ name })),
      hasAnswerKey: questions.some((q) => Boolean(q.correctAnswer)),
    })
  }

  const handleApplyKey = () => {
    const map = parseAnswerKeyText(keyInput)
    if (Object.keys(map).length === 0) {
      setAiError('No valid answer pairs found. Try format like: 1.A 2.C 3.B 4.D')
      return
    }
    const questions = paper.questions.map((q) =>
      map[q.number] ? { ...q, correctAnswer: map[q.number], answerSource: 'answer-key' as const } : q
    )
    onUpdatePaper({
      ...paper,
      questions,
      hasAnswerKey: questions.some((q) => Boolean(q.correctAnswer)),
    })
    setKeyInput('')
    setShowKeyModal(false)
    setAiError('')
  }

  const handleAutoSolveAi = async (onlyMissing: boolean) => {
    if (!aiSettings.apiKey.trim()) {
      onOpenSettings()
      return
    }
    const targets = onlyMissing
      ? paper.questions.filter((q) => !q.correctAnswer || !q.explanation)
      : paper.questions
    if (targets.length === 0) return

    setAiError('')
    setSolving(true)
    setSolveProgress({ done: 0, total: targets.length })
    setSolveStatus('Connecting to AI solver...')
    try {
      const results = await solveQuestionsWithAi(
        targets,
        aiSettings,
        preset.name,
        (done, total) => setSolveProgress({ done, total }),
        (msg) => setSolveStatus(msg)
      )
      const questions = paper.questions.map((q) => {
        const patch = results.get(q.id)
        return patch ? { ...q, ...patch } : q
      })
      onUpdatePaper({
        ...paper,
        questions,
        hasAnswerKey: questions.some((q) => Boolean(q.correctAnswer)),
      })
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI solving failed.')
    } finally {
      setSolving(false)
      setSolveStatus('')
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Top header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 lg:flex-row lg:items-center">
        <div className="min-w-0 space-y-2">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Library
          </button>
          <input
            type="text"
            value={paper.title}
            onChange={(e) => onUpdatePaper({ ...paper, title: e.target.value })}
            className="w-full truncate rounded-lg border border-transparent bg-transparent text-xl font-extrabold text-slate-900 outline-none transition hover:border-slate-200 focus:border-blue-500 focus:bg-slate-50 sm:text-2xl"
          />
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className="rounded px-2 py-0.5 font-bold text-white"
              style={{ backgroundColor: preset.accentColor }}
            >
              {preset.name}
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
              {paper.questions.length} Qs
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
              {paper.durationMinutes} min
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
              +{paper.positiveMarks} / {formatNegativeMarks(paper.negativeMarks)}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold ${
                keyedCount === paper.questions.length
                  ? 'bg-emerald-50 text-emerald-700'
                  : keyedCount > 0
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-red-50 text-red-700'
              }`}
            >
              {keyedCount === paper.questions.length ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {keyedCount}/{paper.questions.length} answers
            </span>
            {expCount > 0 && (
              <span className="rounded bg-blue-50 px-2 py-0.5 font-semibold text-blue-700">
                {expCount} solutions
              </span>
            )}
            {imgCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded bg-violet-50 px-2 py-0.5 font-semibold text-violet-700">
                <ImageIcon className="h-3 w-3" />
                {imgCount} image Qs
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            onClick={() => onStartTest(paper, 'practice')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 transition hover:bg-slate-50"
          >
            <BookOpen className="h-4 w-4 text-blue-600" />
            Practice Mode
          </button>
          <button
            onClick={() => onStartTest(paper, 'mock')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700"
          >
            <Play className="h-4 w-4" />
            Start Mock Test
          </button>
        </div>
      </div>

      {/* Action toolbar for Answer Keys & AI Solving */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowKeyModal((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
          >
            <FileKey2 className="h-3.5 w-3.5" />
            Paste Answer Key
          </button>
          <button
            disabled={solving}
            onClick={() => handleAutoSolveAi(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-50"
          >
            {solving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {solving
              ? solveStatus || `Solving ${solveProgress.done}/${solveProgress.total}...`
              : aiSettings.apiKey
                ? 'AI Solve Missing Answers & Explanations'
                : 'Setup AI Solver (Optional)'}
          </button>
        </div>

        {/* Filter pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All (${paper.questions.length})` },
            { id: 'missing-ans', label: `No Answer (${paper.questions.length - keyedCount})` },
            { id: 'missing-exp', label: `No Sol (${paper.questions.length - expCount})` },
            ...(imgCount > 0 ? [{ id: 'images', label: `Images (${imgCount})` }] : []),
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id as typeof filter)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                filter === f.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {showKeyModal && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="text-xs font-bold text-emerald-900">
            Paste Answer Key (supports `1.A 2.C 3.B`, `1-2, 2-4`, CSV, or JSON):
          </div>
          <textarea
            rows={3}
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="1.A  2.B  3.C  4.D  5.A ..."
            className="mt-2 w-full rounded-xl border border-emerald-200 bg-white p-3 font-mono text-xs outline-none focus:border-emerald-500"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button
              onClick={() => setShowKeyModal(false)}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-white"
            >
              Cancel
            </button>
            <button
              onClick={handleApplyKey}
              className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Apply Answers
            </button>
          </div>
        </div>
      )}

      {aiError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
          {aiError}
        </div>
      )}

      {/* Section filter strip */}
      {uniqueSections.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setSectionFilter('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              sectionFilter === 'all' ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'
            }`}
          >
            All Sections
          </button>
          {uniqueSections.map((sec) => (
            <button
              key={sec}
              onClick={() => setSectionFilter(sec)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                sectionFilter === sec ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'
              }`}
            >
              {sec} ({paper.questions.filter((q) => q.section === sec).length})
            </button>
          ))}
        </div>
      )}

      {/* Question Cards */}
      <div className="space-y-3">
        {visibleQuestions.map((q) => {
          const isEditing = editingId === q.id
          return (
            <div
              key={q.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-slate-300 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-slate-900 px-2.5 py-0.5 text-xs font-bold text-white tabular-nums">
                    Q{q.number}
                  </span>
                  <select
                    value={q.section}
                    onChange={(e) => updateQuestion(q.id, { section: e.target.value })}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 outline-none"
                  >
                    {Array.from(new Set([...preset.sections.map((s) => s.name), q.section])).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  {q.answerSource && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700">
                      {q.answerSource}
                    </span>
                  )}
                  {q.sourceShiftDate && (
                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                      {q.sourceShiftDate}
                    </span>
                  )}
                  {q.sourcePage && (
                    <span className="text-[10px] text-slate-400">p.{q.sourcePage}</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setEditingId(isEditing ? null : q.id)}
                    className="rounded-lg px-2.5 py-1 text-xs font-semibold text-blue-600 hover:bg-blue-50"
                  >
                    {isEditing ? 'Done' : 'Edit'}
                  </button>
                  <button
                    onClick={() => deleteQuestion(q.id)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Remove question"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {isEditing ? (
                <div className="mt-3 space-y-2.5">
                  <textarea
                    rows={2}
                    value={q.text}
                    onChange={(e) => updateQuestion(q.id, { text: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 p-2.5 text-sm outline-none focus:border-blue-500"
                  />
                  <div className="grid gap-2 sm:grid-cols-2">
                    {q.options.map((opt, idx) => (
                      <div key={opt.key} className="flex items-center gap-2">
                        <span className="w-5 text-xs font-bold text-slate-500">{opt.key}.</span>
                        <input
                          type="text"
                          value={opt.text}
                          onChange={(e) => {
                            const options = q.options.map((o, i) =>
                              i === idx ? { ...o, text: e.target.value } : o
                            )
                            updateQuestion(q.id, { options })
                          }}
                          className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                        />
                      </div>
                    ))}
                  </div>
                  <textarea
                    rows={2}
                    value={q.explanation || ''}
                    onChange={(e) => updateQuestion(q.id, { explanation: e.target.value })}
                    placeholder="Add explanation / solution..."
                    className="w-full rounded-lg border border-slate-200 p-2.5 text-xs outline-none focus:border-blue-500"
                  />
                </div>
              ) : (
                <>
                  <p className="mt-2.5 text-sm font-medium leading-relaxed text-slate-900">{q.text}</p>
                  {q.imageDataUrl && (
                    <img
                      src={q.imageDataUrl}
                      alt={`Question ${q.number} diagram`}
                      className="mt-3 max-h-64 rounded-lg border border-slate-200 bg-white object-contain"
                    />
                  )}
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {q.options.map((opt) => {
                      const isCorrect = q.correctAnswer === opt.key
                      return (
                        <button
                          key={opt.key}
                          onClick={() =>
                            updateQuestion(q.id, {
                              correctAnswer: isCorrect ? null : opt.key,
                              answerSource: isCorrect ? undefined : 'manual',
                            })
                          }
                          title="Click to set/change correct answer"
                          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                            isCorrect
                              ? 'border-emerald-400 bg-emerald-50 font-semibold text-emerald-900'
                              : 'border-slate-200 text-slate-700 hover:border-blue-300 hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                              isCorrect ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {opt.key}
                          </span>
                          <span className="flex-1">{opt.text}</span>
                        </button>
                      )
                    })}
                  </div>
                  {q.explanation && (
                    <div className="mt-3 rounded-xl bg-blue-50/70 px-3 py-2 text-xs text-slate-700">
                      <span className="font-bold text-blue-800">
                        {q.shortcut ? 'Smart Approach: ' : 'Solution: '}
                      </span>
                      {q.explanation}
                      {q.extraNote && (
                        <div className="mt-1 text-slate-600">
                          <span className="font-bold text-indigo-700">● Revision Note: </span>
                          {q.extraNote}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )
        })}

        {visibleQuestions.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            No questions match this filter.
          </div>
        )}
      </div>
    </div>
  )
}
