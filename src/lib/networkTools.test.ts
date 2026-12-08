import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ToolError } from './mcp.ts'
import type { EntryFields, EventFields, OrgFields, PersonFields, Viewer } from './network.ts'
import { networkTools, type NetworkToolStore, type ToolOrg, type ToolPerson } from './networkTools.ts'

const me = 'a'.repeat(24)
const other = 'b'.repeat(24)
const now = Date.parse('2026-12-08T10:00:00.000Z')
const contactId = '11111111-1111-4111-8111-111111111111'
const orgId = '22222222-2222-4222-8222-222222222222'
const eventId = '33333333-3333-4333-8333-333333333333'

const leadViewer: Viewer = { id: me, role: 'member', position: 'teamlead', team: 'ignite-relations' }
const relationsViewer: Viewer = { id: me, role: 'member', position: 'member', team: 'ignite-relations' }
const plainViewer: Viewer = { id: me, role: 'member', position: 'member', team: 'ignite-marketing' }

const person = (overrides: Partial<ToolPerson>): ToolPerson => ({
  id: `m-${me}`,
  kind: 'member',
  firstName: 'Noah',
  lastName: 'Beispiel',
  self: false,
  account: true,
  team: '',
  contactLocked: false,
  semester: null,
  lastContact: '',
  expiresOn: '',
  changedAt: '2026-12-01T10:00:00.000Z',
  mayEdit: false,
  ...overrides,
})

const org = (overrides: Partial<ToolOrg> = {}): ToolOrg => ({
  id: orgId,
  name: 'Lüneburger Gründerhaus GmbH',
  relations: ['startup'],
  status: 'talking',
  website: '',
  email: '',
  linkedin: '',
  instagram: '',
  founded: null,
  city: 'Lüneburg',
  about: '',
  partnership: '',
  partnershipUrl: '',
  partnerSince: null,
  tags: [],
  ...overrides,
})

const people = () => [
  person({ self: true, team: 'ignite-relations', position: 'member', tags: ['seed-skills-programmieren'], mayEdit: true }),
  person({ id: `m-${other}`, firstName: 'Lisa', lastName: 'Lehmann', team: 'ignite-hr', position: 'teamlead' }),
  person({
    id: contactId,
    kind: 'external',
    account: false,
    firstName: 'Max',
    lastName: 'Müller',
    headline: 'Gründer',
    organizationId: orgId,
    email: 'max@example.com',
    owners: [other],
    introducedBy: `m-${other}`,
    source: 'Pitch Night',
    nextStep: 'Deck schicken',
    entries: [{ type: 'meeting', date: '2026-11-30', text: 'Kaffee', by: other }],
    mayEdit: true,
  }),
]

function setup(viewer = leadViewer, overrides: Partial<NetworkToolStore> = {}) {
  const calls: {
    created?: [string, Partial<PersonFields>]
    saved?: [string, Record<string, unknown>]
    entry?: [string, EntryFields]
    completed?: [string, string]
    org?: [string | null, Partial<OrgFields>]
    event?: [string | null, Partial<EventFields>]
    link?: unknown
    tags: [string, string][]
  } = { tags: [] }
  const store: NetworkToolStore = {
    state: async () => ({
      people: people(),
      orgs: [org()],
      tags: [
        { id: 'seed-skills-programmieren', category: 'skills', label: 'Programmieren' },
        { id: 'seed-interests-nachhaltigkeit', category: 'interests', label: 'Nachhaltigkeit' },
        { id: 'seed-industries-nachhaltigkeit', category: 'industries', label: 'Nachhaltigkeit' },
      ],
      events: [
        {
          id: eventId,
          title: 'Pitch Night',
          day: '2026-11-20',
          time: '',
          place: 'Hörsaal 1',
          url: '',
          about: '',
          people: [{ personId: contactId, role: 'jury' }],
        },
      ],
    }),
    createPerson: async (kind, fields) => {
      calls.created = [kind, fields]
      return { code: 'saved', id: 'new-person' }
    },
    savePerson: async (id, patch) => {
      calls.saved = [id, patch]
      return { code: 'saved', id }
    },
    addEntry: async (id, entry) => {
      calls.entry = [id, entry]
      return true
    },
    completeNextStep: async (id, day) => {
      calls.completed = [id, day]
      return true
    },
    saveOrg: async (id, fields) => {
      calls.org = [id, fields]
      return { id: id ?? 'new-org' }
    },
    saveEvent: async (id, fields) => {
      calls.event = [id, fields]
      return { id: id ?? 'new-event' }
    },
    linkEvent: async (link) => {
      calls.link = link
      return 'saved'
    },
    createTag: async (category, label) => {
      calls.tags.push([category, label])
      return { id: `new-${label}` }
    },
    ...overrides,
  }
  const tools = networkTools(viewer, store, () => now)
  const run = (name: string, args: Record<string, unknown> = {}) => {
    const tool = tools.find((item) => item.name === name)
    assert.ok(tool, `tool ${name}`)
    return tool.run(args)
  }
  return { tools, calls, run }
}

