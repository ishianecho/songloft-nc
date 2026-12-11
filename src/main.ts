import { LEVEL_ORDER, netease, newDeviceId, NeteaseError, Session, Stream, Track } from './netease'

const SESSION_KEY = 'session-v1'
const DEVICE_KEY = 'device-v1'
const PROFILE_KEY = 'profile-v1'
const SETTINGS_KEY = 'settings-v1'
const QR_LIFETIME = 180000
const VIP_PROBE_ID = 1466519473
const PLAY_LEVELS = [...LEVEL_ORDER]
  .reverse()
  .filter((level) => level !== 'jyeffect' && level !== 'sky')

type Challenge = { key: string; session: Session; url: string; until: number }
type Profile = { nickname: string; avatarUrl: string; vipType: number; vipEffective?: boolean }
type Settings = { playLevel: string; downloadLevel: string; lyric: string; lang: string }

const LYRIC_MODES = ['original', 'translation', 'romaji']
const LANGS = ['zh', 'en']
let session: Session | undefined
let challenge: Challenge | undefined
let profile: Profile | undefined
let settings: Settings = {
  playLevel: 'lossless',
  downloadLevel: 'lossless',
  lyric: 'translation',
  lang: 'zh',
}
const streamCache = new Map<number, Stream>()

globalThis.onInit = async () => {
  session = (await songloft.storage.get(SESSION_KEY)) as Session | undefined
  profile = (await songloft.storage.get(PROFILE_KEY)) as Profile | undefined
  const saved = (await songloft.storage.get(SETTINGS_KEY)) as Partial<Settings> | null
  if (LEVEL_ORDER.includes(saved?.playLevel as string)) settings.playLevel = saved!.playLevel!
  if (LEVEL_ORDER.includes(saved?.downloadLevel as string))
    settings.downloadLevel = saved!.downloadLevel!
  if (LYRIC_MODES.includes(saved?.lyric as string)) settings.lyric = saved!.lyric!
  if (LANGS.includes(saved?.lang as string)) settings.lang = saved!.lang!
  songloft.lyrics.registerProvider()
  if (session?.cookies.MUSIC_U) {
    try {
      profile = await netease.getProfile(session)
      profile.vipEffective = await vipEffective(session)
      await songloft.storage.set(PROFILE_KEY, profile)
    } catch (error) {
      if (error instanceof NeteaseError && error.code === 'login_required') {
        session = undefined
        profile = undefined
        await songloft.storage.delete(SESSION_KEY)
        await songloft.storage.delete(PROFILE_KEY)
      } else songloft.log.error('profile: ' + String(error))
    }
  }
}

globalThis.onDeinit = () => {
  songloft.lyrics.unregisterProvider()
}

function json(data: unknown, status = 200) {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }
}

