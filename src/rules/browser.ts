// Google refuses sign-in inside many apps' built-in browsers. Spot the ones that give themselves
// away. Some look exactly like Safari, so the sign-in page also gives the advice after a failure.
export function isInAppBrowser(userAgent: string): boolean {
  if (/FBAN|FBAV|Instagram|Discord|Snapchat|; wv\)/i.test(userAgent)) return true
  return /iPhone|iPad|iPod/.test(userAgent) && !/Safari\//.test(userAgent)
}
