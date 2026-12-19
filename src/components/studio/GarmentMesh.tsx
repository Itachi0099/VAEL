'use client';

import React, { useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import { Garment } from '../../core/domain';
import { StudioSlotType } from './types';
import { StudioMaterials } from './materials';
import { mapGarmentToArchetype, ArchetypeId } from './archetype-mapper';
import {
  BODY,
  JOINTS,
  easeForFit,
  lerpPoint,
  makeLathe,
  mirror,
  segmentTransform,
  shellProfile,
  torsoRadiusAt,
} from './body-geometry';

interface GarmentMeshProps {
  slotType: StudioSlotType;
  garment: Garment;
  isSelected?: boolean;
  onSelect?: (slotType: StudioSlotType) => void;
}

const SIDES = [1, -1] as const;

/** Tapered open tube between two points (sleeves, trouser legs). */
const Tube: React.FC<{
  a: THREE.Vector3;
  b: THREE.Vector3;
  rTop: number;
  rBottom: number;
  material: THREE.Material;
  closed?: boolean;
}> = ({ a, b, rTop, rBottom, material, closed = false }) => {
  const { position, quaternion, length } = useMemo(() => segmentTransform(b, a), [a, b]);
  // segmentTransform(b, a) points +y from b to a, so cylinder radiusTop sits at `a`.
  return (
    <mesh position={position} quaternion={quaternion} material={material} castShadow receiveShadow>
      <cylinderGeometry args={[rTop, rBottom, length, 32, 1, !closed]} />
    </mesh>
  );
};

/** Torso shell from a lathe profile, flattened front-to-back like the body. */
const Shell: React.FC<{ points: THREE.Vector2[]; material: THREE.Material; frontGap?: number; depth?: number }> = ({
  points,
  material,
  frontGap = 0,
  depth = BODY.depth,
}) => {
  const geo = useMemo(() => makeLathe(points, 64, frontGap), [points, frontGap]);
  return <mesh geometry={geo} scale={[1, 1, depth]} material={material} castShadow receiveShadow />;
};

type SleeveLength = 'none' | 'short' | 'elbow' | 'long';

const Sleeves: React.FC<{
  length: SleeveLength;
  ease: number;
  material: THREE.Material;
  flare?: number;
  /** Extra length past the wrist (coats). */
  overhang?: number;
}> = ({ length, ease, material, flare = 0, overhang = 0 }) => {
  if (length === 'none') return null;
  return (
    <>
      {SIDES.map((side) => {
        const s = mirror(JOINTS.shoulder, side);
        const e = mirror(JOINTS.elbow, side);
        const w = mirror(JOINTS.wrist, side);
        const upperEnd = length === 'short' ? lerpPoint(s, e, 0.5) : e;
        const wristEnd = lerpPoint(e, w, 1 + overhang);
        return (
          <group key={side}>
            {/* Shoulder cap hides the join between body shell and sleeve */}
            <mesh position={s} scale={[1, 0.95, 0.85]} material={material} castShadow>
              <sphereGeometry args={[0.058 + ease, 24, 18]} />
            </mesh>
            <Tube a={s} b={upperEnd} rTop={0.046 + ease} rBottom={0.043 + ease * 0.9} material={material} />
            {length === 'long' && (
              <Tube a={e} b={wristEnd} rTop={0.043 + ease * 0.9} rBottom={0.036 + ease * 0.7 + flare} material={material} />
            )}
            {length === 'elbow' && (
              <Tube a={e} b={lerpPoint(e, w, 0.35)} rTop={0.043 + ease * 0.9} rBottom={0.04 + ease * 0.8} material={material} />
            )}
          </group>
        );
      })}
    </>
  );
};

/** Neckline ring (crew / turtle / collar). */
const Neckline: React.FC<{ kind: 'crew' | 'turtle' | 'collar' | 'hood'; ease: number; material: THREE.Material }> = ({
  kind,
  ease,
  material,
}) => {
  if (kind === 'turtle') {
    return (
      <mesh position={[0, 1.52, 0]} material={material} castShadow>
        <cylinderGeometry args={[0.058, 0.07 + ease * 0.5, 0.09, 32, 1, true]} />
      </mesh>
    );
  }
  if (kind === 'collar') {
    // Shirt collar: a short flared band that opens at the front.
    return (
      <mesh position={[0, 1.5, 0]} rotation={[-0.12, 0, 0]} material={material} castShadow>
        <cylinderGeometry args={[0.068, 0.082, 0.05, 32, 1, true, 0.35, Math.PI * 2 - 0.7]} />
      </mesh>
    );
  }
  if (kind === 'hood') {
    return (
      <mesh position={[0, 1.49, -0.035]} rotation={[0.35, 0, 0]} scale={[1, 0.7, 1]} material={material} castShadow>
        <torusGeometry args={[0.085, 0.035, 14, 36]} />
      </mesh>
    );
  }
  return (
    <mesh position={[0, 1.485, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, BODY.depth + 0.1, 1]} material={material}>
      <torusGeometry args={[0.078, 0.008, 10, 36]} />
    </mesh>
  );
};

/** Trousers / shorts / jumpsuit legs with a seat that bridges into the torso. */
const Legs: React.FC<{
  ease: number;
  hemY: number;
  bottomR: number;
  material: THREE.Material;
  riseY?: number;
  cuff?: boolean;
}> = ({ ease, hemY, bottomR, material, riseY = 1.06, cuff = false }) => {
  const seat = useMemo(() => shellProfile(BODY.crotchY - 0.03, riseY, ease + 0.006, { steps: 8 }), [ease, riseY]);
  return (
    <>
      <Shell points={seat} material={material} />
      {SIDES.map((side) => {
        const top = new THREE.Vector3(BODY.legX * side, 0.93, 0);
        const knee = mirror(JOINTS.knee, side);
        const ankle = mirror(JOINTS.ankle, side);
        const hem = hemY >= BODY.kneeY
          ? lerpPoint(top, knee, (0.93 - hemY) / (0.93 - BODY.kneeY))
          : lerpPoint(knee, ankle, (BODY.kneeY - hemY) / (BODY.kneeY - BODY.ankleY));
        return (
          <group key={side}>
            <Tube a={top} b={hem} rTop={0.082 + ease} rBottom={bottomR} material={material} />
            {cuff && (
              <mesh position={hem} rotation={[Math.PI / 2, 0, 0]} material={material}>
                <torusGeometry args={[bottomR, 0.011, 10, 24]} />
              </mesh>
            )}
          </group>
        );
      })}
    </>
  );
};

/** Flared skirt lathe (skirts, dresses, gowns). */
function skirtProfile(topY: number, hemY: number, topR: number, hemR: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = topY + (hemY - topY) * t;
    // Ease-out curve: follows the hip, then falls into the flare.
    const hipFollow = Math.max(torsoRadiusAt(Math.max(y, BODY.crotchY)) + 0.012, 0);
    const flare = topR + (hemR - topR) * Math.pow(t, 1.4);
    pts.push(new THREE.Vector2(Math.max(hipFollow, flare), y));
  }
  return pts;
}

