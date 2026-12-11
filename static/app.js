const { apiGet, apiPost } = SongloftPlugin

const L = {
  zh: {
    pluginTitle: '网易云',
    tabAccount: '账号',
    tabRadio: '漫游',
    tabSearch: '搜索',
    tabSettings: '设置',
    notLoggedIn: '未登录',
    loggedIn: '已登录',
    qrLogin: '扫码登录',
    logout: '退出登录',
    vip: '黑胶 VIP',
    free: '普通账号',
    searchHint: '歌名或歌手',
    search: '搜索',
    results: '搜索结果',
    loadMore: '加载更多',
    play: '播放',
    download: '下载',
    cancel: '取消',
    close: '关闭',
    regen: '重新生成',
    language: '语言',
    followSystem: '跟随系统',
    lyricDisplay: '歌词显示',
    lyricOriginal: '仅原文',
    lyricTranslation: '原文 + 译文',
    lyricRomaji: '原文 + 注音',
    playQuality: '默认播放音质',
    downloadQuality: '默认下载音质',
    saved: '已保存',
    sortDefault: '默认',
    sortHot: '最热',
    sortNewest: '发行时间',
    clearHistory: '清除全部',
    radioStarted: '漫游已开始',
    radioEmpty: '漫游歌曲会显示在这里',
    loginGenerating: '正在生成二维码…',
    loginWaiting: '等待扫码…',
    loginScanned: '已扫码，请在手机上确认',
    loginExpired: '二维码已过期',
    loginSuccess: '登录成功',
    imported: '已导入曲库：',
    noResults: '没有搜索结果',
    downloadStarted: '开始下载：',
    mbUnit: ' MB）',
    failed: {
      generate: '生成失败：',
      poll: '查询失败：',
      status: '读取状态失败：',
      play: '播放失败：',
      search: '搜索失败：',
      download: '下载失败：',
      radio: '漫游失败：',
    },
  },
  en: {
    pluginTitle: 'NetEase Cloud Music',
    tabAccount: 'Account',
    tabRadio: 'Radio',
    tabSearch: 'Search',
    tabSettings: 'Settings',
    notLoggedIn: 'Not logged in',
    loggedIn: 'Logged in',
    qrLogin: 'Scan to log in',
    logout: 'Log out',
    vip: 'VIP',
    free: 'Free',
    searchHint: 'Song or artist',
    search: 'Search',
    results: 'Results',
    loadMore: 'Load more',
    play: 'Play',
    download: 'Download',
    cancel: 'Cancel',
    close: 'Close',
    regen: 'Regenerate',
    language: 'Language',
    followSystem: 'Follow system',
    lyricDisplay: 'Lyrics',
    lyricOriginal: 'Original only',
    lyricTranslation: 'Original + translation',
    lyricRomaji: 'Original + romanization',
    playQuality: 'Default playback quality',
    downloadQuality: 'Default download quality',
    saved: 'Saved',
    sortDefault: 'Default',
    sortHot: 'Hot',
    sortNewest: 'Recent',
    clearHistory: 'Clear all',
    radioStarted: 'Radio started',
    radioEmpty: 'Radio songs will appear here',
    loginGenerating: 'Generating QR code…',
    loginWaiting: 'Waiting for scan…',
    loginScanned: 'Scanned, confirm on your phone',
    loginExpired: 'QR code expired',
    loginSuccess: 'Logged in',
    imported: 'Imported: ',
    noResults: 'No results',
    downloadStarted: 'Downloading: ',
    mbUnit: ' MB)',
    failed: {
      generate: 'Failed to generate: ',
      poll: 'Poll failed: ',
      status: 'Failed to load status: ',
      play: 'Play failed: ',
      search: 'Search failed: ',
      download: 'Download failed: ',
      radio: 'Radio failed: ',
    },
  },
}
let lang = 'system'
try {
  lang = localStorage.getItem('lang') || 'system'
} catch {}
const pickLang = () =>
  lang === 'zh' ||
  (lang === 'system' && (navigator.language || 'zh').toLowerCase().startsWith('zh'))
    ? 'zh'
    : 'en'
