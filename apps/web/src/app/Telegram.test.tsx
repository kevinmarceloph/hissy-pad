import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TelegramDialog } from './Telegram'

const CODE = 'tg_' + 'ab'.repeat(16)
const client = (chats: number) => {
  const rpc = vi.fn(async (fn: string) =>
    fn === 'create_telegram_link_code' ? { data: CODE, error: null } : { data: chats, error: null })
  return { rpc, from: () => ({ select: async () => ({ data: Array.from({ length: chats }, (_, i) => ({ chat_id: i })), error: null }) }) }
}

it('Settings > Telegram makes a link that opens the bot with a code, and says how many chats are linked', async () => {
  const c = client(1)
  await act(async () => { render(<TelegramDialog onClose={() => {}} bot="HissyPadBot" client={c as never} />) })
  expect(screen.getByText(/1 chat linked/)).toBeTruthy()
  await act(async () => { fireEvent.click(screen.getByText('Link a chat')) })
  const a = screen.getByText('Open @HissyPadBot in Telegram') as HTMLAnchorElement
  expect(a.getAttribute('href')).toBe(`https://t.me/HissyPadBot?start=${CODE}`)
  expect(a.getAttribute('target')).toBe('_blank')
  expect(screen.getByText('Make another link')).toBeTruthy()
})

it('Unlink takes the chats off, and is only there when one is linked', async () => {
  const c = client(2)
  await act(async () => { render(<TelegramDialog onClose={() => {}} bot="B" client={c as never} />) })
  await act(async () => { fireEvent.click(screen.getByText('Unlink')) })
  expect(c.rpc).toHaveBeenCalledWith('unlink_telegram')
  expect(screen.getByRole('status').textContent).toContain('Unlinked 2 chats')
  expect(screen.queryByText('Unlink')).toBeNull()
})
