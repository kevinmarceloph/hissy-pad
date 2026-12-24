// The menu's Feedback row: a few words for whoever runs HissyPad (packages/state/src/
// feedback.ts; the web's is apps/web/src/app/Feedback.tsx). A question through askText(),
// not a screen. Signed in, the words go to the server with which build this is; with no
// account nothing is sent from here, and the same words open an email to write.
import { Linking } from 'react-native'
import { FEEDBACK_MAIL, feedbackApp, feedbackMailto, feedbackSaid, sendFeedback } from '@hissypad/state'
import { supabase } from '../supabase'
import { buildWords } from '../build'
import { askText, menu } from './Menu'

const ASK = 'What works, what does not, what you wish it did.'

export function openFeedback(signedIn: boolean): void {
  const app = feedbackApp(buildWords())
  if (supabase && signedIn) {
    const client = supabase
    askText('Feedback', `${ASK} Sent with your account, so it can be answered, and the app's version. Nothing of your lines goes with it.`, '', (text) => {
      void sendFeedback(client, text, app).then((how) => {
        const again = how === 'failed' ? [{ text: 'Try again', onPress: () => retry(text) }, { text: 'Cancel', style: 'cancel' as const }] : [{ text: 'OK' }]
        menu('Feedback', feedbackSaid(how), again)
      })
    })
    // What was typed is not lost to a bad connection: it is sent again as it was.
    const retry = (text: string) => {
      void sendFeedback(client, text, app).then((how) => menu('Feedback', feedbackSaid(how), [{ text: 'OK' }]))
    }
    return
  }
  askText('Feedback', `${ASK} Without an account nothing is sent from here: this opens an email to ${FEEDBACK_MAIL} with what you type.`, '', (text) => {
    void Linking.openURL(feedbackMailto(text, app)).catch(() => menu('Feedback', `No mail app answered. Write to ${FEEDBACK_MAIL}.`, [{ text: 'OK' }]))
  })
}
