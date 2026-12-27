// The line toolbar's icons, drawn with plain Views like the top bar's (no icon font, no
// SVG module, so they ship in an update). The same set as the web's SVGs in
// apps/web/src/app/icons.tsx, on the same 20-point box: change both together.
import { StyleSheet, View, type ViewStyle } from 'react-native'
import type { LineIcon as LineIconId } from '@hissypad/state'

const W = 1.5 // stroke

// A straight stroke from its left end, `len` long, turned `deg` about its middle.
function Stroke({ x, y, len, deg = 0, color }: { x: number; y: number; len: number; deg?: number; color: string }) {
  return <View style={{ position: 'absolute', left: x, top: y - W / 2, width: len, height: W, borderRadius: 1, backgroundColor: color, transform: [{ rotate: `${deg}deg` }] }} />
}
const H = ({ x, y, len, color }: { x: number; y: number; len: number; color: string }) => <Stroke x={x} y={y} len={len} color={color} />
const V = ({ x, y, len, color }: { x: number; y: number; len: number; color: string }) => (
  <View style={{ position: 'absolute', left: x - W / 2, top: y, width: W, height: len, borderRadius: 1, backgroundColor: color }} />
)
// A chevron whose point is at (x, y), opening away from `dir`. The square turned 45° puts
// one corner on each side; the two borders that meet at the corner facing `dir` draw it.
function Chevron({ x, y, dir, size = 5.5, color }: { x: number; y: number; dir: 'up' | 'down' | 'left' | 'right'; size?: number; color: string }) {
  const near = size * 0.21, far = size * 1.21, mid = size / 2
  const at: Record<typeof dir, ViewStyle> = {
    up: { left: x - mid, top: y + near, borderTopWidth: W, borderLeftWidth: W },
    down: { left: x - mid, top: y - far, borderBottomWidth: W, borderRightWidth: W },
    left: { left: x + near, top: y - mid, borderBottomWidth: W, borderLeftWidth: W },
    right: { left: x - far, top: y - mid, borderTopWidth: W, borderRightWidth: W },
  }
  const box: ViewStyle = { position: 'absolute', width: size, height: size, borderColor: color, transform: [{ rotate: '45deg' }], ...at[dir] }
  return <View style={box} />
}

function Clipboard({ color }: { color: string }) {
  return (
    <>
      <View style={{ position: 'absolute', left: 4.5, top: 4, width: 11, height: 13, borderRadius: 1.5, borderWidth: W, borderColor: color }} />
      <View style={{ position: 'absolute', left: 7.5, top: 2.5, width: 5, height: 3, borderRadius: 0.5, backgroundColor: color }} />
      <H x={7.5} y={10} len={5} color={color} />
      <H x={7.5} y={13.5} len={5} color={color} />
    </>
  )
}