function parseJsonBody(raw: unknown): any {
  if (!raw) return undefined
  try {
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw as Uint8Array)
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function parseQuery(query: string): URLSearchParams {
  return new URLSearchParams(query || '')
}

function requireSession(): Session {
  if (!session?.cookies.MUSIC_U) throw new NeteaseError('login_required')
  return session
}

async function vipEffective(active: Session): Promise<boolean> {
  try {
    return (await netease.getStreamUrls([VIP_PROBE_ID], 'lossless', active)).size > 0
  } catch {
    return false
  }
}

async function getOrCreateDeviceId(): Promise<string> {
  const saved = (await songloft.storage.get(DEVICE_KEY)) as { id?: unknown } | null
  const id = typeof saved === 'string' ? saved : saved?.id
  if (typeof id === 'string' && /^[A-F\d]{52}$/.test(id)) return id
  const device = newDeviceId()
  await songloft.storage.set(DEVICE_KEY, { id: device })
  return device
}

async function getStream(id: number, preferred?: string): Promise<Stream | undefined> {
  const cached = streamCache.get(id)
  if (cached && Date.now() < cached.until) return cached
  const active = requireSession()
  const order = preferred
    ? [preferred, ...PLAY_LEVELS.filter((level) => level !== preferred)]
    : PLAY_LEVELS
  for (const level of order) {
    const streams = await netease.getStreamUrls([id], level, active)
    const stream = streams.get(id)
    if (stream) {
      streamCache.set(id, stream)
      return stream
    }
  }
  return undefined
}

async function createSongs(tracks: Track[]): Promise<number[]> {
  const created = await songloft.songs.create(
    tracks.map((track) => ({
      title: track.title,
      artist: track.artist,
      album: track.album,
      coverUrl: track.cover,
      duration: track.duration,
      sourceData: JSON.stringify({ id: track.id }),
      dedupKey: 'nc:' + track.id,
    })),
  )
  return created.map((song: any) => song.id)
}

async function radioTracks(limit: number): Promise<Track[]> {
  const active = requireSession()
  const tracks: Track[] = []
  const seen = new Set<number>()
  while (tracks.length < limit) {
    const fresh = (await netease.listRadioSongs(active)).filter((track) => !seen.has(track.id))
    if (!fresh.length) break
    for (const track of fresh) seen.add(track.id)
    tracks.push(...fresh)
  }
  if (!tracks.length) throw new NeteaseError('radio_unavailable')
  return tracks
}

async function postLogin(): Promise<ReturnType<typeof json>> {
  if (challenge && Date.now() < challenge.until - 15000) {
    return json({ url: challenge.url, expiresAt: challenge.until })
  }
  const device = await getOrCreateDeviceId()
  const begun = await netease.createLoginChallenge(device)
  challenge = { ...begun, until: Date.now() + QR_LIFETIME }
  return json({ url: challenge.url, expiresAt: challenge.until })
}

async function postLoginPoll(): Promise<ReturnType<typeof json>> {
  const pending = challenge
  if (!pending || Date.now() >= pending.until) return json({ code: 'expired' })
  const code = await netease.getLoginStatus(pending)
  if (pending !== challenge) return json({ code: 'expired' })
  if (code === 803) {
    session = pending.session
    profile = await netease.getProfile(session)
    profile.vipEffective = await vipEffective(session)
    await songloft.storage.set(SESSION_KEY, session)
    await songloft.storage.set(PROFILE_KEY, profile)
    streamCache.clear()
    challenge = undefined
    return json({ code: 'authorized', profile })
  }
  if (code === 800) {
    challenge = undefined
    return json({ code: 'expired' })
  }
  return json({ code: code === 802 ? 'scanned' : 'waiting' })
}

async function postLogout() {
  session = undefined
  profile = undefined
  challenge = undefined
  streamCache.clear()
  await songloft.storage.delete(SESSION_KEY)
  await songloft.storage.delete(PROFILE_KEY)
  return json({ ok: true })
}

globalThis.onHTTPRequest = async (request: any) => {
  const path = request.path || '/'
  const method = request.method || 'GET'
  try {
    if (path === '/api/status' && method === 'GET') {
      return json({
        authorized: Boolean(session?.cookies.MUSIC_U),
        profile,
        settings,
      })
    }
    if (path === '/api/radio/start' && method === 'POST') {
      const songs = await radioTracks(3)
      return json({ songs, songIds: await createSongs(songs) })
    }
    if (path === '/api/radio/next' && method === 'POST') {
      const songs = await radioTracks(6)
      return json({ songs, songIds: await createSongs(songs) })
    }
    if (path === '/api/settings' && method === 'POST') {
      const input = parseJsonBody(request.body)
      if (LEVEL_ORDER.includes(input?.playLevel)) settings.playLevel = input.playLevel
      if (LEVEL_ORDER.includes(input?.downloadLevel)) settings.downloadLevel = input.downloadLevel
      if (LYRIC_MODES.includes(input?.lyric)) settings.lyric = input.lyric
      if (LANGS.includes(input?.lang)) settings.lang = input.lang
      await songloft.storage.set(SETTINGS_KEY, settings)
      return json({ settings })
    }
    if (path === '/api/login' && method === 'POST') return await postLogin()
    if (path === '/api/login/poll' && method === 'POST') return await postLoginPoll()
    if (path === '/api/logout' && method === 'POST') return await postLogout()
    if (path === '/api/search' && method === 'GET') {
      const query = parseQuery(request.query)
      const keyword = (query.get('keyword') || '').trim()
      const offset = Math.max(0, Number(query.get('offset')) || 0)
      if (!keyword || keyword.length > 100) return json({ error: 'invalid_keyword' }, 400)
      return json(await netease.searchSongs(keyword, requireSession(), offset))
    }
    if (path === '/api/levels' && method === 'GET') {
      const id = Number(parseQuery(request.query).get('id'))
      if (!Number.isSafeInteger(id) || id <= 0) return json({ error: 'invalid_id' }, 400)
      return json({
        levels: await netease.listSongLevels(id, requireSession(), profile?.vipEffective === true),
      })
    }
    if (path === '/lyric-search' && method === 'GET') {
      const query = parseQuery(request.query)
      const title = (query.get('title') || '').trim()
      if (!title || !session?.cookies.MUSIC_U) return json({ error: 'not_found' }, 404)
      const keyword = [title, query.get('artist') || ''].filter(Boolean).join(' ')
      const duration = Number(query.get('duration')) || 0
      const { songs } = await netease.searchSongs(keyword, session)
      const matched =
        songs.find((song) => duration > 0 && Math.abs(song.duration - duration) < 4) || songs[0]
      if (!matched) return json({ error: 'not_found' }, 404)
      const lyric = await netease.getLyric(matched.id, session)
      if (settings.lyric === 'original') return json({ lyric: lyric.lyric })
      if (settings.lyric === 'romaji') return json({ lyric: lyric.lyric, rlyric: lyric.rlyric })
      return json({ lyric: lyric.lyric, tlyric: lyric.tlyric })
    }
    if (path === '/api/import' && method === 'POST') {
      const input = parseJsonBody(request.body)
      const tracks = Array.isArray(input?.songs) ? input.songs : []
      if (!tracks.length || tracks.length > 100) return json({ error: 'invalid_songs' }, 400)
      return json({ songIds: await createSongs(tracks) })
    }
    if (path === '/api/url' && method === 'GET') {
      const query = parseQuery(request.query)
      const id = Number(query.get('id'))
      const level = query.get('level') || undefined
      if (!Number.isSafeInteger(id) || id <= 0) return json({ error: 'invalid_id' }, 400)
      const stream = await getStream(
        id,
        level && LEVEL_ORDER.includes(level) ? level : settings.downloadLevel,
      )
      if (!stream) return json({ error: 'source_unavailable' }, 404)
      return json(stream)
    }
    if (path === '/api/music/url' && method === 'POST') {
      const input = parseJsonBody(request.body)
      const source =
        typeof input?.source_data === 'string' ? JSON.parse(input.source_data) : input?.source_data
      const id = Number(source?.id)
      if (!Number.isSafeInteger(id) || id <= 0) return json({ error: 'invalid_id' }, 400)
      const stream = await getStream(id, settings.playLevel)
      if (stream) return json({ url: stream.url })
      return json({ error: 'source_unavailable' }, 404)
    }
  } catch (error) {
    if (error instanceof NeteaseError && error.code === 'login_required') {
      return json({ error: 'login_required' }, 401)
    }
    songloft.log.error(String(error))
    return json({ error: 'request_failed' }, 502)
  }
  return json({ error: 'not_found' }, 404)
}
