import { AiProvider, AiSettings, OptionKey, Question } from '../types'

interface AiSolvedItem {
  number: number
  correctAnswer: OptionKey
  explanation: string
  shortcut?: string
  topic?: string
  difficulty?: 'Easy' | 'Medium' | 'Hard'
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'
export const GEMINI_MODEL_OPTIONS = [
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Recommended · Free tier)' },
  { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash (Higher accuracy)' },
  { id: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite (Fallback)' },
]

export const GROQ_MODEL_OPTIONS = [
  { id: 'llama-3.3-70b-versatile', label: 'llama-3.3-70b-versatile (Recommended · Free tier)' },
  { id: 'llama-3.1-8b-instant', label: 'llama-3.1-8b-instant (Ultra fast)' },
]

export const OPENROUTER_MODEL_OPTIONS = [
  { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B (Free)' },
  { id: 'google/gemma-3-27b-it:free', label: 'Gemma 3 27B (Free)' },
]

const GEMINI_FALLBACK_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-2.5-flash-lite',
]

const RETRY_DELAYS_MS = [2000, 4000, 8000]

export function getProviderBaseUrl(provider: AiProvider, customBaseUrl?: string): string {
  if (provider === 'groq') return 'https://api.groq.com/openai/v1'
  if (provider === 'openrouter') return 'https://openrouter.ai/api/v1'
  return (customBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')
}

export function getDefaultModelForProvider(provider: AiProvider): string {
  if (provider === 'gemini') return DEFAULT_GEMINI_MODEL
  if (provider === 'groq') return 'llama-3.3-70b-versatile'
  if (provider === 'openrouter') return 'meta-llama/llama-3.3-70b-instruct:free'
  return 'gpt-4o-mini'
}

class AiHttpError extends Error {
  status: number
  rawBody: string
  provider: AiProvider
  model: string

  constructor(status: number, rawBody: string, provider: AiProvider, model: string, message: string) {
    super(message)
    this.status = status
    this.rawBody = rawBody
    this.provider = provider
    this.model = model
  }
}

function formatFriendlyError(status: number, rawBody: string, provider: AiProvider, model: string): string {
  const lower = rawBody.toLowerCase()
  const label =
    provider === 'gemini'
      ? 'Google Gemini'
      : provider === 'groq'
        ? 'Groq'
        : provider === 'openrouter'
          ? 'OpenRouter'
          : 'OpenAI-compatible API'

  if (status === 404 && provider === 'gemini') {
    return `${label} model "${model}" is not available for your account (404). Update model to "gemini-3.5-flash-lite" in Settings.`
  }
  if (status === 503) {
    return `${label} (${model}) is temporarily experiencing high demand (503). Automatic retries did not succeed — wait 30–60s or configure a free Groq fallback in Settings.`
  }
  if (status === 429) {
    if (lower.includes('insufficient_quota') || lower.includes('no credits') || lower.includes('exceeded your current quota')) {
      return `${label} account has no API credits remaining. Switch to Google Gemini (free tier) or Groq (free tier) in Settings — ChatGPT Plus does not include OpenAI API credits.`
    }
    return `${label} rate limit reached (429). Wait a minute or switch to a fallback provider in Settings.`
  }
  if (status === 401 || status === 403 || lower.includes('api_key_invalid') || lower.includes('invalid api key')) {
    return `${label} rejected your API key (${status}). Double-check your key in Settings.`
  }
  return `${label} error (${status}): ${rawBody.slice(0, 180)}`
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function singleRequest(
  provider: AiProvider,
  apiKey: string,
  model: string,
  baseUrl: string | undefined,
  prompt: string,
  forceJson = true
): Promise<string> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) {
    throw new Error('Add an AI API key in Settings to use Auto-Solve & step-by-step explanations.')
  }

  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`
    const generationConfig: Record<string, unknown> = { temperature: 0.1 }
    if (forceJson) generationConfig.responseMimeType = 'application/json'

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig,
      }),
    })
    if (!res.ok) {
      const errText = await res.text()
      throw new AiHttpError(res.status, errText, provider, model, formatFriendlyError(res.status, errText, provider, model))
    }
    const data = await res.json()
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || ''
  }

  // OpenAI-compatible (Groq, OpenRouter, OpenAI, custom)
  const base = getProviderBaseUrl(provider, baseUrl)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${cleanKey}`,
  }
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = window.location.origin
    headers['X-Title'] = 'ParikshaLab'
  }
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: 'You are an expert SSC & RRB competitive exam tutor. Reply only with valid JSON when requested.' },
        { role: 'user', content: prompt },
      ],
    }),
  })
  if (!res.ok) {
    const errText = await res.text()
    throw new AiHttpError(res.status, errText, provider, model, formatFriendlyError(res.status, errText, provider, model))
  }
  const data = await res.json()
  return data?.choices?.[0]?.message?.content || ''
}

