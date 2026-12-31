import { vi } from 'vitest';
import { createPad, idOf, insertAt, slotKey } from '@hissypad/core';
import { MemoryStore } from '@hissypad/core/hours';
import { applyAll, loadPad, resetStore, usePad } from '@hissypad/state';
import { cmdSetSlot, createDayStore, createFlagStore, createStaticBlockStore, type BlockStore } from '@hissypad/state/hours';

import { act, fireEvent, render, screen, within } from '../testing/rntl';
import { Text } from 'react-native';

import { BrandContext } from './host';
import { StoresProvider } from './provider';
import { TimeblockScreen } from './TimeblockScreen';

// Thursday 2026-11-19, 14:25 local: 2pm is in progress.
const clock = () => new Date(2026, 10, 19, 14, 25);
const DAY = '2026-11-19';
const all = () => usePad.getState().all;

// The Inbox with three lines, and a pad, Work, with four.
async function setup() {
  resetStore('call the bank\nsend invoice\nbuy milk');
  await loadPad();
  let work = '';
  act(() => {
    applyAll((rows, ctx) => {
      const made = createPad(rows, ctx, 'Work');
      work = made.padId;
      let next = made.rows;
      let after: string | null = null;
      for (const text of ['write the spec', 'review the pull request', 'reply to Ana', 'plan the sprint']) {
        const put = insertAt(next, ctx, { parentId: work, afterId: after }, text);
        next = put.rows;
        after = put.newId;
      }
      return next;
    });
  });
  const rows = new MemoryStore();
  const day = createDayStore(rows, clock);
  const flags = createFlagStore(rows);
  await flags.getState().load();
  const blocks: BlockStore = createStaticBlockStore();
  const onPad = vi.fn();
  await render(
    <StoresProvider day={day} flags={flags} blocks={blocks}>
      <TimeblockScreen clock={clock} onPad={onPad} />
    </StoresProvider>,
  );
  return { blocks, work, onPad };
}
const hours = (...list: number[]) => list.map((hour) => ({ day: DAY, hour }));

