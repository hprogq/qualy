// An institution to work with, in the database DATABASE_URL names:
//
//   pnpm seed <slug> [name]
//
// Made by the product as `qualy tenant create` makes one (seed.ts), with an
// administrator at QUALY_ADMIN_EMAIL; QUALY_SEED_DEMO=1 puts an example into
// it. Credentials come only from environment variables and are never logged;
// without QUALY_ADMIN_PASSWORD a link is printed to set one.
//
// It reads no file of its own. `pnpm seed` hands it this checkout's .env,
// which is what a development machine wants. A deployment does not use it: it
// has `qualy tenant`, which comes with its image.
import { Pool } from 'pg'
import { openProduct } from '../lib/product.ts'
import { seedDemo, seedInstitution } from './seed.ts'

const [slug, name, ...more] = process.argv.slice(2)
if (slug === undefined || slug.startsWith('-') || more.length > 0) {
  console.error('usage: pnpm seed <slug> [name]')
  process.exit(2)
}

const url = process.env.DATABASE_URL ?? 'postgres://qualy:qualy@localhost:5432/qualy'
// the example's role is given permissions, which are mirrored when a server boots
const product = await openProduct({ url, hooks: ['rbac/permission-catalog'] })
try {
  const made = await product.run(
    seedInstitution({
      slug,
      name,
      adminEmail: process.env.QUALY_ADMIN_EMAIL,
      adminPassword: process.env.QUALY_ADMIN_PASSWORD,
      resetAdminPassword: process.env.QUALY_RESET_ADMIN_PASSWORD === '1',
    }),
  )
  console.log(`seed: ${slug} ${made.institution}, its administrator ${made.admin}`)
  if (made.link !== undefined) console.log(`seed: a password is set at ${made.link}`)
} catch (error) {
  // refused in words, which is all there is to say; anything else is a fault
  if ((error as { _tag?: unknown })._tag === undefined) throw error
  console.error((error as Error).message)
  process.exitCode = 1
} finally {
  await product.close()
}

if (process.env.QUALY_SEED_DEMO === '1' && process.exitCode !== 1) {
  const pool = new Pool({ connectionString: url })
  const client = await pool.connect()
  try {
    // in one transaction, so that an example is there whole or not at all
    await client.query('begin')
    const demo = await seedDemo(client, { slug, password: process.env.QUALY_DEMO_PASSWORD })
    await client.query('commit')
    console.log(`seed: the example has ${demo.nodes} unit(s) and ${demo.users} account(s) more`)
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}
