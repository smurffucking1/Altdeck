import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { api } from './api'
import { useStore } from './store'
import Sidebar from './components/Sidebar'
import TopBar from './components/TopBar'
import AccountList from './components/AccountList'
import AccountDetail from './components/AccountDetail'
import ActivityPanel from './components/ActivityPanel'
import PasswordsPanel from './components/PasswordsPanel'
import AddAccountDialog from './components/AddAccountDialog'
import SettingsDialog from './components/SettingsDialog'
import ServerBrowser from './components/ServerBrowser'
import CommandPalette from './components/CommandPalette'
import ConfirmDialog from './components/ConfirmDialog'
import Toasts from './components/Toasts'
import VaultGate from './components/VaultGate'
import { Button, Logo } from './components/ui'

export default function App() {
  const booted = useStore((state) => state.booted)
  const bootError = useStore((state) => state.bootError)
  const vault = useStore((state) => state.vault)
  const view = useStore((state) => state.view)
  const settings = useStore((state) => state.settings)
  const toast = useStore((state) => state.toast)
  const [dropping, setDropping] = useState(false)

  useEffect(() => {
    void useStore.getState().init()
  }, [])

  useEffect(() => {
    let timer: number | undefined
    const offAccounts = api.events.onAccountsChanged(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void useStore.getState().refresh(), 200)
    })
    const offRunning = api.events.onRunningChanged((running) => {
      useStore.setState((state) => ({
        accounts: state.accounts.map((account) => ({
          ...account,
          running: running[account.id] !== undefined,
          pid: running[account.id] ?? null
        }))
      }))
    })
    const offLocked = api.events.onVaultLocked((reason) => {
      const current = useStore.getState().vault
      if (current) useStore.getState().setVault({ ...current, unlocked: false, lockedReason: reason })
      toast('warn', 'Vault locked', reason)
    })
    return () => {
      window.clearTimeout(timer)
      offAccounts()
      offRunning()
      offLocked()
    }
  }, [toast])

  useEffect(() => {
    if (!settings) return
    const root = document.documentElement
    const theme = settings.theme ?? 'system'
    const media = window.matchMedia('(prefers-color-scheme: light)')
    const apply = () => {
      const light = theme === 'light' || (theme === 'system' && media.matches)
      root.dataset.theme = light ? 'light' : 'dark'
      root.dataset.compact = settings.compactMode ? 'true' : 'false'
      root.style.setProperty('--accent', settings.accent)
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [settings])

  useEffect(() => {
    let lastSent = 0
    const touch = () => {
      const now = Date.now()
      if (now - lastSent < 25_000) return
      lastSent = now
      void api.app.touch()
    }
    const events = ['pointerdown', 'keydown', 'wheel'] as const
    for (const event of events) window.addEventListener(event, touch, { passive: true })
    return () => {
      for (const event of events) window.removeEventListener(event, touch)
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey
      if (!mod) return
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault()
        useStore.getState().setPaletteOpen(!useStore.getState().paletteOpen)
      }
      if (event.key.toLowerCase() === 'n' && useStore.getState().vault?.unlocked) {
        event.preventDefault()
        useStore.getState().setAddOpen(true)
      }
      if (event.key === ',' && useStore.getState().vault?.unlocked) {
        event.preventDefault()
        useStore.getState().setSettingsOpen(true)
      }
      if (event.key.toLowerCase() === 'l' && useStore.getState().vault?.unlocked) {
        event.preventDefault()
        void api.vault.lock().then((status) => useStore.getState().setVault(status))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toast])

  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      if (!useStore.getState().vault?.unlocked) return
      event.preventDefault()
      setDropping(true)
    }
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDropping(false)
    }
    const onDrop = async (event: DragEvent) => {
      event.preventDefault()
      setDropping(false)
      if (!useStore.getState().vault?.unlocked) return
      const text = event.dataTransfer?.getData('text/plain') ?? ''
      const file = event.dataTransfer?.files?.[0]
      if (file) {
        const content = await file.text()
        useStore.getState().setAddSeed(content)
        useStore.getState().setAddOpen(true)
        return
      }
      if (text.length >= 50) {
        useStore.getState().setAddSeed(text)
        useStore.getState().setAddOpen(true)
      }
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  if (!booted) {
    return (
      <div className="splash">
        <Logo size={54} />
        <Loader2 size={18} className="spin" />
        <span>Starting AltDeck…</span>
      </div>
    )
  }

  if (bootError) {
    return (
      <div className="splash">
        <AlertTriangle size={26} />
        <h2>Could not start</h2>
        <p className="muted">{bootError}</p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Retry
        </Button>
      </div>
    )
  }

  if (!vault?.unlocked) {
    return (
      <>
        <VaultGate />
        <ConfirmDialog />
        <Toasts />
      </>
    )
  }

  return (
    <div className="shell">
      <Sidebar />
      <div className="main">
        <TopBar />
        <div className="content">
          {view === 'accounts' ? (
            <>
              <AccountList />
              <AccountDetail />
            </>
          ) : view === 'passwords' ? (
            <PasswordsPanel />
          ) : (
            <ActivityPanel />
          )}
        </div>
      </div>

      {dropping ? (
        <div className="drop-overlay">
          <div className="drop-card">
            <Logo size={40} />
            <strong>Drop cookies to import</strong>
            <span>One per line, or a .txt file</span>
          </div>
        </div>
      ) : null}

      <AddAccountDialog />
      <SettingsDialog />
      <ServerBrowser />
      <CommandPalette />
      <ConfirmDialog />
      <Toasts />
    </div>
  )
}
