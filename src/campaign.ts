// Which campaign this page shows. A link can pick one with ?campaign=<id>;
// otherwise the default from the build settings is used.
const fromLink = new URLSearchParams(window.location.search).get('campaign')

export const campaignId = fromLink || import.meta.env.VITE_DEFAULT_CAMPAIGN || 'a-line-in-the-stars'

// Every record lives under its campaign: campaigns/<id>/...
export const at = (path: string) => `campaigns/${campaignId}/${path}`
export const campaignPath = `campaigns/${campaignId}`
