import { useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react'
import { AiProvider, AiSettings, AuthUser } from '../types'
import {
  GEMINI_MODEL_OPTIONS,
  GROQ_MODEL_OPTIONS,
  OPENROUTER_MODEL_OPTIONS,
  getDefaultModelForProvider,
  testAiConnection,
} from '../utils/aiSolver'

interface SettingsViewProps {
  settings: AiSettings
  onSave: (settings: AiSettings) => void
  onClearAllData: () => void
  paperCount: number
  attemptCount: number
  user: AuthUser | null
  backendAvailable: boolean
  dbPath?: string
  onOpenAuth: (mode: 'login' | 'register') => void
}

const PROVIDER_CARDS: { id: AiProvider; label: string; badge: string; sub: string; badgeCls: string }[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    badge: 'Recommended · Free tier',
    sub: 'Best choice. Uses gemini-3.5-flash-lite with auto-retry on 503.',
    badgeCls: 'bg-emerald-50 text-emerald-700',
  },
  {
    id: 'groq',
    label: 'Groq',
    badge: 'Free tier alternative',
    sub: 'Very fast Llama models. Great primary or fallback.',
    badgeCls: 'bg-blue-50 text-blue-700',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    badge: 'Free models available',
    sub: 'Access multiple free/open models with one key.',
    badgeCls: 'bg-violet-50 text-violet-700',
  },
  {
    id: 'openai-compat',
    label: 'OpenAI / Custom',
    badge: 'Paid API credits',
    sub: 'ChatGPT Plus does NOT include free OpenAI API credits.',
    badgeCls: 'bg-amber-50 text-amber-800',
  },
]

