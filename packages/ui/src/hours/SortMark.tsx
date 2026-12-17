// Sort's icon (Kevin, 2026-12-17: a stack of cards, the one on top to be dealt; four arrows
// out of one point for a day, and an arrow into a tray, the same as Move to…, before that).
// Drawn with Views, on the 20-point box of the phone's other icons; the web's own buttons
// draw the same as an SVG (SortIcon in apps/web/src/app/icons.tsx): change both together.
import { View } from 'react-native';

const W = 1.5; // stroke

export function SortMark({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 20, height: 20, transform: [{ scale: size / 20 }] }}>
        {/* The card behind: its top and its right side, up and to the right of the one in front. */}
        <View style={{ position: 'absolute', left: 6, top: 5 - W / 2, width: 11 + W / 2, height: 9 + W / 2, borderTopWidth: W, borderRightWidth: W, borderTopRightRadius: 2.25, borderColor: color }} />
        {/* The card in front. */}
        <View style={{ position: 'absolute', left: 3 - W / 2, top: 7.5 - W / 2, width: 11 + W, height: 9.5 + W, borderRadius: 2.25, borderWidth: W, borderColor: color }} />
      </View>
    </View>
  );
}
