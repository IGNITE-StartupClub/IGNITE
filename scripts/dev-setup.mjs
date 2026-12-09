/**
 * Sets up the members area for `npm run dev` on your own computer, without Vercel and without the real database:
 *
 *   node scripts/dev-setup.mjs [password]
 *
 * 1. Writes a `.env` when there is none: a local MongoDB (mongodb://127.0.0.1:27017, database `ignite-dev`), a new
 *    random ENCRYPTION_SECRET and placeholders for mail. Mails do not go out locally.
 * 2. Adds three test accounts with a password, so the login works without a code mail:
 *    test-admin@ignite.local (admin), test-crm@ignite.local (Relations & Cooperations, a CRM team) and
 *    test-mitglied@ignite.local (HR, no CRM rights). Running it again resets their passwords.
 *
 * The database runs from a folder, without installing anything: download the MongoDB Community Server ZIP (not the MSI)
 * from https://www.mongodb.com/try/download/community and unpack it into `.dev-db/` in this repository. When nothing
 * answers on port 27017, the script starts `mongod` from there in the background, with its data in `.dev-db/data`.
 * Run it again after a restart of the computer, before `npm run dev`. To undo everything, stop mongod (or restart the
 * computer) and delete `.dev-db/` and `.env`; both are ignored by git. A MongoDB already running as a service works too.
 * The script refuses any MONGODB_URI that is not on this computer, so it never touches the real database.
 * The password hash must match hashPassword and passwordKey in src/lib/memberAuth.ts (scheme scrypt-hmac).
 */

import { createHmac, hkdfSync, randomBytes, scrypt } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { config } from 'dotenv'
import { MongoClient } from 'mongodb'

const ENV_FILE = '.env'
const DB_FOLDER = '.dev-db'
const DEFAULT_PASSWORD = 'ignite-lokal-test'
const ACCOUNTS = [
  { email: 'test-admin@ignite.local', role: 'admin', firstName: 'Test', lastName: 'Admin', team: 'ignite-infrastructure' },
  { email: 'test-crm@ignite.local', role: 'member', firstName: 'Test', lastName: 'CRM', team: 'ignite-relations' },
  { email: 'test-mitglied@ignite.local', role: 'member', firstName: 'Test', lastName: 'Mitglied', team: 'ignite-hr' },
]

if (!existsSync(ENV_FILE)) {
  writeFileSync(
    ENV_FILE,
    [
      '# Local development only (scripts/dev-setup.mjs). Never put real keys of the live site here.',
      'MONGODB_URI=mongodb://127.0.0.1:27017',
      'MONGODB_DB=ignite-dev',
      `ENCRYPTION_SECRET=${randomBytes(32).toString('hex')}`,
      'RESEND_API_KEY=re_local_placeholder',
      'EMAIL_RECIPIENT_1=dev@ignite.local',
      `CRON_SECRET=${randomBytes(16).toString('hex')}`,
      'SITE_URL=http://localhost:4321',
      '',
    ].join('\n'),
  )
  console.log(`created  ${ENV_FILE} (local MongoDB, database ignite-dev)`)
}
config()

const { MONGODB_URI, MONGODB_DB, ENCRYPTION_SECRET } = process.env
if (!MONGODB_URI || !MONGODB_DB || !/^[0-9a-f]{64}$/i.test(ENCRYPTION_SECRET ?? '')) {
  console.error('MONGODB_URI, MONGODB_DB and a 64-digit hex ENCRYPTION_SECRET are needed in .env.')
  process.exit(1)
}
const host = (() => {
  try {
    return new URL(MONGODB_URI).hostname
  } catch {
    return ''
  }
})()
if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
  console.error(`This script only writes to a MongoDB on this computer, not to ${host || 'that address'}.`)
  process.exit(1)
}

const password = process.argv[2] ?? DEFAULT_PASSWORD
if ([...password].length < 10) {
  console.error('The password needs at least 10 characters.')
  process.exit(1)
}

// As passwordKey and hashPassword in src/lib/memberAuth.ts.
const pepper = Buffer.from(hkdfSync('sha256', Buffer.from(ENCRYPTION_SECRET, 'hex'), Buffer.alloc(0), 'ignite-member-password', 32))
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keyLength: 32, maxmem: 64 * 1024 * 1024 }
async function hashPassword(plain) {
  const salt = randomBytes(16)
  const peppered = createHmac('sha256', pepper).update(plain.normalize('NFC')).digest()
  const key = await new Promise((resolve, reject) =>
    scrypt(peppered, salt, SCRYPT.keyLength, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: SCRYPT.maxmem }, (err, out) =>
      err ? reject(err) : resolve(out),
    ),
  )
  return ['scrypt-hmac', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$')
}

/** mongod (mongod.exe on Windows) somewhere below .dev-db, as the unpacked ZIP leaves it, or null. */
function findMongod(dir = DB_FOLDER, depth = 0) {
  if (!existsSync(dir) || depth > 4) return null
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (name === 'data') continue
    if (/^mongod(\.exe)?$/.test(name) && statSync(path).isFile()) return path
    if (statSync(path).isDirectory()) {
      const found = findMongod(path, depth + 1)
      if (found) return found
    }
  }
  return null
}

async function connect(timeout) {
  const attempt = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: timeout })
  try {
    await attempt.connect()
    return attempt
  } catch {
    await attempt.close().catch(() => {})
    return null
  }
}

let client = await connect(2000)
if (!client) {
  const mongod = findMongod()
  if (!mongod) {
    console.error(
      [
        `No MongoDB answers at ${MONGODB_URI}, and there is none in ${DB_FOLDER}/.`,
        'Download the ZIP of MongoDB Community Server (https://www.mongodb.com/try/download/community, package "zip"),',
        `unpack it into the folder ${resolve(DB_FOLDER)} and run this again. Nothing gets installed.`,
      ].join('\n'),
    )
    process.exit(1)
  }
  const data = join(DB_FOLDER, 'data')
  mkdirSync(data, { recursive: true })
  const port = new URL(MONGODB_URI).port || '27017'
  // Detached, so the database keeps running after this script ends and serves npm run dev.
  spawn(resolve(mongod), ['--dbpath', resolve(data), '--port', port, '--bind_ip', '127.0.0.1'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  }).unref()
  console.log(`started  ${mongod} (data in ${data})`)
  client = await connect(15000)
  if (!client) {
    console.error('MongoDB did not start. Run the mongod from .dev-db by hand to see its message.')
    process.exit(1)
  }
}
try {
  const members = client.db(MONGODB_DB).collection('members')
  await members.createIndex({ email: 1 }, { unique: true })
  const now = new Date()
  for (const { email, ...fields } of ACCOUNTS) {
    await members.updateOne(
      { email },
      {
        $set: { ...fields, passwordHash: await hashPassword(password), passwordSetAt: now },
        $setOnInsert: { email, addedAt: now },
        $unset: { failedLogins: '', lockedUntil: '' },
      },
      { upsert: true },
    )
    console.log(`ready    ${email} (${fields.role === 'admin' ? 'Admin' : fields.team})`)
  }
  console.log(`\nPassword for all three: ${password}\nStart with npm run dev and sign in at http://localhost:4321/mitglieder/login`)
} finally {
  await client.close()
}
