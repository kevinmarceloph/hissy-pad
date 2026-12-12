// Chimes on the phone (Hours): a local notification at each chosen minute of every hour,
// with a text reply, so an hour can be logged from the lock screen. Local, not push: it
// works offline and needs no server, and the operating system holds the schedule, so it
// rings with the app closed. The web rings from the page instead (apps/web/src/platform/chimes.ts).
//
// A build from before expo-notifications was added has no native module for it: there the
// chimes are simply not offered (see shake.ts for why the native side is asked first).
import { AppState, Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { chimePlan, chimeSlot, chimeTitle, cleanChimes, staleChimes, type ChimeOutcome, type ChimeSleep, type DayKey, type FilledHours } from '@hissypad/core/hours'
import type { ChimePlatform } from '@hissypad/state/hours'

type Notifications = typeof import('expo-notifications')

// Category identifiers may not contain ':' or '-'.
const CATEGORY = 'hissypad_hour'
const LOG_ACTION = 'log'
// One thread for every chime, so the phone stacks whatever it still shows of them.
const THREAD = 'hissypad_chimes'

let loaded: Notifications | null | undefined
function notifications(): Notifications | null {
  if (loaded !== undefined) return loaded
  loaded = null
  if (!requireOptionalNativeModule('ExpoNotificationScheduler')) return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const N = require('expo-notifications') as Notifications
    N.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
    })
    // Only the latest chime stays on the phone (Kevin, 2026-12-09: they piled up). The
    // operating system rings them by itself, so the older ones are taken away whenever the
    // app gets to run: when one rings while it is alive, and when it comes to the front.
    N.addNotificationReceivedListener(() => void keepLatest(N))
    AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      void keepLatest(N)
      again(N)
    })
    void keepLatest(N)
    loaded = N
  } catch {
    loaded = null
  }
  return loaded
}

async function keepLatest(N: Notifications): Promise<void> {
  try {
    const shown = (await N.getPresentedNotificationsAsync()).filter((n) => n.request.content.categoryIdentifier === CATEGORY)
    for (const id of staleChimes(shown.map((n) => ({ id: n.request.identifier, date: n.date })))) await N.dismissNotificationAsync(id)
  } catch {
    // Nothing to tidy, or the platform would not say: the chimes still ring.
  }
}

async function cancelAll(N: Notifications): Promise<void> {
  const all = await N.getAllScheduledNotificationsAsync();
  for (const n of all) {
    if (n.content.categoryIdentifier === CATEGORY) {
      await N.cancelScheduledNotificationAsync(n.identifier);
    }
  }
}

// Replaces the whole schedule with one chime per chosen minute. An empty list turns it off.
async function applyChimes(minutes: number[], sleep: ChimeSleep, filled: () => FilledHours): Promise<ChimeOutcome> {
  const N = notifications();
  if (!N) return 'denied';
  const chosen = cleanChimes(minutes);
  if (chosen.length === 0) {
    await cancelAll(N);
    return 'off';
  }

  const permission = await N.requestPermissionsAsync();
  if (!permission.granted) return 'denied';
  await schedule(N, chosen, sleep, filled);
  return 'on';
}

// Cancels this app's chimes and adds one per minute, with today's words. Permission is the
// caller's to have asked for. One run at a time: a press and a quiet resume interleaved
// would leave doubles.
let queue: Promise<void> = Promise.resolve()
function schedule(N: Notifications, chosen: number[], sleep: ChimeSleep, filled: () => FilledHours): Promise<void> {
  last = { chosen, sleep, filled, dated: false }
  const run = queue.then(() => scheduleNow(N, chosen, sleep, filled))
  queue = run.catch(() => {})
  return run
}

// The schedule as it was last made. One that left an hour out because it had contents
// holds dated chimes for the days after, which run out: it is made again whenever the app
// comes to the front (and when the filled hours change, which the store sees to).
let last: { chosen: number[]; sleep: ChimeSleep; filled: () => FilledHours; dated: boolean } | null = null
function again(N: Notifications): void {
  const was = last
  if (!was?.dated) return
  void N.getPermissionsAsync()
    .then((p) => (p.granted && last === was ? schedule(N, was.chosen, was.sleep, was.filled) : undefined))
    .catch(() => {})
}

