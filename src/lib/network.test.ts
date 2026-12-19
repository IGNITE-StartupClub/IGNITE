import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  allowedPatch,
  byName,
  currentSemester,
  filterPeople,
  groupPeople,
  isCrm,
  mayCreate,
  mayDecide,
  mayDelete,
  mayDeleteRecord,
  mayEdit,
  mayReinstate,
  mayRetire,
  exportTable,
  EXPORT_COLUMNS,
  seesContact,
  monthLabel,
  NO_FILTERS,
  parseEntry,
  parseNewPerson,
  ORG_RELATIONS,
  parseOrg,
  addMonths,
  careOf,
  similarPeople,
  similarOrgs,
  parseEvent,
  parseEventLink,
  PERSON_RELATIONS,
  personRelations,
  RELATIONS,
  parsePersonPatch,
  parsePersonSave,
  parseTag,
  mayPickPortrait,
  portraitCaption,
  studyName,
  publicView,
  storedPublicLevel,
  seedTagId,
  semesterStartsBetween,
  tagKey,
  viewFor,
  type ListedPerson,
  type Viewer,
} from './network.ts'

const member: Viewer = { id: 'm1', role: 'member', position: 'member', team: 'ignite-hr' }
const teamlead: Viewer = { id: 'm2', role: 'member', position: 'teamlead', team: 'ignite-marketing' }
const board: Viewer = { id: 'm3', role: 'member', position: 'board' }
const admin: Viewer = { id: 'm4', role: 'admin', position: 'member' }
const alumnus: Viewer = { id: 'm5', role: 'member', position: 'alumni', team: 'ignite-relations' }
const finance: Viewer = { id: 'm6', role: 'member', position: 'member', team: 'ignite-finance-legal' }
const relations: Viewer = { id: 'm7', role: 'member', position: 'member', team: 'ignite-relations' }

test('the CRM teams are Finance & Legal, Relations, the board, teamleads and admins', () => {
  assert.equal(isCrm(finance), true)
  assert.equal(isCrm(relations), true)
  assert.equal(isCrm(board), true)
  assert.equal(isCrm(teamlead), true)
  assert.equal(isCrm(admin), true)
  assert.equal(isCrm(member), false)
  assert.equal(isCrm(alumnus), false)
  assert.equal(mayCreate(member), false)
  assert.equal(mayCreate(finance), true)
})

test('a new external contact needs a first name and where we know them from', () => {
  assert.equal(parseNewPerson({ kind: 'external', firstName: 'Anna' }), null)
  assert.equal(parseNewPerson({ kind: 'external', source: 'Pitch Night' }), null)
  const parsed = parseNewPerson({
    kind: 'external',
    firstName: ' Anna ',
    lastName: 'Beispiel',
    source: 'Pitch Night',
    relations: ['supporter'],
  })
  assert.deepEqual(parsed, {
    kind: 'external',
    fields: { firstName: 'Anna', lastName: 'Beispiel', source: 'Pitch Night', relations: ['supporter'] },
  })
  assert.equal(parseNewPerson({ kind: 'member', firstName: 'Anna' }), null)
  assert.equal(parseNewPerson({ kind: 'alumni', firstName: 'Ben' }), null)
  assert.ok(parseNewPerson({ kind: 'alumni', firstName: 'Ben', listed: true }))
})

test('patches only take the fields of the kind and valid values', () => {
  assert.equal(parsePersonPatch({ team: 'ignite-hr' }, 'external'), null)
  assert.equal(parsePersonPatch({ source: 'x' }, 'member'), null)
  assert.deepEqual(parsePersonPatch({ semester: '3' }, 'member'), { semester: 3 })
  assert.equal(parsePersonPatch({ semester: 0 }, 'member'), null)
  assert.equal(parsePersonPatch({ memberSince: '2025-13' }, 'member'), null)
  assert.deepEqual(parsePersonPatch({ memberSince: '2025-03' }, 'member'), { memberSince: '2025-03' })
  assert.equal(parsePersonPatch({ answers: { unknown: 'x' } }, 'member'), null)
  assert.deepEqual(parsePersonPatch({ answers: { motto: ' Läuft ' } }, 'member'), { answers: { motto: 'Läuft' } })
  assert.equal(parsePersonPatch({ igniteFrom: 2022, igniteTo: 2020 }, 'alumni'), null)
  assert.equal(parsePersonPatch({}, 'member'), null)
  assert.equal(parsePersonPatch({ firstName: '' }, 'member'), null)
})

