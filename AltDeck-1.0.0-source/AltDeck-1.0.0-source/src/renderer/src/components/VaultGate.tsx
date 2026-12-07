import { useState } from 'react'
import { AlertTriangle, ArrowRight, Eye, EyeOff, Fingerprint, LockKeyhole, ShieldCheck } from 'lucide-react'
import { api, errorMessage } from '../api'
import { askConfirm, useStore } from '../store'
import { Banner, Button, Field, Logo, Switch } from './ui'

export default function VaultGate() {
  const vault = useStore((state) => state.vault)
  const setVault = useStore((state) => state.setVault)
  const toast = useStore((state) => state.toast)

  const creating = !vault?.exists
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [remember, setRemember] = useState(false)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const strength = (() => {
    const value = password
    let score = 0
    if (value.length >= 8) score++
    if (value.length >= 12) score++
    if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++
    if (/\d/.test(value)) score++
    if (/[^A-Za-z0-9]/.test(value)) score++
    return Math.min(score, 4)
  })()

  const submit = async () => {
    setError(null)
    if (creating) {
      if (password.length < 8) {
        setError('Use at least 8 characters.')
        return
      }
      if (password !== confirm) {
        setError('Passwords do not match.')
        return
      }
    } else if (!password) {
      setError('Enter your vault password.')
      return
    }

    setBusy(true)
    try {
      const status = creating
        ? await api.vault.create({ password, remember })
        : await api.vault.unlock({ password })
      if (!creating && remember) await api.settings.patch({ rememberDevice: true })
      setVault(await api.vault.status())
      await useStore.getState().refresh()
      await useStore.getState().refreshSettings()
      toast('success', creating ? 'Vault created' : 'Vault unlocked')
      setPassword('')
      setConfirm('')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  const unlockDevice = async () => {
    setBusy(true)
    setError(null)
    try {
      setVault(await api.vault.unlock({ useDevice: true }))
      await useStore.getState().refresh()
      await useStore.getState().refreshSettings()
      toast('success', 'Unlocked with device key')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gate">
      <div className="gate-glow" />
      <div className="gate-card">
        <div className="gate-brand">
          <Logo size={46} />
          <div>
            <div className="gate-name">AltDeck</div>
            <div className="gate-tag">Secure Roblox account manager</div>
          </div>
        </div>

        <h1>{creating ? 'Create your vault' : 'Welcome back'}</h1>
        <p className="gate-sub">
          {creating
            ? 'Your cookies are encrypted locally with a key derived from this password. Only you can open the vault.'
            : 'Unlock the encrypted vault to load your accounts.'}
        </p>

        {!creating && vault?.lockedReason ? (
          <Banner tone="info">Vault was locked: {vault.lockedReason}</Banner>
        ) : null}

        {creating ? (
          <Banner tone="warn">
            <strong>There is no password recovery.</strong> If you forget this password, the vault cannot
            be decrypted. Your Roblox accounts stay safe — you would just re-add their cookies.
          </Banner>
        ) : null}

        <Field label="Vault password">
          <div className="password-field">
            <input
              type={show ? 'text' : 'password'}
              value={password}
              autoFocus
              autoComplete={creating ? 'new-password' : 'current-password'}
              placeholder={creating ? 'At least 8 characters' : 'Enter password'}
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && void submit()}
            />
            <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </Field>

        {creating ? (
          <>
            <div className="strength">
              {[0, 1, 2, 3].map((index) => (
                <span key={index} className={index < strength ? `filled level-${strength}` : ''} />
              ))}
              <em>
                {['Very weak', 'Weak', 'Fair', 'Strong', 'Excellent'][strength] ?? 'Very weak'}
              </em>
            </div>
            <Field label="Confirm password">
              <div className="password-field">
                <input
                  type={show ? 'text' : 'password'}
                  value={confirm}
                  autoComplete="new-password"
                  placeholder="Repeat password"
                  onChange={(event) => setConfirm(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && void submit()}
                />
              </div>
            </Field>
          </>
        ) : null}

        <Switch
          checked={remember}
          onChange={setRemember}
          label="Remember on this device"
          hint="Wraps the vault key with Windows DPAPI so this Windows user can unlock without typing the password."
          disabled={!vault?.rememberAvailable}
        />

        {error ? (
          <div className="gate-error">
            <AlertTriangle size={15} /> {error}
          </div>
        ) : null}

        <Button variant="primary" className="gate-submit" loading={busy} onClick={() => void submit()}>
          {creating ? <ShieldCheck size={16} /> : <LockKeyhole size={16} />}
          {creating ? 'Create vault' : 'Unlock'}
          <ArrowRight size={15} />
        </Button>

        {!creating && vault?.remembered ? (
          <Button className="gate-device" onClick={() => void unlockDevice()} disabled={busy}>
            <Fingerprint size={16} /> Unlock with this device
          </Button>
        ) : null}

        {!creating ? (
          <button
            className="text-button gate-reset"
            onClick={async () => {
              const confirmed = await askConfirm({
                title: 'Start over with a new vault?',
                message:
                  'The current vault cannot be opened without its password. It will be renamed and kept on disk so you can recover it later. Your Roblox accounts are not deleted — you will need to re-add their cookies.',
                confirmLabel: 'Start over',
                danger: true
              })
              if (!confirmed) return
              try {
                setVault(await api.vault.reset(true))
                toast('warn', 'Vault reset', 'The previous vault file was preserved.')
              } catch (caught) {
                setError(errorMessage(caught))
              }
            }}
          >
            Forgot the password, or the vault is corrupted? Start over…
          </button>
        ) : null}

        <div className="gate-foot">
          <ShieldCheck size={13} />
          Cookies never leave this computer. AltDeck has no telemetry and no cloud sync.
        </div>
      </div>
    </div>
  )
}
