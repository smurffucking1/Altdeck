import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  CornerDownLeft,
  KeyRound,
  Lock,
  Play,
  Plus,
  Search,
  Server,
  Settings,
  UserRound
} from 'lucide-react'
import { launchAccounts } from '../actions'
import { api } from '../api'
import { useStore } from '../store'
import { classNames } from '../format'
import { Avatar } from './ui'

interface Item {
  id: string
  kind: 'account' | 'action'
  label: string
  hint?: string
  icon: ReactNode
  run: () => void
}

export default function CommandPalette() {
  const open = useStore((state) => state.paletteOpen)
  const setOpen = useStore((state) => state.setPaletteOpen)
  const accounts = useStore((state) => state.accounts)
  const setAddOpen = useStore((state) => state.setAddOpen)
  const setSettingsOpen = useStore((state) => state.setSettingsOpen)
  const setServersOpen = useStore((state) => state.setServersOpen)
  const setView = useStore((state) => state.setView)
  const setVault = useStore((state) => state.setVault)

  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setIndex(0)
      setTimeout(() => inputRef.current?.focus(), 30)
    }
  }, [open])

  const items = useMemo<Item[]>(() => {
    const needle = query.trim().toLowerCase()
    const accountItems: Item[] = accounts
      .filter((account) =>
        !needle
          ? true
          : [account.username, account.alias, account.displayName, ...account.tags]
              .join(' ')
              .toLowerCase()
              .includes(needle)
      )
      .slice(0, 6)
      .map((account): Item => ({
        id: account.id,
        kind: 'account',
        label: account.alias || account.displayName,
        hint: `@${account.username}`,
        icon: <Avatar src={account.avatarUrl} name={account.username} size={26} />,
        run: () => {
          void launchAccounts([account.id])
          setOpen(false)
        }
      }))

    const allActions: Item[] = [
      {
        id: 'add',
        kind: 'action',
        label: 'Add account',
        hint: 'Paste a cookie',
        icon: <Plus size={16} />,
        run: () => {
          setOpen(false)
          setAddOpen(true)
        }
      },
      {
        id: 'servers',
        kind: 'action',
        label: 'Server browser',
        hint: 'Find a small server',
        icon: <Server size={16} />,
        run: () => {
          setOpen(false)
          setServersOpen(true)
        }
      },
      {
        id: 'passwords',
        kind: 'action',
        label: 'Passwords',
        hint: 'Manage saved passwords',
        icon: <KeyRound size={16} />,
        run: () => {
          setOpen(false)
          setView('passwords')
        }
      },
      {
        id: 'activity',
        kind: 'action',
        label: 'Open activity log',
        icon: <Activity size={16} />,
        run: () => {
          setOpen(false)
          setView('activity')
        }
      },
      {
        id: 'settings',
        kind: 'action',
        label: 'Settings',
        icon: <Settings size={16} />,
        run: () => {
          setOpen(false)
          setSettingsOpen(true)
        }
      },
      {
        id: 'lock',
        kind: 'action',
        label: 'Lock vault',
        icon: <Lock size={16} />,
        run: async () => {
          setVault(await api.vault.lock())
          setOpen(false)
        }      }
    ]

    const actions = allActions.filter((item) => !needle || item.label.toLowerCase().includes(needle))

    return [...accountItems, ...actions]
  }, [accounts, query, setAddOpen, setOpen, setServersOpen, setSettingsOpen, setView, setVault])

  useEffect(() => {
    setIndex(0)
  }, [query])

  if (!open) return null

  const execute = (item: Item | undefined) => {
    if (!item) return
    item.run()
  }

  return (
    <div className="palette-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setOpen(false)}>
      <div className="palette" role="dialog" aria-label="Command palette">
        <div className="palette-input">
          <Search size={17} />
          <input
            ref={inputRef}
            value={query}
            placeholder="Search accounts or run a command…"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setOpen(false)
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setIndex((current) => Math.min(items.length - 1, current + 1))
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault()
                setIndex((current) => Math.max(0, current - 1))
              }
              if (event.key === 'Enter') execute(items[index])
            }}
          />
          <kbd>ESC</kbd>
        </div>

        <div className="palette-list">
          {items.length === 0 ? (
            <div className="palette-empty">
              <UserRound size={18} /> No matches
            </div>
          ) : (
            items.map((item, itemIndex) => (
              <button
                key={item.id}
                className={classNames('palette-item', itemIndex === index && 'active')}
                onMouseEnter={() => setIndex(itemIndex)}
                onClick={() => execute(item)}
              >
                <span className="palette-icon">{item.icon}</span>
                <span className="palette-label">{item.label}</span>
                {item.hint ? <span className="palette-hint">{item.hint}</span> : null}
                {item.kind === 'account' ? <Play size={13} className="palette-play" /> : null}
                {itemIndex === index ? <CornerDownLeft size={13} className="palette-enter" /> : null}
              </button>
            ))
          )}
        </div>

        <div className="palette-foot">
          <span>↑↓ navigate</span>
          <span>↵ launch / run</span>
          <span>Ctrl K toggle</span>
        </div>
      </div>
    </div>
  )
}