let t = L[pickLang()]

const LEVELS = {
  sky: 'Sky',
  jyeffect: 'Effect',
  jymaster: 'Master',
  hires: 'Hi-Res',
  lossless: 'FLAC',
  exhigh: '320k',
  higher: '192k',
  standard: '128k',
}
const pollTimer = { id: null }
const downloadState = { track: null, level: '' }
const searchState = { keyword: '', offset: 0, songCount: 0, tracks: [], sort: 'default' }
const HISTORY_KEY = 'search-history'
const HISTORY_MAX = 10
const historyState = { items: [] }
try {
  const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
  if (Array.isArray(parsed)) historyState.items = parsed.filter((item) => typeof item === 'string')
} catch {}
const settings = { playLevel: '', downloadLevel: '', lyric: 'translation', vip: false }
const radioState = { tracks: [], ids: new Set(), extending: false, starting: false }

const $ = (id) => document.getElementById(id)

function showFeedback(text) {
  const node = $('feedback')
  node.textContent = text
  node.classList.add('show')
  clearTimeout(showFeedback.timer)
  showFeedback.timer = setTimeout(() => node.classList.remove('show'), 4000)
}

function applyI18n() {
  document.documentElement.lang = t === L.zh ? 'zh-CN' : 'en'
  document.title = t.pluginTitle
  $('app-title').textContent = t.pluginTitle
  $('search-input').placeholder = t.searchHint
  for (const node of document.querySelectorAll('[data-i18n]')) {
    const text = t[node.dataset.i18n]
    if (typeof text === 'string') node.textContent = text
  }
  for (const node of document.querySelectorAll('[data-i18n-title]'))
    node.title = t[node.dataset.i18nTitle]
}

async function loadStatus() {
  const status = await apiGet('/api/status')
  const authorized = status.authorized === true
  $('logout-button').hidden = !authorized
  $('login-button').hidden = authorized
  $('profile-name').textContent = authorized
    ? status.profile?.nickname || t.loggedIn
    : t.notLoggedIn
  $('profile-vip').hidden = !authorized
  if (authorized) {
    $('profile-avatar').src = status.profile?.avatarUrl || ''
    $('profile-avatar').hidden = !status.profile?.avatarUrl
    $('profile-vip').textContent = status.profile?.vipEffective ? t.vip : t.free
  } else {
    $('profile-avatar').hidden = true
  }
  settings.playLevel = status.settings?.playLevel || 'lossless'
  settings.downloadLevel = status.settings?.downloadLevel || 'lossless'
  settings.lyric = status.settings?.lyric || 'translation'
  settings.vip = authorized && status.profile?.vipEffective === true
  document.querySelector('.tab-item[data-tab="radio"]').disabled = !authorized
  if (status.settings?.lang && status.settings.lang !== pickLang())
    apiPost('/api/settings', { lang: pickLang() }).catch(() => {})
  buildSettings()
}

function saveSettings() {
  apiPost('/api/settings', {
    playLevel: settings.playLevel,
    downloadLevel: settings.downloadLevel,
    lyric: settings.lyric,
    lang: pickLang(),
  })
    .then(() => showFeedback(t.saved))
    .catch((error) => showFeedback(t.failed.status + (error?.message || error)))
}

function fillSelect(select, options, current, onPick) {
  select.replaceChildren(
    ...options.map(([value, label]) => {
      const option = document.createElement('option')
      option.value = value
      option.textContent = label
      return option
    }),
  )
  select.value = current
  select.onchange = () => onPick(select.value)
}

