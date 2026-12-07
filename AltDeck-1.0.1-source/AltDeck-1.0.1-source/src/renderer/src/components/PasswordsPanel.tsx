import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Copy,
  Eye,
  EyeOff,
  FileUp,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Upload
} from 'lucide-react'
import type { AccountView } from '../../../shared/types'
import { api, errorMessage } from '../api'
import { copyPassword } from '../actions'
import { askConfirm, useStore } from '../store'
import { relativeTime } from '../format'
import { Avatar, Badge, Banner, Button, EmptyState, Field, IconButton, Modal } from './ui'

type Filter = 'all' | 'saved' | 'missing'

export default function PasswordsPanel() {
  const accounts = useStore((state) => state.accounts)
  const groups = useStore((state) => state.groups)
  const search = useStore((state) => state.search)
  const setSearch = useStore((state) => state.setSearch)
  const refresh = useStore((state) => state.refresh)
  const toast = useStore((state) => state.toast)
  const setAddOpen = useStore((state) => state.setAddOpen)

  const [filter, setFilter] = useState<Filter>('all')
  const [editing, setEditing] = useState<AccountView | null>(null)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editorError, setEditorError] = useState<string | null>(null)

  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<string | null>(null)
  const importFileRef = useRef<HTMLInputElement>(null)

  const groupById = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups])
  const savedCount = accounts.filter((account) => account.hasPassword).length

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return accounts
      .filter((account) => {
        if (filter === 'saved') return account.hasPassword
        if (filter === 'missing') return !account.hasPassword
        return true
      })
      .filter((account) => {
        if (!needle) return true
        const group = groupById.get(account.groupId)?.name ?? ''
        return [account.alias, account.username, account.displayName, group, ...account.tags]
          .join(' ')
          .toLowerCase()
          .includes(needle)
      })
  }, [accounts, filter, groupById, search])

  useEffect(() => {
    setPassword('')
    setConfirm('')
    setShow(false)
    setEditorError(null)
  }, [editing?.id])

  const closeEditor = () => {
    if (saving) return
    setEditing(null)
    setPassword('')
    setConfirm('')
    setShow(false)
    setEditorError(null)
  }

  const savePassword = async () => {
    if (!editing) return
    if (password.length === 0) {
      setEditorError('Enter a password.')
      return
    }
    if (password.length > 2000) {
      setEditorError('That password is too long.')
      return
    }
    if (password !== confirm) {
      setEditorError('Passwords do not match.')
      return
    }

    setSaving(true)
    setEditorError(null)
    try {
      await api.accounts.setPassword(editing.id, password)
      await refresh()
      toast('success', `Password saved for @${editing.username}`)
      setSaving(false)
      closeEditor()
    } catch (error) {
      setEditorError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const removePassword = async (account: AccountView) => {
    const confirmed = await askConfirm({
      title: `Remove saved password for @${account.username}?`,
      message: 'The password will be deleted from the vault. The account, cookie, and notes stay.',
      confirmLabel: 'Remove password',
      danger: true
    })
    if (!confirmed) return
    try {
      await api.accounts.clearPassword(account.id)
      await refresh()
      toast('success', `Removed saved password for @${account.username}`)
    } catch (error) {
      toast('error', 'Could not remove password', errorMessage(error))
    }
  }

  const closeImport = () => {
    if (importing) return
    setImportOpen(false)
    setImportText('')
    setImportResult(null)
  }

  const runImport = async () => {
    if (!importText.trim()) {
      setImportResult('Paste at least one username:password line.')
      return
    }
    setImporting(true)
    setImportResult(null)
    try {
      const result = await api.accounts.importPasswords(importText)
      await refresh()
      const parts = [`${result.updated} password${result.updated === 1 ? '' : 's'} saved`]
      if (result.invalid > 0) parts.push(`${result.invalid} invalid line${result.invalid === 1 ? '' : 's'}`)
      if (result.notFound.length > 0) parts.push(`not found: ${result.notFound.slice(0, 8).join(', ')}`)
      setImportResult(parts.join(' · '))
      if (result.updated > 0) {
        toast('success', `Imported ${result.updated} password${result.updated === 1 ? '' : 's'}`)
      }
      if (result.notFound.length > 0 || result.invalid > 0) {
        toast('warn', 'Some entries were skipped', parts.join('\n'))
      } else if (result.updated > 0) {
        // Do not leave plaintext passwords sitting in the dialog after a clean import.
        setImportText('')
      }
    } catch (error) {
      setImportResult(errorMessage(error))
    } finally {
      setImporting(false)
    }
  }

  const loadImportFile = async (file: File) => {
    const text = await file.text()
    setImportText((current) => (current ? `${current}\n${text}` : text))
  }

  if (accounts.length === 0) {
    return (
      <div className="passwords-panel">
        <EmptyState
          icon={<KeyRound size={26} />}
          title="No accounts yet"
          message="Passwords live inside your encrypted vault. Add an account first, or sign in through AltDeck to capture one automatically."
          action={
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              <Plus size={15} /> Add account
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <div className="passwords-panel">
      <div className="accounts-head">
        <div className="accounts-title">
          <h1>Passwords</h1>
          <span className="accounts-count">
            {savedCount} of {accounts.length} saved
          </span>
        </div>
        <div className="pw-tools">
          <div className="segmented pw-filter">
            {(['all', 'saved', 'missing'] as const).map((value) => (
              <button
                key={value}
                className={filter === value ? 'active' : ''}
                onClick={() => setFilter(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <Button size="sm" onClick={() => setImportOpen(true)}>
            <Upload size={14} /> Import list
          </Button>
        </div>
      </div>

      <div className="password-summary">
        <ShieldCheck size={15} />
        <span>
          Passwords are encrypted with your vault key and never rendered in this window. Use
          <strong> Copy</strong> to put one on the clipboard, or edit them to replace what is stored.
        </span>
      </div>

      <div className="account-table password-table">
        <div className="password-head">
          <span>Account</span>
          <span>Group</span>
          <span>Password</span>
          <span>Saved</span>
          <span />
        </div>

        <div className="password-rows">
          {visible.map((account) => {
            const group = groupById.get(account.groupId)
            return (
              <div
                className="password-row"
                key={account.id}
                onDoubleClick={() => setEditing(account)}
              >
                <div className="password-account">
                  <Avatar src={account.avatarUrl} name={account.displayName || account.username} size={34} status={account.status} />
                  <div className="account-identity">
                    <span className="account-display">{account.alias || account.displayName}</span>
                    <span className="account-username">@{account.username}</span>
                  </div>
                </div>

                <div className="password-group">
                  {group ? (
                    <span className="group-pill">
                      <span className="group-dot" style={{ background: group.color }} />
                      {group.name}
                    </span>
                  ) : null}
                </div>

                <div className="password-cell">
                  {account.hasPassword ? (
                    <>
                      <span className="password-mask">••••••••</span>
                      <Badge tone="good">Saved</Badge>
                    </>
                  ) : (
                    <Badge tone="neutral">Not saved</Badge>
                  )}
                </div>

                <div className="password-saved">
                  {account.hasPassword ? relativeTime(account.passwordUpdatedAt) : '—'}
                </div>

                <div className="password-actions" onDoubleClick={(event) => event.stopPropagation()}>
                  {account.hasPassword ? (
                    <IconButton label={`Copy password for @${account.username}`} onClick={() => void copyPassword(account.id)}>
                      <Copy size={15} />
                    </IconButton>
                  ) : null}
                  <IconButton
                    label={account.hasPassword ? `Change password for @${account.username}` : `Save password for @${account.username}`}
                    onClick={() => setEditing(account)}
                  >
                    {account.hasPassword ? <Pencil size={15} /> : <KeyRound size={15} />}
                  </IconButton>
                  {account.hasPassword ? (
                    <IconButton label={`Remove password for @${account.username}`} onClick={() => void removePassword(account)}>
                      <Trash2 size={15} />
                    </IconButton>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>

        {visible.length === 0 ? (
          <div className="no-results">
            <KeyRound size={22} />
            <p>
              {filter === 'saved'
                ? 'No saved passwords yet.'
                : filter === 'missing'
                  ? 'Every matching account has a saved password.'
                  : 'No accounts match this search.'}
            </p>
            {filter === 'saved' ? (
              <Button size="sm" onClick={() => setImportOpen(true)}>
                <Upload size={14} /> Import list
              </Button>
            ) : (
              <Button size="sm" onClick={() => setSearch('')}>
                Clear search
              </Button>
            )}
          </div>
        ) : null}
      </div>

      <div className="password-foot">
        Passwords are captured from the AltDeck sign-in window, or added here. Cleared passwords can be
        captured again by signing in.
      </div>

      {editing ? (
        <Modal
          title={editing.hasPassword ? 'Change saved password' : 'Save password'}
          subtitle={`@${editing.username} · encrypted locally`}
          onClose={closeEditor}
          width={480}
          footer={
            <>
              <Button variant="ghost" onClick={closeEditor} disabled={saving}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void savePassword()} loading={saving}>
                <KeyRound size={14} /> Save password
              </Button>
            </>
          }
        >
          <div className="password-form">
            <Field label="Password">
              <div className="password-field">
                <input
                  type={show ? 'text' : 'password'}
                  value={password}
                  autoFocus
                  autoComplete="new-password"
                  placeholder="Enter the Roblox password"
                  onChange={(event) => setPassword(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && void savePassword()}
                />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </Field>

            <Field label="Confirm password">
              <div className="password-field">
                <input
                  type={show ? 'text' : 'password'}
                  value={confirm}
                  autoComplete="new-password"
                  placeholder="Repeat the password"
                  onChange={(event) => setConfirm(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && void savePassword()}
                />
              </div>
            </Field>

            {editorError ? (
              <div className="gate-error">
                <AlertTriangle size={15} /> {editorError}
              </div>
            ) : null}

            <Banner tone="info">
              Sent to the main process and encrypted with the vault key. AltDeck never displays it again;
              copy it when you need it.
            </Banner>
          </div>
        </Modal>
      ) : null}

      {importOpen ? (
        <Modal
          title="Import password list"
          subtitle="One account per line. Usernames are matched case-insensitively."
          onClose={closeImport}
          width={560}
          footer={
            <>
              <span className="modal-foot-note">
                {importResult
                  ? 'Import complete'
                  : importText.trim()
                    ? 'Plaintext stays in this dialog'
                    : 'Nothing pasted'}
              </span>
              <Button variant="ghost" onClick={closeImport} disabled={importing}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void runImport()} loading={importing} disabled={!importText.trim()}>
                <Upload size={14} /> Import
              </Button>
            </>
          }
        >
          <Banner tone="warn">
            Use <code>username:password</code>, <code>username,password</code>, or a tab between them.
            Lines starting with <code>#</code> are ignored. This text is not logged and is cleared when
            the dialog closes.
          </Banner>

          <textarea
            className="text-area mono"
            rows={8}
            autoFocus
            spellCheck={false}
            placeholder={'username:password — one account per line'}
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
          />

          <div className="file-row">
            <Button size="sm" variant="ghost" onClick={() => importFileRef.current?.click()}>
              <FileUp size={14} /> Load .txt
            </Button>
            {importing ? (
              <span className="muted small">
                <Loader2 size={13} className="spin" /> Saving…
              </span>
            ) : null}
            <input
              ref={importFileRef}
              type="file"
              accept=".txt,text/plain"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void loadImportFile(file)
                event.target.value = ''
              }}
            />
          </div>

          {importResult ? <div className="import-result">{importResult}</div> : null}
        </Modal>
      ) : null}
    </div>
  )
}
