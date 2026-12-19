/**
 * The form of a person in the Netzwerk, in a modal dialog (FormDialog). It starts with what kind of person this is and
 * shows only the sections that fit (decided 2026-12-02):
 * - a member's own profile (concept slide 4): IGNITE, studies, tags, the "Freundebuch" questions, contact, website;
 * - an alumnus with a login (slide 11): time at IGNITE, today, about, contact with the sharing switch, website;
 * - someone added by hand, chosen at the top with several types at once (alumni, sponsor, partner, startup …): their
 *   organisation and role, contact with the sharing switch, where we know them from, who looks after them and the next
 *   step, the website. Ticking "Alumni" adds the alumni sections.
 * Sharing mail and phone and the public website are decided by the person or the CRM teams (mayDecide);
 * others see the setting without changing it. Saving sends only the changed fields.
 * Props: dialogRef, person (personSummary or null when adding), ctx (see NetworkDirectory), initialOrg (organisation
 * id when adding from an organisation), onClose, onSaved(id).
 */
import React, { useId, useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import {
  CRM_TEAMS,
  mayPickPortrait,
  OPEN_FOR,
  PERSON_RELATIONS,
  MEMBER_PUBLIC_LEVELS,
  PUBLIC_LEVELS,
  QUESTIONS,
  similarPeople,
} from '../../../lib/network'
import { changedFields } from '../../../lib/liveUpdates'
import { Field, fill, FormDialog, PRIMARY_BUTTON, TOOL_BUTTON } from '../memberUi'
import PhotoCropper from '../PhotoCropper.jsx'
import { PersonPicker, SECTION_HEADING, TagPicker } from './networkUi'

const EMPTY = {
  firstName: '',
  lastName: '',
  headline: '',
  organizationId: '',
  city: '',
  tags: [],
  team: '',
  memberSince: '',
  major: '',
  minor: '',
  semester: '',
  answers: {},
  birthday: '',
  email: '',
  phone: '',
  linkedin: '',
  instagram: '',
  website: '',
  igniteFrom: '',
  igniteTo: '',
  igniteRole: '',
  engagement: '',
  about: '',
  career: [],
  openFor: [],
  seeking: '',
  relations: [],
  source: '',
  introducedBy: '',
  introducedOn: '',
  owners: [],
  nextStep: '',
  kind: 'external',
  contactShared: false,
  publicLevel: 'hidden',
  portrait: '',
  publicText: '',
  publicNote: '',
  publicTeamlead: false,
}

const PUBLIC = ['publicLevel', 'publicText', 'publicNote']
const ALUMNI = ['igniteFrom', 'igniteTo', 'igniteRole', 'engagement', 'about', 'career', 'seeking', 'major', 'birthday']

/**
 * The fields a form shows: by the kind of person, and for people added by hand also by whether they are alumni. The
 * CRM teams also keep where an alumnus with a login comes from and who looks after them (`care`).
 */
function fieldsFor(kind, account, care = false) {
  if (kind === 'member')
    return [
      'firstName',
      'lastName',
      'team',
      'memberSince',
      'major',
      'minor',
      'semester',
      'birthday',
      'tags',
      'openFor',
      'answers',
      'instagram',
      'linkedin',
      'email',
      'phone',
      'portrait',
      // Members have levels of their own and no infotext (network.ts MEMBER_PUBLIC_LEVELS).
      'publicLevel',
      'publicNote',
      'publicTeamlead',
    ]
  const base = [
    'firstName',
    'lastName',
    'headline',
    'organizationId',
    'city',
    'tags',
    'openFor',
    'email',
    'phone',
    'linkedin',
    'contactShared',
    ...PUBLIC,
  ]
  if (account)
    return [...base, ...ALUMNI, 'answers', ...(care ? ['introducedBy', 'introducedOn', 'owners', 'nextStep'] : [])]
  const byHand = [
    ...base,
    'kind',
    'relations',
    'website',
    'about',
    'source',
    'introducedBy',
    'introducedOn',
    'owners',
    'nextStep',
  ]
  return kind === 'alumni' ? [...new Set([...byHand, ...ALUMNI])] : byHand
}

const pick = (object, keys) => Object.fromEntries(keys.map((key) => [key, object[key]]))

/** The form values of a person: numbers as strings for the inputs, everything present. */
function formOf(person, kind, account, care) {
  const values = { ...EMPTY, ...(person ?? {}), kind: kind === 'alumni' ? 'alumni' : 'external' }
  for (const key of ['semester', 'igniteFrom', 'igniteTo']) values[key] = values[key] == null ? '' : String(values[key])
  values.answers = { ...(person?.answers ?? {}) }
  return pick(values, fieldsFor(kind, account, care))
}

/** What goes to the server: empty numbers as null. */
function payload(values) {
  const result = { ...values }
  for (const key of ['semester', 'igniteFrom', 'igniteTo'])
    if (key in result) result[key] = result[key] === '' ? null : Number(result[key])
  if (result.career) result.career = result.career.filter((step) => step.trim())
  return result
}

const toggle = (list, value) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value])
const isEmpty = (value) =>
  value === '' ||
  value === null ||
  value === false ||
  (Array.isArray(value) && !value.length) ||
  (typeof value === 'object' && value && !Array.isArray(value) && !Object.keys(value).length)

