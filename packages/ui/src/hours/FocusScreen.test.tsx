import { vi } from 'vitest';
import { boomerang, idOf, insertAt, nightKey, remove, setDone, setSlot, setState, slotKey } from '@hissypad/core';
import { MemoryStore, shiftDay } from '@hissypad/core/hours';
import { applyAll, cmdFoldSection, dayNow, laterShown, loadPad, resetStore, setSortOpener, sortScope, todayShown, usePad, visibleIds } from '@hissypad/state';
import { cmdSetSlot, createDayStore, createFlagStore } from '@hissypad/state/hours';

import { act, fireEvent, render, screen } from '../testing/rntl';
import { FocusScreen, TodayScreen } from './FocusScreen';
import { LinesContext } from './HostedLines';
import { StoresProvider } from './provider';

// Thursday 2026-11-19, 14:25 local: 2pm is in progress.
const clock = () => new Date(2026, 10, 19, 14, 25);
const all = () => usePad.getState().all;
const id = (text: string) => idOf(all(), text);

// The host's editor, reduced to what matters here: it draws the store's rows.
// (The rows a folded section of Today hides are left out, as the apps' editors leave them out.)
// The top-level line the view puts first.
function firstTop(): string | undefined {
  return Object.values(usePad.getState().rows)
    .filter((r) => r.parentId === null)
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))[0]?.id;
}

function HostRows() {
  const rows = usePad((s) => s.rows);
  usePad((s) => s.folded);
  return <p data-testid="host-rows">{visibleIds().map((id) => rows[id]!.text).sort().join(' | ')}</p>;
}

async function stores() {
  resetStore('call the bank\nsend invoice\nbuy milk');
  await loadPad();
  const rows = new MemoryStore();
  const day = createDayStore(rows, clock);
  const flags = createFlagStore(rows);
  await flags.getState().load();
  return { day, flags };
}

