// The top bar's icons and the mode switcher (Hours, Today, Pad). The icons are drawn with
// plain Views: no icon font and no SVG module, so they ship in an update without a new
// native build. Each sits in a Pressable that carries the name for VoiceOver.
import { SortMark } from '@hissypad/ui'
import { Pressable, StyleSheet, View, Text } from 'react-native'
import { NAV_NAME, NAV_SAYS, type NavItem } from '@hissypad/core'
import { serif, type Theme } from '../theme'
import { LineIcon } from './LineIcons'

// Sort is no mode since 2026-12-04: it is a screen of the open pad, behind the button at the
// pad's top right (PadTools in PadChips.tsx).
// Timeblock is one since 2026-12-29. The Diary is a screen over the modes, though the nav
// can have a cell for it (`NavItem` in core/nav.ts: the modes and the Diary).
export type Mode = 'pad' | 'hours' | 'today' | 'blocks'

const W = 1.5 // stroke

// Pad: an outline, three lines with their bullets.
export function PadIcon({ color }: { color: string }) {
  return (
    <View style={i.box}>
      {[0, 1, 2].map((n) => (
        <View key={n} style={i.padRow}>
          <View style={{ width: 2.5, height: 2.5, borderRadius: 2, backgroundColor: color }} />
          <View style={{ width: 11, height: W, borderRadius: 1, backgroundColor: color }} />
        </View>
      ))}
    </View>
  )
}

// Hours: a clock, the toolbar's Hour… icon.
export function HoursIcon({ color }: { color: string }) {
  return <LineIcon icon="hour" color={color} ground="transparent" />
}

// Timeblock: a long block over a short one, the web's BlocksIcon.
export function BlocksIcon({ color }: { color: string }) {
  return (
    <View style={i.box}>
      <View style={{ position: 'absolute', left: 4, top: 3, width: 12, height: 8, borderRadius: 2, borderWidth: W, borderColor: color }} />
      <View style={{ position: 'absolute', left: 4, top: 13, width: 12, height: 4.5, borderRadius: 2, borderWidth: W, borderColor: color }} />
    </View>
  )
}

// The Diary: a pen over the line it writes.
export function DiaryIcon({ color }: { color: string }) {
  return (
    <View style={i.box}>
      <View style={{ position: 'absolute', left: 8, top: 1.5, width: 5, height: 13, borderRadius: 1.5, borderWidth: W, borderColor: color, transform: [{ rotate: '45deg' }] }} />
      <View style={{ position: 'absolute', left: 3, top: 16.5, width: 14, height: W, borderRadius: 1, backgroundColor: color }} />
    </View>
  )
}

// An item's icon, in the nav or on its button in Settings. `big` is the size for the nav's
// big button, where only the + is drawn larger.
export function NavIcon({ item, color, big = false }: { item: NavItem; color: string; big?: boolean }) {
  if (item === 'new') return big ? <PlusIcon color={color} size={18} stroke={2} /> : <PlusIcon color={color} />
  return item === 'sort' ? <SortMark color={color} /> : item === 'pad' ? <PadIcon color={color} /> : item === 'hours' ? <HoursIcon color={color} /> : item === 'blocks' ? <BlocksIcon color={color} /> : item === 'diary' ? <DiaryIcon color={color} /> : <TodayIcon color={color} />
}

// Today: the calendar page with the day marked on it.
export function TodayIcon({ color }: { color: string }) {
  return (
    <View style={i.box}>
      <CalendarIcon color={color} />
      <View style={{ position: 'absolute', left: 8.25, top: 10.5, width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: color }} />
    </View>
  )
}

// Later: a calendar page, rings at the top.
export function CalendarIcon({ color }: { color: string }) {
  return (
    <View style={i.box}>
      <View style={{ position: 'absolute', left: 3, top: 4, width: 14, height: 13, borderRadius: 2, borderWidth: W, borderColor: color }} />
      <View style={{ position: 'absolute', left: 3, top: 8, width: 14, height: W, backgroundColor: color }} />
      <View style={{ position: 'absolute', left: 6.25, top: 2.5, width: W, height: 3.5, borderRadius: 1, backgroundColor: color }} />
      <View style={{ position: 'absolute', left: 12.25, top: 2.5, width: W, height: 3.5, borderRadius: 1, backgroundColor: color }} />
    </View>
  )
}

