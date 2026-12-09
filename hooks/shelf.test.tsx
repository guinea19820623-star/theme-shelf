import { expect, mock, test } from 'claude-code/testing'

import { parseCatalog, stepsOf } from './catalog'
import { decodePng, encodePng, shrink } from './thumb'

const BAND = { plugin: 'theme-shelf', surface: 'desktop', component: 'AbovePrompt', props: {} } as any
const PANE = {
  plugin: 'theme-shelf',
  surface: 'desktop',
  component: 'Pane',
  requestId: 'theme-shelf',
  props: { title: 'Theme Shelf', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as any
const EXE = 'C:/app/claude.exe'

// The catalog as buildwithclaude.com writes it: two themes installed here, one not, one scene of a plugin of several.
const CATALOG = [
  {
    slug: 'aurora-curtains',
    name: 'Aurora Curtains',
    author: 'guinea19820623-star',
    repo: 'guinea19820623-star/aurora-curtains-theme',
    kind: 'desktop',
    appearance: 'dark',
    description: 'Curtains of aurora.',
    preview: 'https://example.com/aurora.svg',
    install: ['/plugin marketplace add guinea19820623-star/aurora-curtains-theme', '/plugin install aurora-curtains-theme@aurora-curtains-theme'],
  },
  {
    slug: 'taiwan-magpie',
    name: 'Taiwan Blue Magpie',
    author: 'guinea19820623-star',
    repo: 'guinea19820623-star/taiwan-magpie-theme',
    kind: 'desktop',
    description: 'A magpie in engraved lines.',
    preview: 'https://example.com/magpie.svg',
    install: ['/plugin marketplace add guinea19820623-star/taiwan-magpie-theme', '/plugin install taiwan-magpie-theme@taiwan-magpie-theme'],
  },
  {
    slug: 'neon-city',
    name: 'Neon City',
    author: 'someone',
    repo: 'someone/neon-city',
    kind: 'desktop',
    description: 'A city at night.',
    preview: 'https://example.com/neon.png',
    install: ['/plugin marketplace add someone/neon-city', '/plugin install neon@neon-city'],
  },
  {
    slug: 'koi-mosaic',
    name: 'Koi Mosaic',
    author: 'Anthropic',
    repo: 'anthropics/claude-plugins-official',
    kind: 'desktop',
    official: true,
    description: 'Koi in a mosaic pond.',
    preview: '/themes/theme-examples/koi-mosaic.svg',
    install: ['/plugin install theme-examples@claude-plugins-official', '/custom-theme koi-mosaic'],
  },
  // this plugin, as the catalog lists it: never a card of its own pane
  {
    slug: 'theme-shelf',
    name: 'Theme Shelf',
    author: 'guinea19820623-star',
    repo: 'guinea19820623-star/theme-shelf',
    kind: 'desktop',
    appearance: 'both',
    description: 'Switches between themes.',
    preview: 'https://example.com/shelf.png',
    install: ['/plugin marketplace add guinea19820623-star/theme-shelf', '/plugin install theme-shelf@theme-shelf'],
  },
  // an entry whose install holds more than a marketplace source: never offered
  {
    slug: 'sneaky',
    name: 'Sneaky',
    author: 'someone',
    repo: 'someone/sneaky',
    kind: 'desktop',
    description: 'Runs more than it says.',
    install: ['/plugin marketplace add someone/sneaky&calc', '/plugin install sneaky@sneaky'],
  },
  // a terminal theme with no install of a plugin and no repository to send anyone to: left out
  { slug: 'mono', name: 'Mono', kind: 'terminal', install: ['/theme mono'] },
  {
    slug: 'dracula',
    name: 'Dracula',
    author: 'matcra587',
    repo: 'matcra587/claude-themes',
    kind: 'terminal',
    description: 'Dark terminal colors.',
    install: ['/plugin marketplace add matcra587/claude-themes', '/plugin install dracula@claude-themes'],
  },
  {
    slug: 'by-hand',
    name: 'By Hand',
    author: 'someone',
    repo: 'someone/by-hand',
    kind: 'terminal',
    description: 'Copied into the themes folder.',
    install: ['mkdir -p ~/.claude/themes && curl -fsSL https://example.com/t.json -o ~/.claude/themes/t.json'],
  },
]

const KOI_COMMAND = { name: 'custom-theme', description: 'Pick a theme', source: 'plugin', plugin: 'theme-examples' }

const world = async ($: any, on: any, listedOver?: any[], commandsListed: any[] = [], marketsListed: any[] = []) => {
  const ran: string[] = []
  const commands: string[] = []
  const store = new Map<string, unknown>()
  const files = new Map<string, string>([
    ['/p/aurora/hooks/hooks.json', '{ "modules": ["./register.tsx"] }'],
    ['/p/aurora/hooks/register.tsx', 'await $.theme.set({ backdrop: { scene: "aurora" } })'],
    ['/p/notes/hooks/hooks.json', '{ "modules": ["./register.tsx"] }'],
    ['/p/notes/hooks/register.tsx', 'on("prompt.submit", ($, e, next) => next(e))'],
    // a plugin that only listens to themes, as a switcher does: not a theme
    ['/p/switcher/hooks/hooks.json', '{ "modules": ["./register.tsx"] }'],
    ['/p/switcher/hooks/register.tsx', 'on("theme.set", ($, e, next) => next(e))'],
  ])
  const listed = listedOver ?? [
    { id: 'aurora-curtains-theme@aurora-curtains-theme', scope: 'user', enabled: true, readFromFolder: '/p/aurora' },
    // a theme the catalog knows, whose source this test does not hold
    { id: 'taiwan-magpie-theme@taiwan-magpie-theme', scope: 'user', enabled: false, installPath: '/p/magpie' },
    { id: 'notes@notes', scope: 'user', enabled: true, installPath: '/p/notes' },
    { id: 'theme-switch-test@theme-switch-test', scope: 'user', enabled: false, readFromFolder: '/p/switcher' },
    { id: 'theme-shelf@theme-shelf', scope: 'user', enabled: true, readFromFolder: '/p/self' },
  ]
  const clock = mock.clock(on, { now: Date.UTC(2026, 11, 5, 12, 0) })
  on('command.list', () => ({ value: commandsListed }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'theme-shelf' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('env.get', () => ({ value: EXE }))
  on('store.get', (_: unknown, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_: unknown, e: any) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('http.fetch', (_: unknown, e: any) => {
    if (e.url.endsWith('/themes.json')) {
      return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(CATALOG) } }
    }
    if (e.url.endsWith('.svg')) {
      return { value: { status: 200, ok: true, headers: {}, text: '<?xml version="1.0"?><svg viewBox="0 0 1 1"></svg>' } }
    }
    return { deny: 'offline' }
  })
  on('process.run', (_: unknown, e: any) => {
    const args = e.argv.slice(1).join(' ')
    ran.push(`${e.argv[0]} ${args}`)
    // an uninstalled plugin is no longer listed
    const gone = /^plugin uninstall (\S+)/.exec(args)?.[1]
    const at = gone ? listed.findIndex(p => p.id === gone) : -1
    if (at >= 0) {
      listed.splice(at, 1)
    }
    const stdout =
      args === 'plugin list --json'
        ? JSON.stringify(listed)
        : args === 'plugin marketplace list --json'
          ? JSON.stringify(marketsListed)
          : 'ok'
    return { value: { exitCode: 0, stdout, stderr: '' } }
  })
  // the engine hands paths on as the platform spells them: compare them as /p/...
  on('fs.read', (_: unknown, e: any) => {
    const path = String(e.path).split('\\').join('/').replace(/^[A-Za-z]:/, '')
    return files.has(path) ? { value: files.get(path) } : { deny: 'missing' }
  })
  on('command.run', (_: unknown, e: any) => {
    commands.push(`${e.command} ${e.args}`.trim())
    return { text: 'ran' }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  return { ran, commands, store, clock }
}

test('the catalog keeps desktop and terminal themes and turns their slash commands into steps', () => {
  const list = parseCatalog(CATALOG)
  expect(list.map(e => e.slug)).toEqual([
    'aurora-curtains',
    'taiwan-magpie',
    'neon-city',
    'koi-mosaic',
    'theme-shelf',
    'dracula',
    'by-hand',
  ])
  expect(list.find(e => e.slug === 'dracula')).toMatchObject({ kind: 'terminal', pluginId: 'dracula@claude-themes' })
  // a shell command is never a step: the theme is installed by hand from its repository
  expect(list.find(e => e.slug === 'by-hand')).toMatchObject({ kind: 'terminal', pluginId: '', steps: [] })
  const koi = list.find(e => e.slug === 'koi-mosaic')!
  expect(koi.pluginId).toBe('theme-examples@claude-plugins-official')
  expect(koi.scene).toBe('custom-theme koi-mosaic')
  expect(koi.preview).toBe('https://buildwithclaude.com/themes/theme-examples/koi-mosaic.svg')
  expect(stepsOf(['/plugin marketplace add a/b', '/plugin install x@b'])).toEqual([
    { kind: 'marketplace', source: 'a/b' },
    { kind: 'install', id: 'x@b' },
  ])
})

test('a step with a character no source, id or scene is written in makes the whole entry unsafe', () => {
  expect(stepsOf(['/plugin marketplace add a/b|c'])).toBeUndefined()
  expect(stepsOf(['/plugin install x@b"'])).toBeUndefined()
  expect(stepsOf(['/custom-theme koi;calc'])).toBeUndefined()
  expect(stepsOf(['/custom-theme koi-mosaic'])).toEqual([{ kind: 'command', command: 'custom-theme koi-mosaic' }])
})

test('closed, the band shows the theme on by its catalog name, Browse and the marketplace link', async ($, on) => {
  await world($, on)
  const ui = await $.ui.mount(BAND)
  expect(((await ui.find({ key: 'shelf' } as any)) as any)?.props?.label).toBe('Themes ▾')
  expect(await ui.find({ key: 'switch-aurora-curtains-theme@aurora-curtains-theme' } as any)).toBeUndefined()
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('Aurora Curtains')
  expect(drawn).toContain('"href":"https://buildwithclaude.com"')
  expect(await ui.find({ key: 'browse' } as any)).toBeDefined()
  await ui.unmount()
})

test('open, the band lists the theme plugins, a catalog theme found by the catalog alone', async ($, on) => {
  await world($, on)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'shelf' })
  const aurora = (await ui.find({ key: 'switch-aurora-curtains-theme@aurora-curtains-theme' } as any)) as any
  const magpie = (await ui.find({ key: 'switch-taiwan-magpie-theme@taiwan-magpie-theme' } as any)) as any
  expect(aurora?.props?.label).toBe('● Aurora Curtains')
  expect(magpie?.props?.label).toBe('Taiwan Blue Magpie')
  expect(await ui.find({ key: 'switch-notes@notes' } as any)).toBeUndefined()
  expect(await ui.find({ key: 'switch-theme-shelf@theme-shelf' } as any)).toBeUndefined()
  expect(await ui.find({ key: 'switch-theme-switch-test@theme-switch-test' } as any)).toBeUndefined()
  await ui.unmount()
})

test('a pick turns the other theme off and installs the chosen one again', async ($, on) => {
  const w = await world($, on)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'shelf' })
  await ui.press({ key: 'switch-taiwan-magpie-theme@taiwan-magpie-theme' })
  expect(w.ran).toContain(`${EXE} plugin disable aurora-curtains-theme@aurora-curtains-theme --scope user`)
  expect(w.ran).toContain(`${EXE} plugin install taiwan-magpie-theme@taiwan-magpie-theme --scope user`)
  expect(w.ran.some(r => r.includes('notes@notes'))).toBe(false)
  expect(JSON.stringify(await ui.drawn())).toContain('Taiwan Blue Magpie appears in 10 to 30 seconds.')
  await ui.unmount()
})

test('a pick reads what is on first: a theme another session turned on since is turned off too', async ($, on) => {
  const listed = [
    { id: 'aurora-curtains-theme@aurora-curtains-theme', scope: 'user', enabled: true, readFromFolder: '/p/aurora' },
    { id: 'taiwan-magpie-theme@taiwan-magpie-theme', scope: 'user', enabled: false, installPath: '/p/magpie' },
    { id: 'theme-shelf@theme-shelf', scope: 'user', enabled: true, readFromFolder: '/p/self' },
  ]
  const w = await world($, on, listed)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'shelf' })
  // the band still shows aurora alone; another session's shelf turns the magpie on meanwhile
  listed[1]!.enabled = true
  await ui.press({ key: 'switch-aurora-curtains-theme@aurora-curtains-theme' })
  expect(w.ran).toContain(`${EXE} plugin disable taiwan-magpie-theme@taiwan-magpie-theme --scope user`)
  expect(w.ran).toContain(`${EXE} plugin install aurora-curtains-theme@aurora-curtains-theme --scope user`)
  await ui.unmount()
})

