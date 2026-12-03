import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  activityStale,
  afterLoginPath,
  CODE_LENGTH,
  codeKey,
  connectionKey,
  decodePhoto,
  feedbackKey,
  feedbackQuotaId,
  hashCode,
  hashPassword,
  hashToken,
  isAdminPath,
  isAlumniApiPath,
  isAlumniPath,
  isConnectionPath,
  isCrossSiteForm,
  isFormRequest,
  isListedAddress,
  isJsonRequest,
  isMemberPosition,
  isMemberRole,
  isProtectedApiPath,
  isProtectedPath,
  loginPath,
  memberAreaLocale,
  memberPagePath,
  newCode,
  newToken,
  normalizeCode,
  normalizeEmail,
  PHOTO_MAX_BYTES,
  passwordKey,
  passwordProblem,
  photoType,
  sameDigest,
  verifyPassword,
} from './memberAuth.ts'

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
// Files of `size` bytes with only the markers decodePhoto checks: PNG signature and IEND chunk, JPEG SOI and EOI.
const png = (size: number) =>
  Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    Buffer.alloc(size - 20),
    Buffer.from('0000000049454e44ae426082', 'hex'),
  ])
const jpeg = (size: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(size - 5), Buffer.from([0xff, 0xd9])])

test('normalizeEmail trims and lowercases valid addresses', () => {
  assert.equal(normalizeEmail('  Max.Muster@Leuphana.DE '), 'max.muster@leuphana.de')
})

test('normalizeEmail rejects non-strings and implausible addresses', () => {
  for (const value of [undefined, 42, '', 'max', 'max@leuphana', 'a b@c.de', 'x'.repeat(250) + '@a.de']) {
    assert.equal(normalizeEmail(value), null, String(value))
  }
})

test('newToken returns distinct url-safe tokens', () => {
  const a = newToken()
  assert.match(a, /^[A-Za-z0-9_-]{43}$/)
  assert.notEqual(a, newToken())
})

test('hashToken is deterministic and does not contain the token', () => {
  const token = newToken()
  assert.equal(hashToken(token), hashToken(token))
  assert.match(hashToken(token), /^[0-9a-f]{64}$/)
  assert.ok(!hashToken(token).includes(token))
})

const pepper = passwordKey('a'.repeat(64))

test('hashPassword salts every hash and verifyPassword accepts only the right password', async () => {
  const stored = await hashPassword('korrekt pferd batterie', pepper)
  assert.match(stored, /^scrypt-hmac\$32768\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/)
  assert.ok(!stored.includes('korrekt'))
  assert.notEqual(stored, await hashPassword('korrekt pferd batterie', pepper))
  assert.equal(await verifyPassword('korrekt pferd batterie', stored, pepper), true)
  assert.equal(await verifyPassword('korrekt pferd batteri', stored, pepper), false)
  assert.equal(await verifyPassword('', stored, pepper), false)
})

test('verifyPassword needs the pepper the hash was made with', async () => {
  const stored = await hashPassword('korrekt pferd batterie', pepper)
  assert.equal(await verifyPassword('korrekt pferd batterie', stored, passwordKey('b'.repeat(64))), false)
})

test('passwordKey differs from codeKey for the same secret', () => {
  const secret = 'c'.repeat(64)
  assert.equal(passwordKey(secret).length, 32)
  assert.notDeepEqual(passwordKey(secret), codeKey(secret))
})

test('verifyPassword treats composed and decomposed umlauts alike', async () => {
  const stored = await hashPassword('Grüße aus Lüneburg', pepper)
  assert.equal(await verifyPassword('Grüße aus Lüneburg'.normalize('NFD'), stored, pepper), true)
})

test('verifyPassword rejects missing, malformed and unpeppered hashes', async () => {
  assert.equal(await verifyPassword('irgendein passwort', undefined, pepper), false)
  assert.equal(await verifyPassword('irgendein passwort', 'plain', pepper), false)
  assert.equal(await verifyPassword('irgendein passwort', 'bcrypt$x$y$z$a$b', pepper), false)
  assert.equal(await verifyPassword('irgendein passwort', 'scrypt$32768$8$1$c2FsdA$aGFzaA', pepper), false)
})