export const GarmentMesh: React.FC<GarmentMeshProps> = ({ slotType, garment, isSelected = false, onSelect }) => {
  const materialType = useMemo(() => {
    const mat = (garment.material || '').toLowerCase();
    if (mat.includes('wool') || mat.includes('cashmere') || mat.includes('flannel') || mat.includes('tweed')) return 'wool';
    if (mat.includes('silk') || mat.includes('satin') || mat.includes('viscose')) return 'silk';
    if (mat.includes('leather') || mat.includes('calfskin') || mat.includes('suede')) return 'leather';
    if (mat.includes('linen')) return 'linen';
    if (mat.includes('gore-tex') || mat.includes('nylon') || mat.includes('membrane')) return 'technical';
    return 'cotton';
  }, [garment.material]);

  const garmentMat = useMemo(() => {
    const hex = garment.color?.hex || '#2b2b2b';
    const mat = StudioMaterials.createGarmentMaterial(hex, materialType, garment.structure);
    if (isSelected) {
      mat.emissive = new THREE.Color('#3a3a3a');
    }
    return mat;
  }, [garment.color?.hex, materialType, garment.structure, isSelected]);

  const soleMat = useMemo(() => StudioMaterials.createGarmentMaterial('#ecebe6', 'cotton'), []);

  const handleClick = (e: any) => {
    e.stopPropagation();
    if (onSelect) onSelect(slotType);
  };

  const archetype: ArchetypeId = useMemo(() => mapGarmentToArchetype(garment), [garment]);
  const fit = garment.fit;
  const ease = easeForFit(fit);
  const boxy = fit === 'boxy' || fit === 'oversized';

  const content = (() => {
    switch (slotType) {
      case 'top': {
        const hemY = boxy ? 0.86 : archetype === 'knit' || archetype === 'hoodie' ? 0.88 : 0.9;
        if (archetype === 'tank-camisole') {
          return (
            <>
              <Shell points={shellProfile(hemY, 1.37, ease * 0.6)} material={garmentMat} />
              {SIDES.map((side) => (
                <mesh key={side} position={[0.1 * side, 1.42, 0.01]} rotation={[0.15, 0, 0.12 * side]} material={garmentMat}>
                  <boxGeometry args={[0.012, 0.1, 0.012]} />
                </mesh>
              ))}
            </>
          );
        }
        const sleeve: SleeveLength = archetype === 'tee' || archetype === 'polo' ? 'short' : 'long';
        const neck =
          archetype === 'hoodie' ? 'hood' : archetype === 'shirt' || archetype === 'polo' ? 'collar' : 'crew';
        return (
          <>
            <Shell points={shellProfile(hemY, 1.47, ease, { boxy })} material={garmentMat} />
            <Sleeves length={sleeve} ease={ease * 0.7} material={garmentMat} flare={archetype === 'blouse' ? 0.018 : 0} />
            <Neckline kind={neck} ease={ease} material={garmentMat} />
          </>
        );
      }

      case 'bottom': {
        if (archetype === 'skirt') {
          return <Shell points={skirtProfile(1.07, 0.44, 0.148, 0.27)} material={garmentMat} depth={0.82} />;
        }
        if (archetype === 'shorts') {
          return <Legs ease={ease} hemY={0.66} bottomR={0.088 + ease} material={garmentMat} />;
        }
        const bottomR =
          archetype === 'trousers-wide'
            ? 0.1
            : archetype === 'sweatpants'
              ? 0.05
              : archetype === 'trousers-slim'
                ? 0.052
                : 0.062;
        return (
          <>
            <Legs
              ease={ease}
              hemY={0.075}
              bottomR={bottomR + ease * 0.4}
              material={garmentMat}
              cuff={archetype === 'sweatpants'}
            />
            {archetype === 'cargo' &&
              SIDES.map((side) => (
                <mesh key={side} position={[(BODY.legX + 0.08) * side, 0.66, 0]} material={garmentMat} castShadow>
                  <boxGeometry args={[0.02, 0.1, 0.08]} />
                </mesh>
              ))}
          </>
        );
      }

      case 'one-piece': {
        if (archetype === 'jumpsuit') {
          return (
            <>
              <Shell points={shellProfile(1.0, 1.47, ease)} material={garmentMat} />
              <Legs ease={ease} hemY={0.075} bottomR={0.075 + ease} material={garmentMat} riseY={1.04} />
              <Sleeves length="short" ease={ease * 0.7} material={garmentMat} />
              <Neckline kind="collar" ease={ease} material={garmentMat} />
            </>
          );
        }
        const gown = archetype === 'evening-gown';
        return (
          <>
            <Shell points={shellProfile(1.02, gown ? 1.4 : 1.47, ease * 0.6)} material={garmentMat} />
            <Shell
              points={skirtProfile(1.04, gown ? 0.05 : 0.42, torsoRadiusAt(1.04) + ease, gown ? 0.36 : 0.26)}
              material={garmentMat}
              depth={0.84}
            />
            {!gown && <Sleeves length="short" ease={ease * 0.6} material={garmentMat} />}
          </>
        );
      }

      case 'outerwear': {
        const outerEase = ease + 0.03;
        if (archetype === 'coat') {
          return (
            <>
              <Shell
                points={shellProfile(0.46, 1.47, outerEase, { boxy: true, flare: 0.11, flareFromY: BODY.hipY, steps: 18 })}
                material={garmentMat}
                frontGap={0.42}
              />
              <Sleeves length="long" ease={outerEase * 0.75} material={garmentMat} overhang={0.06} />
              {/* Notched collar standing around the neck, open at the front */}
              <mesh position={[0, 1.49, 0]} scale={[1, 1, BODY.depth + 0.12]} material={garmentMat} castShadow>
                <cylinderGeometry args={[0.09, 0.115, 0.06, 40, 1, true, 0.5, Math.PI * 2 - 1.0]} />
              </mesh>
            </>
          );
        }
        if (archetype === 'blazer') {
          return (
            <>
              <Shell
                points={shellProfile(0.84, 1.47, outerEase * 0.75, { flare: 0.05, steps: 16 })}
                material={garmentMat}
                frontGap={0.36}
              />
              <Sleeves length="long" ease={outerEase * 0.6} material={garmentMat} />
              <mesh position={[0, 1.485, 0]} scale={[1, 1, BODY.depth + 0.12]} material={garmentMat} castShadow>
                <cylinderGeometry args={[0.085, 0.105, 0.045, 40, 1, true, 0.45, Math.PI * 2 - 0.9]} />
              </mesh>
            </>
          );
        }
        // Bomber / jacket: closed, ribbed hem band.
        return (
          <>
            <Shell points={shellProfile(0.93, 1.47, outerEase, { boxy: true })} material={garmentMat} />
            <mesh position={[0, 0.94, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, BODY.depth, 1]} material={garmentMat}>
              <torusGeometry args={[torsoRadiusAt(0.94) + outerEase - 0.004, 0.014, 10, 48]} />
            </mesh>
            <Sleeves length="long" ease={outerEase * 0.75} material={garmentMat} />
            <Neckline kind="turtle" ease={outerEase} material={garmentMat} />
          </>
        );
      }

      case 'footwear': {
        return (
          <>
            {SIDES.map((side) => {
              const x = JOINTS.ankle.x * side;
              const heel = archetype === 'heels';
              const flat = archetype === 'flat-shoe' || archetype === 'sandals';
              return (
                <group key={side} position={[x, 0, 0]}>
                  <group position={[0, heel ? 0.065 : 0.042, 0.042]} rotation={[heel ? -0.32 : 0, 0, 0]}>
                    <mesh rotation={[Math.PI / 2, 0, 0]} scale={[1.08, 1, flat ? 0.5 : 0.82]} material={garmentMat} castShadow>
                      <capsuleGeometry args={[0.038, 0.13, 6, 16]} />
                    </mesh>
                  </group>
                  {archetype === 'sneakers' && (
                    <mesh position={[0, 0.014, 0.042]} rotation={[Math.PI / 2, 0, 0]} scale={[1.15, 1, 0.35]} material={soleMat}>
                      <capsuleGeometry args={[0.04, 0.14, 6, 16]} />
                    </mesh>
                  )}
                  {heel && (
                    <mesh position={[0, 0.035, -0.035]} material={garmentMat} castShadow>
                      <cylinderGeometry args={[0.007, 0.011, 0.07, 12]} />
                    </mesh>
                  )}
                  {archetype === 'boots' && (
                    <mesh position={[0, 0.15, -0.004]} material={garmentMat} castShadow>
                      <cylinderGeometry args={[0.053, 0.05, 0.2, 24, 1, true]} />
                    </mesh>
                  )}
                </group>
              );
            })}
          </>
        );
      }

      case 'accessory': {
        if (archetype === 'bag') {
          const hand = mirror(JOINTS.wrist, -1);
          return (
            <group position={[hand.x - 0.03, hand.y - 0.17, hand.z + 0.02]}>
              <RoundedBox args={[0.07, 0.2, 0.26]} radius={0.02} smoothness={4} material={garmentMat} castShadow />
              <mesh position={[0, 0.12, 0]} rotation={[0, Math.PI / 2, 0]} material={garmentMat}>
                <torusGeometry args={[0.06, 0.007, 8, 24, Math.PI]} />
              </mesh>
            </group>
          );
        }
        if (archetype === 'eyewear') {
          return (
            <group position={[0, BODY.headY + 0.012, BODY.headR * 0.92]}>
              {SIDES.map((side) => (
                <mesh key={side} position={[0.034 * side, 0, 0]} material={garmentMat}>
                  <torusGeometry args={[0.022, 0.0045, 8, 24]} />
                </mesh>
              ))}
            </group>
          );
        }
        if (archetype === 'scarf') {
          return (
            <>
              <mesh position={[0, 1.49, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, BODY.depth + 0.15, 1]} material={garmentMat} castShadow>
                <torusGeometry args={[0.08, 0.028, 14, 36]} />
              </mesh>
              <mesh position={[0.05, 1.33, 0.12]} rotation={[0.1, 0, 0.05]} material={garmentMat} castShadow>
                <boxGeometry args={[0.07, 0.28, 0.018]} />
              </mesh>
            </>
          );
        }
        if (archetype === 'jewelry') {
          return (
            <mesh position={[0, 1.44, 0.02]} rotation={[Math.PI / 2 - 0.25, 0, 0]} scale={[1, BODY.depth + 0.25, 1]} material={garmentMat}>
              <torusGeometry args={[0.1, 0.005, 8, 40]} />
            </mesh>
          );
        }
        // Belt (and small accessories): a band at the waistband.
        return (
          <mesh position={[0, 1.04, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, BODY.depth, 1]} material={garmentMat}>
            <torusGeometry args={[torsoRadiusAt(1.04) + 0.024, 0.012, 8, 48]} />
          </mesh>
        );
      }

      default:
        return null;
    }
  })();

  return (
    <group position={[0, -0.9, 0]} onClick={handleClick}>
      {content}
    </group>
  );
};
