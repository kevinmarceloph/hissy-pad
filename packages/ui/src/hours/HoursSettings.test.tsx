import { MemoryStore, SAMPLE_FLAGS } from '@hissypad/core/hours';
import { createChimeStore, createDayStore, createFlagStore } from '@hissypad/state/hours';

import { fireEvent, render, screen } from '../testing/rntl';
import { Settings } from './HoursSettings';
import { StoresProvider, useDay } from './provider';

const clock = () => new Date(2026, 10, 19, 14, 25);

// Hours' settings as each app's own Settings draws them (HoursSettingsApp).
function HoursSettings() {
  const start = useDay((s) => s.start);
  const setStart = useDay((s) => s.setStart);
  return <Settings start={start} onStart={(hour) => void setStart(hour)} />;
}

async function setup(chimes?: ReturnType<typeof createChimeStore>) {
  const rows = new MemoryStore([], SAMPLE_FLAGS);
  const day = createDayStore(rows, clock);
  const flags = createFlagStore(rows);
  await flags.getState().load();
  await render(
    <StoresProvider day={day} flags={flags} {...(chimes ? { chimes } : {})}>
      <HoursSettings />
    </StoresProvider>,
  );
  return { day };
}

describe("Hours' settings", () => {
  it('lets the day start at another hour', async () => {
    const { day } = await setup();
    expect(await screen.findByText('Day starts at 12am')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: '6am' }));
    expect(await screen.findByText('Day starts at 6am')).toBeTruthy();
    expect(screen.getByRole('radio', { name: '6am', checked: true })).toBeTruthy();
    expect(day.getState().start).toBe(6);
  });

  it('has no chimes control when nothing can chime', async () => {
    await setup();
    expect(await screen.findByText('Day starts at 12am')).toBeTruthy();
    expect(screen.queryByText('Chimes are off')).toBeNull();
  });

  it('sets the chimes to the minutes chosen', async () => {
    const saved: number[][] = [];
    await setup(
      createChimeStore({
        apply: async (minutes) => (minutes.length ? 'on' : 'off'),
        resume: (minutes) => (minutes.length ? 'on' : 'off'),
        save: async (minutes) => void saved.push(minutes),
      }),
    );
    expect(await screen.findByText('Chimes are off')).toBeTruthy();
    await fireEvent.press(screen.getByRole('checkbox', { name: ':55' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: ':30' }));
    expect(await screen.findByText('Chimes at :30 and :55')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: ':30', checked: true })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: ':00', checked: false })).toBeTruthy();
    expect(saved.at(-1)).toEqual([30, 55]);
    await fireEvent.press(screen.getByRole('checkbox', { name: ':30' }));
    expect(await screen.findByText('Chimes at :55')).toBeTruthy();
  });

  it('sets a sleeping time and moves its two ends', async () => {
    const saved: string[] = [];
    await setup(
      createChimeStore({
        apply: async () => 'on',
        resume: () => 'on',
        save: async () => {},
        saveSleep: async (sleep) => void saved.push(`${sleep.on ? '' : 'off '}${sleep.from}-${sleep.to}`),
      }),
    );
    expect(await screen.findByText('Sleeping time is off')).toBeTruthy();
    expect(screen.queryByLabelText('From an hour later')).toBeNull();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Sleeping time' }));
    expect(await screen.findByText('Sleeping time is 11pm to 7am')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('From an hour earlier'));
    await fireEvent.press(screen.getByLabelText('Until an hour later'));
    expect(await screen.findByText('Sleeping time is 10pm to 8am')).toBeTruthy();
    expect(saved).toEqual(['23-7', '22-7', '22-8']);
  });
});
