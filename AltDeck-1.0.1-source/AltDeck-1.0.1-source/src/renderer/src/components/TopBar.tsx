import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Command,
  Hash,
  Loader2,
  Play,
  Plus,
  Server,
  Star,
  X
} from 'lucide-react'
import type { GameInfo } from '../../../shared/types'
import { api, errorMessage } from '../api'
import { useStore } from '../store'
import { launchAccounts } from '../actions'
import { classNames, compactNumber } from '../format'
import { Button, IconButton } from './ui'

export default function TopBar() {
  const search = useStore((state) => state.search)
  const setSearch = useStore((state) => state.setSearch)
  const view = useStore((state) => state.view)
  const placeId = useStore((state) => state.placeId)
  const jobId = useStore((state) => state.jobId)
  const vip = useStore((state) => state.vip)
  const gameName = useStore((state) => state.gameName)
  const setTarget = useStore((state) => state.setTarget)
  const settings = useStore((state) => state.settings)
  const refreshSettings = useStore((state) => state.refreshSettings)
  const setAddOpen = useStore((state) => state.setAddOpen)
  const setServersOpen = useStore((state) => state.setServersOpen)
  const setPaletteOpen = useStore((state) => state.setPaletteOpen)
  const busy = useStore((state) => state.busy)
  const toast = useStore((state) => state.toast)
  const info = useStore((state) => state.info)
  const accounts = useStore((state) => state.accounts)
  const selectedIds = useStore((state) => state.selectedIds)
  const selectedId = useStore((state) => state.selectedId)

  const [focused, setFocused] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GameInfo[]>([])
  const [searching, setSearching] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  const selectionCount = selectedIds.length > 1 ? selectedIds.length : selectedId ? 1 : 0

  useEffect(() => {
    if (!focused) return
    const text = query.trim()
    if (text.length < 2) {
      setResults([])
      return
    }
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        setResults(await api.roblox.searchGames(text))
      } catch {
        setResults([])
      } finally {
        setSearching(false)
      }
    }, 320)
    return () => clearTimeout(timer)
  }, [query, focused])

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setFocused(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  useEffect(() => {
    if (!placeId) return

    if (/^\d{3,20}$/.test(placeId)) {
      if (gameName) return
      const timer = setTimeout(async () => {
        try {
          const game = await api.roblox.game(placeId)
          if (game && useStore.getState().placeId === placeId) setTarget({ gameName: game.name })
        } catch {
          /* name resolution is cosmetic */
        }
      }, 450)
      return () => clearTimeout(timer)
    }

    if (!/share|privateServerLinkCode|\/games\//i.test(placeId)) return
    const timer = setTimeout(async () => {
      try {
        const resolved = await api.roblox.resolveTarget(placeId)
        if (useStore.getState().placeId !== placeId) return
        setTarget({
          placeId: resolved.placeId,
          gameName: resolved.gameName,
          jobId: resolved.linkCode,
          vip: !!resolved.linkCode
        })
      } catch {
        /* launch reports the actionable error */
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [placeId, gameName, setTarget])

  // A private-server share link pasted into the Job/VIP field also carries the
  // game, so resolve it in place instead of demanding a separate Place ID.
  useEffect(() => {
    if (!jobId) return
    const looksLikeShare = /share|privateServerLinkCode/i.test(jobId)
    const bareCodeWithoutPlace = !placeId && /^[0-9a-f]{32}$/i.test(jobId)
    if (!looksLikeShare && !bareCodeWithoutPlace) return

    const timer = setTimeout(async () => {
      try {
        const resolved = await api.roblox.resolveTarget(jobId)
        if (useStore.getState().jobId !== jobId) return
        setTarget({
          placeId: resolved.placeId,
          jobId: resolved.linkCode,
          vip: true,
          gameName: resolved.gameName
        })
      } catch {
        /* launch reports the actionable error */
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [jobId, placeId, setTarget])

  const recent = settings?.recentGames ?? []
  const favorites = settings?.favoriteGames ?? []

  const isFavorite = useMemo(
    () => !!placeId && (settings?.favoriteGames ?? []).some((game) => game.placeId === placeId),
    [placeId, settings?.favoriteGames]
  )

  const selectGame = (game: { placeId: string | number; name: string }) => {
    setTarget({ placeId: String(game.placeId), gameName: game.name, jobId: '' })
    setQuery('')
    setFocused(false)
  }

  const toggleFavorite = async () => {
    if (!settings || !placeId) return
    const entry = {
      placeId,
      name: gameName || `Place ${placeId}`,
      icon: null,
      lastPlayedAt: new Date().toISOString()
    }
    const next = isFavorite
      ? settings.favoriteGames.filter((game) => game.placeId !== placeId)
      : [entry, ...settings.favoriteGames].slice(0, 12)
    try {
      await api.settings.patch({ favoriteGames: next })
      await refreshSettings()
    } catch (error) {
      toast('error', 'Could not update favorites', errorMessage(error))
    }
  }

  const suggestions = query.trim().length >= 2 ? results : [...favorites, ...recent.filter((r) => !favorites.some((f) => f.placeId === r.placeId))]

  return (
    <header className="topbar">
      <div className="titlebar">
        <div className="titlebar-left">
          <span className={classNames('mini-dot', info?.multiInstanceActive && 'on')} />
          <span className="titlebar-text">
            {info?.multiInstanceActive ? 'Multi-instance active' : 'Multi-instance off'}
          </span>
          <span className="titlebar-sep" />
          <span className="titlebar-text muted">
            {accounts.length} account{accounts.length === 1 ? '' : 's'} · {selectionCount} selected
          </span>
        </div>
        <button className="palette-hint" onClick={() => setPaletteOpen(true)}>
          <Command size={12} /> K
        </button>
      </div>

      <div className="toolbar">
        {view !== 'activity' ? (
          <div className="search-box">
            <Hash size={16} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={
                view === 'passwords'
                  ? 'Search accounts with passwords…'
                  : 'Search accounts, tags, groups…'
              }
            />
            {search ? (
              <button className="input-clear" onClick={() => setSearch('')} aria-label="Clear search">
                <X size={14} />
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="launch-bar">
          <div className="place-picker" ref={wrapRef}>
            <div className={classNames('place-input', focused && 'focused')}>
              <span className="place-label">Place</span>
              <input
                value={placeId}
                onChange={(event) => {
                  setTarget({ placeId: event.target.value, gameName: '' })
                  setQuery(event.target.value)
                }}
                onFocus={() => setFocused(true)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void launchAccounts()
                }}
                placeholder="Place ID, game or private-server link"
                spellCheck={false}
              />
              {placeId ? (
                <button className="input-clear" onClick={() => setTarget({ placeId: '', gameName: '' })} aria-label="Clear place">
                  <X size={13} />
                </button>
              ) : null}
            </div>

            {focused ? (
              <div className="game-dropdown">
                <div className="game-dropdown-head">
                  <span>{query.trim().length >= 2 ? 'Search results' : favorites.length ? 'Favorites & recent' : 'Recent games'}</span>
                  {searching ? <Loader2 size={14} className="spin" /> : null}
                </div>
                {suggestions.length === 0 ? (
                  <div className="game-empty">
                    {query.trim().length >= 2 ? 'No games found.' : 'Type a game name to search Roblox.'}
                  </div>
                ) : (
                  suggestions.slice(0, 8).map((game) => (
                    <button
                      key={`${game.placeId}-${game.name}`}
                      className="game-row"
                      onClick={() => selectGame(game)}
                    >
                      <div className="game-thumb">
                        {(game as GameInfo).thumbnail ? (
                          <img src={(game as GameInfo).thumbnail ?? ''} alt="" />
                        ) : (
                          <Star size={14} />
                        )}
                      </div>
                      <div className="game-info">
                        <span className="game-name">{game.name}</span>
                        <span className="game-meta">
                          {game.placeId}
                          {(game as GameInfo).playing ? ` · ${compactNumber((game as GameInfo).playing)} playing` : ''}
                        </span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            ) : null}
          </div>

          <div className="job-input" title={vip ? 'Private server link or access code' : 'Job ID or private server link'}>
            <input
              value={jobId}
              onChange={(event) => {
                const value = event.target.value
                setTarget({
                  jobId: value,
                  vip: /privateServerLinkCode|\/share\?|share_links|^[0-9a-f]{32}$/i.test(value)
                })
              }}
              placeholder="Job ID / VIP link (optional)"
              spellCheck={false}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void launchAccounts()
              }}
            />
            {vip ? <span className="vip-flag">VIP</span> : null}
          </div>

          {gameName ? (
            <button
              className={classNames('fav-btn', isFavorite && 'on')}
              onClick={() => void toggleFavorite()}
              title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            >
              <Star size={15} fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
          ) : null}

          <Button
            variant="primary"
            onClick={() => void launchAccounts()}
            loading={busy.launch}
            className="launch-btn"
          >
            <Play size={15} fill="currentColor" />
            {selectionCount > 1 ? `Join ${selectionCount}` : 'Join'}
          </Button>

          <IconButton
            label="Server browser"
            onClick={() => {
              if (!placeId) toast('warn', 'Pick a game first', 'Enter a Place ID or choose a game.')
              else setServersOpen(true)
            }}
          >
            <Server size={18} />
          </IconButton>
          <IconButton label="Add account" onClick={() => setAddOpen(true)} className="add-btn">
            <Plus size={18} />
          </IconButton>
        </div>
      </div>
    </header>
  )
}
