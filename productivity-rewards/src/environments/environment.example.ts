export const environment = {
  production: false,
  firebase: {
    apiKey: 'YOUR_API_KEY',
    authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
    projectId: 'YOUR_PROJECT_ID',
    storageBucket: 'YOUR_PROJECT_ID.firebasestorage.app',
    messagingSenderId: 'YOUR_MESSAGING_SENDER_ID',
    appId: 'YOUR_APP_ID',
  },
  youtubeApiKey: 'YOUR_YOUTUBE_API_KEY',
  // Chrome extension ID the job-tracker token bridge pushes Firebase ID tokens to.
  // Leave empty to disable the bridge entirely (the default for local dev).
  extensionId: '',
};
