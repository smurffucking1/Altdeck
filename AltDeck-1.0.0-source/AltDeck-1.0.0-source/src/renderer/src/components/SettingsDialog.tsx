import { useEffect, useState } from 'react'
import {
  Check,
  ClipboardCopy,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  RefreshCw,
  Shield,
  ShieldAlert,
  TerminalSquare,
  Trash2,
  Upload,
  Zap
} from 'lucide-react'
import type { Settings } from '../../../shared/types'
import { api, errorMessage } from '../api'
import { askConfirm, useStore } from '../store'
import { Banner, Button, Field, Modal, Switch } from './ui'

const ACCENTS = ['#7c5cff', '#4f8cff', '#22d3ee', '#34d399', '#f59e0b', '#fb7185', '#f472b6', '#a78bfa']

type Tab = 'general' | 'launcher' | 'security' | 'automation' | 'about'

export default function SettingsDialog() {
  const open = useStore((state) => state.settingsOpen)
  const setOpen = useStore((state) => state.setSettingsOpen)
  const settings = useStore((state) => state.settings)
  const info = useStore((state) => state.info)
  const vault = useStore((state) => state.vault)
  const refreshSettings = useStore((state) => state.refreshSettings)
  const toast = useStore((state) => state.toast)
  const setVault = useStore((state) => state.setVault)

  const [tab, setTab] = useState<Tab>('general')
  const [apiToken, setApiToken] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [importPassword, setImportPassword] = useState('')
  const [changing, setChanging] = useState(false)

  useEffect(() => {
    if (open && tab === 'automation') {
      void api.settings.getApiToken().then(setApiToken).catch(() => setApiToken(''))
    }
  }, [open, tab])

  if (!open || !settings) return null

  const update = async (patch: Partial<Settings>) => {
    try {
      await api.settings.patch(patch)
      await refreshSettings()
    } catch (error) {
      toast('error', 'Could not save setting', errorMessage(error))
    }
  }

  const changePassword = async () => {
    if (newPassword.length < 8) {
      toast('warn', 'Password too short', 'Use at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      toast('warn', 'Passwords do not match')
      return
    }
    setChanging(true)
    try {
      setVault(await api.vault.changePassword(currentPassword, newPassword))
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast('success', 'Vault password changed')
    } catch (error) {
      toast('error', 'Could not change password', errorMessage(error))
    } finally {
      setChanging(false)
    }
  }

  const exportBackup = async () => {
    const destination = await api.backup.fileDialog('save')
    if (!destination) return
    try {
      await api.backup.exportEncrypted(destination)
      toast('success', 'Encrypted backup saved', 'It needs your vault password to open.')
    } catch (error) {
      toast('error', 'Backup failed', errorMessage(error))
    }
  }

  const importBackup = async () => {
    const source = await api.backup.fileDialog('open')
    if (!source) return
    if (!importPassword) {
      toast('warn', 'Enter the backup password', 'Use the password that protected that backup.')
      return
    }
    try {
      const result = await api.backup.importEncrypted(source, importPassword)
      await useStore.getState().refresh()
      setImportPassword('')
      toast('success', `Imported ${result.accounts} account(s)`)
    } catch (error) {
      toast('error', 'Import failed', errorMessage(error))
    }
  }

  const plaintextExport = async () => {
    const confirmed = await askConfirm({
      title: 'Export cookies in plain text?',
      message:
        'The exported file contains live .ROBLOSECURITY cookies and any saved passwords in readable form. Delete it immediately after use and never upload or email it. This bypasses the entire vault.',
      confirmLabel: 'Export plaintext',
      danger: true
    })
    if (!confirmed) return
    try {
      const result = await api.backup.exportPlaintext(true)
      if (result.accounts > 0) toast('warn', `Exported ${result.accounts} account(s)`, 'Delete the file when you are done.')
    } catch (error) {
      toast('error', 'Export failed', errorMessage(error))
    }
  }

  return (
    <Modal title="Settings" subtitle="Everything is local. Nothing syncs." onClose={() => setOpen(false)} width={760}>
      <div className="settings-layout">
        <nav className="settings-tabs">
          {(
            [
              ['general', 'General', <Shield size={15} />],
              ['launcher', 'Launcher', <Zap size={15} />],
              ['security', 'Security', <Lock size={15} />],
              ['automation', 'Automation', <TerminalSquare size={15} />],
              ['about', 'About', <KeyRound size={15} />]
            ] as const
          ).map(([id, label, icon]) => (
            <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id as Tab)}>
              {icon} {label}
            </button>
          ))}
        </nav>

        <div className="settings-content">
          {tab === 'general' ? (
            <>
              <section className="settings-section">
                <h3>Appearance</h3>
                <Field label="Theme">
                  <div className="segmented">
                    {(['system', 'dark', 'light'] as const).map((theme) => (
                      <button
                        key={theme}
                        className={settings.theme === theme ? 'active' : ''}
                        onClick={() => void update({ theme })}
                      >
                        {theme}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Accent">
                  <div className="swatches">
                    {ACCENTS.map((color) => (
                      <button
                        key={color}
                        className={settings.accent === color ? 'active' : ''}
                        style={{ background: color }}
                        onClick={() => void update({ accent: color })}
                        aria-label={`Accent ${color}`}
                      >
                        {settings.accent === color ? <Check size={13} /> : null}
                      </button>
                    ))}
                  </div>
                </Field>
                <Switch
                  checked={settings.compactMode}
                  onChange={(value) => void update({ compactMode: value })}
                  label="Compact rows"
                  hint="Fit more accounts on screen."
                />
              </section>

              <section className="settings-section">
                <h3>Safety</h3>
                <Switch
                  checked={settings.confirmDangerous}
                  onChange={(value) => void update({ confirmDangerous: value })}
                  label="Confirm dangerous actions"
                  hint="Ask before copying cookies, deleting accounts, or exporting secrets."
                />
                <Field label="Auto-lock after inactivity" hint="0 disables idle locking. Locking also happens when Windows locks.">
                  <input
                    type="number"
                    className="text-input"
                    min={0}
                    max={240}
                    value={settings.autoLockMinutes}
                    onChange={(event) => void update({ autoLockMinutes: Number(event.target.value) })}
                  />
                </Field>
              </section>
            </>
          ) : null}

          {tab === 'launcher' ? (
            <>
              <section className="settings-section">
                <h3>Multi-instance</h3>
                {settings.multiInstance ? (
                  <Banner tone="warn">
                    Holding the Roblox singleton mutex may be considered a terms-of-service grey area. Some
                    games disallow alts. Use at your own risk.
                  </Banner>
                ) : null}
                <Switch
                  checked={settings.multiInstance}
                  onChange={(value) => void update({ multiInstance: value })}
                  label="Allow multiple Roblox clients"
                  hint="Start with Roblox fully closed so the helper can claim the singleton objects. No injection or patching."
                />
                <Switch
                  checked={settings.autoClosePrevious}
                  onChange={(value) => void update({ autoClosePrevious: value })}
                  label="Close the account's old client first"
                  hint="Prevents the 'same account launched' error when relaunching."
                />
                <Switch
                  checked={settings.shuffleJobId}
                  onChange={(value) => void update({ shuffleJobId: value })}
                  label="Join a random server"
                  hint="Picks a non-full public server when no Job ID is set."
                />
                <Field label="Delay between launches (ms)" hint="Roblox rate-limits repeated launches. 1000–2000ms is safe.">
                  <input
                    type="number"
                    className="text-input"
                    min={0}
                    max={20000}
                    step={100}
                    value={settings.launchStaggerMs}
                    onChange={(event) => void update({ launchStaggerMs: Number(event.target.value) })}
                  />
                </Field>
              </section>

              <section className="settings-section">
                <h3>Developer</h3>
                <Switch
                  checked={settings.devMode}
                  onChange={(value) => void update({ devMode: value })}
                  label="Developer mode"
                  hint="Enables copying rbx-player links. These links grant full account access — never share them."
                />
              </section>

              <section className="settings-section">
                <h3>Status</h3>
                <div className="status-grid">
                  <div>
                    <span>Multi-instance helper</span>
                    <strong className={info?.multiInstanceActive ? 'good' : 'muted'}>
                      {info?.multiInstanceActive ? 'Active' : 'Off'}
                    </strong>
                  </div>
                  <div>
                    <span>Roblox protocol</span>
                    <strong className={info?.robloxProtocolRegistered ? 'good' : 'bad'}>
                      {info?.robloxProtocolRegistered ? 'Installed' : 'Not found'}
                    </strong>
                  </div>
                </div>
              </section>
            </>
          ) : null}

          {tab === 'security' ? (
            <>
              <section className="settings-section">
                <h3>Vault</h3>
                <div className="status-grid">
                  <div>
                    <span>Encryption</span>
                    <strong>scrypt + AES-256-GCM</strong>
                  </div>
                  <div>
                    <span>Device unlock</span>
                    <strong className={vault?.remembered ? 'good' : 'muted'}>
                      {vault?.remembered ? 'Enabled' : 'Disabled'}
                    </strong>
                  </div>
                </div>
                <Switch
                  checked={settings.rememberDevice}
                  onChange={(value) => void update({ rememberDevice: value })}
                  label="Remember on this device"
                  hint="Stores the vault key wrapped by Windows DPAPI. Anyone who can use your Windows session can unlock."
                  disabled={!vault?.rememberAvailable}
                />
                {vault?.remembered ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      setVault(await api.vault.forgetDevice())
                      await refreshSettings()
                      toast('success', 'Device key removed')
                    }}
                  >
                    <Fingerprint size={14} /> Forget this device
                  </Button>
                ) : null}
              </section>

              <section className="settings-section">
                <h3>Sign-in</h3>
                <Switch
                  checked={settings.savePasswords}
                  onChange={(value) => void update({ savePasswords: value })}
                  label="Save passwords on sign-in"
                  hint="When you add an account through the Roblox sign-in window, also store the password in the encrypted vault. Off keeps only the session cookie."
                />
                <p className="settings-copy">
                  Passwords are captured only from the AltDeck sign-in window, never from your normal browser.
                  They are encrypted with the vault key and are never sent to the renderer.
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const confirmed = await askConfirm({
                      title: 'Remove all saved passwords?',
                      message:
                        'This clears every password stored in the vault. Accounts, cookies, groups, and notes are untouched. Passwords can be captured again by signing in.',
                      confirmLabel: 'Remove passwords',
                      danger: true
                    })
                    if (!confirmed) return
                    const count = await api.accounts.clearPasswords()
                    await useStore.getState().refresh()
                    toast('success', `Removed ${count} saved password${count === 1 ? '' : 's'}`)
                  }}
                >
                  <Trash2 size={14} /> Remove all saved passwords
                </Button>
              </section>

              <section className="settings-section">
                <h3>Change vault password</h3>
                <Field label="Current password">
                  <input
                    type="password"
                    className="text-input"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                  />
                </Field>
                <div className="add-row">
                  <Field label="New password">
                    <input
                      type="password"
                      className="text-input"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                    />
                  </Field>
                  <Field label="Confirm">
                    <input
                      type="password"
                      className="text-input"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                    />
                  </Field>
                </div>
                <Button size="sm" onClick={() => void changePassword()} loading={changing}>
                  <KeyRound size={14} /> Update password
                </Button>
              </section>

              <section className="settings-section">
                <h3>Backups</h3>
                <p className="settings-copy">
                  Backups are encrypted with the vault password at the time of export. Store them anywhere;
                  they are useless without that password.
                </p>
                <div className="button-row">
                  <Button size="sm" onClick={() => void exportBackup()}>
                    <Download size={14} /> Export encrypted
                  </Button>
                  <Button size="sm" onClick={() => void importBackup()}>
                    <Upload size={14} /> Import encrypted
                  </Button>
                </div>
                <Field label="Password of the backup being imported">
                  <input
                    type="password"
                    className="text-input"
                    value={importPassword}
                    onChange={(event) => setImportPassword(event.target.value)}
                    placeholder="Only needed for import"
                  />
                </Field>
                <Banner tone="danger">
                  <strong>Plaintext export defeats the vault.</strong> It writes live cookies and saved passwords
                  to an unencrypted file.
                </Banner>
                <Button size="sm" variant="danger" onClick={() => void plaintextExport()}>
                  <ShieldAlert size={14} /> Export plaintext…
                </Button>
              </section>
            </>
          ) : null}

          {tab === 'automation' ? (
            <>
              <section className="settings-section">
                <h3>Local API</h3>
                <Banner tone="info">
                  Binds to <code>127.0.0.1</code> only, requires a bearer token, and works only while the vault is
                  unlocked. Off by default.
                </Banner>
                <Switch
                  checked={settings.localApiEnabled}
                  onChange={(value) => void update({ localApiEnabled: value })}
                  label="Enable local automation API"
                  hint={`http://127.0.0.1:${settings.localApiPort}/v1/health`}
                />
                <div className="add-row">
                  <Field label="Port">
                    <input
                      type="number"
                      className="text-input"
                      min={1024}
                      max={65535}
                      value={settings.localApiPort}
                      onChange={(event) => void update({ localApiPort: Number(event.target.value) })}
                    />
                  </Field>
                  <Field label="Launch permission" hint="Second opt-in for account control.">
                    <Switch
                      checked={settings.localApiAllowLaunch}
                      onChange={(value) => void update({ localApiAllowLaunch: value })}
                      label="Allow /v1/launch"
                    />
                  </Field>
                </div>
              </section>

              <section className="settings-section">
                <h3>Bearer token</h3>
                <div className="token-row">
                  <code>{showToken ? apiToken : '•'.repeat(36)}</code>
                  <button className="icon-btn" onClick={() => setShowToken(!showToken)} aria-label="Toggle token">
                    {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                  <button
                    className="icon-btn"
                    aria-label="Copy token"
                    onClick={async () => {
                      await api.app.copyText(apiToken)
                      toast('success', 'Token copied')
                    }}
                  >
                    <ClipboardCopy size={15} />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label="Regenerate token"
                    onClick={async () => {
                      const token = await api.settings.regenerateApiToken()
                      setApiToken(token)
                      toast('success', 'Token regenerated', 'Existing integrations must be updated.')
                    }}
                  >
                    <RefreshCw size={15} />
                  </button>
                </div>
                <pre className="code-block">{`curl http://127.0.0.1:${settings.localApiPort}/v1/accounts \\
  -H "Authorization: Bearer ${showToken ? apiToken.slice(0, 12) + '…' : '<token>'}"`}</pre>
              </section>

              <section className="settings-section">
                <h3>Endpoints</h3>
                <ul className="endpoint-list">
                  <li><code>GET /v1/health</code> — unauthenticated liveness</li>
                  <li><code>GET /v1/accounts</code> — metadata, never cookies</li>
                  <li><code>GET /v1/status</code> — running accounts</li>
                  <li><code>POST /v1/launch</code> — requires the launch opt-in</li>
                </ul>
              </section>
            </>
          ) : null}

          {tab === 'about' ? (
            <>
              <section className="settings-section">
                <h3>AltDeck {info?.version}</h3>
                <p className="settings-copy">
                  A modern, security-first Roblox account manager. It keeps the useful mechanics of classic
                  managers — per-account cookies, authentication tickets, isolated launches — and rebuilds the
                  storage, UI, and safety model.
                </p>
                <div className="status-grid">
                  <div><span>Electron</span><strong>{info?.electron}</strong></div>
                  <div><span>Chromium</span><strong>{info?.chrome}</strong></div>
                  <div><span>Node</span><strong>{info?.node}</strong></div>
                  <div><span>Platform</span><strong>{info?.platform}</strong></div>
                </div>
              </section>
              <section className="settings-section">
                <h3>Security model</h3>
                <ul className="endpoint-list">
                  <li>Vault: scrypt (N=131072) → AES-256-GCM, authenticated with KDF params.</li>
                  <li>Renderer never receives cookies or passwords; sandbox + context isolation + strict CSP.</li>
                  <li>Optional device unlock wraps the key with Windows DPAPI (current user only).</li>
                  <li>No auto-updater, no telemetry, no remote content, no shell access from the UI.</li>
                  <li>Local API is off by default, loopback-only, token-gated.</li>
                </ul>
              </section>
              <section className="settings-section">
                <h3>Credits</h3>
                <p className="settings-copy">
                  Launch mechanics inspired by ic3w0lf22’s Roblox Account Manager (GPL-3.0). AltDeck is an
                  independent implementation and shares no code with it.
                </p>
              </section>
            </>
          ) : null}
        </div>
      </div>
    </Modal>
  )
}