// An iPhone holds 64 scheduled notifications for an app. With no sleeping time a chime is
// one of them (every hour at its minute); with one, each waking hour's chime is its own.
const IOS_LIMIT = 64

async function scheduleNow(N: Notifications, chosen: number[], sleep: ChimeSleep, filled: () => FilledHours): Promise<void> {
  await N.setNotificationCategoryAsync(CATEGORY, [
    {
      identifier: LOG_ACTION,
      buttonTitle: 'Log it',
      textInput: { submitButtonTitle: 'Save', placeholder: 'proposals, lunch, scrolled' },
      options: { opensAppToForeground: false },
    },
  ]);

  await cancelAll(N);
  const content = (minute: number) => ({
    title: chimeTitle(minute),
    body: 'Hold to reply and log it.',
    categoryIdentifier: CATEGORY,
    threadIdentifier: THREAD,
    // A reply needs to know which chime it answers: see chimeSlot.
    data: { minute },
  });
  // An hour that already has contents gets no chime (Kevin, 2026-12-11). The phone rings
  // with the app closed, so the hours are read now: see `chimePlan`.
  const plan = chimePlan(new Date(), chosen, sleep, filled(), Platform.OS === 'ios' ? IOS_LIMIT : null);
  if (last) last.dated = plan.skipped > 0;
  if (Platform.OS === 'ios' && !sleep.on && plan.skipped === 0) {
    // Every hour at this minute: a calendar match on the minute with no hour set.
    for (const minute of chosen) {
      await N.scheduleNotificationAsync({
        content: content(minute),
        trigger: { type: N.SchedulableTriggerInputTypes.CALENDAR, minute, repeats: true },
      });
    }
    return;
  }
  // One a day for each hour that is not in the sleeping time and has no contents. Android
  // has no "every hour at this minute" at all; the iPhone has no "every hour but these".
  // Past the iPhone's limit the last ones before the sleeping time are left out (Settings
  // says so).
  for (const { hour, minute } of plan.daily) {
    await N.scheduleNotificationAsync({
      content: content(minute),
      trigger:
        Platform.OS === 'ios'
          ? { type: N.SchedulableTriggerInputTypes.CALENDAR, hour, minute, repeats: true }
          : { type: N.SchedulableTriggerInputTypes.DAILY, hour, minute },
    });
  }
  // A time left out for today rings on the days after, each by its date.
  for (const date of plan.once) {
    await N.scheduleNotificationAsync({
      content: content(date.getMinutes()),
      trigger: { type: N.SchedulableTriggerInputTypes.DATE, date },
    });
  }
}


// The schedule lives in the operating system and outlasts the app, but so do the words it
// was made with: a chime scheduled by an older build keeps that build's title. So when the
// app opens it schedules again, quietly: only where notifications are already allowed, never
// with a prompt.
function resumeChimes(minutes: number[], sleep: ChimeSleep, filled: () => FilledHours): ChimeOutcome {
  const chosen = cleanChimes(minutes)
  const N = notifications()
  if (N && chosen.length > 0) {
    void N.getPermissionsAsync()
      .then((p) => (p.granted ? schedule(N, chosen, sleep, filled) : undefined))
      .catch(() => {})
  }
  return chosen.length > 0 ? 'on' : 'off'
}

// Calls back with the slot a reply belongs to.
function listenForReplies(onReply: (day: DayKey, hour: number, note: string) => void): () => void {
  const N = notifications();
  if (!N) return () => {};
  const subscription = N.addNotificationResponseReceivedListener((response) => {
    const note = response.userText?.trim();
    if (response.actionIdentifier !== LOG_ACTION || !note) return;
    const { date, request } = response.notification;
    const minute = Number((request.content.data as { minute?: unknown } | null)?.minute ?? 0);
    // `date` is seconds on iOS and milliseconds on Android.
    const slot = chimeSlot(new Date(date < 1e11 ? date * 1000 : date), Number.isInteger(minute) ? minute : 0);
    onReply(slot.day, slot.hour, note);
  });
  return () => subscription.remove();
}

// Null on a build without the native module: Hours then leaves the chimes out of Settings.
export function mobileChimes(): ChimePlatform | null {
  if (!notifications()) return null
  return { apply: applyChimes, resume: resumeChimes, schedulesAhead: true, needsPageOpen: false, sound: null, limit: Platform.OS === 'ios' ? IOS_LIMIT : null, listenForReplies }
}
