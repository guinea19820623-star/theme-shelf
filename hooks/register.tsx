import type { EngineInterface, Register } from 'claude-code'

import { CATALOG_URL, SITE, cut, nameOf, parseCatalog } from './catalog'
import type { Entry, Kind } from './catalog'
import { thumbnail } from './thumb'

// Theme Shelf: keeps one desktop theme on at a time and switches between them in the same session.
//
// Above the prompt, a "Themes" button opens the installed theme plugins; a pick turns every other theme plugin off and
// installs the chosen one again. The app has no /reload-plugins for a session, but it reloads the session's plugins
// some seconds after an install changes, and installing an installed plugin turns it on: so the chosen theme loads
// and draws itself, its settings kept. "Off" turns them all off and installs this plugin again, for the same reload.
// "Browse" opens a pane with the themes of buildwithclaude.com: previews, and an Install that asks first. Its Desktop
// shelf holds the desktop app's themes; its Terminal shelf holds the colors of Claude Code in a terminal, which install
// the same way and are picked there with /theme, so they never join the band's switching.

type Theme = { id: string; label: string; scope: string; enabled: boolean }
type Preview = { kind: 'loading' } | { kind: 'svg'; source: string; isRemote: boolean } | { kind: 'none' }
type Show = {
  themes: Theme[]
  self?: { id: string; scope: string }
  catalog: Entry[]
  catalogNote: string
  // every plugin installed, a terminal theme's too
  plugins: string[]
  // the terminal themes of the catalog installed here: never switched, but Remove lists them
  extras: Theme[]
  // the pane's Buttons are drawn anew, under new keys, each time the person scrolls after a press (see ui.scroll)
  nav?: number
  // a Button of the pane was pressed and may hold the page's focus
  isHeld?: boolean
  // the terminal theme whose Installed was pressed: its card says how to pick it
  hint?: string
  // the pane's Install question: whether the marketplace the theme adds has its name taken here already
  check?: { slug: string; isDone: boolean; clash?: Clash }
  // the pane's shelf: every theme, the desktop app's or the terminal's
  shelf: Kind | 'all'
  // the pane shows only the themes installed here
  onlyInstalled: boolean
  note: string
  busy: boolean
  isOpen: boolean
  page: number
  query: string
  confirm?: string
  // the theme the pane shows alone, from its Install press until Cancel or Back: a press throws the pane
  // somewhere in the desktop app, and a pane of one card has nowhere to throw it
  alone?: string
  previews: Record<string, Preview>
  scene?: { pluginId: string; command: string; args: string; at: number }
  // the band's Remove: the themes picked to remove, and whether it is asking Yes or No
  removing?: { picked: string[]; isAsking: boolean }
  // whether this load of the plugin has read the catalog from the site for the pane
  isFresh?: boolean
}
// A marketplace as `claude plugin marketplace list` names it, and where it comes from.
type Market = { name: string; source: string; isLocal: boolean }
// A marketplace name this computer already gives another source, and the plugins installed from that one.
type Clash = { market: string; holder: string; users: string[] }
type Listed = { id?: string; scope?: string; enabled?: boolean; installPath?: string; readFromFolder?: string }
type Ran = { exitCode: number | null; stdout: string; stderr: string }

const SELF = 'theme-shelf'
const OFFICIAL = 'claude-plugins-official'
const PANE = 'theme-shelf'
const PER_PAGE = 10
const DAY = 24 * 60 * 60 * 1000
// The biggest picture drawn from its own bytes: an Svg holds 131072 characters, base64 is 4 for 3.
const MAX_BYTES = 96000

const brief = (text: string | undefined, room = 300) => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, room)

// The last 200 steps, in this plugin's own store, to read back when something did not switch.
async function log($: EngineInterface, line: string) {
  try {
    const at = new Date(await $.clock.now()).toISOString()
    const old = ((await $.store.get('log')) as string[] | undefined) ?? []
    await $.store.set('log', [...old, `${at} ${line}`].slice(-200))
  } catch {
    // the log never stops what it records
  }
}

// The app's own Claude Code where it says where that is, else the shell's.
async function cli($: EngineInterface, args: string[]): Promise<Ran> {
  const exe = await $.env.get('CLAUDE_CODE_EXECPATH')
  const tries = exe ? [[exe]] : [['claude'], ['cmd.exe', '/d', '/c', 'claude']]
  let last: unknown
  for (const base of tries) {
    try {
      return await $.process.run([...base, ...args], { timeoutMs: 180000 })
    } catch (err) {
      last = err
    }
  }
  return { exitCode: null, stdout: '', stderr: `could not start claude: ${String(last)}` }
}

async function run($: EngineInterface, args: string[]) {
  const r = await cli($, args)
  await log($, `${args.join(' ')}: exit ${r.exitCode} ${brief(r.stdout || r.stderr)}`)
  return r
}