export function LineIcon({ icon, color, ground }: { icon: LineIconId; color: string; ground: string }) {
  let body: React.ReactNode
  switch (icon) {
    // A new line (the plus and its stroke) over, or under, the two that are there.
    case 'addAbove':
      body = <><V x={5} y={3} len={5} color={color} /><H x={2.5} y={5.5} len={5} color={color} /><H x={10.5} y={5.5} len={7} color={color} /><H x={3} y={11} len={14} color={color} /><H x={3} y={15.5} len={14} color={color} /></>
      break
    case 'addBelow':
      body = <><H x={3} y={4.5} len={14} color={color} /><H x={3} y={9} len={14} color={color} /><V x={5} y={12} len={5} color={color} /><H x={2.5} y={14.5} len={5} color={color} /><H x={10.5} y={14.5} len={7} color={color} /></>
      break
    // The same plus and stroke, set in under the line: a new sub item.
    case 'addChild':
      body = <><H x={3} y={5} len={14} color={color} /><V x={9} y={9} len={5} color={color} /><H x={6.5} y={11.5} len={5} color={color} /><H x={13.5} y={11.5} len={3.5} color={color} /></>
      break
    // Plain arrows, drawn like Move to top's: left and right (outdent, indent), down and up.
    case 'dedent':
      body = <><H x={4.5} y={10} len={11.5} color={color} /><Chevron x={4} y={10} dir="left" size={6} color={color} /></>
      break
    case 'indent':
      body = <><H x={4} y={10} len={11.5} color={color} /><Chevron x={16} y={10} dir="right" size={6} color={color} /></>
      break
    case 'down':
      body = <><V x={10} y={4} len={11.5} color={color} /><Chevron x={10} y={16} dir="down" size={6} color={color} /></>
      break
    case 'up':
      body = <><V x={10} y={4.5} len={11.5} color={color} /><Chevron x={10} y={4} dir="up" size={6} color={color} /></>
      break
    // An arrow up to a bar.
    case 'top':
      body = <><H x={4} y={3.5} len={12} color={color} /><V x={10} y={7.5} len={9.5} color={color} /><Chevron x={10} y={7} dir="up" size={6} color={color} /></>
      break
    // An arrow down to a bar.
    case 'bottom':
      body = <><H x={4} y={16.5} len={12} color={color} /><V x={10} y={3} len={9.5} color={color} /><Chevron x={10} y={13} dir="down" size={6} color={color} /></>
      break
    // Two chevrons closing on each other; the same two opening.
    case 'fold':
      body = <><Chevron x={10} y={8} dir="down" color={color} /><Chevron x={10} y={12} dir="up" color={color} /></>
      break
    case 'unfold':
      body = <><Chevron x={10} y={3.5} dir="up" color={color} /><Chevron x={10} y={16.5} dir="down" color={color} /></>
      break
    // A sheet over its copy. `ground` hides the corner of the one behind.
    // A row and its copy under it, the copy with a plus.
    case 'duplicate':
      body = (
        <>
          <View style={{ position: 'absolute', left: 3, top: 3, width: 14, height: 5.5, borderRadius: 1, borderWidth: W, borderColor: color }} />
          <View style={{ position: 'absolute', left: 3, top: 11, width: 14, height: 5.5, borderRadius: 1, borderWidth: W, borderColor: color }} />
          <V x={10} y={12} len={3.5} color={color} />
          <H x={8.25} y={13.75} len={3.5} color={color} />
        </>
      )
      break
    case 'copy':
      body = (
        <>
          <View style={{ position: 'absolute', left: 6.5, top: 3, width: 10.5, height: 10.5, borderRadius: 1.5, borderWidth: W, borderColor: color }} />
          <View style={{ position: 'absolute', left: 3, top: 6.5, width: 10.5, height: 10.5, borderRadius: 1.5, borderWidth: W, borderColor: color, backgroundColor: ground }} />
        </>
      )
      break
    case 'cut':
      body = (
        <>
          <Stroke x={4.3} y={8} len={11.4} deg={-52.5} color={color} />
          <Stroke x={4.3} y={8} len={11.4} deg={52.5} color={color} />
          <View style={{ position: 'absolute', left: 3.5, top: 12, width: 5, height: 5, borderRadius: 2.5, borderWidth: W, borderColor: color, backgroundColor: ground }} />
          <View style={{ position: 'absolute', left: 11.5, top: 12, width: 5, height: 5, borderRadius: 2.5, borderWidth: W, borderColor: color, backgroundColor: ground }} />
        </>
      )
      break
    // A clipboard with two lines on it.
    case 'paste':
      body = <Clipboard color={color} />
      break
    // An arrow up out of a box: send it out (Share).
    case 'share':
      body = (
        <>
          <View style={{ position: 'absolute', left: 3.5, top: 9.5, width: 13, height: 8, borderBottomLeftRadius: 1.5, borderBottomRightRadius: 1.5, borderWidth: W, borderTopWidth: 0, borderColor: color }} />
          <H x={3.5} y={9.5} len={3} color={color} />
          <H x={13.5} y={9.5} len={3} color={color} />
          <V x={10} y={3.5} len={9} color={color} />
          <Chevron x={10} y={3} dir="up" size={5} color={color} />
        </>
      )
      break
    // An arrow into a tray: the Inbox.
    case 'move':
      body = (
        <>
          <View style={{ position: 'absolute', left: 3, top: 11, width: 14, height: 6, borderBottomLeftRadius: 1.5, borderBottomRightRadius: 1.5, borderWidth: W, borderTopWidth: 0, borderColor: color }} />
          <V x={10} y={3} len={9} color={color} />
          <Chevron x={10} y={12.6} dir="down" size={6} color={color} />
        </>
      )
      break
    // A tag with its hole, point up and to the left: Move to… a pad, which is the line's
    // category. Drawn pointing left, then turned.
    case 'tag':
      body = (
        <View style={{ position: 'absolute', left: 0, top: 0, width: 20, height: 20, transform: [{ rotate: '45deg' }] }}>
          <View style={{ position: 'absolute', left: 5.5, top: 4.75, width: 11.75, height: 10.5, borderWidth: W, borderLeftWidth: 0, borderTopRightRadius: 1.5, borderBottomRightRadius: 1.5, borderColor: color }} />
          <Stroke x={0.07} y={7.75} len={6.36} deg={-45} color={color} />
          <Stroke x={0.07} y={12.25} len={6.36} deg={45} color={color} />
          <View style={{ position: 'absolute', left: 3.95, top: 7.95, width: 4.1, height: 4.1, borderRadius: 2.05, borderWidth: W, borderColor: color }} />
        </View>
      )
      break
    // A box with a lid: put it away (the Archive).
    case 'archive':
      body = (
        <>
          <View style={{ position: 'absolute', left: 3, top: 4.5, width: 14, height: 3, borderWidth: W, borderRadius: 1, borderColor: color }} />
          <View style={{ position: 'absolute', left: 4.5, top: 7.5, width: 11, height: 9, borderWidth: W, borderTopWidth: 0, borderBottomLeftRadius: 1.5, borderBottomRightRadius: 1.5, borderColor: color }} />
          <H x={8} y={10.5} len={4} color={color} />
        </>
      )
      break
    // A clock: put it in an hour. Also the Hours mode.
    case 'hour':
      body = (
        <>
          <View style={{ position: 'absolute', left: 1.5, top: 1.5, width: 17, height: 17, borderRadius: 8.5, borderWidth: W, borderColor: color }} />
          <V x={10} y={5} len={5.75} color={color} />
          <Stroke x={9.7} y={11} len={3.6} deg={33.7} color={color} />
        </>
      )
      break
    // A boomerang: one thick bend, thrown to the right. Out until a later day.
    case 'boomerang':
      body = (
        <View style={{ position: 'absolute', left: 3.5, top: 5.5, width: 12, height: 12, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 8, borderTopLeftRadius: 2, borderBottomRightRadius: 2, borderColor: color, transform: [{ rotate: '-21deg' }] }} />
      )
      break
    // The four corners of a frame, pulled out: the lines alone on the screen (Focus). And pulled in: leave it.
    case 'focus':
      body = <><V x={3.5} y={3.5} len={4} color={color} /><H x={3.5} y={3.5} len={4} color={color} /><H x={12.5} y={3.5} len={4} color={color} /><V x={16.5} y={3.5} len={4} color={color} /><V x={16.5} y={12.5} len={4} color={color} /><H x={12.5} y={16.5} len={4} color={color} /><H x={3.5} y={16.5} len={4} color={color} /><V x={3.5} y={12.5} len={4} color={color} /></>
      break
    case 'unfocus':
      body = <><V x={7.5} y={3.5} len={4} color={color} /><H x={3.5} y={7.5} len={4} color={color} /><H x={12.5} y={7.5} len={4} color={color} /><V x={12.5} y={3.5} len={4} color={color} /><V x={12.5} y={12.5} len={4} color={color} /><H x={12.5} y={12.5} len={4} color={color} /><H x={3.5} y={12.5} len={4} color={color} /><V x={7.5} y={12.5} len={4} color={color} /></>
      break
    case 'more':
      body = <>{[4.5, 10, 15.5].map((x) => <View key={x} style={{ position: 'absolute', left: x - 1.4, top: 8.6, width: 2.8, height: 2.8, borderRadius: 1.4, backgroundColor: color }} />)}</>
      break
  }
  return <View style={s.box}>{body}</View>
}

// A cross: crossed out, done. Sort's up; the web's CrossIcon.
export function CrossIcon({ color }: { color: string }) {
  const len = 14.14
  return (
    <View style={s.box}>
      <Stroke x={10 - len / 2} y={10} len={len} deg={45} color={color} />
      <Stroke x={10 - len / 2} y={10} len={len} deg={-45} color={color} />
    </View>
  )
}

const s = StyleSheet.create({ box: { width: 20, height: 20 } })
