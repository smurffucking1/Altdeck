import { api, errorMessage } from './api'
import { askConfirm, useStore } from './store'

export function effectiveSelection(): string[] {
  const state = useStore.getState()
  if (state.selectedIds.length > 1) return state.selectedIds
  if (state.selectedId) return [state.selectedId]
  return []
}

export async function launchAccounts(
  ids?: string[],
  overrides?: { placeId?: string; jobId?: string; vip?: boolean }
): Promise<void> {
  const state = useStore.getState()
  const accounts = ids && ids.length > 0 ? ids : effectiveSelection()
  let placeId = (overrides?.placeId ?? state.placeId).trim()
  let jobId = (overrides?.jobId ?? state.jobId).trim()
  let vip = overrides?.vip ?? state.vip

  if (accounts.length === 0) {
    state.toast('warn', 'Select an account', 'Pick at least one account before launching.')
    return
  }
  if (!placeId && !jobId) {
    state.toast('warn', 'Enter a Place ID', 'Paste a game link, Place ID, or private-server link.')
    return
  }

  state.setBusy('launch', true)
  try {
    const placeIsNumeric = /^\d{3,20}$/.test(placeId)
    const jobLooksLikeLink =
      /share|privateServerLinkCode/i.test(jobId) ||
      (!placeIsNumeric && /^[0-9a-f]{32}$/i.test(jobId))

    // Share links and game URLs do not contain a numeric Place ID until they
    // are resolved. Do that first so the launch never needs a manual Place ID.
    if ((placeId && !placeIsNumeric) || jobLooksLikeLink) {
      try {
        const resolved = await api.roblox.resolveTarget(placeId && !placeIsNumeric ? placeId : jobId)
        if (resolved.placeId) placeId = resolved.placeId
        if (resolved.linkCode) {
          jobId = resolved.linkCode
          vip = true
        }
        state.setTarget({
          placeId,
          jobId,
          vip,
          gameName: resolved.gameName
        })
      } catch (error) {
        state.toast('error', 'Could not resolve that link', errorMessage(error))
        return
      }
    }

    if (!/^\d{3,20}$/.test(placeId)) {
      state.toast('warn', 'Enter a Place ID', 'Paste a game link, Place ID, or private-server link.')
      return
    }

    const results = await api.roblox.launch({
      accountIds: accounts,
      placeId,
      jobId,
      vip
    })
    const ok = results.filter((result) => result.ok)
    const failed = results.filter((result) => !result.ok)
    if (ok.length > 0) {
      state.toast('success', `Launching ${ok.length} account${ok.length === 1 ? '' : 's'}`, ok.map((r) => `@${r.username}`).join(', '))
    }
    if (failed.length > 0) {
      state.toast('error', `${failed.length} launch${failed.length === 1 ? '' : 'es'} failed`, failed.map((r) => `@${r.username}: ${r.message}`).join('\n'))
    }
    await state.refresh()
  } catch (error) {
    state.toast('error', 'Launch failed', errorMessage(error))
  } finally {
    state.setBusy('launch', false)
  }
}

export async function openAccountBrowser(id: string): Promise<void> {
  const state = useStore.getState()
  const account = state.accounts.find((item) => item.id === id)
  if (!account) return
  try {
    await api.roblox.openBrowser(id)
    state.toast(
      'info',
      `Opened browser as @${account.username}`,
      account.status === 'expired'
        ? 'This session is marked expired. Roblox may ask you to sign in again.'
        : 'This window is logged in with the account cookie. It closes when the vault locks.'
    )
  } catch (error) {
    state.toast('error', 'Could not open browser', errorMessage(error))
  }
}

export async function refreshAccount(id: string): Promise<void> {  const state = useStore.getState()
  state.setBusy(`refresh-${id}`, true)
  try {
    await api.accounts.refreshCookies([id])
    state.toast('success', 'Cookie rotated', 'Other Roblox sessions were signed out and the stored cookie was replaced.')
    await state.refresh()
  } catch (error) {
    state.toast('error', 'Cookie refresh failed', errorMessage(error))
  } finally {
    state.setBusy(`refresh-${id}`, false)
  }
}

export async function validateAccount(id: string): Promise<void> {
  const state = useStore.getState()
  state.setBusy(`validate-${id}`, true)
  try {
    const [account] = await api.accounts.validate([id])
    if (account?.status === 'valid') state.toast('success', 'Session is valid', `@${account.username} can launch.`)
    else state.toast('warn', 'Session expired', 'Re-add this account with a fresh cookie.')
    await state.refresh()
  } catch (error) {
    state.toast('error', 'Validation failed', errorMessage(error))
  } finally {
    state.setBusy(`validate-${id}`, false)
  }
}

export async function copyCookie(id: string): Promise<void> {
  const state = useStore.getState()
  const account = state.accounts.find((item) => item.id === id)
  if (!account) return
  const confirmed = await askConfirm({
    title: `Copy cookie for @${account.username}?`,
    message:
      'A .ROBLOSECURITY cookie grants full control of this account. Never paste it into untrusted sites, extensions, or support chats. Anything asking you for it is trying to steal the account. The clipboard will clear after 60 seconds.',
    confirmLabel: 'Copy cookie',
    danger: true
  })
  if (!confirmed) return
  try {
    await api.accounts.copyCookie(id, true)
    state.toast('warn', 'Cookie copied', 'Clipboard clears in 60 seconds. Do not share it.')
  } catch (error) {
    state.toast('error', 'Could not copy', errorMessage(error))
  }
}

export async function copyPassword(id: string): Promise<void> {
  const state = useStore.getState()
  const account = state.accounts.find((item) => item.id === id)
  if (!account) return
  const confirmed = await askConfirm({
    title: `Copy saved password for @${account.username}?`,
    message:
      'This reveals the password stored in your encrypted vault. Anyone with it can sign in to the account. The clipboard clears after 60 seconds. Prefer copying the cookie when you only need a session.',
    confirmLabel: 'Copy password',
    danger: true
  })
  if (!confirmed) return
  try {
    await api.accounts.copyPassword(id, true)
    state.toast('warn', 'Password copied', 'Clipboard clears in 60 seconds.')
  } catch (error) {
    state.toast('error', 'Could not copy', errorMessage(error))
  }
}

export async function deleteAccounts(ids: string[]): Promise<void> {
  const state = useStore.getState()
  const names = state.accounts.filter((account) => ids.includes(account.id)).map((account) => `@${account.username}`)
  const confirmed = await askConfirm({
    title: `Remove ${ids.length} account${ids.length === 1 ? '' : 's'}?`,
    message: `This deletes ${names.join(', ')} from the encrypted vault. The Roblox accounts themselves are untouched.`,
    confirmLabel: 'Remove',
    danger: true
  })
  if (!confirmed) return
  try {
    await api.accounts.remove(ids)
    state.toast('success', 'Accounts removed')
    await state.refresh()
  } catch (error) {
    state.toast('error', 'Could not remove', errorMessage(error))
  }
}

export async function killAccount(id: string): Promise<void> {
  const state = useStore.getState()
  try {
    await api.roblox.kill(id)
    state.toast('success', 'Client closed')
    await state.refresh()
  } catch (error) {
    state.toast('error', 'Could not close client', errorMessage(error))
  }
}