async function isTheme($: EngineInterface, p: Listed, catalog: readonly Entry[]) {
  if (catalog.some(e => e.pluginId === p.id)) {
    return true
  }
  const dir = p.readFromFolder ?? p.installPath
  if (dir) {
    try {
      const hooks = JSON.parse(await $.fs.read(`${dir}/hooks/hooks.json`)) as { modules?: string[] }
      for (const m of hooks.modules ?? []) {
        const source = await $.fs.read(`${dir}/hooks/${m.replace(/^\.\//, '')}`)
        if (/\$\.theme\.set\(/.test(source)) {
          return true
        }
      }
      return false
    } catch {
      // no hooks.json where it usually is: judge by the name
    }
  }
  return /-theme$|backdrop|scene/i.test((p.id ?? '').split('@')[0]!)
}

async function scan($: EngineInterface, st: Show) {
  const r = await cli($, ['plugin', 'list', '--json'])
  const at = r.stdout.indexOf('[')
  if (r.exitCode !== 0 || at < 0) {
    st.note = `Could not list plugins: ${brief(r.stderr || r.stdout, 120)}`
    await log($, `list failed: exit ${r.exitCode} ${brief(r.stderr || r.stdout)}`)
    $.ui.invalidate('ui.render')
    return
  }
  const found: Theme[] = []
  const extras: Theme[] = []
  const all: string[] = []
  // a terminal theme is a plugin as well, but not one the band switches
  const desktop = st.catalog.filter(e => e.kind === 'desktop')
  for (const p of JSON.parse(r.stdout.slice(at)) as Listed[]) {
    if (!p.id) {
      continue
    }
    if (p.id.split('@')[0] === SELF) {
      st.self = { id: p.id, scope: p.scope ?? 'user' }
      continue
    }
    all.push(p.id)
    if (await isTheme($, p, desktop)) {
      found.push({ id: p.id, label: nameOf(p.id, desktop), scope: p.scope ?? 'user', enabled: p.enabled === true })
    } else if (st.catalog.some(e => e.kind === 'terminal' && e.pluginId === p.id)) {
      const terminal = st.catalog.filter(e => e.kind === 'terminal')
      extras.push({ id: p.id, label: `${nameOf(p.id, terminal)} (terminal)`, scope: p.scope ?? 'user', enabled: p.enabled === true })
    }
  }
  st.themes = found
  st.extras = extras
  st.plugins = all
  await log(
    $,
    `found ${found.length} themes: ${found.map(t => `${t.id}${t.enabled ? ' (on)' : ''}`).join(', ')}${
      extras.length ? `; terminal: ${extras.map(t => t.id).join(', ')}` : ''
    }`,
  )
  $.ui.invalidate('ui.render')
}

// The catalog's themes, without this plugin when the catalog lists it too.
const themesOf = (data: unknown) => parseCatalog(data).filter(e => e.pluginId.split('@')[0] !== SELF)

// The catalog from the store at once, then from the site when the stored copy is older than maxAge or missing:
// a day at a session start, and always when Browse opens, so a theme the site has just added shows up at once.
async function loadCatalog($: EngineInterface, st: Show, maxAge = DAY) {
  const kept = (await $.store.get('catalog').catch(() => undefined)) as { at: number; data: unknown } | undefined
  if (kept) {
    st.catalog = themesOf(kept.data)
  }
  const now = await $.clock.now()
  if (kept && now - kept.at < maxAge && st.catalog.length > 0) {
    return
  }
  try {
    const r = await $.http.fetch(CATALOG_URL, { timeoutMs: 30000 })
    const data = JSON.parse(r.text) as unknown
    const fresh = themesOf(data)
    if (!r.ok || fresh.length === 0) {
      throw new Error(`status ${r.status}, ${fresh.length} themes`)
    }
    st.catalog = fresh
    st.catalogNote = ''
    await $.store.set('catalog', { at: now, data })
  } catch (err) {
    st.catalogNote = st.catalog.length ? '' : 'The theme catalog could not be read; try again later.'
    await log($, `catalog: ${brief(String(err))}`)
  }
  $.ui.invalidate('ui.render')
}

// Turn every theme plugin off but the one named.
async function others($: EngineInterface, st: Show, keep: string | undefined) {
  for (const t of st.themes) {
    if (t.enabled && t.id !== keep) {
      await run($, ['plugin', 'disable', t.id, '--scope', t.scope])
    }
  }
}

function sceneLater(st: Show, pluginId: string, command: string, now: number) {
  const [name = '', ...rest] = command.split(/\s+/)
  st.scene = { pluginId, command: name, args: rest.join(' '), at: now }
}

// Whether the scene's command is listed as one of its own plugin's: no other command is ever run for a scene.
async function isListed($: EngineInterface, scene: NonNullable<Show['scene']>) {
  const owner = scene.pluginId.split('@')[0]
  const listed = await $.command.list().catch(() => [])
  return listed.some(
    c => c.name === scene.command && c.source === 'plugin' && (!c.plugin || c.plugin.split('@')[0] === owner),
  )
}

// A plugin of several scenes registers its command once it loads, and a fresh install of one draws nothing until a
// scene is picked: so the scene waits for the command to be listed, every 2 seconds for 2 minutes at most.
function watchScene($: EngineInterface, st: Show) {
  let tries = 0
  const timer = $.clock.every(2000, () => {
    void (async () => {
      const scene = st.scene
      tries++
      if (!scene || tries > 60) {
        timer.cancel()
        if (scene) {
          st.scene = undefined
          await log($, `scene gave up: /${scene.command} was never listed`)
        }
        return
      }
      if (await isListed($, scene)) {
        timer.cancel()
        await runScene($, st)
      }
    })()
  })
}

async function runScene($: EngineInterface, st: Show) {
  const scene = st.scene
  if (!scene || !(await isListed($, scene))) {
    return
  }
  st.scene = undefined
  try {
    await $.command.run({ command: scene.command, args: scene.args })
    await log($, `scene: /${scene.command} ${scene.args}`)
  } catch (err) {
    await log($, `scene refused: ${brief(String(err))}`)
  }
}

async function switchTo($: EngineInterface, st: Show, picked: Theme | null, scene?: string) {
  if (st.busy) {
    return
  }
  st.busy = true
  st.isOpen = false
  st.note = picked ? `Switching to ${picked.label}...` : 'Turning themes off...'
  $.ui.invalidate('ui.render')
  await log($, `--- switch to ${picked?.id ?? 'none'}${scene ? ` /${scene}` : ''}`)

  // what is on now, not what this session saw last: another session's shelf, or a theme's own command, may have
  // turned a theme on since, and a theme left on draws over the one picked
  await scan($, st)
  const target = picked ? (st.themes.find(t => t.id === picked.id) ?? picked) : null
  const isAlone = target?.enabled === true && st.themes.every(t => t.id === target.id || !t.enabled)
  let ok = true
  if (target && !scene && isAlone) {
    // already the only one on: installing it again changes nothing, so it goes off first for a reload that draws it
    await run($, ['plugin', 'disable', target.id, '--scope', target.scope])
  }
  if (target && scene && isAlone) {
    // the plugin is the one drawing: its own command picks the scene, no reload needed
    sceneLater(st, target.id, scene, await $.clock.now())
    await runScene($, st)
    if (st.scene) {
      // not listed yet: the plugin is still loading
      watchScene($, st)
    }
    st.busy = false
    st.note = ''
    await scan($, st)
    return
  }
  await others($, st, target?.id)
  if (target) {
    ok = (await run($, ['plugin', 'install', target.id, '--scope', target.scope])).exitCode === 0
    if (scene) {
      sceneLater(st, target.id, scene, await $.clock.now())
      watchScene($, st)
    }
  } else {
    await $.theme.clear().catch(() => undefined)
    ok = st.self ? (await run($, ['plugin', 'install', st.self.id, '--scope', st.self.scope])).exitCode === 0 : false
  }

  st.busy = false
  await scan($, st)
  st.note = !ok
    ? 'Saved, but the reload did not start: start a new session to see it.'
    : target
      ? `${target.label} appears in 10 to 30 seconds.`
      : 'Themes are off: the plain look returns in 10 to 30 seconds.'
  $.ui.invalidate('ui.render')
}

// The marketplaces this computer knows, or undefined when the list cannot be read.
async function markets($: EngineInterface): Promise<Market[] | undefined> {
  const r = await cli($, ['plugin', 'marketplace', 'list', '--json'])
  const at = r.stdout.indexOf('[')
  if (r.exitCode !== 0 || at < 0) {
    await log($, `marketplace list failed: exit ${r.exitCode} ${brief(r.stderr || r.stdout)}`)
    return undefined
  }
  try {
    const raw = JSON.parse(r.stdout.slice(at)) as { name?: unknown; source?: unknown; repo?: unknown; url?: unknown; path?: unknown }[]
    return raw.flatMap(m =>
      typeof m.name === 'string'
        ? [
            {
              name: m.name,
              source: [m.repo, m.url, m.path, m.source].find((v): v is string => typeof v === 'string') ?? '',
              isLocal: m.source === 'directory' || m.source === 'file',
            },
          ]
        : [],
    )
  } catch {
    return undefined
  }
}

const marketOf = (id: string) => id.split('@')[1] ?? ''
// "https://github.com/Owner/Repo.git" and "owner/repo" are one source
const sourceKey = (source: string) =>
  source.trim().toLowerCase().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '')

