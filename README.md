# VAEL

VAEL recommends complete looks: an outfit, a haircut and a grooming style, each with the reasons behind it. You describe yourself and the occasion: style direction, undertone, modesty, hair, climate and dress code. A rule-based engine scores the catalog and returns three distinct looks:

- **Safe** stays inside your comfort zone.
- **Best match** scores highest overall.
- **Stretch** pushes one step further while respecting the dress code.

**[Open the live demo](https://vael-eight.vercel.app)**

![VAEL showing three looks, Best match, Safe and Stretch, each with outfit, hair, grooming and reasons](screenshots/06_look_card_confidence_assumed.png)

## Project status

| Area | Current state |
| --- | --- |
| Recommendation engine | Rule-based and deterministic. Same input, same output. No generative model. |
| Image analysis | **Not implemented.** `/api/vision/analyze` uses `MockVisualAnalyzer`, a development stub that cycles preset profiles. It does not read photos. |
| Persistence | In memory (`src/core/persistence/memory-store.ts`). Profiles and feedback reset when the server restarts. |
| Feedback learning | Partly built. Five feedback tests are skipped and deferred to R1.3. |
| Catalog | 268 garments, 40 hairstyles, 20 grooming styles, 12 occasions, 10 style archetypes. |
| Licence | Proprietary. Not open source. |

## Example

Input: an evening wedding guest in hot weather, with modesty set to cover arms and legs, a neutral undertone and an androgynous style expression. Output from the current engine, generated with `npm run export:review` (profile 05). The engine checked 1,845 candidate outfits and ruled out 55.

| Tier | Score | Outfit | Hair · Grooming |
| --- | --- | --- | --- |
| Best match | 0.92 | Silk-cotton band-collar shirt (ivory), fluid crepe drawstring trousers, woven nappa loafers, pearl drop earrings, calfskin belt | Textured French crop · 3-day stubble |
| Safe | 0.92 | Same shirt and trousers, unstructured linen blazer (sand), woven nappa loafers, pearl drop earrings | Same |
| Stretch | 0.88 | Same base, linen blazer, padded leather slide mules, acetate sunglasses, a structured leather tote, a bridle leather belt | Same |

Each look also returns reasons, cautions and a confidence state. In this example all three tiers share the same three reasons (each tier does get its own rationale line). Tier-specific reasons are a known rough edge.

## Architectural Principles

The code separates visual input, fashion rules and user taste. The visual layer is currently a stub (see [Project status](#project-status)).

```
UI (Minimalist Monochrome Editorial Interface)
  ↓
API (Typed Next.js Application Route Handlers)
  ↓
DOMAIN (Canonical Entities: User, VisualProfile, CompleteLook, Context)
  ↓
KNOWLEDGE (Textile Physics, Color Theory, Silhouettes, Occasion Formality)
  ↓
INTELLIGENCE (Deterministic Scoring, 10D Style Vectors, Explainable Logic)
  ↓
PERSISTENCE (Decoupled Repositories & In-Memory Store)
```

The system separates:
1. **Visual profile**: face shape, hair texture and density, and body proportions. The schema exists, but today these values come from user input or the mock analyzer.
2. **Deterministic Fashion Physics**: Thermal airflow limits, moisture boundaries, volumetric balancing, and dress codes.
3. **Explicit User Taste & Evidence Authority**: 5-tier authority hierarchy (`USER_CONFIRMED` > `USER_ENTERED` > `LEARNED_FEEDBACK` > `VISION` > `DEFAULT`).
4. **Transparent Explainability**: Every recommendation factor links to verifiable signal IDs and knowledge entries with non-judgmental editorial language.

---

## The Three Tiers of Recommendation

For every context and profile, VAEL curates three distinct, purposeful perspectives rather than triplicates:

- **SAFE**: The effortless baseline. Anchors firmly within the user's proven comfort zone, matching exact occasion expectations with balanced proportions and neutral harmony.
- **BEST MATCH**: The algorithmic optimum. Represents the highest composite alignment across personal style vectors, silhouette architecture, undertone harmony, and climate parameters.
- **STRETCH**: The editorial expansion. Intentionally challenges the user's aesthetic boundaries—introducing curated contrast, bold textures, or fluid silhouettes anchored by disciplined foundation pieces.

---

## Core Capabilities

- **Complete Look Composition (`generateTopThreeLooks`)**: Assembles complete head-to-toe outfits including tops, bottoms, outerwear, footwear, and accessories grounded within $\le 1$ formality step.
- **10-Dimensional Style Vector Analysis**: Models aesthetic identity across formality, structure, volume, color intensity, value contrast, pattern, texture, ornamentation, classic/trend cadence, and utility/polish.
- **Gradated Gender Coding & Curated Fluidity**: Continuous spectrum across $\{-1.0, -0.5, 0.0, +0.5, +1.0\}$. Plain staples are treated as neutral basics ($0.0$, `fluid: false`), while deliberately cross-coded garments carry curated fluid attribution (`fluidTag: true`).
- **Hair & Beard Architecture (`generateHairRecommendations`, `generateGroomingRecommendations`)**: Evaluates cuts against texture (straight, wavy, curly, coily), length (buzz to long), face shape, and maintenance commitment. Features dedicated protective styles and formal coily updos.
- **Climate & Textile Physics Engine (`ClimateFabricRules`)**: Property-based thresholds evaluating fabric weight, weave breathability, water resistance, and insulation across freezing, rain, and extreme heat ($>28^\circ\text{C}$).
- **Proportion Calibration**: Evaluates torso/leg balance, shoulder/hip geometry, and height vertical lines using balancing and echoing phrasing without corrective or body-shaming terminology.
- **Hardware & Metal Tone Coherence**: Checks accessory metal hardware harmony (gold, silver, brass) with soft visual tension penalties rather than hard vetoes.

---

## Catalog & Knowledge Registry

Counted from `npx tsx scripts/export-registry.ts` on 2026-12-20:

- **268 garments**: 60 tops, 67 bottoms, 36 outerwear, 38 one-piece, 42 footwear and 25 accessories, each with formality, fit, silhouette, colour and climate attributes.
- **40 hairstyles** across straight, wavy, curly and coily textures, from buzz to long.
- **20 grooming and beard styles**, from clean-shaven to full beards.
- **12 occasions**, from everyday casual to black tie.
- **10 style archetypes**: Minimal, Korean Minimal, Smart Casual, Old Money, Streetwear, Techwear, Workwear, Dark Academia, Vintage and Formal.

---

## Verification

These checks test the engine against its own rules: coverage, dress-code and climate gates, precedence and wording. They do not measure whether real people find the looks good. No user study has been run.

| Check | Command | Result on 2026-12-20 |
| --- | --- | --- |
| Unit and integration tests | `npm test` | 152 passed, 6 skipped (deferred to R1.3), 16 files |
| Evaluation scenarios | `npm run eval` | 45 of 45 scenarios, 72 of 72 assertions |
| Coverage sweep | `npx tsx scripts/coverage-sweep.ts` | 2,880 of 2,880 cells return three looks (4 style expressions × 36 occasion-formality pairs × 5 temperature bands × 2 conditions × 2 modesty levels) |
| Separates share | same sweep | 1,113 of 2,160 feminine looks (51.5%) use separates rather than one-pieces |
| Types | `npm run typecheck` | exit 0 |
| Production build | `npm run build` | exit 0 |

The sweep and export scripts rewrite files in `reports/` and `review/`.

---

## Repository Structure

```
vael/
├── src/
│   ├── app/                      # Next.js App Router & minimalist editorial UI
│   ├── components/               # Editorial cards, accordions, and look inspectors
│   └── core/
│       ├── domain/               # Canonical domain models (User, Visual, Fashion, Context)
│       ├── intelligence/         # Styling engine, scoring, and recommendation services
│       ├── knowledge/            # Garments, hairstyles, beards, occasions, climate rules
│       ├── persistence/          # Repository interfaces & in-memory datastore
│       └── services/             # High-level recommendation and feedback services
├── tests/
│   ├── evaluation/               # 45 Engineer-authored evaluation scenarios
│   └── golden-r12.test.ts        # Comprehensive golden suite & precedence proofs
├── review/                       # Exported profiles (1-17), CSV/JSON slices, scoring weights
├── reports/                      # Coverage sweep v3 CSV and results json
└── scripts/                      # Review export, sweep runners, and screenshot utilities
```

---

## Getting Started

### Prerequisites

- Node.js 20 or newer
- npm

### Installation

```bash
npm install
```

### Running Tests

```bash
npm test
```

### Running Fashion Knowledge Evaluation

```bash
npm run eval
```

### TypeScript Verification

```bash
npm run typecheck
```

### Production Build

```bash
npm run build
```

### Export Review Package

```bash
npm run export:review
```

---

## License

Proprietary — VAEL 2026.
