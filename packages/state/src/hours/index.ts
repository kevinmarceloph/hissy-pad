// The Hours mode's state, wired: the local store over a platform backend, the day,
// category, flag and chime stores, and sync for the hours tables and settings.
// Imported as '@hissypad/state/hours'. The screens are in packages/ui.
//
// Sync here is a second engine beside the pad's (state/sync.ts): the same push, pull and
// last-write-wins, over the four hours tables and the settings, with a millisecond `updated_at` as Oras-oras has it.
// The pad's `bindAuth` starts and stops both.
import type { SupabaseClient } from '@supabase/supabase-js';
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  cleanDayStart, hoursAhead, formatChimes, formatFilledQuiet, formatSleep, HoursStore, NO_HOURS, parseChimes, parseFilledQuiet, parseSleep,
  type ChimeOutcome, type ChimeSleep, type DayKey, type HourSource, type HoursBackend,
} from '@hissypad/core/hours';

import { createBlockStore, type BlockStore } from './blocks';
import { createDiaryStore, type DiaryStore } from './diary';
import { openChimeLog, resetChimeLog } from './chime-log';
import { createChimeStore, createStaticChimeStore, type ChimeStore } from './chime-store';
import { createDayStore, type DayStore } from './day-store';
import { createSyncEngine, cursorKey, type Remote, type SyncEngine, type SyncStatus } from './engine';
import { createFlagStore, type FlagsStore } from './flag-store';
import { createSupabaseRemote } from './remote';
import { cmdSlotAdd } from './slots';
import { formatFolded, parseFolded, slotOpenTops, slotsOpen, slotsPlanned } from '@hissypad/core';
import { syncPaused } from '../billing';
import { isFollower, onPeer, postPeer } from '../peers';
import { adoptFolded, refreshDay, setEditWatch, setFoldSaver, usePad } from '../store';

export * from './blocks';
export * from './diary';
export * from './chime-log';
export * from './chime-store';
export * from './day-store';
export * from './flag-store';
export * from './slots';
export * from './line-categories';
export { syncLine as hoursSyncLine, type SyncStatus as HoursSyncStatus } from './engine';

// ---- what a platform provides ---------------------------------------------------------

// Where this device keeps Hours' rows. There is no default: openHours waits until the app has
// named one, so Hours can never run on rows that are gone when the app closes. (From
// 2026-11-29 to 2026-12-01 it opened on an in-memory default before the apps had configured
// it: categories and the day start came from the server on every start, and were missing
// with no network.) Tests name `createMemoryBackend()` in their setup files.
let backend: HoursBackend | null = null;
let taken = false;
let nameBackend: (b: HoursBackend) => void = () => {};
let configured = new Promise<HoursBackend>((resolve) => (nameBackend = resolve));
export function configureHoursBackend(b: HoursBackend) {
  if (taken) console.error('configureHoursBackend after Hours read its rows: it stays on the backend it had');
  if (backend) configured = Promise.resolve(b);
  backend = b;
  nameBackend(b);
}

// How this device rings. Web: a timer in the page, a sound and a notification. Phone:
// local notifications the operating system keeps, with a text reply.
export interface ChimePlatform {
  // Schedules or starts ringing. Called inside the press that asked; may ask for permission.
  // Nothing rings in the hours of `sleep` while it is on, nor in an hour that already has
  // contents (Kevin, 2026-12-11), which gets the list of its items on the hour instead
  // (2026-12-13): `hours` answers about the hours whenever it is asked.
  apply(minutes: number[], sleep: ChimeSleep, hours: HourSource): Promise<ChimeOutcome>;
  // The same without asking for anything: what a saved setting gets when the app opens.
  resume(minutes: number[], sleep: ChimeSleep, hours: HourSource): ChimeOutcome;
  // True where the schedule is made ahead and kept by the operating system (a phone): it
  // is made again, through `resume`, when the hours that have contents, or the words of
  // their lists, change. A browser asks `hours` when a chime is due instead.
  schedulesAhead?: boolean;
  // The most chimes of a day the device will hold once each is scheduled by its hour (an
  // iPhone with a sleeping time), or null where there is no such limit.
  limit?: number | null;
  // True where a chime only rings while the page is open (a browser).
  needsPageOpen: boolean;
  // Plays the chime now, where the platform has a sound of its own.
  sound: (() => void) | null;
  // Calls back with the slot and the words of a reply typed into a chime.
  listenForReplies?(onReply: (day: DayKey, hour: number, note: string) => void): () => void;
}

