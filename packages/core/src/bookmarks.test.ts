import { describe, expect, it } from 'vitest'
import { isBookmarksFile, parseBookmarks } from './bookmarks'

// What Chrome writes (Bookmarks manager, Export bookmarks), cut down.
const CHROME = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file. -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1700000000" LAST_MODIFIED="1700000001" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://example.com/a?x=1&amp;y=2" ADD_DATE="1700000002" ICON="data:image/png;base64,AAAA">Tom &amp; Jerry&#39;s &lt;page&gt;</A>
        <DT><H3 ADD_DATE="1700000003">Reading</H3>
        <DL><p>
            <DT><A HREF="https://example.com/long">A long   read</A>
            <DT><A HREF="javascript:(function(){})()">A bookmarklet</A>
        </DL><p>
        <DT><H3>Empty</H3>
        <DL><p>
        </DL><p>
    </DL><p>
    <DT><A HREF="https://example.org/">https://example.org/</A>
    <DT><A HREF="chrome://settings/">Settings</A>
</DL><p>
`

const shape = (html: string) => parseBookmarks(html).lines.map((l) => '  '.repeat(l.depth) + l.text).join('\n')

describe('a browser\'s exported bookmarks', () => {
  it('a folder is a line with its bookmarks under it, a bookmark its name then its link', () => {
    expect(shape(CHROME)).toBe([
      'Bookmarks bar',
      "  Tom & Jerry's <page> https://example.com/a?x=1&y=2",
      '  Reading',
      '    A long read https://example.com/long',
      'https://example.org/',
    ].join('\n'))
  })

  it('counts what it kept and what it left out', () => {
    const got = parseBookmarks(CHROME)
    expect(got).toMatchObject({ links: 3, folders: 2, skipped: 2 })
    // The folders, by where they are in the lines.
    expect(got.folderAt.map((i) => got.lines[i]!.text)).toEqual(['Bookmarks bar', 'Reading'])
  })

  it('a folder with only empty folders in it is left out', () => {
    expect(shape('<DL><DT><H3>Out</H3><DL><DT><H3>In</H3><DL></DL></DL><DT><A HREF="http://a.test/">A</A></DL>')).toBe('A http://a.test/')
  })

  it('reads lowercase tags, single quotes and a bookmark with no name', () => {
    expect(shape("<dl><dt><h3>F</h3><dl><dt><a href='https://a.test/x'></a></dl></dl>")).toBe('F\n  https://a.test/x')
  })

  it('knows its file from other text', () => {
    expect(isBookmarksFile(CHROME)).toBe(true)
    expect(isBookmarksFile('<dl><dt><a href="https://a.test/">A</a></dl>')).toBe(true)
    expect(isBookmarksFile('Video ID,Playlist Video Creation Timestamp\nabc,2026')).toBe(false)
    expect(parseBookmarks('just words').lines).toEqual([])
  })
})
