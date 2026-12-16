// The page's first script. index.html is the lander and the app in one file, and its inline
// script has already said which this visit gets (`is-lander` on <html>). The app (main.tsx:
// the store, the service worker, the stylesheet) is loaded only when it is wanted, so the
// lander shares no styles with it and a visitor who only reads it leaves nothing on the device.
const root = document.documentElement
const startApp = () => import('./main')

// With the app up, the lander's markup is taken out of the page: its headings and links are
// not the app's.
if (!root.classList.contains('is-lander')) {
  document.getElementById('lander')?.remove()
  void startApp()
} else {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('#lander [data-start]')) {
    a.addEventListener('click', (e) => {
      // A new tab or window (a modified click) is the link's own business: /pad is the app.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      e.preventDefault()
      // From here on this device gets the app at /, and no intro card: the lander was it
      // (app/Intro.tsx reads the same key).
      try { localStorage.setItem('hissypad.started', '1') } catch { /* private mode: the address has the path */ }
      history.replaceState(null, '', '/pad')
      root.classList.remove('is-lander')
      document.getElementById('lander')?.remove()
      window.scrollTo(0, 0)
      void startApp()
    })
  }
}
