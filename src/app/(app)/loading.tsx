export default function Loading() {
  return (
    <div role="status" className="animate-pulse space-y-4">
      <span className="sr-only">Loading</span>
      <div className="h-4 w-40 rounded bg-muted" />
      <div className="h-12 w-72 max-w-full rounded bg-muted" />
      <div className="h-40 rounded bg-muted" />
    </div>
  );
}