const rejects = (promise: Promise<unknown>, pattern: RegExp) =>
  assert.rejects(promise, (err: unknown) => err instanceof ToolError && pattern.test(err.message))

test('only admins, the board and teamleads get the tools that write for others', () => {
  const names = (viewer: Viewer) => setup(viewer).tools.map((tool) => tool.name)
  const ownOnly = ['find_people', 'get_person', 'find_organizations', 'network_events', 'list_tags', 'update_person']
  assert.deepEqual(names(plainViewer), ownOnly)
  assert.deepEqual(names(relationsViewer), ownOnly, 'a CRM team member without a lead position')
  assert.ok(names(leadViewer).includes('create_contact'))
  assert.ok(names({ ...plainViewer, position: 'board', team: '' }).includes('log_contact'))
  assert.ok(names({ ...plainViewer, role: 'admin' }).includes('add_to_event'))
  for (const tool of setup().tools) assert.ok(!/delete|remove/.test(tool.name), tool.name)
})

test('find_people matches every word across name and organisation and marks the member', async () => {
  const { run } = setup()
  const { people: found } = (await run('find_people', { query: 'max gründerhaus' })) as { people: unknown[] }
  assert.deepEqual(found, [
    {
      person_id: contactId,
      name: 'Max Müller',
      kind: 'external',
      headline: 'Gründer',
      organization: 'Lüneburger Gründerhaus GmbH',
    },
  ])
  const own = (await run('find_people', { kind: 'member', query: 'noah' })) as { people: Record<string, unknown>[] }
  assert.deepEqual(own.people[0], {
    person_id: `m-${me}`,
    name: 'Noah Beispiel',
    kind: 'member',
    team: 'ignite-relations',
    position: 'member',
    you: true,
  })
})

test('get_person shows the profile as the tab does, with names for ids and the history', async () => {
  const { run } = setup()
  const profile = (await run('get_person', { person_id: contactId })) as Record<string, unknown>
  assert.equal(profile.email, 'max@example.com')
  assert.deepEqual(profile.organization, { organization_id: orgId, name: 'Lüneburger Gründerhaus GmbH' })
  assert.deepEqual(profile.owners, [{ member_id: other, name: 'Lisa Lehmann' }])
  assert.deepEqual(profile.introduced_by, { person_id: `m-${other}`, name: 'Lisa Lehmann' })
  assert.deepEqual(profile.history, [{ type: 'meeting', date: '2026-11-30', text: 'Kaffee', by: 'Lisa Lehmann' }])
  assert.deepEqual(profile.events, [{ event_id: eventId, title: 'Pitch Night', day: '2026-11-20', role: 'jury' }])
  assert.ok(!('phone' in profile), 'empty fields stay out')

  const own = (await run('get_person')) as Record<string, unknown>
  assert.equal(own.person_id, `m-${me}`)
  assert.deepEqual(own.tags, [{ label: 'Programmieren', category: 'skills' }])
  await rejects(run('get_person', { person_id: 'nobody' }), /nicht gefunden/)
})

