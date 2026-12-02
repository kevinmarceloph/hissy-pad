import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest';
import { SAMPLE_CATEGORIES, SAMPLE_FLAGS } from '@hissypad/core/hours';
import { MemoryStore, type CategoryStore } from '@hissypad/core/hours';

import { createCategoryStore } from './category-store';

const NOW = new Date(2026, 10, 19, 14, 25);
const options = { clock: () => NOW, makeId: () => 'cnew000001' };

async function setup(store: MemoryStore = new MemoryStore([], SAMPLE_CATEGORIES, SAMPLE_FLAGS)) {
  const categories = createCategoryStore(store, options);
  await categories.getState().load();
  return { store, categories, labels: () => categories.getState().list.map((c) => c.label) };
}

describe('category store', () => {
  it('loads the list in order', async () => {
    const { categories, labels } = await setup();
    expect(categories.getState().status).toBe('ready');
    expect(labels()).toEqual(['Deep work', 'Admin', 'Learning', 'People', 'Body', 'Rest', 'Sleep', 'Drift']);
  });

  it('adds at the end and writes through', async () => {
    const { store, categories, labels } = await setup();
    await categories.getState().add('Errands', '\u{1F6D2}', 'sky');
    expect(labels().at(-1)).toBe('Errands');
    expect((await store.listCategories()).find((c) => c.id === 'cnew000001')).toMatchObject({
      label: 'Errands',
      icon: '\u{1F6D2}',
      color: 'sky',
      position: 8,
      updatedAt: NOW.getTime(),
    });
  });

  it('renames, recolors and archives with a newer stamp', async () => {
    const { store, categories } = await setup();
    await categories.getState().update('deep', { label: 'Focus', color: 'indigo' });
    await categories.getState().update('drift', { archived: true });
    const saved = await store.listCategories();
    expect(saved.find((c) => c.id === 'deep')).toMatchObject({ label: 'Focus', color: 'indigo', updatedAt: NOW.getTime() });
    expect(saved.find((c) => c.id === 'drift')!.archived).toBe(true);
  });

  it('moves a category past its neighbor and stops at the ends', async () => {
    const { store, categories, labels } = await setup();
    await categories.getState().move('admin', -1);
    expect(labels().slice(0, 3)).toEqual(['Admin', 'Deep work', 'Learning']);
    await categories.getState().move('admin', -1);
    expect(labels()[0]).toBe('Admin');
    await categories.getState().move('drift', 1);
    expect(labels().at(-1)).toBe('Drift');

    const reloaded = createCategoryStore(store, options);
    await reloaded.getState().load();
    expect(reloaded.getState().list.slice(0, 2).map((c) => c.label)).toEqual(['Admin', 'Deep work']);
  });

  it('places a category anywhere in one write, past archived ones, and keeps it there', async () => {
    const { store, categories, labels } = await setup();
    const active = () => categories.getState().list.filter((c) => !c.archived).map((c) => c.label);
    const first = active();
    await categories.getState().place('drift', 0);
    expect(active()).toEqual(['Drift', ...first.filter((l) => l !== 'Drift')]);
    await categories.getState().place('drift', 99);
    expect(active()).toEqual(first);
    await categories.getState().update('admin', { archived: true });
    const live = active();
    const firstId = categories.getState().list.find((c) => c.label === live[0])!.id;
    await categories.getState().place(firstId, 1);
    expect(active()).toEqual([live[1], live[0], ...live.slice(2)]);
    expect(labels()).toContain('Admin');

    const reloaded = createCategoryStore(store, options);
    await reloaded.getState().load();
    expect(reloaded.getState().list.filter((c) => !c.archived).map((c) => c.label)).toEqual(active());
  });

  it('places past a tie', async () => {
    const tied = SAMPLE_CATEGORIES.map((c) => (c.id === 'admin' ? { ...c, position: 0 } : c));
    const { categories, labels } = await setup(new MemoryStore([], tied));
    const before = labels();
    await categories.getState().place(categories.getState().list[0]!.id, 2);
    expect(labels()).toEqual([before[1], before[2], before[0], ...before.slice(3)]);
  });

  it('moves past an archived category in one step', async () => {
    const { categories, labels } = await setup();
    await categories.getState().update('admin', { archived: true });
    await categories.getState().move('learn', -1);
    expect(labels().filter((l) => l !== 'Admin').slice(0, 2)).toEqual(['Learning', 'Deep work']);
  });

  it('still swaps two categories that share a position', async () => {
    const tied = SAMPLE_CATEGORIES.map((c) => (c.id === 'admin' ? { ...c, position: 0 } : c));
    const { categories, labels } = await setup(new MemoryStore([], tied));
    expect(labels().slice(0, 2)).toEqual(['Admin', 'Deep work']);
    await categories.getState().move('deep', -1);
    expect(labels().slice(0, 2)).toEqual(['Deep work', 'Admin']);
  });

  it('puts the list back when a write fails', async () => {
    const { store, categories, labels } = await setup();
    store.putCategory = () => Promise.reject(new Error('disk full'));
    await categories.getState().update('deep', { label: 'Focus' });
    expect(labels()[0]).toBe('Deep work');
    expect(categories.getState().error).toBe('disk full');
  });

  it('reports a failed load', async () => {
    const broken: CategoryStore = {
      listCategories: () => Promise.reject(new Error('disk full')),
      putCategory: async () => {},
    };
    const categories = createCategoryStore(broken, options);
    await categories.getState().load();
    expect(categories.getState()).toMatchObject({ status: 'error', error: 'disk full' });
  });
});
