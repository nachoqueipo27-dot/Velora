import { useEffect, useState } from 'react'

/** true con conexión a internet, según el sistema (navigator.onLine y sus eventos). */
export function useEnLinea(): boolean {
  const [enLinea, setEnLinea] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const si = () => setEnLinea(true)
    const no = () => setEnLinea(false)
    window.addEventListener('online', si)
    window.addEventListener('offline', no)
    return () => { window.removeEventListener('online', si); window.removeEventListener('offline', no) }
  }, [])
  return enLinea
}
