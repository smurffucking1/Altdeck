import { createPortal } from 'react-dom'
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useStore } from '../store'

const ICONS = {
  success: <CheckCircle2 size={17} />,
  error: <XCircle size={17} />,
  warn: <AlertTriangle size={17} />,
  info: <Info size={17} />
}

export default function Toasts() {
  const toasts = useStore((state) => state.toasts)
  const dismiss = useStore((state) => state.dismissToast)

  if (toasts.length === 0) return null

  return createPortal(
    <div className="toast-stack">
      {toasts.map((toast) => (
        <div className={`toast toast-${toast.kind}`} key={toast.id}>
          <div className="toast-icon">{ICONS[toast.kind]}</div>
          <div className="toast-body">
            <div className="toast-title">{toast.title}</div>
            {toast.message ? <div className="toast-message">{toast.message}</div> : null}
          </div>
          <button className="toast-close" onClick={() => dismiss(toast.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>,
    document.body
  )
}