test('passwordProblem enforces length only', () => {
  assert.equal(passwordProblem('kurz'), 'tooShort')
  assert.equal(passwordProblem(undefined), 'tooShort')
  assert.equal(passwordProblem('a'.repeat(129)), 'tooLong')
  assert.equal(passwordProblem('nur kleinbuchstaben'), null)
  // Counts characters, not UTF-16 units: ten emoji are ten characters.
  assert.equal(passwordProblem('🔥'.repeat(10)), null)
})
test('newCode returns CODE_LENGTH digits, leading zeros included', () => {
  for (let i = 0; i < 200; i++) {
    assert.equal(normalizeCode(newCode()) !== null, true)
  }
  assert.equal(newCode().length, CODE_LENGTH)
})

test('normalizeCode accepts exactly the code length in digits and ignores spaces', () => {
  assert.equal(normalizeCode('042 917'), '042917')
  for (const value of [undefined, 42917, '', '04291', '0429170', '04291a', '-42917']) {
    assert.equal(normalizeCode(value), null, String(value))
  }
})

test('hashCode depends on code, address and key', () => {
  const key = codeKey('a'.repeat(64))
  const hash = hashCode('042917', 'max@leuphana.de', key)
  assert.match(hash, /^[0-9a-f]{64}$/)
  assert.equal(sameDigest(hash, hashCode('042917', 'max@leuphana.de', key)), true)
  assert.equal(sameDigest(hash, hashCode('042918', 'max@leuphana.de', key)), false)
  assert.equal(sameDigest(hash, hashCode('042917', 'eva@leuphana.de', key)), false)
  assert.equal(sameDigest(hash, hashCode('042917', 'max@leuphana.de', codeKey('b'.repeat(64)))), false)
})

test('isMemberPosition accepts only known positions', () => {
  assert.equal(isMemberPosition('member'), true)
  assert.equal(isMemberPosition('teamlead'), true)
  assert.equal(isMemberPosition('board'), true)
  assert.equal(isMemberPosition('alumni'), true)
  assert.equal(isMemberPosition('admin'), false)
  assert.equal(isMemberPosition(undefined), false)
})

test('isMemberRole accepts only known roles', () => {
  assert.equal(isMemberRole('admin'), true)
  assert.equal(isMemberRole('member'), true)
  assert.equal(isMemberRole('root'), false)
})

test('isProtectedPath covers the members area except the login page', () => {
  for (const path of ['/mitglieder', '/mitglieder/', '/mitglieder/signatur', '/mitglieder/verwaltung', '/mitglieder/passwort', '/en/members', '/en/members/x']) {
    assert.equal(isProtectedPath(path), true, path)
  }
  for (const path of ['/mitglieder/login', '/mitglieder/login/', '/en/members/login', '/', '/mitgliederbereich', '/en/', '/materialien/']) {
    assert.equal(isProtectedPath(path), false, path)
  }
})

test('isProtectedApiPath closes every member endpoint except the sign-in ones', () => {
  for (const path of ['/api/members/admin', '/api/members/contacts', '/api/members/contacts/42', '/api/members/']) {
    assert.equal(isProtectedApiPath(path), true, path)
  }
  for (const path of ['/api/members/login', '/api/members/code/', '/api/members/password', '/api/members/logout', '/api/contact', '/api/membersx']) {
    assert.equal(isProtectedApiPath(path), false, path)
  }
})

test('isAdminPath matches only the admin, system and feedback pages in both languages', () => {
  assert.equal(isAdminPath('/mitglieder/verwaltung'), true)
  assert.equal(isAdminPath('/en/members/admin/'), true)
  assert.equal(isAdminPath('/mitglieder/'), false)
  assert.equal(isAdminPath('/mitglieder/verwaltung-alt'), false)
  assert.equal(isAdminPath('/mitglieder/verwaltung/system'), true)
  assert.equal(isAdminPath('/en/members/admin/system/'), true)
  assert.equal(isAdminPath('/mitglieder/verwaltung/systemx'), false)
  assert.equal(isAdminPath('/mitglieder/verwaltung/feedback'), true)
  assert.equal(isAdminPath('/en/members/admin/feedback/'), true)
})

test('memberAreaLocale and memberPagePath map both languages', () => {
  assert.equal(memberAreaLocale('/mitglieder/login'), 'de')
  assert.equal(memberAreaLocale('/en/members/'), 'en')
  assert.equal(memberAreaLocale('/news/'), null)
  assert.equal(memberPagePath('login', 'de'), '/mitglieder/login')
  assert.equal(memberPagePath('signature', 'en'), '/en/members/signature')
  assert.equal(memberPagePath('admin', 'de'), '/mitglieder/verwaltung')
  assert.equal(memberPagePath('network', 'de'), '/mitglieder/netzwerk')
  assert.equal(memberPagePath('organisations', 'en'), '/en/members/network/organisations')
  assert.equal(memberPagePath('networkEvents', 'de'), '/mitglieder/netzwerk/events')
})