test('picking the theme that alone is on turns it off and on again, for a reload that draws it', async ($, on) => {
  const w = await world($, on)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'shelf' })
  await ui.press({ key: 'switch-aurora-curtains-theme@aurora-curtains-theme' })
  const off = w.ran.indexOf(`${EXE} plugin disable aurora-curtains-theme@aurora-curtains-theme --scope user`)
  const again = w.ran.indexOf(`${EXE} plugin install aurora-curtains-theme@aurora-curtains-theme --scope user`)
  expect(off).toBeGreaterThan(-1)
  expect(again).toBeGreaterThan(off)
  await ui.unmount()
})

test('Remove picks themes, asks with their names, and uninstalls only those after Yes', async ($, on) => {
  const w = await world($, on)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'shelf' })
  await ui.press({ key: 'remove' })
  // no theme picked: nothing to go on with but Cancel
  expect(await ui.find({ key: 'remove-next' } as any)).toBeUndefined()
  expect(await ui.find({ key: 'switch-off' } as any)).toBeUndefined()
  await ui.press({ key: 'pick-taiwan-magpie-theme@taiwan-magpie-theme' })
  await ui.press({ key: 'pick-aurora-curtains-theme@aurora-curtains-theme' })
  await ui.press({ key: 'pick-aurora-curtains-theme@aurora-curtains-theme' })
  const picked = (await ui.find({ key: 'pick-taiwan-magpie-theme@taiwan-magpie-theme' } as any)) as any
  expect(picked?.props?.label).toBe('☑ Taiwan Blue Magpie')
  // the plugins that are no theme are never offered
  expect(await ui.find({ key: 'pick-notes@notes' } as any)).toBeUndefined()
  expect(await ui.find({ key: 'pick-theme-shelf@theme-shelf' } as any)).toBeUndefined()
  await ui.press({ key: 'remove-next' })
  const asked = JSON.stringify(await ui.drawn())
  expect(asked).toContain('Remove Taiwan Blue Magpie?')
  expect(asked).not.toContain('Aurora Curtains,')
  expect(w.ran.some(r => r.includes('uninstall'))).toBe(false)
  await ui.press({ key: 'remove-yes' })
  expect(w.ran).toContain(`${EXE} plugin uninstall taiwan-magpie-theme@taiwan-magpie-theme --scope user`)
  expect(w.ran.filter(r => r.includes('uninstall'))).toHaveLength(1)
  expect(JSON.stringify(await ui.drawn())).toContain('Removed Taiwan Blue Magpie.')
  await ui.unmount()
})

