import { useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  FileKey2,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react'
import { ExamId, Paper, Question } from '../types'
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

  // PDF multi-shift state
  const [pdfHandle, setPdfHandle] = useState<LoadedPdfHandle | null>(null)
  const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>([])
  const [shiftSearch, setShiftSearch] = useState('')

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

  const buildPaperFromQuestions = (
    questions: Question[],
    paperTitle: string,
    sourceName: string,
    shiftLabel?: string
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

    // Scale duration nicely if it's a short custom sample
    let finalDuration = durationMinutes
    if (withKey.length < 25 && durationMinutes === preset.durationMinutes) {
      finalDuration = Math.max(5, Math.round(withKey.length * (preset.durationMinutes / preset.totalQuestions)))
    }

    return {
      id: `paper-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: paperTitle,
      examId,
      sourceFileName: sourceName,
      createdAt: Date.now(),
      durationMinutes: finalDuration,
      positiveMarks,
      negativeMarks,
      sectionalLock: sectionalLock && preset.hasSectionalTiming,
      sections,
      questions: withKey,
      hasAnswerKey: withKey.some((q) => Boolean(q.correctAnswer)),
      shiftLabel,
    }
  }

  const handleFileSelected = async (file: File) => {
    setError('')
    setPdfHandle(null)
    setSelectedShiftIds([])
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
        if (handle.shifts.length === 1) {
          setSelectedShiftIds([handle.shifts[0].id])
          setProgressMsg('Extracting questions & scanning for highlighted answers...')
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
              'No structured text questions found in this PDF. It may be a scanned image PDF. Try pasting the text in the "Paste Text" tab or upload a text-searchable PDF.'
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
          // Pre-select the first shift for instant convenience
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
          const paperTitle = chosenShifts.length === 1 && title.trim() && title.trim() !== baseName
            ? title.trim()
            : `${sh.title} (${EXAM_PRESETS[examId].name})`
          builtPapers.push(
            buildPaperFromQuestions(parsed.questions, paperTitle, pdfHandle.fileName, sh.title)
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

  const filteredShifts = pdfHandle
    ? pdfHandle.shifts.filter((s) => s.title.toLowerCase().includes(shiftSearch.toLowerCase()))
    : []

  const toggleShift = (id: string) => {
    setSelectedShiftIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">Upload Question Paper</h1>
        <p className="mt-1 text-sm text-slate-500">
          Works with papers <strong>with answers</strong> (green highlights, ticks, inline answers, trailing key)
          or <strong>without answers</strong> (add key later or solve with AI).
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
      </div>

      {/* Step 2: Upload File or Paste Text */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
            2. Upload Paper Source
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
              className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition sm:p-12 ${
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
                    : 'Drop your Question Paper PDF here, or click to browse'}
              </h3>
              <p className="mt-1.5 text-xs text-slate-500">
                Supports <strong>PDF</strong> (single paper OR multi-shift compilations like RRB NTPC 32-Paper PDF),{' '}
                <strong>TXT</strong>, <strong>CSV</strong>, and <strong>JSON</strong>.
              </p>

              {!isLoading && (
                <div className="mt-5 flex flex-wrap justify-center gap-2 text-[11px] font-medium text-slate-600">
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 shadow-2xs ring-1 ring-slate-200">
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                    Green Highlight Key Detection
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

            {/* Multi-Shift PDF Selector */}
            {pdfHandle && pdfHandle.shifts.length > 1 && (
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
                  {filteredShifts.map((sh) => {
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
              placeholder="Paste answer key pairs like: 1.A  2.C  3.B  4.D  or  1-2, 2-4, 3-1  or JSON {&quot;1&quot;:&quot;B&quot;,&quot;2&quot;:&quot;C&quot;}"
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