test('an alumni login reaches only the Netzwerk', () => {
  assert.equal(isAlumniPath('/mitglieder/netzwerk'), true)
  assert.equal(isAlumniPath('/en/members/network/organisations/'), true)
  assert.equal(isAlumniPath('/mitglieder/netzwerk/events'), true)
  assert.equal(isAlumniPath('/mitglieder/'), false)
  assert.equal(isAlumniPath('/mitglieder/aufgaben'), false)
  assert.equal(isAlumniApiPath('/api/members/network'), true)
  assert.equal(isAlumniApiPath('/api/members/photo'), true)
  assert.equal(isAlumniApiPath('/api/members/tasks'), false)
  assert.equal(isAlumniApiPath('/api/members/search'), false)
  assert.equal(isAlumniApiPath('/api/members/connections'), false)
})

test('isJsonRequest requires an application/json content type', () => {
  assert.equal(isJsonRequest('application/json'), true)
  assert.equal(isJsonRequest('application/json; charset=utf-8'), true)
  assert.equal(isJsonRequest('text/plain'), false)
  assert.equal(isJsonRequest('application/x-www-form-urlencoded'), false)
  assert.equal(isJsonRequest(null), false)
})

test('isFormRequest accepts only the types request.formData() can read', () => {
  assert.equal(isFormRequest('application/x-www-form-urlencoded'), true)
  assert.equal(isFormRequest('multipart/form-data; boundary=----x'), true)
  assert.equal(isFormRequest('Application/X-WWW-Form-Urlencoded;charset=UTF-8'), true)
  assert.equal(isFormRequest('application/json'), false)
  assert.equal(isFormRequest('text/plain'), false)
  assert.equal(isFormRequest(null), false)
})

test('decodePhoto accepts only PNG data URLs up to PHOTO_MAX_BYTES', () => {
  const dataUrl = (bytes: Buffer, type = 'png') => `data:image/${type};base64,${bytes.toString('base64')}`
  assert.deepEqual(decodePhoto(dataUrl(png(1000))), png(1000))
  assert.equal(decodePhoto(dataUrl(png(PHOTO_MAX_BYTES + 1))), null)
  assert.equal(decodePhoto(dataUrl(png(1000), 'jpeg')), null)
  assert.equal(decodePhoto(dataUrl(jpeg(1000))), null)
  assert.equal(decodePhoto(dataUrl(png(1000).subarray(0, 990))), null)
  assert.equal(decodePhoto(dataUrl(Buffer.from('<svg onload="alert(1)"></svg>'))), null)
  assert.equal(decodePhoto(42), null)
})

test('a raw 192 px RGBA image fits below PHOTO_MAX_BYTES, so every cropper PNG does', () => {
  // One filter byte per row plus four bytes per pixel, before compression.
  assert.ok(192 * (1 + 192 * 4) + 1000 < PHOTO_MAX_BYTES)
})

test('photoType tells stored PNGs from the JPEGs uploaded before', () => {
  assert.equal(photoType(png(1000)), 'image/png')
  assert.equal(photoType(jpeg(1000)), 'image/jpeg')
})

test('isListedAddress matches the SHA-256 of the normalized address only', () => {
  const hashes = [sha256('other@leuphana.de'), sha256('max@leuphana.de')]
  assert.equal(isListedAddress('max@leuphana.de', hashes), true)
  assert.equal(isListedAddress('eva@leuphana.de', hashes), false)
  assert.equal(isListedAddress('max@leuphana.de', []), false)
})

test('knows the connection pages in both languages', () => {
  for (const path of ['/mitglieder/verbinden', '/mitglieder/verbindungen/', '/en/members/connect', '/en/members/connections']) {
    assert.equal(isConnectionPath(path), true, path)
  }
  assert.equal(isConnectionPath('/mitglieder/crm'), false)
  assert.equal(isConnectionPath('/verbinden'), false)
})

