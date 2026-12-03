import { beforeEach, describe, expect, it, vi } from 'vitest';
import { idOf } from '@hissypad/core';
import { cmdBoomerang, loadPad, resetStore, usePad } from '@hissypad/state';

import { fireEvent, render, screen } from '../testing/rntl';
import { BoomerangPicker } from './BoomerangPicker';

// Wednesday, at noon.
const clock = () => new Date(2026, 10, 25, 12);

const id = (text: string) => idOf(usePad.getState().all, text);

beforeEach(async () => {
  resetStore('A\nB\nC\nD');
  await loadPad();
});

describe('the boomerang picker', () => {
  it('offers the days lines are out until, each with how many, and none when nothing is out', async () => {
    const onPick = vi.fn();
    const first = await render(<BoomerangPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.queryByRole('group', { name: 'Days lines are out until' })).toBeNull();
    first.unmount();
    cmdBoomerang('2026-11-26', [id('A')]);
    cmdBoomerang('2026-11-30', [id('B'), id('C')]);
    await render(<BoomerangPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText('Until when is this line out?')).toBeTruthy();
    expect(screen.getByText('Thu, Nov 26 · 1 line')).toBeTruthy();
    expect(screen.getByText('2 lines')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Tomorrow, Thu, Nov 26, 1 line out$/ }));
    expect(onPick).toHaveBeenLastCalledWith('2026-11-26', '2026-11-25');
    await fireEvent.press(screen.getByRole('button', { name: /^Mon, Nov 30, 2 lines out$/ }));
    expect(onPick).toHaveBeenLastCalledWith('2026-11-30', '2026-11-25');
  });

  it('takes any later day from the calendar, confirmed by the button, and no day up to today', async () => {
    const onPick = vi.fn();
    await render(<BoomerangPicker value={null} count={2} onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText('Until when are these 2 lines out?')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Nov 25, today/ }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: /^Tue, Nov 24$/ }).hasAttribute('disabled')).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: /^Sat, Nov 28$/ }));
    expect(onPick).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Out until Sat, Nov 28'));
    expect(onPick).toHaveBeenLastCalledWith('2026-11-28', '2026-11-25');
  });

  it('says the day the lines are out until now', async () => {
    const onPick = vi.fn();
    await render(<BoomerangPicker value="2026-11-30" onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText(/Out until Mon, Nov 30 now/)).toBeTruthy();
    // And offers to bring them back, which lines of a pad are not offered.
    await fireEvent.press(screen.getByText('Back now'));
    expect(onPick).toHaveBeenLastCalledWith(null, '2026-11-25');
  });
});
