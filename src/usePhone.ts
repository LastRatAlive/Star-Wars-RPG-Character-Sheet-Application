import { useSyncExternalStore } from 'react'

// Phones get bottom tabs and a slide-up dice tray; wider screens keep the tab row and sidebar.
const narrow = window.matchMedia('(max-width: 760px)')
const subscribe = (changed: () => void) => { narrow.addEventListener('change', changed); return () => narrow.removeEventListener('change', changed) }
export const usePhone = () => useSyncExternalStore(subscribe, () => narrow.matches)
