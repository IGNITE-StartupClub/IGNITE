/**
 * The Events tab of the Netzwerk (decided 2026-12-02): events the CRM teams keep by hand, apart from the Luma calendar,
 * with the people who were part of them, each with a role. The CRM teams add, change and delete events and their people;
 * everyone else reads.
 * Exports: EventCard, EventBody, EventForm.
 */
import React, { useId, useMemo, useState } from 'react'
import { CalendarDays, ExternalLink, Plus, X } from 'lucide-react'
import { EVENT_ROLES } from '../../../lib/network'
import { formatDay } from '../../../lib/contacts'
import { changedFields } from '../../../lib/liveUpdates'
import { DANGER_BUTTON, Field, fill, FormDialog, PRIMARY_BUTTON, TOOL_BUTTON } from '../memberUi'
import { Avatar, PersonPicker, SECTION_HEADING } from './networkUi'

export function EventCard({ event, ctx, onOpen }) {
  const { copy, lookups, locale } = ctx
  const e = copy.events
  const people = event.people.map((link) => lookups.people[link.personId]).filter(Boolean)
  return (
    <button
      type="button"
      onClick={() => onOpen(event.id)}
      className="flex h-full w-full flex-col gap-3 rounded-card border border-border bg-bg p-4 text-left transition-colors hover:border-border-strong hover:bg-bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <span className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-strong bg-bg-subtle text-fg-muted"
        >
          <CalendarDays className="h-5 w-5" />
        </span>
        <span className="min-w-0">
          <span className="block font-medium leading-snug">{event.title}</span>
          <span className="block truncate text-sm text-fg-muted">
            {[formatDay(event.day, locale), event.time, event.place].filter(Boolean).join(' · ')}
          </span>
        </span>
      </span>
      <span className="mt-auto flex items-center justify-between gap-2">
        <span className="text-xs text-fg-subtle">
          {people.length === 1 ? e.onePerson : people.length ? fill(e.peopleCount, { count: people.length }) : e.nobody}
        </span>
        {people.length > 0 && (
          <span className="flex -space-x-2" aria-hidden="true">
            {people.slice(0, 5).map((person) => (
              <span key={person.id} className="rounded-full ring-2 ring-bg">
                <Avatar name={person.name} photo={person.photo} size={28} />
              </span>
            ))}
          </span>
        )}
      </span>
    </button>
  )
}

