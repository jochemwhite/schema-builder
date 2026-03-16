import Link from "next/link"

export default function SchemaNotFound() {
  return (
    <main className="min-h-screen bg-black px-6 py-10 text-white">
      <div className="mx-auto max-w-3xl rounded-3xl border border-white/10 bg-white/4 p-8">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-slate-400">404</p>
        <h1 className="mt-3 text-2xl font-semibold">Schema not found</h1>
        <p className="mt-3 text-sm text-slate-400">
          We could not find a schema for this id. It may have been deleted or you may not have access.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/"
            className="inline-flex h-10 items-center rounded-xl border border-white/15 bg-white/3 px-4 text-sm text-white transition-colors hover:bg-white/8"
          >
            Back to home
          </Link>
        </div>
      </div>
    </main>
  )
}
