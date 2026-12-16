/**
 * The MCP tools for "Deine Startup-Woche" (served by pages/api/mcp.ts, only to those with writesForOthers in
 * networkTools.ts: admins, the board and teamleads). Saving only makes a draft; publishing is a step of its own and
 * takes the version of the draft the member has seen. Nothing deletes. Without database access: the route passes the
 * store in, so node --test can load this module.
 */
import { ToolError, type McpTool } from './mcp.ts'
import { addDays, berlinDay, editionProblems, sortEvents, whatsappText, type WeekEvent, type WeekText } from './startupWeek.ts'

export interface StoredWeek {
  start: string
  published: WeekEvent[] | null
  draft: { events: WeekEvent[]; version: string } | null
}

export interface StartupWeekStore {
  /** Newest first. */
  weeks(): Promise<StoredWeek[]>
  /** Returns the version of the new draft. */
  saveDraft(start: string, events: WeekEvent[]): Promise<string>
  publish(start: string, version: string): Promise<boolean>
}

const MAX_EVENTS = 20
const MAX_LISTED = 10
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const LIMITS = { title: 120, text: 400, place: 120, note: 80, host: 120, emoji: 16, url: 500 }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isWebLink = (value: string): boolean => {
  if (!URL.canParse(value)) return false
  const { protocol, username, password } = new URL(value)
  return protocol === 'https:' && !username && !password
}

/** The events as they will be stored, or every problem at once, so the model can fix them in one go. */
export function parseWeek(start: unknown, events: unknown): { events: WeekEvent[] } | { problems: string[] } {
  if (typeof start !== 'string') return { problems: ['start fehlt: der Montag der Woche als YYYY-MM-DD.'] }
  if (!Array.isArray(events) || events.length === 0 || events.length > MAX_EVENTS) {
    return { problems: [`events braucht 1 bis ${MAX_EVENTS} Einträge.`] }
  }
  const problems: string[] = []

  const textOf = (source: Record<string, unknown>, key: keyof typeof LIMITS, label: string, required = true): string => {
    const value = source[key]
    const text = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
    if (value !== undefined && typeof value !== 'string') problems.push(`${label}.${key} muss Text sein.`)
    else if (required && !text) problems.push(`${label}.${key} fehlt.`)
    else if (text.length > LIMITS[key]) problems.push(`${label}.${key} ist länger als ${LIMITS[key]} Zeichen.`)
    return text
  }
  const languageOf = (source: unknown, label: string): WeekText => {
    const fields = isObject(source) ? source : {}
    const note = textOf(fields, 'note', label, false)
    return {
      title: textOf(fields, 'title', label),
      text: textOf(fields, 'text', label),
      place: textOf(fields, 'place', label),
      ...(note && { note }),
    }
  }

  const parsed = events.map((item, index): WeekEvent => {
    const label = `events[${index}]`
    const source = isObject(item) ? item : {}
    const time = source.time === undefined || source.time === '' ? undefined : source.time
    if (time !== undefined && !(typeof time === 'string' && TIME.test(time))) problems.push(`${label}.time braucht die Form HH:MM.`)
    const emoji = textOf(source, 'emoji', label, false)
    const url = textOf(source, 'url', label)
    if (url && !isWebLink(url)) problems.push(`${label}.url ist kein https-Link.`)
    return {
      date: typeof source.date === 'string' ? source.date : '',
      ...(time !== undefined && { time: time as string }),
      ...(emoji && { emoji }),
      host: textOf(source, 'host', label),
      url,
      de: languageOf(source.de, `${label}.de`),
      en: languageOf(source.en, `${label}.en`),
    }
  })
  problems.unshift(...editionProblems(start, parsed.map(({ date }) => date)))
  return problems.length ? { problems } : { events: sortEvents(parsed) }
}

const READ = { readOnlyHint: true, openWorldHint: false }
const DRAFT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
// It replaces what the public sees, so assistants should ask first.
const PUBLISH = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }

const text = (description: string, maxLength?: number) => ({ type: 'string', description, ...(maxLength && { maxLength }) })
const object = (properties: Record<string, unknown>, required: string[]) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const START = text('Montag der Woche, YYYY-MM-DD')
const language = (name: string) => ({
  ...object(
    {
      title: text('Name des Events', LIMITS.title),
      text: text('Ein bis zwei kurze Sätze, worum es geht', LIMITS.text),
      place: text('Ort, zum Beispiel "Utopia, Lüneburg" oder "Online"', LIMITS.place),
      note: text('Kurzer Hinweis wie "Kostenlos" oder "5 €, max. 15 Plätze"', LIMITS.note),
    },
    ['title', 'text', 'place'],
  ),
  description: name,
})
const EVENT = object(
  {
    date: text('Tag, YYYY-MM-DD'),
    time: text('Beginn in deutscher Zeit, HH:MM; weglassen, wenn unbekannt'),
    emoji: text('Ein passendes Emoji', LIMITS.emoji),
    host: text('Veranstalter', LIMITS.host),
    url: text('Direkter https-Link zur Anmeldung oder Eventseite', LIMITS.url),
    de: language('Deutsche Fassung, mit Genderstern'),
    en: language('Englische Fassung'),
  },
  ['date', 'host', 'url', 'de', 'en'],
)