// Two authors may give their marketplaces one name, and a computer holds one marketplace of a name: the second is
// never added, and its plugins never install. The marketplace an entry adds, when another source has its name here.
function clashOf(entry: Entry, known: readonly Market[], plugins: readonly string[]): Clash | undefined {
  const add = entry.steps.find((s): s is Extract<Entry['steps'][number], { kind: 'marketplace' }> => s.kind === 'marketplace')
  const market = marketOf(entry.pluginId)
  const there = known.find(m => m.name === market)
  if (!add || !market || !there || sourceKey(there.source) === sourceKey(add.source)) {
    return undefined
  }
  return { market, holder: there.source, users: plugins.filter(id => marketOf(id) === market) }
}

function clashText(st: Show, entry: Entry, clash: Clash) {
  const taken = `${entry.name} comes from a marketplace named ${clash.market}, a name ${clash.holder} already has here`
  if (clash.users.length === 0) {
    return `${taken}, with nothing installed from it. Replace and install takes that one away first.`
  }
  const names = clash.users.map(id => [...st.themes, ...st.extras].find(t => t.id === id)?.label ?? id.split('@')[0])
  return `${taken}, for ${names.join(', ')}. Remove ${names.length > 1 ? 'them' : 'it'} first to install ${entry.name}.`
}

