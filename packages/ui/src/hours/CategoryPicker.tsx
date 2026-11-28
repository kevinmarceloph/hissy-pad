import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Category, CategoryPatch, ColorKey } from '@hissypad/core/hours';

import { CategoryBadge } from './CategoryBadge';
import { CategoryRow, NewCategory } from './CategoriesScreen';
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
  // A category was edited (name, icon, color, archived) or moved up or down, from the
  // picker's edit mode. With both, the heading has a gear that turns it on.
  onUpdate?(id: string, patch: CategoryPatch): void;
  onMove?(id: string, by: -1 | 1): void;
  scheme?: 'light' | 'dark' | null;
};

// Gives lines of the pad one of Hours' categories: tap one. The pad then draws its icon
// before the line's text. Each choice shows its icon, its name and its color, so none of
// them rests on the color alone. "New category" makes one without leaving the picker, and
// the gear turns the list into the Categories screen's rows (arrows to reorder, a tap to
// edit) until it is pressed again.
export function CategoryPicker({ scheme = null, ...props }: Props) {
  return (
    <SchemeContext.Provider value={scheme}>
      <Picker {...props} />
    </SchemeContext.Provider>
  );
}

function Picker({ categories, value, hasAny, count = 1, title, onPick, onCancel, onCreate, all, onUpdate, onMove }: Omit<Props, 'scheme'>) {
  const theme = useTheme();
  const noneOff = !(hasAny ?? value !== null);
  const [making, setMaking] = useState(false);
  const canEdit = !!onUpdate && !!onMove;
  const [editMode, setEditMode] = useState(false);
  // The category whose editor is open in edit mode, if any.
  const [open, setOpen] = useState<string | null>(null);
  const editing = canEdit && editMode && categories.length > 0;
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
      <View style={styles.head}>
        <Text role="heading" aria-level={2} style={[styles.title, styles.label, { color: theme.ink }]}>
          {editing ? 'Edit categories' : (title ?? (count === 1 ? 'Which category is this line?' : `Which category are these ${count} lines?`))}
        </Text>
        {canEdit && categories.length > 0 && (
          <Tap
            role="button"
            aria-label={editing ? 'Done editing categories' : 'Edit categories'}
            aria-pressed={editing}
            onPress={() => {
              setEditMode(!editing);
              setOpen(null);
            }}
            style={[styles.gear, editing && { borderColor: theme.ink, backgroundColor: theme.paperRaised }]}
            activeStyle={{ backgroundColor: theme.paperRaised }}>
            <Text aria-hidden style={[styles.gearGlyph, { color: theme.ink }]}>{'\u2699\uFE0E'}</Text>
          </Tap>
        )}
      </View>
      {editing && (
        <Text style={[styles.small, { color: theme.inkSoft }]}>
          Arrows reorder. Tap one to rename, recolor or archive it. The gear goes back to picking.
        </Text>
      )}
      {editing ? (
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          {categories.map((c, index) => (
            <CategoryRow
              key={c.id}
              category={c}
              list={all ?? categories}
              open={open === c.id}
              first={index === 0}
              last={index === categories.length - 1}
              onOpen={() => setOpen(c.id)}
              onClose={() => setOpen(null)}
              onUpdate={(patch) => onUpdate!(c.id, patch)}
              onMove={(by) => onMove!(c.id, by)}
            />
          ))}
        </ScrollView>
      ) : categories.length === 0 ? (
        <Text style={[styles.small, { color: theme.inkSoft }]}>
          {onCreate ? 'No categories yet. Make one here.' : "No categories yet. Add them under the menu's Categories."}
        </Text>
      ) : (
        <ScrollView style={styles.scroll}>
          <View role="radiogroup" aria-label="Category" style={styles.list}>
            {categories.map((c) => {
              const on = c.id === value;
              return (
                <Tap
                  key={c.id}
                  role="radio"
                  aria-checked={on}
                  aria-label={c.label}
                  // The one the lines are in already takes them out of it (Kevin, 2026-11-27),
                  // as No category does: a second tap undoes the first.
                  onPress={() => onPick(on ? null : c.id)}
                  style={[styles.choice, { borderColor: on ? theme.ink : theme.line }, on && { backgroundColor: theme.paperRaised }]}
                  activeStyle={{ borderColor: theme.ink, backgroundColor: theme.paperRaised }}>
                  <CategoryBadge category={c} size={26} />
                  <Text numberOfLines={1} style={[styles.body, styles.label, { color: theme.ink }, on && { fontWeight: '700' }]}>
                    {c.label}
                  </Text>
                  {on && <Text style={[styles.body, { color: theme.ink }]}>✓</Text>}
                </Tap>
              );
            })}
          </View>
        </ScrollView>
      )}
      {onCreate && !editing && (
        <Tap
          onPress={() => setMaking(true)}
          style={[styles.choice, styles.newChoice, { borderColor: theme.line }]}
          activeStyle={{ borderColor: theme.ink, backgroundColor: theme.paperRaised }}>
          <Text style={[styles.icon, { color: theme.ink }]}>+</Text>
          <Text style={[styles.body, styles.label, { color: theme.ink }]}>New category</Text>
        </Tap>
      )}
      {!editing && <View style={styles.actions}>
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
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { padding: 20, gap: 12, width: '100%', maxHeight: '100%' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  gear: { minWidth: ROW, minHeight: ROW, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent', borderRadius: 4 },
  gearGlyph: { fontSize: 22, lineHeight: 26 },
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
