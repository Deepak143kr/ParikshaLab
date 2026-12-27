import { useRef, useState } from 'react'
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  FileKey2,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  Play,
  Search,
  Shuffle,
  Sparkles,
  Upload,
} from 'lucide-react'
import { ExamId, Paper, Question, TestMode } from '../types'
import { EXAM_LIST, EXAM_PRESETS, detectExamFromText } from '../data/exams'
import {
  LoadedPdfHandle,
  PdfShiftRange,
  inspectPdfFile,
  parseAnswerKeyText,
  parsePdfShift,
  parseStructuredFile,
  parseQuestionsFromText,
} from '../utils/pdfParser'

interface UploadViewProps {
  initialExamId?: ExamId
  onPaperReady: (paper: Paper, launchDirectly?: 'preview' | 'mock' | 'practice') => void
  onBatchPapersAdded: (papers: Paper[]) => void
}

type InputTab = 'file' | 'paste'

export function UploadView({
  initialExamId,
  onPaperReady,
  onBatchPapersAdded,
}: UploadViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const keyInputRef = useRef<HTMLInputElement>(null)

  const [tab, setTab] = useState<InputTab>('file')
  const [examId, setExamId] = useState<ExamId>(initialExamId || 'rrb-ntpc-cbt1')
  const [autoDetectedExam, setAutoDetectedExam] = useState<ExamId | null>(null)
  const [durationMinutes, setDurationMinutes] = useState(
    EXAM_PRESETS[initialExamId || 'rrb-ntpc-cbt1'].durationMinutes
  )
  const [positiveMarks, setPositiveMarks] = useState(
    EXAM_PRESETS[initialExamId || 'rrb-ntpc-cbt1'].positiveMarks
  )
  const [negativeMarks, setNegativeMarks] = useState(
    EXAM_PRESETS[initialExamId || 'rrb-ntpc-cbt1'].negativeMarks
  )
  const [sectionalLock, setSectionalLock] = useState(false)

  const [title, setTitle] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [progressPct, setProgressPct] = useState(0)
  const [progressMsg, setProgressMsg] = useState('')
  const [error, setError] = useState('')

  // PDF multi-shift / chapterwise book state
  const [pdfHandle, setPdfHandle] = useState<LoadedPdfHandle | null>(null)
  const [chapterLevel, setChapterLevel] = useState<'chapters' | 'subchapters'>('chapters')
  const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>([])
  const [shiftSearch, setShiftSearch] = useState('')

  // Chapterwise simple practice quiz options
  const [quizLimit, setQuizLimit] = useState<number>(20) // 0 = All
  const [shuffleQs, setShuffleQs] = useState(false)
  const [practiceTimerMode, setPracticeTimerMode] = useState<'untimed' | 'auto' | 'custom'>('untimed')
  const [customQuizMinutes, setCustomQuizMinutes] = useState(20)
  const [quizNegMode, setQuizNegMode] = useState<'none' | 'rrb' | 'ssc'>('none')

  // Paste text & separate answer key
  const [pastedText, setPastedText] = useState('')
  const [separateKeyText, setSeparateKeyText] = useState('')
  const [showKeyBox, setShowKeyBox] = useState(false)
  const [loadedFileName, setLoadedFileName] = useState('')

  const applyExamPreset = (id: ExamId) => {
    setExamId(id)
    const p = EXAM_PRESETS[id]
    setDurationMinutes(p.durationMinutes)
    setPositiveMarks(p.positiveMarks)
    setNegativeMarks(p.negativeMarks)
    setSectionalLock(p.defaultSectionalLock)
  }

  const applyAnswerKeyToQuestions = (questions: Question[]): Question[] => {
    if (!separateKeyText.trim()) return questions
    const keyMap = parseAnswerKeyText(separateKeyText)
    if (Object.keys(keyMap).length === 0) return questions
    return questions.map((q) => {
      if (keyMap[q.number]) {
        return { ...q, correctAnswer: keyMap[q.number], answerSource: 'answer-key' }
      }
      return q
    })
  }

  const activeRangeList: PdfShiftRange[] = pdfHandle
    ? chapterLevel === 'subchapters' && pdfHandle.subChapters?.length
      ? pdfHandle.subChapters
      : pdfHandle.shifts
    : []

  const buildPaperFromQuestions = (
    questions: Question[],
    paperTitle: string,
    sourceName: string,
    opts?: {
      shiftLabel?: string
      chapterName?: string
      isChapterwise?: boolean
      overrideDuration?: number
      overrideNegative?: number
      overridePositive?: number
    }
  ): Paper => {
    const withKey = applyAnswerKeyToQuestions(questions)
    const sectionOrder = EXAM_PRESETS[examId].sections.map((s) => s.name)
    const uniqueSecs = Array.from(new Set(withKey.map((q) => q.section)))
    uniqueSecs.sort((a, b) => {
      const ia = sectionOrder.indexOf(a)
      const ib = sectionOrder.indexOf(b)
      if (ia === -1 && ib === -1) return a.localeCompare(b)
      if (ia === -1) return 1
      if (ib === -1) return -1
      return ia - ib
    })

    const preset = EXAM_PRESETS[examId]
    const sections = uniqueSecs.map((name) => {
      const bp = preset.sections.find((s) => s.name === name)
      return { name, durationMinutes: bp?.durationMinutes }
    })

    let finalDuration = opts?.overrideDuration ?? durationMinutes
    if (opts?.overrideDuration === undefined && withKey.length < 25 && durationMinutes === preset.durationMinutes) {
      finalDuration = Math.max(5, Math.round(withKey.length * (preset.durationMinutes / preset.totalQuestions)))
    }

    return {
      id: `paper-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: paperTitle,
      examId,
      sourceFileName: sourceName,
      createdAt: Date.now(),
      durationMinutes: finalDuration,
      positiveMarks: opts?.overridePositive ?? positiveMarks,
      negativeMarks: opts?.overrideNegative ?? negativeMarks,
      sectionalLock: opts?.isChapterwise ? false : sectionalLock && preset.hasSectionalTiming,
      sections,
      questions: withKey,
      hasAnswerKey: withKey.some((q) => Boolean(q.correctAnswer)),
      shiftLabel: opts?.shiftLabel,
      chapterName: opts?.chapterName,
      isChapterwise: opts?.isChapterwise,
      tags: opts?.isChapterwise ? ['Chapterwise PYQ', ...(opts.chapterName ? [opts.chapterName] : [])] : undefined,
    }
  }

  const handleFileSelected = async (file: File) => {
    setError('')
    setPdfHandle(null)
    setSelectedShiftIds([])
    setChapterLevel('chapters')
    setShiftSearch('')
    setLoadedFileName(file.name)
    setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '))
    setIsLoading(true)
    setProgressPct(10)
    setProgressMsg(`Reading ${file.name}...`)

    try {
      if (file.name.toLowerCase().endsWith('.pdf')) {
        const handle = await inspectPdfFile(file)
        if (handle.detectedExam) {
          setAutoDetectedExam(handle.detectedExam)
          applyExamPreset(handle.detectedExam)
        }
        setPdfHandle(handle)
        if (handle.pdfKind === 'chapterwise-book') {
          if (handle.subChapters?.length) {
            setChapterLevel('subchapters')
            setSelectedShiftIds([handle.subChapters[0].id])
          } else {
            setSelectedShiftIds([handle.shifts[0].id])
          }
          setProgressPct(100)
          setProgressMsg(
            handle.subChapters?.length
              ? `Detected Chapterwise PYQ Book with ${handle.shifts.length} subjects & ${handle.subChapters.length} chapters!`
              : `Detected Chapterwise PYQ Book with ${handle.shifts.length} chapters!`
          )
        } else if (handle.shifts.length === 1) {
          setSelectedShiftIds([handle.shifts[0].id])
          setProgressMsg('Extracting questions & scanning for answers...')
          const parsed = await parsePdfShift(
            handle,
            handle.shifts[0],
            handle.detectedExam || examId,
            (pct, msg) => {
              setProgressPct(pct)
              setProgressMsg(msg)
            }
          )
          if (parsed.questions.length === 0) {
            setError(
              'No structured text questions found in this PDF. It may be a scanned image PDF. Try pasting text in the "Paste Text" tab or upload a searchable PDF.'
            )
          } else {
            const paper = buildPaperFromQuestions(
              parsed.questions,
              file.name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' '),
              file.name
            )
            onPaperReady(paper, 'preview')
          }
        } else {
          setSelectedShiftIds([handle.shifts[0].id])
          setProgressPct(100)
          setProgressMsg(`Found ${handle.shifts.length} shifts inside ${file.name}! Choose below.`)
        }
      } else {
        const content = await file.text()
        const detected = detectExamFromText(file.name + ' ' + content)
        const targetExam = detected || examId
        if (detected) {
          setAutoDetectedExam(detected)
          applyExamPreset(detected)
        }
        const qs = parseStructuredFile(content, file.name, targetExam)
        if (qs.length === 0) {
          setError('Could not detect questions in this file. Check formatting or use the Paste Text tab.')
        } else {
          const paper = buildPaperFromQuestions(
            qs,
            file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
            file.name
          )
          onPaperReady(paper, 'preview')
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse file. Please check the file and try again.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleImportChapterwiseQuiz = async (launchMode: TestMode | 'preview') => {
    if (!pdfHandle || selectedShiftIds.length === 0) return
    setError('')
    setIsLoading(true)
    const chosen = activeRangeList.filter((s) => selectedShiftIds.includes(s.id))
    const combinedQs: Question[] = []

    try {
      for (let i = 0; i < chosen.length; i++) {
        const ch = chosen[i]
        const parsed = await parsePdfShift(pdfHandle, ch, examId, (pct, msg) => {
          const overall = Math.round(((i + pct / 100) / chosen.length) * 100)
          setProgressPct(overall)
          setProgressMsg(`[${i + 1}/${chosen.length}] ${ch.title}: ${msg}`)
        })
        combinedQs.push(...parsed.questions)
      }

      if (combinedQs.length === 0) {
        setError('Could not extract questions from the selected chapter(s). Try selecting another chapter.')
        return
      }

      let finalQs = [...combinedQs]
      if (shuffleQs) {
        for (let i = finalQs.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[finalQs[i], finalQs[j]] = [finalQs[j], finalQs[i]]
        }
      }
      if (quizLimit > 0 && finalQs.length > quizLimit && launchMode !== 'preview') {
        finalQs = finalQs.slice(0, quizLimit)
      }

      // Re-number sequentially for clean quiz display
      finalQs = finalQs.map((q, idx) => ({ ...q, number: idx + 1 }))

      const bookShort = pdfHandle.fileName.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ')
      const chapterLabel =
        chosen.length === 1 ? chosen[0].title.replace(/^\d{1,2}\.\s*/, '') : `${chosen.length} Chapters`
      const quizTitle = `${bookShort} — ${chapterLabel} (${finalQs.length} PYQs)`

      const overrideDuration =
        launchMode === 'practice' && practiceTimerMode === 'untimed'
          ? 0
          : practiceTimerMode === 'auto'
            ? Math.max(5, finalQs.length)
            : practiceTimerMode === 'custom'
              ? customQuizMinutes
              : Math.max(5, finalQs.length)

      const overrideNegative =
        quizNegMode === 'none' ? 0 : quizNegMode === 'rrb' ? 1 / 3 : 0.5

      const paper = buildPaperFromQuestions(finalQs, quizTitle, pdfHandle.fileName, {
        chapterName: chapterLabel,
        isChapterwise: true,
        overrideDuration,
        overrideNegative,
        overridePositive: quizNegMode === 'ssc' ? 2 : 1,
      })

      onPaperReady(paper, launchMode)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract chapter PYQs.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleImportSelectedShifts = async (launchPreview: boolean) => {
    if (!pdfHandle || selectedShiftIds.length === 0) return
    setError('')
    setIsLoading(true)
    const chosenShifts = pdfHandle.shifts.filter((s) => selectedShiftIds.includes(s.id))
    const builtPapers: Paper[] = []

    try {
      for (let i = 0; i < chosenShifts.length; i++) {
        const sh: PdfShiftRange = chosenShifts[i]
        const parsed = await parsePdfShift(pdfHandle, sh, examId, (pct, msg) => {
          const overall = Math.round(((i + pct / 100) / chosenShifts.length) * 100)
          setProgressPct(overall)
          setProgressMsg(`[${i + 1}/${chosenShifts.length}] ${sh.title}: ${msg}`)
        })
        if (parsed.questions.length > 0) {
          const baseName = pdfHandle.fileName.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ')
          const paperTitle =
            chosenShifts.length === 1 && title.trim() && title.trim() !== baseName
              ? title.trim()
              : `${sh.title} (${EXAM_PRESETS[examId].name})`
          builtPapers.push(
            buildPaperFromQuestions(parsed.questions, paperTitle, pdfHandle.fileName, {
              shiftLabel: sh.title,
            })
          )
        }
      }

      if (builtPapers.length === 0) {
        setError('Could not extract questions from the selected shift(s).')
      } else if (builtPapers.length === 1 && launchPreview) {
        onPaperReady(builtPapers[0], 'preview')
      } else {
        onBatchPapersAdded(builtPapers)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract shift paper.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleParsePasted = () => {
    setError('')
    if (!pastedText.trim()) {
      setError('Paste your question paper text first.')
      return
    }
    const qs = parseQuestionsFromText(pastedText, examId, title.trim() || 'Pasted Paper')
    if (qs.length === 0) {
      setError(
        'No questions detected. Use numbered format like "1. Question text" with options "A. ... B. ... C. ... D. ...".'
      )
      return
    }
    const paper = buildPaperFromQuestions(
      qs,
      title.trim() || `${EXAM_PRESETS[examId].name} — Custom Paper`,
      'Pasted Text'
    )
    onPaperReady(paper, 'preview')
  }

  const handleKeyFileUpload = async (file: File) => {
    try {
      const txt = await file.text()
      setSeparateKeyText(txt)
      setShowKeyBox(true)
    } catch {
      setError('Could not read answer key file.')
    }
  }

  const filteredRanges = activeRangeList.filter(
    (s) =>
      s.title.toLowerCase().includes(shiftSearch.toLowerCase()) ||
      (s.subjectGroup || '').toLowerCase().includes(shiftSearch.toLowerCase())
  )

  const toggleShift = (id: string) => {
    setSelectedShiftIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const isChapterwiseBook = pdfHandle?.pdfKind === 'chapterwise-book'

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">
          Upload Question Paper or PYQ Book
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Supports <strong>Full Shift Papers</strong> (with or without answer keys) AND{' '}
          <strong>Chapterwise PYQ Books</strong> (Maths, Reasoning, GK/GS — pick any chapter for instant practice!).
        </p>
      </div>

      {/* Step 1: Select Exam Blueprint */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
            1. Exam Pattern &amp; Marking Scheme
          </h2>
          {autoDetectedExam && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
              <Sparkles className="h-3.5 w-3.5" />
              Auto-detected: {EXAM_PRESETS[autoDetectedExam].name}
            </span>
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {EXAM_LIST.map((preset) => {
            const active = examId === preset.id
            return (
              <button
                key={preset.id}
                onClick={() => applyExamPreset(preset.id)}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  active
                    ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="text-[10px] font-bold uppercase text-slate-500">{preset.board}</div>
                <div className="mt-0.5 text-xs font-bold text-slate-900">{preset.name}</div>
              </button>
            )
          })}
        </div>

        {!isChapterwiseBook && (
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-500">Duration (mins)</span>
              <input
                type="number"
                min={1}
                max={300}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Math.max(1, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold tabular-nums outline-none focus:border-blue-500"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-500">Marks / Correct</span>
              <input
                type="number"
                step="0.25"
                min={0.25}
                value={positiveMarks}
                onChange={(e) => setPositiveMarks(Math.max(0.25, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold tabular-nums outline-none focus:border-blue-500"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-500">Negative / Wrong</span>
              <input
                type="number"
                step="0.01"
                min={0}
                value={Number(negativeMarks.toFixed(4))}
                onChange={(e) => setNegativeMarks(Math.max(0, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold tabular-nums outline-none focus:border-blue-500"
              />
            </label>
            <div className="flex items-end pb-1">
              {EXAM_PRESETS[examId].hasSectionalTiming ? (
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={sectionalLock}
                    onChange={(e) => setSectionalLock(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  15-min Sectional Lock
                </label>
              ) : (
                <div className="text-xs text-slate-400">Free navigation across all sections</div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Step 2: Upload File or Paste Text */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
            2. Upload Paper or Chapterwise Book PDF
          </h2>
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              onClick={() => setTab('file')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                tab === 'file' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Upload File
            </button>
            <button
              onClick={() => setTab('paste')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                tab === 'paste' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              Paste Text
            </button>
          </div>
        </div>

        {tab === 'file' ? (
          <>
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setDragActive(true)
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragActive(false)
                const file = e.dataTransfer.files?.[0]
                if (file) handleFileSelected(file)
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition sm:p-10 ${
                dragActive
                  ? 'border-blue-500 bg-blue-50'
                  : 'border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-blue-50/40'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.txt,.md,.csv,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) handleFileSelected(file)
                  e.target.value = ''
                }}
              />
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-100 text-blue-700">
                {isLoading ? (
                  <Loader2 className="h-7 w-7 animate-spin" />
                ) : (
                  <Upload className="h-7 w-7" />
                )}
              </div>
              <h3 className="mt-4 text-base font-bold text-slate-900">
                {isLoading
                  ? progressMsg || 'Processing file...'
                  : loadedFileName && pdfHandle
                    ? `Loaded: ${loadedFileName}`
                    : 'Drop any Shift Paper or Chapterwise PYQ Book PDF here'}
              </h3>
              <p className="mt-1.5 text-xs text-slate-500">
                Supports <strong>Chapterwise PYQ Books</strong> (Maths, Reasoning, GK/GS with answers &amp; Smart Approach),{' '}
                <strong>Multi-Shift PDFs</strong>, TXT, CSV, and JSON.
              </p>

              {!isLoading && (
                <div className="mt-5 flex flex-wrap justify-center gap-2 text-[11px] font-medium text-slate-600">
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 shadow-2xs ring-1 ring-slate-200">
                    <BookOpen className="h-3 w-3 text-indigo-600" />
                    Chapterwise PYQ Books
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 shadow-2xs ring-1 ring-slate-200">
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                    Auto Answer &amp; Solution Detection
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 shadow-2xs ring-1 ring-slate-200">
                    <Layers className="h-3 w-3 text-blue-600" />
                    Multi-Shift Outline Picker
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 shadow-2xs ring-1 ring-slate-200">
                    <FileSpreadsheet className="h-3 w-3 text-violet-600" />
                    Auto Figure &amp; Diagram Crop
                  </span>
                </div>
              )}

              {isLoading && (
                <div className="mx-auto mt-5 max-w-md">
                  <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="mt-1.5 text-xs font-semibold text-blue-700 tabular-nums">{progressPct}%</div>
                </div>
              )}
            </div>

            {/* CHAPTERWISE PYQ BOOK STUDIO */}
            {pdfHandle && isChapterwiseBook && (
              <div className="mt-6 space-y-5 rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-white to-blue-50/60 p-5">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        <BookOpen className="h-3 w-3" />
                        CHAPTERWISE PYQ BOOK
                      </span>
                      <span className="text-xs font-medium text-slate-600">
                        {pdfHandle.numPages} pages &bull; {pdfHandle.shifts.length} main{' '}
                        {pdfHandle.subChapters?.length ? 'subjects' : 'chapters'}
                        {pdfHandle.subChapters?.length ? ` · ${pdfHandle.subChapters.length} topics` : ''}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-slate-900">
                      Pick Chapter(s) for Simple Practice or Timed Quiz
                    </h3>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={shiftSearch}
                      onChange={(e) => setShiftSearch(e.target.value)}
                      placeholder="Search chapter or topic..."
                      className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-9 pr-3 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {/* Subject vs Sub-Chapter Toggle (e.g. for GK/GS books!) */}
                {pdfHandle.subChapters && pdfHandle.subChapters.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-xl bg-white p-1 ring-1 ring-slate-200">
                      <button
                        type="button"
                        onClick={() => {
                          setChapterLevel('subchapters')
                          setSelectedShiftIds([pdfHandle.subChapters![0].id])
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          chapterLevel === 'subchapters'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Topics / Chapters ({pdfHandle.subChapters.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChapterLevel('chapters')
                          setSelectedShiftIds([pdfHandle.shifts[0].id])
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          chapterLevel === 'chapters'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Full Subjects ({pdfHandle.shifts.length})
                      </button>
                    </div>
                    <span className="text-xs font-bold text-indigo-700">
                      {selectedShiftIds.length} selected
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedShiftIds(filteredRanges.slice(0, 5).map((s) => s.id))}
                    className="font-semibold text-indigo-700 hover:underline"
                  >
                    Select Top 5
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => setSelectedShiftIds([])}
                    className="font-semibold text-slate-600 hover:underline"
                  >
                    Clear Selection
                  </button>
                  {!pdfHandle.subChapters?.length && (
                    <span className="ml-auto font-bold text-indigo-700">
                      {selectedShiftIds.length} selected
                    </span>
                  )}
                </div>

                {/* Chapter Checklist */}
                <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredRanges.map((ch) => {
                    const checked = selectedShiftIds.includes(ch.id)
                    return (
                      <label
                        key={ch.id}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                          checked
                            ? 'border-indigo-500 bg-white shadow-xs ring-1 ring-indigo-500/30'
                            : 'border-slate-200 bg-white/75 hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleShift(ch.id)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold text-slate-900">{ch.title}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                            {ch.subjectGroup && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">
                                {ch.subjectGroup}
                              </span>
                            )}
                            {ch.questionCountHint ? (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-bold text-indigo-700">
                                {ch.questionCountHint} Qs
                              </span>
                            ) : (
                              <span>
                                p.{ch.startPage}–{ch.endPage}
                              </span>
                            )}
                          </div>
                        </div>
                      </label>
                    )
                  })}
                </div>

                {/* Quiz Builder Controls */}
                <div className="grid gap-3 rounded-xl border border-indigo-100 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">Questions per Test</label>
                    <select
                      value={quizLimit}
                      onChange={(e) => setQuizLimit(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                    >
                      {[10, 15, 20, 30, 50].map((n) => (
                        <option key={n} value={n}>
                          {n} Questions
                        </option>
                      ))}
                      <option value={0}>All Questions in Chapter</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">Timer Mode</label>
                    <select
                      value={practiceTimerMode}
                      onChange={(e) => setPracticeTimerMode(e.target.value as typeof practiceTimerMode)}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                    >
                      <option value="untimed">Untimed (Relaxed Practice)</option>
                      <option value="auto">Suggested (~1 min / Q)</option>
                      <option value="custom">Custom Minutes</option>
                    </select>
                    {practiceTimerMode === 'custom' && (
                      <input
                        type="number"
                        min={1}
                        max={240}
                        value={customQuizMinutes}
                        onChange={(e) => setCustomQuizMinutes(Math.max(1, Number(e.target.value)))}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold"
                        placeholder="Minutes"
                      />
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">Negative Marking</label>
                    <select
                      value={quizNegMode}
                      onChange={(e) => setQuizNegMode(e.target.value as typeof quizNegMode)}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                    >
                      <option value="none">None (+1 / 0)</option>
                      <option value="rrb">RRB (+1 / -1/3)</option>
                      <option value="ssc">SSC (+2 / -0.50)</option>
                    </select>
                  </div>

                  <div className="flex items-end pb-1">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={shuffleQs}
                        onChange={(e) => setShuffleQs(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                      />
                      <Shuffle className="h-3.5 w-3.5 text-indigo-600" />
                      Shuffle Questions
                    </label>
                  </div>
                </div>

                {/* Launch Buttons */}
                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    disabled={isLoading || selectedShiftIds.length === 0}
                    onClick={() => handleImportChapterwiseQuiz('preview')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Preview &amp; Save Full Chapter
                  </button>
                  <button
                    disabled={isLoading || selectedShiftIds.length === 0}
                    onClick={() => handleImportChapterwiseQuiz('mock')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-bold text-blue-800 transition hover:bg-blue-100 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Start Timed Quiz
                  </button>
                  <button
                    disabled={isLoading || selectedShiftIds.length === 0}
                    onClick={() => handleImportChapterwiseQuiz('practice')}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookOpen className="h-4 w-4" />}
                    Start Simple Practice
                  </button>
                </div>
              </div>
            )}

            {/* MULTI-SHIFT PDF SELECTOR */}
            {pdfHandle && !isChapterwiseBook && pdfHandle.shifts.length > 1 && (
              <div className="mt-6 space-y-4 rounded-2xl border border-blue-200 bg-blue-50/40 p-5">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        {pdfHandle.shifts.length} SHIFTS FOUND
                      </span>
                      <span className="text-xs font-medium text-slate-600">{pdfHandle.numPages} pages total</span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-slate-900">
                      Select Shift Paper(s) to Extract
                    </h3>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={shiftSearch}
                      onChange={(e) => setShiftSearch(e.target.value)}
                      placeholder="Filter shift or date..."
                      className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-9 pr-3 text-xs outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    onClick={() => setSelectedShiftIds(pdfHandle.shifts.map((s) => s.id))}
                    className="font-semibold text-blue-700 hover:underline"
                  >
                    Select All ({pdfHandle.shifts.length})
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    onClick={() => setSelectedShiftIds([pdfHandle.shifts[0].id])}
                    className="font-semibold text-blue-700 hover:underline"
                  >
                    First Shift Only
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    onClick={() => setSelectedShiftIds([])}
                    className="font-semibold text-slate-600 hover:underline"
                  >
                    Clear
                  </button>
                  <span className="ml-auto font-bold text-slate-700">
                    {selectedShiftIds.length} selected
                  </span>
                </div>

                <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {filteredRanges.map((sh) => {
                    const checked = selectedShiftIds.includes(sh.id)
                    return (
                      <label
                        key={sh.id}
                        className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                          checked
                            ? 'border-blue-500 bg-white shadow-xs ring-1 ring-blue-500/30'
                            : 'border-slate-200 bg-white/70 hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleShift(sh.id)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold text-slate-900">{sh.title}</div>
                          <div className="text-[11px] text-slate-500">
                            Pages {sh.startPage}–{sh.endPage} ({sh.endPage - sh.startPage + 1} pages)
                          </div>
                        </div>
                      </label>
                    )
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                  {selectedShiftIds.length > 1 ? (
                    <button
                      disabled={isLoading}
                      onClick={() => handleImportSelectedShifts(false)}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                    >
                      {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                      Extract &amp; Save {selectedShiftIds.length} Shift Papers
                    </button>
                  ) : (
                    <button
                      disabled={isLoading || selectedShiftIds.length === 0}
                      onClick={() => handleImportSelectedShifts(true)}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                    >
                      {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                      Extract &amp; Review Questions →
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-4">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Paper title (e.g., SSC CGL 2024 Tier-1 Shift 2)"
              className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
            <textarea
              rows={10}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder={`Paste questions with OR without answers here...\n\nExample:\n1. What is the SI unit of Force?\nA. Joule\nB. Newton\nC. Watt\nD. Pascal\nAns: B\n\n2. If 20% of x = 50, find x.\nA. 200  B. 250  C. 300  D. 150`}
              className="w-full rounded-xl border border-slate-200 p-4 font-mono text-xs leading-relaxed outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
            <div className="flex justify-end">
              <button
                onClick={handleParsePasted}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-blue-700"
              >
                <FileText className="h-4 w-4" />
                Parse Questions →
              </button>
            </div>
          </div>
        )}

        {/* Optional Separate Answer Key */}
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowKeyBox((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-blue-700"
            >
              <FileKey2 className="h-4 w-4 text-emerald-600" />
              {showKeyBox ? 'Hide' : 'Have a separate Answer Key?'} (Optional)
            </button>
            <div>
              <input
                ref={keyInputRef}
                type="file"
                accept=".txt,.csv,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleKeyFileUpload(f)
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                onClick={() => keyInputRef.current?.click()}
                className="text-xs font-semibold text-blue-600 hover:underline"
              >
                Upload Key File (.txt/.csv/.json)
              </button>
            </div>
          </div>

          {showKeyBox && (
            <textarea
              rows={3}
              value={separateKeyText}
              onChange={(e) => setSeparateKeyText(e.target.value)}
              placeholder='Paste answer key pairs like: 1.A  2.C  3.B  4.D  or  1-2, 2-4, 3-1  or JSON {"1":"B","2":"C"}'
              className="mt-2.5 w-full rounded-xl border border-slate-200 p-3 font-mono text-xs outline-none focus:border-emerald-500"
            />
          )}
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-medium text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  )
}