let chimePlatform: ChimePlatform | null = null;
export function configureChimes(p: ChimePlatform | null) {
  if (taken) console.error('configureChimes after Hours read its rows: it is already open without these chimes');
  chimePlatform = p;
}
export function getChimePlatform(): ChimePlatform | null {
  return chimePlatform;
}

// ---- the stores -------------------------------------------------------------------------

// Settings that follow the account: a row each in hour_settings. Until 2026-11-24 they were
// kept on the device only, in meta under the same keys.
const DAY_START_KEY = 'day.start';
const CHIMES_KEY = 'chime.minutes';
// The hours in which nothing chimes: '23-7', or '23-7 off'.
const SLEEP_KEY = 'chime.sleep';
// Whether an hour that has contents is left out of the chimes: 'quiet' (or no row) or 'ring'.
const FILLED_KEY = 'chime.filled';
// Which sections of Today are folded away (core/schedule.ts): one list for every device.
const FOLDED_KEY = 'today.folded';
const USER_KEY = 'sync.user';

export type HoursSyncStore = StoreApi<{ status: SyncStatus | null }>;

export interface HoursStores {
  store: HoursStore;
  day: DayStore;
  flags: FlagsStore;
  chimes: ChimeStore;
  // Timeblock's hours: which pad each is given to.
  blocks: BlockStore;
  // The Diary's paragraphs and comments, and the paragraph being written on this device.
  diary: DiaryStore;
  sync: HoursSyncStore;
}

const syncStore: HoursSyncStore = createStore(() => ({ status: null as SyncStatus | null }));

let opened: Promise<HoursStores> | null = null;
// The same stores once they are open, for a screen that draws before it can wait.
let ready: HoursStores | null = null;
export function hoursIfOpen(): HoursStores | null {
  return ready;
}
let engine: SyncEngine | null = null;
// Who is signed in, kept so sync can start once the store is open (or at once if it is).
let signedIn: { remote: Remote; userId: string } | null = null;

// Opens the local rows and reads the lists and this device's settings. One store per run:
// every caller gets the same promise. Nothing here needs the network: what the device holds
// is what is shown, and sync brings the rest when it can. A read that fails is forgotten, so
// the next caller tries again instead of getting the same failure for the rest of the run.
export function openHours(): Promise<HoursStores> {
  if (opened) return opened;
  const opening: Promise<HoursStores> = open();
  opened = opening;
  opening.catch(() => {
    if (opened === opening) opened = null;
  });
  return opening;
}

async function open(): Promise<HoursStores> {
  {
    const store = new HoursStore(await configured, () => engine?.requestSync());
    taken = true;
    await store.open();
    await adoptDeviceSettings(store);
    const day = createDayStore(store, undefined, {
      saveStart: (start) => store.putSetting(DAY_START_KEY, String(start), Date.now()),
    });
    const flags = createFlagStore(store);
    const blocks = createBlockStore(store);
    const diary = createDiaryStore(store, store.sync, undefined, undefined, store);
    // What this device does to a line the diary names is logged in it.
    setEditWatch((prev, changed) => diary.getState().watch(prev, changed));
    await diary.getState().load();
    const platform = chimePlatform;
    const chimes = platform
      ? createChimeStore({
          apply: (minutes, sleep) => platform.apply(minutes, sleep, hourSource),
          resume: (minutes, sleep) => platform.resume(minutes, sleep, hourSource),
          save: (minutes) => store.putSetting(CHIMES_KEY, formatChimes(minutes), Date.now()),
          saveSleep: (sleep) => store.putSetting(SLEEP_KEY, formatSleep(sleep), Date.now()),
          saveFilledQuiet: (quiet) => store.putSetting(FILLED_KEY, formatFilledQuiet(quiet), Date.now()),
        })
      : createStaticChimeStore();
    filledQuiet = () => chimes.getState().filledQuiet;
    await flags.getState().load();
    // The day on the screen depends on the day start, so it is read before anything draws.
    day.getState().adoptStart(cleanDayStart(store.getSetting(DAY_START_KEY)));
    // The list of the chimes that rang is read first: taking the chimes up schedules a phone
    // again, which reads back what the schedule before it has rung since.
    await openChimeLog(store.sync, () => chimes.getState().sleep);
    chimes.getState().adopt(parseChimes(store.getSetting(CHIMES_KEY)), parseSleep(store.getSetting(SLEEP_KEY)), parseFilledQuiet(store.getSetting(FILLED_KEY)));
    // (A section folded before these rows were open is on its way to them: it stands.)
    adoptFolded(parseFolded(foldedAsked ?? store.getSetting(FOLDED_KEY)));
    // A reply typed into a chime's notification becomes a line in its hour (an hour has no
    // summary of its own since 2026-11-27), once the pad is there to take it.
    platform?.listenForReplies?.((slotDay, hour, note) => {
      const add = () => void cmdSlotAdd(slotDay, hour, note);
      if (usePad.getState().load === 'ready') return add();
      const stop = usePad.subscribe((s) => {
        if (s.load !== 'ready') return;
        stop();
        add();
      });
    });
    if (platform?.schedulesAhead) followFilled(chimes);
    const stores: HoursStores = { store, day, flags, chimes, blocks, diary, sync: syncStore };
    ready = stores;
    // The pad's day is Hours' day: until now it was read with a day that starts at midnight.
    refreshDay();
    day.subscribe((s, before) => {
      if (s.start !== before.start) refreshDay();
    });
    if (signedIn) await startEngine(stores, signedIn.remote, signedIn.userId);
    return stores;
  }
}

