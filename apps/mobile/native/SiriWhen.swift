// The time Siri was told for a new line ("HissyPad today", "HissyPad 3 PM"), as the slot
// the row is written with. Foundation only, so it also runs on a Mac.
//
// The rules are the capture endpoint's (`when` in supabase/functions/capture/shape.ts,
// which repeats core's slot.ts), with this phone's clock: change them together.
//   - A day is the person's day, the one Hours draws: it starts at the account's day start
//     (the snapshot's `start`), so with days that start at 6, 1am belongs to the day before.
//   - The slot is the day alone ("YYYY-MM-DD"), its night ("YYYY-MM-DDN") or the calendar's
//     day and hour ("YYYY-MM-DDTHH"), an hour before the day start being the next calendar
//     day's: "1 AM" said at 11pm is the 1am that is coming.
//   - A line put in an hour that is over is done as it is made (the past is for what was
//     done, Kevin, 2026-12-15).
import Foundation

enum SiriTime: Equatable {
  case today, tomorrow, tonight
  case now       // the hour the clock is in
  case hour(Int) // an hour of today, 0-23
}

struct SiriWhen: Equatable {
  let slot: String
  let done: Bool  // the time was over when the line was said
  let today: Bool // the slot is the day it is now, with no hour: Today lists it

  init(_ time: SiriTime, start: Int, now: Date = Date(), calendar: Calendar = .current) {
    let first = min(max(start, 0), 23)
    let clock = SiriWhen.key(calendar.dateComponents([.year, .month, .day, .hour], from: now))
    let dayNow = now.addingTimeInterval(-Double(first) * 3600)
    func day(_ plus: Int) -> DateComponents {
      calendar.dateComponents([.year, .month, .day], from: calendar.date(byAdding: .day, value: plus, to: dayNow) ?? dayNow)
    }
    var over = false
    var isToday = false
    let key: String
    switch time {
    case .today:
      key = SiriWhen.key(day(0))
      isToday = true
    case .tomorrow:
      key = SiriWhen.key(day(1))
    case .tonight:
      key = SiriWhen.key(day(0)) + "N"
    case .now:
      key = clock
    case .hour(let h):
      let hour = min(max(h, 0), 23)
      var on = day(hour < first ? 1 : 0)
      on.hour = hour
      key = SiriWhen.key(on)
      over = key < clock // the keys sort as the hours do
    }
    slot = key
    done = over
    today = isToday
  }

  // "YYYY-MM-DD", or "YYYY-MM-DDTHH" when the components have an hour.
  private static func key(_ c: DateComponents) -> String {
    let day = String(format: "%04d-%02d-%02d", c.year ?? 1970, c.month ?? 1, c.day ?? 1)
    return c.hour.map { day + String(format: "T%02d", $0) } ?? day
  }
}
