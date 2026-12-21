import { ImageResponse } from 'next/og';
import { decodeLook } from '@/lib/share-codec';
import { CATEGORY_LABEL, TEMPERATURE_LABEL, CONDITION_LABEL, TIER_META, sortByCategory } from '@/components/share/look-meta';

// Uses ImageResponse's bundled default font only — nothing is fetched at runtime.

export const alt = 'A look styled by VAEL';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const INK = '#121212';
const PAPER = '#fafaf9';
const MUTED = '#8a8a86';
const RULE = '#2a2a2a';

/** Drop the catalog's "(Colorway)" suffix and cap length for one-line layout. */
function shortName(name: string): string {
  const base = name.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  return base.length > 34 ? `${base.slice(0, 33).trimEnd()}…` : base;
}

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const look = decodeLook(token);

  if (!look) {
    return new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            background: INK,
            color: PAPER,
          }}
        >
          <div style={{ fontSize: 96, letterSpacing: 36, display: 'flex' }}>VAEL</div>
          <div style={{ fontSize: 24, color: MUTED, marginTop: 24, letterSpacing: 6, display: 'flex' }}>
            PERSONAL STYLING, EXPLAINED.
          </div>
        </div>
      ),
      { ...size },
    );
  }

  const tier = TIER_META[look.tier];
  const garments = sortByCategory(look.garments).slice(0, 6);
  const overflow = look.garments.length - garments.length;

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: PAPER, color: INK }}>
        {/* Left column: identity */}
        <div
          style={{
            width: 430,
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            background: INK,
            color: PAPER,
            padding: '56px 52px',
          }}
        >
          <div style={{ display: 'flex', fontSize: 56, letterSpacing: 22 }}>VAEL</div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 20, color: MUTED, letterSpacing: 5 }}>{`LOOK ${tier.index}`}</div>
            <div style={{ display: 'flex', fontSize: 60, fontWeight: 700, letterSpacing: 2, marginTop: 10, lineHeight: 1.05 }}>
              {tier.label}
            </div>
            <div style={{ display: 'flex', fontSize: 30, marginTop: 28, lineHeight: 1.2 }}>{look.occasion.name}</div>
            <div style={{ display: 'flex', fontSize: 18, color: MUTED, marginTop: 14, letterSpacing: 2 }}>
              {`${TEMPERATURE_LABEL[look.temperatureLevel].toUpperCase()}  ·  ${CONDITION_LABEL[look.condition].toUpperCase()}`}
            </div>
          </div>
        </div>

        {/* Right column: typographic garment list */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '56px 60px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 16,
              letterSpacing: 4,
              color: MUTED,
              paddingBottom: 16,
              borderBottom: `2px solid ${RULE}`,
            }}
          >
            <span>OUTFIT COMPOSITION</span>
            <span>{`${look.garments.length} PIECES`}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center' }}>
            {garments.map((g, i) => (
              <div
                key={g.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  height: 58,
                  borderBottom: i === garments.length - 1 ? 'none' : '1px solid #e2e2df',
                }}
              >
                <span style={{ display: 'flex', width: 132, fontSize: 14, letterSpacing: 3, color: MUTED }}>
                  {CATEGORY_LABEL[g.category]}
                </span>
                <span
                  style={{
                    display: 'flex',
                    width: 18,
                    height: 18,
                    marginRight: 16,
                    background: g.color.hex ?? PAPER,
                    border: '1px solid #c9c9c5',
                  }}
                />
                <span style={{ display: 'flex', flex: 1, fontSize: 26, whiteSpace: 'nowrap', overflow: 'hidden' }}>
                  {shortName(g.name)}
                </span>
              </div>
            ))}
            {overflow > 0 && (
              <div style={{ display: 'flex', fontSize: 18, color: MUTED, marginTop: 10, letterSpacing: 2 }}>
                {`+ ${overflow} MORE`}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', fontSize: 16, letterSpacing: 4, color: MUTED }}>
            GET LOOKS FOR YOU — VAEL
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
