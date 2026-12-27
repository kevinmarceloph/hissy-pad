// Pad Types (Kevin, 2026-12-27): a pad is a Project, a List or a Habit, and the list of pads
// is grouped by type, in that order. The type is a word on the pad's row (`padType`), null
// for a Project: every pad from before is one, with nothing written. The Inbox has no type.
//
// The row keeps whatever word it was given, so a type a later build adds is not lost by this
// one writing the row back; read it through padTypeOf, which takes a word it does not know
// as a Project.
import type { NodeRow } from './types'

export const PAD_TYPES = ['project', 'list', 'habit'] as const
export type PadType = (typeof PAD_TYPES)[number]

// A group's heading in the list of pads, and the word for one pad of the type.
export const PAD_TYPE_TITLE: Record<PadType, string> = { project: 'Projects', list: 'Lists', habit: 'Habits' }
export const PAD_TYPE_NAME: Record<PadType, string> = { project: 'Project', list: 'List', habit: 'Habit' }

export function isPadType(word: unknown): word is PadType {
  return (PAD_TYPES as readonly unknown[]).includes(word)
}

export function padTypeOf(r: Pick<NodeRow, 'padType'> | undefined): PadType {
  return isPadType(r?.padType) ? r!.padType : 'project'
}

// The pads in the order of their types, each type's in the order they had.
export function byPadType<T>(pads: readonly T[], typeOf: (pad: T) => PadType): T[] {
  return PAD_TYPES.flatMap((t) => pads.filter((p) => typeOf(p) === t))
}

// The same as groups, a type with no pad left out.
export function padTypeGroups<T>(pads: readonly T[], typeOf: (pad: T) => PadType): { type: PadType; title: string; pads: T[] }[] {
  return PAD_TYPES.map((type) => ({ type, title: PAD_TYPE_TITLE[type], pads: pads.filter((p) => typeOf(p) === type) })).filter((g) => g.pads.length > 0)
}
