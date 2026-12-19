/**
 * The CRM teams' overview of the Community page portraits: every portrait by team, each with a select of the active
 * members. A choice saves at once through the network endpoint ('save' with `portrait`); a portrait someone else holds
 * is freed first, because each portrait belongs to one member (unique index). The server checks the rights again
 * (mayPickPortrait, mayDecide). Faces are matched to names by people, never by the site.
 * Props: dialogRef, ctx (copy, lookups, teams, portraits, run, busy, people from the island state).
 */
import React, { useId, useMemo, useState } from 'react'
import { fill } from '../memberUi'
import { SECTION_HEADING } from './networkUi'

const BOARD = 'board'

export default function PortraitAssign({ dialogRef, ctx, people }) {
  const { copy, teams, portraits, run, busy } = ctx
  const t = copy.portraitAdmin
  const id = useId()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState('')

  const members = useMemo(
    () =>
      people
        .filter((person) => person.kind === 'member')
        .map((person) => ({
          id: person.id,
          name: `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim() || person.id,
          group: person.position === BOARD ? BOARD : person.team ?? '',
          portrait: person.portrait ?? '',
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'de')),
    [people],
  )
  const holder = Object.fromEntries(members.filter((m) => m.portrait).map((m) => [m.portrait, m]))
  const groups = [BOARD, ...teams.map((team) => team.id)]
    .map((group) => ({
      id: group,
      name: group === BOARD ? copy.groupNames.board : teams.find((team) => team.id === group)?.name ?? group,
      numbers: Object.keys(portraits)
        .filter((number) => portraits[number].teams[0] === group)
        .sort(),
    }))
    .filter((group) => group.numbers.length)
  const total = Object.keys(portraits).length
  const assigned = Object.keys(portraits).filter((number) => holder[number]).length

  const assign = async (number, personId) => {
    const current = holder[number]
    if ((current?.id ?? '') === personId) return
    setError('')
    setSaving(number)
    const onError = (code) => setError(fill(t.failed, { number, reason: copy.results[code] ?? copy.results.error }))
    const save = (who, portrait) => run({ action: 'save', id: who, person: { portrait } }, { quiet: true, onError })
    if (current && !(await save(current.id, ''))) return setSaving('')
    if (personId) await save(personId, number)
    setSaving('')
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-heading`}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className="w-[min(68rem,calc(100vw-2rem))] rounded-card border border-border bg-bg p-0 text-fg backdrop:bg-black/60"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border p-6">
        <div>
          <h2 id={`${id}-heading`} className="text-display-sm">
            {t.heading}
          </h2>
          <p className="mt-1 max-w-text text-sm text-fg-muted">{t.text}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-fg-muted">{fill(t.progress, { assigned, total })}</span>
          <button type="button" className="rounded-md border-0 px-2 py-1 text-sm text-fg-muted hover:text-fg" onClick={() => dialogRef.current.close()}>
            {t.close}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mx-6 mt-4 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex max-h-[70vh] flex-col gap-8 overflow-y-auto p-6">
        {groups.map((group) => (
          <section key={group.id} aria-labelledby={`${id}-${group.id}`}>
            <h3 id={`${id}-${group.id}`} className={SECTION_HEADING}>
              {group.name}
            </h3>
            <ul className="m-0 mt-3 grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {group.numbers.map((number) => {
                const current = holder[number]
                const own = members.filter((m) => m.group === group.id)
                const others = members.filter((m) => m.group !== group.id)
                const option = (m) => (
                  <option key={m.id} value={m.id}>
                    {m.portrait && m.portrait !== number ? fill(t.hasOther, { name: m.name, number: m.portrait }) : m.name}
                  </option>
                )
                return (
                  <li key={number} className="flex min-w-0 flex-col gap-2">
                    <div className="relative">
                      <img
                        src={portraits[number].src}
                        alt={fill(t.photo, { number })}
                        loading="lazy"
                        className={`aspect-[6/7] w-full rounded-card object-cover ${current ? '' : 'opacity-60'}`}
                      />
                      <span className="absolute left-1.5 top-1.5 rounded-full bg-bg/80 px-2 py-0.5 text-2xs font-semibold">
                        {number}
                      </span>
                    </div>
                    <select
                      aria-label={fill(t.photo, { number })}
                      value={current?.id ?? ''}
                      disabled={busy || saving === number}
                      onChange={(e) => assign(number, e.target.value)}
                      className={`h-9 w-full min-w-0 rounded-md border bg-bg-subtle px-2 text-xs ${current ? 'border-border-strong' : 'border-dashed border-border-strong text-fg-muted'}`}
                    >
                      <option value="">{t.none}</option>
                      {own.length > 0 && <optgroup label={group.name}>{own.map(option)}</optgroup>}
                      <optgroup label={t.others}>{others.map(option)}</optgroup>
                    </select>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </dialog>
  )
}