test('contact links are checked and normalised', () => {
  assert.deepEqual(parsePersonPatch({ linkedin: 'linkedin.com/in/anna' }, 'member'), {
    linkedin: 'https://linkedin.com/in/anna',
  })
  assert.equal(parsePersonPatch({ linkedin: 'https://evil.com/linkedin.com' }, 'member'), null)
  assert.deepEqual(parsePersonPatch({ instagram: '@anna.b' }, 'member'), {
    instagram: 'https://www.instagram.com/anna.b/',
  })
  assert.deepEqual(parsePersonPatch({ website: 'fairtrail.de' }, 'external'), { website: 'https://fairtrail.de/' })
  assert.equal(parsePersonPatch({ website: 'https://user:pw@fairtrail.de' }, 'external'), null)
  assert.equal(parsePersonPatch({ email: 'no-address' }, 'member'), null)
  assert.equal(parsePersonPatch({ phone: '+49 (0) 123-45' }, 'member')?.phone, '+49 (0) 123-45')
})

test('sharing, public levels and the kind are parsed', () => {
  assert.deepEqual(parsePersonPatch({ contactShared: true, publicLevel: 'text', publicText: 'Hallo' }, 'external'), {
    contactShared: true,
    publicLevel: 'text',
    publicText: 'Hallo',
  })
  assert.equal(parsePersonPatch({ publicLevel: 'everything' }, 'external'), null)
  assert.equal(parsePersonPatch({ contactShared: 'yes' }, 'external'), null)
  assert.equal(parsePersonPatch({ contactShared: true }, 'member'), null)
  assert.deepEqual(parsePersonPatch({ kind: 'alumni' }, 'external'), { kind: 'alumni' })
  assert.equal(parsePersonPatch({ kind: 'member' }, 'external'), null)
  assert.deepEqual(parsePersonPatch({ relations: ['investor'] }, 'alumni'), { relations: ['investor'] })
  assert.equal(parsePersonPatch({ introducedBy: 'p-1' }, 'member'), null)
})

const contact = { kind: 'external' as const, memberId: null, createdBy: 'm6' }
const alumniByHand = { kind: 'alumni' as const, memberId: null, createdBy: 'm6' }
const ownProfile = { kind: 'member' as const, memberId: 'm1', createdBy: 'm1' }
const alumniLogin = { kind: 'alumni' as const, memberId: 'm5', createdBy: 'm5' }

test('who edits and deletes whom', () => {
  assert.equal(mayEdit(contact, relations), true)
  assert.equal(mayEdit(contact, teamlead), true)
  assert.equal(mayEdit(contact, member), false)
  assert.equal(mayEdit(contact, alumnus), false)
  assert.equal(mayEdit(alumniByHand, finance), true)
  assert.equal(mayEdit(alumniByHand, member), false)
  assert.equal(mayEdit(ownProfile, member), true)
  // The CRM teams keep every profile, active members' too (decided 2026-12-09).
  assert.equal(mayEdit(ownProfile, board), true)
  assert.equal(mayEdit(ownProfile, admin), true)
  assert.equal(mayEdit(ownProfile, alumnus), false)
  assert.equal(mayEdit(alumniLogin, alumnus), true)
  assert.equal(mayEdit(alumniLogin, relations), true)
  assert.equal(mayEdit(alumniLogin, teamlead), true)
  assert.equal(mayEdit(alumniLogin, member), false)
  assert.equal(mayEdit(ownProfile, relations), true)
  assert.equal(mayEdit(ownProfile, { ...member, id: 'm9' }), false)
  assert.equal(mayDelete(contact, finance), true)
  assert.equal(mayDelete(contact, relations), false)
  assert.equal(mayDelete(contact, admin), true)
  assert.equal(mayDelete(ownProfile, admin), false)
})

test('deleting needs the CRM teams: whoever added a record loses the right when they leave them', () => {
  const movedOn: Viewer = { ...finance, team: 'ignite-hr' }
  const retired: Viewer = { ...finance, position: 'alumni' }
  assert.equal(mayDelete(contact, movedOn), false)
  assert.equal(mayDelete(contact, retired), false)
  assert.equal(mayDelete(alumniByHand, finance), true)
  assert.equal(mayDeleteRecord('m6', finance), true)
  assert.equal(mayDeleteRecord('m6', movedOn), false)
  assert.equal(mayDeleteRecord('m6', retired), false)
  assert.equal(mayDeleteRecord('m6', relations), false)
  assert.equal(mayDeleteRecord('m6', admin), true)
})

