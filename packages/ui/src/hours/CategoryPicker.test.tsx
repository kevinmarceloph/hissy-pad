import { describe, expect, it, vi } from 'vitest';
import { SAMPLE_CATEGORIES } from '@hissypad/core/hours';

import { fireEvent, render, screen } from '../testing/rntl';
import { CategoryPicker, dropIndex } from './CategoryPicker';

const list = [{ ...SAMPLE_CATEGORIES[0]!, icon: '💻' }, SAMPLE_CATEGORIES[1]!];

describe('the category picker', () => {
  it('shows each category with its icon and name, marks the current one, and picks', async () => {
    const onPick = vi.fn();
    await render(<CategoryPicker categories={list} value={list[0]!.id} onPick={onPick} onCancel={() => {}} />);
    expect(screen.getByText('Which category is this line?')).toBeTruthy();
    expect(screen.getByText('💻')).toBeTruthy();
    expect(screen.getByRole('radio', { name: list[0]!.label }).getAttribute('aria-checked')).toBe('true');
    await fireEvent.press(screen.getByRole('radio', { name: list[1]!.label }));
    expect(onPick).toHaveBeenLastCalledWith(list[1]!.id);
    await fireEvent.press(screen.getByText('No category'));
    expect(onPick).toHaveBeenLastCalledWith(null);
    // The current one takes the line out of it.
    onPick.mockClear();
    await fireEvent.press(screen.getByRole('radio', { name: list[0]!.label }));
    expect(onPick).toHaveBeenLastCalledWith(null);
  });

  it('offers No category for lines in different categories, and not for lines with none', async () => {
    const onPick = vi.fn();
    const { unmount } = await render(<CategoryPicker categories={list} value={null} hasAny count={2} onPick={onPick} onCancel={() => {}} />);
    await fireEvent.press(screen.getByText('No category'));
    expect(onPick).toHaveBeenLastCalledWith(null);
    unmount();
    onPick.mockClear();
    await render(<CategoryPicker categories={list} value={null} hasAny={false} count={2} onPick={onPick} onCancel={() => {}} />);
    await fireEvent.press(screen.getByText('No category'));
    expect(onPick).not.toHaveBeenCalled();
  });

  it('points to where categories are made when there are none', async () => {
    await render(<CategoryPicker categories={[]} value={null} count={3} onPick={() => {}} onCancel={() => {}} />);
    expect(screen.getByText('Which category are these 3 lines?')).toBeTruthy();
    expect(screen.getByText(/No categories yet/)).toBeTruthy();
    expect(screen.queryByText('New category')).toBeNull();
  });

  it('makes a new category in place, with a name, an icon and a color', async () => {
    const onCreate = vi.fn();
    const onPick = vi.fn();
    await render(<CategoryPicker categories={list} value={null} onPick={onPick} onCreate={onCreate} onCancel={() => {}} />);
    await fireEvent.press(screen.getByText('New category'));
    expect(screen.getByRole('heading', { name: 'New category' })).toBeTruthy();

    // A name it already has is refused, on screen.
    await fireEvent.changeText(screen.getByLabelText('Name'), list[0]!.label);
    await fireEvent.press(screen.getByText('Add'));
    // So is no icon, or one another category has.
    const alerts = () => screen.queryAllByRole('alert').map((a) => a.textContent);
    expect(alerts()).toEqual([expect.stringMatching(/already have/), expect.stringMatching(/needs an icon/)]);
    expect(onCreate).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Name'), 'Errands');
    await fireEvent.changeText(screen.getByLabelText('Icon'), '💻');
    await fireEvent.press(screen.getByText('Add'));
    expect(alerts()).toEqual([`${list[0]!.label} already uses 💻.`]);
    expect(onCreate).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Icon'), '🛒');
    await fireEvent.press(screen.getByRole('radio', { name: 'Teal' }));
    await fireEvent.press(screen.getByText('Add'));
    expect(onCreate).toHaveBeenCalledWith('Errands', '🛒', 'teal');
    expect(onPick).not.toHaveBeenCalled();
  });

  it('goes back to the list when the new category is cancelled', async () => {
    await render(<CategoryPicker categories={list} value={null} onPick={() => {}} onCreate={() => {}} onCancel={() => {}} />);
    await fireEvent.press(screen.getByText('New category'));
    await fireEvent.press(screen.getByText('Cancel'));
    expect(screen.getByRole('radio', { name: list[0]!.label })).toBeTruthy();
  });

  it('has no Edit or arrows without the edit handlers', async () => {
    await render(<CategoryPicker categories={list} value={null} onPick={() => {}} onCancel={() => {}} />);
    expect(screen.queryByLabelText(`Edit ${list[0]!.label}`)).toBeNull();
    expect(screen.queryByLabelText(`Move ${list[0]!.label} down`)).toBeNull();
  });

  it('reorders from the arrows and edits from Edit, beside the choices, without picking', async () => {
    const onPick = vi.fn();
    const onUpdate = vi.fn();
    const onMove = vi.fn();
    await render(
      <CategoryPicker categories={list} value={null} onPick={onPick} onUpdate={onUpdate} onMove={onMove} onCreate={() => {}} onCancel={() => {}} />,
    );
    // The first can only go down, the last only up.
    await fireEvent.press(screen.getByLabelText(`Move ${list[0]!.label} up`));
    expect(onMove).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText(`Move ${list[0]!.label} down`));
    expect(onMove).toHaveBeenLastCalledWith(list[0]!.id, 1);
    await fireEvent.press(screen.getByLabelText(`Move ${list[1]!.label} up`));
    expect(onMove).toHaveBeenLastCalledWith(list[1]!.id, -1);

    // Edit opens the category's editor in place: a new name is written on Done.
    await fireEvent.press(screen.getByLabelText(`Edit ${list[0]!.label}`));
    await fireEvent.changeText(screen.getByLabelText('Name'), 'Renamed');
    await fireEvent.press(screen.getByText('Done'));
    expect(onUpdate).toHaveBeenLastCalledWith(list[0]!.id, { label: 'Renamed' });
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(onPick).not.toHaveBeenCalled();

    // The choices still pick.
    await fireEvent.press(screen.getByRole('radio', { name: list[0]!.label }));
    expect(onPick).toHaveBeenLastCalledWith(list[0]!.id);
  });

  it('drops a dragged row where its middle passes the others', () => {
    const rows = [0, 1, 2, 3].map((i) => ({ y: i * 50, h: 44 }));
    expect(dropIndex(rows, 0, 0)).toBe(0);
    expect(dropIndex(rows, 0, 20)).toBe(0);
    expect(dropIndex(rows, 0, 55)).toBe(1);
    expect(dropIndex(rows, 0, 500)).toBe(3);
    expect(dropIndex(rows, 3, -60)).toBe(2);
    expect(dropIndex(rows, 3, -500)).toBe(0);
  });

  it('has a grip only when a drop can be placed', async () => {
    const { container, unmount } = await render(
      <CategoryPicker categories={list} value={null} onPick={() => {}} onUpdate={() => {}} onMove={() => {}} onCancel={() => {}} />,
    );
    expect(container.textContent).not.toContain('\u2807');
    unmount();
    const placed = await render(
      <CategoryPicker categories={list} value={null} onPick={() => {}} onUpdate={() => {}} onMove={() => {}} onPlace={() => {}} onCancel={() => {}} />,
    );
    expect(placed.container.textContent?.split('\u2807').length).toBe(list.length + 1);
  });
});
