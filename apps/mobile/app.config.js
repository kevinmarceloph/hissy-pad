// app.json is the config; this adds the one thing that is not known until a bundle is made:
// the commit it is made from, which Settings says at its foot (src/build.ts). An update
// carries it in its manifest. EAS's builders have no .git, so they say the commit themselves.
const { execSync } = require('node:child_process')

function commit() {
  if (process.env.EAS_BUILD_GIT_COMMIT_HASH) return process.env.EAS_BUILD_GIT_COMMIT_HASH
  try {
    return execSync('git rev-parse HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null
  } catch {
    return null
  }
}

module.exports = ({ config }) => ({ ...config, extra: { ...config.extra, commit: commit() } })
