/**
 * Shown the moment a link to a page that's built per request is tapped, while the server builds it
 * (Next.js prefetches this, so it appears without waiting on the network). It fades in after a
 * short delay, so quick loads never flash it.
 */
export function RouteLoading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="route-loading" role="status" aria-live="polite">
      <span className="route-spin" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