function Group({ title, hint, children }) {
  return (
    <fieldset className="fieldset gap-4 border-0 border-t border-solid border-border pt-5 first-of-type:border-t-0 first-of-type:pt-0">
      <legend className={`${SECTION_HEADING} float-left mb-1 w-full`}>{title}</legend>
      {hint && <p className="form-note -mt-2">{hint}</p>}
      {children}
    </fieldset>
  )
}

function ToggleChip({ pressed, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`inline-flex h-9 items-center rounded-full border px-3.5 text-sm transition-colors ${
        pressed ? 'border-fg bg-fg text-bg' : 'border-border-strong text-fg hover:bg-bg-subtle'
      }`}
    >
      {children}
    </button>
  )
}

export default function PersonForm({ dialogRef, person, ctx, initialOrg = '', onClose, onSaved }) {
  const { copy, lookups, viewer, run, busy, tags, people, orgs, teams, crm } = ctx
  const f = copy.form
  const id = useId()
  const adding = !person
  const account = !!person?.account
  const own = !!person?.self
  // Who decides on sharing and the website: the person or the CRM teams (network.ts mayDecide).
  const decides = adding || person.mayDecide

  const startKind = person?.kind ?? 'external'
  // The CRM teams keep alumni with a login too (network.ts mayEdit), with origin and care; the alumni themselves not.
  const care = account && startKind === 'alumni' && crm && !own
  const opened = useMemo(
    () => formOf(adding ? { organizationId: initialOrg } : person, startKind, account, care),
    [person, adding, initialOrg, startKind, account, care],
  )
  const [values, setValues] = useState(opened)
  // Someone of that name may be in the Netzwerk already; only a hint, nothing is blocked (decided 2026-12-02).
  const twins = useMemo(
    () =>
      adding
        ? similarPeople(values.firstName, values.lastName, Object.values(lookups.people)).map((twin) => ({
            id: twin.id,
            name: twin.name,
            line: people.find(({ id }) => id === twin.id)?.line ?? '',
          }))
        : [],
    [adding, values.firstName, values.lastName, lookups.people, people],
  )
  const [listed, setListed] = useState(false)
  const [newOrg, setNewOrg] = useState(null) // name while adding an organisation inline
  const [error, setError] = useState('')
  const [photo, setPhoto] = useState(person?.photo ?? '')

  // People added by hand: the kind follows the "Alumni" type, and the form gains or drops the alumni sections.
  const kind = account || person?.kind === 'member' ? person.kind : values.kind
  const setValue = (key, value) => setValues((current) => ({ ...current, [key]: value }))
  const set = (key) => (e) => setValue(key, e.target.value)
  const setAlumni = (on) =>
    setValues((current) => {
      const next = { kind: on ? 'alumni' : 'external' }
      for (const key of fieldsFor(next.kind, false))
        if (key !== 'kind') next[key] = key in current ? current[key] : (opened[key] ?? EMPTY[key])
      return next
    })
  // Alumni with a login have no types to pick, so their form carries no relations.
  const relations = values.relations ?? []
  const types = kind === 'alumni' ? ['alumni', ...relations] : relations

  // A contact who becomes an alumnus needs the same consent as a new alumnus (network.ts parsePersonSave).
  const asksConsent = kind === 'alumni' && (adding || (!account && startKind === 'external'))
  const dirty = JSON.stringify(values) !== JSON.stringify(opened) || (adding && listed)
  const shows = (key) => key in values
  // Only the portraits the server accepts (and the one picked already), the person's own team first.
  const portraitGroup = person?.position === 'board' ? 'board' : values.team
  const portraitOrder = Object.keys(ctx.portraits)
    .filter(
      (number) =>
        number === opened.portrait ||
        mayPickPortrait(ctx.portraits[number].teams, { team: values.team, position: person?.position }, viewer),
    )
    .sort(
      (a, b) =>
        ctx.portraits[b].teams.includes(portraitGroup) - ctx.portraits[a].teams.includes(portraitGroup) ||
        a.localeCompare(b),
    )

  const text = (field, { type = 'text', placeholder, maxLength = 120, required = false, label, hint } = {}) => (
    <Field id={`${id}-${field}`} label={label ?? f[field]} hint={hint}>
      <input
        id={`${id}-${field}`}
        type={type}
        className="input"
        value={values[field]}
        onChange={set(field)}
        placeholder={placeholder}
        maxLength={maxLength}
        required={required}
        aria-describedby={hint ? `${id}-${field}-hint` : undefined}
      />
    </Field>
  )

  const area = (field, { label, maxLength = 1000, rows = 3, required = false, hint } = {}) => (
    <Field id={`${id}-${field}`} label={label ?? f[field]} hint={hint}>
      <textarea
        id={`${id}-${field}`}
        className="input min-h-[5rem]"
        rows={rows}
        maxLength={maxLength}
        required={required}
        value={values[field]}
        onChange={set(field)}
        aria-describedby={hint ? `${id}-${field}-hint` : undefined}
      />
    </Field>
  )

  const createTag = async (category, label) =>
    (await run({ action: 'tag', tag: { category, label } }, { quiet: true }))?.id ?? null

  const tagPicker = (category, label) => (
    <div className="field">
      <span className="field-label">{label ?? copy.tagCategories[category]}</span>
      <TagPicker
        category={category}
        categoryLabel={label ?? copy.tagCategories[category]}
        tags={tags}
        value={values.tags.filter((tagId) => lookups.tags[tagId]?.category === category)}
        onChange={(chosen) =>
          setValue('tags', [...values.tags.filter((tagId) => lookups.tags[tagId]?.category !== category), ...chosen])
        }
        onCreate={(labelText) => createTag(category, labelText)}
        copy={f.tagPicker}
      />
    </div>
  )

  const pickerPeople = people
    .filter((item) => item.id !== person?.id)
    .map((item) => ({ id: item.id, name: item.name, line: item.line }))
  const crmMembers = people
    .filter((item) => item.account && item.kind === 'member')
    .map((item) => ({ id: item.memberId, name: item.name, line: item.line }))
  const pickerCopy = { ...f.personPicker, remove: f.tagPicker.remove }

  const addOrg = async () => {
    const data = await run({ action: 'saveOrg', org: { name: newOrg.trim() } }, { quiet: true })
    if (data?.id) {
      setValue('organizationId', data.id)
      setNewOrg(null)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    const sent = payload(values)
    if (adding) {
      if (!types.length) return setError('noType')
      const { kind: newKind, ...rest } = sent
      const fields = Object.fromEntries(
        Object.entries(rest).filter(([key, value]) => key === 'contactShared' || !isEmpty(value)),
      )
      const data = await run(
        { action: 'create', person: { kind: newKind, ...(newKind === 'alumni' && { listed }), ...fields } },
        { quiet: true, onError: setError },
      )
      if (!data) return
      dialogRef.current.close()
      onSaved(data.id)
      return
    }
    const changes = changedFields(payload(opened), sent)
    if (!Object.keys(changes).length) return dialogRef.current.close()
    const data = await run(
      { action: 'save', id: person.id, person: { ...changes, ...(asksConsent && changes.kind && { listed }) } },
      { onError: setError },
    )
    if (!data) return
    dialogRef.current.close()
    onSaved(person.id)
  }

  const heading = adding ? f.addHeading : own ? f.ownHeading : f.editHeading
  const name = [values.firstName, values.lastName].filter(Boolean).join(' ')
  const myTeamLocked = (teamId) => viewer.role !== 'admin' && CRM_TEAMS.includes(teamId) && teamId !== person?.team

  const orgSelect = () => (
    <Field id={`${id}-organizationId`} label={f.organization}>
      {newOrg === null ? (
        <select
          id={`${id}-organizationId`}
          className="input"
          value={values.organizationId}
          onChange={(e) => (e.target.value === '__new' ? setNewOrg('') : setValue('organizationId', e.target.value))}
        >
          <option value="">{f.noOrganization}</option>
          {orgs.map((org) => (
            <option key={org.id} value={org.id}>
              {org.name}
            </option>
          ))}
          {crm && <option value="__new">{f.newOrganization}</option>}
        </select>
      ) : (
        <div className="flex gap-2">
          <input
            id={`${id}-organizationId`}
            className="input"
            autoFocus
            maxLength={120}
            placeholder={f.orgName}
            value={newOrg}
            onChange={(e) => setNewOrg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (newOrg.trim()) addOrg()
              }
            }}
          />
          <button type="button" className={TOOL_BUTTON} disabled={!newOrg.trim() || busy} onClick={addOrg}>
            {f.create}
          </button>
          <button type="button" aria-label={f.cancel} className={TOOL_BUTTON} onClick={() => setNewOrg(null)}>
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      )}
    </Field>
  )

  const shareSwitch = shows('contactShared') && (
    <label className={`choice ${decides ? '' : 'choice-disabled'}`}>
      <input
        type="checkbox"
        checked={values.contactShared}
        disabled={!decides}
        onChange={(e) => setValue('contactShared', e.target.checked)}
      />
      <span>
        {f.contactShared}
        <span className="block text-sm text-fg-muted">{decides ? f.contactSharedHint : f.decidedByOwner}</span>
      </span>
    </label>
  )

  return (
    <FormDialog
      dialogRef={dialogRef}
      id={`${id}-heading`}
      heading={heading}
      closeLabel={copy.profile.close}
      onClose={onClose}
      onSubmit={handleSubmit}
      dirty={dirty}
      discard={copy.discard}
      wide
    >
      <div className="flex max-h-[min(70vh,48rem)] flex-col gap-5 overflow-y-auto pr-1">
        {/* What kind of person: fixed for accounts, chosen (several at once) for people added by hand. */}
        <Group title={f.sections.type} hint={account || kind === 'member' ? undefined : f.typeHint}>
          {account || kind === 'member' ? (
            <p className="text-sm">
              <span className="rounded-full bg-fg px-3 py-1 text-sm font-medium text-bg">{copy.kinds[kind]}</span>
              <span className="ml-3 text-fg-muted">{kind === 'member' ? f.typeMember : f.typeAlumniAccount}</span>
            </p>
          ) : (
            <div className="flex flex-wrap gap-2" role="group" aria-label={f.sections.type}>
              <ToggleChip pressed={kind === 'alumni'} onClick={() => setAlumni(kind !== 'alumni')}>
                {copy.kinds.alumni}
              </ToggleChip>
              {PERSON_RELATIONS.map((relation) => (
                <ToggleChip
                  key={relation}
                  pressed={values.relations.includes(relation)}
                  onClick={() => setValue('relations', toggle(values.relations, relation))}
                >
                  {copy.relations[relation]}
                </ToggleChip>
              ))}
            </div>
          )}
        </Group>

        <Group title={f.sections.basics}>
          <div className="form-row">
            {text('firstName', { required: true, maxLength: 60 })}
            {text('lastName', { maxLength: 60 })}
          </div>
          {twins.length > 0 && (
            <div role="status" className="rounded-lg border border-border-strong bg-bg-subtle px-3 py-2 text-sm">
              <p className="font-medium">{copy.duplicates.people}</p>
              <ul className="m-0 mt-1 list-none p-0 text-fg-muted">
                {twins.map((twin) => (
                  <li key={twin.id}>
                    {twin.name}
                    {twin.line && ` · ${twin.line}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {shows('birthday') && (
            <Field
              id={`${id}-birthday`}
              label={f.birthday}
              hint={kind === 'member' ? (own ? f.birthdayHintOwn : f.birthdayHint) : f.birthdayHintAlumni}
            >
              <input
                id={`${id}-birthday`}
                type="date"
                className="input max-w-[12rem]"
                value={values.birthday}
                onChange={set('birthday')}
                min="1900-01-01"
                max={ctx.today}
                required={kind === 'member' && own}
                aria-describedby={`${id}-birthday-hint`}
              />
            </Field>
          )}
          {own && (
            <PhotoCropper
              copy={{ ...ctx.photoCopy, label: f.photo }}
              optional={ctx.optional}
              photo={photo}
              onChange={(path) => {
                setPhoto(path)
                ctx.onPhoto(path)
              }}
            />
          )}
        </Group>

        {kind === 'member' && (
          <>
            <Group title={f.sections.ignite}>
              <div className="form-row">
                <Field id={`${id}-team`} label={f.team} hint={f.teamHint}>
                  <select
                    id={`${id}-team`}
                    className="input"
                    value={values.team}
                    onChange={set('team')}
                  >
                    <option value="">{f.noTeam}</option>
                    {teams.map((team) => (
                      <option key={team.id} value={team.id} disabled={myTeamLocked(team.id)}>
                        {team.name}
                        {myTeamLocked(team.id) ? ` (${f.teamLocked})` : ''}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field id={`${id}-memberSince`} label={f.memberSince}>
                  <input
                    id={`${id}-memberSince`}
                    type="month"
                    className="input"
                    value={values.memberSince}
                    onChange={set('memberSince')}
                    min="2015-01"
                    max="2100-12"
                  />
                </Field>
              </div>
              <p className="form-note">
                {f.position}: {copy.positions[person?.position ?? 'member']}. {f.positionHint}
              </p>
            </Group>
            <Group title={f.sections.study}>
              <div className="form-row">
                {text('major', { maxLength: 100 })}
                {text('minor', { maxLength: 100 })}
              </div>
              <Field id={`${id}-semester`} label={f.semester} hint={f.semesterHint}>
                <input
                  id={`${id}-semester`}
                  type="number"
                  min="1"
                  max="30"
                  className="input max-w-[8rem]"
                  value={values.semester}
                  onChange={set('semester')}
                  aria-describedby={`${id}-semester-hint`}
                />
              </Field>
            </Group>
            <Group title={f.sections.tags}>
              {tagPicker('interests')}
              {tagPicker('skills')}
              {tagPicker('hobbies')}
            </Group>
            <Group title={f.sections.personal} hint={f.sections.personalHint}>
              {QUESTIONS.map((question) => (
                <Field key={question} id={`${id}-q-${question}`} label={copy.questions[question]}>
                  <input
                    id={`${id}-q-${question}`}
                    className="input"
                    maxLength={300}
                    value={values.answers[question] ?? ''}
                    onChange={(e) => setValue('answers', { ...values.answers, [question]: e.target.value })}
                  />
                </Field>
              ))}
            </Group>
            <Group title={f.sections.contact} hint={f.contactNote}>
              <div className="form-row">
                {text('instagram', { placeholder: f.instagramPlaceholder, maxLength: 300 })}
                {text('linkedin', { placeholder: f.linkedinPlaceholder, maxLength: 300 })}
              </div>
              <div className="form-row">
                {text('email', { type: 'email', maxLength: 254 })}
                {text('phone', { type: 'tel', maxLength: 40 })}
              </div>
            </Group>
          </>
        )}

        {kind !== 'member' && (
          <Group title={kind === 'alumni' ? f.sections.today : f.sections.organization}>
            <div className="form-row">
              {text('headline', { placeholder: f.headlinePlaceholder })}
              {orgSelect()}
            </div>
            {text('city', { maxLength: 80 })}
            {!account && tagPicker('industries')}
            {tagPicker('interests', kind === 'alumni' ? f.expertise : undefined)}
          </Group>
        )}

        {/* Everyone can be asked for something; only filled by those who can really help (decided 2026-12-09). */}
        {shows('openFor') && (
          <Group title={f.sections.openFor} hint={own ? f.openForHint : f.openForHintOther}>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={f.sections.openFor}>
              {OPEN_FOR.map((item) => (
                <ToggleChip
                  key={item}
                  pressed={values.openFor.includes(item)}
                  onClick={() => setValue('openFor', toggle(values.openFor, item))}
                >
                  {copy.openFor[item]}
                </ToggleChip>
              ))}
            </div>
          </Group>
        )}

        {kind === 'alumni' && (
          <>
            <Group title={f.sections.igniteTime}>
              <div className="form-row">
                <Field id={`${id}-igniteFrom`} label={f.igniteFrom}>
                  <input
                    id={`${id}-igniteFrom`}
                    type="number"
                    min="2000"
                    max="2100"
                    className="input"
                    value={values.igniteFrom}
                    onChange={set('igniteFrom')}
                  />
                </Field>
                <Field id={`${id}-igniteTo`} label={f.igniteTo}>
                  <input
                    id={`${id}-igniteTo`}
                    type="number"
                    min="2000"
                    max="2100"
                    className="input"
                    value={values.igniteTo}
                    onChange={set('igniteTo')}
                  />
                </Field>
              </div>
              {text('igniteRole')}
              {area('engagement', { maxLength: 300, rows: 2 })}
            </Group>
            <Group title={f.sections.extra}>
              {area('about')}
              {text('major', { maxLength: 100 })}
              <div className="field">
                <span className="field-label">{f.career}</span>
                <div className="flex flex-col gap-2">
                  {values.career.map((step, index) => (
                    <div key={index} className="flex gap-2">
                      <input
                        className="input"
                        value={step}
                        maxLength={160}
                        placeholder={f.careerPlaceholder}
                        aria-label={`${f.career} ${index + 1}`}
                        onChange={(e) =>
                          setValue(
                            'career',
                            values.career.map((item, i) => (i === index ? e.target.value : item)),
                          )
                        }
                      />
                      <button
                        type="button"
                        aria-label={f.removeLine}
                        className={TOOL_BUTTON}
                        onClick={() =>
                          setValue(
                            'career',
                            values.career.filter((_, i) => i !== index),
                          )
                        }
                      >
                        <X aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  {values.career.length < 10 && (
                    <button
                      type="button"
                      className={`${TOOL_BUTTON} self-start`}
                      onClick={() => setValue('career', [...values.career, ''])}
                    >
                      <Plus aria-hidden="true" className="h-4 w-4" />
                      {f.addLine}
                    </button>
                  )}
                </div>
              </div>
              {tagPicker('hobbies')}
              {area('seeking', { maxLength: 300, rows: 2 })}
            </Group>
          </>
        )}

        {kind !== 'member' && (
          <Group title={f.sections.contact}>
            <div className="form-row">
              {text('email', { type: 'email', maxLength: 254 })}
              {text('phone', { type: 'tel', maxLength: 40 })}
            </div>
            <div className="form-row">
              {text('linkedin', { placeholder: f.linkedinPlaceholder, maxLength: 300 })}
              {shows('website') && text('website', { maxLength: 300 })}
            </div>
            {shareSwitch}
          </Group>
        )}

        {kind !== 'member' && (!account || care) && (
          <>
            <Group title={f.sections.origin}>
              {crm &&
                !account &&
                area('source', { required: kind === 'external', maxLength: 500, rows: 2, hint: f.sourceHint })}
              <div className="form-row">
                <Field id={`${id}-introducedBy`} label={f.introducedBy}>
                  <PersonPicker
                    id={`${id}-introducedBy`}
                    people={pickerPeople}
                    value={values.introducedBy}
                    onChange={(value) => setValue('introducedBy', value)}
                    copy={pickerCopy}
                  />
                </Field>
                <Field id={`${id}-introducedOn`} label={f.introducedOn}>
                  <input
                    id={`${id}-introducedOn`}
                    type="date"
                    className="input"
                    value={values.introducedOn}
                    onChange={set('introducedOn')}
                  />
                </Field>
              </div>
            </Group>
            {crm && (
              <Group title={f.sections.care}>
                <Field id={`${id}-owners`} label={f.owners}>
                  <PersonPicker
                    id={`${id}-owners`}
                    multiple
                    people={crmMembers}
                    value={values.owners}
                    onChange={(value) => setValue('owners', value)}
                    copy={pickerCopy}
                  />
                </Field>
                {text('nextStep', { maxLength: 300 })}
                {kind === 'external' && area('about', { label: f.note })}
              </Group>
            )}
          </>
        )}

        {kind === 'alumni' && shows('answers') && (
          <details className="rounded-lg border border-border">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium">{f.sections.memberPast}</summary>
            <div className="box-border flex flex-col gap-3 px-4 pb-4">
              {QUESTIONS.map((question) => (
                <Field key={question} id={`${id}-q-${question}`} label={copy.questions[question]}>
                  <input
                    id={`${id}-q-${question}`}
                    className="input"
                    maxLength={300}
                    value={values.answers?.[question] ?? ''}
                    onChange={(e) => setValue('answers', { ...values.answers, [question]: e.target.value })}
                  />
                </Field>
              ))}
            </div>
          </details>
        )}

        <Group
          title={f.sections.public}
          hint={
            !decides
              ? f.decidedByOwner
              : kind === 'member'
                ? own
                  ? f.memberPublicHintOwn
                  : f.memberPublicHint
                : own
                  ? f.publicHintOwn
                  : f.publicHint
          }
        >
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={f.sections.public}>
            {(kind === 'member' ? MEMBER_PUBLIC_LEVELS : PUBLIC_LEVELS).map((level) => (
              <label key={level} className={`choice items-start ${!decides ? 'choice-disabled' : ''}`}>
                <input
                  type="radio"
                  name={`${id}-public`}
                  checked={values.publicLevel === level}
                  disabled={!decides && !(viewer.role === 'admin' && level === 'hidden')}
                  onChange={() => setValue('publicLevel', level)}
                />
                <span>
                  {(kind === 'member' ? f.memberPublicLevels : f.publicLevels)[level]}
                  <span className="block text-sm text-fg-muted">
                    {(kind === 'member' ? f.memberPublicLevelHints : f.publicLevelHints)[level]}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {shows('portrait') && (
            <fieldset className="fieldset gap-2 border-0 p-0" aria-describedby={`${id}-portrait-hint`}>
              <legend className="mb-1 text-sm">{f.portrait}</legend>
              <p id={`${id}-portrait-hint`} className="form-note">
                {f.portraitHint}
              </p>
              <div className="grid max-h-72 grid-cols-4 gap-2 overflow-y-auto p-1 sm:grid-cols-6">
                {['', ...portraitOrder].map((number) => (
                  <label
                    key={number || 'none'}
                    className="relative flex aspect-[6/7] cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-border text-sm text-fg-muted has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus has-[:checked]:ring-4 has-[:checked]:ring-primary"
                  >
                    <input
                      type="radio"
                      name={`${id}-portrait`}
                      className="sr-only"
                      checked={values.portrait === number}
                      disabled={!decides}
                      onChange={() => setValue('portrait', number)}
                    />
                    {number ? (
                      <img
                        src={ctx.portraits[number].src}
                        alt={fill(f.portraitOption, { number })}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      f.portraitNone
                    )}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {kind === 'member' && values.publicLevel === 'first' && person?.position === 'teamlead' && (
            <label className={`choice ${!decides ? 'choice-disabled' : ''}`}>
              <input
                type="checkbox"
                checked={values.publicTeamlead}
                disabled={!decides}
                onChange={(e) => setValue('publicTeamlead', e.target.checked)}
              />
              {f.publicTeamlead}
            </label>
          )}
          {kind !== 'member' &&
            (values.publicLevel === 'text' || values.publicLevel === 'full') &&
            area('publicText', { maxLength: 500, rows: 3, hint: f.publicTextHint })}
          {values.publicLevel !== 'hidden' &&
            !own &&
            decides &&
            text('publicNote', { maxLength: 300, placeholder: f.publicNotePlaceholder })}
        </Group>

        {asksConsent && (
          <label className="choice">
            <input type="checkbox" checked={listed} required onChange={(e) => setListed(e.target.checked)} />
            {f.listed}
          </label>
        )}
      </div>

      {error && (
        <p className="form-error">{error === 'noType' ? f.noType : (copy.results[error] ?? copy.results.error)}</p>
      )}
      <div className="flex flex-wrap justify-end gap-2 border-0 border-t border-solid border-border pt-4">
        <button type="button" className={TOOL_BUTTON} onClick={() => dialogRef.current.close()}>
          {f.cancel}
        </button>
        <button type="submit" className={PRIMARY_BUTTON} disabled={busy || (adding && !name)}>
          {busy ? f.busy : adding ? f.create : f.save}
        </button>
      </div>
    </FormDialog>
  )
}
