// The theme catalog of buildwithclaude.com: what its themes page lists, read from the site's own data file, and how
// each entry installs, turned from the slash commands it shows into steps for `claude plugin`.

export const CATALOG_URL = 'https://raw.githubusercontent.com/davepoon/buildwithclaude/main/web-ui/lib/themes.json'
export const SITE = 'https://buildwithclaude.com'

// One install step: a marketplace to add, a plugin to install, or a command of the theme's own to run once it is on.
export type Step = { kind: 'marketplace'; source: string } | { kind: 'install'; id: string } | { kind: 'command'; command: string }

// desktop: a theme for the desktop app, drawn by the plugin; terminal: colors for Claude Code in a terminal, picked
// there with /theme
export type Kind = 'desktop' | 'terminal'

export type Entry = {
  kind: Kind
  slug: string
  name: string
  author: string
  repo: string
  description: string
  appearance: string
  isOfficial: boolean
  preview: string
  // the plugin this entry is: the last one its steps install; empty for a terminal theme installed by hand
  pluginId: string
  steps: Step[]
  // the command that picks this entry's scene in a plugin of several, without the slash
  scene?: string
}

type Raw = {
  slug?: unknown
  name?: unknown
  author?: unknown
  repo?: unknown
  kind?: unknown
  appearance?: unknown
  official?: unknown
  description?: unknown
  preview?: unknown
  install?: unknown
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

// What a step may hold: the catalog is other people's text, and its words become arguments of `claude plugin` and
// of a slash command, so only the characters a marketplace source, a plugin id or a scene name is written in.
const SOURCE = /^[\w.~:/@#+-]+$/
const PLUGIN = /^[\w.-]+(@[\w.-]+)?$/
const COMMAND = /^[\w-]{1,64}$/
const ARGS = /^[\w.:/-]+$/

// The steps an entry's slash commands stand for, or undefined when one of them holds a character no step needs.
export function stepsOf(install: readonly string[]): Step[] | undefined {
  const steps: Step[] = []
  for (const line of install) {
    const words = line.trim().replace(/^\//, '').split(/\s+/)
    if (words[0] === 'plugin' && words[1] === 'marketplace' && words[2] === 'add' && words[3]) {
      if (!SOURCE.test(words[3])) {
        return undefined
      }
      steps.push({ kind: 'marketplace', source: words[3] })
    } else if (words[0] === 'plugin' && words[1] === 'install' && words[2]) {
      if (!PLUGIN.test(words[2])) {
        return undefined
      }
      steps.push({ kind: 'install', id: words[2] })
    } else if (words[0] && words[0] !== 'plugin') {
      if (!COMMAND.test(words[0]) || !words.slice(1).every(w => ARGS.test(w))) {
        return undefined
      }
      steps.push({ kind: 'command', command: words.join(' ') })
    }
  }
  return steps
}

// The desktop and terminal themes of the catalog, in its order. A desktop theme that installs no plugin, or not
// safely, is left out; a terminal theme like that stays, to be installed by hand from its own page (some copy a file
// into ~/.claude/themes, some show how in their repository).
export function parseCatalog(data: unknown): Entry[] {
  const list = Array.isArray(data) ? (data as Raw[]) : []
  const out: Entry[] = []
  for (const raw of list) {
    const kind = str(raw.kind)
    if (kind !== 'desktop' && kind !== 'terminal') {
      continue
    }
    const install = Array.isArray(raw.install) ? raw.install.filter((l): l is string => typeof l === 'string') : []
    let steps = stepsOf(install)
    let installs = (steps ?? []).filter((s): s is Extract<Step, { kind: 'install' }> => s.kind === 'install')
    if (kind === 'terminal' && (!steps || installs.length === 0)) {
      steps = []
      installs = []
    } else if (!steps || installs.length === 0) {
      continue
    }
    const last = installs[installs.length - 1]
    if (kind === 'terminal' && !last && !str(raw.repo)) {
      continue
    }
    const preview = str(raw.preview)
    const repo = str(raw.repo)
    const scene = steps.find((s): s is Extract<Step, { kind: 'command' }> => s.kind === 'command')?.command
    out.push({
      kind,
      slug: str(raw.slug) || last?.id || str(raw.repo),
      name: str(raw.name) || last?.id || str(raw.repo),
      author: str(raw.author),
      // the repository is a marketplace source too, when an install has to add it
      repo: SOURCE.test(repo) ? repo : '',
      description: str(raw.description),
      appearance: str(raw.appearance),
      isOfficial: raw.official === true,
      preview: preview.startsWith('/') ? `${SITE}${preview}` : preview,
      pluginId: last?.id ?? '',
      steps,
      ...(scene ? { scene } : {}),
    })
  }
  return out
}

// "aurora-curtains-theme@aurora-curtains-theme" -> "Aurora Curtains"
export const labelOf = (id: string) =>
  id
    .split('@')[0]!
    .replace(/-theme$/, '')
    .split('-')
    .map(w => (w ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(' ')

// What a theme plugin is called: the catalog's name when one entry is that plugin, else the name from its id.
export function nameOf(id: string, catalog: readonly Entry[]) {
  const entries = catalog.filter(e => e.pluginId === id)
  return entries.length === 1 ? entries[0]!.name : labelOf(id)
}

// Text the catalog wrote, cut for a card.
export const cut = (text: string, room: number) => (text.length > room ? `${text.slice(0, room - 1).trimEnd()}…` : text)
