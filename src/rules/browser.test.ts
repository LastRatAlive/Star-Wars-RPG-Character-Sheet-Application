import { describe, expect, it } from 'vitest'
import { isInAppBrowser } from './browser'

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9'

describe('in-app browser check', () => {
  it('leaves real browsers alone', () => {
    expect(isInAppBrowser(`${IOS} Version/18.1 Mobile/15E148 Safari/604.1`)).toBe(false)
    expect(isInAppBrowser(`${IOS} CriOS/131.0 Mobile/15E148 Safari/604.1`)).toBe(false)
    expect(isInAppBrowser(`${ANDROID}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36`)).toBe(false)
    expect(isInAppBrowser('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')).toBe(false)
  })
  it('spots browsers inside other apps', () => {
    expect(isInAppBrowser(`${IOS} Mobile/15E148`)).toBe(true)
    expect(isInAppBrowser(`${ANDROID}; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36`)).toBe(true)
  })
})
