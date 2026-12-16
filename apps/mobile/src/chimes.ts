// Chimes on the phone (Hours): a local notification at each chosen minute of every hour,
// with a text reply, so an hour can be logged from the lock screen. Local, not push: it
// works offline and needs no server, and the operating system holds the schedule, so it
// rings with the app closed. The web rings from the page instead (apps/web/src/platform/chimes.ts).
//
// A build from before expo-notifications was added has no native module for it: there the
// chimes are simply not offered (see shake.ts for why the native side is asked first).
import { AppState, Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { agendaNote, chimeHourKey, chimePlan, chimeSlot, chimeTitle, cleanChimes, staleChimes, type ChimeOutcome, type ChimeSleep, type DayKey, type HourSource } from '@hissypad/core/hours'
import { chimeScheduled, settleChimeLog, type ChimePlatform } from '@hissypad/state/hours'

type Notifications = typeof import('expo-notifications')

// Category identifiers may not contain ':' or '-'.
const CATEGORY = 'hissypad_hour'
// The list of an hour's items (Kevin, 2026-12-13): no reply to type, so a category of its own.
const AGENDA = 'hissypad_agenda'
const ours = (category: string | null | undefined) => category === CATEGORY || category === AGENDA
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
      // The chimes that came due while the app was away go in the list (state/hours/chime-log.ts).
      settleChimeLog()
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
    const shown = (await N.getPresentedNotificationsAsync()).filter((n) => ours(n.request.content.categoryIdentifier))
    for (const id of staleChimes(shown.map((n) => ({ id: n.request.identifier, date: n.date })))) await N.dismissNotificationAsync(id)
  } catch {
    // Nothing to tidy, or the platform would not say: the chimes still ring.
  }
}

async function cancelAll(N: Notifications): Promise<void> {
  const all = await N.getAllScheduledNotificationsAsync();
  for (const n of all) {
    if (ours(n.content.categoryIdentifier)) {
      await N.cancelScheduledNotificationAsync(n.identifier);
    }
  }
}

// Replaces the whole schedule with one chime per chosen minute. An empty list turns it off.
async function applyChimes(minutes: number[], sleep: ChimeSleep, hours: HourSource): Promise<ChimeOutcome> {
  const N = notifications();
  if (!N) return 'denied';
  const chosen = cleanChimes(minutes);
  if (chosen.length === 0) {
    await cancelAll(N);
    chimeScheduled(null);
    return 'off';
  }

  const permission = await N.requestPermissionsAsync();
  if (!permission.granted) return 'denied';
  await schedule(N, chosen, sleep, hours);
  return 'on';
}

// Cancels this app's chimes and adds one per minute, with today's words. Permission is the
// caller's to have asked for. One run at a time: a press and a quiet resume interleaved
// would leave doubles.
let queue: Promise<void> = Promise.resolve()
function schedule(N: Notifications, chosen: number[], sleep: ChimeSleep, hours: HourSource): Promise<void> {
  last = { chosen, sleep, hours, dated: false }
  const run = queue.then(() => scheduleNow(N, chosen, sleep, hours))
  queue = run.catch(() => {})
  return run
}

// The schedule as it was last made. One that left an hour out because it had contents
// holds dated chimes for the days after, and the lists of the hours ahead, which run out: it is made again whenever the app
// comes to the front (and when the filled hours change, which the store sees to).
let last: { chosen: number[]; sleep: ChimeSleep; hours: HourSource; dated: boolean } | null = null
function again(N: Notifications): void {
  const was = last
  if (!was?.dated) return
  void N.getPermissionsAsync()
    .then((p) => (p.granted && last === was ? schedule(N, was.chosen, was.sleep, was.hours) : undefined))
    .catch(() => {})
}

// An iPhone holds 64 scheduled notifications for an app. With no sleeping time a chime is
// one of them (every hour at its minute); with one, each waking hour's chime is its own.
const IOS_LIMIT = 64

async function scheduleNow(N: Notifications, chosen: number[], sleep: ChimeSleep, hours: HourSource): Promise<void> {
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
  const now = new Date();
  const limit = Platform.OS === 'ios' ? IOS_LIMIT : null;
  const plan = chimePlan(now, chosen, sleep, hours.filled(), limit, hours.open());
  // An hour that has items gets their list on the hour, in place of its chimes (Kevin,
  // 2026-12-13): each by its date, with the words as they are now. The store has this run
  // again when the words change.
  // What is scheduled is kept, so the list of the chimes that rang can be read back from it.
  const listed: { at: number; title: string; body: string }[] = [];
  const lists = async (dates: Date[]) => {
    for (const date of dates) {
      const note = agendaNote(date.getHours(), hours.lines(chimeHourKey(date)));
      if (!note) continue;
      listed.push({ at: date.getTime(), title: note.title, body: note.body });
      await N.scheduleNotificationAsync({
        content: { title: note.title, body: note.body, categoryIdentifier: AGENDA, threadIdentifier: THREAD },
        trigger: { type: N.SchedulableTriggerInputTypes.DATE, date },
      });
    }
  };
  if (Platform.OS === 'ios' && !sleep.on && plan.skipped === 0) {
    // Every hour at this minute: a calendar match on the minute with no hour set.
    for (const minute of chosen) {
      await N.scheduleNotificationAsync({
        content: content(minute),
        trigger: { type: N.SchedulableTriggerInputTypes.CALENDAR, minute, repeats: true },
      });
    }
    // The plan counted a chime for every hour; here there is one for every minute.
    const ahead = chimePlan(now, chosen, sleep, hours.filled(), null, hours.open()).agenda.slice(0, IOS_LIMIT - chosen.length);
    if (last) last.dated = ahead.length > 0;
    await lists(ahead);
    chimeScheduled({ hourly: chosen, daily: [], once: [], lists: listed });
    return;
  }
  if (last) last.dated = plan.skipped > 0 || plan.agenda.length > 0;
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
  await lists(plan.agenda);
  chimeScheduled({ hourly: [], daily: plan.daily, once: plan.once.map((d) => d.getTime()), lists: listed });
}


// The schedule lives in the operating system and outlasts the app, but so do the words it
// was made with: a chime scheduled by an older build keeps that build's title. So when the
// app opens it schedules again, quietly: only where notifications are already allowed, never
// with a prompt.
function resumeChimes(minutes: number[], sleep: ChimeSleep, hours: HourSource): ChimeOutcome {
  const chosen = cleanChimes(minutes)
  const N = notifications()
  if (N && chosen.length > 0) {
    void N.getPermissionsAsync()
      .then((p) => (p.granted ? schedule(N, chosen, sleep, hours) : undefined))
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