test('update_person changes the own profile and resolves tag names', async () => {
  const { run, calls } = setup(plainViewer)
  const answer = await run('update_person', {
    semester: 5,
    answers: { motto: 'Einfach machen' },
    add_tags: [{ label: 'nachhaltigkeit', category: 'interests' }, { label: 'Kochen', category: 'hobbies' }],
    remove_tags: [{ label: 'Programmieren' }],
  })
  assert.deepEqual(answer, { updated: true, person_id: `m-${me}` })
  assert.deepEqual(calls.saved, [
    `m-${me}`,
    {
      semester: 5,
      answers: { motto: 'Einfach machen' },
      tags: ['seed-interests-nachhaltigkeit', 'new-Kochen'],
    },
  ])
  assert.deepEqual(calls.tags, [['hobbies', 'Kochen']])
})

test('update_person explains what it cannot do instead of dropping it', async () => {
  const { run, calls } = setup(plainViewer)
  const crmMember = setup(relationsViewer)
  await rejects(crmMember.run('update_person', { person_id: contactId, next_step: 'Anrufen' }), /nur Teamleads/)
  await rejects(run('update_person', { person_id: `m-${other}`, headline: 'Chefin' }), /nur Teamleads/)
  await rejects(setup().run('update_person', { person_id: `m-${other}`, headline: 'Chefin' }), /pflegen es selbst/)
  await rejects(run('update_person', { about: 'Hallo' }), /about gibt es bei Mitgliedern nicht/)
  await rejects(run('update_person', { member_since: '03/2025' }), /member_since ist ungültig\. Dabei seit, YYYY-MM/)
  await rejects(run('update_person', { add_tags: [{ label: 'Nachhaltigkeit' }] }), /mehreren Kategorien/)
  await rejects(run('update_person', { add_tags: [{ label: 'Neu' }] }), /kein Tag/)
  await rejects(run('update_person', {}), /mindestens ein Feld/)
  assert.equal(calls.saved, undefined)
  assert.deepEqual(calls.tags, [])
})

test('update_person on a contact checks references and reports an unchanged save', async () => {
  const { run } = setup(leadViewer, { savePerson: async (id) => ({ code: 'unchanged', id }) })
  await rejects(run('update_person', { person_id: contactId, owners: [contactId] }), /owners nimmt nur aktive/)
  await rejects(run('update_person', { person_id: contactId, organization_id: 'nope' }), /Organisation nicht gefunden/)
  await rejects(run('update_person', { person_id: contactId, introduced_by: contactId }), /introduced_by/)
  assert.deepEqual(await run('update_person', { person_id: contactId, next_step: 'Deck schicken' }), {
    updated: false,
    person_id: contactId,
    note: 'Die Werte waren schon so.',
  })
})

test('create_contact needs a source, and consent for an alumnus', async () => {
  const { run, calls } = setup()
  await rejects(run('create_contact', { first_name: 'Anna' }), /source ist Pflicht|source Pflicht/)
  await rejects(run('create_contact', { kind: 'alumni', first_name: 'Anna' }), /Zustimmung/)
  await rejects(run('create_contact', { first_name: 'Anna', source: 'Messe', ignite_from: 2020 }), /bei Kontakten nicht/)
  assert.equal(calls.created, undefined)

  const answer = await run('create_contact', {
    first_name: 'Anna',
    last_name: 'Schmidt',
    source: 'Messe',
    email: 'ANNA@example.com',
    organization_id: orgId,
    owners: [other],
    tags: [{ label: 'Programmieren' }],
  })
  assert.deepEqual(answer, { created: 'Anna Schmidt', person_id: 'new-person', kind: 'external' })
  assert.deepEqual(calls.created, [
    'external',
    {
      firstName: 'Anna',
      lastName: 'Schmidt',
      source: 'Messe',
      email: 'anna@example.com',
      organizationId: orgId,
      owners: [other],
      tags: ['seed-skills-programmieren'],
    },
  ])

  await run('create_contact', { kind: 'alumni', consent: true, first_name: 'Ben', ignite_from: 2019, ignite_to: 2022 })
  assert.deepEqual(calls.created, ['alumni', { firstName: 'Ben', igniteFrom: 2019, igniteTo: 2022 }])
})

