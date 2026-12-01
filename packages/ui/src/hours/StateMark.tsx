import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { serif } from './theme';

// The states a line of the pad has: open, doing, done, cancelled. An hour draws its first line's.
export type MarkState = 'open' | 'doing' | 'done' | 'cancelled';

type Props = {
  state: MarkState;
  color: string;
  // The hour's own mark is a little larger than a line's bullet.
  large?: boolean;
  style?: StyleProp<ViewStyle>;
};

// The pad's bullets: a dot (open), a dot in a ring (doing), a cross (done), a slashed ring
// (cancelled). Four shapes, so the state never rests on a color.
export function StateMark({ state, color, large = false, style }: Props) {
  const box = large ? 18 : 16;
  const dot = large ? 8 : 6;
  return (
    <View style={[styles.box, { width: box, height: box }, style]}>
      {state === 'done' ? (
        <Text style={[styles.cross, { color, fontSize: large ? 22 : 19, lineHeight: box }]}>×</Text>
      ) : state === 'cancelled' ? (
        <CancelledMark color={color} size={box - 4} />
      ) : (
        <View style={[styles.ring, { width: box, height: box, borderRadius: box / 2 }, state === 'doing' && { borderColor: color }]}>
          <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }} />
        </View>
      )}
    </View>
  );
}

// Cancelled: a ring with a slash through it, drawn so it does not depend on a font. The
// phone's pad row draws it too.
export function CancelledMark({ color, size }: { color: string; size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1.5, borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 1.1, height: 1.5, backgroundColor: color, transform: [{ rotate: '-45deg' }] }} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  ring: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent' },
  cross: { fontFamily: serif, textAlign: 'center' },
});