describe('the focus screen', () => {
  async function setup(at: { day: string; hour: number } | null = null) {
    const s = await stores();
    const on = { onGo: vi.fn() };
    await render(
      <StoresProvider {...s}>
        <LinesContext.Provider value={() => <HostRows />}>
          <FocusScreen at={at} clock={clock} {...on} />
        </LinesContext.Provider>
      </StoresProvider>,
    );
    return on;
  }

  it('is the hour the clock is in: its line, its pad, and nothing of the day around it', async () => {
    const on = await setup();
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 14), [id('send invoice')]));
    // The hour line says the hour and the day. Nothing leads to the list of every hour
    // (deprecated 2026-12-03).
    expect(screen.getByLabelText('2pm, Right now, Thu, Nov 19')).toHaveTextContent('2pmRight nowThu, Nov 19');
    expect(screen.queryByLabelText('Show every hour')).toBeNull();
    // Under it, the day's hours as boxes: a tap on one goes to that hour (the hour the clock
    // is in as following it), and the hour on screen is marked.
    expect(screen.getByRole('group', { name: /^No hour of this day is marked done yet\./ })).toBeTruthy();
    expect(screen.getByLabelText('Go to 2pm')).toHaveAttribute('aria-current', 'true');
    await fireEvent.press(screen.getByLabelText('Go to 9am'));
    expect(on.onGo).toHaveBeenLastCalledWith({ day: '2026-11-19', hour: 9 });
    await fireEvent.press(screen.getByLabelText('Go to 11pm'));
    expect(on.onGo).toHaveBeenLastCalledWith({ day: '2026-11-19', hour: 23 });
    await fireEvent.press(screen.getByLabelText('Go to 2pm'));
    expect(on.onGo).toHaveBeenLastCalledWith(null);
    // Another day, the same hour: the double arrows around the hour's own, and the day beside
    // the hour opens the calendar.
    await fireEvent.press(screen.getByLabelText('Earlier day'));
    expect(on.onGo).toHaveBeenLastCalledWith({ day: '2026-11-18', hour: 14 });
    await fireEvent.press(screen.getByLabelText('Later day'));
    expect(on.onGo).toHaveBeenLastCalledWith({ day: '2026-11-20', hour: 14 });
    expect(screen.getByLabelText('Pick a day')).toHaveTextContent('Right nowThu, Nov 19');
    expect(screen.queryByLabelText('Sat, Nov 28')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Pick a day'));
    expect(screen.getByLabelText('Thu, Nov 19, today')).toHaveAttribute('aria-current', 'date');
    await fireEvent.press(screen.getByLabelText('Sat, Nov 28'));
    expect(on.onGo).toHaveBeenLastCalledWith({ day: '2026-11-28', hour: 14 });
    expect(screen.queryByLabelText('Sat, Nov 28')).toBeNull();
    // The hour's pad is the store's view of that hour, drawn by the host.
    expect(usePad.getState().slotId).toBe('2026-11-19T14');
    expect(screen.getByTestId('host-rows').textContent).toBe('send invoice');
    expect(screen.getByLabelText('Add a line to this hour')).toBeTruthy();
    // Floating over the pad: a new line, and a line found in any pad.
    expect(screen.getByLabelText('New line in this hour')).toBeTruthy();
    expect(screen.getByLabelText('Find a line in a pad for this hour')).toBeTruthy();
    // No Fresh start, no count of the hour's lines, no other hour's row, nothing to close.
    expect(screen.queryByText('Fresh start')).toBeNull();
    expect(screen.queryByLabelText(/of \d+ done/)).toBeNull();
    expect(screen.queryByText('Close')).toBeNull();
    // How the sync stands, at the bottom.
    expect(screen.getByRole('status')).toHaveTextContent('Saved on this device only.');
    expect(screen.queryByLabelText('Back to the hour it is now')).toBeNull();
  });

  it('puts a dot under an hour that has passed with a line left to do, and under no other', async () => {
    await setup();
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 11), [id('call the bank')]));
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 14), [id('send invoice')]));
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 16), [id('buy milk')]));
    // Past and open: a dot. The hour it is now and an hour ahead: none.
    expect(screen.getByLabelText('Go to 11am, lines left to do')).toBeTruthy();
    expect(screen.getByLabelText('Go to 2pm')).toBeTruthy();
    expect(screen.getByLabelText('Go to 4pm')).toBeTruthy();
    // A line being worked on is not left behind.
    await act(async () => void applyAll((rows, ctx) => setState(rows, ctx, [id('call the bank')], 'doing')));
    expect(screen.getByLabelText('Go to 11am')).toBeTruthy();
    await act(async () => void applyAll((rows, ctx) => setState(rows, ctx, [id('call the bank')], 'open')));
    expect(screen.getByLabelText('Go to 11am, lines left to do')).toBeTruthy();
    await act(async () => void applyAll((rows, ctx) => setDone(rows, ctx, [id('call the bank')], true)));
    expect(screen.getByLabelText('Go to 11am')).toBeTruthy();
  });

  it('lets an hour that has passed be declared lost, with lines in it or none, and taken back', async () => {
    const s = await stores();
    const at = { day: '2026-11-19', hour: 11 };
    const tree = (
      <StoresProvider {...s}>
        <LinesContext.Provider value={() => <HostRows />}>
          <FocusScreen at={at} clock={clock} onGo={vi.fn()} />
        </LinesContext.Provider>
      </StoresProvider>
    );
    await render(tree);
    // 11am has passed and holds nothing: it can be marked as lost, which its box says.
    expect(screen.getByText('What is this hour for?')).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText('Mark this hour as lost'));
    expect(s.day.getState().byHour[11]).toMatchObject({ day: '2026-11-19', hour: 11, lost: true });
    expect(screen.getByLabelText('Go to 11am, lost')).toBeTruthy();
    expect(screen.getByText('This hour was lost.')).toBeTruthy();
    expect(screen.getByRole('group', { name: /Lost 1h; Not done 13h\.$/ })).toBeTruthy();
    // A line in the hour changes nothing (Kevin, 2026-12-23): it is still lost, and can be
    // taken back and marked again with the line in it.
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 11), [id('call the bank')]));
    expect(screen.getByLabelText('Go to 11am, lost, lines left to do')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('This hour is marked as lost. Take it back'));
    expect(s.day.getState().byHour[11]).toMatchObject({ lost: false });
    expect(screen.getByLabelText('Go to 11am, lines left to do')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Mark this hour as lost'));
    expect(screen.getByLabelText('Go to 11am, lost, lines left to do')).toBeTruthy();
    expect(screen.getByRole('group', { name: /Lost 1h; Not done 13h\.$/ })).toBeTruthy();
  });

  it('offers no hour that is still running or still to come to be lost', async () => {
    await setup();
    expect(screen.queryByLabelText('Mark this hour as lost')).toBeNull();
    await setup({ day: '2026-11-19', hour: 16 });
    expect(screen.queryByLabelText('Mark this hour as lost')).toBeNull();
  });

  it('adds a line at the top of the hour from the floating +, given the hour', async () => {
    await setup();
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 14), [id('send invoice'), id('buy milk')]));
    await fireEvent.press(screen.getByLabelText('New line in this hour'));
    const made = usePad.getState().editing!.id;
    expect(all()[made]).toMatchObject({ parentId: null, slot: '2026-11-19T14' });
    expect(firstTop()).toBe(made);
  });

  it('in the hour it is now, hints at the lines today\'s earlier hours left open, and goes to the first', async () => {
    const on = await setup();
    expect(screen.queryByLabelText(/in earlier hours today/)).toBeNull();
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 11), [id('buy milk')]));
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 9), [id('send invoice')]));
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 15), [id('call the bank')]));
    const hint = screen.getByLabelText('2 open lines in earlier hours today. Go to 9am');
    expect(hint).toHaveTextContent('2 open in earlier hours today, from 9am');
    await fireEvent.press(hint);
    expect(on.onGo).toHaveBeenLastCalledWith({ day: '2026-11-19', hour: 9 });
    // One crossed out: one left.
    await act(async () => void applyAll((rows, ctx) => setDone(rows, ctx, [id('send invoice')], true)));
    expect(screen.getByLabelText('1 open line in earlier hours today. Go to 11am')).toBeTruthy();
  });

  it('gives no such hint in another hour', async () => {
    await setup({ day: '2026-11-19', hour: 12 });
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 9), [id('send invoice')]));
    expect(screen.queryByLabelText(/in earlier hours today/)).toBeNull();
  });

  it('says the hours before and after with the start of what each holds, and goes to them', async () => {
    const on = await setup();
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 15), [id('buy milk'), id('call the bank')]));
    await act(async () => void cmdSetSlot(slotKey('2026-11-19', 13), [id('send invoice')]));
    // Each says its first line.
    await fireEvent.press(screen.getByLabelText('Previous hour, 1pm: send invoice'));
    expect(on.onGo).toHaveBeenLastCalledWith({ day: '2026-11-19', hour: 13 });
    await fireEvent.press(screen.getByLabelText('Next hour, 3pm: call the bank'));
    expect(on.onGo).toHaveBeenLastCalledWith({ day: '2026-11-19', hour: 15 });
  });

  it('on another hour says its day, offers the way back to now, and follows the clock again from there', async () => {
    const on = await setup({ day: '2026-11-20', hour: 0 });
    expect(screen.getByLabelText('12am, Tomorrow, Fri, Nov 20')).toBeTruthy();
    expect(usePad.getState().slotId).toBe('2026-11-20T00');
    // Over midnight, by the calendar.
    await fireEvent.press(screen.getByLabelText('Previous hour, 11pm'));
    expect(on.onGo).toHaveBeenLastCalledWith({ day: '2026-11-19', hour: 23 });
    await fireEvent.press(screen.getByLabelText('Back to the hour it is now'));
    expect(on.onGo).toHaveBeenLastCalledWith(null);
  });

  it('steps onto the hour the clock is in as following it, not as a fixed hour', async () => {
    const on = await setup({ day: '2026-11-19', hour: 13 });
    // Another hour of today says how far off it is, not "Today".
    expect(screen.getByLabelText('1pm, 1 hour ago, Thu, Nov 19')).toHaveTextContent('1pm1 hour agoThu, Nov 19');
    await fireEvent.press(screen.getByLabelText('Next hour, 2pm'));
    expect(on.onGo).toHaveBeenLastCalledWith(null);
  });

  it('has no Today button under the hour: the nav has the way to Today and its counts', async () => {
    await setup();
    // Today is a view of the lines given to the day the store is in (not this screen's clock).
    const { day } = dayNow();
    await act(async () => {
      applyAll((rows, ctx) => {
        let out = rows;
        for (const text of ['draft the post', 'water the plants', 'old news']) out = insertAt(out, ctx, { parentId: null, afterId: null }, text).rows;
        out = setSlot(out, ctx, ['draft the post', 'water the plants', 'old news'].map((text) => idOf(out, text)), day);
        return setDone(out, ctx, [idOf(out, 'old news')], true, true);
      });
      cmdSetSlot(slotKey(day, 16), [id('water the plants')]);
    });
    // The button that was here from 2026-12-04 to 2026-12-10 is gone, with its counts.
    expect(screen.queryByLabelText(/^Today/)).toBeNull();
    expect(screen.queryByText(/to schedule|hours planned/)).toBeNull();
    expect(screen.queryByLabelText(/^Unscheduled/)).toBeNull();
    expect(screen.queryByLabelText(/^Schedule/)).toBeNull();
  });
});

