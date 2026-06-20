import { initializeApp } from 'firebase/app'
import { getFirestore, doc, setDoc, getDoc } from 'firebase/firestore'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

export const firebaseEnabled = Object.values(firebaseConfig).every(Boolean)
let db = null

if (firebaseEnabled) {
  const app = initializeApp(firebaseConfig)
  db = getFirestore(app)
}

export async function syncAppData(userId, data) {
  if (!firebaseEnabled) {
    return null
  }

  const ref = doc(db, 'users', userId, 'trackers', 'default')
  await setDoc(ref, { ...data, syncedAt: new Date().toISOString() })
  return { ok: true }
}

export async function fetchAppData(userId) {
  if (!firebaseEnabled) {
    return null
  }

  const ref = doc(db, 'users', userId, 'trackers', 'default')
  const snapshot = await getDoc(ref)
  return snapshot.exists() ? snapshot.data() : null
}
