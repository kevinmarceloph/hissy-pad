// A picture for the chat (app/Chat.tsx): a file the person picked, pasted or dropped, made
// small enough to send. Claude reads a picture at about 1568px on its long side, so a larger
// one is drawn down to that first: a phone's screenshot goes from megabytes to a few hundred
// kilobytes and reads the same.
import { CHAT_MAX_PICTURE, CHAT_PICTURE_TYPES, type ChatPicture, type ChatPictureType } from '@hissypad/state'

const LONG_SIDE = 1568
const AS_IT_IS = 1_500_000 // bytes: a file under this that already fits is sent untouched

export interface Prepared { picture: ChatPicture; shown: string }

const dataUrl = (blob: Blob): Promise<string> => new Promise((done, fail) => {
  const reader = new FileReader()
  reader.onload = () => done(String(reader.result))
  reader.onerror = () => fail(reader.error)
  reader.readAsDataURL(blob)
})

const split = (url: string): ChatPicture | null => {
  const m = /^data:([^;,]+);base64,(.+)$/.exec(url)
  const type = CHAT_PICTURE_TYPES.find((t) => t === m?.[1])
  return m && type && m[2]!.length <= CHAT_MAX_PICTURE ? { type, data: m[2]! } : null
}

// Null when the file is no picture this can read.
export async function preparePicture(file: Blob): Promise<Prepared | null> {
  if (!file.type.startsWith('image/')) return null
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height))
    const known = CHAT_PICTURE_TYPES.includes(file.type as ChatPictureType)
    if (scale === 1 && known && file.size <= AS_IT_IS) {
      bitmap.close()
      const url = await dataUrl(file)
      const picture = split(url)
      return picture ? { picture, shown: url } : null
    }
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    // A screenshot with a see-through ground would come out black as a JPEG.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const url = canvas.toDataURL('image/jpeg', 0.88)
    const picture = split(url)
    return picture ? { picture, shown: url } : null
  } catch {
    return null
  }
}
