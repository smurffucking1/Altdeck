import { useEffect, useState } from 'react'
import { Copy, Loader2, Play, RefreshCw, Server, Users } from 'lucide-react'
import type { GameInfo, ServerInfo } from '../../../shared/types'
import { api, errorMessage } from '../api'
import { launchAccounts } from '../actions'
import { useStore } from '../store'
import { compactNumber, relativeTime } from '../format'
import { Button, EmptyState, IconButton, Modal } from './ui'

export default function ServerBrowser() {
  const open = useStore((state) => state.serversOpen)
  const setOpen = useStore((state) => state.setServersOpen)
  const placeId = useStore((state) => state.placeId)
  const setTarget = useStore((state) => state.setTarget)
  const toast = useStore((state) => state.toast)

  const [servers, setServers] = useState<ServerInfo[]>([])
  const [game, setGame] = useState<GameInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    if (!placeId) return
    setLoading(true)
    setError(null)
    try {
      const [list, info] = await Promise.all([
        api.roblox.servers(placeId),
        api.roblox.game(placeId).catch(() => null)
      ])
      setServers(list)
      setGame(info)
    } catch (caught) {
      setError(errorMessage(caught))
      setServers([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, placeId])

  if (!open) return null

  const joinServer = (server: ServerInfo | null) => {
    setTarget({ jobId: server?.id ?? '', vip: false })
    void launchAccounts(undefined, { placeId, jobId: server?.id ?? '', vip: false })
    setOpen(false)
  }

  return (
    <Modal
      title="Server browser"
      subtitle={game ? `${game.name} · Place ${game.placeId}` : `Place ${placeId}`}
      onClose={() => setOpen(false)}
      width={720}
      footer={
        <>
          <span className="modal-foot-note">{servers.length} public servers · smallest first</span>
          <Button variant="ghost" onClick={() => void load()} loading={loading}>
            <RefreshCw size={14} /> Refresh
          </Button>
          <Button variant="primary" onClick={() => joinServer(servers[0] ?? null)} disabled={servers.length === 0}>
            <Play size={14} /> Join smallest
          </Button>
        </>
      }
    >
      {game ? (
        <div className="server-game">
          <div className="server-game-thumb">
            {game.thumbnail ? <img src={game.thumbnail} alt="" /> : <Server size={20} />}
          </div>
          <div>
            <strong>{game.name}</strong>
            <span>
              {game.creator ? `${game.creator} · ` : ''}
              {compactNumber(game.playing)} playing
            </span>
          </div>
        </div>
      ) : null}

      {error ? <div className="gate-error">{error}</div> : null}

      {loading ? (
        <div className="server-loading">
          <Loader2 size={20} className="spin" />
          <span>Querying public servers…</span>
        </div>
      ) : servers.length === 0 ? (
        <EmptyState
          icon={<Server size={24} />}
          title="No public servers"
          message="Roblox returned no joinable servers for this place. It may be private, full, or the Place ID may be wrong."
        />
      ) : (
        <div className="server-list">
          <div className="server-head">
            <span>Server</span>
            <span>Players</span>
            <span>Ping</span>
            <span />
          </div>
          {servers.map((server) => (
            <div className="server-row" key={server.id}>
              <div className="server-id">
                <code>{server.id}</code>
              </div>
              <div className="server-players">
                <Users size={13} />
                {server.playing}/{server.maxPlayers || '?'}
                <div className="player-bar">
                  <span style={{ width: `${Math.min(100, (server.playing / (server.maxPlayers || 100)) * 100)}%` }} />
                </div>
              </div>
              <div className="server-ping">{server.ping !== null ? `${server.ping} ms` : '—'}</div>
              <div className="server-actions">
                <IconButton
                  label="Copy Job ID"
                  onClick={async () => {
                    await api.app.copyText(server.id)
                    toast('success', 'Job ID copied')
                  }}
                >
                  <Copy size={14} />
                </IconButton>
                <Button size="sm" variant="primary" onClick={() => joinServer(server)}>
                  Join
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
