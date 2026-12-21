import Link from 'next/link';

export default function SharedLookNotFound() {
  return (
    <main className="min-h-screen bg-[#fafaf9] dark:bg-[#121212] text-neutral-900 dark:text-neutral-100 flex items-center justify-center px-5">
      <div className="max-w-md w-full border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#161619] p-8 text-center">
        <Link href="/" className="font-editorial-title text-lg tracking-[0.3em] text-neutral-900 dark:text-neutral-50">
          VAEL
        </Link>
        <p className="font-editorial-mono text-[10px] uppercase tracking-widest text-neutral-500 dark:text-neutral-400 mt-6">
          404 · Look Unavailable
        </p>
        <h1 className="font-editorial-title uppercase text-2xl mt-3 text-neutral-900 dark:text-neutral-50">This look has left the room</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-300 mt-3 leading-relaxed">
          The link may be incomplete, altered, or reference pieces no longer in the VAEL catalog.
        </p>
        <Link
          href="/"
          className="font-editorial-mono inline-block mt-7 px-5 py-2.5 bg-black text-white dark:bg-white dark:text-black hover:bg-neutral-800 dark:hover:bg-neutral-200 uppercase tracking-wider text-xs font-semibold transition"
        >
          Get looks for you →
        </Link>
      </div>
    </main>
  );
}