function buildSettings() {
  const order = Object.keys(LEVELS)
  const levels = order
    .filter((level) => settings.vip || order.indexOf(level) <= order.indexOf('exhigh'))
    .map((level) => [level, LEVELS[level]])
  const groups = [
    {
      title: t.language,
      options: [
        ['system', t.followSystem],
        ['zh', '中文'],
        ['en', 'English'],
      ],
      current: () => lang,
      pick: (value) => {
        lang = value
        try {
          localStorage.setItem('lang', value)
        } catch {}
        t = L[pickLang()]
        applyI18n()
        buildSettings()
        renderHistory()
        saveSettings()
        if (searchState.tracks.length) renderSearchList()
      },
    },
    {
      title: t.lyricDisplay,
      options: [
        ['original', t.lyricOriginal],
        ['translation', t.lyricTranslation],
        ['romaji', t.lyricRomaji],
      ],
      current: () => settings.lyric,
      pick: (value) => {
        settings.lyric = value
        saveSettings()
        buildSettings()
      },
    },
    {
      title: t.playQuality,
      options: levels,
      current: () => settings.playLevel,
      pick: (value) => {
        settings.playLevel = value
        saveSettings()
        buildSettings()
      },
    },
    {
      title: t.downloadQuality,
      options: levels,
      current: () => settings.downloadLevel,
      pick: (value) => {
        settings.downloadLevel = value
        saveSettings()
        buildSettings()
      },
    },
  ]
  $('settings-groups').replaceChildren(
    ...groups.map((group) => {
      const section = document.createElement('div')
      section.className = 'settings-section'
      const header = document.createElement('div')
      header.className = 'settings-section__header'
      const title = document.createElement('h2')
      title.className = 'settings-section__title'
      title.textContent = group.title
      header.appendChild(title)
      const card = document.createElement('div')
      card.className = 'settings-card'
      card.replaceChildren(
        ...group.options.map(([value, label]) => {
          const item = document.createElement('button')
          item.type = 'button'
          item.className = 'settings-row'
          const content = document.createElement('span')
          content.className = 'settings-row__content'
          const body = document.createElement('span')
          body.className = 'settings-row__body'
          const text = document.createElement('span')
          text.className = 'settings-row__title'
          text.textContent = label
          body.appendChild(text)
          const trailing = document.createElement('span')
          trailing.className = 'settings-row__trailing'
          const current = group.options.some(([v]) => v === group.current())
            ? group.current()
            : group.options[0][0]
          if (value === current) {
            const check = document.createElement('span')
            check.className = 'material-symbols-outlined'
            check.textContent = 'check'
            trailing.appendChild(check)
          }
          content.append(body, trailing)
          item.appendChild(content)
          item.onclick = () => group.pick(value)
          return item
        }),
      )
      section.append(header, card)
      return section
    }),
  )
  fillSelect(
    $('search-sort'),
    [
      ['default', t.sortDefault],
      ['pop', t.sortHot],
      ['date', t.sortNewest],
    ],
    searchState.sort,
    (value) => {
      searchState.sort = value
      if (searchState.tracks.length) renderSearchList()
    },
  )
}

function drawQr(url) {
  const qr = qrcode(0, 'M')
  qr.addData(url)
  qr.make()
  const count = qr.getModuleCount()
  const canvas = $('qr-canvas')
  const context = canvas.getContext('2d')
  const cell = Math.floor(canvas.width / (count + 4))
  const offset = Math.floor((canvas.width - cell * count) / 2)
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.width)
  context.fillStyle = '#000'
  for (let row = 0; row < count; row++)
    for (let col = 0; col < count; col++)
      if (qr.isDark(row, col))
        context.fillRect(offset + col * cell, offset + row * cell, cell, cell)
}

async function pollLogin() {
  try {
    const result = await apiPost('/api/login/poll', {})
    if (result.code === 'authorized') {
      $('login-status').textContent = t.loginSuccess
      clearInterval(pollTimer.id)
      setTimeout(closeLoginDialog, 600)
      await loadStatus()
    } else if (result.code === 'scanned') $('login-status').textContent = t.loginScanned
    else if (result.code === 'expired') {
      $('login-status').textContent = t.loginExpired
      clearInterval(pollTimer.id)
      $('login-retry').hidden = false
    } else $('login-status').textContent = t.loginWaiting
  } catch (error) {
    $('login-status').textContent = t.failed.poll + (error?.message || error)
    clearInterval(pollTimer.id)
    $('login-retry').hidden = false
  }
}