// The pane's Install question asks this before anything is installed.
async function checkFor($: EngineInterface, st: Show, entry: Entry) {
  await scan($, st)
  const known = await markets($)
  if (st.check?.slug !== entry.slug) {
    return
  }
  st.check = { slug: entry.slug, isDone: true, ...(known ? { clash: clashOf(entry, known, st.plugins) } : {}) }
  $.ui.invalidate('ui.render')
}

// A catalog entry not installed yet: its marketplace added, its plugins installed, the others turned off. A
// marketplace whose name another source has here stops it, unless nothing is installed from that one and the
// question's Replace was pressed: then that one is taken away first.
async function install($: EngineInterface, st: Show, entry: Entry, replace = false) {
  if (st.busy) {
    return
  }
  st.busy = true
  st.confirm = undefined
  st.check = undefined
  st.note = `Installing ${entry.name}...`
  $.ui.invalidate('ui.render')
  await log($, `--- install ${entry.slug} (${entry.pluginId})`)

  await scan($, st)
  const known = await markets($)
  const clash = known ? clashOf(entry, known, st.plugins) : undefined
  if (clash && (clash.users.length > 0 || !replace)) {
    st.busy = false
    st.check = { slug: entry.slug, isDone: true, clash }
    st.confirm = entry.slug
    st.note = ''
    await log($, `clash: ${clash.market} is ${clash.holder}'s, used by ${clash.users.join(', ') || 'nothing'}`)
    $.ui.invalidate('ui.render')
    return
  }
  if (clash) {
    const r = await run($, ['plugin', 'marketplace', 'remove', clash.market])
    if (r.exitCode !== 0) {
      st.busy = false
      st.note = `${entry.name} did not install: the marketplace ${clash.market} could not be taken away.`
      $.ui.invalidate('ui.render')
      return
    }
  }
  if (entry.kind === 'desktop') {
    await others($, st, entry.pluginId)
  }
  let ok = true
  for (const step of entry.steps) {
    if (step.kind === 'marketplace') {
      const r = await run($, ['plugin', 'marketplace', 'add', step.source])
      // a marketplace added before answers with an error that changes nothing
      ok = r.exitCode === 0 || /already/i.test(`${r.stdout} ${r.stderr}`)
    } else if (step.kind === 'install') {
      let r = await run($, ['plugin', 'install', step.id, '--scope', 'user'])
      if (r.exitCode !== 0 && entry.repo && !entry.steps.some(s => s.kind === 'marketplace')) {
        await run($, ['plugin', 'marketplace', 'add', entry.repo])
        r = await run($, ['plugin', 'install', step.id, '--scope', 'user'])
      }
      ok = r.exitCode === 0
    }
    if (!ok) {
      break
    }
  }
  if (ok && entry.kind === 'desktop' && entry.scene) {
    sceneLater(st, entry.pluginId, entry.scene, await $.clock.now())
    watchScene($, st)
  }

  st.busy = false
  await scan($, st)
  st.note = !ok
    ? `${entry.name} did not install.`
    : entry.kind === 'terminal'
      ? `${entry.name} is installed: in a terminal, start claude and pick it with /theme.`
      : `${entry.name} is installed and appears in 10 to 30 seconds.`
  $.ui.invalidate('ui.render')
}