// ---- chimes and the hours that have contents ------------------------------------------------

// What the hours hold, from the pad's rows as they are when asked: the hours with a line in
// them, still to do or done, in any pad (nothing chimes in one), the ones with a line left
// to do, and one hour's own lines left to do, in its order (its list on the hour). Empty
// until the pad's rows are read, so a chime due before then rings. With the setting off
// (Kevin, 2026-12-26: "no chimes when assigned" is a toggle) no hour is said to have any, so
// every hour chimes and none gets a list.
let filledQuiet: () => boolean = () => true;
const hourSource: HourSource = {
  filled: () => (filledQuiet() ? slotsPlanned(usePad.getState().all) : NO_HOURS.filled()),
  open: () => (filledQuiet() ? slotsOpen(usePad.getState().all) : NO_HOURS.open()),
  lines: (key) => (filledQuiet() ? slotOpenTops(usePad.getState().all, key).map((r) => r.text) : []),
};

// A phone's schedule is made ahead, from the hours as they were then: when they change (a
// line given an hour, crossed out or reworded, here or in a pull), it is made again, the way a saved
// setting is taken up, once the rows have been still for a moment.
const FILLED_WAIT_MS = 2000;
let stopFilled: (() => void) | null = null;
function followFilled(chimes: ChimeStore) {
  stopFilled?.();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let had = hoursAhead(new Date(), hourSource);
  const look = () => {
    timer = null;
    const { minutes, sleep, adopt } = chimes.getState();
    const now = hoursAhead(new Date(), hourSource);
    if (now === had) return;
    had = now;
    if (minutes.length > 0) adopt(minutes, sleep);
  };
  const stop = usePad.subscribe((s, before) => {
    if (s.all !== before.all && timer === null) timer = setTimeout(look, FILLED_WAIT_MS);
  });
  stopFilled = () => {
    stop();
    if (timer !== null) clearTimeout(timer);
  };
}

// ---- settings -----------------------------------------------------------------------------

// A device that kept its settings before they synced: each becomes a row stamped 0, so it
// reaches an account that has none yet and gives way to one set on any other device.
export async function adoptDeviceSettings(store: HoursStore) {
  for (const key of [DAY_START_KEY, CHIMES_KEY]) {
    const value = await store.sync.getMeta(key).catch(() => null);
    if (value === null) continue;
    if (store.getSetting(key) === null) await store.putSetting(key, value, 0);
    await store.sync.setMeta(key, null);
  }
}

// Settings pulled from another device take effect here: the day moves to the new start,
// and the chimes are taken up the way a saved setting is at open, with no permission prompt.
export function followSettings(stores: Pick<HoursStores, 'store' | 'day' | 'chimes'>) {
  const start = cleanDayStart(stores.store.getSetting(DAY_START_KEY));
  const day = stores.day.getState();
  if (start !== day.start) {
    day.adoptStart(start);
    void stores.day.getState().open(stores.day.getState().day);
  }
  const minutes = parseChimes(stores.store.getSetting(CHIMES_KEY));
  const sleep = parseSleep(stores.store.getSetting(SLEEP_KEY));
  const had = stores.chimes.getState();
  const quiet = parseFilledQuiet(stores.store.getSetting(FILLED_KEY));
  if (formatChimes(minutes) !== formatChimes(had.minutes) || formatSleep(sleep) !== formatSleep(had.sleep) || quiet !== had.filledQuiet) had.adopt(minutes, sleep, quiet);
  if (foldedAsked === null) adoptFolded(parseFolded(stores.store.getSetting(FOLDED_KEY)));
}

