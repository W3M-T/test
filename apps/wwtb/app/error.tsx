'use client';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="pd center" style={{ padding: '32px 16px', gap: 16, textAlign: 'center' }}>
      <h1 className="h1">Something went wrong</h1>
      <p className="ds">Try again in a moment.</p>
      <button type="button" className="btn bp" onClick={() => reset()}>
        Try again
      </button>
    </div>
  );
}