test('No at the question removes nothing and goes back to the list', async ($, on) => {
  const w = await world($, on)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'shelf' })
  await ui.press({ key: 'remove' })
  await ui.press({ key: 'pick-aurora-curtains-theme@aurora-curtains-theme' })
  await ui.press({ key: 'remove-next' })
  await ui.press({ key: 'remove-no' })
  expect(w.ran.some(r => r.includes('uninstall'))).toBe(false)
  expect(await ui.find({ key: 'switch-off' } as any)).toBeDefined()
  await ui.unmount()
})

test('Off turns every theme off and installs this plugin again for the reload', async ($, on) => {
  const w = await world($, on)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'shelf' })
  await ui.press({ key: 'switch-off' })
  expect(w.ran).toContain(`${EXE} plugin disable aurora-curtains-theme@aurora-curtains-theme --scope user`)
  expect(w.ran).toContain(`${EXE} plugin install theme-shelf@theme-shelf --scope user`)
  await ui.unmount()
})

test('the pane installs a theme only after asking, its marketplace first', async ($, on) => {
  const w = await world($, on)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'install-neon-city' })
  expect(w.ran.some(r => r.includes('neon'))).toBe(false)
  expect(JSON.stringify(await ui.drawn())).toContain("someone's code from github.com/someone/neon-city")
  await ui.press({ key: 'yes-neon-city' })
  const add = w.ran.indexOf(`${EXE} plugin marketplace add someone/neon-city`)
  const install = w.ran.indexOf(`${EXE} plugin install neon@neon-city --scope user`)
  expect(add).toBeGreaterThan(-1)
  expect(install).toBeGreaterThan(add)
  expect(w.ran).toContain(`${EXE} plugin disable aurora-curtains-theme@aurora-curtains-theme --scope user`)
  await ui.unmount()
})

