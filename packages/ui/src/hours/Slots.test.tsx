import { useState } from 'react';
import { vi } from 'vitest';
import { fireEvent as dom } from '@testing-library/react';
import { idOf, insertAt, setDone, slotDoneExtra, slotKey } from '@hissypad/core';
import { dayDate, daySlots, hourLabel, MemoryStore, slotState, type Slot } from '@hissypad/core/hours';
import { applyAll, cmdDeleteSelection, cmdSetText, loadPad, resetStore, select, setWallClock, usePad, zoomTo } from '@hissypad/state';
import { cmdSetSlot, cmdSlotUnarchive, createDayStore, createFlagStore, openHours, setSlotFinder } from '@hissypad/state/hours';

import { act, fireEvent, render, screen, within } from '../testing/rntl';
import { drawHours } from './drawn';
import { FocusScreen } from './FocusScreen';
import { LinesContext } from './HostedLines';
import { StoresProvider } from './provider';
import { SlotPicker } from './SlotPicker';

// Thursday 2026-11-19, 14:25 local: 2pm is in progress.
const clock = () => new Date(2026, 10, 19, 14, 25);
// The store's "has this hour passed" goes by the same clock.
beforeEach(() => setWallClock(clock));
afterEach(() => setWallClock(null));
const all = () => usePad.getState().all;
const id = (text: string) => idOf(all(), text);
// The Inbox's lines, top down.
const tops = () => Object.values(all()).filter((r) => r.parentId === null && r.deletedAt === null).sort((a, b) => (a.rank < b.rank ? -1 : 1)).map((r) => r.text);
const cross = (line: string) => applyAll((rows, ctx) => setDone(rows, ctx, [line], true, true));

// The host's editor, reduced to what matters here: it draws the store's rows.
function HostRows() {
  const rows = usePad((s) => s.rows);
  return <p data-testid="host-rows">{Object.values(rows).map((r) => r.text).sort().join(' | ')}</p>;
}

// What each hour of the day holds, in words: its first line, its lines done out of all, its
// state and the lines crossed out in it beside its own. The app had a list of a day's hours
// that said this (DayScreen, deleted 2026-12-03); the tests keep one, drawn from the same
// `drawHours` the strip of hours uses. A press on a row puts the focus screen on that hour.
function HourList({ onPick }: { onPick(slot: Slot): void }) {
  const rows = usePad((s) => s.all);
  const extras = slotDoneExtra(rows);
  return (
    <>
      {drawHours(daySlots('2026-11-19', 0), {}, rows, {} as never, 0).map(({ day, hour, says, count }) => {
        const state = slotState(day, hour, clock());
        const total = count.done + count.open;
        const extra = extras[slotKey(day, hour)] ?? 0;
        const spoken = [
          says.title || (says.from !== null ? '(blank line)' : state === 'future' ? 'not yet' : 'blank'),
          total > 1 ? `${count.done} of ${total} done` : null,
          says.state === 'open' ? null : says.state,
          extra > 0 ? `${extra} more done` : null,
        ].filter(Boolean).join(', ');
        return (
          <button key={hour} type="button" aria-label={`${hourLabel(hour)}${state === 'now' ? ', now' : ''}: ${spoken}`} onClick={() => onPick({ day, hour })} />
        );
      })}
    </>
  );
}

function Both() {
  const [at, setAt] = useState<Slot | null>(null);
  return (
    <>
      <HourList onPick={setAt} />
      <FocusScreen at={at} clock={clock} onGo={setAt} onPart={() => {}} />
    </>
  );
}

// `host`: with an editor handed in, as both apps do. Without one an open hour draws no lines.
async function setup(host = false) {
  resetStore('call the bank\nsend invoice\nbuy milk');
  await loadPad();
  const store = new MemoryStore();
  const day = createDayStore(store, clock);
  const flags = createFlagStore(store);
  await flags.getState().load();
  await render(
    <StoresProvider day={day} flags={flags}>
      <LinesContext.Provider value={host ? () => <HostRows /> : null}>
        <Both />
      </LinesContext.Provider>
    </StoresProvider>,
  );
  await screen.findByLabelText('2pm, now: blank');
  return { day };
}
const hosted = () => setup(true);

