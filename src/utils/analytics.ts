import { AttemptResult, Paper, Question, QuestionResponse } from '../types'
import { roundScore } from '../data/exams'

export interface SectionStats {
  section: string
  total: number
  keyed: number
  attempted: number
  correct: number
  wrong: number
  unattempted: number
  score: number
  maxScore: number
  accuracy: number
  timeSpentSeconds: number
  avgTimePerQuestion: number
}

export interface PaperAnalytics {
  total: number
  keyed: number
  attempted: number
  correct: number
  wrong: number
  unattempted: number
  markedCount: number
  answeredMarkedCount: number
  positiveScore: number
  negativePenalty: number
  netScore: number
  maxScore: number
  scorePercent: number
  accuracyPercent: number
  attemptRatePercent: number
  timeTakenSeconds: number
  durationAllottedSeconds: number
  avgTimePerAttempted: number
  avgTimePerCorrect: number
  avgTimePerWrong: number
  fastCorrect: number // <= 30s correct
  slowCorrect: number // > 60s correct
  sillyMistakes: number // <= 15s wrong
  timeTraps: number // > 90s wrong
  sectionStats: SectionStats[]
  weakestSection: SectionStats | null
  strongestSection: SectionStats | null
  estimatedBand: string
}

export function isResponseEvaluated(resp?: QuestionResponse): boolean {
  if (!resp || !resp.selectedOption) return false
  // In authentic SSC / RRB CBT, BOTH "Answered" and "Answered & Marked for Review" are evaluated
  return resp.status === 'answered' || resp.status === 'answered-marked' || Boolean(resp.selectedOption)
}

export function computeAnalytics(
  paper: Paper,
  responses: Record<string, QuestionResponse>,
  questionIds: string[],
  timeTakenSeconds: number,
  durationAllottedSeconds: number
): PaperAnalytics {
  const qMap = new Map(paper.questions.map((q) => [q.id, q]))
  const qs = questionIds.map((id) => qMap.get(id)).filter((q): q is Question => Boolean(q))

  let correct = 0
  let wrong = 0
  let attempted = 0
  let keyed = 0
  let markedCount = 0
  let answeredMarkedCount = 0
  let fastCorrect = 0
  let slowCorrect = 0
  let sillyMistakes = 0
  let timeTraps = 0
  let timeOnAttempted = 0
  let timeOnCorrect = 0
  let timeOnWrong = 0

  const secMap = new Map<string, SectionStats>()
  const ensureSec = (name: string) => {
    if (!secMap.has(name)) {
      secMap.set(name, {
        section: name,
        total: 0,
        keyed: 0,
        attempted: 0,
        correct: 0,
        wrong: 0,
        unattempted: 0,
        score: 0,
        maxScore: 0,
        accuracy: 0,
        timeSpentSeconds: 0,
        avgTimePerQuestion: 0,
      })
    }
    return secMap.get(name)!
  }

  for (const q of qs) {
    const resp = responses[q.id]
    const sec = ensureSec(q.section)
    const t = resp?.timeSpentSeconds || 0
    sec.total++
    sec.maxScore += paper.positiveMarks
    sec.timeSpentSeconds += t

    if (resp?.status === 'marked') markedCount++
    if (resp?.status === 'answered-marked') answeredMarkedCount++

    const hasKey = Boolean(q.correctAnswer)
    if (hasKey) {
      keyed++
      sec.keyed++
    }

    if (isResponseEvaluated(resp)) {
      attempted++
      sec.attempted++
      timeOnAttempted += t
      if (hasKey) {
        if (resp!.selectedOption === q.correctAnswer) {
          correct++
          sec.correct++
          sec.score += paper.positiveMarks
          timeOnCorrect += t
          if (t <= 30) fastCorrect++
          if (t > 60) slowCorrect++
        } else {
          wrong++
          sec.wrong++
          sec.score -= paper.negativeMarks
          timeOnWrong += t
          if (t <= 15) sillyMistakes++
          if (t > 90) timeTraps++
        }
      }
    } else {
      sec.unattempted++
    }
  }

  const positiveScore = roundScore(correct * paper.positiveMarks)
  const negativePenalty = roundScore(wrong * paper.negativeMarks)
  const netScore = roundScore(positiveScore - negativePenalty)
  const maxScore = roundScore(qs.length * paper.positiveMarks)
  const evaluatedKeyed = correct + wrong
  const accuracyPercent = evaluatedKeyed > 0 ? roundScore((correct / evaluatedKeyed) * 100) : 0
  const attemptRatePercent = qs.length > 0 ? roundScore((attempted / qs.length) * 100) : 0
  const scorePercent = maxScore > 0 ? roundScore((Math.max(0, netScore) / maxScore) * 100) : 0

  const sectionStats = Array.from(secMap.values()).map((s) => {
    const evalS = s.correct + s.wrong
    return {
      ...s,
      score: roundScore(s.score),
      maxScore: roundScore(s.maxScore),
      accuracy: evalS > 0 ? roundScore((s.correct / evalS) * 100) : 0,
      avgTimePerQuestion: s.total > 0 ? Math.round(s.timeSpentSeconds / s.total) : 0,
    }
  })

  const scoredSecs = sectionStats.filter((s) => s.correct + s.wrong > 0)
  const weakestSection = scoredSecs.length > 0 ? [...scoredSecs].sort((a, b) => a.accuracy - b.accuracy)[0] : null
  const strongestSection = scoredSecs.length > 0 ? [...scoredSecs].sort((a, b) => b.accuracy - a.accuracy)[0] : null

  let estimatedBand = 'Unscored'
  if (keyed > 0) {
    if (scorePercent >= 85) estimatedBand = 'Top 5% — Exam Ready'
    else if (scorePercent >= 72) estimatedBand = 'Strong Contender (Safe Zone)'
    else if (scorePercent >= 58) estimatedBand = 'Borderline Cutoff Zone'
    else if (scorePercent >= 42) estimatedBand = 'Building Momentum'
    else estimatedBand = 'Needs Concept Revision'
  }

  return {
    total: qs.length,
    keyed,
    attempted,
    correct,
    wrong,
    unattempted: qs.length - attempted,
    markedCount,
    answeredMarkedCount,
    positiveScore,
    negativePenalty,
    netScore,
    maxScore,
    scorePercent,
    accuracyPercent,
    attemptRatePercent,
    timeTakenSeconds,
    durationAllottedSeconds,
    avgTimePerAttempted: attempted > 0 ? Math.round(timeOnAttempted / attempted) : 0,
    avgTimePerCorrect: correct > 0 ? Math.round(timeOnCorrect / correct) : 0,
    avgTimePerWrong: wrong > 0 ? Math.round(timeOnWrong / wrong) : 0,
    fastCorrect,
    slowCorrect,
    sillyMistakes,
    timeTraps,
    sectionStats,
    weakestSection,
    strongestSection,
    estimatedBand,
  }
}

