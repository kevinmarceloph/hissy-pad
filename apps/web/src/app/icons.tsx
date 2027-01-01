// The app's icons, drawn in the ink of whatever holds them. Each sits in a button that
// carries the name (aria-label and title), so none of them is read out itself. The phone
// draws the same set with Views (apps/mobile/src/ui/LineIcons.tsx): change both together.
import type { ReactNode } from 'react'
import type { LineIcon as LineIconId } from '@hissypad/state'

export function Icon({ d, children }: { d?: string; children?: ReactNode }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d && <path d={d} />}
      {children}
    </svg>
  )
}

const LINE_ICONS: Record<LineIconId, ReactNode> = {
  // A new line (the plus and its stroke) over, or under, the two that are there.
  addAbove: <Icon d="M5 3v5M2.5 5.5h5M10.5 5.5h7M3 11h14M3 15.5h14" />,
  addBelow: <Icon d="M3 4.5h14M3 9h14M5 12v5M2.5 14.5h5M10.5 14.5h7" />,
  // The same plus and stroke, set in under the line: a new sub item.
  addChild: <Icon d="M3 5h14M9 9v5M6.5 11.5h5M13.5 11.5h3.5" />,
  // A line coming in under the one that is there: an arrow from the right, set in.
  pull: <Icon d="M3 5h14M17 12H7.5M10.5 9l-3 3 3 3" />,
  // Plain arrows, drawn like Move to top's: left and right (outdent, indent), down and up.
  dedent: <Icon d="M16 10H4.5M8.5 6l-4 4 4 4" />,
  indent: <Icon d="M4 10h11.5M11.5 6l4 4-4 4" />,
  down: <Icon d="M10 4v11.5M6 11.5l4 4 4-4" />,
  up: <Icon d="M10 16V4.5M6 8.5l4-4 4 4" />,
  // An arrow up to a bar.
  top: <Icon d="M4 3.5h12M10 17V7.5M6 11.5l4-4 4 4" />,
  bottom: <Icon d="M4 16.5h12M10 3v9.5M6 8.5l4 4 4-4" />,
  // Two chevrons closing on each other; the same two opening.
  fold: <Icon d="M6 3.5l4 4 4-4M6 16.5l4-4 4 4" />,
  unfold: <Icon d="M6 7.5l4-4 4 4M6 12.5l4 4 4-4" />,
  // A row and its copy under it, the copy with a plus.
  duplicate: <Icon d="M10 12v3.5M8.25 13.75h3.5"><rect x="3" y="3" width="14" height="5.5" rx="1" /><rect x="3" y="11" width="14" height="5.5" rx="1" /></Icon>,
  // A sheet over its copy.
  copy: <Icon d="M6.5 6.5v-2a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-2"><rect x="3.5" y="6.5" width="10" height="10" rx="1" /></Icon>,
  cut: <Icon d="M7.6 12.6L14.5 3.5M12.4 12.6L5.5 3.5"><circle cx="6" cy="14.5" r="2.5" /><circle cx="14" cy="14.5" r="2.5" /></Icon>,
  // A clipboard with two lines on it.
  paste: <Icon d="M7.5 4H5.5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-2M7.5 10h5M7.5 13.5h5"><rect x="7.5" y="2.5" width="5" height="3" rx="0.5" /></Icon>,
  // An arrow up out of a box: send it out (Share).
  share: <Icon d="M10 12.5V3M6.5 6.5L10 3l3.5 3.5M6.5 9.5h-2a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-6a1 1 0 0 0-1-1h-2" />,
  // An arrow into a tray: the Inbox, and Move to… for lines of the Inbox or of several pads.
  move: <Icon d="M3 11v4.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V11M10 3v9M6.5 8.5L10 12l3.5-3.5" />,
  // A box with a lid: put it away (the Archive).
  archive: <Icon d="M3 4.5h14v3H3zM4.5 7.5v8a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-8M8 10.5h4" />,
  // A clock: put it in an hour. Also the Hours mode.
  hour: <Icon d="M10 5.5V10l3 2"><circle cx="10" cy="10" r="7" /></Icon>,
  // A boomerang, bent at the top and thrown to the right: out until a later day.
  boomerang: <Icon><g transform="rotate(24 10 10)"><path d="M3 15.5C3 9.5 6 4 10 4s7 5.5 7 11.5c-2.6-3.4-4.8-5-7-5s-4.4 1.6-7 5z" /></g></Icon>,
  // The four corners of a frame, pulled out: the lines alone on the screen (Focus). And pulled in: leave it.
  focus: <Icon d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4" />,
  unfocus: <Icon d="M7.5 3.5v4h-4M16.5 7.5h-4v-4M12.5 16.5v-4h4M3.5 12.5h4v4" />,
  more: <svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="4.5" cy="10" r="1.4" /><circle cx="10" cy="10" r="1.4" /><circle cx="15.5" cy="10" r="1.4" /></svg>,
}

