import { useState } from 'react'
import {
  BookOpen,
  Database,
  History,
  Home,
  LogIn,
  LogOut,
  Settings,
  Sparkles,
  Upload,
} from 'lucide-react'
import { AiSettings, AppView, AuthUser } from '../types'

interface NavbarProps {
  view: AppView
  onNavigate: (view: AppView) => void
  aiSettings: AiSettings
  attemptCount: number
  user: AuthUser | null
  backendAvailable: boolean
  onOpenAuth: (mode: 'login' | 'register') => void
  onLogout: () => void
}

export function Navbar({
  view,
  onNavigate,
  aiSettings,
  attemptCount,
  user,
  backendAvailable,
  onOpenAuth,
  onLogout,
}: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  const navItems: { id: AppView; label: string; icon: typeof Home; badge?: number }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: Home },
    { id: 'upload', label: 'Upload Paper', icon: Upload },
    { id: 'history', label: 'History', icon: History, badge: attemptCount || undefined },
    { id: 'settings', label: 'Settings', icon: Settings },
  ]

  const initials = user
    ? (user.displayName || user.username)
        .split(/\s+/)
        .map((w) => w[0]?.toUpperCase())
        .slice(0, 2)
        .join('')
    : ''

  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6">
        <button
          onClick={() => onNavigate('dashboard')}
          className="flex shrink-0 items-center gap-2.5 text-left transition hover:opacity-85"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-sm">
            <BookOpen className="h-5 w-5" />
          </div>
          <div className="hidden sm:block">
            <div className="flex items-center gap-1.5 leading-none">
              <span className="text-base font-extrabold tracking-tight text-slate-900">ParikshaLab</span>
              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-blue-700">
                CBT
              </span>
            </div>
            <p className="mt-0.5 text-[11px] font-medium text-slate-500">SSC &amp; RRB Mock Test Studio</p>
          </div>
        </button>

        <nav className="flex items-center gap-1 sm:gap-1.5">
          {navItems.map((item) => {
            const Icon = item.icon
            const active = view === item.id || (view === 'preview' && item.id === 'upload')
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`relative flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium transition sm:px-3.5 ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="hidden md:inline">{item.label}</span>
                {item.badge !== undefined && (
                  <span className="ml-0.5 rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                    {item.badge}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => onNavigate('settings')}
            className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition lg:flex ${
              aiSettings.apiKey
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {aiSettings.apiKey ? aiSettings.provider : 'AI Setup'}
          </button>

          {user ? (
            <div className="relative">
              <button
                onClick={() => setMenuOpen((o) => !o)}
                className="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-2.5 text-left transition hover:border-blue-300 hover:bg-slate-50"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-indigo-700 text-[11px] font-extrabold text-white">
                  {initials}
                </span>
                <span className="hidden max-w-[100px] truncate text-xs font-bold text-slate-800 sm:block">
                  {user.username}
                </span>
              </button>

              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                    <div className="border-b border-slate-100 bg-slate-50 p-3.5">
                      <div className="truncate text-sm font-bold text-slate-900">{user.displayName}</div>
                      <div className="truncate text-xs text-slate-500">@{user.username}</div>
                      <div className="truncate text-[11px] text-slate-400">{user.email}</div>
                      <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        <Database className="h-3 w-3" />
                        Synced to SQLite DB
                      </div>
                    </div>
                    <div className="p-1.5">
                      <button
                        onClick={() => {
                          setMenuOpen(false)
                          onNavigate('settings')
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        AI &amp; Account Settings
                      </button>
                      <button
                        onClick={() => {
                          setMenuOpen(false)
                          onLogout()
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onOpenAuth('login')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
              <button
                onClick={() => onOpenAuth('register')}
                className="hidden rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-blue-700 sm:inline-flex"
              >
                Register
              </button>
              {!backendAvailable && (
                <span className="hidden h-2 w-2 rounded-full bg-amber-400" title="Local Guest Mode" />
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
