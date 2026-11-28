// HissyPad in the share sheet: a link or text from any app goes to the top of the Inbox
// (ShareViewController.swift). It reads the app's shared storage for its capture token and
// writes the queue there when it cannot send.
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'share',
  name: 'HissyPadShare',
  displayName: 'HissyPad',
  bundleIdentifier: '.share',
  deploymentTarget: '17.0',
  frameworks: ['UIKit', 'UniformTypeIdentifiers'],
  entitlements: {
    'com.apple.security.application-groups': config.ios.entitlements['com.apple.security.application-groups'],
  },
})