export function SettingsView({
  settings,
  onSave,
  onClearAllData,
  paperCount,
  attemptCount,
  user,
  backendAvailable,
  dbPath,
  onOpenAuth,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AiSettings>({
    ...settings,
    fallback: settings.fallback || {
      enabled: false,
      provider: 'groq',
      apiKey: '',
      model: 'llama-3.3-70b-versatile',
      baseUrl: '',
    },
  })
  const [showKey, setShowKey] = useState(false)
  const [showFallbackKey, setShowFallbackKey] = useState(false)
  const [savedToast, setSavedToast] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testStatus, setTestStatus] = useState('')
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null)

  const handleSave = () => {
    onSave(draft)
    setSavedToast(true)
    setTimeout(() => setSavedToast(false), 2500)
  }

  const handleTestConnection = async () => {
    setTesting(true)
    setTestResult(null)
    setTestStatus('Testing connection...')
    try {
      const res = await testAiConnection(draft, (m) => setTestStatus(m))
      setTestResult({
        ok: true,
        msg: `Connected! ${res.usedProvider} (${res.usedModel}) replied in ${res.latencyMs} ms.`,
      })
      onSave(draft)
    } catch (err) {
      setTestResult({
        ok: false,
        msg: err instanceof Error ? err.message : 'Connection failed.',
      })
    } finally {
      setTesting(false)
      setTestStatus('')
    }
  }

  const modelPresets =
    draft.provider === 'gemini'
      ? GEMINI_MODEL_OPTIONS
      : draft.provider === 'groq'
        ? GROQ_MODEL_OPTIONS
        : draft.provider === 'openrouter'
          ? OPENROUTER_MODEL_OPTIONS
          : []

  const fb = draft.fallback!
  const fbPresets =
    fb.provider === 'groq'
      ? GROQ_MODEL_OPTIONS
      : fb.provider === 'openrouter'
        ? OPENROUTER_MODEL_OPTIONS
        : fb.provider === 'gemini'
          ? GEMINI_MODEL_OPTIONS
          : []

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Manage your saved account storage and optional free AI solver configuration.
        </p>
      </div>

      {/* Where User Data Is Saved */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                user ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'
              }`}
            >
              {user ? <Database className="h-5 w-5" /> : <HardDrive className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {user ? `Signed in as ${user.displayName} (@${user.username})` : 'Guest Mode (Browser Storage)'}
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                {user ? (
                  <>
                    Your uploaded papers, test results, and paused mocks are saved in the{' '}
                    <strong>SQLite database</strong> on your server (<code>{dbPath || 'data/parikshalab.sqlite'}</code>).
                    You can clear your browser cache or log in from another browser on the same server and keep everything.
                  </>
                ) : (
                  <>
                    Currently your data is saved <strong>only inside this browser</strong> (IndexedDB{' '}
                    <code>parikshalab_db</code>). Create a free account to save all tests permanently in the server&apos;s
                    SQLite database{backendAvailable ? '' : ' (start with npm run dev:all)'}.
                  </>
                )}
              </p>
            </div>
          </div>

          {!user && (
            <div className="flex shrink-0 gap-2">
              <button
                onClick={() => onOpenAuth('login')}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Sign In
              </button>
              <button
                onClick={() => onOpenAuth('register')}
                className="rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700"
              >
                Register
              </button>
            </div>
          )}
        </div>
      </div>

      {/* AI Solver Config */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">AI Auto-Solver &amp; Solution Generator</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Built-in <strong>exponential backoff retry (2s → 4s → 8s)</strong> for Gemini 503 high-demand spikes
              plus automatic model fallback.
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-5">
          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500">
              Primary Provider
            </label>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {PROVIDER_CARDS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      provider: p.id,
                      model: getDefaultModelForProvider(p.id),
                    })
                  }
                  className={`rounded-xl border p-3.5 text-left transition ${
                    draft.provider === p.id
                      ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">{p.label}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${p.badgeCls}`}>
                      {p.badge}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">{p.sub}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
              API Key ({draft.provider})
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type={showKey ? 'text' : 'password'}
                value={draft.apiKey}
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                placeholder={
                  draft.provider === 'gemini'
                    ? 'AIza... (from Google AI Studio)'
                    : draft.provider === 'groq'
                      ? 'gsk_... (from console.groq.com)'
                      : 'API key...'
                }
                className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-10 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Model Name
              </label>
              <input
                type="text"
                value={draft.model}
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                placeholder={getDefaultModelForProvider(draft.provider)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-xs outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              />
              {modelPresets.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {modelPresets.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDraft({ ...draft, model: opt.id })}
                      className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                        draft.model === opt.id
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {opt.id}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {draft.provider === 'openai-compat' && (
              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                  Base URL
                </label>
                <input
                  type="text"
                  value={draft.baseUrl || ''}
                  onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                  placeholder="https://api.openai.com/v1"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
            )}
          </div>

          {/* Optional Fallback Provider */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-amber-500" />
                <span className="text-xs font-bold text-slate-900">
                  Enable Automatic Fallback Provider (Recommended for 503 Spikes)
                </span>
              </div>
              <input
                type="checkbox"
                checked={fb.enabled}
                onChange={(e) =>
                  setDraft({ ...draft, fallback: { ...fb, enabled: e.target.checked } })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>

            {fb.enabled && (
              <div className="mt-3.5 space-y-3 border-t border-slate-200 pt-3.5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">Fallback Provider</label>
                    <select
                      value={fb.provider}
                      onChange={(e) => {
                        const prov = e.target.value as AiProvider
                        setDraft({
                          ...draft,
                          fallback: {
                            ...fb,
                            provider: prov,
                            model: getDefaultModelForProvider(prov),
                          },
                        })
                      }}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-blue-500"
                    >
                      <option value="groq">Groq (Free tier)</option>
                      <option value="openrouter">OpenRouter (Free models)</option>
                      <option value="gemini">Google Gemini</option>
                      <option value="openai-compat">OpenAI-compatible</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">Fallback Model</label>
                    <input
                      type="text"
                      value={fb.model}
                      onChange={(e) => setDraft({ ...draft, fallback: { ...fb, model: e.target.value } })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] outline-none focus:border-blue-500"
                    />
                    {fbPresets.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {fbPresets.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setDraft({ ...draft, fallback: { ...fb, model: opt.id } })}
                            className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                              fb.model === opt.id
                                ? 'bg-slate-900 text-white'
                                : 'bg-white text-slate-600 ring-1 ring-slate-200'
                            }`}
                          >
                            {opt.id}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">Fallback API Key</label>
                  <div className="relative">
                    <input
                      type={showFallbackKey ? 'text' : 'password'}
                      value={fb.apiKey}
                      onChange={(e) => setDraft({ ...draft, fallback: { ...fb, apiKey: e.target.value } })}
                      placeholder="gsk_... or fallback key"
                      className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-3 pr-10 text-xs outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFallbackKey((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showFallbackKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              API keys stay strictly in your browser&apos;s <code>localStorage</code> (never uploaded to SQLite)
              and are sent directly to your selected provider only when you click Auto-Solve / Explain / Test.
            </span>
          </div>

          {(testStatus || testResult) && (
            <div
              className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${
                testStatus
                  ? 'border-blue-200 bg-blue-50 text-blue-800'
                  : testResult?.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {testStatus ? (
                <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
              ) : testResult?.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              )}
              <span>{testStatus || testResult?.msg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={testing || !draft.apiKey.trim()}
              onClick={handleTestConnection}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5 text-blue-600" />}
              Test Connection
            </button>

            <div className="flex items-center gap-3">
              {savedToast && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600">
                  <Check className="h-4 w-4" />
                  Saved!
                </span>
              )}
              <button
                onClick={handleSave}
                className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-blue-700"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Data Management */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="text-base font-bold text-slate-900">Manage Saved Papers &amp; History</h2>
        <p className="mt-1 text-xs text-slate-500">
          Currently storing <strong>{paperCount}</strong> uploaded papers and <strong>{attemptCount}</strong> test
          attempts {user ? `in @${user.username}'s account` : 'in this browser'}.
        </p>
        <button
          onClick={() => {
            if (window.confirm('Delete all uploaded papers and test attempt history for this workspace? Sample papers will stay.')) {
              onClearAllData()
            }
          }}
          className="mt-4 inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100"
        >
          <Trash2 className="h-4 w-4" />
          Clear Uploaded Papers &amp; History
        </button>
      </div>
    </div>
  )
}
