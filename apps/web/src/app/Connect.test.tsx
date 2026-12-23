import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ConnectDialog } from './Connect'
import { claudeCodeLine, connectorLink, connectorUrl, INBOX_ID, readsWords, usedWords } from './connections'

const TOKEN = 'hp_' + 'cd'.repeat(32)
const URL = 'https://x.supabase.co/'
const client = (rows: unknown[] = []) => {
  const rpc = vi.fn(async (fn: string, _args?: unknown) => (fn === 'create_connect_token' ? { data: TOKEN, error: null } : { data: true, error: null }))
  const from = () => ({ select: () => ({ eq: () => ({ is: () => ({ order: async () => ({ data: rows, error: null }) }) }) }) })
  return { rpc, from }
}

it('makes a connection for every pad and shows its address once', async () => {
  const c = client()
  await act(async () => { render(<ConnectDialog onClose={() => {}} client={c as never} url={URL} />) })
  fireEvent.change(screen.getByPlaceholderText('Claude'), { target: { value: 'My Claude' } })
  await act(async () => { fireEvent.click(screen.getByText('Make a connection')) })
  expect(c.rpc).toHaveBeenCalledWith('create_connect_token', { label: 'My Claude', pads: null })
  expect((screen.getByLabelText('Connector address') as HTMLTextAreaElement).value).toBe(`https://x.supabase.co/functions/v1/mcp/${TOKEN}`)
  expect(screen.getByText(/shown once/)).toBeTruthy()
  fireEvent.click(screen.getByText('Make another'))
  expect(screen.queryByLabelText('Connector address')).toBeNull()
})

it('a connection for picked pads names them, and needs one', async () => {
  const c = client()
  await act(async () => { render(<ConnectDialog onClose={() => {}} client={c as never} url={URL} />) })
  fireEvent.click(screen.getByLabelText('It reads only the pads I pick'))
  await act(async () => { fireEvent.click(screen.getByText('Make a connection')) })
  expect(c.rpc).not.toHaveBeenCalled()
  expect(screen.getByRole('status').textContent).toBe('Pick at least one pad.')
  fireEvent.click(screen.getByLabelText('Inbox'))
  await act(async () => { fireEvent.click(screen.getByText('Make a connection')) })
  expect(c.rpc).toHaveBeenCalledWith('create_connect_token', { label: 'AI app', pads: [INBOX_ID] })
})

it('lists the connections and disconnects one', async () => {
  const c = client([{ id: 't1', label: 'Cursor', pads: [INBOX_ID], last_used_at: null, created_at: '2026-12-23T00:00:00Z' }])
  await act(async () => { render(<ConnectDialog onClose={() => {}} client={c as never} url={URL} />) })
  expect(screen.getByText(/reads Inbox, not used yet/)).toBeTruthy()
  await act(async () => { fireEvent.click(screen.getByLabelText('Disconnect Cursor')) })
  expect(c.rpc).toHaveBeenCalledWith('revoke_capture_token', { token_id: 't1' })
  expect(screen.getByRole('status').textContent).toContain('Disconnected Cursor')
})

it('words and addresses', () => {
  expect(connectorUrl(URL)).toBe('https://x.supabase.co/functions/v1/mcp')
  expect(connectorLink(URL, TOKEN)).toBe(`https://x.supabase.co/functions/v1/mcp/${TOKEN}`)
  expect(claudeCodeLine(URL, TOKEN)).toBe(`claude mcp add --transport http hissypad https://x.supabase.co/functions/v1/mcp --header "Authorization: Bearer ${TOKEN}"`)
  const names = new Map([['p1', 'Work']])
  expect(readsWords(null, names)).toBe('every pad')
  expect(readsWords([INBOX_ID, 'p1'], names)).toBe('Inbox, Work')
  expect(readsWords(['p1', 'gone'], names)).toBe('Work and 1 that is gone')
  expect(readsWords(['gone'], names)).toBe('pads that are gone')
  const now = new Date('2026-12-23T12:00:00Z')
  expect(usedWords(null, now)).toBe('not used yet')
  expect(usedWords('2026-12-23T01:00:00Z', now)).toBe('used today')
  expect(usedWords('2026-12-22T01:00:00Z', now)).toBe('used yesterday')
  expect(usedWords('2026-12-13T01:00:00Z', now)).toBe('used 10 days ago')
})
