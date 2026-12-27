import { BarChart3, Clock, Trash2, TrendingUp } from 'lucide-react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AttemptResult } from '../types'
import { EXAM_PRESETS } from '../data/exams'
import { formatTime } from '../utils/analytics'

interface HistoryViewProps {
  attempts: AttemptResult[]
  onOpenAttempt: (attempt: AttemptResult) => void
  onDeleteAttempt: (attemptId: string) => void
}

export function HistoryView({ attempts, onOpenAttempt, onDeleteAttempt }: HistoryViewProps) {
  const trendData = [...attempts]
    .reverse()
    .slice(-20)
    .map((a, idx) => ({
      name: `#${idx + 1}`,
      scorePct: a.maxScore > 0 ? Math.round((Math.max(0, a.score) / a.maxScore) * 100) : 0,
      accuracy: a.accuracyPercent,
      title: a.paperTitle,
    }))

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Attempt History &amp; Progress</h1>
        <p className="mt-1 text-sm text-slate-500">
          Track score &amp; accuracy trends across every SSC and RRB mock test you complete.
        </p>
      </div>

      {attempts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <BarChart3 className="mx-auto h-10 w-10 text-slate-300" />
          <h3 className="mt-3 text-base font-bold text-slate-800">No completed tests yet</h3>
          <p className="mt-1 text-sm text-slate-500">
            Complete a sample mock or upload your own paper to see analytics &amp; progress charts here.
          </p>
        </div>
      ) : (
        <>
          {trendData.length >= 2 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-4 flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-blue-600" />
                <h2 className="text-sm font-bold text-slate-900">Score % &amp; Accuracy Trend</h2>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} unit="%" />
                    <Tooltip
                      contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="scorePct"
                      name="Score %"
                      stroke="#2563eb"
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="accuracy"
                      name="Accuracy %"
                      stroke="#16a34a"
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {attempts.map((a) => {
              const preset = EXAM_PRESETS[a.examId] || EXAM_PRESETS.custom
              return (
                <div
                  key={a.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-blue-300 sm:flex-row sm:items-center sm:p-5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="rounded px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: preset.accentColor }}
                      >
                        {preset.name}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                        {a.mode}
                      </span>
                      {a.subAttemptLabel && (
                        <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                          {a.subAttemptLabel}
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">
                        {new Date(a.completedAt).toLocaleString()}
                      </span>
                    </div>
                    <h3 className="mt-1.5 truncate text-base font-bold text-slate-900">{a.paperTitle}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                      <span className="font-semibold text-emerald-700">{a.correctCount} Correct</span>
                      <span className="font-semibold text-rose-600">{a.wrongCount} Wrong</span>
                      <span>{a.unattemptedCount} Skipped</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                        {formatTime(a.timeTakenSeconds)}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <div className="text-right">
                      <div className="text-xl font-extrabold text-slate-900 tabular-nums">
                        {a.score}
                        <span className="text-xs font-medium text-slate-400">/{a.maxScore}</span>
                      </div>
                      <div className="text-[11px] font-bold text-emerald-700 tabular-nums">
                        {a.answeredKeyCount > 0 ? `${a.accuracyPercent}% accuracy` : 'Pending Key'}
                      </div>
                    </div>
                    <button
                      onClick={() => onOpenAttempt(a)}
                      className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
                    >
                      View Analysis
                    </button>
                    <button
                      onClick={() => onDeleteAttempt(a.id)}
                      className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      title="Delete attempt"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
