/**
 * What the Community page (/subscribe, /en/subscribe) needs per request: the portrait captions and how long Vercel's
 * edge may keep the page. Withdrawn consent disappears after at most ten minutes, as the privacy policy says, so there
 * is no stale-while-revalidate. When the database fails, the page shows the portraits without names and is not cached.
 */
import { logError } from './errorLog'
import type { PortraitCaption } from './network'
import { portraitCaptions } from './networkStore'

export async function loadCommunityPage(): Promise<{
  captions: Record<string, PortraitCaption>
  cacheControl: string
}> {
  try {
    return { captions: await portraitCaptions(), cacheControl: 'public, max-age=0, s-maxage=600' }
  } catch (err) {
    await logError('Portrait captions failed', err)
    return { captions: {}, cacheControl: 'no-store' }
  }
}
