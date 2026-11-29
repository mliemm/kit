import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'bun:test'
import { transformSync } from '@babel/core'
import reactCompiler, { type LoggerEvent } from 'babel-plugin-react-compiler'

const root = join(import.meta.dirname, '..')

// @babel/core swaps in its own Error.prepareStackTrace the first time it
// transforms anything. Bun's Error.captureStackTrace then rejects the
// prototype based error objects Vite builds while it loads, which breaks any
// other test file that imports Vite. Put the original back after each
// transform so the rest of the suite still loads.
const prepareStackTrace = (Error as { prepareStackTrace?: unknown }).prepareStackTrace

const sourceFiles = readdirSync(join(root, 'src'), { recursive: true })
  .map(String)
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
  .map((file) => join('src', file))

// The compiler memoizes a component only when it can prove the code follows
// React's rules. Anything it cannot prove makes it skip the whole function
// without a build error, so the file still builds, just unmemoized. Compile
// every file here and fail on any diagnostic.
describe('React Compiler coverage', () => {
  for (const file of sourceFiles) {
    it(`compiles ${file}`, () => {
      const diagnostics: string[] = []
      try {
        transformSync(readFileSync(join(root, file), 'utf8'), {
          filename: file,
          babelrc: false,
          configFile: false,
          parserOpts: { plugins: ['typescript', 'jsx'] },
          plugins: [
            [
              reactCompiler,
              {
                logger: {
                  logEvent: (_filename: string | null, event: LoggerEvent) => {
                    if (event.kind === 'CompileSkip') diagnostics.push(event.reason)
                    if (event.kind === 'CompileError') diagnostics.push(String(event.detail))
                  },
                },
              },
            ],
          ],
        })
      } catch (error) {
        diagnostics.push(error instanceof Error ? error.message : String(error))
      } finally {
        ;(Error as { prepareStackTrace?: unknown }).prepareStackTrace = prepareStackTrace
      }
      expect(diagnostics).toEqual([])
    })
  }
})
