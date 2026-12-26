import { createStore, type StoreApi } from 'zustand/vanilla';

import { cleanChimes, cleanSleep, formatSleep, SLEEP_DEFAULT, type ChimeOutcome, type ChimeSleep } from '@hissypad/core/hours';

export type ChimeState = {
  // False where nothing can chime (a test, a screen with no chime module behind it).
  supported: boolean;
  // Minutes past the hour, in order. Empty is off.
  minutes: number[];
  // The hours in which nothing chimes.
  sleep: ChimeSleep;
  // True while an hour that has contents is left out of the chimes (on unless turned off).
  filledQuiet: boolean;
  // What the last change came to, or null before anything was asked.
  outcome: ChimeOutcome | null;
  // Takes the saved setting at start: no permission prompt, nothing written.
  // Without `sleep`, the sleeping time stays as it is.
  // Without `filledQuiet`, that stays as it is too.
  adopt(minutes: number[], sleep?: ChimeSleep, filledQuiet?: boolean): void;
  // Changes the setting from a press. May ask the device for permission.
  set(minutes: number[]): Promise<void>;
  // Changes the sleeping time from a press: the chimes are scheduled again around it.
  setSleep(sleep: ChimeSleep): Promise<void>;
  // Changes whether an hour that has contents is left out. Nothing is asked of the device:
  // the chimes are taken up again the way a saved setting is.
  setFilledQuiet(quiet: boolean): Promise<void>;
};

export type ChimeStore = StoreApi<ChimeState>;

type Options = {
  // Schedules (a phone) or starts ringing (a browser). Called inside the press that asked.
  apply(minutes: number[], sleep: ChimeSleep): Promise<ChimeOutcome>;
  // The same without asking for anything: what a saved setting gets when the app opens.
  resume(minutes: number[], sleep: ChimeSleep): ChimeOutcome;
  save(minutes: number[]): Promise<void>;
  saveSleep?(sleep: ChimeSleep): Promise<void>;
  saveFilledQuiet?(quiet: boolean): Promise<void>;
};

// The chime minutes in memory. The screen sees a change at once; if the device says no,
// the change is taken back and nothing is saved.
export function createChimeStore(options: Options): ChimeStore {
  // One change at a time: scheduling is "cancel everything, then add", and two of those
  // interleaved would leave doubles.
  let pending: Promise<unknown> | null = null;

  return createStore<ChimeState>((set, get) => {
    // Schedules what the screen now shows. If the device says no, the change is taken back.
    const change = async (next: { minutes: number[]; sleep: ChimeSleep }, save: () => Promise<void>) => {
      const before = { minutes: get().minutes, sleep: get().sleep };
      set(next);
      // The first call runs inside the press, which is what lets a browser ask for
      // permission and start its sound.
      const job: Promise<ChimeOutcome> = pending
        ? pending.then(() => options.apply(next.minutes, next.sleep))
        : options.apply(next.minutes, next.sleep);
      const mine = job.catch(() => undefined);
      pending = mine;
      let outcome: ChimeOutcome;
      try {
        outcome = await job;
      } catch {
        outcome = 'denied';
      } finally {
        if (pending === mine) pending = null;
      }
      if (outcome === 'denied') {
        // Only undo if no later change has replaced this one on the screen.
        if (get().minutes === next.minutes && get().sleep === next.sleep) set(before);
        set({ outcome });
        return;
      }
      set({ outcome });
      await save().catch(() => undefined);
    };

    return {
      supported: true,
      minutes: [],
      sleep: { ...SLEEP_DEFAULT },
      filledQuiet: true,
      outcome: null,

      adopt(minutes, sleep, filledQuiet) {
        const cleaned = cleanChimes(minutes);
        const quiet = sleep ? cleanSleep(sleep) : get().sleep;
        // Set before the platform is asked: what it is told of the hours reads this.
        if (filledQuiet !== undefined) set({ filledQuiet });
        set({ minutes: cleaned, sleep: quiet, outcome: options.resume(cleaned, quiet) });
      },

      set(minutes) {
        const cleaned = cleanChimes(minutes);
        return change({ minutes: cleaned, sleep: get().sleep }, () => options.save(cleaned));
      },

      async setSleep(sleep) {
        const quiet = cleanSleep(sleep);
        if (formatSleep(quiet) === formatSleep(get().sleep)) return;
        const save = async () => void (await options.saveSleep?.(quiet));
        // With no chimes there is nothing to schedule and nothing to ask the device for.
        if (get().minutes.length === 0) {
          set({ sleep: quiet });
          return save().catch(() => undefined);
        }
        return change({ minutes: get().minutes, sleep: quiet }, save);
      },

      async setFilledQuiet(quiet) {
        if (quiet === get().filledQuiet) return;
        set({ filledQuiet: quiet });
        // A phone's schedule was made with the hours as they were told then: made again.
        if (get().minutes.length > 0) {
          const outcome = options.resume(get().minutes, get().sleep);
          if (get().outcome !== 'denied') set({ outcome });
        }
        await options.saveFilledQuiet?.(quiet).catch(() => undefined);
      },
    };
  });
}

// For a screen with nothing behind it: the control is left out.
export function createStaticChimeStore(): ChimeStore {
  return createStore<ChimeState>(() => ({
    supported: false,
    minutes: [],
    sleep: { ...SLEEP_DEFAULT },
    filledQuiet: true,
    outcome: null,
    adopt() {},
    async set() {},
    async setSleep() {},
    async setFilledQuiet() {},
  }));
}