export function startupWeekTools(store: StartupWeekStore, now: () => Date = () => new Date()): McpTool[] {
  return [
    {
      name: 'startup_week',
      title: 'Startup-Woche ansehen',
      description:
        'Die Startup-Woche der Website: externe Startup-Events in Lüneburg und Hamburg, eine Ausgabe pro Woche. Ohne start eine Übersicht der letzten Wochen, mit start die Events dieser Woche, veröffentlicht und als Entwurf, samt fertigem WhatsApp-Text.',
      inputSchema: object({ start: START }, []),
      annotations: READ,
      run: async ({ start }) => {
        const weeks = await store.weeks()
        if (start === undefined || start === '') {
          return {
            today: berlinDay(now()),
            weeks: weeks.slice(0, MAX_LISTED).map((week) => ({
              start: week.start,
              published_events: week.published?.length ?? 0,
              draft_events: week.draft?.events.length ?? 0,
            })),
          }
        }
        const week = weeks.find((item) => item.start === start)
        if (!week) throw new ToolError('Für diese Woche gibt es noch nichts. start ist der Montag der Woche.')
        const shown = week.draft?.events ?? week.published ?? []
        return {
          start: week.start,
          published: week.published,
          draft: week.draft?.events ?? null,
          draft_version: week.draft?.version ?? null,
          whatsapp_text: whatsappText({ start: week.start, events: shown }),
        }
      },
    },
    {
      name: 'save_startup_week',
      title: 'Startup-Woche als Entwurf speichern',
      description:
        'Speichert die Events einer Woche als Entwurf; die Website ändert sich noch nicht. Schicke immer alle Events der Woche, der Entwurf wird ganz ersetzt. Für eine Korrektur hole den Stand vorher mit startup_week. Öffne vorher jeden Link und vergleiche Tag, Uhrzeit, Ort und Preis mit der Eventseite; nenne dem Mitglied, was abweicht oder sich nicht prüfen ließ. Erfinde nichts. Schreibe die englische Fassung selbst. Zeige danach den Entwurf und veröffentliche erst auf ausdrücklichen Wunsch.',
      inputSchema: object(
        { start: START, events: { type: 'array', items: EVENT, minItems: 1, maxItems: MAX_EVENTS, description: 'Alle Events der Woche' } },
        ['start', 'events'],
      ),
      annotations: DRAFT,
      run: async ({ start, events }) => {
        const week = parseWeek(start, events)
        if ('problems' in week) throw new ToolError(week.problems.join('\n'))
        const monday = start as string
        if (addDays(monday, 6) < berlinDay(now())) throw new ToolError('Diese Woche ist schon vorbei.')
        const version = await store.saveDraft(monday, week.events)
        return {
          saved: 'draft',
          start: monday,
          draft_version: version,
          events: week.events,
          whatsapp_text: whatsappText({ start: monday, events: week.events }),
        }
      },
    },
    {
      name: 'publish_startup_week',
      title: 'Startup-Woche veröffentlichen',
      description:
        'Stellt den Entwurf einer Woche auf die öffentliche Website (/events und /startup-woche). Nur nutzen, wenn das Mitglied diesen Entwurf gesehen und der Veröffentlichung ausdrücklich zugestimmt hat. Eine Woche erscheint ab dem Sonntag davor.',
      inputSchema: object({ start: START, draft_version: text('draft_version des gezeigten Entwurfs') }, ['start', 'draft_version']),
      annotations: PUBLISH,
      run: async ({ start, draft_version }) => {
        if (typeof start !== 'string' || typeof draft_version !== 'string' || !start || !draft_version) {
          throw new ToolError('start und draft_version sind Pflicht.')
        }
        if (!(await store.publish(start, draft_version))) {
          throw new ToolError('Der Entwurf wurde inzwischen geändert oder veröffentlicht. Hole den Stand mit startup_week und zeige ihn dem Mitglied.')
        }
        return {
          published: true,
          start,
          visible_from: addDays(start, -1),
          note: 'Die Website zeigt die Änderung nach höchstens etwa zehn Minuten, frühestens ab visible_from.',
        }
      },
    },
  ]
}