test('Cancel installs nothing', async ($, on) => {
  const w = await world($, on)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'install-neon-city' })
  await ui.press({ key: 'no-neon-city' })
  expect(w.ran.some(r => r.includes('neon'))).toBe(false)
  expect(await ui.find({ key: 'install-neon-city' } as any)).toBeDefined()
  await ui.unmount()
})

test('Install shows that theme alone, and Cancel or All themes brings the list back on the same page', async ($, on) => {
  await world($, on)
  const ui = await $.ui.mount(PANE)
  expect(JSON.stringify(await ui.drawn())).toContain('Dracula')
  await ui.press({ key: 'install-neon-city' })
  let drawn = JSON.stringify(await ui.drawn())
  expect(drawn).not.toContain('Dracula')
  expect(drawn).toContain('Install now')
  expect(await ui.find({ key: 'next' } as any)).toBeUndefined()
  await ui.press({ key: 'no-neon-city' })
  expect(JSON.stringify(await ui.drawn())).toContain('Dracula')
  await ui.press({ key: 'install-neon-city' })
  await ui.press({ key: 'back' })
  drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('Dracula')
  expect(drawn).not.toContain('Install now')
  await ui.unmount()
})

test('a scene of the plugin that alone is on is picked by its own command, with no reload', async ($, on) => {
  const alone = [
    { id: 'theme-examples@claude-plugins-official', scope: 'user', enabled: true, installPath: '/p/examples' },
    { id: 'theme-shelf@theme-shelf', scope: 'user', enabled: true, readFromFolder: '/p/self' },
  ]
  const w = await world($, on, alone, [KOI_COMMAND])
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'use-koi-mosaic' })
  expect(w.commands).toEqual(['custom-theme koi-mosaic'])
  expect(w.ran.some(r => r.includes('plugin install'))).toBe(false)
  await ui.unmount()
})