describe('the hour line of an hour still to come today', () => {
  it('says in how many hours it starts', async () => {
    const s = await stores();
    await render(
      <StoresProvider {...s}>
        <FocusScreen at={{ day: '2026-11-19', hour: 17 }} clock={clock} onGo={() => {}} />
      </StoresProvider>,
    );
    expect(screen.getByLabelText('5pm, In 3 hours, Thu, Nov 19')).toBeTruthy();
  });
});

describe('Today inside Hours', () => {
  async function setup() {
    const s = await stores();
    // Two lines of the Inbox given to the day, one of them then put in an hour of it.
    const { day } = dayNow();
    applyAll((rows, ctx) => {
      let out = rows;
      for (const text of ['draft the post', 'water the plants']) out = insertAt(out, ctx, { parentId: null, afterId: null }, text).rows;
      return setSlot(out, ctx, [idOf(out, 'draft the post'), idOf(out, 'water the plants')], day);
    });
    cmdSetSlot(slotKey(day, 16), [id('water the plants')]);
    const view = await render(
      <StoresProvider {...s}>
        <LinesContext.Provider value={() => <HostRows />}>
          <TodayScreen />
        </LinesContext.Provider>
      </StoresProvider>,
    );
    return { view, day };
  }

  it('shows the whole day as a pad, its own lines and the ones with an hour, with no way back: it is a mode', async () => {
    await setup();
    expect(todayShown()).toBe(true);
    expect(usePad.getState().partId).toBeNull();
    expect(screen.getByTestId('host-rows').textContent).toBe('draft the post | water the plants');
    expect(screen.getByRole('heading', { name: 'Today' })).toBeTruthy();
    expect(screen.queryByLabelText(/Back to the hour/)).toBeNull();
    // Its tab counts the one line still waiting for an hour, and says nothing with none.
    expect(screen.getByRole('tab', { name: 'Today, 1 to schedule' })).toHaveTextContent(/^Today\s+1$/);
    await act(async () => { cmdSetSlot(slotKey(dayNow().day, 17), [id('draft the post')]); });
    expect(screen.getByRole('tab', { name: 'Today' })).toHaveTextContent(/^Today$/);
  });

  it('has Future and Remind as its other tabs: what is given to a later day is in Future, a reminder in Remind, neither in Today, and the pad is back when the screen goes', async () => {
    const { view, day } = await setup();
    await act(async () => applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'water the plants')], '2099-01-01')));
    expect(day < '2099').toBe(true);
    expect(screen.getByTestId('host-rows').textContent).toBe('draft the post');
    expect(screen.getByRole('tab', { name: /^Today/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByLabelText('New line in Today')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'Future' })));
    expect(laterShown()).toBe(true);
    expect(usePad.getState().laterPart).toBe('future');
    expect(screen.getByRole('tab', { name: 'Future' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('host-rows').textContent).toBe('water the plants');
    // Remind has the lines with a reminder and nothing else; from tab to tab Later is never given back.
    await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'Remind' })));
    expect([laterShown(), usePad.getState().laterPart]).toEqual([true, 'remind']);
    expect(screen.getByRole('tab', { name: 'Remind' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('host-rows').textContent).toBe('');
    expect(screen.queryByLabelText('New line in Today')).toBeNull();
    await act(async () => fireEvent.press(screen.getByRole('tab', { name: /^Today/ })));
    expect(todayShown()).toBe(true);
    expect(screen.getByTestId('host-rows').textContent).toBe('draft the post');
    // Left on Later, the screen gives the pad back as it goes.
    await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'Future' })));
    await act(async () => view.unmount());
    expect([laterShown(), todayShown()]).toEqual([false, false]);
  });

  it('leaves out the lines of a folded section, and has them back when it is opened', async () => {
    const { day } = await setup();
    // (The lines with an hour are part of the day's list since 2026-12-10; Tonight folds.)
    await act(async () => applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'water the plants')], nightKey(day))));
    await act(async () => cmdFoldSection('tonight', true));
    expect(screen.getByTestId('host-rows').textContent).toBe('draft the post');
    await act(async () => cmdFoldSection('tonight'));
    expect(screen.getByTestId('host-rows').textContent).toBe('draft the post | water the plants');
  });

  it('has a floating button for a new line at the top, away while a line is typed in', async () => {
    const { day } = await setup();
    await fireEvent.press(screen.getByLabelText('New line in Today'));
    // The new line is a line of the Inbox, given to the day with no hour, first in the day.
    const made = usePad.getState().editing!.id;
    expect(all()[made]).toMatchObject({ parentId: null, slot: day });
    expect(firstTop()).toBe(made);
    expect(screen.queryByLabelText('New line in Today')).toBeNull();
  });

  it('shows or hides the day\'s archived lines with the same toggle as an hour\'s', async () => {
    await setup();
    expect(screen.queryByLabelText(/archived/)).toBeNull();
    await act(async () => applyAll((rows, ctx) => remove(rows, ctx, [idOf(rows, 'draft the post')])));
    expect(screen.getByTestId('host-rows').textContent).toBe('draft the post | water the plants');
    await fireEvent.press(screen.getByLabelText('Hide archived items'));
    expect(screen.getByTestId('host-rows').textContent).toBe('water the plants');
    await fireEvent.press(screen.getByLabelText('Show 1 archived item'));
    expect(screen.getByTestId('host-rows').textContent).toBe('draft the post | water the plants');
  });

  it('archives the day\'s completed lines from a note at the top, as the pad does', async () => {
    await setup();
    expect(screen.queryByLabelText(/completed/)).toBeNull();
    await act(async () => applyAll((rows, ctx) => setDone(rows, ctx, [idOf(rows, 'water the plants')], true)));
    const plants = idOf(all(), 'water the plants');
    await fireEvent.press(screen.getByLabelText('Archive 1 completed'));
    expect(all()[plants]!.deletedAt).not.toBeNull();
    expect(all()[plants]!.trashed).toBeFalsy();
    expect(all()[idOf(all(), 'draft the post')]!.deletedAt).toBeNull();
    expect(screen.queryByLabelText(/completed/)).toBeNull();
  });

  it('keeps the notes\' line under the tabs whether it holds a note or not, so no line moves', async () => {
    await setup();
    const line = screen.getByTestId('today-notes');
    // (Sort is there while the day has a line left to do: an icon, at the right end.)
    expect(line.textContent).toBe('');
    expect(screen.getByLabelText("Sort today's lines, one at a time")).toBeTruthy();
    // Inside the tabs: after the row of tabs, before the lines.
    const tabs = screen.getByRole('tablist');
    expect(tabs.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.compareDocumentPosition(screen.getByTestId('host-rows')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async () => applyAll((rows, ctx) => setDone(rows, ctx, [idOf(rows, 'water the plants')], true)));
    expect(screen.getByTestId('today-notes')).toBe(line);
    expect(line.textContent).toBe('Archive 1 completed');
    // Future and Remind have their own, while they have a line to deal.
    await act(async () => applyAll((rows, ctx) => boomerang(rows, ctx, [idOf(rows, 'draft the post')], shiftDay(dayNow().day, 2), dayNow().day)));
    await fireEvent.press(screen.getByRole('tab', { name: /Remind/ }));
    let scope: unknown = null;
    setSortOpener(() => { scope = sortScope(); });
    await fireEvent.press(screen.getByLabelText("Sort Remind's lines, one at a time"));
    expect(scope).toEqual({ kind: 'later' });
    setSortOpener(null);
    await fireEvent.press(screen.getByRole('tab', { name: /Future/ }));
    expect(screen.queryByLabelText(/^Sort /)).toBeNull();
  });

  it('gives the pad back when it goes', async () => {
    const { view } = await setup();
    expect(usePad.getState().dayId).not.toBeNull();
    await act(async () => view.unmount());
    expect(todayShown()).toBe(false);
    expect(usePad.getState()).toMatchObject({ dayId: null, partId: null });
  });
});