async function startLogin() {
  $('login-retry').hidden = true
  $('login-dialog').classList.add('open')
  $('login-status').textContent = t.loginGenerating
  try {
    drawQr((await apiPost('/api/login', {})).url)
    clearInterval(pollTimer.id)
    pollTimer.id = setInterval(pollLogin, 2000)
    await pollLogin()
  } catch (error) {
    $('login-status').textContent = t.failed.generate + (error?.message || error)
    $('login-retry').hidden = false
  }
}

function closeLoginDialog() {
  clearInterval(pollTimer.id)
  $('login-dialog').classList.remove('open')
}

async function playTrack(track) {
  try {
    const songId = (await apiPost('/api/import', { songs: [track] })).songIds?.[0]
    if (!songId) throw new Error('no song id')
    const player = SongloftPlugin.player
    if (player?.setQueue && SongloftPlugin.host?.isAvailable?.())
      await player.setQueue([songId], { startIndex: 0 })
    else showFeedback(t.imported + track.title)
  } catch (error) {
    showFeedback(t.failed.play + (error?.message || error))
  }
}

function playerAvailable() {
  const { host, player } = SongloftPlugin
  return host?.isAvailable?.() && player?.setQueue && player?.addToQueue ? player : null
}

function renderRadioList() {
  $('radio-list').replaceChildren(
    ...radioState.tracks.map((track, index) =>
      trackRow(track, async () => {
        const player = playerAvailable()
        if (!player?.setQueue) return
        try {
          await player.setQueue(Array.from(radioState.ids), { startIndex: index })
        } catch (error) {
          showFeedback(t.failed.play + (error?.message || error))
        }
      }),
    ),
  )
  $('radio-empty').hidden = radioState.tracks.length > 0
}

async function openRadio() {
  if (radioState.tracks.length || radioState.starting) return
  const player = playerAvailable()
  if (!player) return
  radioState.starting = true
  try {
    const result = await apiPost('/api/radio/start', {})
    if (!result.songIds?.length) throw new Error('empty radio')
    radioState.tracks = result.songs || []
    radioState.ids = new Set(result.songIds)
    renderRadioList()
    await player.setPlayMode('order')
    await player.setQueue(result.songIds, { startIndex: 0 })
    player.onStateChange(watchRadioQueue)
    showFeedback(t.radioStarted)
    while (radioState.tracks.length < 15) {
      const more = await apiPost('/api/radio/next', {})
      let added = 0
      for (const track of more.songs || []) {
        if (radioState.tracks.some((existing) => existing.id === track.id)) continue
        radioState.tracks.push(track)
        added++
      }
      if (!added) break
      for (const id of more.songIds || []) radioState.ids.add(id)
      renderRadioList()
      await player.addToQueue(more.songIds)
    }
  } catch (error) {
    showFeedback(t.failed.radio + (error?.message || error))
  }
  radioState.starting = false
}

async function watchRadioQueue(state) {
  if (state) radioState.pending = state
  if (radioState.starting || radioState.extending || !radioState.ids.size) return
  const latest = radioState.pending
  radioState.pending = undefined
  if (!latest?.queue || latest.current_index < 0) return
  if (latest.queue.length - latest.current_index > Math.ceil(latest.queue.length / 4)) return
  if (!radioState.ids.has(latest.queue[latest.current_index]?.id)) return
  radioState.extending = true
  try {
    const result = await apiPost('/api/radio/next', {})
    if (result.songIds?.length) {
      for (const track of result.songs || []) {
        if (!radioState.tracks.some((existing) => existing.id === track.id))
          radioState.tracks.push(track)
      }
      for (const id of result.songIds) radioState.ids.add(id)
      renderRadioList()
      await playerAvailable()?.addToQueue(result.songIds)
    }
  } catch {}
  radioState.extending = false
  await watchRadioQueue()
}

