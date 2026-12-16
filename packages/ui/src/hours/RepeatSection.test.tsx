import { vi } from 'vitest';
import { FOREVER, idOf, parseRepeat } from '@hissypad/core';
import { loadPad, repeatOf, resetStore, usePad } from '@hissypad/state';

import { fireEvent, render, screen } from '../testing/rntl';
import { SlotPicker } from './SlotPicker';

// Tuesday 2026-12-01, 10am.
const clock = () => new Date(2026, 11, 1, 10);
const all = () => usePad.getState().all;
const id = (text: string) => idOf(all(), text);
const template = () => Object.values(all()).find((r) => r.repeat)!;

beforeEach(async () => {
  resetStore('water the plants\n  the ferns\nbuy milk');
  await loadPad();
});

describe('the hour picker\'s Repeat section', () => {
  it('is a tab of its own, beside the hours', async () => {
    const one = await render(<SlotPicker value={null} ids={[id('buy milk')]} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    expect(screen.getByRole('tab', { name: 'Repeat: Does not repeat' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'When' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('radiogroup', { name: 'How it repeats' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Hours' })).toBeTruthy();
    one.unmount();
  });

  it('gives several lines one rule, each a recurring item of its own', async () => {
    const milk = id('buy milk');
    const plants = id('water the plants');
    const ferns = id('the ferns');
    // The ferns are under the plants: part of that item, not one of their own.
    await render(<SlotPicker value={null} count={3} ids={[plants, ferns, milk]} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Repeat: Does not repeat' }));
    expect(screen.getByRole('heading', { name: 'Repeat these 3 lines' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'day' }));
    expect(repeatOf(milk)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Repeat 3 lines: every day' }));
    expect(repeatOf(milk)?.role).toBe('instance');
    expect(repeatOf(plants)?.role).toBe('instance');
    expect(repeatOf(ferns)).toBeNull();
    expect(repeatOf(milk)!.templateId).not.toBe(repeatOf(plants)!.templateId);
    expect(Object.values(all()).filter((r) => r.repeat)).toHaveLength(2);
    expect(screen.getByRole('tab', { name: 'Repeat: 2 of 3 repeat' })).toBeTruthy();
    // Pressed again with another rule, the two that repeat take it; nothing new is made.
    await fireEvent.press(screen.getByRole('radio', { name: 'week' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Repeat 3 lines: every week' }));
    expect(Object.values(all()).filter((r) => r.repeat)).toHaveLength(2);
    expect(parseRepeat(all()[repeatOf(milk)!.templateId]!.repeat)!.unit).toBe('w');
    await fireEvent.press(screen.getByRole('button', { name: 'Unlink these' }));
    expect(repeatOf(milk)).toBeNull();
    expect(repeatOf(plants)).toBeNull();
  });

  it('makes the line recurring from a draft, then writes each change to the rule', async () => {
    const line = id('water the plants');
    await render(<SlotPicker value={null} ids={[line]} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Repeat: Does not repeat' }));
    // Open, it takes the room of the hours.
    expect(screen.queryByRole('group', { name: 'Hours' })).toBeNull();
    await fireEvent.press(screen.getByLabelText('More'));
    await fireEvent.press(screen.getByRole('radio', { name: 'days' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Add another' }));
    // Still a draft: nothing is recurring yet.
    expect(repeatOf(line)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Repeat: every 2 days' }));
    expect(repeatOf(line)?.role).toBe('instance');
    expect(template().due).toBe(FOREVER);
    expect(parseRepeat(template().repeat)).toMatchObject({ mode: 'every', n: 2, unit: 'd', keep: 'add', next: '2026-12-03' });
    expect(screen.getByRole('tab', { name: 'Repeat: Every 2 days, next Thu, Dec 3' })).toBeTruthy();
    // Now each tap is the rule's.
    await fireEvent.press(screen.getByRole('radio', { name: 'After it is done' }));
    expect(parseRepeat(template().repeat)!.mode).toBe('after');
    expect(screen.queryByRole('radiogroup', { name: 'If the last one is still open' })).toBeNull();
    await fireEvent.press(screen.getByLabelText('Fewer'));
    expect(parseRepeat(template().repeat)!.n).toBe(1);
    expect(screen.getByLabelText('Fewer')).toHaveAttribute('aria-disabled', 'true');
  });

  it('an instance goes to its template or is unlinked; the template stops', async () => {
    const line = id('water the plants');
    const onOpenTemplate = vi.fn();
    const first = await render(<SlotPicker value={null} ids={[line]} onPick={() => {}} onCancel={() => {}} onOpenTemplate={onOpenTemplate} clock={clock} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Repeat: Does not repeat' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Repeat: every week' }));
    const t = template().id;
    await fireEvent.press(screen.getByRole('button', { name: 'Go to the template' }));
    expect(onOpenTemplate).toHaveBeenCalledTimes(1);
    expect(usePad.getState().selection).toEqual([t]);
    await fireEvent.press(screen.getByRole('button', { name: 'Unlink this one' }));
    expect(repeatOf(line)).toBeNull();
    expect(screen.getByRole('tab', { name: 'Repeat: Does not repeat' })).toBeTruthy();
    first.unmount();

    await render(<SlotPicker value={null} ids={[t]} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    await fireEvent.press(screen.getByRole('tab', { name: /^Repeat: Every week/ }));
    expect(screen.getByText(/This is the template/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Stop repeating' }));
    expect(all()[t]!.repeat).toBeNull();
    expect(all()[t]!.due).toBeNull();
  });
});

describe('the hour picker on a template', () => {
  it('opens on the day of the next one and asks which hour its items are for', async () => {
    const line = id('water the plants');
    const first = await render(<SlotPicker value={null} ids={[line]} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Repeat: Does not repeat' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Repeat: every week' }));
    first.unmount();
    const onPick = vi.fn();
    await render(<SlotPicker value={null} ids={[template().id]} onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText('Which hour are its copies for?')).toBeTruthy();
    expect(screen.getByText(/Each new one is put in the hours picked, on its day/)).toBeTruthy();
    // A week on from Tuesday 2026-12-01.
    await fireEvent.press(screen.getByRole('checkbox', { name: '9am' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Each one at 9am' }));
    expect(onPick).toHaveBeenCalledWith('2026-12-08T09');
  });

  it('does not offer a day with no hour for a template or a line under one', async () => {
    const line = id('water the plants');
    const first = await render(<SlotPicker value={null} ids={[line]} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    // An ordinary line can be given to the day on screen.
    expect(screen.getByRole('button', { name: 'Today, no hour' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Repeat: Does not repeat' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Repeat: every week' }));
    first.unmount();
    // The template is in no day: its footer keeps "Not scheduled" and Cancel only.
    const second = await render(<SlotPicker value={null} ids={[template().id]} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    expect(screen.getByRole('button', { name: 'Not scheduled' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /, no hour$/ })).toBeNull();
    second.unmount();
    // Nor is a line under it: its hours are for the copies too.
    const under = Object.values(all()).find((r) => r.parentId === template().id && r.text === 'the ferns')!;
    await render(<SlotPicker value={null} ids={[under.id]} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    expect(screen.queryByRole('button', { name: /, no hour$/ })).toBeNull();
  });
});

describe('the days a schedule falls on', () => {
  it('picks weekdays for weeks and days for months, and drops them with the unit', async () => {
    const line = id('buy milk');
    await render(<SlotPicker value={null} ids={[line]} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Repeat: Does not repeat' }));
    const week = screen.getByRole('group', { name: 'Days of the week' });
    expect(week).toBeTruthy();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Thu' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Mon' }));
    expect(screen.getByRole('checkbox', { name: 'Mon' })).toHaveAttribute('aria-checked', 'true');
    await fireEvent.press(screen.getByRole('button', { name: 'Repeat: every week on Mon, Thu' }));
    expect(parseRepeat(template().repeat)).toMatchObject({ unit: 'w', on: [1, 4], next: '2026-12-03' });
    // A tap on a picked day takes it out, written at once now.
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Thu' }));
    expect(parseRepeat(template().repeat)).toMatchObject({ on: [1], next: '2026-12-07' });
    // Months have their own days.
    await fireEvent.press(screen.getByRole('radio', { name: 'month' }));
    expect(parseRepeat(template().repeat)!.on).toEqual([]);
    expect(screen.queryByRole('group', { name: 'Days of the week' })).toBeNull();
    await fireEvent.press(screen.getByRole('checkbox', { name: '31st' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: '15th' }));
    expect(parseRepeat(template().repeat)).toMatchObject({ unit: 'm', on: [15, 31], next: '2026-12-15' });
    expect(screen.getByText('In a shorter month the 29th, 30th and 31st are its last day.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Repeat: Every month on the 15th, 31st/ })).toBeTruthy();
    // The last day, whatever the month.
    await fireEvent.press(screen.getByRole('checkbox', { name: '31st' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Last day of the month' }));
    expect(parseRepeat(template().repeat)).toMatchObject({ on: [15, -1], next: '2026-12-15' });
    // Or weekdays of the month's weeks: it starts from the day it is, the first Tuesday.
    await fireEvent.press(screen.getByRole('radio', { name: 'Weekdays' }));
    expect(screen.queryByRole('group', { name: 'Days of the month' })).toBeNull();
    expect(parseRepeat(template().repeat)).toMatchObject({ on: [], weeks: [1], days: [2], next: '2027-01-05' });
    await fireEvent.press(screen.getByRole('checkbox', { name: 'The last week' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Fri' }));
    expect(parseRepeat(template().repeat)).toMatchObject({ weeks: [1, -1], days: [2, 5], next: '2026-12-04' });
    expect(screen.getByRole('tab', { name: /^Repeat: Every month on the first, last Tue, Fri/ })).toBeTruthy();
    // Neither list can be emptied: the way out is back to dates.
    await fireEvent.press(screen.getByRole('checkbox', { name: 'The first week' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'The last week' }));
    expect(parseRepeat(template().repeat)!.weeks).toEqual([-1]);
    await fireEvent.press(screen.getByRole('radio', { name: 'Dates' }));
    expect(parseRepeat(template().repeat)).toMatchObject({ on: [], weeks: [], days: [] });
    expect(screen.getByRole('group', { name: 'Days of the month' })).toBeTruthy();
    // Days have none.
    await fireEvent.press(screen.getByRole('radio', { name: 'day' }));
    expect(screen.queryByRole('group', { name: 'Days of the month' })).toBeNull();
    // Some thirty presses of the whole picker: over the default five seconds on a slow runner.
  }, 20_000);
});
