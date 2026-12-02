import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import type { Category, CategoryPatch, ColorKey } from '@hissypad/core/hours';

import { CategoryBadge } from './CategoryBadge';
import { NewCategory, RowEditor, type RowProps } from './CategoriesScreen';
import { MoveButtons } from './MoveButtons';
import { Tap } from './Tap';
import { LINE, ROW, SchemeContext, serif, SIZE, SMALL, useTheme } from './theme';

type Props = {
  // The active categories, in order.
  categories: Category[];
  // The category the lines share now, or null.
  value: string | null;
  // How many lines are being given one, for the heading.
  count?: number;
  // The heading, where what is given a category is not lines (an hour's summary).
  title?: string;
  // Whether any of the lines has a category, when they do not all share one (`value` is
  // null then): "No category" is offered while one does. Left out, it follows `value`.
  hasAny?: boolean;
  // A category was picked, or "No category" (null).
  onPick(category: string | null): void;
  onCancel(): void;
  // A category was made here, in place (name, icon, color): the host saves it and gives it
  // to the lines. Without it the picker offers no "New category".
  onCreate?(label: string, icon: string, color: ColorKey): void;
  // Every category, archived ones included, so an edit cannot repeat a name or an icon.
  // Left out, the active ones.
  all?: Category[];
  // A category was edited (name, icon, color, archived) or moved up or down. With both,
  // each row has an Edit button and arrows beside its choice.
  onUpdate?(id: string, patch: CategoryPatch): void;
  onMove?(id: string, by: -1 | 1): void;
  // A category was dragged to this place among the active ones. With it (and the edit
  // handlers), each row has a grip at its left.
  onPlace?(id: string, index: number): void;
  scheme?: 'light' | 'dark' | null;
};

// Gives lines of the pad one of Hours' categories: tap one. The pad then draws its icon
// before the line's text. Each choice shows its icon, its name and its color, so none of
// them rests on the color alone. "New category" makes one without leaving the picker. With
// the edit handlers, each row also has its own Edit (the Categories screen's editor, in
// place) and arrows to reorder, beside the choice, so editing is never a pick.
export function CategoryPicker({ scheme = null, ...props }: Props) {
  return (
    <SchemeContext.Provider value={scheme}>
      <Picker {...props} />
    </SchemeContext.Provider>
  );
}

// Space between rows: `styles.list`'s gap, which a dragged row's neighbors move by too.
const GAP = 6;

type Drag = { id: string; from: number; start: number; dy: number };

// Where a dragged row lands: the number of other rows whose middle is above its own.
export function dropIndex(heights: { y: number; h: number }[], from: number, dy: number): number {
  const me = heights[from];
  if (!me) return from;
  const middle = me.y + me.h / 2 + dy;
  return heights.filter((r, i) => i !== from && r.y + r.h / 2 < middle).length;
}