async function callWithRetry(
  provider: AiProvider,
  apiKey: string,
  model: string,
  baseUrl: string | undefined,
  prompt: string,
  forceJson: boolean,
  onStatus?: (msg: string) => void
): Promise<string> {
  for (let i = 0; i <= RETRY_DELAYS_MS.length; i++) {
    try {
      return await singleRequest(provider, apiKey, model, baseUrl, prompt, forceJson)
    } catch (err) {
      const status = err instanceof AiHttpError ? err.status : 0
      const shouldRetry = (status === 503 || status === 429) && i < RETRY_DELAYS_MS.length
      // Don't retry OpenAI billing exhaustion errors
      const isQuotaBilled =
        err instanceof AiHttpError &&
        /insufficient_quota|no credits|exceeded your current quota/i.test(err.rawBody)
      if (!shouldRetry || isQuotaBilled) {
        throw err
      }
      const delayMs = RETRY_DELAYS_MS[i]
      onStatus?.(
        `${provider === 'gemini' ? 'Gemini' : provider} (${model}) busy [${status}] — retrying in ${delayMs / 1000}s (${i + 1}/${RETRY_DELAYS_MS.length})...`
      )
      await sleep(delayMs)
    }
  }
  throw new Error('Request failed after retries.')
}

async function callModel(
  settings: AiSettings,
  prompt: string,
  forceJson = true,
  onStatus?: (msg: string) => void
): Promise<{ text: string; usedProvider: AiProvider; usedModel: string }> {
  if (!settings.apiKey.trim()) {
    throw new Error('Add an AI API key in Settings to use Auto-Solve & step-by-step explanations.')
  }

  const primaryModel = settings.model?.trim() || getDefaultModelForProvider(settings.provider)
  let lastError: unknown = null

  // 1. Primary model with exponential backoff
  try {
    const text = await callWithRetry(
      settings.provider,
      settings.apiKey,
      primaryModel,
      settings.baseUrl,
      prompt,
      forceJson,
      onStatus
    )
    return { text, usedProvider: settings.provider, usedModel: primaryModel }
  } catch (err) {
    lastError = err
    const status = err instanceof AiHttpError ? err.status : 0

    // 2. Auto-fallback across other Gemini models on 404 (deprecated) or 503 (high demand)
    if (settings.provider === 'gemini' && (status === 404 || status === 503)) {
      const altModels = GEMINI_FALLBACK_CHAIN.filter((m) => m !== primaryModel)
      for (const alt of altModels) {
        try {
          onStatus?.(`Switching from ${primaryModel} to ${alt}...`)
          const text = await singleRequest('gemini', settings.apiKey, alt, undefined, prompt, forceJson)
          return { text, usedProvider: 'gemini', usedModel: alt }
        } catch (altErr) {
          lastError = altErr
        }
      }
    }
  }

  // 3. Optional Fallback Provider (e.g., Groq free tier / OpenRouter)
  const fb = settings.fallback
  if (fb?.enabled && fb.apiKey?.trim()) {
    const fbModel = fb.model?.trim() || getDefaultModelForProvider(fb.provider)
    try {
      onStatus?.(`Primary unavailable — trying fallback ${fb.provider} (${fbModel})...`)
      const text = await callWithRetry(
        fb.provider,
        fb.apiKey,
        fbModel,
        fb.baseUrl,
        prompt,
        forceJson,
        onStatus
      )
      return { text, usedProvider: fb.provider, usedModel: fbModel }
    } catch (fbErr) {
      lastError = fbErr
    }
  }

  throw lastError instanceof Error ? lastError : new Error('AI request failed.')
}

