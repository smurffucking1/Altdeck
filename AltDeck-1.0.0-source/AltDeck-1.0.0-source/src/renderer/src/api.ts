import type {
  AccountPatch,
  AccountView,
  LaunchRequest,
  Settings
} from '../../shared/types'

export const api = window.altdeck

export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^[A-Za-z_$][\w$]*Error:\s*/, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}

export async function run<T>(task: () => Promise<T>): Promise<T> {
  return await task()
}

export type { AccountPatch, AccountView, LaunchRequest, Settings }
