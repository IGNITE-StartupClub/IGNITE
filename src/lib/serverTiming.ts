/**
 * A Server-Timing header for member pages: how long each data source of a page took on the server, readable in the
 * browser's network panel. Production cannot be profiled otherwise (the Vercel project is not visible to the tools),
 * and the header names only the parts, never data. Members area pages answer no-store, so the header reaches only
 * signed-in members.
 */
export function serverTimer(now: () => number = () => performance.now()) {
  const parts: [name: string, ms: number][] = []
  return {
    /** Passes `work` through and records how long it took, also when it fails. */
    time<T>(name: string, work: Promise<T>): Promise<T> {
      const start = now()
      return work.finally(() => parts.push([name, now() - start]))
    },
    /** The header value, parts in the order they finished, for example `events;dur=3.1, workspace;dur=84.0`. */
    header: (): string => parts.map(([name, ms]) => `${name};dur=${ms.toFixed(1)}`).join(', '),
  }
}
