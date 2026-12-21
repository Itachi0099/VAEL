/**
 * Absolute base URL for metadata (OG/Twitter image URLs must be absolute).
 * Order: explicit NEXT_PUBLIC_SITE_URL → Vercel production domain → Vercel
 * deployment URL → localhost.
 */
export function getSiteUrl(): URL {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return new URL(explicit);
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (prod) return new URL(`https://${prod}`);
  const deployment = process.env.VERCEL_URL;
  if (deployment) return new URL(`https://${deployment}`);
  return new URL(`http://localhost:${process.env.PORT || 3000}`);
}
