// Paddle's checkout on the web (packages/state/src/billing.ts has the rules). Paddle.js
// has to come from Paddle's own address, so it is a script tag, added only when someone
// presses Subscribe: until then nothing of Paddle's is loaded and nothing is sent to it.
import { checkoutOrder, paddleKeys, paddleSandbox, type Cycle, type PaddleKeys, type Tier } from '@hissypad/state'

export const PADDLE_KEYS: PaddleKeys | null = paddleKeys(
  import.meta.env.VITE_PADDLE_CLIENT_TOKEN as string | undefined,
  import.meta.env.VITE_PADDLE_PRICE_ID as string | undefined,
  // The plan with the chat (Render): without it that plan is not offered.
  import.meta.env.VITE_PADDLE_CHAT_PRICE_ID as string | undefined,
  // The same two plans paid by the year: each is offered only where the build has its price.
  import.meta.env.VITE_PADDLE_YEAR_PRICE_ID as string | undefined,
  import.meta.env.VITE_PADDLE_CHAT_YEAR_PRICE_ID as string | undefined,
)

const SRC = 'https://cdn.paddle.com/paddle/v2/paddle.js'

interface PaddleJs {
  Environment: { set: (env: 'sandbox' | 'production') => void }
  Initialize: (options: { token: string; eventCallback?: (event: { name?: string }) => void }) => void
  Checkout: { open: (order: ReturnType<typeof checkoutOrder>) => void }
}
declare global {
  interface Window { Paddle?: PaddleJs }
}

let loading: Promise<PaddleJs> | null = null
let onDone: (() => void) | null = null

function load(keys: PaddleKeys): Promise<PaddleJs> {
  loading ??= new Promise<PaddleJs>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SRC
    script.async = true
    script.onload = () => {
      const paddle = window.Paddle
      if (!paddle) return reject(new Error('Paddle.js did not load'))
      if (paddleSandbox(keys)) paddle.Environment.set('sandbox')
      paddle.Initialize({ token: keys.token, eventCallback: (event) => { if (event?.name === 'checkout.completed') onDone?.() } })
      resolve(paddle)
    }
    script.onerror = () => { loading = null; script.remove(); reject(new Error('Paddle.js did not load')) }
    document.head.append(script)
  })
  return loading
}

// Opens Paddle's checkout over the page for this account. `done` is called when the
// payment went through: the server hears of it from Paddle a moment later, not from here.
// False when Paddle.js could not be had.
export async function openCheckout(keys: PaddleKeys, user: { id: string; email?: string | null }, done: () => void, tier: Tier = 'sync', cycle: Cycle = 'month'): Promise<boolean> {
  try {
    const paddle = await load(keys)
    onDone = done
    paddle.Checkout.open(checkoutOrder(keys, user, tier, cycle))
    return true
  } catch {
    return false
  }
}