describe('the pad\'s lines in an hour', () => {
  it('titles an hour with its first line and its lines done out of all, and is done when that line is', async () => {
    await setup();
    await act(async () => {
      select([id('call the bank'), id('send invoice'), id('buy milk')]);
      cmdSetSlot(slotKey('2026-11-19', 14));
    });
    // The first line as the pad has them, and how many of the hour's lines are done.
    expect(screen.getByLabelText('2pm, now: call the bank, 0 of 3 done')).toBeTruthy();
    // The hour's own screen has no count.
    expect(screen.queryByText('0/3')).toBeNull();
    // A later line crossed out changes nothing about the hour.
    await act(async () => void cross(id('send invoice')));
    expect(screen.getByLabelText('2pm, now: call the bank, 1 of 3 done')).toBeTruthy();
    // First item done = hour done. There is no switch for it.
    await act(async () => void cross(id('call the bank')));
    expect(screen.getByLabelText('2pm, now: call the bank, 2 of 3 done, done')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    // An hour with nothing assigned says nothing about items.
    expect(screen.getByLabelText('1pm: blank')).toBeTruthy();
  });

  it('says the lines put in the hour, not what is under them, and stores nothing on the hour', async () => {
    const { day } = await setup();
    await act(async () => {
      cmdSetSlot(slotKey('2026-11-19', 14), [id('send invoice'), id('buy milk')]);
    });
    expect(screen.getByLabelText('2pm, now: send invoice, 0 of 2 done')).toBeTruthy();
    await act(async () => {
      const invoice = id('send invoice');
      applyAll((rows, ctx) => insertAt(insertAt(rows, ctx, { parentId: invoice, afterId: null }, 'find the PO number').rows, ctx, { parentId: invoice, afterId: null }, 'export the PDF').rows);
      cross(id('export the PDF'));
      cross(id('buy milk'));
    });
    // The lines under one are not counted, nor as extra.
    expect(screen.getByLabelText('2pm, now: send invoice, 1 of 2 done')).toBeTruthy();
    expect(screen.queryByText(/^✕/)).toBeNull();
    // The hour has nothing of its own: no summary, no state, no flags to set.
    expect(day.getState().byHour[14]).toBeUndefined();
    expect(screen.queryByText('Summary')).toBeNull();
    expect(screen.queryByText('Flags')).toBeNull();
    expect(screen.queryByText('Clear this hour')).toBeNull();
  });

  it('keeps the lines crossed out during an hour that were not assigned to it behind a text toggle', async () => {
    await setup();
    await act(async () => {
      select([id('call the bank')]);
      cmdSetSlot(slotKey('2026-11-19', 14));
      cross(id('call the bank'));
      // Crossed out at 2:25pm (the clock) without an hour of its own, then cleared.
      const t = clock().toISOString();
      usePad.setState((s) => {
        const r = { ...s.all[id('buy milk')]!, done: true, doneAt: t, deletedAt: t };
        return { all: { ...s.all, [r.id]: r } };
      });
    });
    expect(screen.getByLabelText('2pm, now: call the bank, done, 1 more done')).toBeTruthy();
    // Open, the hour draws no title row: the count is on the toggle at its foot.
    expect(screen.getByText(/✕1 done/)).toBeTruthy();
    // Not listed until asked for.
    expect(screen.queryByRole('list', { name: 'Lines done in this hour' })).toBeNull();
    const toggle = screen.getByLabelText('Done in this hour: 1');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await fireEvent.press(toggle);
    const list = screen.getByRole('list', { name: 'Lines done in this hour' });
    expect(within(list).getByText('buy milk')).toBeTruthy();
    expect(within(list).queryByText('call the bank')).toBeNull();
    // It reads like a hit in Search: the pad it is in under its text.
    expect(within(list).getByText('Inbox')).toBeTruthy();
    expect(within(list).getByRole('listitem')).toHaveAttribute('aria-label', 'buy milk, Inbox');
    await fireEvent.press(screen.getByLabelText('Done in this hour: 1'));
    expect(screen.queryByRole('list', { name: 'Lines done in this hour' })).toBeNull();
  });

  it('offers an empty card when no line of the hour is left to do, and the space under the lines when one is', async () => {
    await hosted();
    // An hour with nothing in it: an empty card that takes the tap, with find at its top right.
    expect(screen.getByText('What is this hour for?')).toBeTruthy();
    expect(screen.getAllByLabelText('Find a line in a pad for this hour')).toHaveLength(1);
    await fireEvent.press(screen.getByLabelText('Add a line to this hour'));
    const made = usePad.getState().editing!.id;
    await act(async () => void cmdSetText(made, 'renew passport'));
    expect(all()[made]).toMatchObject({ text: 'renew passport', slot: '2026-11-19T14' });
    // It is a line of the Inbox, at its top: Today is no pad to hold it.
    expect(all()[made]!.parentId).toBeNull();
    expect(tops()[0]).toBe('renew passport');
    expect(screen.getByLabelText('2pm, now: renew passport')).toBeTruthy();
    // The line is the hour's current item (the host draws it as the card): no empty card,
    // and the next tap, on the space under the lines, opens a line after it.
    expect(screen.queryByText('What is this hour for?')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Add a line to this hour'));
    const next = usePad.getState().editing!.id;
    await act(async () => void cmdSetText(next, 'book the dentist'));
    expect(screen.getByLabelText('2pm, now: renew passport, 0 of 2 done')).toBeTruthy();
    // Everything done: the empty card is back, asking for what is next.
    await act(async () => {
      usePad.setState({ editing: null });
      cross(made);
      cross(next);
    });
    expect(screen.getByText('What is next?')).toBeTruthy();
    expect(screen.getAllByLabelText('Find a line in a pad for this hour')).toHaveLength(1);
  });

  it('puts a line into an hour that has not come', async () => {
    await hosted();
    await fireEvent.press(screen.getByLabelText('5pm: not yet'));
    await fireEvent.press(screen.getByLabelText('Add a line to this hour'));
    await act(async () => void cmdSetText(usePad.getState().editing!.id, 'pack for the trip'));
    expect(all()[id('pack for the trip')]!.slot).toBe('2026-11-19T17');
    expect(screen.getByLabelText('5pm: pack for the trip')).toBeTruthy();
  });

  it('offers no Fresh start on an hour any more', async () => {
    await setup();
    await act(async () => {
      select([id('call the bank'), id('send invoice')]);
      cmdSetSlot(slotKey('2026-11-19', 14));
    });
    expect(screen.queryByLabelText(/^Fresh start/)).toBeNull();
    expect(screen.queryByText('Fresh start')).toBeNull();
  });

  it('asks the app for its search from the hour\'s search button', async () => {
    await setup();
    const asked: string[] = [];
    setSlotFinder((slot) => asked.push(slot));
    try {
      await fireEvent.press(screen.getByLabelText('Find a line in a pad for this hour'));
      expect(asked).toEqual(['2026-11-19T14']);
    } finally {
      setSlotFinder(null);
    }
  });
});

describe('SlotPicker', () => {
  it('opens on today, marks the hour in progress and picks an hour of another day', async () => {
    const onPick = vi.fn();
    await render(<SlotPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText('Which hour is this line for?')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: '2pm, now' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not scheduled' })).toHaveAttribute('aria-disabled', 'true');
    // Nothing is picked yet, so there is nothing to confirm.
    expect(screen.getByRole('button', { name: 'Pick an hour' })).toHaveAttribute('aria-disabled', 'true');
    await fireEvent.press(screen.getByLabelText('The day after'));
    await fireEvent.press(screen.getByRole('checkbox', { name: '9am' }));
    // A pick is shown, not sent: the hour is checked and the button says it.
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: '9am' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Picked Tomorrow 9am. Tap an hour to add it or take it out.')).toBeTruthy();
    // Another tap adds its hour, and a tap on a picked one takes it out.
    await fireEvent.press(screen.getByRole('checkbox', { name: '10am' }));
    expect(screen.getByRole('checkbox', { name: '9am' })).toHaveAttribute('aria-checked', 'true');
    await fireEvent.press(screen.getByRole('checkbox', { name: '9am' }));
    expect(screen.getByRole('checkbox', { name: '9am' })).toHaveAttribute('aria-checked', 'false');
    await fireEvent.press(screen.getByRole('button', { name: 'Put in Tomorrow 10am' }));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith('2026-11-20T10');
  });

  it('picks hours that are apart with a tap on each, on more than one day', async () => {
    const onPick = vi.fn();
    await render(<SlotPicker value="2026-11-19T08" onPick={onPick} onCancel={() => {}} clock={clock} />);
    // 9am has passed: the first tap on it only asks.
    await fireEvent.press(screen.getByRole('checkbox', { name: '9am, passed' }));
    // The first tap starts from nothing: the hour the line is in is not kept.
    await fireEvent.press(screen.getByRole('checkbox', { name: '9am' }));
    expect(screen.getByRole('checkbox', { name: '8am' })).toHaveAttribute('aria-checked', 'false');
    await fireEvent.press(screen.getByRole('checkbox', { name: '4pm' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: '3pm' }));
    expect(screen.getByRole('button', { name: 'Put in Today 9am, 3pm-5pm' })).toBeTruthy();
    // The hours picked stay while the day is stepped.
    await fireEvent.press(screen.getByLabelText('The day after'));
    expect(screen.getByRole('checkbox', { name: '9am' })).toHaveAttribute('aria-checked', 'false');
    await fireEvent.press(screen.getByRole('checkbox', { name: '7am' }));
    await fireEvent.press(screen.getByRole('button', { name: /^Put in Today 9am, 3pm-5pm; .*7am$/ }));
    expect(onPick).toHaveBeenCalledWith('2026-11-19T09,2026-11-19T15+2,2026-11-20T07');
  });

  it('has nothing to confirm once every hour picked is taken out again', async () => {
    await render(<SlotPicker value={null} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    await fireEvent.press(screen.getByRole('checkbox', { name: '5pm' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: '5pm' }));
    expect(screen.getByRole('button', { name: 'Pick an hour' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the day on one line and jumps to a day picked from the calendar', async () => {
    const onPick = vi.fn();
    await render(<SlotPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
    const days = screen.getByRole('navigation', { name: 'Days' });
    expect(days).toHaveTextContent('Today');
    expect(days).toHaveTextContent(dayDate('2026-11-19'));
    await fireEvent.press(screen.getByLabelText('Pick a day'));
    await fireEvent.press(screen.getByLabelText(dayDate('2026-11-27')));
    expect(screen.queryByLabelText('Later month')).toBeNull();
    await fireEvent.press(screen.getByRole('checkbox', { name: '9am' }));
    await fireEvent.press(screen.getByRole('button', { name: /^Put in/ }));
    expect(onPick).toHaveBeenCalledWith('2026-11-27T09');
  });

  it('opens on the hour the lines are in and can take them out of it', async () => {
    const onPick = vi.fn();
    await render(<SlotPicker value="2026-11-21T08" count={3} onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText('Which hour are these 3 lines for?')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: '8am' })).toHaveAttribute('aria-checked', 'true');
    await fireEvent.press(screen.getByRole('button', { name: 'Not scheduled' }));
    expect(onPick).toHaveBeenCalledWith(null);
  });

  it('has Right Now: the hour the clock is in, whatever day is on screen, and not for a setting', async () => {
    const onPick = vi.fn();
    const view = await render(<SlotPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
    await fireEvent.press(screen.getByLabelText('The day after'));
    await fireEvent.press(screen.getByRole('button', { name: 'Right now, 2pm' }));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith('2026-11-19T14');
    // A line already in this hour, and nothing else, has the button off.
    await view.rerender(<SlotPicker key="here" value="2026-11-19T14" onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByRole('button', { name: 'Right now, 2pm' })).toHaveAttribute('aria-disabled', 'true');
    await view.rerender(<SlotPicker key="setting" value={null} title="The right side" onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.queryByRole('button', { name: 'Right now, 2pm' })).toBeNull();
  });

  it('has Right Now over the days, and a way back to today beside the calendar', async () => {
    await render(<SlotPicker value={null} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    const now = screen.getByRole('button', { name: 'Right now, 2pm' });
    const days = screen.getByRole('navigation', { name: 'Days' });
    expect(now.compareDocumentPosition(days) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No button on today itself.
    expect(screen.queryByRole('button', { name: 'Go to today' })).toBeNull();
    await fireEvent.press(screen.getByLabelText('The day before'));
    await fireEvent.press(screen.getByLabelText('The day before'));
    expect(days).toHaveTextContent(dayDate('2026-11-17'));
    await fireEvent.press(within(days).getByRole('button', { name: 'Go to today' }));
    expect(days).toHaveTextContent(dayDate('2026-11-19'));
    expect(screen.queryByRole('button', { name: 'Go to today' })).toBeNull();
  });

  it('asks before a day or an hour that has passed, and takes it at the second tap', async () => {
    const onPick = vi.fn();
    await render(<SlotPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
    // Today: the hours before this one. The hour it is now and the ones to come are as ever.
    expect(screen.getByRole('checkbox', { name: '1pm, passed' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: '3pm' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Today, no hour' })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('The day before'));
    await fireEvent.press(screen.getByRole('button', { name: 'Yesterday, no hour, passed' }));
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByText('That has passed, and this line is not done. Tap it again to put it there anyway.')).toBeTruthy();
    // Asked once, the past is open: its hours too.
    await fireEvent.press(screen.getByRole('checkbox', { name: '9am' }));
    expect(screen.getByRole('button', { name: 'Put in Yesterday 9am' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Yesterday, no hour' }));
    expect(onPick).toHaveBeenCalledWith('2026-11-18');
  });

  it('asks nothing for lines that are done: those are put in the past at once', async () => {
    await setup();
    await act(async () => void cross(id('call the bank')));
    const onPick = vi.fn();
    const view = await render(<SlotPicker value={null} ids={[id('call the bank')]} onPick={onPick} onCancel={() => {}} clock={clock} />);
    await fireEvent.press(screen.getByRole('checkbox', { name: '9am' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Put in Today 9am' }));
    expect(onPick).toHaveBeenCalledWith('2026-11-19T09');
    // One of the lines still to do, and it asks.
    await view.rerender(<SlotPicker key="mixed" value={null} ids={[id('call the bank'), id('send invoice')]} count={2} onPick={onPick} onCancel={() => {}} clock={clock} />);
    await fireEvent.press(screen.getByRole('checkbox', { name: '9am, passed' }));
    expect(screen.getByText('That has passed, and these lines are not done. Tap it again to put them there anyway.')).toBeTruthy();
  });

  it('gives the line to the day on screen with no hour, from the footer', async () => {
    const onPick = vi.fn();
    await render(<SlotPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
    // The footer: out of every day, or the day on screen with no hour.
    expect(screen.getByRole('button', { name: 'Not scheduled' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Today, no hour' })).not.toHaveAttribute('aria-disabled', 'true');
    // The button follows the day the picker is on.
    await fireEvent.press(screen.getByLabelText('The day after'));
    expect(screen.queryByRole('button', { name: 'Today, no hour' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Tomorrow, no hour' }));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith('2026-11-20');
  });

  it('opens on the day of a line that has a day and no hour, with that day\'s button off', async () => {
    const onPick = vi.fn();
    await render(<SlotPicker value="2026-11-21" onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByRole('navigation', { name: 'Days' })).toHaveTextContent(dayDate('2026-11-21'));
    // No hour of the day is checked, and the day is the one it has already.
    expect(screen.queryByRole('checkbox', { checked: true })).toBeNull();
    const same = screen.getByRole('button', { name: /, no hour$/ });
    expect(same).toHaveAttribute('aria-disabled', 'true');
    await fireEvent.press(same);
    expect(onPick).not.toHaveBeenCalled();
    // It can still be taken out of the day, and another day's button is on.
    expect(screen.getByRole('button', { name: 'Not scheduled' })).not.toHaveAttribute('aria-disabled', 'true');
    await fireEvent.press(screen.getByLabelText('The day before'));
    await fireEvent.press(screen.getByRole('button', { name: 'Tomorrow, no hour' }));
    expect(onPick).toHaveBeenCalledWith('2026-11-20');
  });

  // A swipe as the mouse makes it: down on one hour, moved, up. jsdom has no layout, so the
  // line is given its place: at the page's corner, 480px wide, so each of its 24 boxes
  // takes 20px. The line reads its place on the next tick.
  const at = (place: number) => ({ x: place * 20 + 10, y: 20 });
  const swipe = async (from: number, to: number) => {
    const grid = screen.getByRole('group', { name: 'Hours' });
    Object.defineProperty(grid, 'offsetWidth', { configurable: true, value: 480 });
    const cell = screen.getAllByRole('checkbox')[from]!;
    const point = (h: number, buttons: number) => ({ clientX: at(h).x, clientY: at(h).y, pageX: at(h).x, pageY: at(h).y, button: 0, buttons });
    await act(async () => {
      dom.mouseDown(cell, point(from, 1));
      await new Promise((done) => setTimeout(done, 10));
      dom.mouseMove(cell, point(to, 1));
      dom.mouseUp(cell, point(to, 0));
    });
  };

  it('picks a run of hours with a swipe across them, either way', async () => {
    const onPick = vi.fn();
    await render(<SlotPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText('Tap the hours, or swipe across several.')).toBeTruthy();
    await swipe(14, 16);
    // The run is shown, its hours checked, and waits for the button.
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: '4pm' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'Put in Today 2pm-5pm' })).toBeTruthy();
    // Backwards: the run starts at the earlier hour. It is added to the first, and a run
    // that is apart from it stays apart.
    // (Those hours have passed: the first swipe over them only asks.)
    await swipe(12, 11);
    expect(screen.getByRole('button', { name: 'Put in Today 2pm-5pm' })).toBeTruthy();
    expect(screen.getByText(/^That has passed, and this line is not done\./)).toBeTruthy();
    await swipe(12, 11);
    expect(screen.getByRole('button', { name: 'Put in Today 11am-1pm, 2pm-5pm' })).toBeTruthy();
    await swipe(17, 13);
    await fireEvent.press(screen.getByRole('button', { name: 'Put in Today 11am-6pm' }));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenLastCalledWith('2026-11-19T11+7');
  });

  // The web dialog holds focus as it opens. A browser moves focus to what a mouse presses
  // unless the press is default-prevented, and the blur of an ancestor ended the swipe.
  it('swipes with a mouse while the box around the picker holds focus', async () => {
    const onPick = vi.fn();
    await render(
      <div tabIndex={-1} aria-label="Pick an hour">
        <SlotPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />
      </div>,
    );
    screen.getByLabelText('Pick an hour').focus();
    const cell = screen.getAllByRole('checkbox')[14]!;
    const moveFocus = (event: MouseEvent) => {
      if (!event.defaultPrevented) cell.focus();
    };
    document.addEventListener('mousedown', moveFocus);
    try {
      await swipe(14, 16);
    } finally {
      document.removeEventListener('mousedown', moveFocus);
    }
    await fireEvent.press(screen.getByRole('button', { name: 'Put in Today 2pm-5pm' }));
    expect(onPick).toHaveBeenLastCalledWith('2026-11-19T14+3');
  });

  it('draws the hours as four rows of six on a narrow window, and swipes down the rows', async () => {
    // react-native-web reads the window's width from the document's.
    const width = (value: number) => Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value });
    width(375);
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
    });
    try {
      const onPick = vi.fn();
      await render(<SlotPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
      // Each box says its hour, since a row has room for it.
      expect(screen.getByText('2pm')).toBeTruthy();
      // The rows are 66px tall with 4px between; the day is given 300px of width, 50 a box.
      const grid = screen.getByRole('group', { name: 'Hours' });
      Object.defineProperty(grid, 'offsetWidth', { configurable: true, value: 300 });
      const at = (place: number) => ({ x: (place % 6) * 50 + 25, y: Math.floor(place / 6) * 70 + 30 });
      const point = (p: number, buttons: number) => ({ clientX: at(p).x, clientY: at(p).y, pageX: at(p).x, pageY: at(p).y, button: 0, buttons });
      const cell = screen.getAllByRole('checkbox')[16]!;
      await act(async () => {
        dom.mouseDown(cell, point(16, 1));
        await new Promise((done) => setTimeout(done, 10));
        dom.mouseMove(cell, point(19, 1));
        dom.mouseUp(cell, point(19, 0));
      });
      await fireEvent.press(screen.getByRole('button', { name: 'Put in Today 4pm-8pm' }));
      expect(onPick).toHaveBeenCalledWith('2026-11-19T16+4');
    } finally {
      width(0);
      await act(async () => {
        window.dispatchEvent(new Event('resize'));
      });
    }
  });

  it('opens on today for a line left to do whose day has passed, with nothing checked', async () => {
    // An hour of two days ago, a day with no hour, a night.
    for (const value of ['2026-11-17T09', '2026-11-18', '2026-11-18N']) {
      const view = await render(<SlotPicker value={value} onPick={() => {}} onCancel={() => {}} clock={clock} />);
      expect(screen.getByRole('navigation', { name: 'Days' })).toHaveTextContent(`Today${dayDate('2026-11-19')}`);
      expect(screen.getByRole('checkbox', { name: '2pm, now' })).toBeTruthy();
      expect(screen.queryByRole('checkbox', { checked: true })).toBeNull();
      // It can be given to today with no hour, or taken out of its old time.
      expect(screen.getByRole('button', { name: 'Today, no hour' })).not.toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByRole('button', { name: 'Not scheduled' })).not.toHaveAttribute('aria-disabled', 'true');
      await view.unmount();
    }
  });

  it('opens on the first day still to come of a line with hours behind and ahead', async () => {
    await render(<SlotPicker value="2026-11-17T09,2026-11-21T08" onPick={() => {}} onCancel={() => {}} clock={clock} />);
    expect(screen.getByRole('navigation', { name: 'Days' })).toHaveTextContent(dayDate('2026-11-21'));
    expect(screen.getByRole('checkbox', { name: '8am' })).toHaveAttribute('aria-checked', 'true');
  });

  it('opens a done line on the past day it is in', async () => {
    await setup();
    await act(async () => void cross(id('call the bank')));
    await render(<SlotPicker value="2026-11-17T09" ids={[id('call the bank')]} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    expect(screen.getByRole('navigation', { name: 'Days' })).toHaveTextContent(dayDate('2026-11-17'));
    expect(screen.getByRole('checkbox', { name: '9am' })).toHaveAttribute('aria-checked', 'true');
  });

  it('opens a run with its hours checked', async () => {
    await render(<SlotPicker value="2026-11-19T14+2" onPick={() => {}} onCancel={() => {}} clock={clock} />);
    expect(screen.getByRole('checkbox', { name: '2pm, now' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('checkbox', { name: '3pm' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('checkbox', { name: '4pm' })).toHaveAttribute('aria-checked', 'false');
  });

  it('starts its line of hours at the hour the day starts at', async () => {
    const stores = await openHours();
    await act(async () => {
      await stores.day.getState().setStart(6);
    });
    try {
      const onPick = vi.fn();
      await render(<SlotPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
      const hours = screen.getAllByRole('checkbox').map((el) => el.getAttribute('aria-label'));
      expect(hours.slice(0, 3)).toEqual(['6am, passed', '7am, passed', '8am, passed']);
      expect(hours.at(-1)).toBe('5am');
      expect(screen.getByRole('navigation', { name: 'Days' })).toHaveTextContent('TodayThu, Nov 19');
      // An hour after midnight is still Thursday's, and is stored under Friday.
      await fireEvent.press(screen.getByRole('checkbox', { name: '1am' }));
      await fireEvent.press(screen.getByRole('button', { name: /^Put in/ }));
      expect(onPick).toHaveBeenCalledWith('2026-11-20T01');
      // A swipe across midnight is one run, from the hour it starts at.
      await swipe(17, 19);
      await fireEvent.press(screen.getByRole('button', { name: /^Put in/ }));
      expect(onPick).toHaveBeenLastCalledWith('2026-11-19T23+3');
    } finally {
      await act(async () => {
        await stores.day.getState().setStart(0);
      });
    }
  });

  it('opens on the day a line after midnight belongs to', async () => {
    const stores = await openHours();
    await act(async () => {
      await stores.day.getState().setStart(6);
    });
    try {
      await render(<SlotPicker value="2026-11-21T02" onPick={() => {}} onCancel={() => {}} clock={clock} />);
      expect(screen.getByRole('navigation', { name: 'Days' })).toHaveTextContent('TomorrowFri, Nov 20');
      expect(screen.getByRole('checkbox', { name: '2am' })).toHaveAttribute('aria-checked', 'true');
    } finally {
      await act(async () => {
        await stores.day.getState().setStart(0);
      });
    }
  });
});

describe('a line in a run of hours', () => {
  it('counts on every hour of the run', async () => {
    await setup();
    await act(async () => {
      select([id('call the bank')]);
      cmdSetSlot(slotKey('2026-11-19', 13, 3));
    });
    expect(screen.getByLabelText('1pm: call the bank')).toBeTruthy();
    expect(screen.getByLabelText('2pm, now: call the bank')).toBeTruthy();
    expect(screen.getByLabelText('3pm: call the bank')).toBeTruthy();
    expect(screen.getByLabelText('4pm: not yet')).toBeTruthy();
  });
});

describe('an open hour drawn by the host\'s own editor', () => {
  it('asks the store to show the hour, and the next one when the screen moves on', async () => {
    await hosted();
    await act(async () => {
      cmdSetSlot(slotKey('2026-11-19', 14), [id('send invoice')]);
      cmdSetSlot(slotKey('2026-11-19', 15), [id('buy milk')]);
    });
    // The hour in progress is open: the store shows it, and the host draws its lines.
    expect(usePad.getState().slotId).toBe('2026-11-19T14');
    expect(screen.getByTestId('host-rows').textContent).toBe('send invoice');
    // No field: the space under the lines takes a tap for a new one.
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByLabelText('Add a line to this hour')).toBeTruthy();

    // The focus screen has nothing to close.
    expect(screen.queryByText('Close')).toBeNull();

    // Another hour, picked in the list, takes the view.
    await fireEvent.press(screen.getByLabelText('3pm: buy milk'));
    expect(usePad.getState().slotId).toBe('2026-11-19T15');
    expect(screen.getByTestId('host-rows').textContent).toBe('buy milk');
    // And so does the hour after it, from the screen's own way on.
    await fireEvent.press(screen.getByLabelText('Next hour, 4pm'));
    expect(usePad.getState().slotId).toBe('2026-11-19T16');
    expect(screen.getByTestId('host-rows').textContent).toBe('');
  });

  it('steps aside while a card zooms into a line, and takes the view back after', async () => {
    await hosted();
    await act(async () => {
      cmdSetSlot(slotKey('2026-11-19', 14), [id('send invoice')]);
    });
    await act(async () => {
      zoomTo(id('call the bank'));
    });
    // The card has the store's view: the hour draws no lines over it.
    expect(screen.queryByTestId('host-rows')).toBeNull();
    await act(async () => {
      zoomTo(null);
    });
    expect(usePad.getState().slotId).toBe('2026-11-19T14');
    expect(screen.getByTestId('host-rows').textContent).toBe('send invoice');
  });

  it('keeps an archived line among the hour\'s lines, with what was archived under it', async () => {
    await hosted();
    const invoice = id('send invoice');
    await act(async () => {
      applyAll((rows, ctx) => insertAt(rows, ctx, { parentId: invoice, afterId: null }, 'export the PDF').rows);
      cmdSetSlot(slotKey('2026-11-19', 14), [id('call the bank'), invoice]);
      cross(invoice);
      select([invoice]);
      cmdDeleteSelection();
    });
    expect(all()[invoice]!.deletedAt).not.toBeNull();
    // No heading of its own: the host's editor draws it with the others, and its row
    // carries the archived mark (each app's Row).
    expect(screen.getByTestId('host-rows').textContent).toBe('call the bank | export the PDF | send invoice');
    expect(screen.queryByText('Archived')).toBeNull();
    // It still counts in the hour's title.
    expect(screen.getByLabelText('2pm, now: call the bank, 1 of 2 done')).toBeTruthy();
    // The mark brings it back in place, as done as it was, with the line under it.
    await act(async () => void cmdSlotUnarchive(invoice));
    expect(all()[invoice]).toMatchObject({ deletedAt: null, slot: '2026-11-19T14', done: true });
    expect(all()[id('export the PDF')]).toMatchObject({ deletedAt: null, parentId: invoice });
    expect(screen.getByTestId('host-rows').textContent).toBe('call the bank | export the PDF | send invoice');
    // Nothing jumps to the line: the pad that is open stays open.
    expect(usePad.getState().padId).toBeNull();
  });
});
