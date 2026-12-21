/**
 * The MCP tools for the members' calendar (served by pages/api/mcp.ts): every member reads it, those with
 * writesForOthers (networkTools.ts: admins, the board and teamleads) call Weeklys off and add or remove club dates.
 * Events from Luma, hand-listed ones and own events stay out of reach. Without database access: the route passes the
 * store in, so node --test can load this module.
 */
import { berlinMoment, isSeriesDay, type EventSeries } from './eventSeries.ts'
import { ToolError, type McpTool } from './mcp.ts'
import { isOver, type ListedEvent } from './ownEvents.ts'
import { addDays, berlinDay, isDay, isEvent, similarTitles } from './tasks.ts'
import type { TaskEvent } from './taskEvents'

export interface ClubEventFields {
  title: string
  day: string
  /** HH:MM in Berlin. */
  time: string
  /** Before `time` means the next day. */
  endTime: string
  location: string
  url: string
}

export interface ClubCalendarStore {
  /** The calendar as members see it: Luma, hand-listed, club dates, Weeklys and own events. */
  calendar(): Promise<{ events: ListedEvent[]; complete: boolean }>
  cancelled(): Promise<string[]>
  setWeeklys(days: string[], takesPlace: boolean): Promise<void>
  addEvent(fields: ClubEventFields): Promise<string>
  removeEvent(id: string): Promise<string | null>
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const LIMITS = { title: 120, location: 200, url: 500 }
const DEFAULT_HOURS = 2
const MAX_DAYS = 20
/** Far enough for any planning, near enough to catch a mistyped year. */
const DAYS_AHEAD = 400

export function clubEvent(id: string, { title, day, time, endTime, location, url }: ClubEventFields): TaskEvent {
  return {
    id,
    title,
    startAt: berlinMoment(day, time),
    endAt: berlinMoment(endTime > time ? day : addDays(day, 1), endTime),
    location: location || null,
    url,
    coverUrl: null,
    source: 'club',
  }
}

const isWebLink = (value: string): boolean => {
  if (!URL.canParse(value)) return false
  const { protocol, username, password } = new URL(value)
  return protocol === 'https:' && !username && !password
}

/** The date as it will be stored, or every problem at once, so the model can fix them in one go. */
export function parseClubEvent(args: Record<string, unknown>, today: string): ClubEventFields | { problems: string[] } {
  const problems: string[] = []
  const textOf = (key: keyof typeof LIMITS): string => {
    const value = args[key] ?? ''
    if (typeof value !== 'string') {
      problems.push(`${key} muss Text sein.`)
      return ''
    }
    const text = value.trim().replace(/\s+/g, ' ')
    if (text.length > LIMITS[key]) problems.push(`${key} ist länger als ${LIMITS[key]} Zeichen.`)
    return text
  }
  const [title, location, url] = [textOf('title'), textOf('location'), textOf('url')]
  if (!title && typeof (args.title ?? '') === 'string') problems.push('title fehlt.')
  if (url && !isWebLink(url)) problems.push('url ist kein https-Link.')

  const { day, time } = args
  const end = args.end_time === '' ? undefined : args.end_time
  if (!isDay(day)) problems.push('day braucht die Form YYYY-MM-DD.')
  else if (day < today) problems.push('day liegt in der Vergangenheit.')
  else if (day > addDays(today, DAYS_AHEAD)) problems.push('day liegt mehr als ein Jahr in der Zukunft.')
  const timed = typeof time === 'string' && TIME.test(time)
  if (!timed) problems.push('time braucht die Form HH:MM.')
  if (end !== undefined && !(typeof end === 'string' && TIME.test(end))) problems.push('end_time braucht die Form HH:MM.')
  if (timed && end === time) problems.push('end_time ist gleich time.')
  if (problems.length) return { problems }

  const start = time as string
  const later = `${String((Number(start.slice(0, 2)) + DEFAULT_HOURS) % 24).padStart(2, '0')}${start.slice(2)}`
  return { title, day: day as string, time: start, endTime: (end as string | undefined) ?? later, location, url }
}

const READ = { readOnlyHint: true, openWorldHint: false }
const SET = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
const REMOVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }

const text = (description: string, maxLength?: number) => ({ type: 'string', description, ...(maxLength && { maxLength }) })
const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

const ON_REQUEST = 'Nur auf ausdrücklichen Wunsch des Mitglieds.'
const SHOWS = 'Der Mitgliederbereich zeigt es beim nächsten Laden, abonnierte Kalender erst, wenn die Kalender-App den Link wieder abruft.'

const shown = (event: ListedEvent) => ({
  title: event.title,
  start: event.startAt?.toISOString() ?? event.day,
  end: event.startAt ? (event.endAt?.toISOString() ?? null) : event.endDay,
  location: event.location,
  url: event.url,
  kind: event.source === 'series' ? 'weekly' : event.source === 'club' ? 'club' : 'event',
  ...(event.source === 'club' && { event_id: event.id }),
})