export function buildAttemptResult(
  paper: Paper,
  mode: AttemptResult['mode'],
  startedAt: number,
  timeTakenSeconds: number,
  durationAllottedSeconds: number,
  responses: Record<string, QuestionResponse>,
  questionIds: string[],
  isSubAttempt?: boolean,
  subAttemptLabel?: string
): AttemptResult {
  const analytics = computeAnalytics(paper, responses, questionIds, timeTakenSeconds, durationAllottedSeconds)
  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    paperId: paper.id,
    paperTitle: paper.title,
    examId: paper.examId,
    mode,
    startedAt,
    completedAt: Date.now(),
    durationAllottedSeconds,
    timeTakenSeconds,
    positiveMarks: paper.positiveMarks,
    negativeMarks: paper.negativeMarks,
    sections: Array.from(new Set(paper.questions.filter((q) => questionIds.includes(q.id)).map((q) => q.section))),
    responses,
    questionIds,
    isSubAttempt,
    subAttemptLabel,
    score: analytics.netScore,
    maxScore: analytics.maxScore,
    correctCount: analytics.correct,
    wrongCount: analytics.wrong,
    unattemptedCount: analytics.unattempted,
    accuracyPercent: analytics.accuracyPercent,
    hasAllAnswers: analytics.keyed === analytics.total && analytics.total > 0,
    answeredKeyCount: analytics.keyed,
    totalCount: analytics.total,
  }
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  }
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

export function formatSecondsShort(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const rem = s % 60
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`
}

export function exportAttemptCsv(paper: Paper, attempt: AttemptResult): void {
  const qMap = new Map(paper.questions.map((q) => [q.id, q]))
  const header = ['Q#', 'Section', 'Topic', 'Your Answer', 'Correct Answer', 'Result', 'Time (s)', 'Question', 'Explanation']
  const esc = (v: string | number | undefined | null) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const rows = attempt.questionIds.map((id) => {
    const q = qMap.get(id)
    if (!q) return ''
    const r = attempt.responses[id]
    const sel = r?.selectedOption || ''
    const corr = q.correctAnswer || ''
    const res = !sel ? 'Unattempted' : !corr ? 'Pending Key' : sel === corr ? 'Correct' : 'Wrong'
    return [q.number, q.section, q.topic || '', sel, corr, res, Math.round(r?.timeSpentSeconds || 0), q.text, q.explanation || '']
      .map(esc)
      .join(',')
  })
  const csv = [header.join(','), ...rows].join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${paper.title.replace(/[^\w\-]+/g, '_')}_analysis.csv`
  a.click()
  URL.revokeObjectURL(url)
}
