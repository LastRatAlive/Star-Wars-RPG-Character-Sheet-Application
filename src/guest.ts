import { createContext, useContext } from 'react'

// True for someone who was let in to look around. Pages leave out whatever they couldn't use;
// the access rules refuse it either way.
export const GuestContext = createContext(false)
export const useGuest = () => useContext(GuestContext)