test('teamleads and the board delete what others added, but no accounts', () => {
  assert.equal(mayDelete(contact, teamlead), true)
  assert.equal(mayDelete(alumniByHand, teamlead), true)
  assert.equal(mayDelete(ownProfile, teamlead), false)
  assert.equal(mayDelete(alumniLogin, teamlead), false)
  assert.equal(mayDeleteRecord('m6', teamlead), true)
  assert.equal(mayDeleteRecord('m6', { ...teamlead, position: 'alumni' }), false)
  assert.equal(mayDeleteRecord('m6', board), true)
  assert.equal(mayDelete(contact, board), true)
  assert.equal(mayDelete(ownProfile, board), false)
})

test('a contact becomes an alumnus only with consent', () => {
  assert.equal(parsePersonSave({ kind: 'alumni', igniteFrom: 2020 }, 'external', true), null)
  assert.equal(parsePersonSave({ kind: 'alumni', listed: false }, 'external', true), null)
  assert.deepEqual(parsePersonSave({ kind: 'alumni', listed: true, igniteFrom: 2020 }, 'external', true), {
    patch: { kind: 'alumni', igniteFrom: 2020 },
    becomesAlumni: true,
  })
  assert.deepEqual(parsePersonSave({ kind: 'external', source: 'Messe' }, 'alumni', true), {
    patch: { kind: 'external', source: 'Messe' },
    becomesAlumni: false,
  })
  assert.equal(parsePersonSave({ headline: 'CEO', listed: true }, 'external', true), null)
  assert.deepEqual(parsePersonSave({ headline: 'CEO' }, 'external', true), {
    patch: { headline: 'CEO' },
    becomesAlumni: false,
  })
  // Accounts keep their kind; the alumni fields of a contact stay unknown without the switch.
  assert.equal(parsePersonSave({ igniteFrom: 2020 }, 'external', true), null)
  assert.equal(parsePersonSave({ kind: 'alumni', listed: true }, 'member', false), null)
})

test('the person and the CRM teams decide on sharing and the website', () => {
  assert.equal(mayDecide(contact, finance), true)
  assert.equal(mayDecide(contact, relations), true)
  assert.equal(mayDecide(contact, member), false)
  assert.equal(mayDecide(contact, alumnus), false)
  assert.equal(mayDecide(contact, admin), true)
  assert.equal(mayDecide(ownProfile, member), true)
  assert.equal(mayDecide(ownProfile, admin), true)
  assert.equal(mayDecide(ownProfile, relations), true)
  assert.equal(mayDecide(ownProfile, { ...member, id: 'm9' }), false)
  assert.equal(mayDecide(alumniLogin, relations), true)
  assert.equal(mayDecide(alumniLogin, teamlead), true)
  assert.equal(mayDecide(alumniLogin, member), false)
  assert.equal(mayDecide(alumniLogin, admin), true)
})

test('the CRM teams move members to the alumni and back, never themselves', () => {
  const other = { kind: 'member' as const, memberId: 'm8', createdBy: 'm8' }
  assert.equal(mayRetire(other, relations), true)
  assert.equal(mayRetire(other, teamlead), true)
  assert.equal(mayRetire(other, member), false)
  assert.equal(mayRetire(other, alumnus), false)
  assert.equal(mayRetire(ownProfile, member), false)
  assert.equal(mayRetire({ ...other, memberId: relations.id }, relations), false)
  assert.equal(mayRetire(alumniLogin, relations), false)
  assert.equal(mayRetire(alumniByHand, relations), false)
  assert.equal(mayReinstate(alumniLogin, relations), true)
  assert.equal(mayReinstate(alumniLogin, member), false)
  assert.equal(mayReinstate(other, relations), false)
  assert.equal(mayReinstate(alumniByHand, relations), false)
})

test('birthday and "Ansprechbar für" are parsed for the right kinds', () => {
  assert.deepEqual(parsePersonPatch({ birthday: '2001-03-24' }, 'member'), { birthday: '2001-03-24' })
  assert.deepEqual(parsePersonPatch({ birthday: '' }, 'alumni'), { birthday: '' })
  assert.equal(parsePersonPatch({ birthday: '2001-02-30' }, 'member'), null)
  assert.equal(parsePersonPatch({ birthday: '1899-12-31' }, 'member'), null)
  assert.equal(parsePersonPatch({ birthday: '2999-01-01' }, 'member'), null)
  assert.equal(parsePersonPatch({ birthday: '2001-03-24' }, 'external'), null)
  for (const kind of ['member', 'alumni', 'external'] as const)
    assert.deepEqual(parsePersonPatch({ openFor: ['pitch', 'mentoring'] }, kind), { openFor: ['mentoring', 'pitch'] })
  assert.equal(parsePersonPatch({ openFor: ['anything'] }, 'member'), null)
})