export function SearchIcon({ color }: { color: string }) {
  return (
    <View style={i.box}>
      <View style={{ position: 'absolute', left: 2, top: 2, width: 12, height: 12, borderRadius: 6, borderWidth: W, borderColor: color }} />
      <View style={{ position: 'absolute', left: 13.5, top: 11, width: W, height: 7, borderRadius: 1, backgroundColor: color, transform: [{ rotate: '-45deg' }] }} />
    </View>
  )
}

// Settings: a gear, the web's gear in the top bar (Kevin, 2026-12-02: in place of the
// hamburger). Four bars crossed at 45° are the eight teeth; a ring filled with the cell's
// ground covers their middles, and a small ring is the hole.
export function GearIcon({ color, ground }: { color: string; ground: string }) {
  return (
    <View style={i.box}>
      {[0, 45, 90, 135].map((deg) => (
        <View key={deg} style={{ position: 'absolute', width: 17, height: 3.5, borderRadius: 1, backgroundColor: color, transform: [{ rotate: `${deg}deg` }] }} />
      ))}
      <View style={{ position: 'absolute', width: 12.5, height: 12.5, borderRadius: 7, borderWidth: W, borderColor: color, backgroundColor: ground }} />
      <View style={{ position: 'absolute', width: 5, height: 5, borderRadius: 3, borderWidth: W, borderColor: color }} />
    </View>
  )
}

// All pads: four tiles, the list every pad is in (the way back from a pad, at its top right).
export function AllPadsIcon({ color }: { color: string }) {
  const tile = { position: 'absolute' as const, width: 6.5, height: 6.5, borderRadius: 1.5, borderWidth: W, borderColor: color }
  return (
    <View style={i.box}>
      <View style={[tile, { left: 2.5, top: 2.5 }]} />
      <View style={[tile, { right: 2.5, top: 2.5 }]} />
      <View style={[tile, { left: 2.5, bottom: 2.5 }]} />
      <View style={[tile, { right: 2.5, bottom: 2.5 }]} />
    </View>
  )
}

// All Items: a page with every line on it (the list's entry over the Archive's). The web's
// AllItemsIcon, drawn with Views.
export function AllItemsIcon({ color }: { color: string }) {
  const line = { position: 'absolute' as const, left: 5.5, right: 5.5, height: W, borderRadius: 1, backgroundColor: color }
  return (
    <View style={i.box}>
      <View style={{ position: 'absolute', left: 2, right: 2, top: 2.5, bottom: 2.5, borderRadius: 2, borderWidth: W, borderColor: color }} />
      <View style={[line, { top: 6.5 }]} />
      <View style={[line, { top: 9.25 }]} />
      <View style={[line, { top: 12 }]} />
    </View>
  )
}

// New item: a plus.
export function PlusIcon({ color, size = 14, stroke = W }: { color: string; size?: number; stroke?: number }) {
  return (
    <View style={i.box}>
      <View style={{ position: 'absolute', width: size, height: stroke, borderRadius: 1, backgroundColor: color }} />
      <View style={{ position: 'absolute', width: stroke, height: size, borderRadius: 1, backgroundColor: color }} />
    </View>
  )
}