async function downloadTrack(track, level) {
  try {
    const stream = await apiGet('/api/url?id=' + track.id + '&level=' + encodeURIComponent(level))
    let ext = stream.type || 'mp3'
    let buffer
    try {
      const response = await fetch(stream.url)
      if (!response.ok) throw new Error('HTTP ' + response.status)
      buffer = await response.arrayBuffer()
    } catch {
      window.open(stream.url, '_blank')
      return
    }
    let blob
    if (new TextDecoder().decode(new Uint8Array(buffer, 0, 8)) === NCM.MAGIC) {
      const result = NCM.decrypt(buffer)
      ext = result.format
      blob = new Blob([result.data])
    } else blob = new Blob([buffer])
    const filename = track.title.replace(/[\\/:*?"<>|]/g, '_') + '.' + ext
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
    showFeedback(
      t.downloadStarted +
        filename +
        (blob.size ? '（' + (blob.size / 1048576).toFixed(1) + t.mbUnit : ''),
    )
  } catch (error) {
    showFeedback(t.failed.download + (error?.message || error))
  }
}

function iconButton(icon, label, handler) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'btn-icon'
  button.title = label
  const glyph = document.createElement('span')
  glyph.className = 'material-symbols-outlined'
  glyph.textContent = icon
  button.append(glyph)
  button.onclick = handler
  return button
}

function trackRow(track, onPlay) {
  const item = document.createElement('li')
  item.className = 'song-item'
  const cover = document.createElement('img')
  cover.alt = ''
  cover.loading = 'lazy'
  cover.className = 'song-cover'
  cover.src = track.cover || 'static/icon.svg'
  const content = document.createElement('div')
  content.className = 'song-content'
  const title = document.createElement('p')
  title.className = 'song-title'
  title.textContent = track.title
  if (track.vip) title.insertAdjacentText('beforeend', ' · VIP')
  const sub = document.createElement('p')
  sub.className = 'song-sub'
  const duration = Number(track.duration)
  sub.textContent = [
    track.artist,
    track.album,
    duration > 0
      ? Math.floor(duration / 60) + ':' + String(Math.round(duration % 60)).padStart(2, '0')
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
  content.append(title, sub)
  const actions = document.createElement('div')
  actions.className = 'song-actions'
  actions.append(
    iconButton('play_arrow', t.play, onPlay || (() => playTrack(track))),
    iconButton('download', t.download, async () => {
      downloadState.track = track
      $('download-title').textContent = track.title
      try {
        const levels = (await apiGet('/api/levels?id=' + track.id)).levels || []
        downloadState.level = levels.some((entry) => entry.level === settings.downloadLevel)
          ? settings.downloadLevel
          : levels[0]?.level || ''
        const list = $('download-levels')
        list.replaceChildren()
        for (const entry of levels) {
          const row = document.createElement('button')
          row.type = 'button'
          row.className = 'level-item' + (entry.level === downloadState.level ? ' selected' : '')
          const label = document.createElement('span')
          label.textContent = LEVELS[entry.level] || entry.level
          row.appendChild(label)
          if (entry.size > 0) {
            const size = document.createElement('span')
            size.className = 'level-size'
            size.textContent = (entry.size / 1048576).toFixed(1) + ' MB'
            row.appendChild(size)
          }
          const check = document.createElement('span')
          check.className = 'material-symbols-outlined'
          check.textContent = 'check'
          row.appendChild(check)
          row.onclick = () => {
            downloadState.level = entry.level
            for (const other of list.children) other.classList.toggle('selected', other === row)
          }
          list.appendChild(row)
        }
        $('download-dialog').classList.add('open')
      } catch (error) {
        showFeedback(t.failed.download + (error?.message || error))
      }
    }),
  )
  item.append(cover, content, actions)
  return item
}

function renderSearchList() {
  const tracks = searchState.tracks.slice()
  if (searchState.sort === 'pop') tracks.sort((a, b) => b.pop - a.pop)
  else if (searchState.sort === 'date') tracks.sort((a, b) => b.publishTime - a.publishTime)
  $('search-list').replaceChildren(...tracks.map(trackRow))
  $('search-empty').hidden = searchState.tracks.length > 0
  $('search-more').hidden = searchState.tracks.length >= searchState.songCount
}

async function fetchSearchPage() {
  const result = await apiGet(
    '/api/search?keyword=' +
      encodeURIComponent(searchState.keyword) +
      '&offset=' +
      searchState.offset,
  )
  searchState.tracks.push(...(result.songs || []))
  searchState.songCount = result.songCount || 0
  $('search-count').hidden = false
  $('search-count').textContent = searchState.songCount
  $('search-results').hidden = false
  $('search-sort').hidden = false
  renderSearchList()
}

function saveHistory() {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(historyState.items))
  } catch {}
}

