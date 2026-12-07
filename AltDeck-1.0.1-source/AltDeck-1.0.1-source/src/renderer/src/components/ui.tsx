import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  Check,
  Loader2,
  X
} from 'lucide-react'
import { classNames, initials } from '../format'

export function Logo({ size = 34 }: { size?: number }) {
  return (
    <div className="logo" style={{ width: size, height: size }}>
      <svg viewBox="0 0 32 32" width={size * 0.66} height={size * 0.66} aria-hidden>
        <defs>
          <linearGradient id="ad-mark" x1="4" y1="3" x2="28" y2="29" gradientUnits="userSpaceOnUse">
            <stop stopColor="#ffffff" stopOpacity="0.98" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0.72" />
          </linearGradient>
        </defs>
        <rect x="5" y="6" width="17" height="20" rx="4" fill="url(#ad-mark)" opacity="0.32" />
        <rect x="9" y="4" width="17" height="20" rx="4" fill="url(#ad-mark)" />
        <path d="M14 10.5h7M14 15h7M14 19.5h4" stroke="#14162b" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    </div>
  )
}

type ButtonVariant = 'primary' | 'ghost' | 'subtle' | 'danger' | 'outline'

export function Button({
  children,
  variant = 'subtle',
  size = 'md',
  loading = false,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: 'sm' | 'md'
  loading?: boolean
}) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={classNames('btn', `btn-${variant}`, `btn-${size}`, className)}
    >
      {loading ? <Loader2 size={15} className="spin" /> : null}
      {children}
    </button>
  )
}

export function IconButton({
  children,
  label,
  active = false,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      {...props}
      aria-label={label}
      title={label}
      className={classNames('icon-btn', active && 'active', className)}
    >
      {children}
    </button>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  hint?: string
  disabled?: boolean
}) {
  return (
    <label className={classNames('switch-row', disabled && 'disabled')}>
      <span className="switch-copy">
        <span className="switch-label">{label}</span>
        {hint ? <span className="switch-hint">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={classNames('switch', checked && 'on')}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-knob" />
      </button>
    </label>
  )
}

export function Field({
  label,
  hint,
  error,
  children
}: {
  label: string
  hint?: string
  error?: string | null
  children: ReactNode
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  )
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 560,
  className
}: {
  title: ReactNode
  subtitle?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: number
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    ref.current?.focus()
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className={classNames('modal', className)}
        style={{ maxWidth: width }}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        ref={ref}
      >
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={17} />
          </IconButton>
        </header>
        <div className="modal-body">{children}</div>
        {footer ? <footer className="modal-foot">{footer}</footer> : null}
      </div>
    </div>,
    document.body
  )
}

export interface MenuItem {
  label: string
  icon?: ReactNode
  onSelect?: () => void
  danger?: boolean
  disabled?: boolean
  separator?: boolean
  checked?: boolean
}

export function FloatingMenu({
  x,
  y,
  items,
  onClose
}: {
  x: number
  y: number
  items: MenuItem[]
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose()
    }
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    setTimeout(() => document.addEventListener('mousedown', close), 0)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const style = {
    left: Math.min(x, window.innerWidth - 250),
    top: Math.min(y, window.innerHeight - Math.max(120, items.length * 34) - 20)
  }

  return createPortal(
    <div className="floating-menu" style={style} ref={ref}>
      {items.map((item, index) =>
        item.separator ? (
          <div className="menu-sep" key={`sep-${index}`} />
        ) : (
          <button
            key={item.label}
            type="button"
            className={classNames('menu-item', item.danger && 'danger')}
            disabled={item.disabled}
            onClick={() => {
              item.onSelect?.()
              onClose()
            }}
          >
            {item.icon ? <span className="menu-icon">{item.icon}</span> : null}
            <span>{item.label}</span>
            {item.checked ? <Check size={14} className="menu-check" /> : null}
          </button>
        )
      )}
    </div>,
    document.body
  )
}

export function Avatar({
  src,
  name,
  size = 40,
  status
}: {
  src: string | null
  name: string
  size?: number
  status?: 'valid' | 'expired' | 'unknown' | 'refreshing'
}) {
  return (
    <div className={classNames('avatar', status && `status-${status}`)} style={{ width: size, height: size }}>
      {src ? (
        <img src={src} alt="" width={size} height={size} draggable={false} />
      ) : (
        <span style={{ fontSize: size * 0.34 }}>{initials(name)}</span>
      )}
    </div>
  )
}

export function Badge({
  children,
  tone = 'neutral'
}: {
  children: ReactNode
  tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'accent'
}) {
  return <span className={classNames('badge', `badge-${tone}`)}>{children}</span>
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <Loader2 size={size} className="spin" />
}

export function EmptyState({
  icon,
  title,
  message,
  action
}: {
  icon: ReactNode
  title: string
  message: string
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{message}</p>
      {action}
    </div>
  )
}

export function Banner({
  tone = 'warn',
  children
}: {
  tone?: 'warn' | 'danger' | 'info'
  children: ReactNode
}) {
  return (
    <div className={classNames('banner', `banner-${tone}`)}>
      <AlertTriangle size={16} />
      <div>{children}</div>
    </div>
  )
}
