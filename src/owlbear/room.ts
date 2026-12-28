import OBR from '@owlbear-rodeo/sdk'
import { useEffect, useState } from 'react'

// The code is kept with the Owlbear room, so the GM pastes it once for everyone. Outside Owlbear
// the page takes it from the address, after a #.
const KEY = 'io.github.lastratalive.campaign-console/code'

export function useRoomCode() {
  const [code, setCode] = useState<string | null | undefined>(OBR.isAvailable ? undefined : window.location.hash.slice(1) || null)
  const [isGM, setIsGM] = useState(false)
  useEffect(() => {
    if (!OBR.isAvailable) return
    let live = true
    const stops: (() => void)[] = []
    const read = (m: Record<string, unknown>) => { if (live) setCode(typeof m[KEY] === 'string' ? m[KEY] : null) }
    OBR.onReady(() => {
      if (!live) return
      stops.push(OBR.room.onMetadataChange(read), OBR.player.onChange((p) => setIsGM(p.role === 'GM')))
      OBR.room.getMetadata().then(read, () => read({}))
      OBR.player.getRole().then((r) => { if (live) setIsGM(r === 'GM') }, () => {})
    })
    return () => { live = false; stops.forEach((stop) => stop()) }
  }, [])
  return { code, isGM, inRoom: OBR.isAvailable }
}

export const saveRoomCode = (code: string | undefined) => OBR.room.setMetadata({ [KEY]: code })
