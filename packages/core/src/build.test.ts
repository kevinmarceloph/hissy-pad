import { describe, expect, it } from 'vitest'
import { buildLines } from './build'

const when = (ms: number) => `at ${ms}`

describe('buildLines', () => {
  it('says the web build by its commit and its time', () => {
    expect(buildLines({ app: null, commit: '0123456789abcdef', built: 5 }, when)).toEqual(['Web build · commit 0123456 · at 5'])
  })
  it('says a build with nothing known is a development one', () => {
    expect(buildLines({ app: null, commit: null, built: null }, when)).toEqual(['Development build'])
  })
  it('says the Mac app over the web build it runs', () => {
    expect(buildLines({ app: 'Mac app 0.4.0', commit: 'abcdef0123', built: 7 }, when)).toEqual(['Mac app 0.4.0', 'Web build · commit abcdef0 · at 7'])
  })
  it('says the update a phone runs: its id, channel, commit and time', () => {
    expect(buildLines({ app: 'Version 0.2.0 for Android', commit: 'abcdef0123', built: 9, update: { id: '1a2b3c4d-5e6f-0000-0000-000000000000', channel: 'preview' } }, when))
      .toEqual(['Version 0.2.0 for Android', 'Update 1a2b3c4d on preview · commit abcdef0 · at 9'])
  })
  it('says a phone that runs the bundle its build came with', () => {
    expect(buildLines({ app: 'Version 0.2.0 for iOS', commit: null, built: 3, update: null }, when))
      .toEqual(['Version 0.2.0 for iOS', 'No update yet: the bundle the build came with · at 3'])
    expect(buildLines({ app: 'Version 0.2.0 for iOS', commit: null, built: null, update: null }, when))
      .toEqual(['Version 0.2.0 for iOS', 'No update yet: the bundle the build came with'])
  })
})
