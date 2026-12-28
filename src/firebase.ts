import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from 'firebase/auth'
import { connectFirestoreEmulator, initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore'
import { firebaseConfig, useEmulators } from './firebaseConfig'

export { useEmulators }
const app = initializeApp(firebaseConfig)

export const auth = getAuth(app)
// A local copy in each browser, so reloads and extra tabs reuse cached records
// instead of reading every record again (keeps us well inside the free daily reads).
export const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
export const google = new GoogleAuthProvider()

if (useEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
}