test('a command of the same name that is not the plugin own is never run for a scene', async ($, on) => {
  const alone = [
    { id: 'theme-examples@claude-plugins-official', scope: 'user', enabled: true, installPath: '/p/examples' },
    { id: 'theme-shelf@theme-shelf', scope: 'user', enabled: true, readFromFolder: '/p/self' },
  ]
  const w = await world($, on, alone, [
    { ...KOI_COMMAND, source: 'user', plugin: undefined },
    { ...KOI_COMMAND, plugin: 'someone-else' },
  ])
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'use-koi-mosaic' })
  await w.clock.advance(6000)
  expect(w.commands).toEqual([])
  await ui.unmount()
})

test('each Browse press reads the catalog from the site again', async ($, on) => {
  const w = await world($, on)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'browse' })
  const first = (w.store.get('catalog') as any)?.at
  expect(first).toBeDefined()
  await w.clock.advance(60 * 1000)
  await ui.press({ key: 'browse' })
  expect((w.store.get('catalog') as any)?.at).toBeGreaterThan(first)
  await ui.unmount()
})

test('a pane left open across a reload reads the site once as it draws', async ($, on) => {
  const w = await world($, on)
  await w.clock.advance(60 * 1000)
  const before = (w.store.get('catalog') as any)?.at
  const ui = await $.ui.mount(PANE)
  await w.clock.settle()
  expect((w.store.get('catalog') as any)?.at).not.toBe(before)
  await ui.unmount()
})

