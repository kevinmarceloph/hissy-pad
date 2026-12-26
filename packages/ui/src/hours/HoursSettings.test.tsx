import { chimeRan, listRan, MemoryStore, SAMPLE_FLAGS } from '@hissypad/core/hours';
import { chimeLog, chimeLogged, createChimeStore, createDayStore, createFlagStore, resetChimeLog } from '@hissypad/state/hours';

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

  // "No chimes when assigned" is a toggle (Kevin, 2026-12-26), on until it is turned off.
  it('turns off leaving an hour with items out of the chimes', async () => {
    const saved: boolean[] = [];
    await setup(
      createChimeStore({
        apply: async () => 'on',
        resume: () => 'on',
        save: async () => {},
        saveFilledQuiet: async (quiet) => void saved.push(quiet),
      }),
    );
    expect(await screen.findByText('Hours with items do not chime')).toBeTruthy();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'No chimes in an hour with items', checked: true }));
    expect(await screen.findByText('Hours with items chime too')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'No chimes in an hour with items', checked: false })).toBeTruthy();
    expect(saved).toEqual([false]);
  });

  // The chimes that rang (Kevin, 2026-12-15): the newest first, the unread ones marked, and
  // read once the list has been looked at.
  it('lists the chimes that rang, marks the new one and reads it', async () => {
    resetChimeLog();
    const chimes = createChimeStore({ apply: async () => 'on', resume: () => 'on', save: async () => {} });
    chimeLogged(chimeRan(new Date(2026, 10, 19, 13, 30)));
    chimeLogged(listRan(new Date(2026, 10, 19, 14, 0), ['Write the proposal', 'Call the bank']));
    expect(chimeLog.getState().unread).toBe(1);
    await setup(chimes);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain('2:00pm');
    expect(items[0]!.textContent).toContain('New');
    expect(items[0]!.textContent).toContain('2pm: 2 items');
    expect(items[0]!.textContent).toContain('Call the bank');
    expect(items[1]!.textContent).toContain('1:30pm');
    expect(items[1]!.textContent).not.toContain('New');
    expect(chimeLog.getState().unread).toBe(0);
    resetChimeLog();
  });

  it('says so when no chime has rung yet', async () => {
    resetChimeLog();
    await setup(createChimeStore({ apply: async () => 'on', resume: () => 'on', save: async () => {} }));
    expect(screen.getByText('None on this device yet.')).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });
});