test('create_contact stops at a similar name until the member confirms', async () => {
  const { run, calls } = setup()
  const created = () => calls.created
  await rejects(
    run('create_contact', { first_name: 'Maximilian', last_name: 'Müller', source: 'Messe' }),
    new RegExp(`Max Müller \\(${contactId}\\)`),
  )
  assert.equal(created(), undefined)
  await run('create_contact', { first_name: 'Maximilian', last_name: 'Müller', source: 'Messe', even_if_similar: true })
  assert.equal(created()?.[1].firstName, 'Maximilian')
})

test('create_contact reports a duplicate address', async () => {
  const { run } = setup(leadViewer, { createPerson: async () => 'duplicate' })
  await rejects(run('create_contact', { first_name: 'Anna', source: 'Messe', email: 'max@example.com' }), /E-Mail-Adresse/)
})

test('log_contact defaults to today in Berlin and complete_next_step passes the day', async () => {
  const { run, calls } = setup()
  assert.deepEqual(await run('log_contact', { person_id: contactId, type: 'mail', text: 'Angebot geschickt' }), {
    logged: true,
    person_id: contactId,
    date: '2026-12-08',
  })
  assert.deepEqual(calls.entry, [contactId, { type: 'mail', date: '2026-12-08', text: 'Angebot geschickt' }])
  await run('complete_next_step', { person_id: contactId })
  assert.deepEqual(calls.completed, [contactId, '2026-12-08'])
  await rejects(run('log_contact', { person_id: contactId, type: 'call', text: 'x' }), /type, text/)
  const refused = setup(leadViewer, { addEntry: async () => false })
  await rejects(refused.run('log_contact', { person_id: `m-${other}`, type: 'note', text: 'x' }), /Kontakten und Alumni/)
})

test('organisations are found by words, created after a similarity check and changed by field', async () => {
  const { run, calls } = setup()
  const { organizations } = (await run('find_organizations', { query: 'gründerhaus lüneburg' })) as {
    organizations: Record<string, unknown>[]
  }
  assert.deepEqual(organizations, [
    {
      organization_id: orgId,
      name: 'Lüneburger Gründerhaus GmbH',
      relations: ['startup'],
      status: 'talking',
      city: 'Lüneburg',
    },
  ])
  await rejects(run('create_organization', { name: 'Lüneburger Gründerhaus' }), /Ähnliche Organisationen/)
  assert.deepEqual(await run('create_organization', { name: 'Startup Port', relations: ['initiative'] }), {
    created: 'Startup Port',
    organization_id: 'new-org',
  })
  assert.deepEqual(calls.org, [null, { name: 'Startup Port', relations: ['initiative'] }])

  await run('update_organization', { organization_id: orgId, status: 'partner', partner_since: 2026 })
  assert.deepEqual(calls.org, [orgId, { status: 'partner', partnerSince: 2026 }])
  await rejects(run('update_organization', { organization_id: orgId, name: '' }), /name ist ungültig/)
  await rejects(run('update_organization', { organization_id: 'nope', city: 'Hamburg' }), /Organisation nicht gefunden/)
})

test('network events are listed newest first, created, changed and linked to people', async () => {
  const { run, calls } = setup()
  const { events } = (await run('network_events')) as { events: Record<string, unknown>[] }
  assert.deepEqual(events[0].people, [{ person_id: contactId, name: 'Max Müller', role: 'jury' }])

  await rejects(run('create_network_event', { title: 'Demo Day' }), /title und day/)
  await rejects(run('create_network_event', { title: 'Demo Day', day: '2026-12-12', time: '7 Uhr' }), /time ist ungültig/)
  assert.deepEqual(await run('create_network_event', { title: 'Demo Day', day: '2026-12-12', time: '18:00' }), {
    created: 'Demo Day',
    event_id: 'new-event',
  })
  await run('update_network_event', { event_id: eventId, place: 'Libeskind-Bau' })
  assert.deepEqual(calls.event, [eventId, { place: 'Libeskind-Bau' }])

  await run('add_to_event', { event_id: eventId, person_id: `m-${other}`, role: 'orga' })
  assert.deepEqual(calls.link, { eventId, personId: `m-${other}`, role: 'orga' })
  const unknown = setup(leadViewer, { linkEvent: async () => 'unknown' })
  await rejects(unknown.run('add_to_event', { event_id: eventId, person_id: 'x', role: 'guest' }), /nicht gefunden/)
})
