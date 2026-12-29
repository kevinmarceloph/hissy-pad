// agos's test/doc.test.mjs, held to the port in diarydoc.ts.
// @ts-nocheck
import { test } from 'vitest'
import assert from 'node:assert/strict'
import * as d from './diarydoc'

// `|` is the cursor, or both ends of a selection. Styles as <b>, <h> and so on, for reading.
const TAGS = { bold: 'b', italic: 'i', underline: 'u', strike: 's', highlight: 'h', code: 'c' };
function read(said) {
  const styles = {}, ends = [];
  let text = '';
  for (const bit of said.split(/(<\/?\w>|\|)/)) {
    const style = Object.keys(TAGS).find((s) => bit === `<${TAGS[s]}>` || bit === `</${TAGS[s]}>`);
    if (bit === '|') ends.push(text.length);
    else if (!style) text += bit;
    else if (bit[1] === '/') styles[style].at(-1).push(text.length);
    else (styles[style] ??= []).push([text.length]);
  }
  return [{ text, styles }, ends[0], ends[1] ?? ends[0]];
}
function write({ text, styles }, at = -1) {
  let out = '';
  for (let i = 0; i <= text.length; i++) {
    for (const s in styles) if (styles[s].some(([, b]) => b === i)) out += `</${TAGS[s]}>`;
    if (i === at) out += '|';
    for (const s in styles) if (styles[s].some(([a]) => a === i)) out += `<${TAGS[s]}>`;
    out += text[i] ?? '';
  }
  return out;
}
const all = (r) => r && [...r.lock.map((x) => write(x)), write(r.doc, r.at)];
const enter = (said) => all(d.docEnter(...read(said)));
const paste = (said, text) => all(d.docPaste(...read(said), d.docTidy(text)));
const nest = (said, by) => { const r = d.docNest(...read(said), by); return r && write(r.doc, r.at); };

test('how a line starts', () => {
  assert.deepEqual(['# a', '- a', '12. a', '  - a', '    3. a', '#a', '-a', '1.5 a', ' - a', 'a - b', ''].map((l) => { const s = d.docSign(l); return s.kind && [s.kind, s.size, s.depth, s.n]; }),
    [['heading', 2, 0, 0], ['bullet', 2, 0, 0], ['number', 4, 0, 12], ['bullet', 4, 1, 0], ['number', 7, 2, 3], null, null, null, null, null, null]);
});

test('Enter locks, with the lines before it', () => {
  assert.deepEqual(enter('one|'), ['one', '|']);
  assert.deepEqual(enter('one |two'), ['one ', '|two']);
  assert.deepEqual(enter('one| or |two'), ['one', '|two']);
  assert.deepEqual(enter('a\nb|'), ['a\nb', '|']);
  assert.deepEqual(enter('|'), ['|']);
  assert.deepEqual(enter('# |'), ['# |']);
  assert.deepEqual(enter('a <b>b|c</b> d'), ['a <b>b</b>', '|<b>c</b> d']);
});

test('Enter in a list makes the next item, and in an empty one goes out', () => {
  assert.deepEqual(enter('- a|'), ['- a\n- |']);
  assert.deepEqual(enter('- <b>a|b</b>'), ['- <b>a</b>\n- |<b>b</b>']);
  assert.deepEqual(enter('So:\n1. a|\n2. b\n3. c\nd'), ['So:\n1. a\n2. |\n3. b\n4. c\nd']);
  assert.deepEqual(enter('1. a\n  1. b|\n2. c'), ['1. a\n  1. b\n  2. |\n2. c']);
  assert.deepEqual(enter('1. a\n  1. b\n  2. |'), ['1. a\n  1. b\n2. |']);
  assert.deepEqual(enter('- a\n- |'), ['- a\n', '|']);
  assert.deepEqual(enter('- a\n- |\n- c'), ['- a\n', '|- c']);
  assert.deepEqual(enter('- |'), ['|']);
});

test('items go in and out, with what is under them', () => {
  assert.equal(nest('- a|', 1), null);
  assert.equal(nest('- a\n- b|', 1), '- a\n  - b|');
  assert.equal(nest('- a\n  - b|', 1), null);
  assert.equal(nest('1. a\n2. |b\n3. c', 1), '1. a\n  1. |b\n2. c');
  assert.equal(nest('1. a\n  1. b|\n2. c', -1), '1. a\n2. b|\n3. c');
  assert.equal(nest('- a\n- b|\n  - c\n- d', 1), '- a\n  - b|\n    - c\n- d');
  assert.equal(nest('- a\n- |b\n- c|\n- d', 1), '- a\n  - |b\n  - c\n- d');
  assert.equal(nest('plain|', 1), null);
  assert.equal(nest('- a\n- <b>b</b>|', 1), '- a\n  - <b>b</b>|');
});

test('Backspace at the start of a line takes a level, then the sign', () => {
  const back = (said) => { const r = d.docUnsign(...read(said)); return r && write(r.doc, r.at); };
  assert.equal(back('- a\n  - |b'), '- a\n- |b');
  assert.equal(back('- |b'), '|b');
  assert.equal(back('# |b'), '|b');
  assert.equal(back('1. a\n2. |b\n3. c'), '1. a\n|b\n2. c');
  assert.equal(back('- b|'), null);
  assert.equal(back('|b'), null);
});

