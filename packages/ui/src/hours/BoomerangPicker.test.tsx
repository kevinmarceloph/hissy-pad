import { beforeEach, describe, expect, it, vi } from 'vitest';
import { idOf, NOW } from '@hissypad/core';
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
    expect(screen.queryByRole('group', { name: 'Days lines wait for' })).toBeNull();
    first.unmount();
    cmdBoomerang('2026-11-26', [id('A')]);
    cmdBoomerang('2026-11-30', [id('B'), id('C')]);
    await render(<BoomerangPicker value={null} onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText('When to be reminded of this line?')).toBeTruthy();
    expect(screen.getByText('Thu, Nov 26 · 1 line')).toBeTruthy();
    expect(screen.getByText('2 lines')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Tomorrow, Thu, Nov 26, 1 line waiting$/ }));
    expect(onPick).toHaveBeenLastCalledWith('2026-11-26', '2026-11-25');
    await fireEvent.press(screen.getByRole('button', { name: /^Mon, Nov 30, 2 lines waiting$/ }));
    expect(onPick).toHaveBeenLastCalledWith('2026-11-30', '2026-11-25');
  });

  it('takes any later day from the calendar, confirmed by the button, and no day up to today', async () => {
    const onPick = vi.fn();
    await render(<BoomerangPicker value={null} count={2} onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText('When to be reminded of these 2 lines?')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Nov 25, today/ }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: /^Tue, Nov 24$/ }).hasAttribute('disabled')).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: /^Sat, Nov 28$/ }));
    expect(onPick).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Until Sat, Nov 28'));
    expect(onPick).toHaveBeenLastCalledWith('2026-11-28', '2026-11-25');
  });

  it('says the day the reminder is for now, and offers Now and No reminder', async () => {
    const onPick = vi.fn();
    await render(<BoomerangPicker value="2026-11-30" onPick={onPick} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText(/In Later until Mon, Nov 30 now/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Now'));
    expect(onPick).toHaveBeenLastCalledWith(NOW, '2026-11-25');
    // And offers to take it off, which a line with none is not offered.
    await fireEvent.press(screen.getByText('No reminder'));
    expect(onPick).toHaveBeenLastCalledWith(null, '2026-11-25');
  });

  it('a line with no reminder is offered Now and not No reminder; a setting neither', async () => {
    const first = await render(<BoomerangPicker value={null} onPick={() => {}} onCancel={() => {}} clock={clock} />);
    expect(screen.getByText('Now')).toBeTruthy();
    expect(screen.queryByText('No reminder')).toBeNull();
    first.unmount();
    await render(<BoomerangPicker value={null} title="How far" onPick={() => {}} onCancel={() => {}} clock={clock} />);
    expect(screen.queryByText('Now')).toBeNull();
  });
});
