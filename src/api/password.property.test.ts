import { describe, expect, test } from 'bun:test'
import bcrypt from 'bcryptjs'
import * as fc from 'fast-check'
import { hashCredentialPassword, verifyCredentialPassword } from './password'

// scrypt and bcrypt are deliberately slow, so these properties run fewer cases
// and get a longer budget than the default five seconds.
const HASHING_TIMEOUT_MS = 60_000

// bcrypt truncates at 72 bytes, so the fallback cases stay under that.
const passwordArb = fc.oneof(
  fc.string({ minLength: 1, maxLength: 72 }),
  fc.string({ unit: 'binary', minLength: 1, maxLength: 40 }),
  fc.constantFrom('a', 'correct horse battery staple', 'p@ssw0rd!', '  ', 'ü'.repeat(30)),
)

// Anything that is not a well formed hash: cheap to reject.
const junkHashArb = fc.oneof(
  fc.string(),
  fc.string({ unit: 'binary' }),
  fc.constantFrom('', ' ', 'not-a-hash', '$2a$10$', '$scrypt$', 'null', 'undefined'),
)

// A well formed bcrypt hash costs a full bcrypt round to reject. The cost
// factor stays in the range bcrypt actually accepts, since a cost of 99 would
// hang the run rather than exercise the fallback.
const bcryptHashArb = fc.stringMatching(/^\$2[aby]\$(0[4-9]|1[0-2])\$[./A-Za-z0-9]{53}$/)

describe('credential passwords', () => {
  test(
    'a password verifies against its own hash',
    async () => {
      await fc.assert(
        fc.asyncProperty(passwordArb, async (password) => {
          const hash = await hashCredentialPassword(password)
          expect(await verifyCredentialPassword(hash, password)).toBe(true)
        }),
        { numRuns: 12 },
      )
    },
    HASHING_TIMEOUT_MS,
  )

  test(
    'a different password never verifies',
    async () => {
      await fc.assert(
        fc.asyncProperty(passwordArb, passwordArb, async (password, other) => {
          fc.pre(password !== other)
          const hash = await hashCredentialPassword(password)
          expect(await verifyCredentialPassword(hash, other)).toBe(false)
        }),
        { numRuns: 12 },
      )
    },
    HASHING_TIMEOUT_MS,
  )

  test(
    'hashing the same password twice yields different hashes',
    async () => {
      await fc.assert(
        fc.asyncProperty(passwordArb, async (password) => {
          const first = await hashCredentialPassword(password)
          const second = await hashCredentialPassword(password)
          expect(second).not.toBe(first)
        }),
        { numRuns: 8 },
      )
    },
    HASHING_TIMEOUT_MS,
  )

  test(
    'a junk stored hash resolves to false instead of throwing',
    async () => {
      await fc.assert(
        fc.asyncProperty(junkHashArb, passwordArb, async (hash, password) => {
          expect(await verifyCredentialPassword(hash, password)).toBe(false)
        }),
        { numRuns: 300 },
      )
    },
    HASHING_TIMEOUT_MS,
  )

  test(
    'a well formed bcrypt hash resolves to a boolean instead of throwing',
    async () => {
      await fc.assert(
        fc.asyncProperty(bcryptHashArb, passwordArb, async (hash, password) => {
          expect(typeof (await verifyCredentialPassword(hash, password))).toBe('boolean')
        }),
        { numRuns: 10 },
      )
    },
    HASHING_TIMEOUT_MS,
  )

  test(
    'a well formed bcrypt hash for another password returns false',
    async () => {
      const hash = await bcrypt.hash('the-real-password', 4)
      expect(await verifyCredentialPassword(hash, 'a-different-password')).toBe(false)
    },
    HASHING_TIMEOUT_MS,
  )

  test(
    'a bcrypt hash from the employees module still verifies',
    async () => {
      await fc.assert(
        fc.asyncProperty(passwordArb, async (password) => {
          const hash = await bcrypt.hash(password, 4)
          expect(await verifyCredentialPassword(hash, password)).toBe(true)
        }),
        { numRuns: 8 },
      )
    },
    HASHING_TIMEOUT_MS,
  )
})
