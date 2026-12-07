import { useEffect, useState } from 'react'
import {
  Copy,
  Globe,
  Info,
  KeyRound,
  Lock,
  Play,
  Power,
  RefreshCw,
  ShieldCheck,
  Tag,
  UserRound
} from 'lucide-react'
import { api, errorMessage } from '../api'
import { useStore } from '../store'
import {
  copyCookie,
  copyPassword,
  killAccount,
  launchAccounts,
  openAccountBrowser,
  refreshAccount,
  validateAccount
} from '../actions'
import { absoluteDate, classNames, relativeTime } from '../format'
import { Avatar, Badge, Button, IconButton } from './ui'

export default function AccountDetail() {
  const accounts = useStore((state) => state.accounts)
  const groups = useStore((state) => state.groups)
  const selectedId = useStore((state) => state.selectedId)
  const settings = useStore((state) => state.settings)
  const toast = useStore((state) => state.toast)
  const busy = useStore((state) => state.busy)

  const account = accounts.find((item) => item.id === selectedId) ?? null
  const [alias, setAlias] = useState('')
  const [description, setDescription] = useState('')
  const [tagDraft, setTagDraft] = useState('')

  useEffect(() => {
    setAlias(account?.alias ?? '')
    setDescription(account?.description ?? '')
    setTagDraft('')
  }, [account?.id, account?.alias, account?.description])

  if (!account) {
    return (
      <aside className="detail-panel detail-empty">
        <div className="detail-placeholder">
          <div className="detail-placeholder-icon">
            <UserRound size={30} />
          </div>
          <h3>No account selected</h3>
          <p>Select an account to edit its alias, groups, tags, and notes.</p>
        </div>
      </aside>
    )
  }

  const save = async (patch: Parameters<typeof api.accounts.patch>[1]) => {
    try {
      await api.accounts.patch(account.id, patch)
      await useStore.getState().refresh()
    } catch (error) {
      toast('error', 'Could not save', errorMessage(error))
    }
  }

  const addTag = () => {
    const tag = tagDraft.trim()
    if (!tag) return
    if (account.tags.includes(tag)) {
      setTagDraft('')
      return
    }
    void save({ tags: [...account.tags, tag] })
    setTagDraft('')
  }

  return (
    <aside className="detail-panel">
      <div className="detail-hero">
        <div className="detail-hero-bg" />
        <div className="detail-hero-content">
          <Avatar
            src={account.avatarUrl}
            name={account.displayName || account.username}
            size={72}
            status={account.status}
          />
          <div className="detail-identity">
            <h2>{account.alias || account.displayName}</h2>
            <span>@{account.username}</span>
            <div className="detail-badges">
              {account.status === 'expired' ? (
                <Badge tone="bad">Session expired</Badge>
              ) : account.status === 'unknown' ? (
                <Badge tone="neutral">Not validated</Badge>
              ) : (
                <Badge tone="good">Session ready</Badge>
              )}
              {account.running ? <Badge tone="accent">Running · PID {account.pid}</Badge> : null}
            </div>
          </div>
        </div>
      </div>

      <div className="detail-actions">
        <Button variant="primary" onClick={() => void launchAccounts([account.id])} loading={busy.launch}>
          <Play size={14} fill="currentColor" /> Launch
        </Button>
        <Button onClick={() => void refreshAccount(account.id)} loading={busy[`refresh-${account.id}`]}>
          <RefreshCw size={14} /> Rotate
        </Button>
        <Button onClick={() => void validateAccount(account.id)} loading={busy[`validate-${account.id}`]}>
          <ShieldCheck size={14} /> Validate
        </Button>
        <IconButton label="Copy cookie" onClick={() => void copyCookie(account.id)}>
          <Copy size={16} />
        </IconButton>
        {account.hasPassword ? (
          <IconButton label="Copy saved password" onClick={() => void copyPassword(account.id)}>
            <KeyRound size={16} />
          </IconButton>
        ) : null}
        <IconButton
          label="Open browser"
          onClick={() => void openAccountBrowser(account.id)}
        >
          <Globe size={16} />
        </IconButton>
        {account.running ? (
          <IconButton label="Close client" onClick={() => void killAccount(account.id)}>
            <Power size={16} />
          </IconButton>
        ) : null}
      </div>

      <div className="detail-scroll">
        <section className="detail-section">
          <h3>Alias</h3>
          <input
            className="text-input"
            value={alias}
            maxLength={50}
            placeholder={account.displayName}
            onChange={(event) => setAlias(event.target.value)}
            onBlur={() => alias !== account.alias && void save({ alias })}
            onKeyDown={(event) => event.key === 'Enter' && (event.currentTarget as HTMLInputElement).blur()}
          />
        </section>

        <section className="detail-section">
          <h3>Group</h3>
          <select
            className="text-input"
            value={account.groupId}
            onChange={(event) => void save({ groupId: event.target.value })}
          >
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </section>

        <section className="detail-section">
          <h3>
            <Tag size={14} /> Tags
          </h3>
          <div className="tag-editor">
            {account.tags.map((tag) => (
              <span className="tag removable" key={tag}>
                {tag}
                <button
                  aria-label={`Remove ${tag}`}
                  onClick={() => void save({ tags: account.tags.filter((item) => item !== tag) })}
                >
                  ×
                </button>
              </span>
            ))}
            <input
              className="tag-input"
              value={tagDraft}
              maxLength={24}
              placeholder="Add tag…"
              onChange={(event) => setTagDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  addTag()
                }
              }}
              onBlur={addTag}
            />
          </div>
        </section>

        <section className="detail-section">
          <h3>Notes</h3>
          <textarea
            className="text-area"
            rows={3}
            maxLength={2000}
            placeholder="Private notes for this account…"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            onBlur={() => description !== account.description && void save({ description })}
          />
        </section>

        <section className="detail-section">
          <h3>Details</h3>
          <dl className="detail-meta">
            <div>
              <dt>User ID</dt>
              <dd>{account.userId}</dd>
            </div>
            <div>
              <dt>Added</dt>
              <dd>{absoluteDate(account.createdAt)}</dd>
            </div>
            <div>
              <dt>Last used</dt>
              <dd>{relativeTime(account.lastUsedAt)}</dd>
            </div>
            <div>
              <dt>Last validated</dt>
              <dd>{relativeTime(account.lastValidatedAt)}</dd>
            </div>
            <div>
              <dt>Cookie rotated</dt>
              <dd>{relativeTime(account.lastRefreshAt)}</dd>
            </div>
            <div>
              <dt>Stored password</dt>
              <dd>{account.hasPassword ? 'Yes (encrypted)' : 'No'}</dd>
            </div>
          </dl>
        </section>

        <section className={classNames('detail-section', 'security-note')}>
          <h3>
            <Lock size={14} /> Security
          </h3>
          <p>
            The cookie is encrypted with your vault password using scrypt + AES-256-GCM. It is only
            decrypted in the main process when you launch or explicitly copy it.
          </p>
          {settings?.devMode ? (
            <button
              className="text-button"
              onClick={async () => {
                try {
                  await api.roblox.copyJoinLink(account.id, useStore.getState().placeId, useStore.getState().jobId)
                  toast('warn', 'rbx-player link copied', 'This link grants access to the account. Never share it.')
                } catch (error) {
                  toast('error', 'Could not build link', errorMessage(error))
                }
              }}
            >
              <KeyRound size={13} /> Copy rbx-player link
            </button>
          ) : null}
        </section>

        <section className="detail-section detail-footer">
          <Info size={13} />
          <span>Passwords are never sent to this UI.</span>
        </section>
      </div>
    </aside>
  )
}