export function LineIcon({ icon }: { icon: LineIconId }) {
  return LINE_ICONS[icon]
}

// Pad: an outline, three lines with their bullets.
export const PadIcon = () => <Icon d="M7.5 5h9M7.5 10h9M7.5 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01" />
// Hours: a clock.
export const HoursIcon = () => <LineIcon icon="hour" />
// Timeblock: the day as blocks, a long one over a short one.
export const BlocksIcon = () => <Icon><rect x="4" y="3" width="12" height="8" rx="1.5" /><rect x="4" y="13.5" width="12" height="3.5" rx="1.5" /></Icon>
// The Diary: a pen's nib over the line it writes.
export const DiaryIcon = () => <Icon d="M4 16.5h12M6 13.2l.6-2.9 6.6-6.6a1.4 1.4 0 0 1 2 0l.3.3a1.4 1.4 0 0 1 0 2l-6.6 6.6-2.9.6z" />
// Today: a calendar page with the day marked on it.
export const TodayIcon = () => <Icon d="M3.5 8h13M7 2.5v3M13 2.5v3"><rect x="3.5" y="4" width="13" height="12.5" rx="1.5" /><circle cx="10" cy="12.2" r="1.7" fill="currentColor" stroke="none" /></Icon>
// Focus: a dot in a ring, the mark of a line that is being done.
export const DoingIcon = () => <Icon><circle cx="10" cy="10" r="6.5" /><circle cx="10" cy="10" r="2.3" fill="currentColor" stroke="none" /></Icon>
// A cross: crossed out, done. Sort's up.
export const CrossIcon = () => <Icon d="M5 5l10 10M15 5L5 15" />
// Sort: a card with an arrow at each side, the two ways it is swiped (Kevin, 2026-12-18; a
// stack of cards for an hour, four arrows out of one point for a day, the toolbar's Move to…
// icon before that). The shared screens and the phone draw the same with Views (SortMark in
// packages/ui): change both together.
export const SortIcon = () => <Icon d="M4 8L2 10l2 2M16 8l2 2-2 2"><rect x="6.5" y="4" width="7" height="12" rx="1.5" /></Icon>
export const SearchIcon = () => <Icon d="M13 13l4 4"><circle cx="8.5" cy="8.5" r="5" /></Icon>
// All Items: a page with every line on it (the list's entry over the Archive's).
export const AllItemsIcon = () => <Icon d="M6 7h8M6 10h8M6 13h8"><rect x="3" y="3.5" width="14" height="13" rx="1.5" /></Icon>
// All pads: four tiles, the list every pad is in (the way back from a pad, at its top right).
export const AllPadsIcon = () => (
  <Icon>
    <rect x="3.5" y="3.5" width="5" height="5" rx="1" />
    <rect x="11.5" y="3.5" width="5" height="5" rx="1" />
    <rect x="3.5" y="11.5" width="5" height="5" rx="1" />
    <rect x="11.5" y="11.5" width="5" height="5" rx="1" />
  </Icon>
)
export const PlusIcon = () => <Icon d="M10 4v12M4 10h12" />
// Future: a calendar page, rings at the top.
export const CalendarIcon = () => <Icon d="M3.5 8h13M7 2.5v3M13 2.5v3"><rect x="3.5" y="4" width="13" height="12.5" rx="1.5" /></Icon>

// A cog: Settings, in the top bar. Eight teeth around a hub.
// A window with its left column ruled off: show or fold the Mac app's sidebar.
export function SidebarIcon() {
  return <Icon d="M7.5 4v12"><rect x="2.5" y="4" width="15" height="12" rx="2" /></Icon>
}

export function GearIcon() {
  return (
    <Icon d="M8.7 4.5L9.0 2.5L11.0 2.5L11.3 4.5L13.0 5.1L14.6 4.0L16.0 5.4L14.9 7.0L15.5 8.7L17.5 9.0L17.5 11.0L15.5 11.3L14.9 13.0L16.0 14.6L14.6 16.0L13.0 14.9L11.3 15.5L11.0 17.5L9.0 17.5L8.7 15.5L7.0 14.9L5.4 16.0L4.0 14.6L5.1 13.0L4.5 11.3L2.5 11.0L2.5 9.0L4.5 8.7L5.1 7.0L4.0 5.4L5.4 4.0L7.0 5.1Z">
      <circle cx="10" cy="10" r="2.4" />
    </Icon>
  )
}
// Remind: the toolbar's own mark for a reminder.
export const RemindIcon = () => <LineIcon icon="boomerang" />