test('mail and phone reach plain members only when shared', () => {
  assert.equal(seesContact(contact, member), false)
  assert.equal(seesContact({ ...contact, contactShared: true }, member), true)
  assert.equal(seesContact(contact, relations), true)
  assert.equal(seesContact(contact, board), true)
  assert.equal(seesContact(contact, alumnus), false)
  assert.equal(seesContact(ownProfile, alumnus), true)
  assert.equal(seesContact(alumniLogin, member), false)
  assert.equal(seesContact(alumniLogin, alumnus), true)
})

test('a patch keeps to what the editor may write', () => {
  assert.deepEqual(allowedPatch({ nextStep: 'Anrufen', headline: 'CEO' }, contact, relations), {
    nextStep: 'Anrufen',
    headline: 'CEO',
  })
  assert.deepEqual(allowedPatch({ contactShared: true, publicLevel: 'full' }, contact, relations), {
    contactShared: true,
    publicLevel: 'full',
  })
  assert.deepEqual(allowedPatch({ contactShared: true }, contact, member), {})
  assert.deepEqual(allowedPatch({ contactShared: true, publicLevel: 'full' }, contact, finance), {
    contactShared: true,
    publicLevel: 'full',
  })
  assert.deepEqual(allowedPatch({ kind: 'external', nextStep: 'x', publicLevel: 'name' }, alumniLogin, alumnus), {
    publicLevel: 'name',
  })
  assert.deepEqual(
    allowedPatch({ nextStep: 'Melden', introducedBy: 'p-1', kind: 'external' }, alumniLogin, relations),
    { nextStep: 'Melden', introducedBy: 'p-1' },
  )
  assert.deepEqual(
    allowedPatch({ contactShared: true, publicLevel: 'name', publicNote: 'per Mail' }, alumniLogin, relations),
    {
      contactShared: true,
      publicLevel: 'name',
      publicNote: 'per Mail',
    },
  )
  assert.deepEqual(allowedPatch({ contactShared: true }, alumniLogin, member), {})
  assert.deepEqual(allowedPatch({ introducedBy: 'p-1' }, ownProfile, member), {})
  assert.deepEqual(allowedPatch({ publicLevel: 'full' }, ownProfile, admin), { publicLevel: 'full' })
  assert.deepEqual(allowedPatch({ publicLevel: 'full' }, ownProfile, { ...member, id: 'm9' }), {})
})

test('the view empties unshared mail and phone and keeps the CRM side to the CRM teams', () => {
  const person = {
    ...contact,
    firstName: 'Anna',
    phone: '123',
    email: 'a@b.de',
    linkedin: 'https://linkedin.com/in/a',
    nextStep: 'Anrufen',
    source: 'Messe',
    entries: [],
  }
  const seen = viewFor(person, member)
  assert.equal(seen.phone, '')
  assert.equal(seen.email, '')
  assert.equal(seen.linkedin, 'https://linkedin.com/in/a')
  assert.equal(seen.contactLocked, true)
  assert.equal('nextStep' in seen, false)
  assert.equal('entries' in seen, false)
  const crm = viewFor(person, relations)
  assert.equal(crm.phone, '123')
  assert.equal(crm.nextStep, 'Anrufen')
  assert.equal(crm.contactLocked, false)
  assert.equal(viewFor({ ...person, contactShared: true }, member).email, 'a@b.de')
  assert.equal(viewFor({ ...contact, firstName: 'B', email: '' }, member).contactLocked, false)
})

test('the note on a contact stays with the CRM teams, the text of an alumnus is for all', () => {
  const note = { ...contact, firstName: 'Anna', about: 'Will erst im Herbst sponsern' }
  assert.equal('about' in viewFor(note, member), false)
  assert.equal('about' in viewFor(note, alumnus), false)
  assert.equal(viewFor(note, relations).about, 'Will erst im Herbst sponsern')
  assert.equal(viewFor({ ...alumniByHand, firstName: 'Ben', about: 'Gründer' }, member).about, 'Gründer')
})

test('the public view follows the level and never carries mail or phone', () => {
  const person = {
    firstName: 'Ben',
    lastName: 'A',
    headline: 'Gründer',
    email: 'b@a.de',
    phone: '1',
    publicText: 'Hallo',
    linkedin: 'https://linkedin.com/in/b',
  }
  assert.equal(publicView(person), null)
  assert.equal(publicView({ ...person, publicLevel: 'hidden' }), null)
  assert.deepEqual(publicView({ ...person, publicLevel: 'name' }), { level: 'name', firstName: 'Ben', lastName: 'A' })
  assert.equal(publicView({ ...person, publicLevel: 'text' })?.publicText, 'Hallo')
  const full = publicView({ ...person, publicLevel: 'full' })!
  assert.equal(full.headline, 'Gründer')
  assert.equal(JSON.stringify(full).includes('b@a.de'), false)
  assert.equal('phone' in full, false)
})

