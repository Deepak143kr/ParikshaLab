export type ExamId =
  | 'ssc-cgl-t1'
  | 'ssc-chsl-t1'
  | 'rrb-ntpc-cbt1'
  | 'rrb-ntpc-cbt2'
  | 'rrb-group-d'
  | 'custom'

export interface SectionBlueprint {
  id: string
  name: string
  shortName: string
  questionCount: number
  durationMinutes?: number // For sectional timing (e.g., SSC CGL/CHSL 15 mins)
  keywords: string[] // Auto-classification hints
}

export interface ExamPreset {
  id: ExamId
  name: string
  fullName: string
  board: 'SSC' | 'RRB' | 'Custom'
  totalQuestions: number
  totalMarks: number
  durationMinutes: number
  positiveMarks: number
  negativeMarks: number // Absolute value deducted per wrong answer
  negativeLabel: string
  hasSectionalTiming: boolean
  defaultSectionalLock: boolean
  sections: SectionBlueprint[]
  accentColor: string
  description: string
}

export type OptionKey = 'A' | 'B' | 'C' | 'D'

export interface QuestionOption {
  key: OptionKey
  text: string
  imageDataUrl?: string
}

export interface Question {
  id: string
  number: number
  text: string
  options: QuestionOption[]
  correctAnswer?: OptionKey | null // Undefined/null if uploaded without answer key
  chosenByCandidate?: OptionKey | null // If official response sheet shows user's original choice
  explanation?: string
  shortcut?: string
  section: string
  topic?: string
  difficulty?: 'Easy' | 'Medium' | 'Hard'
  marks?: number
  negativeMarks?: number
  imageDataUrl?: string // Optional figure/diagram snapshot from PDF
  sourcePage?: number
  shiftName?: string
  sourceShiftDate?: string
  extraNote?: string
  answerSource?: 'pdf-highlight' | 'pdf-text' | 'answer-key' | 'ai' | 'manual' | 'sample'
}

export interface ParsedPaperShift {
  id: string
  title: string
  examDate?: string
  examTime?: string
  questionCount: number
  answeredCount: number
  questions: Question[]
}

export interface Paper {
  id: string
  title: string
  examId: ExamId
  sourceFileName?: string
  createdAt: number
  durationMinutes: number
  positiveMarks: number
  negativeMarks: number
  sectionalLock: boolean
  sections: { name: string; durationMinutes?: number }[]
  questions: Question[]
  hasAnswerKey: boolean
  shiftLabel?: string
  chapterName?: string
  isChapterwise?: boolean
  tags?: string[]
  isSample?: boolean
}

export type QuestionVisitStatus =
  | 'not-visited'
  | 'not-answered'
  | 'answered'
  | 'marked'
  | 'answered-marked'

export interface QuestionResponse {
  selectedOption: OptionKey | null
  status: QuestionVisitStatus
  timeSpentSeconds: number
  visitedCount: number
  bookmarked?: boolean
  note?: string
}

export type TestMode = 'mock' | 'practice'

export interface AttemptResult {
  id: string
  paperId: string
  paperTitle: string
  examId: ExamId
  mode: TestMode
  startedAt: number
  completedAt: number
  durationAllottedSeconds: number
  timeTakenSeconds: number
  positiveMarks: number
  negativeMarks: number
  sections: string[]
  responses: Record<string, QuestionResponse>
  questionIds: string[] // Subset if re-attempting wrong/skipped
  isSubAttempt?: boolean
  subAttemptLabel?: string
  // Computed snapshot for quick history cards
  score: number
  maxScore: number
  correctCount: number
  wrongCount: number
  unattemptedCount: number
  accuracyPercent: number
  hasAllAnswers: boolean
  answeredKeyCount: number
  totalCount: number
}

export interface InProgressSession {
  paperId: string
  mode: TestMode
  startedAt: number
  remainingSeconds: number
  currentQuestionIndex: number
  currentSection: string
  sectionRemainingSeconds: Record<string, number>
  lockedSections: string[]
  responses: Record<string, QuestionResponse>
  questionIds: string[]
  isSubAttempt?: boolean
  subAttemptLabel?: string
  elapsedActiveSeconds: number
  lastUpdatedAt: number
}

export type AiProvider = 'gemini' | 'groq' | 'openrouter' | 'openai-compat'

export interface AiFallbackConfig {
  enabled: boolean
  provider: AiProvider
  apiKey: string
  model: string
  baseUrl?: string
}

export interface AiSettings {
  provider: AiProvider
  apiKey: string
  model: string
  baseUrl?: string
  fallback?: AiFallbackConfig
}

export interface AuthUser {
  id: string
  username: string
  email: string
  displayName: string
  createdAt: number
}

export type AppView =
  | 'dashboard'
  | 'upload'
  | 'preview'
  | 'test'
  | 'results'
  | 'history'
  | 'settings'