// A section of Today folded or opened on this device is saved for the account. The pad's
// store holds the list (it draws by it); the row is written once the hours' rows are open.
// `foldedAsked` is a change still on its way to the row: until it is written, what the row
// holds is older than what the screen shows and must not be taken up over it.
let foldedAsked: string | null = null;
setFoldSaver((folded) => {
  const value = formatFolded(folded);
  foldedAsked = value;
  void openHours()
    .then((stores) => stores.store.putSetting(FOLDED_KEY, value, Date.now()))
    .catch(() => {})
    .finally(() => {
      if (foldedAsked === value) foldedAsked = null;
    });
});

// ---- sync ---------------------------------------------------------------------------------

// This device's rows belong to whoever signs in. The first account gets them as they are
// (every row starts dirty). A different account later gets all of them again, and the
// cursors from the old account are dropped: they point into someone else's rows.
async function claimFor(stores: HoursStores, user: string) {
  const local = stores.store.sync;
  const last = await local.getMeta(USER_KEY);
  if (last === user) return;
  if (last !== null) {
    await local.entries.markAllDirty();
    await local.flags.markAllDirty();
    await local.settings.markAllDirty();
    await local.diary.markAllDirty();
    for (const table of ['entries', 'flags', 'settings', 'diary']) await local.setMeta(cursorKey(table), null);
  }
  await local.setMeta(USER_KEY, user);
}

async function startEngine(stores: HoursStores, remote: Remote, userId: string) {
  engine?.stop();
  engine = null;
  await claimFor(stores, userId);
  // Signed out, or signed in as someone else, while the claim was being written.
  if (signedIn?.userId !== userId) return;
  engine = createSyncEngine({
    local: stores.store.sync,
    remote,
    onPulled: () => {
      followSettings(stores);
      stores.blocks.getState().adopt();
      stores.diary.getState().adopt();
      void stores.flags.getState().refresh();
      void stores.day.getState().refresh();
    },
    onStatus: (status) => {
      syncStore.setState({ status });
      postPeer({ kind: 'status', hours: status });
    },
    mayPush: () => !syncPaused(),
  });
  syncStore.setState({ status: engine.status() });
  engine.start();
}

// Another window of this device wrote Hours' rows, or says how its sync of them stands
// (peers.ts). The rows are taken as the storage has them; the window that syncs pushes the
// ones that wait.
onPeer((m) => {
  if (m.kind === 'hours') {
    void openHours().then((stores) => {
      const took = stores.store.adopt(m.rows);
      if (!took.changed) return;
      followSettings(stores);
      stores.blocks.getState().adopt();
      stores.diary.getState().adopt();
      void stores.flags.getState().refresh();
      void stores.day.getState().refresh();
      if (took.dirty) engine?.requestSync();
    }).catch(() => {});
  } else if (m.kind === 'status' && isFollower() && m.hours !== undefined) {
    syncStore.setState({ status: m.hours as SyncStatus | null });
  } else if (m.kind === 'hello' && !isFollower() && engine) {
    postPeer({ kind: 'status', hours: engine.status() });
  }
});

// A session exists: sync the hours tables for this user. `makeRemote` is for tests.
export function startHoursSync(client: SupabaseClient, userId: string, makeRemote: (c: SupabaseClient, u: string) => Remote = createSupabaseRemote) {
  if (signedIn?.userId === userId && engine) return;
  signedIn = { remote: makeRemote(client, userId), userId };
  // The rows are opened even if the Hours screen never is: a phone that only ever shows
  // the pad still pushes a reply typed into a chime.
  void openHours().then((stores) => {
    if (signedIn?.userId === userId && !engine) return startEngine(stores, signedIn.remote, userId);
  });
}

export function stopHoursSync() {
  signedIn = null;
  engine?.stop();
  engine = null;
  syncStore.setState({ status: null });
}

// Sync now and resolve when the round is done. Resolves at once when local-only.
export function refreshHours(): Promise<void> {
  return engine?.sync() ?? Promise.resolve();
}

// Read the hours tables whole again (the pad's full refresh does both). Resolves at once
// when local-only.
export function rereadHours(): Promise<void> {
  return engine?.reread() ?? Promise.resolve();
}

// The sync that is running now, or one more: over once the Hours rows of the account are
// here (the day start among them). Never rejects.
export function hoursSynced(): Promise<void> {
  return openHours().then(() => engine?.sync()).then(() => undefined, () => undefined);
}

// Tests: forget the opened store so the next openHours starts from the configured backend.
export function resetHours() {
  stopHoursSync();
  stopFilled?.();
  stopFilled = null;
  resetChimeLog();
  opened = null;
  ready = null;
  taken = false;
  filledQuiet = () => true;
}