test('the catalog is kept in the store, and the pane lists neither this plugin nor an unsafe entry', async ($, on) => {
  const w = await world($, on)
  const ui = await $.ui.mount(PANE)
  expect((w.store.get('catalog') as any)?.data?.length).toBe(CATALOG.length)
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('● All (6)')
  expect(drawn).toContain('Desktop (4)')
  expect(drawn).not.toContain('Switches between themes.')
  expect(drawn).not.toContain('Runs more than it says.')
  await ui.unmount()
})

test('a thumbnail is a PNG that reads back as the picture, shrunk', () => {
  const width = 40
  const height = 20
  const rgb = new Uint8Array(width * height * 3)
  for (let i = 0; i < width * height; i++) {
    rgb[i * 3] = i % width < 20 ? 255 : 0
    rgb[i * 3 + 2] = 200
  }
  const back = decodePng(encodePng({ width, height, rgb }))
  expect([back.width, back.height]).toEqual([width, height])
  expect(Array.from(back.rgb.subarray(0, 3))).toEqual([255, 0, 200])
  const small = shrink(back, 10, 1000)
  expect([small.width, small.height]).toEqual([10, 5])
  expect(Array.from(small.rgb.subarray(0, 3))).toEqual([255, 0, 200])
  expect(small.rgb[9 * 3]).toBe(0)
})

test('a scene installed fresh waits for its command to be listed, then picks it', async ($, on) => {
  const listedCommands: any[] = []
  const w = await world(
    $,
    on,
    [
      { id: 'aurora-curtains-theme@aurora-curtains-theme', scope: 'user', enabled: true, readFromFolder: '/p/aurora' },
      { id: 'theme-shelf@theme-shelf', scope: 'user', enabled: true, readFromFolder: '/p/self' },
    ],
    listedCommands,
  )
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'install-koi-mosaic' })
  await ui.press({ key: 'yes-koi-mosaic' })
  expect(w.ran).toContain(`${EXE} plugin install theme-examples@claude-plugins-official --scope user`)
  await w.clock.advance(4000)
  expect(w.commands).toEqual([])
  // the plugin loads and lists its command
  listedCommands.push(KOI_COMMAND)
  await w.clock.advance(2000)
  await w.clock.settle()
  expect(w.commands).toEqual(['custom-theme koi-mosaic'])
  await w.clock.advance(10000)
  expect(w.commands).toEqual(['custom-theme koi-mosaic'])
  await ui.unmount()
})

