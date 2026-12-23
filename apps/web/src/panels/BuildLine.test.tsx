import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BuildLine } from './BuildLine'

type G = typeof globalThis & { __BUILD__?: { commit: string | null; built: number } }
const site = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body)))

afterEach(() => {
  cleanup()
  delete (globalThis as G).__BUILD__
  vi.unstubAllGlobals()
})

describe('BuildLine', () => {
  it('asks nothing where the build has no commit', () => {
    const get = site({})
    vi.stubGlobal('fetch', get)
    render(<BuildLine />)
    expect(screen.getByLabelText('Version').textContent).toBe('Development build')
    expect(get).not.toHaveBeenCalled()
  })

  it('says this is the newest when the site has the same build, and checks again when asked', async () => {
    ;(globalThis as G).__BUILD__ = { commit: 'aaaaaaa1', built: 10 }
    const get = site({ commit: 'aaaaaaa1', built: 10 })
    vi.stubGlobal('fetch', get)
    render(<BuildLine />)
    expect(await screen.findByText(/This is the newest build/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await screen.findByText(/This is the newest build/)).toBeTruthy()
    expect(get).toHaveBeenCalledTimes(2)
    expect(get.mock.calls[0]).toEqual(['/build.json', { cache: 'no-store' }])
  })

  it('offers a refresh when the site has a newer build', async () => {
    ;(globalThis as G).__BUILD__ = { commit: 'aaaaaaa1', built: 10 }
    vi.stubGlobal('fetch', site({ commit: 'bbbbbbb2', built: 20 }))
    render(<BuildLine />)
    expect(await screen.findByRole('button', { name: 'Refresh to update' })).toBeTruthy()
  })

  it('says it could not check when the site does not answer', async () => {
    ;(globalThis as G).__BUILD__ = { commit: 'aaaaaaa1', built: 10 }
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    render(<BuildLine />)
    expect(await screen.findByText(/Could not check/)).toBeTruthy()
  })
})
