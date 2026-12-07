import { useMemo, useRef, useState } from 'react'
import {
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  ListFilter,
  MoreVertical,
  Pin,
  PinOff,
  Play,
  Plus,
  Power,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users
} from 'lucide-react'
import type { AccountView } from '../../../shared/types'
import { api, errorMessage } from '../api'
import { askConfirm, useStore } from '../store'
import {
  copyCookie,
  copyPassword,
  deleteAccounts,
  killAccount,
  launchAccounts,
  openAccountBrowser,
  refreshAccount,
  validateAccount
} from '../actions'
import { absoluteDate, classNames, relativeTime } from '../format'
import { Avatar, Badge, Button, EmptyState, FloatingMenu, IconButton, type MenuItem } from './ui'

interface MenuState {
  account: AccountView
  x: number
  y: number
}

export default function AccountList() {
  const accounts = useStore((state) => state.accounts)
  const groups = useStore((state) => state.groups)
  const search = useStore((state) => state.search)
  const groupFilter = useStore((state) => state.groupFilter)
  const selectedId = useStore((state) => state.selectedId)
  const selectedIds = useStore((state) => state.selectedIds)
  const select = useStore((state) => state.select)
  const setSelectedMany = useStore((state) => state.setSelectedMany)
  const setAddOpen = useStore((state) => state.setAddOpen)
  const settings = useStore((state) => state.settings)
  const setTarget = useStore((state) => state.setTarget)
  const placeId = useStore((state) => state.placeId)
  const jobId = useStore((state) => state.jobId)
  const busy = useStore((state) => state.busy)
  const toast = useStore((state) => state.toast)

  const [menu, setMenu] = useState<MenuState | null>(null)
  const dragId = useRef<string | null>(null)

  const groupById = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups])

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return accounts
      .filter((account) => groupFilter === 'all' || account.groupId === groupFilter)
      .filter((account) => {
        if (!needle) return true
        const group = groupById.get(account.groupId)?.name ?? ''
        return [account.alias, account.username, account.displayName, account.description, group, ...account.tags]
          .join(' ')
          .toLowerCase()
          .includes(needle)
      })
  }, [accounts, groupFilter, search, groupById])

  const selectedSet = new Set(selectedIds.length > 1 ? selectedIds : selectedId ? [selectedId] : [])
  const allVisibleSelected = visible.length > 0 && visible.every((account) => selectedSet.has(account.id))

  const toggleAll = () => {
    if (allVisibleSelected) setSelectedMany([])
    else setSelectedMany(visible.map((account) => account.id))
  }

  const moveToGroup = async (account: AccountView, groupId: string) => {
    try {
      await api.accounts.patch(account.id, { groupId })
      await useStore.getState().refresh()
    } catch (error) {
      toast('error', 'Could not move account', errorMessage(error))
    }
  }

  const togglePin = async (account: AccountView) => {
    try {
      await api.accounts.patch(account.id, { pinned: !account.pinned })
      await useStore.getState().refresh()
    } catch (error) {
      toast('error', 'Could not update pin', errorMessage(error))
    }
  }

  const openProfile = (account: AccountView) => {
    void api.app.openExternal(`https://www.roblox.com/users/${account.userId}/profile`)
  }

  const copyJoinLink = async (account: AccountView) => {
    try {
      if (!placeId) throw new Error('Set a Place ID first')
      await api.roblox.copyJoinLink(account.id, placeId, jobId)
      toast('warn', 'rbx-player link copied', 'Anyone with this link can join as this account. Never share it.')
    } catch (error) {
      toast('error', 'Could not build link', errorMessage(error))
    }
  }

  const menuItems = (account: AccountView): MenuItem[] => [
    {
      label: `Launch @${account.username}`,
      icon: <Play size={14} />,
      onSelect: () => void launchAccounts([account.id])
    },
    {
      label: 'Open browser (logged in)',
      icon: <Globe size={14} />,
      onSelect: () => void openAccountBrowser(account.id)
    },
    {
      label: 'Validate session',
      icon: <ShieldCheck size={14} />,
      onSelect: () => void validateAccount(account.id)
    },
    {
      label: 'Rotate cookie',
      icon: <RefreshCw size={14} />,
      onSelect: () => void refreshAccount(account.id)
    },
    {
      label: 'Copy .ROBLOSECURITY',
      icon: <Copy size={14} />,
      onSelect: () => void copyCookie(account.id)
    },
    ...(account.hasPassword
      ? [
          {
            label: 'Copy saved password',
            icon: <KeyRound size={14} />,
            onSelect: () => void copyPassword(account.id)
          } as MenuItem
        ]
      : []),
    {
      label: 'Manage saved passwords…',
      icon: <KeyRound size={14} />,
      onSelect: () => {
        useStore.getState().setView('passwords')
        useStore.getState().setSearch(account.username)
      }
    },
    { separator: true, label: 'sep-1' },
    {
      label: 'Open profile',
      icon: <ExternalLink size={14} />,
      onSelect: () => openProfile(account)
    },
    ...(settings?.devMode
      ? [
          {
            label: 'Copy rbx-player link',
            icon: <KeyRound size={14} />,
            onSelect: () => void copyJoinLink(account)
          } as MenuItem
        ]
      : []),
    ...(account.running
      ? [
          {
            label: 'Close Roblox client',
            icon: <Power size={14} />,
            onSelect: () => void killAccount(account.id)
          } as MenuItem
        ]
      : []),
    { separator: true, label: 'sep-2' },
    ...groups.map(
      (group): MenuItem => ({
        label: `Move to ${group.name}`,
        icon: <span className="menu-color-dot" style={{ background: group.color }} />,
        checked: account.groupId === group.id,
        onSelect: () => void moveToGroup(account, group.id)
      })
    ),
    { separator: true, label: 'sep-3' },
    {
      label: account.pinned ? 'Unpin' : 'Pin to top',
      icon: account.pinned ? <PinOff size={14} /> : <Pin size={14} />,
      onSelect: () => void togglePin(account)
    },
    {
      label: 'Remove from vault',
      icon: <Trash2 size={14} />,
      danger: true,
      onSelect: () => void deleteAccounts([account.id])
    }
  ]

  const onDrop = async (targetId: string) => {
    const sourceId = dragId.current
    dragId.current = null
    if (!sourceId || sourceId === targetId) return
    const all = [...accounts]
    const from = all.findIndex((account) => account.id === sourceId)
    const to = all.findIndex((account) => account.id === targetId)
    if (from < 0 || to < 0) return
    const [moved] = all.splice(from, 1)
    if (!moved) return
    all.splice(to, 0, moved)
    try {
      await api.accounts.reorder(all.map((account) => account.id))
      await useStore.getState().refresh()
    } catch (error) {
      toast('error', 'Could not reorder', errorMessage(error))
    }
  }

  if (accounts.length === 0) {
    return (
      <div className="accounts-panel">
        <EmptyState
          icon={<UserPlus size={26} />}
          title="Add your first account"
          message="Paste a .ROBLOSECURITY cookie and AltDeck will validate it, fetch the profile, and keep it encrypted on this device."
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
    <div className="accounts-panel">
      <div className="accounts-head">
        <div className="accounts-title">
          <h1>{groupFilter === 'all' ? 'All accounts' : groupById.get(groupFilter)?.name ?? 'Accounts'}</h1>
          <span className="accounts-count">{visible.length}</span>
        </div>

        {selectedSet.size > 1 ? (
          <div className="bulk-bar">
            <span>{selectedSet.size} selected</span>
            <Button size="sm" variant="primary" onClick={() => void launchAccounts([...selectedSet])}>
              <Play size={13} /> Launch
            </Button>
            <Button
              size="sm"
              onClick={async () => {
                const ids = [...selectedSet]
                await Promise.all(ids.map((id) => api.accounts.validate([id])))
                await useStore.getState().refresh()
                toast('info', 'Validated', `${ids.length} sessions checked.`)
              }}
            >
              <ShieldCheck size={13} /> Validate
            </Button>
            <Button
              size="sm"
              onClick={async () => {
                const ids = [...selectedSet]
                await Promise.all(ids.map((id) => api.accounts.refreshCookies([id])))
                await useStore.getState().refresh()
                toast('success', 'Cookies rotated')
              }}
            >
              <RefreshCw size={13} /> Rotate
            </Button>
            <Button size="sm" variant="danger" onClick={() => void deleteAccounts([...selectedSet])}>
              <Trash2 size={13} /> Remove
            </Button>
          </div>
        ) : (
          <div className="accounts-tools">
            <button className="tool-link" onClick={toggleAll}>
              <ListFilter size={14} /> {allVisibleSelected ? 'Clear selection' : 'Select all'}
            </button>
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus size={14} /> Add
            </Button>
          </div>
        )}
      </div>

      <div className="account-table">
        <div className="account-table-head">
          <span className="col-check" />
          <span className="col-account">Account</span>
          <span className="col-group">Group</span>
          <span className="col-tags">Tags</span>
          <span className="col-used">Last used</span>
          <span className="col-status">Status</span>
          <span className="col-actions" />
        </div>

        <div className="account-rows">
          {visible.map((account) => {
            const group = groupById.get(account.groupId)
            const active = selectedId === account.id
            const checked = selectedSet.has(account.id)
            const isBusy = busy[`refresh-${account.id}`] || busy[`validate-${account.id}`]
            return (
              <div
                key={account.id}
                className={classNames('account-row', active && 'active', checked && 'checked', account.running && 'running')}
                draggable={!search}
                onDragStart={() => (dragId.current = account.id)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => void onDrop(account.id)}
                onClick={(event) => select(account.id, event.ctrlKey || event.metaKey)}
                onDoubleClick={() => void launchAccounts([account.id])}
              >
                <label className="col-check" onClick={(event) => event.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const current = new Set(selectedSet)
                      if (current.has(account.id)) current.delete(account.id)
                      else current.add(account.id)
                      setSelectedMany([...current])
                    }}
                  />
                </label>

                <div className="col-account">
                  <Avatar src={account.avatarUrl} name={account.displayName || account.username} size={40} status={account.status} />
                  <div className="account-identity">
                    <div className="account-name-row">
                      <span className="account-display">{account.alias || account.displayName}</span>
                      {account.pinned ? <Pin size={12} className="pin-mark" /> : null}
                      {account.running ? (
                        <Badge tone="good">
                          <span className="pulse-dot small" /> In game
                        </Badge>
                      ) : null}
                    </div>
                    <span className="account-username">@{account.username}</span>
                  </div>
                </div>

                <div className="col-group">
                  {group ? (
                    <span className="group-pill">
                      <span className="group-dot" style={{ background: group.color }} />
                      {group.name}
                    </span>
                  ) : null}
                </div>

                <div className="col-tags">
                  {account.tags.slice(0, 2).map((tag) => (
                    <span className="tag" key={tag}>
                      {tag}
                    </span>
                  ))}
                  {account.tags.length > 2 ? <span className="tag more">+{account.tags.length - 2}</span> : null}
                </div>

                <div className="col-used" title={absoluteDate(account.lastUsedAt)}>
                  {relativeTime(account.lastUsedAt)}
                </div>

                <div className="col-status">
                  {isBusy ? (
                    <span className="status-text">Working…</span>
                  ) : account.status === 'expired' ? (
                    <Badge tone="bad">Expired</Badge>
                  ) : account.status === 'unknown' ? (
                    <Badge tone="neutral">Unchecked</Badge>
                  ) : (
                    <Badge tone="good">Ready</Badge>
                  )}
                </div>

                <div className="col-actions" onClick={(event) => event.stopPropagation()}>
                  <IconButton label={`Open browser as @${account.username}`} onClick={() => void openAccountBrowser(account.id)}>
                    <Globe size={15} />
                  </IconButton>
                  <IconButton label="Launch" onClick={() => void launchAccounts([account.id])}>
                    <Play size={15} />
                  </IconButton>
                  <IconButton
                    label="More"
                    onClick={(event) => {
                      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
                      setMenu({ account, x: rect.right - 6, y: rect.bottom + 6 })
                    }}
                  >
                    <MoreVertical size={16} />
                  </IconButton>
                </div>
              </div>
            )
          })}
        </div>

        {visible.length === 0 ? (
          <div className="no-results">
            <Users size={22} />
            <p>No accounts match this filter.</p>
            <Button size="sm" onClick={() => useStore.getState().setSearch('')}>
              Clear search
            </Button>
          </div>
        ) : null}
      </div>

      {menu ? (
        <FloatingMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.account)}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  )
}