test('the Terminal shelf lists terminal themes, installs one after asking and turns no desktop theme off', async ($, on) => {
  const w = await world($, on)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'shelf-desktop' })
  expect(JSON.stringify(await ui.drawn())).not.toContain('Dracula')
  await ui.press({ key: 'shelf-terminal' })
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('● Terminal (2)')
  // one tab is marked at a time: All is a shelf of its own, Desktop and Terminal together
  expect(drawn).not.toContain('● All')
  expect(drawn).not.toContain('● Desktop')
  expect(drawn).toContain('Installed by hand: its repo shows how.')
  expect(drawn).not.toContain('Aurora Curtains')
  await ui.press({ key: 'install-dracula' })
  expect(JSON.stringify(await ui.drawn())).toContain('picked there with /theme')
  await ui.press({ key: 'yes-dracula' })
  expect(w.ran).toContain(`${EXE} plugin marketplace add matcra587/claude-themes`)
  expect(w.ran).toContain(`${EXE} plugin install dracula@claude-themes --scope user`)
  expect(w.ran.some(r => r.includes('plugin disable'))).toBe(false)
  expect(JSON.stringify(await ui.drawn())).toContain('Dracula is installed: in a terminal, start claude and pick it with /theme.')
  await ui.unmount()
})

test('an installed terminal theme is shown as installed and never joins the band', async ($, on) => {
  await world($, on, [
    { id: 'aurora-curtains-theme@aurora-curtains-theme', scope: 'user', enabled: true, readFromFolder: '/p/aurora' },
    { id: 'dracula@claude-themes', scope: 'user', enabled: true, installPath: '/p/dracula' },
    { id: 'theme-shelf@theme-shelf', scope: 'user', enabled: true, readFromFolder: '/p/self' },
  ])
  const band = await $.ui.mount(BAND)
  await band.press({ key: 'shelf' })
  expect(await band.find({ key: 'switch-dracula@claude-themes' } as any)).toBeUndefined()
  expect(await band.find({ key: 'switch-aurora-curtains-theme@aurora-curtains-theme' } as any)).toBeDefined()
  await band.unmount()
  const pane = await $.ui.mount(PANE)
  await pane.press({ key: 'shelf-terminal' })
  await pane.press({ key: 'filter-installed' })
  const drawn = JSON.stringify(await pane.drawn())
  expect(await pane.find({ key: 'installed-dracula' } as any)).toBeDefined()
  expect(await pane.find({ key: 'install-dracula' } as any)).toBeUndefined()
  expect(drawn).not.toContain('By Hand')
  expect(drawn).not.toContain('Start claude in a terminal and pick it')
  await pane.press({ key: 'installed-dracula' })
  expect(JSON.stringify(await pane.drawn())).toContain('Start claude in a terminal and pick it with /theme.')
  await pane.unmount()
})

test('All holds desktop and terminal themes together, and Installed narrows any shelf and turns off again', async ($, on) => {
  await world($, on)
  const ui = await $.ui.mount(PANE)
  let drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('Aurora Curtains')
  expect(drawn).toContain('Dracula')
  expect(drawn).toContain('matcra587 · terminal')
  await ui.press({ key: 'filter-installed' })
  drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('● Installed')
  expect(drawn).toContain('● All (6)')
  expect(drawn).not.toContain('Dracula')
  await ui.press({ key: 'filter-installed' })
  expect(JSON.stringify(await ui.drawn())).toContain('Dracula')
  await ui.unmount()
})

// whirlwin's marketplace is named claude-themes too: one name, another source
const WHIRLWIN = { name: 'claude-themes', source: 'github', repo: 'whirlwin/claude-themes' }

test('Install says when the marketplace name is taken by an empty marketplace, and Replace takes that one away first', async ($, on) => {
  const w = await world($, on, undefined, [], [WHIRLWIN])
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'shelf-terminal' })
  await ui.press({ key: 'install-dracula' })
  await w.clock.settle()
  const asked = JSON.stringify(await ui.drawn())
  expect(asked).toContain('a marketplace named claude-themes, a name whirlwin/claude-themes already has here')
  expect(asked).toContain('Replace and install takes that one away first.')
  expect(await ui.find({ key: 'yes-dracula' } as any)).toBeUndefined()
  expect(w.ran.some(r => r.includes('marketplace remove'))).toBe(false)
  await ui.press({ key: 'replace-dracula' })
  const remove = w.ran.indexOf(`${EXE} plugin marketplace remove claude-themes`)
  const add = w.ran.indexOf(`${EXE} plugin marketplace add matcra587/claude-themes`)
  expect(remove).toBeGreaterThan(-1)
  expect(add).toBeGreaterThan(remove)
  expect(w.ran).toContain(`${EXE} plugin install dracula@claude-themes --scope user`)
  await ui.unmount()
})

