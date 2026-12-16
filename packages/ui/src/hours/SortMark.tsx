// Sort's icon (Kevin, 2026-12-16: "up-down-left-right move icon"; an arrow into a tray, the
// same as Move to…, before): four arrows out of one point, the four ways a card can go.
// Drawn with Views, on the 20-point box of the phone's other icons; the web's own buttons
// draw the same as an SVG (SortIcon in apps/web/src/app/icons.tsx): change both together.
import { View, type ViewStyle } from 'react-native';

const W = 1.5; // stroke
const HEAD = 4.5; // an arrowhead's square, turned 45°

export function SortMark({ color, size = 20 }: { color: string; size?: number }) {
  const near = HEAD * 0.21, far = HEAD * 1.21, mid = HEAD / 2;
  // Each head's point is on the box's edge at 3 or 17; the two borders that face it draw it.
  const heads: ViewStyle[] = [
    { left: 10 - mid, top: 3 + near, borderTopWidth: W, borderLeftWidth: W },
    { left: 10 - mid, top: 17 - far, borderBottomWidth: W, borderRightWidth: W },
    { left: 3 + near, top: 10 - mid, borderBottomWidth: W, borderLeftWidth: W },
    { left: 17 - far, top: 10 - mid, borderTopWidth: W, borderRightWidth: W },
  ];
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 20, height: 20, transform: [{ scale: size / 20 }] }}>
        <View style={{ position: 'absolute', left: 10 - W / 2, top: 3.5, width: W, height: 13, borderRadius: 1, backgroundColor: color }} />
        <View style={{ position: 'absolute', left: 3.5, top: 10 - W / 2, width: 13, height: W, borderRadius: 1, backgroundColor: color }} />
        {heads.map((at, n) => (
          <View key={n} style={{ position: 'absolute', width: HEAD, height: HEAD, borderColor: color, transform: [{ rotate: '45deg' }], ...at }} />
        ))}
      </View>
    </View>
  );
}