// The band's Remove, after its Yes: each theme picked is uninstalled, its saved data with it.
async function removeThemes($: EngineInterface, st: Show, ids: readonly string[]) {
  if (st.busy) {
    return
  }
  st.busy = true
  st.removing = undefined
  st.isOpen = false
  st.note = 'Removing...'
  $.ui.invalidate('ui.render')
  await log($, `--- remove ${ids.join(', ')}`)

  // what is installed now: a theme already gone is skipped, and only a theme plugin is ever removed
  await scan($, st)
  const gone: string[] = []
  const failed: string[] = []
  let wasOn = false
  const left: string[] = []
  for (const id of ids) {
    const desktop = st.themes.find(x => x.id === id)
    const t = desktop ?? st.extras.find(x => x.id === id)
    if (!t) {
      continue
    }
    wasOn ||= desktop?.enabled === true
    const r = await run($, ['plugin', 'uninstall', t.id, '--scope', t.scope])
    ;(r.exitCode === 0 ? gone : failed).push(t.label)
    if (r.exitCode === 0) {
      left.push(marketOf(t.id))
    }
  }
  if (wasOn && gone.length > 0) {
    await $.theme.clear().catch(() => undefined)
  }

  // a marketplace with nothing installed from it any more goes too, so its name is free for another author's; never
  // Anthropic's own, this plugin's, or a folder on this computer
  await scan($, st)
  const emptied: string[] = []
  const known = left.length ? await markets($) : undefined
  for (const market of new Set(left)) {
    const m = known?.find(x => x.name === market)
    if (!m || m.isLocal || market === OFFICIAL || market === marketOf(st.self?.id ?? '') || st.plugins.some(id => marketOf(id) === market)) {
      continue
    }
    const r = await run($, ['plugin', 'marketplace', 'remove', market])
    if (r.exitCode === 0) {
      emptied.push(market)
    }
  }

  st.busy = false
  const note = failed.length
    ? `Could not remove ${failed.join(', ')}.`
    : gone.length
      ? `Removed ${gone.join(', ')}${emptied.length ? `, and the marketplace${emptied.length > 1 ? 's' : ''} ${emptied.join(', ')} left empty` : ''}.`
      : 'Nothing to remove.'
  st.note = note
  $.ui.invalidate('ui.render')
  $.clock.after(8000, () => {
    if (st.note === note) {
      st.note = ''
      $.ui.invalidate('ui.render')
    }
  })
}

