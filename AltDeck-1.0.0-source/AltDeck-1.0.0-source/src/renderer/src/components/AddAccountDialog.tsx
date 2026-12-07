import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  FileUp,
  Globe,
  KeyRound,
  Loader2,
  LogIn,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles
} from 'lucide-react'
import { api, errorMessage } from '../api'
import { useStore } from '../store'
import { Banner, Button, Field, Modal, Switch } from './ui'

type Tab = 'signin' | 'cookie'

export function parseCookies(text: string): string[] {
  const found = new Set<string>()
  for (const chunk of text.split(/[\r\n]+/)) {
    for (const token of chunk.trim().split(/\s+/)) {
      let value = token.trim()
      if (!value || value.startsWith('#')) continue
      if (/^cookie\s*:/i.test(value)) value = value.replace(/^cookie\s*:/i, '')
      if (value.startsWith('.ROBLOSECURITY=')) value = value.slice('.ROBLOSECURITY='.length)
      value = value.replace(/^["']|["',;]+$/g, '')
      if (value.length >= 50) found.add(value)
    }
  }
  return [...found]
}

export default function AddAccountDialog() {
  const open = useStore((state) => state.addOpen)
  const seed = useStore((state) => state.addSeed)
  const groups = useStore((state) => state.groups)
  const setAddOpen = useStore((state) => state.setAddOpen)
  const setAddSeed = useStore((state) => state.setAddSeed)
  const toast = useStore((state) => state.toast)
  const refresh = useStore((state) => state.refresh)

  const [tab, setTab] = useState<Tab>('signin')
  const [text, setText] = useState('')
  const [alias, setAlias] = useState('')
  const [groupId, setGroupId] = useState('')
  const [savePassword, setSavePassword] = useState(true)
  const [busy, setBusy] = useState(false)
  const [loginBusy, setLoginBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [error])

  useEffect(() => {
    if (!open) return
    const state = useStore.getState()
    setTab(seed ? 'cookie' : 'signin')
    setText(seed)
    setAlias('')
    setError(null)
    setLoginBusy(false)
    setGroupId(state.groups[0]?.id ?? '')
    setSavePassword(state.settings?.savePasswords ?? true)
    // Only re-initialise when the dialog opens or a new drop arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seed])

  if (!open) return null

  const cookies = parseCookies(text)

  const close = () => {
    if (loginBusy) void api.accounts.cancelLogin()
    setAddOpen(false)
    setAddSeed('')
    setText('')
  }

  const signIn = async () => {
    setError(null)
    setLoginBusy(true)
    try {
      const account = await api.accounts.login({
        alias: alias.trim() || undefined,
        groupId: groupId || undefined,
        savePassword
      })
      if (!account) {
        toast('info', 'Sign-in cancelled', 'No account was added.')
        return
      }
      await refresh()
      useStore.getState().select(account.id)
      toast(
        'success',
        `Added @${account.username}`,
        account.hasPassword ? 'Session cookie and password are encrypted in the vault.' : 'Session cookie is encrypted in the vault.'
      )
      if (savePassword && !account.hasPassword) {
        toast(
          'warn',
          'Password was not captured',
          'You likely used a passkey or an external sign-in. Only the session cookie was saved.'
        )
      }
      close()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setLoginBusy(false)
    }
  }

  const submitCookies = async () => {
    setError(null)
    if (cookies.length === 0) {
      setError('Paste at least one .ROBLOSECURITY cookie (50+ characters).')
      return
    }
    setBusy(true)
    try {
      if (cookies.length === 1) {
        const account = await api.accounts.add({
          cookie: cookies[0]!,
          alias: alias.trim() || undefined,
          groupId: groupId || undefined
        })
        toast('success', `Added @${account.username}`, 'Session validated and encrypted.')
      } else {
        const result = await api.accounts.addMany(cookies)
        if (result.added.length > 0) {
          toast('success', `Added ${result.added.length} account${result.added.length === 1 ? '' : 's'}`)
        }
        if (result.failed.length > 0) {
          toast(
            'warn',
            `${result.failed.length} could not be added`,
            result.failed.map((item, index) => `#${index + 1}: ${item.error}`).join('\n')
          )
        }
      }
      await refresh()
      close()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  const loadFile = async (file: File) => {
    const content = await file.text()
    setText((current) => (current ? `${current}\n${content}` : content))
  }

  return (
    <Modal
      title="Add account"
      subtitle={
        tab === 'signin'
          ? 'Sign in through Roblox in an isolated window. AltDeck captures the session cookie for you.'
          : 'Paste a .ROBLOSECURITY cookie. It is validated against Roblox, then encrypted in your vault.'
      }
      onClose={close}
      width={640}
      footer={
        <>
          <span className="modal-foot-note">
            {tab === 'signin'
              ? loginBusy
                ? 'The Roblox sign-in window is open'
                : 'A separate Roblox window will open'
              : cookies.length > 0
                ? `${cookies.length} cookie${cookies.length === 1 ? '' : 's'} detected`
                : 'Nothing pasted yet'}
          </span>
          <Button variant="ghost" onClick={close}>
            {loginBusy ? 'Stop' : 'Cancel'}
          </Button>
          {tab === 'signin' ? (
            <Button variant="primary" onClick={() => void signIn()} loading={loginBusy} disabled={loginBusy}>
              <LogIn size={15} /> {loginBusy ? 'Waiting for Roblox…' : 'Open Roblox sign-in'}
            </Button>
          ) : (
            <Button variant="primary" onClick={() => void submitCookies()} loading={busy} disabled={cookies.length === 0}>
              <Plus size={15} /> Add {cookies.length > 1 ? `${cookies.length} accounts` : 'account'}
            </Button>
          )}
        </>
      }
    >
      <div className="add-tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === 'signin'}
          className={tab === 'signin' ? 'active' : ''}
          disabled={loginBusy}
          onClick={() => {
            setTab('signin')
            setError(null)
          }}
        >
          <Globe size={15} />
          <span>
            <strong>Sign in with Roblox</strong>
            <em>Recommended — opens a login window</em>
          </span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'cookie'}
          className={tab === 'cookie' ? 'active' : ''}
          disabled={loginBusy}
          onClick={() => {
            setTab('cookie')
            setError(null)
          }}
        >
          <KeyRound size={15} />
          <span>
            <strong>Paste cookie</strong>
            <em>Manual or bulk import</em>
          </span>
        </button>
      </div>

      {tab === 'signin' ? (
        <>
          <div className="signin-card">
            <div className="signin-visual">
              <Globe size={26} />
              <span className="signin-shield">
                <ShieldCheck size={13} />
              </span>
            </div>
            <div>
              <strong>A real Roblox sign-in, in its own window</strong>
              <p>
                Your normal password, two-factor prompts, and captchas all work there. When Roblox issues the
                session, AltDeck validates it, closes the window, and stores the cookie in your encrypted vault.
              </p>
            </div>
          </div>

          <ol className="signin-steps">
            <li>
              <span>1</span>
              <div>
                <strong>Open the sign-in window</strong>
                <em>Use the button below. AltDeck never loads Roblox inside the main UI.</em>
              </div>
            </li>
            <li>
              <span>2</span>
              <div>
                <strong>Sign in as the account you want</strong>
                <em>2FA and “remember this device” screens are fine. The window closes automatically.</em>
              </div>
            </li>
            <li>
              <span>3</span>
              <div>
                <strong>That’s it</strong>
                <em>The account appears in your list with a validated session.</em>
              </div>
            </li>
          </ol>

          <p className="signin-note">
            <ShieldAlert size={13} />
            Passkey prompts are suppressed in this window so the password form is used. Your normal browser is
            unaffected.
          </p>

          <div className="add-row">
            <Field label="Alias (optional)">
              <input
                className="text-input"
                value={alias}
                maxLength={50}
                placeholder="Main / Storage 2 / Grinder"
                onChange={(event) => setAlias(event.target.value)}
              />
            </Field>
            <Field label="Group">
              <select className="text-input" value={groupId} onChange={(event) => setGroupId(event.target.value)}>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="signin-password">
            <Switch
              checked={savePassword}
              onChange={setSavePassword}
              label="Save the password in the vault"
              hint="Captured from the sign-in request in that window and encrypted with your vault key. Turn this off to keep only the session cookie."
            />
            {savePassword ? (
              <Banner tone="warn">
                <strong>Convenience vs. exposure.</strong> A saved password is another way into the account. It is
                only stored encrypted, only on this PC, and can be disabled globally in Settings → Security.
              </Banner>
            ) : null}
          </div>

          {loginBusy ? (
            <div className="login-wait">
              <div className="login-wait-icon">
                <Loader2 size={18} className="spin" />
              </div>
              <div>
                <strong>Waiting for Roblox…</strong>
                <span>
                  Finish signing in in the separate window. AltDeck detects the cookie automatically; use
                  “Stop” below if you change your mind.
                </span>
              </div>
            </div>
          ) : null}

          <div className="cookie-foot">
            <ShieldCheck size={13} />
            The sign-in window uses a disposable session. It never touches your normal browser or the main app
            session.
          </div>
        </>
      ) : (
        <>
          <Banner tone="warn">
            <strong>A cookie is the account.</strong> Anyone with it can spend Robux, change settings, or get the
            account terminated. Paste it only here — never into a website, Discord bot, or “verification” page.
          </Banner>

          <Field label="Cookie value(s)" hint="Bulk: one per line. Full Cookie headers are accepted.">
            <textarea
              className="text-area mono"
              rows={6}
              autoFocus
              spellCheck={false}
              placeholder="_|WARNING:-DO-NOT-SHARE-THIS.…"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </Field>

          <div className="add-row">
            <Field label="Alias (optional)">
              <input
                className="text-input"
                value={alias}
                maxLength={50}
                placeholder="Main / Storage 2 / Grinder"
                onChange={(event) => setAlias(event.target.value)}
              />
            </Field>
            <Field label="Group">
              <select className="text-input" value={groupId} onChange={(event) => setGroupId(event.target.value)}>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <details className="help-details">
            <summary>
              <Sparkles size={14} /> How do I find my cookie?
            </summary>
            <ol>
              <li>Sign in to roblox.com in a normal desktop browser.</li>
              <li>Open Developer Tools (F12) → Application → Cookies → https://www.roblox.com.</li>
              <li>
                Copy the value of <code>.ROBLOSECURITY</code>. It usually starts with{' '}
                <code>_|WARNING:-DO-NOT-SHARE</code>.
              </li>
              <li>Paste it above and add the account. AltDeck rejects invalid or duplicate sessions.</li>
            </ol>
            <p className="help-note">
              <ShieldAlert size={13} /> Signing out of that browser session later can invalidate the cookie.
            </p>
          </details>

          <div className="file-row">
            <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
              <FileUp size={14} /> Load .txt
            </Button>
            {busy ? (
              <span className="muted small">
                <Loader2 size={13} className="spin" /> Validating with Roblox…
              </span>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept=".txt,text/plain"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void loadFile(file)
                event.target.value = ''
              }}
            />
          </div>

          <div className="cookie-foot">
            <KeyRound size={13} />
            Added accounts are checked with <code>users.roblox.com/v1/users/authenticated</code> before saving.
          </div>
        </>
      )}

      {error ? (
        <div className="gate-error" ref={errorRef}>
          <AlertTriangle size={15} /> {error}
        </div>
      ) : null}
    </Modal>
  )
}