function addHistory(keyword) {
  historyState.items = [keyword, ...historyState.items.filter((item) => item !== keyword)].slice(
    0,
    HISTORY_MAX,
  )
  saveHistory()
  renderHistory()
}

function renderHistory() {
  const box = $('search-history')
  box.replaceChildren()
  for (const keyword of historyState.items) {
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.className = 'history-chip'
    const text = document.createElement('span')
    text.textContent = keyword
    const remove = document.createElement('span')
    remove.className = 'material-symbols-outlined'
    remove.textContent = 'close'
    remove.onclick = (event) => {
      event.stopPropagation()
      historyState.items = historyState.items.filter((item) => item !== keyword)
      saveHistory()
      renderHistory()
    }
    chip.append(text, remove)
    chip.onclick = () => {
      $('search-input').value = keyword
      searchKeyword(keyword)
    }
    box.appendChild(chip)
  }
  if (historyState.items.length) {
    const clear = document.createElement('button')
    clear.type = 'button'
    clear.className = 'history-clear'
    const icon = document.createElement('span')
    icon.className = 'material-symbols-outlined'
    icon.textContent = 'delete_sweep'
    const label = document.createElement('span')
    label.textContent = t.clearHistory
    clear.append(icon, label)
    clear.onclick = () => {
      historyState.items = []
      saveHistory()
      renderHistory()
    }
    box.appendChild(clear)
  }
  box.hidden = historyState.items.length === 0
}

async function searchKeyword(keyword) {
  searchState.keyword = keyword
  searchState.offset = 0
  searchState.tracks = []
  try {
    await fetchSearchPage()
    addHistory(keyword)
  } catch (error) {
    showFeedback(t.failed.search + (error?.message || error))
  }
}

function runSearch(event) {
  event.preventDefault()
  const keyword = $('search-input').value.trim()
  if (keyword) searchKeyword(keyword)
}

async function loadMoreSearch() {
  searchState.offset += 30
  try {
    await fetchSearchPage()
  } catch (error) {
    searchState.offset -= 30
    showFeedback(t.failed.search + (error?.message || error))
  }
}

async function setupPlayerButton() {
  try {
    const { host, player } = SongloftPlugin
    if (!host?.isAvailable?.() || !player?.openPlayer) return
    if (!(await host.getInfo())?.capabilities?.includes('player.openPlayer')) return
    $('open-player').hidden = false
    $('open-player').onclick = () => player.openPlayer()
  } catch {}
}

function init() {
  applyI18n()
  for (const button of document.querySelectorAll('.tab-item')) {
    button.onclick = () => {
      for (const other of document.querySelectorAll('.tab-item')) other.classList.remove('active')
      for (const panel of document.querySelectorAll('.tab-content'))
        panel.classList.remove('active')
      button.classList.add('active')
      $('tab-' + button.dataset.tab).classList.add('active')
      if (button.dataset.tab === 'radio') openRadio()
    }
  }
  setupPlayerButton()
  $('search-form').addEventListener('submit', runSearch)
  renderHistory()
  $('search-more').onclick = loadMoreSearch
  $('login-button').onclick = startLogin
  $('login-retry').onclick = startLogin
  $('login-close').onclick = closeLoginDialog
  $('logout-button').onclick = async () => {
    await apiPost('/api/logout', {})
    await loadStatus()
  }
  $('download-cancel').onclick = () => $('download-dialog').classList.remove('open')
  $('download-confirm').onclick = () => {
    $('download-dialog').classList.remove('open')
    if (downloadState.track) downloadTrack(downloadState.track, downloadState.level)
  }
  loadStatus().catch((error) => showFeedback(t.failed.status + (error?.message || error)))
}

init()