// The picture a catalog entry shows: an SVG as it is, a small picture from its own bytes, a big one by its address.
async function loadPreview($: EngineInterface, st: Show, entry: Entry) {
  if (st.previews[entry.slug] || !entry.preview) {
    return
  }
  st.previews[entry.slug] = { kind: 'loading' }
  const url = entry.preview
  const frame = (href: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180">` +
    `<image href="${href.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" x="0" y="0" width="320" height="180" ` +
    `preserveAspectRatio="xMidYMid slice"/></svg>`
  try {
    if (/\.svg(\?|$)/i.test(url)) {
      const r = await $.http.fetch(url, { timeoutMs: 30000 })
      const at = r.text.indexOf('<svg')
      if (!r.ok || at < 0 || r.text.length - at > 131072) {
        throw new Error(`svg: status ${r.status}, ${r.text.length} characters`)
      }
      st.previews[entry.slug] = { kind: 'svg', source: r.text.slice(at), isRemote: false }
    } else {
      // the picture's own bytes: a small one as it is (a GIF keeps moving), a big one as a thumbnail of it
      let bytes = ''
      try {
        // a GIF's first frame comes first: its first 4 MB are enough, and a fetch reads no more than 4 MiB
        const range = /\.gif/i.test(url) ? { headers: { Range: 'bytes=0-3999999' } } : {}
        const feed = $.http.stream(url, { timeoutMs: 60000, ...range }, { as: 'bytes' })
        for await (const piece of feed) {
          bytes += piece.base64 !== undefined ? atob(piece.base64) : piece.text
        }
      } catch (err) {
        // past the 4 MiB a fetch reads, what came may still hold a first frame
        await log($, `preview bytes ${entry.slug}: ${brief(String(err))}`)
      }
      const type = /\.gif/i.test(url) ? 'image/gif' : /\.jpe?g/i.test(url) ? 'image/jpeg' : 'image/png'
      if (bytes.length > 0 && bytes.length <= MAX_BYTES) {
        st.previews[entry.slug] = { kind: 'svg', source: frame(`data:${type};base64,${btoa(bytes)}`), isRemote: false }
      } else {
        const raw = new Uint8Array(bytes.length)
        for (let i = 0; i < bytes.length; i++) {
          raw[i] = bytes.charCodeAt(i)
        }
        const small = raw.length ? thumbnail(raw, MAX_BYTES - 6000) : undefined
        if (!small) {
          throw new Error(`no thumbnail from ${raw.length} bytes`)
        }
        let text = ''
        for (let i = 0; i < small.length; i += 0x8000) {
          text += String.fromCharCode(...small.subarray(i, i + 0x8000))
        }
        st.previews[entry.slug] = { kind: 'svg', source: frame(`data:image/png;base64,${btoa(text)}`), isRemote: false }
      }
    }
  } catch (err) {
    st.previews[entry.slug] = { kind: 'none' }
    await log($, `preview ${entry.slug}: ${brief(String(err))}`)
  }
  $.ui.invalidate('ui.render')
}

function shown(st: Show) {
  const q = st.query.toLowerCase()
  const installed = new Set(st.plugins)
  return st.catalog.filter(
    e =>
      (st.shelf === 'all' || e.kind === st.shelf) &&
      (!st.onlyInstalled || installed.has(e.pluginId)) &&
      (!q || `${e.name} ${e.author} ${e.description}`.toLowerCase().includes(q)),
  )
}

async function openPane($: EngineInterface, st: Show) {
  st.isOpen = false
  $.ui.invalidate('ui.render')
  st.isFresh = true
  await $.ui.open({ id: PANE, title: 'Theme Shelf', focus: true })
  // the stored list draws at once; the site's latest replaces it a moment later
  await loadCatalog($, st, 0)
}

export const register: Register = on => {
  const st: Show = {
    themes: [],
    catalog: [],
    catalogNote: '',
    plugins: [],
    extras: [],
    shelf: 'all',
    onlyInstalled: false,
    note: '',
    busy: false,
    isOpen: false,
    page: 0,
    query: '',
    previews: {},
  }

  on('session.start', async ($, e, next) => {
    await log($, 'session.start')
    void (async () => {
      await loadCatalog($, st)
      await scan($, st)
    })()
    await $.command.register({ name: 'theme-shelf', description: 'Browse desktop and terminal themes, and switch desktop ones' })
    return next(e)
  })

  on('command.run', { command: 'theme-shelf' }, async $ => {
    await openPane($, st)
    return { text: 'Theme Shelf opened.' }
  })

  // a theme drawn after a switch: the wait is over, the note goes, and a scene asked for is picked now
  on('theme.set', async ($, e, next) => {
    const result = await next(e)
    if (!st.busy && st.note) {
      st.note = ''
      void scan($, st)
    }
    if (st.scene && !st.busy) {
      const due = st.scene.at + 120000 > (await $.clock.now())
      if (due) {
        $.clock.after(1500, () => void runScene($, st))
      } else {
        st.scene = undefined
      }
    }
    return result
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (e.surface !== 'desktop' || e.props.hasSurvey) {
      return next(e)
    }
    const { Box, Button, Link, Text } = $.ui.resolve(e)
    const current = st.themes.find(t => t.enabled)
    const removing = st.removing

    return (
      <Box flexDirection="column" width="100%" gap="sm">
        <Box flexDirection="row" width="100%" alignItems="center" justifyContent="space-between">
          <Box flexDirection="row" alignItems="center" gap="md">
            <Button
              key="shelf"
              label={`Themes ${st.isOpen ? '▴' : '▾'}`}
              onPress={() => {
                st.isOpen = !st.isOpen
                st.removing = undefined
                $.ui.invalidate('ui.render')
              }}
            />
            <Text dimColor>{st.note || (current ? current.label : 'No theme')}</Text>
          </Box>
          <Box flexDirection="row" alignItems="center" gap="md">
            <Button key="browse" label="Browse" onPress={() => void openPane($, st)} />
            <Link key="marketplace" href={SITE} label="Marketplace ↗" />
          </Box>
        </Box>
        {st.isOpen ? removing ? removeRows() : (
          <Box flexDirection="row" flexWrap="wrap" gap="md">
            {st.themes.map(t => (
              <Button
                key={`switch-${t.id}`}
                label={t.enabled ? `● ${t.label}` : t.label}
                onPress={() => void switchTo($, st, t)}
              />
            ))}
            <Button key="switch-off" label="Off" onPress={() => void switchTo($, st, null)} />
            {st.themes.length + st.extras.length > 0 ? (
              <Button
                key="remove"
                label="Remove"
                dimColor
                onPress={() => {
                  st.removing = { picked: [], isAsking: false }
                  $.ui.invalidate('ui.render')
                }}
              />
            ) : null}
          </Box>
        ) : null}
      </Box>
    )

    // Remove: a check box on each theme, then a question that names them, and only Yes uninstalls
    function removeRows() {
      const removable = [...st.themes, ...st.extras]
      const picked = removable.filter(t => removing!.picked.includes(t.id))
      const cancel = () => {
        st.removing = undefined
        $.ui.invalidate('ui.render')
      }
      if (removing!.isAsking && picked.length > 0) {
        return (
          <Box flexDirection="column" gap="sm">
            <Text>
              {`Remove ${picked.map(t => t.label).join(', ')}? Each is uninstalled with its saved settings, and can be installed again later. A marketplace left with nothing in it goes too.`}
            </Text>
            <Box flexDirection="row" gap="md">
              <Button
                key="remove-yes"
                label="Yes"
                variant="primary"
                onPress={() => void removeThemes($, st, picked.map(t => t.id))}
              />
              <Button key="remove-no" label="No" onPress={cancel} />
            </Box>
          </Box>
        )
      }
      return (
        <Box flexDirection="column" gap="sm">
          <Text dimColor>Pick the themes to remove.</Text>
          <Box flexDirection="row" flexWrap="wrap" gap="md">
            {removable.map(t => {
              const isPicked = removing!.picked.includes(t.id)
              return (
                <Button
                  key={`pick-${t.id}`}
                  label={`${isPicked ? '☑' : '☐'} ${t.label}`}
                  onPress={() => {
                    const now = st.removing
                    if (now) {
                      now.picked = isPicked ? now.picked.filter(id => id !== t.id) : [...now.picked, t.id]
                      $.ui.invalidate('ui.render')
                    }
                  }}
                />
              )
            })}
          </Box>
          <Box flexDirection="row" gap="md">
            {picked.length > 0 ? (
              <Button
                key="remove-next"
                label={`Remove (${picked.length})`}
                variant="primary"
                onPress={() => {
                  if (st.removing) {
                    st.removing.isAsking = true
                    $.ui.invalidate('ui.render')
                  }
                }}
              />
            ) : null}
            <Button key="remove-cancel" label="Cancel" onPress={cancel} />
          </Box>
        </Box>
      )
    }
  })

  // On the desktop app the Button pressed keeps the page's focus, and the pane, redrawn as the person scrolls,
  // pulls back to it until a click elsewhere takes the focus away (12/09: a click on the scroll bar frees it). So
  // the first scroll after a press draws the pane's Buttons anew under new keys: the one pressed is gone, and the
  // focus with it, as that click would do.
  on('ui.press', { requestId: PANE } as any, ($: EngineInterface, e: any, next: any) => {
    st.isHeld = true
    return next(e)
  })
  on('ui.scroll', { requestId: PANE } as any, ($: EngineInterface, e: any, next: any) => {
    if (e.origin?.kind === 'person' && st.isHeld) {
      st.isHeld = false
      st.nav = (st.nav ?? 0) + 1
      $.ui.invalidate('ui.render')
    }
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, ($, e) => {
    if (e.surface !== 'desktop') {
      const { Text } = $.ui.resolve(e)
      return <Text dimColor>Theme Shelf draws its themes in the desktop app.</Text>
    }
    const { Box, Button, Input, Link, Svg, Text } = $.ui.resolve(e)
    // a Button's key, new after each scroll that follows a press (see ui.scroll)
    const k = (key: string) => (st.nav ? `${key}~${st.nav}` : key)
    if (!st.isFresh) {
      // a pane left open across a reload: it reads the site's latest once too, as a Browse press does
      st.isFresh = true
      void loadCatalog($, st, 0)
    }
    const list = shown(st)
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE))
    st.page = Math.min(st.page, pages - 1)
    const single = st.alone ? st.catalog.filter(e => e.slug === st.alone) : []
    if (st.alone && single.length === 0) {
      st.alone = undefined
    }
    const page = st.alone ? single : list.slice(st.page * PER_PAGE, st.page * PER_PAGE + PER_PAGE)
    for (const entry of page) {
      void loadPreview($, st, entry)
    }
    const installed = new Map(st.themes.map(t => [t.id, t]))
    const go = (to: number) => {
      st.page = to
      $.ui.invalidate('ui.render')
    }

    const actions = (entry: Entry) => {
      const theme = installed.get(entry.pluginId)
      const isTerminal = entry.kind === 'terminal'
      if (isTerminal && !entry.pluginId) {
        return <Text dimColor>Installed by hand: its repo shows how.</Text>
      }
      if (st.confirm === entry.slug) {
        const check = st.check?.slug === entry.slug ? st.check : undefined
        const clash = check?.clash
        return (
          <Box flexDirection="column" gap="xs">
            <Text>
              {`This installs ${entry.isOfficial ? "Anthropic's" : `${entry.author}'s`} code from ${
                entry.repo ? `github.com/${entry.repo}` : entry.pluginId
              }${isTerminal ? ': colors for Claude Code in a terminal, picked there with /theme.' : ' and turns it on.'}`}
            </Text>
            {check && !check.isDone ? <Text dimColor>Checking its marketplace name...</Text> : null}
            {clash ? <Text wrap="wrap">{clashText(st, entry, clash)}</Text> : null}
            <Box flexDirection="row" gap="sm">
              {!clash ? (
                <Button key={k(`yes-${entry.slug}`)} label="Install now" onPress={() => void install($, st, entry)} />
              ) : clash.users.length === 0 ? (
                <Button key={k(`replace-${entry.slug}`)} label="Replace and install" onPress={() => void install($, st, entry, true)} />
              ) : null}
              <Button
                key={k(`no-${entry.slug}`)}
                label="Cancel"
                onPress={() => {
                  st.alone = undefined
                  st.confirm = undefined
                  st.check = undefined
                  $.ui.invalidate('ui.render')
                }}
              />
            </Box>
          </Box>
        )
      }
      if (isTerminal && st.plugins.includes(entry.pluginId)) {
        // nothing to switch here: it is picked in a terminal, and a press says how
        return (
          <Button
            key={k(`installed-${entry.slug}`)}
            label="Installed"
            onPress={() => {
              st.hint = st.hint === entry.slug ? undefined : entry.slug
              $.ui.invalidate('ui.render')
            }}
          />
        )
      }
      if (theme) {
        const isOn = theme.enabled && !entry.scene
        return (
          <Button
            key={k(`use-${entry.slug}`)}
            label={isOn ? '● In use' : 'Use'}
            onPress={() => void switchTo($, st, theme, entry.scene)}
          />
        )
      }
      return (
        <Button
          key={k(`install-${entry.slug}`)}
          label="Install"
          onPress={() => {
            st.alone = entry.slug
            st.confirm = entry.slug
            st.check = { slug: entry.slug, isDone: false }
            $.ui.invalidate('ui.render')
            void checkFor($, st, entry)
          }}
        />
      )
    }

    const picture = (entry: Entry) => {
      const p = st.previews[entry.slug]
      if (!p || p.kind === 'loading') {
        return <Text dimColor>Loading the preview...</Text>
      }
      if (p.kind === 'none') {
        return <Text dimColor>No preview.</Text>
      }
      return p.isRemote ? (
        <Svg key={`pic-${entry.slug}`} source={p.source} alt={`${entry.name} preview`} width={320} height={180} isInteractive />
      ) : (
        <Svg key={`pic-${entry.slug}`} source={p.source} alt={`${entry.name} preview`} width={320} height={180} />
      )
    }

    const count = (shelf: Kind | 'all') => st.catalog.filter(e => shelf === 'all' || e.kind === shelf).length
    const tab = (shelf: Kind | 'all', name: string) => (
      <Button
        key={k(`shelf-${shelf}`)}
        label={`${st.shelf === shelf ? '● ' : ''}${name} (${count(shelf)})`}
        onPress={() => {
          st.shelf = shelf
          st.page = 0
          st.confirm = undefined
          $.ui.invalidate('ui.render')
        }}
      />
    )

    return (
      <Box flexDirection="column" gap="md" padding="sm">
        {st.alone ? (
          <Box flexDirection="row" alignItems="center" gap="sm">
            <Button
              key={k('back')}
              label="‹ Back"
              onPress={() => {
                st.alone = undefined
                st.confirm = undefined
                st.check = undefined
                $.ui.invalidate('ui.render')
              }}
            />
          </Box>
        ) : (
        <Box flexDirection="row" alignItems="center" gap="sm" flexWrap="wrap">
          {tab('all', 'All')}
          {tab('desktop', 'Desktop')}
          {tab('terminal', 'Terminal')}
          <Text dimColor>|</Text>
          <Button
            key={k("filter-installed")}
            label={st.onlyInstalled ? '● Installed' : 'Installed'}
            onPress={() => {
              st.onlyInstalled = !st.onlyInstalled
              st.page = 0
              $.ui.invalidate('ui.render')
            }}
          />
          <Input
            key="search"
            placeholder="Search themes"
            value={st.query}
            submitLabel="Search"
            onSubmit={value => {
              st.query = value.trim()
              st.page = 0
              $.ui.invalidate('ui.render')
            }}
          />
        </Box>
        )}
        {st.shelf === 'terminal' && !st.alone ? (
          <Text dimColor wrap="wrap">
            Terminal themes color Claude Code in a terminal, not this app: install one here, then start claude in a
            terminal and pick it with /theme.
          </Text>
        ) : null}
        {st.note ? <Text dimColor>{st.note}</Text> : null}
        {st.catalogNote ? <Text dimColor>{st.catalogNote}</Text> : null}
        {page.map(entry => (
          <Box key={`card-${entry.slug}`} flexDirection="column" gap="xs" borderStyle="round" padding="sm">
            <Box flexDirection="row" justifyContent="space-between" gap="sm">
              <Text weight="semibold">{entry.name}</Text>
              <Text dimColor>{`${entry.isOfficial ? 'Anthropic' : entry.author}${
                entry.appearance && entry.appearance !== 'both' ? ` · ${entry.appearance}` : ''
              }${entry.kind === 'terminal' ? ' · terminal' : ''}`}</Text>
            </Box>
            {picture(entry)}
            <Text dimColor wrap="wrap" maxLines={3}>
              {cut(entry.description, 240)}
            </Text>
            <Box flexDirection="row" alignItems="center" gap="md" flexWrap="wrap">
              {actions(entry)}
              {entry.preview ? <Link key={`see-${entry.slug}`} href={entry.preview} label="Preview ↗" /> : null}
              {entry.repo ? <Link key={`repo-${entry.slug}`} href={`https://github.com/${entry.repo}`} label="Repo ↗" /> : null}
            </Box>
            {st.hint === entry.slug ? (
              <Text dimColor wrap="wrap">Start claude in a terminal and pick it with /theme.</Text>
            ) : null}
          </Box>
        ))}
        {list.length === 0 && !st.catalogNote ? <Text dimColor>No theme matches.</Text> : null}
        {st.alone ? null : (
        <Box flexDirection="row" alignItems="center" gap="md">
          <Button key={k("prev")} label="‹ Prev" onPress={() => go(Math.max(0, st.page - 1))} />
          <Text dimColor>{`Page ${st.page + 1} of ${pages}`}</Text>
          <Button key={k("next")} label="Next ›" onPress={() => go(Math.min(pages - 1, st.page + 1))} />
        </Box>
        )}
      </Box>
    )
  })
}

