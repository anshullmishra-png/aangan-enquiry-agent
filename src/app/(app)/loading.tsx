export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="mb-10 space-y-4">
        <div className="skeleton h-3 w-24" />
        <div className="skeleton h-10 w-64" />
      </div>
      <div className="grid grid-cols-1 gap-px border border-stone-2 bg-stone-2 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-4 bg-paper p-6 md:p-8">
            <div className="skeleton h-3 w-20" />
            <div className="skeleton h-10 w-16" />
            <div className="skeleton h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="mt-16 space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="skeleton h-10 w-full" />
        ))}
      </div>
    </div>
  );
}