test('the portrait caption names every member with name, study programme and LinkedIn as far as filled in', () => {
  const person = { firstName: 'Ben', lastName: 'A', major: 'IBAE', linkedin: 'https://linkedin.com/in/b', email: 'b@a.de' }
  assert.deepEqual(portraitCaption(person), { name: 'Ben A', study: 'International Business Administration & Entrepreneurship', linkedin: 'https://linkedin.com/in/b', showLead: true })
  assert.deepEqual(portraitCaption({ firstName: 'Ben', lastName: 'A' }), { name: 'Ben A', study: '', linkedin: '', showLead: true })
  assert.equal(JSON.stringify(portraitCaption(person)).includes('b@a.de'), false)
  assert.equal(portraitCaption({ major: 'IBAE' }), null)
})

test('members choose what stands below their portrait, with the full caption as default', () => {
  const person = { firstName: 'Ben', lastName: 'A', major: 'IBAE', linkedin: 'https://linkedin.com/in/b' }
  assert.deepEqual(portraitCaption({ ...person, publicLevel: 'first' }), { name: 'Ben', study: '', linkedin: '', showLead: false })
  assert.equal(portraitCaption({ ...person, publicLevel: 'first', publicTeamlead: true })?.showLead, true)
  assert.deepEqual(portraitCaption({ ...person, publicLevel: 'hidden' }), { name: '', study: '', linkedin: '', showLead: false })
  // Earlier choices: name only reads as first name only, everything else as the default.
  assert.equal(portraitCaption({ ...person, publicLevel: 'name' })?.name, 'Ben')
  assert.equal(portraitCaption({ ...person, publicLevel: 'profile' })?.name, 'Ben A')
  assert.equal(storedPublicLevel(undefined, 'member'), 'full')
  assert.equal(storedPublicLevel(undefined, 'alumni'), 'hidden')
  assert.equal(storedPublicLevel('first', 'external'), 'hidden')
  assert.deepEqual(parsePersonPatch({ publicLevel: 'first', publicTeamlead: true }, 'member'), { publicLevel: 'first', publicTeamlead: true })
  assert.equal(parsePersonPatch({ publicLevel: 'profile' }, 'member'), null)
  assert.equal(parsePersonPatch({ publicText: 'Hallo' }, 'member'), null)
  assert.equal(parsePersonPatch({ publicLevel: 'first' }, 'alumni'), null)
  assert.equal(publicView({ firstName: 'Ben', publicLevel: 'first' }), null)
})

test('board members stand under the board and again in their team', () => {
  const chair = { id: 'b', kind: 'member', position: 'board', team: 'ignite-hr', firstName: 'Bea' } as ListedPerson
  const plain = { id: 'p', kind: 'member', position: 'member', team: 'ignite-hr', firstName: 'Pia' } as ListedPerson
  const groups = groupPeople([chair, plain], 'team', ['ignite-hr'])
  assert.deepEqual(
    groups.map((g) => [g.key, g.people.map((p) => p.id)]),
    [
      ['board', ['b']],
      ['ignite-hr', ['b', 'p']],
    ],
  )
})

test('study programmes show one name for every spelling', () => {
  const ibae = 'International Business Administration & Entrepreneurship'
  assert.equal(studyName('IBAE'), ibae)
  assert.equal(studyName('Ibae'), ibae)
  assert.equal(studyName(' international business  administration and Entrepreneurship '), ibae)
  assert.equal(studyName('International Business Administration & Entrepreneurship; Psychologie'), `${ibae} · Psychologie`)
  assert.equal(studyName('IBAE / Psychologie'), `${ibae} · Psychologie`)
  assert.equal(studyName('Umweltwissenschaften'), 'Umweltwissenschaften')
  assert.equal(studyName(''), '')
})

test('members pick only portraits of their own team, board portraits only the board', () => {
  const marketing = { team: 'ignite-marketing', position: 'member' }
  assert.equal(mayPickPortrait(['ignite-marketing'], marketing, member), true)
  assert.equal(mayPickPortrait(['ignite-hr'], marketing, member), false)
  assert.equal(mayPickPortrait(['board', 'ignite-marketing'], marketing, member), false)
  assert.equal(mayPickPortrait(['ignite-marketing'], { position: 'member' }, member), false)
  assert.equal(mayPickPortrait(['board', 'ignite-hr'], { position: 'board' }, member), true)
  assert.equal(mayPickPortrait(['ignite-hr'], { position: 'board' }, member), false)
  // The CRM teams assign any portrait that exists.
  assert.equal(mayPickPortrait(['ignite-hr'], marketing, relations), true)
  assert.equal(mayPickPortrait([], marketing, relations), false)
})