test('pasted lines are a paragraph each, the items of a list one', () => {
  assert.deepEqual(paste('x | y', 'one\n\ntwo\nthree'), ['x one', 'two', 'three| y']);
  assert.deepEqual(paste('|', 'To buy\n- milk\n- eggs\nThen home'), ['To buy', '- milk\n- eggs', 'Then home|']);
  assert.deepEqual(paste('- a|', '1. b\r\n2. c'), ['- ab\n2. c|']);
  assert.deepEqual(paste('- |', '- b\n- c'), ['- b\n- c|']);
  assert.deepEqual(paste('a |old| b', 'new'), ['a new| b']);
  assert.deepEqual(paste('|', '* a\n\t* b\n\t\t* c\n* d'), ['- a\n  - b\n    - c\n- d|']);
  assert.deepEqual(paste('|', '\u2022 a\n   1) b\n   2) c'), ['- a\n  1. b\n  2. c|']);
  assert.deepEqual(paste('so |', '**very** good'), ['so <b>very</b> good|']);
});

test('a finished mark becomes a style', () => {
  const type = (said) => { const r = d.docFinish(...read(said)); return r && write(r.doc, r.at); };
  assert.equal(type('a **b c**|'), 'a <b>b c</b>|');
  assert.equal(type('a ==b==| c'), 'a <h>b</h>| c');
  assert.equal(type('- *b*|'), '- <i>b</i>|');
  assert.equal(type('**<i>b</i>**|'), '<b><i>b</b></i>|');
  assert.equal(type('* |'), '- |');
  for (const no of ['a **b*|', '2 * 3 *|', 'a_b_|', '**|', '**a** b|', 'https://x.com|']) assert.equal(type(no), null, no);
});

test('a style goes on the words, never on signs, and off when all have it', () => {
  const flip = (said, style) => { const [doc, a, b] = read(said); return write(d.docToggle(doc, a, b, style)); };
  assert.equal(flip('a |b| c', 'bold'), 'a <b>b</b> c');
  assert.equal(flip('a <b>|b|c</b>', 'bold'), 'a b<b>c</b>');
  assert.equal(flip('|- a\n- b|', 'highlight'), '- <h>a</h>\n- <h>b</h>');
  assert.equal(flip('|<b>a</b> b|', 'bold'), '<b>a b</b>');
});

test('typing goes on in the style before it, and what changed is found', () => {
  assert.deepEqual(d.docUsual(read('<b>ab</b> c')[0], 2), ['bold']);
  assert.deepEqual(d.docUsual(read('<b>ab</b> c')[0], 3), []);
  assert.deepEqual(d.docUsual(read('- <b>ab</b>')[0], 2), ['bold']);
  assert.deepEqual(d.docChanged('ab', 'aab', 1), [0, 0, 'a']);
  assert.deepEqual(d.docChanged('teh cat', 'the cat', 3), [1, 3, 'he']);
  assert.deepEqual(d.docChanged('abc', 'ab', 2), [2, 3, '']);
  assert.deepEqual(d.docChanged('one two', 'one', 3), [3, 7, '']);
});

// agos's test/marks.test.mjs.


const show = (text) => d.docMarks(text).filter((m) => m.mark !== 'link').sort((a, b) => a.from - b.from || b.to - a.to).map((m) => `${m.mark}:${text.slice(m.from, m.to)}`);
const links = (text) => d.docMarks(text).filter((m) => m.mark === 'link').map((m) => text.slice(m.from, m.to));

test('each mark, symbols kept', () => {
  assert.deepEqual(show('a **b** *i* _i_ __u__ ~~s~~ ==h== `c`'), ['bold:**b**', 'italic:*i*', 'italic:_i_', 'underline:__u__', 'strike:~~s~~', 'highlight:==h==', 'code:`c`']);
  assert.deepEqual(show('**a _b_ c**'), ['bold:**a _b_ c**', 'italic:_b_']);
  assert.deepEqual(show('***x***'), ['bold:***x***', 'italic:*x*']);
  assert.deepEqual(show('**two words**, then.'), ['bold:**two words**']);
});

test('stray symbols stay plain', () => {
  for (const t of ['', '2 * 3 * 4', '5*3*2', 'snake_case_name', 'a_b and c_d', '*.txt and *.md', '**', '** **', 'a ** b ** c', '1 ~ 2 ~ 3', '**open only', 'mid*word*mid', '* spaced *', 'a == b', '\\*not italic\\*']) assert.deepEqual(show(t), [], t);
});

test('code and links hold no marks', () => {
  assert.deepEqual(show('`**a**` and ``a ` b``'), ['code:`**a**`', 'code:``a ` b``']);
  assert.deepEqual(show('https://x.com/_a_/b and _e_'), ['italic:_e_']);
  assert.deepEqual(links('**see https://x.com/a_b** or (https://y.org/c), `https://no.pe`.'), ['https://x.com/a_b', 'https://y.org/c']);
});

test('a plain field shows each bullet as its level\'s mark, in the same places, and it is read back', () => {
  const text = 'Plan\n- one\n  - two\n    - three\n1. four\nno - sign'
  const shown = d.docDrawn(text)
  assert.equal(shown, 'Plan\n• one\n  ◦ two\n    ▪ three\n1. four\nno - sign')
  assert.equal(shown.length, text.length)
  assert.equal(d.docUndrawn(shown), text)
  assert.equal(d.docUndrawn('a • b'), 'a • b')
})
