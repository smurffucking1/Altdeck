import { create } from 'zustand'
import type {
  AccountView,
  AppInfo,
  GroupView,
  Settings,
  VaultStatus
} from '../../shared/types'
import { api, errorMessage } from './api'

export type ToastKind = 'success' | 'error' | 'info' | 'warn'

export interface Toast {
  id: string
  kind: ToastKind
  title: string
  message?: string
}

export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
}

interface AppState {
  booted: boolean
  bootError: string | null
  info: AppInfo | null
  vault: VaultStatus | null
  accounts: AccountView[]
  groups: GroupView[]
  settings: Settings | null
  selectedId: string | null
  selectedIds: string[]
  view: 'accounts' | 'activity' | 'passwords'
  search: string
  groupFilter: string
  placeId: string
  jobId: string
  vip: boolean
  gameName: string
  toasts: Toast[]
  busy: Record<string, boolean>
  addOpen: boolean
  addSeed: string
  settingsOpen: boolean
  serversOpen: boolean
  paletteOpen: boolean
  confirmDialog: ConfirmOptions | null
  refreshToken: number

  init(): Promise<void>
  refresh(): Promise<void>
  refreshSettings(): Promise<void>
  setVault(vault: VaultStatus): void
  setView(view: 'accounts' | 'activity' | 'passwords'): void
  setSearch(value: string): void
  setGroupFilter(value: string): void
  setTarget(target: { placeId?: string; jobId?: string; vip?: boolean; gameName?: string }): void
  select(id: string | null, additive?: boolean): void
  setSelectedMany(ids: string[]): void
  toast(kind: ToastKind, title: string, message?: string): void
  dismissToast(id: string): void
  setBusy(key: string, value: boolean): void
  setAddOpen(value: boolean): void
  setAddSeed(value: string): void
  setSettingsOpen(value: boolean): void
  setServersOpen(value: boolean): void
  setPaletteOpen(value: boolean): void
  setConfirm(dialog: ConfirmOptions | null): void
  bumpRefresh(): void
}

let toastSeq = 0
let confirmResolver: ((value: boolean) => void) | null = null

export const useStore = create<AppState>((set, get) => ({
  booted: false,
  bootError: null,
  info: null,
  vault: null,
  accounts: [],
  groups: [],
  settings: null,
  selectedId: null,
  selectedIds: [],
  view: 'accounts',
  search: '',
  groupFilter: 'all',
  placeId: '',
  jobId: '',
  vip: false,
  gameName: '',
  toasts: [],
  busy: {},
  addOpen: false,
  addSeed: '',
  settingsOpen: false,
  serversOpen: false,
  paletteOpen: false,
  confirmDialog: null,
  refreshToken: 0,

  async init() {
    try {
      const [vault, info, settings] = await Promise.all([
        api.vault.status(),
        api.app.info(),
        api.settings.get()
      ])
      set({ vault, info, settings })
      if (vault.unlocked) await get().refresh()
      set({
        booted: true,
        placeId: settings.lastPlaceId,
        gameName: ''
      })
    } catch (error) {
      set({ booted: true, bootError: errorMessage(error) })
    }
  },

  async refresh() {
    if (!get().vault?.unlocked) return
    const [accounts, groups] = await Promise.all([api.accounts.list(), api.accounts.groups()])
    const current = get().selectedId
    const selectedId = current && accounts.some((account) => account.id === current)
      ? current
      : (accounts[0]?.id ?? null)
    set((state) => ({
      accounts,
      groups,
      selectedId,
      selectedIds: state.selectedIds.filter((id) => accounts.some((account) => account.id === id)),
      refreshToken: state.refreshToken + 1
    }))
  },

  async refreshSettings() {
    const settings = await api.settings.get()
    set({ settings })
  },

  setVault(vault) {
    set({ vault })
    if (!vault.unlocked) {
      set({ accounts: [], groups: [], selectedId: null, selectedIds: [] })
    }
  },

  setView(view) {
    set({ view })
  },
  setSearch(search) {
    set({ search })
  },
  setGroupFilter(groupFilter) {
    set({ groupFilter })
  },

  setTarget(target) {
    set((state) => ({
      placeId: target.placeId ?? state.placeId,
      jobId: target.jobId ?? state.jobId,
      vip: target.vip ?? state.vip,
      gameName: target.gameName ?? state.gameName
    }))
  },

  select(id, additive = false) {
    if (id === null) {
      set({ selectedId: null, selectedIds: [] })
      return
    }
    if (additive) {
      const current = get().selectedIds
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
      set({ selectedIds: next, selectedId: id })
      return
    }
    set({ selectedId: id, selectedIds: [id] })
  },

  setSelectedMany(ids) {
    set({ selectedIds: ids, selectedId: ids[0] ?? null })
  },

  toast(kind, title, message) {
    const id = `toast-${Date.now()}-${toastSeq++}`
    set((state) => ({ toasts: [...state.toasts, { id, kind, title, message }].slice(-4) }))
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 7000 : 4200)
  },

  dismissToast(id) {
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }))
  },

  setBusy(key, value) {
    set((state) => ({ busy: { ...state.busy, [key]: value } }))
  },

  setAddOpen(value) {
    set({ addOpen: value })
  },
  setAddSeed(value) {
    set({ addSeed: value })
  },
  setSettingsOpen(value) {
    set({ settingsOpen: value })
  },
  setServersOpen(value) {
    set({ serversOpen: value })
  },
  setPaletteOpen(value) {
    set({ paletteOpen: value })
  },
  setConfirm(dialog) {
    set({ confirmDialog: dialog })
  },
  bumpRefresh() {
    set((state) => ({ refreshToken: state.refreshToken + 1 }))
  }
}))

export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  useStore.getState().setConfirm(options)
  return new Promise((resolve) => {
    confirmResolver = resolve
  })
}

export function resolveConfirm(value: boolean): void {
  const resolver = confirmResolver
  confirmResolver = null
  useStore.getState().setConfirm(null)
  resolver?.(value)
}
