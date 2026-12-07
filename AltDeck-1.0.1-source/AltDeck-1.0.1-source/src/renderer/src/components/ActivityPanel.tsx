import { useEffect, useState } from 'react'
import { Activity as ActivityIcon, AlertTriangle, Info, Trash2, XCircle } from 'lucide-react'
import type { ActivityEvent } from '../../../shared/types'
import { api, errorMessage } from '../api'
import { useStore } from '../store'
import { absoluteDate, relativeTime } from '../format'
import { Button, EmptyState } from './ui'

const ICONS = {
  info: <Info size={15} />,
  warn: <AlertTriangle size={15} />,
  error: <XCircle size={15} />
}

export default function ActivityPanel() {
  const [events, setEvents] = useState<ActivityEvent[]>([])
  const [loading, setLoading] = useState(true)
  const toast = useStore((state) => state.toast)

  const load = async () => {
    try {
      setEvents(await api.activity.list())
    } catch (error) {
      toast('error', 'Could not load activity', errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    const interval = setInterval(() => void load(), 8000)
    return () => clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="activity-panel">
      <div className="accounts-head">
        <div className="accounts-title">
          <h1>Activity</h1>
          <span className="accounts-count">{events.length}</span>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={async () => {
            await api.activity.clear()
            setEvents([])
          }}
        >
          <Trash2 size={14} /> Clear log
        </Button>
      </div>

      {loading ? (
        <div className="server-loading">Loading…</div>
      ) : events.length === 0 ? (
        <EmptyState
          icon={<ActivityIcon size={24} />}
          title="Nothing yet"
          message="Launches, cookie rotations, imports, and security events will appear here. Cookies are never logged."
        />
      ) : (
        <div className="timeline">
          {events.map((event) => (
            <div className={`timeline-item ${event.level}`} key={event.id}>
              <div className="timeline-icon">{ICONS[event.level]}</div>
              <div className="timeline-body">
                <div className="timeline-message">{event.message}</div>
                <div className="timeline-meta">
                  <span title={absoluteDate(event.at)}>{relativeTime(event.at)}</span>
                  {event.account ? <span className="timeline-account">@{event.account}</span> : null}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