function buildPrompt(questions: Question[], examName: string): string {
  const payload = questions.map((q) => ({
    number: q.number,
    question: q.text,
    options: Object.fromEntries(q.options.map((o) => [o.key, o.text])),
    knownAnswer: q.correctAnswer || undefined,
  }))

  return `You are an expert Indian competitive exam teacher (${examName} — SSC CGL / CHSL / RRB NTPC / Group D).
For each question below, return a JSON array of objects with exact fields:
- "number": number (matching input)
- "correctAnswer": "A" | "B" | "C" | "D" (use knownAnswer if provided and valid; otherwise solve carefully)
- "explanation": concise step-by-step solution (2-4 clear sentences)
- "shortcut": optional exam-hall trick or formula (empty string if none)
- "topic": specific topic (e.g., "Profit & Loss", "Syllogism", "Indian Polity", "Idioms")
- "difficulty": "Easy" | "Medium" | "Hard"

Return ONLY valid JSON array, no markdown fences, no extra prose.

Questions:
${JSON.stringify(payload, null, 2)}`
}

function extractJsonArray(text: string): AiSolvedItem[] {
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
  const start = cleaned.indexOf('[')
  const end = cleaned.lastIndexOf(']')
  if (start === -1 || end === -1) return []
  try {
    const arr = JSON.parse(cleaned.slice(start, end + 1))
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

export async function testAiConnection(
  settings: AiSettings,
  onStatus?: (msg: string) => void
): Promise<{ ok: true; usedProvider: AiProvider; usedModel: string; latencyMs: number }> {
  const start = performance.now()
  const res = await callModel(
    settings,
    'Reply with ONLY the word READY.',
    false,
    onStatus
  )
  return {
    ok: true,
    usedProvider: res.usedProvider,
    usedModel: res.usedModel,
    latencyMs: Math.round(performance.now() - start),
  }
}

export async function solveQuestionsWithAi(
  questions: Question[],
  settings: AiSettings,
  examName: string,
  onProgress?: (done: number, total: number) => void,
  onStatus?: (msg: string) => void
): Promise<Map<string, Partial<Question>>> {
  const results = new Map<string, Partial<Question>>()
  const batchSize = 10
  for (let i = 0; i < questions.length; i += batchSize) {
    const batch = questions.slice(i, i + batchSize)
    const prompt = buildPrompt(batch, examName)
    onStatus?.(`Solving Q${batch[0].number}–Q${batch[batch.length - 1].number}...`)
    const { text } = await callModel(settings, prompt, true, onStatus)
    const solved = extractJsonArray(text)
    for (const item of solved) {
      const match = batch.find((q) => q.number === item.number)
      if (!match) continue
      const ans = ['A', 'B', 'C', 'D'].includes(String(item.correctAnswer).toUpperCase())
        ? (String(item.correctAnswer).toUpperCase() as OptionKey)
        : match.correctAnswer
      results.set(match.id, {
        correctAnswer: match.correctAnswer || ans || undefined,
        answerSource: match.correctAnswer ? match.answerSource : ans ? 'ai' : undefined,
        explanation: item.explanation || match.explanation,
        shortcut: item.shortcut || match.shortcut,
        topic: item.topic || match.topic,
        difficulty: item.difficulty || match.difficulty,
      })
    }
    onProgress?.(Math.min(i + batch.length, questions.length), questions.length)
  }
  onStatus?.('')
  return results
}

export async function explainSingleQuestion(
  question: Question,
  settings: AiSettings,
  examName: string,
  onStatus?: (msg: string) => void
): Promise<Partial<Question>> {
  const map = await solveQuestionsWithAi([question], settings, examName, undefined, onStatus)
  return map.get(question.id) || {}
}
