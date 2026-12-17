// Sort's icon (Kevin, 2026-12-18: a card with an arrow at each side, the two ways it is
// swiped; a stack of cards for an hour, four arrows out of one point for a day, and an arrow
// into a tray, the same as Move to…, before that). Drawn with Views, on the 20-point box of
// the phone's other icons; the web's own buttons draw the same as an SVG (SortIcon in
// apps/web/src/app/icons.tsx): change both together.
import { View, type ViewStyle } from 'react-native';

const W = 1.5; // stroke
const HEAD = 2.83; // an arrowhead's square, turned 45°: its point is 2 from its ends

export function SortMark({ color, size = 20 }: { color: string; size?: number }) {
  const mid = HEAD / 2, near = HEAD * 0.21, far = HEAD * 1.21;
  // Each head's point is at 2 or 18 on the middle line; the two borders that face it draw it.
  const heads: ViewStyle[] = [
    { left: 2 + near, top: 10 - mid, borderBottomWidth: W, borderLeftWidth: W },
    { left: 18 - far, top: 10 - mid, borderTopWidth: W, borderRightWidth: W },
  ];
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 20, height: 20, transform: [{ scale: size / 20 }] }}>
        <View style={{ position: 'absolute', left: 6.5 - W / 2, top: 4 - W / 2, width: 7 + W, height: 12 + W, borderRadius: 2.25, borderWidth: W, borderColor: color }} />
        {heads.map((at, n) => (
          <View key={n} style={{ position: 'absolute', width: HEAD, height: HEAD, borderColor: color, transform: [{ rotate: '45deg' }], ...at }} />
        ))}
      </View>
    </View>
  );
}
