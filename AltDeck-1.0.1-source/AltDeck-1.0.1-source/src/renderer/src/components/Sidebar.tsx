import { useState } from 'react'
import {
  Activity,
  FolderPlus,
  KeyRound,
  LayoutGrid,
  Lock,
  Pencil,
  Settings,
  Trash2,
  Users
} from 'lucide-react'
import { api, errorMessage } from '../api'
import { askConfirm, useStore } from '../store'
import { classNames } from '../format'
import { IconButton, Logo } from './ui'

export default function Sidebar() {
  const accounts = useStore((state) => state.accounts)
  const groups = useStore((state) => state.groups)
  const groupFilter = useStore((state) => state.groupFilter)
  const setGroupFilter = useStore((state) => state.setGroupFilter)
  const view = useStore((state) => state.view)
  const setView = useStore((state) => state.setView)
  const vault = useStore((state) => state.vault)
  const setVault = useStore((state) => state.setVault)
  const setSettingsOpen = useStore((state) => state.setSettingsOpen)
  const toast = useStore((state) => state.toast)
  const info = useStore((state) => state.info)

  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [creating, setCreating] = useState(false)

  const countFor = (id: string) => accounts.filter((account) => account.groupId === id).length

  const commitRename = async (id: string) => {
    const name = draft.trim()
    setEditing(null)
    if (!name) return
    try {
      await api.accounts.renameGroup(id, name)
      await useStore.getState().refresh()
    } catch (error) {
      toast('error', 'Could not rename group', errorMessage(error))
    }
  }

  const createGroup = async () => {
    const name = draft.trim()
    setCreating(false)
    if (!name) return
    try {
      await api.accounts.createGroup(name)
      await useStore.getState().refresh()
    } catch (error) {
      toast('error', 'Could not create group', errorMessage(error))
    }
  }

  const removeGroup = async (id: string, name: string) => {
    const confirmed = await askConfirm({
      title: `Delete “${name}”?`,
      message: 'Accounts in this group move to your first remaining group. No accounts are deleted.',
      confirmLabel: 'Delete group',
      danger: true
    })
    if (!confirmed) return
    try {
      await api.accounts.deleteGroup(id)
      if (groupFilter === id) setGroupFilter('all')
      await useStore.getState().refresh()
    } catch (error) {
      toast('error', 'Could not delete group', errorMessage(error))
    }
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <Logo size={34} />
        <div>
          <div className="brand-name">AltDeck</div>
          <div className="brand-sub">Account manager</div>
        </div>
      </div>

      <nav className="sidebar-nav">
        <button
          className={classNames('nav-item', view === 'accounts' && groupFilter === 'all' && 'active')}
          onClick={() => {
            setView('accounts')
            setGroupFilter('all')
          }}
        >
          <LayoutGrid size={17} />
          <span>All accounts</span>
          <span className="nav-count">{accounts.length}</span>
        </button>
        <button
          className={classNames('nav-item', view === 'passwords' && 'active')}
          onClick={() => setView('passwords')}
        >
          <KeyRound size={17} />
          <span>Passwords</span>
          <span className="nav-count">{accounts.filter((account) => account.hasPassword).length}</span>
        </button>
        <button
          className={classNames('nav-item', view === 'activity' && 'active')}
          onClick={() => setView('activity')}
        >
          <Activity size={17} />
          <span>Activity</span>
        </button>
      </nav>

      <div className="sidebar-section">
        <div className="sidebar-section-head">
          <span>Groups</span>
          <IconButton label="New group" onClick={() => {
            setDraft('')
            setCreating(true)
          }}>
            <FolderPlus size={15} />
          </IconButton>
        </div>

        <div className="group-list">
          {groups.map((group) => {
            const active = view === 'accounts' && groupFilter === group.id
            const editingThis = editing === group.id
            return (
              <div key={group.id} className={classNames('group-row', active && 'active')}>
                {editingThis ? (
                  <input
                    autoFocus
                    className="inline-input"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onBlur={() => void commitRename(group.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void commitRename(group.id)
                      if (event.key === 'Escape') setEditing(null)
                    }}
                  />
                ) : (
                  <button
                    className="group-main"
                    onClick={() => {
                      setView('accounts')
                      setGroupFilter(group.id)
                    }}
                  >
                    <span className="group-dot" style={{ background: group.color }} />
                    <span className="group-name">{group.name}</span>
                    <span className="nav-count">{countFor(group.id)}</span>
                  </button>
                )}
                <div className="group-actions">
                  <IconButton
                    label="Rename group"
                    onClick={() => {
                      setDraft(group.name)
                      setEditing(group.id)
                    }}
                  >
                    <Pencil size={13} />
                  </IconButton>
                  <IconButton label="Delete group" onClick={() => void removeGroup(group.id, group.name)}>
                    <Trash2 size={13} />
                  </IconButton>
                </div>
              </div>
            )
          })}

          {creating ? (
            <div className="group-row active">
              <input
                autoFocus
                className="inline-input"
                placeholder="Group name"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={() => void createGroup()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void createGroup()
                  if (event.key === 'Escape') setCreating(false)
                }}
              />
            </div>
          ) : null}
        </div>
      </div>

      <div className="sidebar-foot">
        <div className="vault-chip">
          <span className="pulse-dot" />
          <span>Vault unlocked</span>
        </div>
        <div className="sidebar-actions">
          <IconButton label="Settings" onClick={() => setSettingsOpen(true)}>
            <Settings size={17} />
          </IconButton>
          <IconButton
            label="Lock vault"
            onClick={async () => {
              const status = await api.vault.lock()
              setVault(status)
            }}
          >
            <Lock size={17} />
          </IconButton>
          <span className="sidebar-version">v{info?.version ?? '1.0.0'}</span>
        </div>
        {vault?.remembered ? (
          <div className="sidebar-note">
            <Users size={13} /> Device unlock is on
          </div>
        ) : null}
      </div>
    </aside>
  )
}
