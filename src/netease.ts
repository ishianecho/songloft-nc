export type Session = { deviceId: string; cookies: Record<string, string> }

export const LEVEL_ORDER = [
  'standard',
  'higher',
  'exhigh',
  'lossless',
  'hires',
  'jymaster',
  'jyeffect',
  'sky',
]

export type Track = {
  id: number
  title: string
  artist: string
  album: string
  duration: number
  cover: string
  vip: boolean
  pop: number
  publishTime: number
}

export type Level = { level: string; size: number }

export type Stream = {
  url: string
  level: string
  br: number
  type: string
  size: number
  until: number
}

const WEB_ORIGIN = 'https://music.163.com'
const API_ORIGIN = 'https://interfacepc.music.163.com'
const CLIENT_VERSION = '3.1.17.204416'
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  'Chrome/91.0.4472.164 Safari/537.36 NeteaseMusicDesktop/' +
  CLIENT_VERSION
const PROTOCOL_KEY = 'e82ckenh8dichen8'
const PAYLOAD_SECRET = '36cd479b6b5'
const FLAC_LEVELS = ['lossless', 'hires', 'jymaster', 'sky']
const COOKIE_NAMES = ['MUSIC_U', '__csrf', 'NMTID']

const sandbox = globalThis as any

export class NeteaseError extends Error {
  code: unknown

  constructor(code: unknown) {
    super('netease error: ' + String(code))
    this.code = code
  }
}

export function newDeviceId(): string {
  return Array.from({ length: 52 }, () =>
    Math.floor(Math.random() * 16)
      .toString(16)
      .toUpperCase(),
  ).join('')
}

function encryptedPayload(path: string, input: unknown): string {
  const text = JSON.stringify(input)
  const digest = sandbox.crypto.md5('nobody' + path + 'use' + text + 'md5forencrypt')
  const message = sandbox.Buffer.from([path, text, digest].join('-' + PAYLOAD_SECRET + '-'), 'utf8')
  return sandbox.crypto
    .aesEncrypt(message, 'ecb', sandbox.Buffer.from(PROTOCOL_KEY, 'utf8'))
    .toString('hex')
    .toUpperCase()
}

function readCookies(headers: any, previous: Record<string, string>): Record<string, string> {
  const next = { ...previous }
  const lines =
    typeof headers?.getSetCookie === 'function'
      ? headers.getSetCookie()
      : String(headers?.get?.('set-cookie') || '').split(/,(?=\s*[^ ,;=]+=)/)
  for (const line of lines) {
    const pair = /^\s*([^=;]+)=([^;]*)/.exec(line)
    if (!pair || !COOKIE_NAMES.includes(pair[1])) continue
    const maxAge = /;\s*max-age=(-?\d+)/i.exec(line)
    const expires = /;\s*expires=([^;]+)/i.exec(line)
    const expired = maxAge
      ? Number(maxAge[1]) <= 0
      : expires && Date.parse(expires[1]) <= Date.now()
    if (!pair[2] || expired) delete next[pair[1]]
    else if (/^[^\s;,]+$/.test(pair[2])) next[pair[1]] = pair[2]
  }
  return next
}

async function post(
  path: string,
  body: Record<string, unknown>,
  session: Session,
  accepted: number[] = [200],
  timeout = 8000,
): Promise<any> {
  const timestamp = Date.now()
  const header: Record<string, string> = {
    os: 'pc',
    osver: 'Microsoft-Windows-10-Professional-build-19045-64bit',
    appver: CLIENT_VERSION,
    versioncode: '140',
    channel: 'netease',
    resolution: '1920x1080',
    mobilename: '',
    buildver: String(Math.floor(timestamp / 1000)),
    requestId: String(timestamp) + '_' + String(Math.floor(Math.random() * 1000)).padStart(4, '0'),
    deviceId: session.deviceId,
    __csrf: session.cookies.__csrf || '',
    MUSIC_U: session.cookies.MUSIC_U || '',
  }
  const response = await fetch(API_ORIGIN + path.replace(/^\/api\//, '/eapi/'), {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT,
      Referer: WEB_ORIGIN + '/',
      Cookie: Object.entries(header)
        .map(([name, value]) => name + '=' + encodeURIComponent(value))
        .join('; '),
      'X-Fetch-Timeout-Ms': String(timeout),
    },
    body: 'params=' + encryptedPayload(path, { ...body, header, e_r: false }),
  })
  if (!response.ok) throw new NeteaseError(response.status)
  const result = await response.json()
  const code = Number(result?.code)
  if (!accepted.includes(code)) throw new NeteaseError(code || 'invalid_response')
  session.cookies = readCookies(response.headers, session.cookies)
  return result
}

function safeUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  const https = value.replace(/^http:\/\//i, 'https://')
  return /^https:\/\/(?:[a-z\d-]+\.)*(?:music\.126\.net|music\.163\.com)\//i.test(https)
    ? https
    : ''
}

function parseSongs(items: any, limit: number): Track[] {
  return items.slice(0, limit).flatMap((item: any) => {
    const id = Number(item?.id)
    if (!Number.isSafeInteger(id) || id <= 0 || typeof item?.name !== 'string') return []
    return [
      {
        id,
        title: item.name,
        artist: (item.ar || item.artists || [])
          .map((artist: any) => artist?.name)
          .filter(Boolean)
          .join(' / '),
        album: item.al?.name || item.album?.name || '',
        duration: Number(item.dt || item.duration || 0) / 1000,
        cover: safeUrl(item.al?.picUrl || item.album?.picUrl),
        vip: item.fee === 1,
        pop: Number(item.pop || 0),
        publishTime: Number(item.publishTime || 0),
      },
    ]
  })
}