function Picker({ categories, value, hasAny, count = 1, title, onPick, onCancel, onCreate, all, onUpdate, onMove, onPlace }: Omit<Props, 'scheme'>) {
  const theme = useTheme();
  const noneOff = !(hasAny ?? value !== null);
  const [making, setMaking] = useState(false);
  const canEdit = !!onUpdate && !!onMove;
  // The category whose editor is open, if any.
  const [open, setOpen] = useState<string | null>(null);
  const canDrag = canEdit && !!onPlace && categories.length > 1;
  const [drag, setDrag] = useState<Drag | null>(null);
  // The order a drop asked for, shown until the list that comes back has it.
  const [dropped, setDropped] = useState<string[] | null>(null);
  const order = categories.map((c) => `${c.id}:${c.position}`).join(',');
  useEffect(() => setDropped(null), [order]);
  const frames = useRef<Record<string, { y: number; h: number }>>({});
  const shown = dropped
    ? dropped.flatMap((id) => categories.filter((c) => c.id === id))
    : categories;
  const heights = shown.map((c) => frames.current[c.id] ?? { y: 0, h: 0 });
  const to = drag ? dropIndex(heights, drag.from, drag.dy) : -1;
  // How far a row is drawn from where it sits while another is dragged past it.
  const shift = (index: number): number => {
    if (!drag) return 0;
    if (index === drag.from) return drag.dy;
    const by = (heights[drag.from]?.h ?? 0) + GAP;
    if (drag.from < to && index > drag.from && index <= to) return -by;
    if (drag.from > to && index >= to && index < drag.from) return by;
    return 0;
  };
  const grab = (id: string, from: number, e: GestureResponderEvent) => {
    setOpen(null);
    setDrag({ id, from, start: e.nativeEvent.pageY, dy: 0 });
  };
  const follow = (e: GestureResponderEvent) => setDrag((d) => (d ? { ...d, dy: e.nativeEvent.pageY - d.start } : d));
  const drop = () => {
    if (drag && to !== drag.from) {
      const ids = shown.map((c) => c.id);
      ids.splice(to, 0, ...ids.splice(drag.from, 1));
      setDropped(ids);
      onPlace!(drag.id, to);
    }
    setDrag(null);
  };
  if (making && onCreate) {
    return (
      <View style={[styles.sheet, { backgroundColor: theme.paper }]}>
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <NewCategory list={categories} onCancel={() => setMaking(false)} onAdd={onCreate} />
        </ScrollView>
      </View>
    );
  }
  return (
    <View style={[styles.sheet, { backgroundColor: theme.paper }]}>
      <Text role="heading" aria-level={2} style={[styles.title, { color: theme.ink }]}>
        {title ?? (count === 1 ? 'Which category is this line?' : `Which category are these ${count} lines?`)}
      </Text>
      {categories.length === 0 ? (
        <Text style={[styles.small, { color: theme.inkSoft }]}>
          {onCreate ? 'No categories yet. Make one here.' : "No categories yet. Add them under the menu's Categories."}
        </Text>
      ) : (
        <ScrollView style={styles.scroll} scrollEnabled={!drag} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <View role="radiogroup" aria-label="Category" style={styles.list}>
            {shown.map((c, index) => {
              const on = c.id === value;
              const editing = canEdit && open === c.id;
              const rowProps: RowProps = {
                category: c,
                list: all ?? categories,
                open: editing,
                first: index === 0,
                last: index === shown.length - 1,
                onOpen: () => setOpen(c.id),
                onClose: () => setOpen(null),
                onUpdate: (patch) => onUpdate!(c.id, patch),
                onMove: (by) => onMove!(c.id, by),
              };
              return (
                <View
                  key={c.id}
                  onLayout={(e: LayoutChangeEvent) => {
                    const { y, height } = e.nativeEvent.layout;
                    frames.current[c.id] = { y, h: height };
                  }}
                  style={[
                    editing && [styles.editing, { borderColor: theme.line, backgroundColor: theme.paperRaised }],
                    drag && { transform: [{ translateY: shift(index) }] },
                    drag?.id === c.id && [styles.lifted, { backgroundColor: theme.paper }],
                  ]}>
                  <View style={styles.line}>
                    {canDrag && (
                      // Its own handle, so a drag never picks a category or scrolls the list.
                      // The arrows do the same for a keyboard or a screen reader.
                      <View
                        aria-hidden
                        accessible={false}
                        onStartShouldSetResponder={() => true}
                        onResponderTerminationRequest={() => false}
                        onResponderGrant={(e) => grab(c.id, index, e)}
                        onResponderMove={follow}
                        onResponderRelease={drop}
                        onResponderTerminate={() => setDrag(null)}
                        style={[styles.grip, webGrab]}>
                        <Text style={[styles.gripGlyph, { color: theme.inkSoft }]}>{'\u2807'}</Text>
                      </View>
                    )}
                    <Tap
                      role="radio"
                      aria-checked={on}
                      aria-label={c.label}
                      // The one the lines are in already takes them out of it (Kevin, 2026-11-27),
                      // as No category does: a second tap undoes the first.
                      onPress={() => onPick(on ? null : c.id)}
                      style={[styles.choice, styles.label, { borderColor: on ? theme.ink : theme.line }, on && { backgroundColor: theme.paperRaised }]}
                      activeStyle={{ borderColor: theme.ink, backgroundColor: theme.paperRaised }}>
                      <CategoryBadge category={c} size={26} />
                      <Text numberOfLines={1} style={[styles.body, styles.label, { color: theme.ink }, on && { fontWeight: '700' }]}>
                        {c.label}
                      </Text>
                      {on && <Text style={[styles.body, { color: theme.ink }]}>✓</Text>}
                    </Tap>
                    {canEdit && (
                      <>
                        <Tap
                          aria-label={`Edit ${c.label}`}
                          aria-expanded={editing}
                          onPress={() => setOpen(editing ? null : c.id)}
                          style={[styles.edit, editing && { borderColor: theme.ink }]}
                          activeStyle={{ backgroundColor: theme.paperRaised }}>
                          <Text aria-hidden style={[styles.pencil, { color: theme.ink }]}>{'\u270E\uFE0E'}</Text>
                        </Tap>
                        <MoveButtons compact name={c.label} first={rowProps.first} last={rowProps.last} onMove={rowProps.onMove} />
                      </>
                    )}
                  </View>
                  {editing && <RowEditor {...rowProps} />}
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
      {onCreate && (
        <Tap
          onPress={() => setMaking(true)}
          style={[styles.choice, styles.newChoice, { borderColor: theme.line }]}
          activeStyle={{ borderColor: theme.ink, backgroundColor: theme.paperRaised }}>
          <Text style={[styles.icon, { color: theme.ink }]}>+</Text>
          <Text style={[styles.body, styles.label, { color: theme.ink }]}>New category</Text>
        </Tap>
      )}
      <View style={styles.actions}>
        <Tap
          disabled={noneOff}
          onPress={() => onPick(null)}
          style={[styles.action, { borderColor: theme.line }]}
          activeStyle={{ borderColor: theme.ink, backgroundColor: theme.paperRaised }}>
          <Text style={[styles.body, { color: noneOff ? theme.inkQuiet : theme.ink }]}>No category</Text>
        </Tap>
        <Tap onPress={onCancel} style={[styles.action, { borderColor: theme.ink }]} activeStyle={{ backgroundColor: theme.paperRaised }}>
          <Text style={[styles.body, { color: theme.ink }]}>Cancel</Text>
        </Tap>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { padding: 20, gap: 12, width: '100%', maxHeight: '100%' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  grip: { width: 22, minHeight: ROW, alignItems: 'center', justifyContent: 'center' },
  gripGlyph: { fontSize: 22, lineHeight: 26 },
  lifted: { zIndex: 1, borderRadius: 4, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  pencil: { fontSize: SIZE, lineHeight: 24 },
  edit: { width: 36, minHeight: ROW, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent', borderRadius: 4 },
  editing: { borderWidth: 1, borderRadius: 4, padding: 4 },
  title: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE, fontWeight: '700' },
  body: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE },
  small: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  list: { gap: 6 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: ROW, paddingHorizontal: 12, borderWidth: 1, borderRadius: 4 },
  icon: { fontSize: SIZE, lineHeight: LINE, width: 26, textAlign: 'center' },
  label: { flex: 1 },
  newChoice: { borderStyle: 'dashed' },
  actions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  action: { minHeight: ROW, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 4 },
});

// The web's grab cursor, and no text selected by a mouse drag; nothing on a phone.
const webGrab = (Platform.OS === 'web' ? { cursor: 'grab', userSelect: 'none', touchAction: 'none' } : {}) as ViewStyle;