test('only members pick a portrait, by its two-digit number', () => {
  assert.deepEqual(parsePersonPatch({ portrait: '03' }, 'member'), { portrait: '03' })
  assert.deepEqual(parsePersonPatch({ portrait: '' }, 'member'), { portrait: '' })
  for (const portrait of ['3', '003', 'x1', 3]) assert.equal(parsePersonPatch({ portrait }, 'member'), null)
  assert.equal(parsePersonPatch({ portrait: '03' }, 'external')?.portrait, undefined)
})

test('semesters count on at 1 April and 1 October', () => {
  assert.equal(semesterStartsBetween('2026-03-31', '2026-04-01'), 1)
  assert.equal(semesterStartsBetween('2026-04-01', '2026-04-01'), 0)
  assert.equal(semesterStartsBetween('2025-11-01', '2027-04-02'), 3)
  assert.equal(currentSemester(3, '2026-05-01', '2026-11-24'), 4)
  assert.equal(currentSemester(null, '2026-05-01', '2026-11-24'), null)
  assert.equal(monthLabel('2025-03'), '03/2025')
})

const people: ListedPerson[] = [
  {
    id: '1',
    kind: 'member',
    firstName: 'Lena',
    lastName: 'Zett',
    team: 'ignite-hr',
    position: 'teamlead',
    major: 'BWL',
    tags: ['t-ki'],
  },
  {
    id: '2',
    kind: 'member',
    firstName: 'Anna',
    lastName: 'Berg',
    team: 'ignite-marketing',
    position: 'member',
    major: 'Kultur',
    tags: ['t-nh', 't-music'],
  },
  { id: '3', kind: 'member', firstName: 'Anna', lastName: 'Alt', position: 'board', tags: ['t-ki', 't-music'] },
  { id: '4', kind: 'alumni', firstName: 'Ben', lastName: 'Ex', openFor: ['mentoring'] },
  {
    id: '5',
    kind: 'external',
    firstName: 'Carla',
    lastName: 'Kunde',
    relations: ['supporter'],
    organizationId: 'o1',
    nextStep: 'Anrufen',
    lastContact: '2026-05-01',
  },
]
const context = {
  tagLabels: { 't-ki': 'Künstliche Intelligenz', 't-nh': 'Nachhaltigkeit', 't-music': 'Musik' },
  orgNames: { o1: 'Fairtrail' },
  today: '2026-11-24',
}

test('sorting goes by first name, then last name', () => {
  assert.deepEqual(
    [...people].sort(byName).map((p) => p.id),
    ['3', '2', '4', '5', '1'],
  )
})

test('filters: OR inside a filter, AND across filters and tag categories', () => {
  const ids = (filters: Partial<typeof NO_FILTERS>) =>
    filterPeople(people, { ...NO_FILTERS, ...filters }, context).map((p) => p.id)
  assert.deepEqual(ids({ teams: ['ignite-hr', 'ignite-marketing'] }), ['1', '2'])
  assert.deepEqual(ids({ tags: { interests: ['t-ki', 't-nh'] } }), ['1', '2', '3'])
  assert.deepEqual(ids({ tags: { interests: ['t-ki'], hobbies: ['t-music'] } }), ['3'])
  assert.deepEqual(ids({ kinds: ['member'], positions: ['board'] }), ['3'])
  assert.deepEqual(ids({ relations: ['supporter'] }), ['5'])
  assert.deepEqual(ids({ careOnly: true }), ['5'])
  assert.deepEqual(ids({ query: 'fairtrail' }), ['5'])
  assert.deepEqual(ids({ query: 'intelligenz' }), ['1', '3'])
  assert.deepEqual(ids({ openFor: ['mentoring'] }), ['4'])
})

test('grouping rearranges without dropping anyone', () => {
  const groups = groupPeople(people, 'team', ['ignite-marketing', 'ignite-hr'])
  assert.deepEqual(
    groups.map((g) => g.key),
    ['board', 'ignite-marketing', 'ignite-hr', 'alumni', 'external'],
  )
  assert.equal(groups.flatMap((g) => g.people).length, people.length)
  assert.deepEqual(
    groupPeople(people, 'kind', []).map((g) => g.key),
    ['member', 'alumni', 'external'],
  )
})