/** The window of an event: when and where, its people by role, and for the CRM teams the form to add someone. */
export function EventBody({ event, ctx, headingId, onEdit }) {
  const { copy, lookups, locale, run, busy, crm } = ctx
  const e = copy.events
  const id = useId()
  const [personId, setPersonId] = useState('')
  const [role, setRole] = useState('speaker')
  const linked = new Set(event.people.map((link) => link.personId))
  const byRole = EVENT_ROLES.map((value) => ({
    role: value,
    people: event.people
      .filter((link) => link.role === value && lookups.people[link.personId])
      .map((link) => lookups.people[link.personId]),
  })).filter((group) => group.people.length)

  const add = async (submit) => {
    submit.preventDefault()
    if (!personId) return
    const answer = await run({ action: 'eventLink', link: { eventId: event.id, personId, role } })
    if (answer) setPersonId('')
  }

  return (
    <article>
      <div className="pr-10">
        <h2 id={headingId} className="hyphens-none text-[24px] font-semibold leading-tight">
          {event.title}
        </h2>
        <p className="mt-1 text-sm text-fg-muted">
          {[formatDay(event.day, locale), event.time, event.place].filter(Boolean).join(' · ')}
        </p>
        {event.about && <p className="mt-3 whitespace-pre-line text-sm">{event.about}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {event.url && (
            <a
              href={event.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent-text inline-flex items-center gap-1.5 text-sm"
            >
              {e.open}
              <ExternalLink aria-hidden="true" className="h-4 w-4" />
            </a>
          )}
        </div>
      </div>

      <section className="mt-5">
        {byRole.length === 0 ? (
          <p className="text-sm text-fg-muted">{e.nobody}</p>
        ) : (
          <div className="flex flex-col gap-4">
            {byRole.map((group) => (
              <div key={group.role}>
                <h3 className={SECTION_HEADING}>{e.roles[group.role]}</h3>
                <ul className="m-0 mt-2 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2">
                  {group.people.map((person) => (
                    <li
                      key={person.id}
                      className="flex items-center gap-1 rounded-lg border border-border hover:bg-bg-subtle"
                    >
                      <button
                        type="button"
                        onClick={() => ctx.onOpenPerson(person.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 border-0 p-2.5 text-left"
                      >
                        <Avatar name={person.name} photo={person.photo} size={36} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{person.name}</span>
                          {person.headline && (
                            <span className="block truncate text-xs text-fg-muted">{person.headline}</span>
                          )}
                        </span>
                      </button>
                      {crm && (
                        <button
                          type="button"
                          aria-label={fill(e.remove, { name: person.name })}
                          title={fill(e.remove, { name: person.name })}
                          disabled={busy}
                          onClick={() =>
                            run({ action: 'eventUnlink', link: { eventId: event.id, personId: person.id } })
                          }
                          className="mr-1 rounded-md border-0 p-1.5 text-fg-muted hover:text-danger"
                        >
                          <X aria-hidden="true" className="h-4 w-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {(event.mayEdit || event.mayDelete) && (
        <div className="mt-5 flex flex-wrap gap-2">
          {event.mayEdit && (
            <button type="button" className={TOOL_BUTTON} onClick={onEdit}>
              {e.edit}
            </button>
          )}
          {event.mayDelete && (
            <button
              type="button"
              className={DANGER_BUTTON}
              disabled={busy}
              onClick={() =>
                window.confirm(fill(e.confirmDelete, { name: event.title })) &&
                run({ action: 'deleteEvent', id: event.id }, { closeEvent: true })
              }
            >
              {e.delete}
            </button>
          )}
        </div>
      )}

      {crm && (
        <form onSubmit={add} className="mt-5 flex flex-col gap-3 border-0 border-t border-solid border-border pt-4">
          <div>
            <h3 className={SECTION_HEADING}>{e.add}</h3>
            <p className="mt-1 text-sm text-fg-muted">{e.addHint}</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end">
            <div>
              <label htmlFor={`${id}-person`} className="text-sm font-medium">
                {e.person}
              </label>
              <div className="mt-1.5">
                <PersonPicker
                  id={`${id}-person`}
                  people={ctx.people.filter((person) => !linked.has(person.id))}
                  value={personId}
                  onChange={setPersonId}
                  copy={{ ...copy.form.personPicker, remove: copy.form.tagPicker.remove }}
                />
              </div>
            </div>
            <div>
              <label htmlFor={`${id}-role`} className="text-sm font-medium">
                {e.role}
              </label>
              <select
                id={`${id}-role`}
                value={role}
                onChange={(change) => setRole(change.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-border-strong bg-bg-subtle px-2 text-sm"
              >
                {EVENT_ROLES.map((value) => (
                  <option key={value} value={value}>
                    {e.roles[value]}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className={PRIMARY_BUTTON} disabled={busy || !personId}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              {e.add}
            </button>
          </div>
        </form>
      )}
    </article>
  )
}

const EMPTY_EVENT = { title: '', day: '', time: '', place: '', url: '', about: '' }

/** Adds or changes an event of the Netzwerk; CRM teams only. Sends only the changed fields of an existing event. */
export function EventForm({ dialogRef, event, ctx, onClose, onSaved }) {
  const { copy, run, busy } = ctx
  const e = copy.events
  const f = copy.form
  const id = useId()
  const opened = useMemo(
    () => (event ? Object.fromEntries(Object.keys(EMPTY_EVENT).map((key) => [key, event[key] ?? ''])) : EMPTY_EVENT),
    [event],
  )
  const [values, setValues] = useState(opened)
  const [error, setError] = useState('')
  const set = (key) => (change) => setValues({ ...values, [key]: change.target.value })
  const dirty = JSON.stringify(values) !== JSON.stringify(opened)

  const handleSubmit = async (submit) => {
    submit.preventDefault()
    setError('')
    const fields = event ? changedFields(opened, values) : values
    if (!Object.keys(fields).length) return dialogRef.current.close()
    const data = await run({ action: 'saveEvent', id: event?.id, event: fields }, { onError: setError })
    if (!data) return
    dialogRef.current.close()
    onSaved(data.id ?? event?.id)
  }

  return (
    <FormDialog
      dialogRef={dialogRef}
      id={`${id}-heading`}
      heading={event ? e.editHeading : e.addHeading}
      closeLabel={copy.profile.close}
      onClose={onClose}
      onSubmit={handleSubmit}
      dirty={dirty}
      discard={copy.discard}
    >
      <div className="flex max-h-[min(70vh,44rem)] flex-col gap-4 overflow-y-auto pr-1">
        <Field id={`${id}-title`} label={e.title}>
          <input
            id={`${id}-title`}
            className="input"
            required
            maxLength={120}
            value={values.title}
            onChange={set('title')}
          />
        </Field>
        <div className="form-row">
          <Field id={`${id}-day`} label={e.day}>
            <input id={`${id}-day`} type="date" className="input" required value={values.day} onChange={set('day')} />
          </Field>
          <Field id={`${id}-time`} label={e.time}>
            <input id={`${id}-time`} type="time" className="input" value={values.time} onChange={set('time')} />
          </Field>
        </div>
        <Field id={`${id}-place`} label={e.place}>
          <input id={`${id}-place`} className="input" maxLength={120} value={values.place} onChange={set('place')} />
        </Field>
        <Field id={`${id}-url`} label={e.url} hint={e.urlHint}>
          <input id={`${id}-url`} className="input" maxLength={300} value={values.url} onChange={set('url')} />
        </Field>
        <Field id={`${id}-about`} label={e.about}>
          <textarea
            id={`${id}-about`}
            className="input min-h-[5rem]"
            rows={3}
            maxLength={1000}
            value={values.about}
            onChange={set('about')}
          />
        </Field>
      </div>
      {error && <p className="form-error">{copy.results[error] ?? copy.results.error}</p>}
      <div className="flex flex-wrap justify-end gap-2 border-0 border-t border-solid border-border pt-4">
        <button type="button" className={TOOL_BUTTON} onClick={() => dialogRef.current.close()}>
          {f.cancel}
        </button>
        <button type="submit" className={PRIMARY_BUTTON} disabled={busy}>
          {busy ? f.busy : event ? f.save : f.create}
        </button>
      </div>
    </FormDialog>
  )
}
