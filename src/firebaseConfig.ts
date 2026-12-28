// The web config is public by design. Access rules in firestore.rules protect the data.
export const useEmulators = import.meta.env.VITE_USE_EMULATORS === 'true'
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? 'demo-key',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? 'demo-iron-aegis.firebaseapp.com',
  projectId: useEmulators ? 'demo-iron-aegis' : import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}