async function createLoginChallenge(deviceId: string) {
  const session: Session = { deviceId, cookies: {} }
  const result = await post('/api/login/qrcode/unikey', { type: 1 }, session)
  if (typeof result.unikey !== 'string' || !result.unikey) {
    throw new NeteaseError('invalid_login_key')
  }
  return {
    session,
    key: result.unikey,
    url: WEB_ORIGIN + '/login?codekey=' + encodeURIComponent(result.unikey),
  }
}

async function getLoginStatus(challenge: { key: string; session: Session }): Promise<number> {
  const result = await post(
    '/api/login/qrcode/client/login',
    { key: challenge.key, type: 1 },
    challenge.session,
    [200, 800, 801, 802, 803],
  )
  if (result.code === 803 && !challenge.session.cookies.MUSIC_U) {
    throw new NeteaseError('missing_login_cookie')
  }
  return Number(result.code)
}

async function getLyric(
  id: number,
  session: Session,
): Promise<{ lyric: string; tlyric?: string; rlyric?: string }> {
  const data = await post('/api/song/lyric', { id, lv: -1, tv: -1, rv: -1 }, session)
  const lyric = String(data?.lrc?.lyric || '')
  if (!lyric) throw new NeteaseError('lyric_unavailable')
  return {
    lyric,
    tlyric: String(data?.tlyric?.lyric || '') || undefined,
    rlyric: String(data?.romalrc?.lyric || '') || undefined,
  }
}

async function getProfile(session: Session) {
  const result = await post('/api/nuser/account/get', {}, session)
  const profile = result.profile
  if (!profile?.userId) throw new NeteaseError('login_required')
  return {
    nickname: String(profile.nickname || ''),
    avatarUrl: safeUrl(profile.avatarUrl),
    vipType: Number(profile.vipType || 0),
  }
}

async function listSongLevels(id: number, session: Session, vip: boolean): Promise<Level[]> {
  const data = await post(
    '/api/v3/song/detail',
    { c: JSON.stringify([{ id: id, v: 0 }]), ids: JSON.stringify([id]), total: 0 },
    session,
  )
  const song = Array.isArray(data.songs) ? data.songs[0] : undefined
  if (!Number.isSafeInteger(Number(song?.id))) throw new NeteaseError('song_unavailable')
  const granted = [song.privilege?.plLevel, song.privilege?.maxBrLevel]
    .map((value) => LEVEL_ORDER.indexOf(value))
    .filter((index) => index >= 0)
  const cap = vip
    ? LEVEL_ORDER.length - 1
    : granted.length
      ? Math.min(...granted, LEVEL_ORDER.indexOf('exhigh'))
      : LEVEL_ORDER.indexOf('exhigh')
  const files: [string, string][] = [
    ['hr', 'hires'],
    ['sq', 'lossless'],
    ['h', 'exhigh'],
    ['m', 'higher'],
    ['l', 'standard'],
  ]
  const out: Level[] = files.flatMap(([key, level]) =>
    Number(song[key]?.size) > 0 && LEVEL_ORDER.indexOf(level) <= cap
      ? [{ level, size: Number(song[key].size) }]
      : [],
  )
  out.sort((a, b) => LEVEL_ORDER.indexOf(b.level) - LEVEL_ORDER.indexOf(a.level))
  return out
}

async function searchSongs(
  keyword: string,
  session: Session,
  offset = 0,
): Promise<{ songs: Track[]; songCount: number }> {
  const data = await post(
    '/api/cloudsearch/pc',
    { s: keyword, type: 1, limit: 30, offset, total: true },
    session,
  )
  return {
    songs: parseSongs(data.result?.songs || [], 30),
    songCount: Number(data.result?.songCount || 0),
  }
}

async function listRadioSongs(session: Session, limit: number): Promise<Track[]> {
  const result = await post('/api/v1/radio/get', {}, session)
  const songs = Array.isArray(result.data) ? result.data : result.data?.songs
  if (!Array.isArray(songs)) throw new NeteaseError('radio_unavailable')
  return parseSongs(songs, limit)
}

async function getStreamUrls(
  ids: number[],
  level: string,
  session: Session,
): Promise<Map<number, Stream>> {
  const unique = [...new Set(ids)]
  if (!unique.length) return new Map()
  const data = await post(
    '/api/song/enhance/player/url/v1',
    {
      ids: JSON.stringify(unique),
      level,
      encodeType: FLAC_LEVELS.includes(level) ? 'flac' : 'mp3',
    },
    session,
  )
  const allowed = new Set(unique)
  const out = new Map<number, Stream>()
  for (const row of Array.isArray(data.data) ? data.data : []) {
    const id = Number(row?.id)
    const url = safeUrl(row?.url)
    if (!allowed.has(id) || !url || row.code !== 200 || row.freeTrialInfo != null) continue
    const expires = Math.min(450, Number(row.expi || 450))
    out.set(id, {
      url,
      level: String(row.level || level),
      br: Number(row.br || 0),
      type: String(row.type || ''),
      size: Number(row.size || 0),
      until: Date.now() + expires * 1000 - 20000,
    })
  }
  return out
}

export const netease = {
  createLoginChallenge,
  getLoginStatus,
  getProfile,
  getLyric,
  searchSongs,
  listRadioSongs,
  listSongLevels,
  getStreamUrls,
}
