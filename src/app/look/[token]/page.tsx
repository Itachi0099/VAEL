import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { decodeLook, type DecodedSharedLook } from '@/lib/share-codec';
import { getSiteUrl } from '@/lib/site-url';
import type { Garment } from '@/core/domain';
import {
  CATEGORY_LABEL,
  CONDITION_LABEL,
  FORMALITY_LABEL,
  TEMPERATURE_LABEL,
  TIER_BADGE_CLASS,
  TIER_META,
  humanize,
  sortByCategory,
} from '@/components/share/look-meta';

type Props = { params: Promise<{ token: string }> };

function describeLook(look: DecodedSharedLook): { title: string; description: string } {
  const tier = TIER_META[look.tier].label;
  const names = sortByCategory(look.garments)
    .filter((g) => g.category !== 'accessory')
    .map((g) => g.name.replace(/\s*\(.*?\)\s*/g, ''))
    .slice(0, 4);
  return {
    title: `${tier} look for ${look.occasion.name} — VAEL`,
    description: `${names.join(' · ')}. Styled by VAEL for ${look.occasion.name.toLowerCase()}, ${TEMPERATURE_LABEL[look.temperatureLevel]}, ${CONDITION_LABEL[look.condition].toLowerCase()}.`,
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const look = decodeLook(token);
  if (!look) {
    return { title: 'Look not found — VAEL', robots: { index: false } };
  }
  const { title, description } = describeLook(look);
  return {
    metadataBase: getSiteUrl(),
    title,
    description,
    // Shared looks are user-generated permutations; keep them out of search indexes.
    robots: { index: false, follow: true },
    alternates: { canonical: `/look/${token}` },
    openGraph: { title, description, type: 'article', siteName: 'VAEL', url: `/look/${token}` },
    twitter: { card: 'summary_large_image', title, description },
  };
}

function Swatch({ hex, name }: { hex?: string; name: string }) {
  return (
    <span
      aria-hidden="true"
      title={name}
      className="inline-block w-3.5 h-3.5 shrink-0 border border-neutral-300 dark:border-neutral-600"
      style={{ backgroundColor: hex ?? 'transparent' }}
    />
  );
}

function Attr({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[9px] uppercase tracking-widest text-neutral-500 dark:text-neutral-400">{label}</dt>
      <dd className="text-[11px] text-neutral-900 dark:text-neutral-100 capitalize">{value}</dd>
    </div>
  );
}

function GarmentRow({ garment, index }: { garment: Garment; index: number }) {
  return (
    <li className="grid grid-cols-[3rem_1fr] md:grid-cols-[4rem_9rem_1fr] gap-x-4 gap-y-3 py-5 border-b border-neutral-200 dark:border-neutral-800">
      <span className="font-editorial-mono text-[10px] text-neutral-400 dark:text-neutral-500 pt-1">
        {String(index + 1).padStart(2, '0')}
      </span>
      <span className="hidden md:block font-editorial-mono text-[10px] uppercase tracking-widest text-neutral-500 dark:text-neutral-400 pt-1">
        {CATEGORY_LABEL[garment.category]}
      </span>
      <div className="col-start-2 md:col-start-3 space-y-3">
        <div>
          <span className="md:hidden block font-editorial-mono text-[9px] uppercase tracking-widest text-neutral-500 dark:text-neutral-400 mb-1">
            {CATEGORY_LABEL[garment.category]}
          </span>
          <h3 className="text-base md:text-lg text-neutral-900 dark:text-neutral-50 leading-snug">{garment.name}</h3>
        </div>
        <dl className="font-editorial-mono grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-2.5">
          <div className="flex flex-col gap-0.5">
            <dt className="text-[9px] uppercase tracking-widest text-neutral-500 dark:text-neutral-400">Color</dt>
            <dd className="text-[11px] text-neutral-900 dark:text-neutral-100 capitalize flex items-center gap-1.5">
              <Swatch hex={garment.color.hex} name={garment.color.name} />
              {humanize(garment.color.name)}
            </dd>
          </div>
          <Attr label="Material" value={garment.material} />
          <Attr label="Fit" value={humanize(garment.fit)} />
          <Attr label="Silhouette" value={humanize(garment.silhouette)} />
          <Attr label="Weight" value={garment.fabricWeight} />
          <Attr label="Pattern" value={humanize(garment.pattern)} />
        </dl>
      </div>
    </li>
  );
}

export default async function SharedLookPage({ params }: Props) {
  const { token } = await params;
  const look = decodeLook(token);
  if (!look) notFound();

  const tier = TIER_META[look.tier];
  const garments = sortByCategory(look.garments);

  return (
    <main className="min-h-screen bg-[#fafaf9] dark:bg-[#121212] text-neutral-900 dark:text-neutral-100">
      <div className="max-w-3xl mx-auto px-5 md:px-8 py-10 md:py-16">
        {/* Masthead */}
        <header className="flex items-center justify-between border-b border-neutral-900 dark:border-neutral-700 pb-4">
          <Link href="/" className="font-editorial-title text-xl tracking-[0.3em] text-neutral-900 dark:text-neutral-50">
            VAEL
          </Link>
          <span className="font-editorial-mono text-[10px] uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
            Shared Look · Read Only
          </span>
        </header>

        {/* Title block */}
        <section className="pt-10 md:pt-14 pb-8">
          <div className="flex items-center gap-2 font-editorial-mono">
            <span className={`px-2 py-0.5 text-[10px] uppercase font-semibold border ${TIER_BADGE_CLASS[look.tier]}`}>
              {look.tier.replace('_', ' ')}
            </span>
            <span className="text-[10px] text-neutral-500 dark:text-neutral-400 uppercase tracking-widest">
              {tier.subtitle}
            </span>
          </div>
          <h1 className="font-editorial-title uppercase text-3xl md:text-5xl leading-tight mt-5 text-neutral-900 dark:text-neutral-50">
            Look {tier.index}
            <span className="block text-neutral-400 dark:text-neutral-500">{look.occasion.name}</span>
          </h1>
        </section>

        {/* Context strip */}
        <section aria-label="Styling context" className="font-editorial-mono grid grid-cols-2 md:grid-cols-4 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#161619]">
          {[
            { label: 'Occasion', value: look.occasion.name },
            { label: 'Temperature', value: TEMPERATURE_LABEL[look.temperatureLevel] },
            { label: 'Condition', value: CONDITION_LABEL[look.condition] },
            {
              label: 'Formality',
              value: `${look.formality}/5 · ${FORMALITY_LABEL[look.formality]}`,
            },
          ].map((c, i) => (
            <div
              key={c.label}
              className={`p-4 ${i % 2 === 1 ? 'border-l' : ''} ${i >= 2 ? 'border-t md:border-t-0' : ''} ${i === 2 ? 'md:border-l' : ''} border-neutral-200 dark:border-neutral-800`}
            >
              <span className="block text-[9px] uppercase tracking-widest text-neutral-500 dark:text-neutral-400 mb-1">{c.label}</span>
              <span className="block text-xs text-neutral-900 dark:text-neutral-100">{c.value}</span>
            </div>
          ))}
        </section>

        {/* Composition */}
        <section aria-labelledby="composition-heading" className="mt-12">
          <h2
            id="composition-heading"
            className="font-editorial-mono text-[10px] uppercase tracking-widest text-neutral-600 dark:text-neutral-400 font-semibold pb-3 border-b border-neutral-900 dark:border-neutral-700"
          >
            Outfit Composition · {garments.length} Pieces
          </h2>
          <ol>
            {garments.map((g, i) => (
              <GarmentRow key={g.id} garment={g} index={i} />
            ))}
          </ol>
        </section>

        {/* CTA */}
        <section className="mt-14 border border-neutral-900 dark:border-neutral-700 bg-neutral-950 dark:bg-neutral-100 text-white dark:text-neutral-950 p-6 md:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
          <div>
            <p className="font-editorial-title uppercase text-lg tracking-wide">Your proportions. Your weather. Your room.</p>
            <p className="font-editorial-mono text-[11px] text-neutral-400 dark:text-neutral-600 mt-1.5">
              This look was styled for someone else. VAEL builds three for you.
            </p>
          </div>
          <Link
            href="/"
            className="font-editorial-mono shrink-0 px-5 py-2.5 bg-white text-neutral-950 dark:bg-neutral-950 dark:text-white hover:bg-neutral-200 dark:hover:bg-neutral-800 uppercase tracking-wider text-xs font-semibold transition text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-neutral-400"
          >
            Get looks for you →
          </Link>
        </section>

        <footer className="mt-10 font-editorial-mono text-[10px] uppercase tracking-widest text-neutral-400 dark:text-neutral-500 text-center">
          Shared links contain garments &amp; context only — never profile data.
        </footer>
      </div>
    </main>
  );
}
