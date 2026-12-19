/**
 * "Deine Startup-Woche": the weekly list of startup events in Lüneburg and Hamburg behind the Instagram bio link
 * (/startup-woche). Each week is one edition, named after its Monday: entered through the MCP tools into the database
 * (startupWeekStore.ts) or, as before 2026-12-16, a JSON file in src/content/startupWeek/.
 * No extensionless imports, so `node --test` can load this module.
 */

const DAY_MS = 86_400_000
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

export interface Edition<E extends { date: string } = { date: string }> {
  /** Monday of the week, YYYY-MM-DD. */
  start: string
  events: E[]
}

export interface WeekText {
  title: string
  text: string
  place: string
  note?: string
}

export interface WeekEvent {
  date: string
  /** HH:MM in German time. */
  time?: string
  emoji?: string
  host: string
  url: string
  de: WeekText
  en: WeekText
}

const dayValue = (day: string) => Date.parse(`${day}T00:00:00Z`)

export const addDays = (day: string, days: number): string => new Date(dayValue(day) + days * DAY_MS).toISOString().slice(0, 10)

/** The calendar day in Berlin as YYYY-MM-DD; the events and the posting rhythm follow German time. */
export const berlinDay = (now: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

/** Problems with one edition, empty when it is valid. Checked by the content schema, so a wrong file fails the build. */
export function editionProblems(start: string, dates: string[]): string[] {
  if (!ISO_DAY.test(start) || addDays(start, 0) !== start) return [`start "${start}" is no date in the form YYYY-MM-DD`]
  const problems: string[] = []
  if (new Date(dayValue(start)).getUTCDay() !== 1) problems.push(`start ${start} is no Monday`)
  const end = addDays(start, 6)
  for (const date of dates) {
    if (!ISO_DAY.test(date) || addDays(date, 0) !== date) problems.push(`event date "${date}" is no date in the form YYYY-MM-DD`)
    else if (date < start || date > end) problems.push(`event date ${date} lies outside the week ${start} to ${end}`)
  }
  return problems
}

/**
 * The edition the bio link shows on `today`: the newest one that has begun by tomorrow, so the post published on
 * Sunday already finds next week's list. Before the first edition, the earliest one. Null when there is none or
 * when the newest one has ended, because a list of past events is no use behind the link.
 */
export function currentEdition<E extends { date: string }>(editions: Edition<E>[], today: string): Edition<E> | null {
  const sorted = [...editions].sort((a, b) => a.start.localeCompare(b.start))
  const tomorrow = addDays(today, 1)
  const begun = sorted.filter((edition) => edition.start <= tomorrow)
  const edition = begun.at(-1) ?? sorted[0]
  if (!edition || addDays(edition.start, 6) < today) return null
  return edition
}

/**
 * The month shown beside a week, in full weeks from Monday: days of the neighbouring months fill the first and last
 * week. A week across two months belongs to the month that holds most of it (its Thursday).
 */
export function monthWeeks(start: string): { month: string; weeks: string[][] } {
  const month = addDays(start, 3).slice(0, 7)
  const first = `${month}-01`
  const weeks: string[][] = []
  let monday = addDays(first, -((new Date(dayValue(first)).getUTCDay() + 6) % 7))
  while (monday.slice(0, 7) <= month) {
    weeks.push(Array.from({ length: 7 }, (_, day) => addDays(monday, day)))
    monday = addDays(monday, 7)
  }
  return { month, weeks }
}

/** Events in order of day and time; an event without a time comes first on its day. */
export const sortEvents = <E extends { date: string; time?: string }>(events: E[]): E[] =>
  [...events].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))

export const isPast = (event: { date: string }, today: string): boolean => event.date < today

/** All weeks by their Monday; a week from the database replaces the file of the same Monday. */
export function mergeEditions<E extends { date: string }>(files: Edition<E>[], stored: Edition<E>[]): Edition<E>[] {
  const byStart = new Map([...files, ...stored].map((edition) => [edition.start, edition]))
  return [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start))
}

const utcDate = (day: string) => new Date(dayValue(day))

/** The weekly WhatsApp post of an edition, in German and with WhatsApp's *bold*. */
export function whatsappText({ start, events }: Edition<WeekEvent>): string {
  const range = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', day: 'numeric', month: 'long' }).formatRange(
    utcDate(start),
    utcDate(addDays(start, 6)),
  )
  const blocks = sortEvents(events).map(({ date, time, emoji, url, de }) => {
    const weekday = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'short' }).format(utcDate(date))
    const day = `${weekday.replace('.', '')} ${date.slice(8)}.${date.slice(5, 7)}.`
    const when = [day, time].filter(Boolean).join(' · ')
    const where = [de.place, de.note].filter(Boolean).join(' · ')
    return `*${when}*\n${emoji ? `${emoji} ` : ''}*${de.title}* · ${where}\n${de.text}\n👉 ${url}`
  })
  return [
    `🚀 *Deine Startup-Woche* | ${range}`,
    'Hier sind die Events für Gründer*innen in Lüneburg und Hamburg diese Woche:',
    ...blocks,
    'Alle Angaben ohne Gewähr. Wir sehen uns! 🔥\n*Euer IGNITE-Team* 🚀',
  ].join('\n\n')
}