test('the consent page keeps its query through the login, other pages do not', () => {
  const query = '?client_id=abc&state=x%20y'
  assert.equal(loginPath('/mitglieder/verbinden', query, 'de'), `/mitglieder/login?next=${encodeURIComponent(`/mitglieder/verbinden${query}`)}`)
  assert.equal(loginPath('/en/members/connect', query, 'en'), `/en/members/login?next=${encodeURIComponent(`/en/members/connect${query}`)}`)
  assert.equal(loginPath('/mitglieder/crm', '?a=1', 'de'), '/mitglieder/login')
})

test('a sign-in continues on the consent page and nowhere else', () => {
  assert.equal(afterLoginPath('/mitglieder/verbinden?client_id=abc', 'de'), '/mitglieder/verbinden?client_id=abc')
  assert.equal(afterLoginPath('/en/members/connect?state=1', 'en'), '/en/members/connect?state=1')
  for (const next of [
    undefined,
    null,
    42,
    '',
    '/mitglieder/crm',
    '/subscribe',
    'https://evil.example/mitglieder/verbinden',
    '//evil.example/mitglieder/verbinden',
    '/\\evil.example/mitglieder/verbinden',
    '\\\\evil.example/mitglieder/verbinden',
    'javascript:alert(1)',
    'http://same-site.invalid.evil.example/mitglieder/verbinden',
  ]) {
    assert.equal(afterLoginPath(next, 'de'), '/mitglieder/', String(next))
  }
})

test('refuses form posts from other sites like checkOrigin, except for the token endpoint', () => {
  const site = 'https://www.ignite-startupclub.de'
  const post = (headers: Record<string, string>, method = 'POST') => ({ method, headers: new Headers(headers) })
  const form = 'application/x-www-form-urlencoded'
  assert.equal(isCrossSiteForm(post({ 'content-type': form, origin: 'https://evil.example' }), '/api/members/logout', site), true)
  assert.equal(isCrossSiteForm(post({ 'content-type': form }), '/api/members/logout', site), true)
  assert.equal(isCrossSiteForm(post({ 'content-type': 'multipart/form-data; boundary=x' }), '/api/contact', site), true)
  assert.equal(isCrossSiteForm(post({ 'content-type': 'text/plain' }), '/api/members/login', site), true)
  assert.equal(isCrossSiteForm(post({}), '/api/members/login', site), true)
  assert.equal(isCrossSiteForm(post({ 'content-type': form, origin: site }), '/api/members/logout', site), false)
  assert.equal(isCrossSiteForm(post({ 'content-type': 'application/json' }), '/api/mcp', site), false)
  assert.equal(isCrossSiteForm(post({ 'content-type': form }, 'GET'), '/api/members/logout', site), false)
  assert.equal(isCrossSiteForm(post({ 'content-type': form }), '/api/oauth/token', site), false)
  assert.equal(isCrossSiteForm(post({ 'content-type': form }), '/api/oauth/token/', site), true)
})

test('derives its own key for the client ids', () => {
  const secret = 'a'.repeat(64)
  assert.notDeepEqual(connectionKey(secret), codeKey(secret))
  assert.deepEqual(connectionKey(secret), connectionKey(secret))
})

test('feedbackQuotaId is one keyed counter per member and day', () => {
  const key = feedbackKey('a'.repeat(64))
  const id = feedbackQuotaId('65f0c0ffee0000000000abcd', '2026-11-13', key)
  assert.match(id, /^[0-9a-f]{64}$/)
  assert.equal(feedbackQuotaId('65f0c0ffee0000000000abcd', '2026-11-13', key), id)
  assert.notEqual(feedbackQuotaId('65f0c0ffee0000000000abce', '2026-11-13', key), id)
  assert.notEqual(feedbackQuotaId('65f0c0ffee0000000000abcd', '2026-11-14', key), id)
  // Without the server secret nobody can recompute it from the member id.
  assert.notEqual(feedbackQuotaId('65f0c0ffee0000000000abcd', '2026-11-13', feedbackKey('b'.repeat(64))), id)
  assert.notDeepEqual(feedbackKey('a'.repeat(64)), codeKey('a'.repeat(64)))
})

test('activityStale: stamps a member without a stamp and one older than the interval', () => {
  const now = Date.parse('2026-12-03T12:00:00Z')
  assert.equal(activityStale(undefined, now), true)
  assert.equal(activityStale(new Date('2026-12-03T11:50:00Z'), now), false)
  assert.equal(activityStale(new Date('2026-12-03T11:45:00Z'), now), true)
})