// The bottom nav (Kevin, 2026-11-27; five cells since 2026-12-09): Hours, Today, + (a new
// item), Pads and Settings, across the foot of the screen in place of the top bar. Since
// 2026-12-29 that is only the default: which items have a cell, in what order, and which
// one is the big button are the device's own choice (`items` and `big`, state's
// `useNavChoice`; the rest are buttons on Settings). Settings is always last. The open
// screen is a raised cell with a line of the accent over it and full ink, so which one is
// open does not rest on color alone. `at` is null on a screen that has no cell (Deleted, or
// one that is a button on Settings): nothing is lit.
// The app's name, at the left of every screen's first row (Kevin, 2026-11-28): each mode's
// own control sits at the right of the same row. It is Search's button since 2026-12-16
// (Kevin: the Pads' rows and Settings had Search before): the name, then a search icon,
// pressed as one, from every screen that has the name.
export function Brand({ theme, onSearch }: { theme: Theme; onSearch: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Search" accessibilityHint="HissyPad: a line in any pad or in the Archive" onPress={onSearch} hitSlop={{ top: 6, bottom: 6, left: 12, right: 8 }} style={({ pressed }) => [i.brandRow, pressed && { opacity: 0.6 }]}>
      <Text style={[i.brand, { color: theme.inkSoft }]}>HissyPad</Text>
      <View style={i.brandIcon}><SearchIcon color={theme.inkMute} /></View>
    </Pressable>
  )
}

// `menuOn`: the menu's screen is up; its cell is lit and no other is.
export function BottomNav({ items, big, at, onGo, onMenu, menuOn = false, theme }: { items: readonly NavItem[]; big: NavItem | null; at: NavItem | null; onGo: (item: NavItem) => void; onMenu: () => void; menuOn?: boolean; theme: Theme }) {
  const cell = (item: NavItem) => {
    const on = item === at
    // The + opens the new item's card over whichever screen is open: a button, no tab.
    const a11y = item === 'new'
      ? { accessibilityRole: 'button' as const, accessibilityLabel: NAV_NAME.new, accessibilityHint: NAV_SAYS.new }
      : { accessibilityRole: 'tab' as const, accessibilityLabel: `${NAV_NAME[item]}: ${NAV_SAYS[item]}`, accessibilityState: { selected: on } }
    // The big button (Kevin, 2026-12-10, for the +; any one cell since 2026-12-29): a filled
    // circle of the accent, larger than the icons beside it and raised a little over the
    // nav's top line. The whole cell still takes the tap. While its screen is open the
    // circle has a ring of ink and the cell its line, as any open cell has.
    if (item === big) {
      return (
        <Pressable key={item} {...a11y} onPress={() => onGo(item)} style={[i.navCell, { backgroundColor: theme.paper, borderTopColor: on ? theme.accent : 'transparent' }]}>
          {({ pressed }) => (
            <View style={[i.navCreate, { backgroundColor: theme.accent, borderColor: on ? theme.ink : theme.paper, opacity: pressed ? 0.85 : 1 }]}>
              <NavIcon item={item} color={theme.paper} big />
            </View>
          )}
        </Pressable>
      )
    }
    const color = on ? theme.ink : theme.inkMute
    return (
      <Pressable key={item} {...a11y} onPress={() => onGo(item)} style={[i.navCell, { backgroundColor: on ? theme.paperRaised : theme.paper, borderTopColor: on ? theme.accent : 'transparent' }]}>
        <NavIcon item={item} color={color} />
      </Pressable>
    )
  }
  return (
    <View accessibilityRole="tablist" style={[i.nav, { borderTopColor: theme.rule, backgroundColor: theme.paper }]}>
      {items.map(cell)}
      <Pressable accessibilityRole="tab" accessibilityState={{ selected: menuOn }} accessibilityLabel="Settings: the lists and the settings" onPress={onMenu} style={[i.navCell, { backgroundColor: menuOn ? theme.paperRaised : theme.paper, borderTopColor: menuOn ? theme.accent : 'transparent' }]}>
        <GearIcon color={menuOn ? theme.ink : theme.inkMute} ground={menuOn ? theme.paperRaised : theme.paper} />
      </Pressable>
    </View>
  )
}

const i = StyleSheet.create({
  box: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  padRow: { flexDirection: 'row', alignItems: 'center', gap: 2.5, height: 5.5 },
  brand: { fontFamily: serif, fontStyle: 'italic', fontSize: 19 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  brandIcon: { transform: [{ scale: 0.85 }] },
  nav: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  navCell: { flex: 1, height: 48, borderTopWidth: 2, alignItems: 'center', justifyContent: 'center' },
  navCreate: { width: 50, height: 50, borderRadius: 25, borderWidth: 2, alignItems: 'center', justifyContent: 'center', transform: [{ translateY: -7 }], shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
})