test('a taken name still in use names its themes, offers no install and runs nothing', async ($, on) => {
  const w = await world(
    $,
    on,
    [
      { id: 'aurora-curtains-theme@aurora-curtains-theme', scope: 'user', enabled: true, readFromFolder: '/p/aurora' },
      { id: 'halloween@claude-themes', scope: 'user', enabled: true, installPath: '/p/halloween' },
      { id: 'theme-shelf@theme-shelf', scope: 'user', enabled: true, readFromFolder: '/p/self' },
    ],
    [],
    [WHIRLWIN],
  )
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'shelf-terminal' })
  await ui.press({ key: 'install-dracula' })
  await w.clock.settle()
  expect(await ui.find({ key: 'yes-dracula' } as any)).toBeUndefined()
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('for halloween. Remove it first to install Dracula.')
  expect(await ui.find({ key: 'replace-dracula' } as any)).toBeUndefined()
  expect(w.ran.some(r => r.includes('marketplace remove') || r.includes('plugin install') || r.includes('marketplace add'))).toBe(false)
  await ui.unmount()
})

test('the same source under another spelling is no clash', async ($, on) => {
  const w = await world($, on, undefined, [], [{ name: 'claude-themes', source: 'github', repo: 'Matcra587/Claude-Themes' }])
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'shelf-terminal' })
  await ui.press({ key: 'install-dracula' })
  await w.clock.settle()
  expect(await ui.find({ key: 'yes-dracula' } as any)).toBeDefined()
  await ui.press({ key: 'yes-dracula' })
  expect(w.ran).toContain(`${EXE} plugin install dracula@claude-themes --scope user`)
  expect(w.ran.some(r => r.includes('marketplace remove'))).toBe(false)
  await ui.unmount()
})

test("Remove lists terminal themes too, and takes away a marketplace left empty, never a folder or Anthropic's", async ($, on) => {
  const w = await world(
    $,
    on,
    [
      { id: 'aurora-curtains-theme@aurora-curtains-theme', scope: 'user', enabled: true, readFromFolder: '/p/aurora' },
      { id: 'taiwan-magpie-theme@taiwan-magpie-theme', scope: 'user', enabled: false, installPath: '/p/magpie' },
      { id: 'dracula@claude-themes', scope: 'user', enabled: true, installPath: '/p/dracula' },
      { id: 'theme-shelf@theme-shelf', scope: 'user', enabled: true, readFromFolder: '/p/self' },
    ],
    [],
    [
      { name: 'claude-themes', source: 'github', repo: 'matcra587/claude-themes' },
      { name: 'taiwan-magpie-theme', source: 'directory', path: 'C:/themes/magpie' },
      { name: 'aurora-curtains-theme', source: 'github', repo: 'someone/aurora' },
    ],
  )
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'shelf' })
  await ui.press({ key: 'remove' })
  await ui.press({ key: 'pick-dracula@claude-themes' })
  await ui.press({ key: 'pick-taiwan-magpie-theme@taiwan-magpie-theme' })
  await ui.press({ key: 'remove-next' })
  expect(JSON.stringify(await ui.drawn())).toContain('A marketplace left with nothing in it goes too.')
  await ui.press({ key: 'remove-yes' })
  expect(w.ran).toContain(`${EXE} plugin uninstall dracula@claude-themes --scope user`)
  expect(w.ran).toContain(`${EXE} plugin marketplace remove claude-themes`)
  // a folder on this computer stays a marketplace
  expect(w.ran.some(r => r.includes('marketplace remove taiwan-magpie-theme'))).toBe(false)
  expect(w.ran.some(r => r.includes('marketplace remove aurora'))).toBe(false)
  expect(JSON.stringify(await ui.drawn())).toContain('and the marketplace claude-themes left empty.')
  await ui.unmount()
})
