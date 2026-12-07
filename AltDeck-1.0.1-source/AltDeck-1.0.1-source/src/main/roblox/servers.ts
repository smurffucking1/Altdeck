import { ROBLOX } from '../../shared/constants'
import type { GameInfo, ServerInfo } from '../../shared/types'
import { publicJson, RobloxSession } from './http'

interface ServersResponse {
  data?: {
    id: string
    playing?: number
    maxPlayers?: number
    ping?: number | null
    fps?: number | null
  }[]
}

export async function fetchServers(session: RobloxSession, placeId: string): Promise<ServerInfo[]> {
  if (!/^\d{3,20}$/.test(placeId)) throw new Error('Place ID must be numeric')
  const data = await session.json<ServersResponse>(
    `${ROBLOX.games}/v1/games/${placeId}/servers/Public?sortOrder=Asc&limit=100&excludeFullGames=false`
  )
  return (data.data ?? [])
    .map((server) => ({
      id: server.id,
      playing: server.playing ?? 0,
      maxPlayers: server.maxPlayers ?? 0,
      ping: server.ping ?? null,
      fps: server.fps ?? null
    }))
    .sort((a, b) => a.playing - b.playing || a.id.localeCompare(b.id))
}

/** Pick a joinable public server without filling it up. */
export async function pickRandomServer(session: RobloxSession, placeId: string): Promise<string> {
  const servers = await fetchServers(session, placeId)
  const joinable = servers.filter(
    (server) => server.playing > 0 && server.maxPlayers > 1 && server.playing < server.maxPlayers
  )
  if (joinable.length === 0) {
    const fallback = servers.filter((server) => server.playing < (server.maxPlayers || 100) - 1)
    if (fallback.length === 0) return ''
    return fallback[Math.floor(Math.random() * fallback.length)]!.id
  }
  return joinable[Math.floor(Math.random() * joinable.length)]!.id
}

interface UniverseResolve {
  universeId?: number
}

interface GameDetails {
  data?: {
    id: number
    rootPlaceId?: number
    name: string
    playing?: number
    creator?: { name?: string }
  }[]
}

interface IconResponse {
  data?: { targetId: number; imageUrl?: string }[]
}

export async function iconMap(universeIds: number[]): Promise<Record<number, string>> {
  if (universeIds.length === 0) return {}
  try {
    const data = await publicJson<IconResponse>(
      `${ROBLOX.thumbnails}/v1/games/icons?universeIds=${universeIds.join(',')}&size=150x150&format=Png&isCircular=false`
    )
    const out: Record<number, string> = {}
    for (const item of data.data ?? []) {
      if (item.imageUrl) out[item.targetId] = item.imageUrl
    }
    return out
  } catch {
    return {}
  }
}

export async function fetchGameInfo(placeId: string): Promise<GameInfo | null> {
  if (!/^\d{3,20}$/.test(placeId)) return null
  try {
    const universe = await publicJson<UniverseResolve>(
      `${ROBLOX.apis}/universes/v1/places/${placeId}/universe`
    )
    if (!universe.universeId) return null
    const details = await publicJson<GameDetails>(
      `${ROBLOX.games}/v1/games?universeIds=${universe.universeId}`
    )
    const game = details.data?.[0]
    if (!game) return null
    const icons = await iconMap([game.id])
    return {
      placeId: Number(placeId),
      name: game.name,
      creator: game.creator?.name ?? '',
      playing: game.playing ?? 0,
      thumbnail: icons[game.id] ?? null
    }
  } catch {
    return null
  }
}

interface OmniContent {
  universeId?: number
  rootPlaceId?: number
  name?: string
  playerCount?: number
  creatorName?: string
  contentType?: string
}

interface OmniResponse {
  searchResults?: { contents?: OmniContent[] }[]
}

export async function searchGames(query: string): Promise<GameInfo[]> {
  const clean = query.trim().slice(0, 80)
  if (!clean) return []
  try {
    const data = await publicJson<OmniResponse>(
      `${ROBLOX.apis}/search-api/omni-search?searchQuery=${encodeURIComponent(clean)}&pageToken=&sessionId=${encodeURIComponent(
        Math.random().toString(36).slice(2)
      )}&pageType=all`
    )
    const contents = (data.searchResults ?? []).flatMap((group) => group.contents ?? [])
    const games = contents.filter(
      (item): item is OmniContent & { universeId: number; rootPlaceId: number } =>
        item.contentType === 'Game' && typeof item.universeId === 'number' && typeof item.rootPlaceId === 'number'
    )
    const icons = await iconMap(games.slice(0, 10).map((game) => game.universeId))
    return games.slice(0, 10).map((game) => ({
      placeId: game.rootPlaceId,
      name: game.name ?? `Universe ${game.universeId}`,
      creator: game.creatorName ?? '',
      playing: game.playerCount ?? 0,
      thumbnail: icons[game.universeId] ?? null
    }))
  } catch {
    return []
  }
}
