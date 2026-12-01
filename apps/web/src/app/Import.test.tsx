import { createRef } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { loadPad, resetStore, usePad } from '@hissypad/state'
import { ImportDialog } from './Import'

const FILE = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>Bar</H3>
  <DL><p>
    <DT><A HREF="https://a.test/">A</A>
    <DT><A HREF="javascript:void 0">A bookmarklet</A>
  </DL><p>
  <DT><A HREF="https://c.test/">C</A>
</DL><p>`

const pick = (text: string, name: string) =>
  fireEvent.change(screen.getByLabelText('The exported bookmarks file'), { target: { files: [new File([text], name, { type: 'text/html' })] } })

beforeEach(async () => {
  resetStore('A\nB')
  await loadPad()
})

it('reads a bookmarks file, says what is in it, and imports it into a pad of its own', async () => {
  const said: string[] = []
  render(<ImportDialog dialog={createRef<HTMLDialogElement>()} onDone={(t) => said.push(t)} />)
  const go = screen.getByRole('button', { name: 'Import', hidden: true })
  expect(go).toHaveProperty('disabled', true)
  pick(FILE, 'bookmarks.html')
  await screen.findByText(/2 bookmarks in 1 folder/)
  expect(screen.getByText(/1 entry that is no web link is left out/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText("The new pad's name"), { target: { value: 'Links' } })
  fireEvent.click(go)
  await waitFor(() => expect(said).toHaveLength(1))
  expect(said[0]).toContain('Imported 2 bookmarks into “Links”')
  const { all, padId } = usePad.getState()
  expect(all[padId!]!.text).toBe('Links')
  expect(Object.values(all).some((r) => r.text === 'A https://a.test/')).toBe(true)
})

it('says so when the file holds no bookmarks', async () => {
  render(<ImportDialog dialog={createRef<HTMLDialogElement>()} onDone={() => {}} />)
  pick('Video ID,Timestamp\nabc,2026', 'list.csv')
  expect((await screen.findByRole('alert', { hidden: true })).textContent).toContain('No bookmarks in that file')
  expect(screen.getByRole('button', { name: 'Import', hidden: true })).toHaveProperty('disabled', true)
})