export function clubCalendarTools(
  series: EventSeries,
  mayWrite: boolean,
  store: ClubCalendarStore,
  now: () => number = Date.now,
): McpTool[] {
  const today = () => berlinDay(now())

  const read: McpTool = {
    name: 'club_calendar',
    title: 'Kalender mit Weeklys',
    description:
      'Der Kalender des Clubs mit allem, was noch kommt: die Weeklys der nächsten acht Wochen (kind weekly), Events (event) und Zusatztermine (club, mit event_id). cancelled_weeklys sind die Tage, an denen das Weekly ausfällt. complete ist false, wenn Luma gerade nicht erreichbar ist und Events fehlen können.',
    inputSchema: object({}),
    annotations: READ,
    run: async () => {
      const [{ events, complete }, cancelled] = await Promise.all([store.calendar(), store.cancelled()])
      return {
        today: today(),
        complete,
        entries: events.filter((event) => !isOver(event, now())).map(shown),
        cancelled_weeklys: cancelled.filter((day) => day >= today()),
      }
    },
  }
  if (!mayWrite) return [read]

  return [
    read,
    {
      name: 'set_weekly',
      title: 'Weekly absagen oder wieder ansetzen',
      description: `Streicht Weeklys aus dem Kalender aller Mitglieder (takes_place false) oder setzt sie wieder an (true). Hole die Tage vorher mit club_calendar und nenne dem Mitglied jedes Datum, das du änderst. Verschickt keine Nachricht. ${ON_REQUEST}`,
      inputSchema: object(
        {
          days: {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            maxItems: MAX_DAYS,
            description: 'Die Tage der Weeklys, YYYY-MM-DD',
          },
          takes_place: { type: 'boolean', description: 'false: fällt aus, true: findet doch statt' },
        },
        ['days', 'takes_place'],
      ),
      annotations: SET,
      run: async ({ days, takes_place }) => {
        if (typeof takes_place !== 'boolean') throw new ToolError('takes_place muss true oder false sein.')
        if (!Array.isArray(days) || !days.length || days.length > MAX_DAYS) {
          throw new ToolError(`days braucht 1 bis ${MAX_DAYS} Tage.`)
        }
        const latest = addDays(today(), DAYS_AHEAD)
        const wrong = days.filter((day) => !isDay(day) || day < today() || day > latest || !isSeriesDay(series, day))
        if (wrong.length) {
          throw new ToolError(`An diesen Tagen ist kein kommendes Weekly: ${wrong.join(', ')}. Hole die Tage mit club_calendar.`)
        }
        const unique = [...new Set(days as string[])].sort()
        await store.setWeeklys(unique, takes_place)
        return { days: unique, takes_place, note: SHOWS }
      },
    },
    {
      name: 'add_calendar_event',
      title: 'Termin in den Kalender eintragen',
      description: `Trägt einen Zusatztermin des Clubs ein, den alle Mitglieder im Kalender sehen, nicht aber die öffentliche Website. Für Termine ohne Eintrag bei Luma; Luma-Events des Clubs stehen von selbst im Kalender. Enthält der Titel das Wort „Weekly“, ersetzt der Termin das Weekly dieses Tages. Erfinde nichts: Fehlen Tag oder Uhrzeit, frage nach. Ohne end_time stehen ${DEFAULT_HOURS} Stunden im Kalender; sag das dem Mitglied. Zum Ändern entferne den Termin und trage ihn neu ein. ${ON_REQUEST}`,
      inputSchema: object(
        {
          title: text('Name des Termins', LIMITS.title),
          day: text('Tag, YYYY-MM-DD'),
          time: text('Beginn in deutscher Zeit, HH:MM'),
          end_time: text('Ende, HH:MM; vor dem Beginn heißt am nächsten Tag'),
          location: text('Ort', LIMITS.location),
          url: text('https-Link mit mehr Informationen', LIMITS.url),
        },
        ['title', 'day', 'time'],
      ),
      annotations: ADD,
      run: async (args) => {
        const fields = parseClubEvent(args, today())
        if ('problems' in fields) throw new ToolError(fields.problems.join('\n'))
        // Also catches an assistant that repeats a call whose answer it did not get.
        const { events } = await store.calendar()
        const twin = events.find((event) => isEvent(event) && event.day === fields.day && similarTitles(event.title, fields.title))
        if (twin) throw new ToolError(`An diesem Tag steht schon „${twin.title}“ im Kalender.`)
        const id = await store.addEvent(fields)
        return { added: fields.title, event_id: id, day: fields.day, time: fields.time, end_time: fields.endTime, note: SHOWS }
      },
    },
    {
      name: 'remove_calendar_event',
      title: 'Termin aus dem Kalender streichen',
      description: `Löscht einen Zusatztermin (kind club) endgültig aus dem Kalender aller Mitglieder. Luma-Events und Events aus den Aufgaben gehen hier nicht, ein Weekly sagt set_weekly ab. ${ON_REQUEST}`,
      inputSchema: object({ event_id: text('event_id aus club_calendar') }, ['event_id']),
      annotations: REMOVE,
      run: async ({ event_id }) => {
        if (typeof event_id !== 'string') throw new ToolError('event_id fehlt.')
        const { events } = await store.calendar()
        const planned = events.find((event) => event.id === event_id)?.projectId
        const title = await store.removeEvent(event_id)
        if (title === null) throw new ToolError('Diesen Zusatztermin gibt es nicht. Hole die event_id mit club_calendar.')
        return {
          removed: title,
          note: planned
            ? `${SHOWS} Zu dem Termin gibt es ein Planungsprojekt (${planned}). Es bleibt und hält den Termin im Kalender, bis jemand es im Mitgliederbereich archiviert.`
            : SHOWS,
        }
      },
    },
  ]
}