test('tags, organisations and entries are parsed', () => {
  assert.deepEqual(parseTag({ category: 'skills', label: '  Video   Schnitt ' }), {
    category: 'skills',
    label: 'Video Schnitt',
  })
  assert.equal(parseTag({ category: 'colors', label: 'Blau' }), null)
  assert.equal(parseTag({ category: 'skills', label: 'x' }), null)
  assert.equal(tagKey(' KI '), tagKey('ki'))
  assert.equal(seedTagId('interests', 'Künstliche Intelligenz'), 'seed-interests-kunstliche-intelligenz')
  assert.equal(parseOrg({ relations: ['partner'] }, true), null)
  assert.deepEqual(parseOrg({ name: 'EMN', relations: ['partner'], website: 'europeanmentorshipnetwork.com' }, true), {
    name: 'EMN',
    relations: ['partner'],
    website: 'https://europeanmentorshipnetwork.com/',
  })
  assert.equal(parseOrg({ evil: 1 }, false), null)
  assert.equal(parseEntry({ type: 'note', date: '2026-02-30', text: 'x' }), null)
  assert.deepEqual(parseEntry({ type: 'mail', date: '2026-11-24', text: 'Hallo' }), {
    type: 'mail',
    date: '2026-11-24',
    text: 'Hallo',
  })
})

test('organisations have types and contact fields of their own', () => {
  assert.ok(ORG_RELATIONS.includes('initiative') && ORG_RELATIONS.includes('association'))
  assert.ok(!PERSON_RELATIONS.includes('initiative'))
  assert.ok(ORG_RELATIONS.every((relation) => RELATIONS.includes(relation)))
  assert.deepEqual(
    parseOrg(
      {
        name: 'EMN',
        relations: ['initiative'],
        email: 'info@emn.org',
        linkedin: 'linkedin.com/company/emn',
        founded: 2019,
      },
      true,
    ),
    {
      name: 'EMN',
      relations: ['initiative'],
      email: 'info@emn.org',
      linkedin: 'https://linkedin.com/company/emn',
      founded: 2019,
    },
  )
  assert.equal(parseOrg({ email: 'kein-mail' }, false), null)
  assert.equal(parseOrg({ linkedin: 'example.com/emn' }, false), null)
})

test('people only take person roles, organisation types stay on organisations', () => {
  assert.ok(
    ['company', 'startup', 'university', 'sponsor', 'partner'].every(
      (relation) => !PERSON_RELATIONS.includes(relation as never),
    ),
  )
  assert.equal(
    parseNewPerson({ kind: 'external', firstName: 'A', lastName: 'B', source: 'x', relations: ['company'] }),
    null,
  )
  assert.deepEqual(parsePersonPatch({ relations: ['founder', 'professor'] }, 'external'), {
    relations: ['professor', 'founder'],
  })
  assert.deepEqual(personRelations(['company', 'investor', 'startup']), ['investor'])
  assert.deepEqual(personRelations(undefined), [])
})

test('care notes: six months without contact, deletion within two months', () => {
  assert.equal(addMonths('2026-03-31', -1), '2026-02-28')
  assert.equal(addMonths('2026-12-02', -6), '2026-06-02')
  const today = '2026-12-02'
  assert.deepEqual(careOf({ kind: 'external', lastContact: '2026-06-02' }, today), { stale: true, expiresOn: '' })
  assert.deepEqual(careOf({ kind: 'external', lastContact: '2026-06-03' }, today), { stale: false, expiresOn: '' })
  assert.deepEqual(careOf({ kind: 'external', expiresOn: '2027-01-31' }, today), {
    stale: false,
    expiresOn: '2027-01-31',
  })
  assert.deepEqual(careOf({ kind: 'external', expiresOn: '2027-02-01' }, today), { stale: false, expiresOn: '' })
  assert.deepEqual(careOf({ kind: 'member', lastContact: '2020-01-01' }, today), { stale: false, expiresOn: '' })
})

test('duplicates: similar names of people and organisations', () => {
  const list = [
    { id: 'a', firstName: 'Anna', lastName: 'Müller' },
    { id: 'b', firstName: 'Maximilian', lastName: 'Kern' },
    { id: 'c', firstName: 'Lena', lastName: 'Zett' },
  ]
  assert.deepEqual(
    similarPeople('anna', 'Mueller', list).map((p) => p.id),
    [],
  )
  assert.deepEqual(
    similarPeople('Anna', 'Müller', list).map((p) => p.id),
    ['a'],
  )
  assert.deepEqual(
    similarPeople('Max', 'Kern', list).map((p) => p.id),
    ['b'],
  )
  assert.deepEqual(
    similarPeople('Zett', 'Lena', list).map((p) => p.id),
    ['c'],
  )
  assert.deepEqual(similarPeople('Anna', 'Müller', list, 'a'), [])
  assert.deepEqual(similarPeople('A', 'Müller', list), [])
  const orgs = [
    { id: 'o', name: 'European Mentorship Network e.V.' },
    { id: 's', name: 'Sparkasse Lüneburg' },
  ]
  assert.deepEqual(
    similarOrgs('european mentorship network', orgs).map((o) => o.id),
    ['o'],
  )
  assert.deepEqual(
    similarOrgs('Sparkasse', orgs).map((o) => o.id),
    ['s'],
  )
  assert.deepEqual(similarOrgs('Solar GmbH', orgs), [])
})