describe('the Timeblock screen', () => {
  it('lists the hours that are left, each asking for a pad, and none that is over', async () => {
    await setup();
    expect(screen.getByRole('heading', { name: 'Timeblock' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pick a pad for 2pm' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pick a pad for 11pm' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pick a pad for 1pm' })).toBeNull();
    expect(screen.getByText('No hour of this day is given to a pad yet.')).toBeTruthy();
  });

  it('on the phone starts with the app\'s name, and still says its own', async () => {
    resetStore('call the bank');
    await loadPad();
    const rows = new MemoryStore();
    const flags = createFlagStore(rows);
    await flags.getState().load();
    await render(
      <BrandContext.Provider value={<Text>HissyPad</Text>}>
        <StoresProvider day={createDayStore(rows, clock)} flags={flags} blocks={createStaticBlockStore()}>
          <TimeblockScreen clock={clock} />
        </StoresProvider>
      </BrandContext.Provider>,
    );
    expect(screen.getByText('HissyPad')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Timeblock' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pick a day' })).toBeTruthy();
  });

  it('gives an hour to a pad, and the block shows the top of that pad', async () => {
    const { blocks, work } = await setup();
    await fireEvent.press(screen.getByRole('button', { name: 'Pick a pad for 4pm' }));
    const which = screen.getByRole('group', { name: 'Which pad?' });
    expect(within(which).getByRole('button', { name: 'Inbox' })).toBeTruthy();
    await fireEvent.press(within(which).getByRole('button', { name: 'Work' }));
    expect(blocks.getState().byHour).toEqual({ [slotKey(DAY, 16)]: work });
    const block = screen.getByRole('group', { name: 'Work, 4pm' });
    expect(within(block).getByText('write the spec')).toBeTruthy();
    expect(within(block).getByText('reply to Ana')).toBeTruthy();
    // One hour shows three lines; the fourth is counted.
    expect(within(block).queryByText('plan the sprint')).toBeNull();
    expect(within(block).getByText('+1 more')).toBeTruthy();
    expect(within(block).getByText('4 to do')).toBeTruthy();
    expect(screen.getByText('1 hour given to a pad.')).toBeTruthy();
  });

  it('draws hours in a row with the same pad as one block, and makes it longer and shorter', async () => {
    const { blocks, work } = await setup();
    await act(async () => void blocks.getState().give(hours(16, 17), work));
    const block = screen.getByRole('group', { name: 'Work, 4pm to 6pm, 2 hours' });
    expect(within(block).getByText('plan the sprint')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Make the Work block an hour longer' }));
    expect(screen.getByRole('group', { name: 'Work, 4pm to 7pm, 3 hours' })).toBeTruthy();
    expect(blocks.getState().byHour[slotKey(DAY, 18)]).toBe(work);
    await fireEvent.press(screen.getByRole('button', { name: 'Make the Work block an hour shorter' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Make the Work block an hour shorter' }));
    expect(screen.getByRole('group', { name: 'Work, 4pm' })).toBeTruthy();
    // An hour given back asks for a pad again.
    expect(screen.getByRole('button', { name: 'Pick a pad for 5pm' })).toBeTruthy();
  });

  it('draws the block the clock is in large, with what is left of it', async () => {
    const { blocks, work, onPad } = await setup();
    await act(async () => void blocks.getState().give(hours(13, 14, 15), work));
    const now = screen.getByRole('region', { name: 'Now: Work' });
    expect(within(now).getByText('NOW · 1PM TO 4PM')).toBeTruthy();
    expect(within(now).getByText('1 hr 35 min left of 3 hours')).toBeTruthy();
    expect(within(now).getByText('plan the sprint')).toBeTruthy();
    // The rest of the day is under it; the block is not listed twice.
    expect(screen.getByRole('heading', { name: 'Rest of the day' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: /^Work, 1pm/ })).toBeNull();
    await fireEvent.press(within(now).getByRole('button', { name: 'Open Work' }));
    expect(onPad).toHaveBeenCalledWith(work);

    await fireEvent.press(within(now).getByRole('button', { name: 'Keep going an hour' }));
    expect(blocks.getState().byHour[slotKey(DAY, 16)]).toBe(work);
    // Ending early gives back the hours after this one; the hour it is now stays.
    await fireEvent.press(within(now).getByRole('button', { name: 'End early' }));
    expect(Object.keys(blocks.getState().byHour).sort()).toEqual([slotKey(DAY, 13), slotKey(DAY, 14)]);
    expect(within(now).queryByRole('button', { name: 'End early' })).toBeNull();
  });

  it('switching the pad of the block the clock is in leaves its past hours as they were', async () => {
    const { blocks, work } = await setup();
    await act(async () => void blocks.getState().give(hours(13, 14, 15), work));
    await fireEvent.press(screen.getByRole('button', { name: 'Switch pad' }));
    await fireEvent.press(within(screen.getByRole('group', { name: 'Which pad?' })).getByRole('button', { name: 'Inbox' }));
    expect(blocks.getState().byHour).toEqual({ [slotKey(DAY, 13)]: work, [slotKey(DAY, 14)]: 'inbox', [slotKey(DAY, 15)]: 'inbox' });
    expect(screen.getByRole('region', { name: 'Now: Inbox' })).toBeTruthy();
    // The hour that is over is listed under Earlier, as the block it was.
    expect(screen.getByRole('heading', { name: 'Earlier' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Work, 1pm' })).toBeTruthy();
  });

  it('shows the lines given to an hour inside its block, and steps a line on from its ring', async () => {
    const { blocks, work } = await setup();
    await act(async () => void cmdSetSlot(slotKey(DAY, 16), [idOf(all(), 'buy milk')]));
    // With no block yet, the hour still lists the line.
    expect(screen.getByText('buy milk')).toBeTruthy();
    await act(async () => void blocks.getState().give(hours(16), work));
    const block = screen.getByRole('group', { name: 'Work, 4pm' });
    expect(within(block).getByText('buy milk')).toBeTruthy();
    expect(within(block).getByText('5 to do')).toBeTruthy();

    await fireEvent.press(within(block).getByRole('button', { name: 'Start: write the spec' }));
    expect(all()[idOf(all(), 'write the spec')]!.doing).toBe(true);
    await fireEvent.press(within(block).getByRole('button', { name: 'Cross out: write the spec' }));
    expect(all()[idOf(all(), 'write the spec')]!.done).toBe(true);
    // A line that is done is no longer the top of its pad.
    expect(within(block).queryByText('write the spec')).toBeNull();
  });

  it('goes to another day and back', async () => {
    const { blocks, work } = await setup();
    await act(async () => void blocks.getState().give([{ day: '2026-11-20', hour: 9 }], work));
    await fireEvent.press(screen.getByRole('button', { name: 'Later day' }));
    expect(screen.getByText('Tomorrow')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Work, 9am' })).toBeTruthy();
    // A day ahead lists every hour.
    expect(screen.getByRole('button', { name: 'Pick a pad for 12am' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Earlier day' }));
    expect(screen.getByText('Today')).toBeTruthy();
  });
});
