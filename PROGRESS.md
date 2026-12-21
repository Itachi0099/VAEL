# VAEL — Progress Log

Resume point for the next working session. Last updated **2026-12-19**.

## Where things stand

- **Branch:** `feat/swarm-r2` → **PR #1** (https://github.com/Itachi0099/VAEL/pull/1), open, mergeable, Auto-fix on.
- **Preview:** https://vael-git-feat-swarm-r2-manangulati40-gmailcoms-projects.vercel.app
- **`master`** = production (https://vael-eight.vercel.app), untouched.
- **Health at last check:** vitest 274 passed / 6 skipped (pre-existing), `tsc` clean, `next build` clean, eval 45/45, Playwright 8/8 (run against local `next start` with `BASE_URL=http://localhost:3311`; the config defaults to production).

## Done in R2 (all on PR #1)

| Area | What | Key files |
|---|---|---|
| Photo pre-fill | Claude vision via AI Gateway (`anthropic/claude-sonnet-5-5`), mock fallback without creds; results only pre-fill the profile form (user saves → USER_ENTERED) | `src/core/vision/*`, `src/app/api/vision/analyze/*`, `src/components/styling/PhotoAnalyzer.tsx`, `vision-to-form.ts` |
| Taste loop | Like/pass + reasons on looks; engine now actually consumes learned feedback | `src/core/intelligence/feedback-reducer.ts`, `learned-feedback.ts`, `useTasteFeedback.ts`, `LookCard.tsx` |
| Share links | Stateless `/look/[token]` + OG image; no profile data in token | `src/lib/share-*.ts`, `src/app/look/[token]/*`, `ShareLookButton.tsx` |
| Live weather | Opt-in Open-Meteo; single `onApplyLiveWeather` callback; real °C to engine | `src/lib/weather.ts`, `useLocalWeather.ts`, `ContextControls.tsx` |
| Fixes | Shared temperature bands (`core/domain/context.ts`); SSRF guard (no remote imageUrl); dark-mode tints with opacity remapped (`globals.css`); Studio figure rebuilt (lathe torso, capsule limbs, face-open hair, garments from body profile + fit ease) | `body-geometry.ts`, `Mannequin.tsx`, `GarmentMesh.tsx` |

## Open items / known issues

1. **Real Claude vision untested.** Try one photo on the preview; if the card says "Simulated result", the project has no gateway creds (enable AI Gateway / OIDC on the Vercel project).
2. **Contrast debt (pre-existing):** full-page axe scan on a configured profile flags ProfileHeader `text-neutral-400` labels (light) and the SAFE tier badge (dark).
3. Share links 404 if garment ids are renamed/removed (strict by design).
4. `validateImageUrl` / `isBlockedHost` in `src/app/api/vision/analyze/validation.ts` are now dead code (URLs refused) — safe to delete.
5. Studio: black garments still read very dark; the overhaul's material/lighting work should address it.

## Next: luxury-house overhaul (planned, not started)

Paused at 87% weekly quota (user's cap: stop at 90%, keep the rest for this log). Run as **2–3 narrow agents in worktrees**, each with the brief below, then merge and verify in one pass. Each brief: run `npm ci`; read `node_modules/next/dist/docs` before Next.js code; keep WCAG AA in light + dark; respect `prefers-reduced-motion`; `vitest`, `tsc`, `next build` must pass; commit on its branch, don't push.

**A. Editorial landing + look reveal** — only `src/app/page.tsx` shell header/hero region, new `src/components/editorial/*`, `globals.css` tokens.
A full-bleed editorial hero (oversized Didot wordmark, rotating campaign line, grain/vignette), a staged "reveal" of the three looks (SAFE / BEST MATCH / STRETCH as a magazine spread with numbered plates and pull quotes from the engine's reasons), and a confident type scale and spacing system. Motion via CSS / View Transitions; no new heavy deps.

**B. Atelier 3D studio** — only `src/components/studio/*`.
Build on `body-geometry.ts`: sculpted figure (smooth subdivided torso, hands, feet), fabric materials (`MeshPhysicalMaterial` sheen for wool/silk, clearcoat for leather, procedural weave normal maps generated on canvas, no network textures), runway lighting rig (key/rim/spot pool, soft floor reflection), a slow turntable "runway walk" camera move, and a cinematic screenshot/export button. Keep the existing e2e (g) selectors.

**C. Lookbook / moodboard mode** — new route `src/app/lookbook/*`, new `src/components/lookbook/*`; reuse the share codec.
Save looks into a lookbook (localStorage), arrange them on a draggable moodboard with palette swatches extracted from garments, print and export a PDF-ready "season book", and share a whole lookbook via one token.

## How to resume

```bash
git switch feat/swarm-r2 && git pull
npm ci && npx vitest run && npx tsc --noEmit
```

Then launch agents A–C (or a subset) from the briefs above, merge their branches into `feat/swarm-r2`, run build + Playwright against `next start`, check in the browser, and update this log.