test('organisation status and event links', () => {
  assert.deepEqual(parseOrg({ status: 'talking' }, false), { status: 'talking' })
  assert.deepEqual(parseOrg({ status: '' }, false), { status: '' })
  assert.equal(parseOrg({ status: 'won' }, false), null)
  assert.deepEqual(parseEventLink({ eventId: 'evt-abc', personId: 'p-1', role: 'speaker' }), {
    eventId: 'evt-abc',
    personId: 'p-1',
    role: 'speaker',
  })
  assert.equal(parseEventLink({ eventId: '', personId: 'p-1', role: 'guest' }), null)
  assert.equal(parseEventLink({ eventId: 'evt-abc', personId: 'p-1', role: 'boss' }), null)
  assert.equal(parseEventLink({ eventId: 'evt abc', personId: 'p-1', role: 'guest' }), null)
})

test('events are kept by hand: title and day required, time as HH:MM', () => {
  assert.deepEqual(parseEvent({ title: 'Pitch Night', day: '2026-11-20', time: '18:30', place: 'Hörsaal 1' }, true), {
    title: 'Pitch Night',
    day: '2026-11-20',
    time: '18:30',
    place: 'Hörsaal 1',
  })
  assert.equal(parseEvent({ title: 'Pitch Night' }, true), null)
  assert.equal(parseEvent({ title: 'X', day: '2026-11-20', time: '25:00' }, true), null)
  assert.equal(parseEvent({ title: '' }, false), null)
  assert.deepEqual(parseEvent({ url: 'lu.ma/pitch' }, false), { url: 'https://lu.ma/pitch' })
  assert.equal(parseEvent({ luma: 'x' }, false), null)
})

test('the export table has a header and the master data of every person', () => {
  const columns = Object.fromEntries(EXPORT_COLUMNS.map((column) => [column, column.toUpperCase()])) as Record<
    (typeof EXPORT_COLUMNS)[number],
    string
  >
  const table = exportTable(
    [
      {
        id: 'm-1',
        kind: 'member',
        firstName: 'Anna',
        lastName: 'Berg',
        team: 'ignite-hr',
        position: 'teamlead',
        memberSince: '2025-04',
        birthday: '2001-03-24',
        email: 'anna@example.org',
        tags: ['t-ki', 't-music'],
        openFor: ['pitch'],
        changedAt: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'x',
        kind: 'external',
        firstName: 'Carla',
        lastName: 'Kunde',
        organizationId: 'o1',
        relations: ['investor', 'mentor'],
        email: '',
        team: 'ignite-hr',
      },
    ],
    {
      columns,
      kinds: { member: 'Mitglied', external: 'Kontakt' },
      relations: { investor: 'Investor:in', mentor: 'Mentor:in' },
      positions: { teamlead: 'Teamlead' },
      openFor: { pitch: 'Pitch-Feedback' },
      teams: { 'ignite-hr': 'HR' },
      orgs: { o1: 'Fairtrail' },
      tags: {
        't-ki': { label: 'KI', category: 'interests' },
        't-music': { label: 'Musik', category: 'hobbies' },
      },
    },
  )
  const at = (row: number, column: (typeof EXPORT_COLUMNS)[number]) => table[row][EXPORT_COLUMNS.indexOf(column)]
  assert.equal(table.length, 3)
  assert.deepEqual(
    table[0],
    EXPORT_COLUMNS.map((column) => column.toUpperCase()),
  )
  assert.equal(at(1, 'kind'), 'Mitglied')
  assert.equal(at(1, 'team'), 'HR')
  assert.equal(at(1, 'position'), 'Teamlead')
  assert.equal(at(1, 'memberSince'), '04/2025')
  assert.deepEqual(at(1, 'birthday'), { day: '2001-03-24' })
  assert.equal(at(1, 'interests'), 'KI')
  assert.equal(at(1, 'hobbies'), 'Musik')
  assert.equal(at(1, 'openFor'), 'Pitch-Feedback')
  assert.deepEqual(at(1, 'changedAt'), { day: '2026-12-01' })
  assert.equal(at(2, 'team'), '')
  assert.equal(at(2, 'organization'), 'Fairtrail')
  assert.equal(at(2, 'relations'), 'Investor:in, Mentor:in')
  assert.equal(at(2, 'email'), '')
  assert.equal(at(2, 'birthday'), '')
})
