'use client';

import React, { useMemo } from 'react';
import * as THREE from 'three';
import { AvatarAppearance } from './types';
import { StudioMaterials } from './materials';
import { BODY, JOINTS, TORSO_PROFILE, makeLathe, mirror, segmentTransform } from './body-geometry';

interface MannequinProps {
  appearance: AvatarAppearance;
}

/** A capsule spanning two points (limbs). */
const Limb: React.FC<{ a: THREE.Vector3; b: THREE.Vector3; radius: number; material: THREE.Material }> = ({
  a,
  b,
  radius,
  material,
}) => {
  const { position, quaternion, length } = useMemo(() => segmentTransform(a, b), [a, b]);
  return (
    <mesh position={position} quaternion={quaternion} material={material} castShadow receiveShadow>
      <capsuleGeometry args={[radius, Math.max(0.001, length - radius), 8, 20]} />
    </mesh>
  );
};

/** Sphere band (theta from the crown) with an optional gap at the front (+z) for the face. */
function hairShell(radius: number, thetaEnd: number, faceGap: number): THREE.SphereGeometry {
  // SphereGeometry puts +z at phi = π/2.
  const phiStart = faceGap > 0 ? Math.PI / 2 + faceGap / 2 : 0;
  const phiLength = faceGap > 0 ? Math.PI * 2 - faceGap : Math.PI * 2;
  return new THREE.SphereGeometry(radius, 40, 24, phiStart, phiLength, 0, thetaEnd);
}

const Hair: React.FC<{ appearance: AvatarAppearance; material: THREE.Material }> = ({ appearance, material }) => {
  const r = BODY.headR;
  const len = appearance.hairLength;
  const textured = ['curly', 'coily', 'locs', 'braids', 'twists'].includes(appearance.hairTexture);

  const geos = useMemo(() => {
    const crown = hairShell(r * 1.06, Math.PI * (len === 'buzz' ? 0.36 : 0.3), 0);
    const wrap =
      len === 'buzz'
        ? hairShell(r * 1.025, Math.PI * 0.52, 2.0)
        : hairShell(r * (textured ? 1.12 : 1.065), Math.PI * (len === 'short' ? 0.54 : 0.6), 1.75);
    const dropLen = len === 'long' ? 0.36 : len === 'shoulder' ? 0.22 : len === 'medium' ? 0.1 : 0;
    // Back drape: open half-cylinder behind the neck (cylinder +z is theta = 0, so back is π).
    const drape =
      dropLen > 0
        ? new THREE.CylinderGeometry(r * 1.0, r * (textured ? 1.35 : 1.15), dropLen, 28, 1, true, Math.PI - 1.45, 2.9)
        : null;
    return { crown, wrap, drape, dropLen };
  }, [r, len, textured]);

  const curls = useMemo(() => {
    if (!textured || len === 'buzz') return [];
    const out: [number, number, number][] = [];
    for (let i = 0; i < 14; i++) {
      const phi = (i / 14) * Math.PI * 2;
      const theta = 0.35 + (i % 3) * 0.22;
      // Skip the face front.
      if (Math.cos(phi - Math.PI / 2) > 0.55 && theta > 0.5) continue;
      out.push([
        -Math.cos(phi) * Math.sin(theta) * r * 1.08,
        Math.cos(theta) * r * 1.08,
        Math.sin(phi) * Math.sin(theta) * r * 1.08,
      ]);
    }
    return out;
  }, [textured, len, r]);

  return (
    <group>
      <mesh geometry={geos.crown} material={material} castShadow />
      <mesh geometry={geos.wrap} material={material} castShadow />
      {geos.drape && (
        <mesh geometry={geos.drape} position={[0, -geos.dropLen / 2 - 0.005, -0.012]} material={material} castShadow />
      )}
      {curls.map((p, i) => (
        <mesh key={i} position={p} material={material}>
          <sphereGeometry args={[r * 0.3, 12, 10]} />
        </mesh>
      ))}
    </group>
  );
};

const FacialHair: React.FC<{ style?: string; material: THREE.Material }> = ({ style, material }) => {
  const r = BODY.headR;
  const s = (style || '').toLowerCase();
  const geo = useMemo(() => {
    if (!s || s.includes('clean')) return null;
    if (s.includes('mous')) return null;
    const full = s.includes('full') || s.includes('medium');
    // Lower-face band, front only.
    return new THREE.SphereGeometry(
      r * (full ? 1.07 : 1.015),
      32,
      12,
      Math.PI / 2 - 1.25,
      2.5,
      Math.PI * 0.6,
      Math.PI * (full ? 0.3 : 0.24),
    );
  }, [s, r]);

  return (
    <group>
      {geo && <mesh geometry={geo} material={material} />}
      {(s.includes('mous') || s.includes('full') || s.includes('medium') || s.includes('short')) && (
        <mesh position={[0, -0.032, r * 0.93]} rotation={[0, 0, Math.PI / 2]} material={material}>
          <capsuleGeometry args={[0.008, 0.035, 4, 8]} />
        </mesh>
      )}
    </group>
  );
};

export const Mannequin: React.FC<MannequinProps> = ({ appearance }) => {
  const mannequinMat = useMemo(
    () => StudioMaterials.createMannequinMaterial(appearance.skinTone),
    [appearance.skinTone],
  );
  const hairMat = useMemo(() => StudioMaterials.createHairMaterial(appearance.hairColor), [appearance.hairColor]);
  const pedestalMat = useMemo(() => StudioMaterials.createPedestalMaterial(), []);

  const torsoGeo = useMemo(() => {
    const pts = [new THREE.Vector2(0, BODY.crotchY - 0.01), ...TORSO_PROFILE.map(([r, y]) => new THREE.Vector2(r, y))];
    return makeLathe(pts, 64);
  }, []);

  const sides = [1, -1] as const;

  return (
    <group position={[0, -0.9, 0]}>
      {/* Pedestal */}
      <mesh position={[0, 0.015, 0]} material={pedestalMat} receiveShadow>
        <cylinderGeometry args={[0.55, 0.6, 0.03, 64]} />
      </mesh>

      {/* Torso */}
      <mesh geometry={torsoGeo} scale={[1, 1, BODY.depth]} material={mannequinMat} castShadow receiveShadow />

      {sides.map((side) => (
        <group key={side}>
          {/* Deltoid */}
          <mesh position={mirror(JOINTS.shoulder, side)} scale={[1, 0.95, 0.82]} material={mannequinMat} castShadow>
            <sphereGeometry args={[0.056, 24, 18]} />
          </mesh>
          {/* Arm */}
          <Limb a={mirror(JOINTS.shoulder, side)} b={mirror(JOINTS.elbow, side)} radius={0.037} material={mannequinMat} />
          <Limb a={mirror(JOINTS.elbow, side)} b={mirror(JOINTS.wrist, side)} radius={0.03} material={mannequinMat} />
          {/* Hand */}
          <mesh
            position={mirror(JOINTS.wrist, side).add(new THREE.Vector3(0.004 * side, -0.05, 0.004))}
            scale={[0.55, 1.25, 0.9]}
            material={mannequinMat}
            castShadow
          >
            <sphereGeometry args={[0.04, 18, 14]} />
          </mesh>
          {/* Leg */}
          <Limb a={mirror(JOINTS.hip, side)} b={mirror(JOINTS.knee, side)} radius={0.064} material={mannequinMat} />
          <Limb a={mirror(JOINTS.knee, side)} b={mirror(JOINTS.ankle, side)} radius={0.044} material={mannequinMat} />
          {/* Foot */}
          <mesh
            position={[JOINTS.ankle.x * side, 0.045, 0.04]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[1, 1, 0.75]}
            material={mannequinMat}
            castShadow
          >
            <capsuleGeometry args={[0.034, 0.12, 6, 14]} />
          </mesh>
        </group>
      ))}

      {/* Neck */}
      <mesh position={[0, 1.52, 0]} material={mannequinMat} castShadow>
        <cylinderGeometry args={[0.046, 0.056, 0.11, 28]} />
      </mesh>

      {/* Head (slightly ovoid) with hair and facial hair in the same scaled frame */}
      <group position={[0, BODY.headY, 0]} scale={[0.9, 1.1, 0.97]}>
        <mesh material={mannequinMat} castShadow>
          <sphereGeometry args={[BODY.headR, 40, 32]} />
        </mesh>
        {/* Nose bridge: a soft cue for which way the figure faces */}
        <mesh position={[0, -0.012, BODY.headR * 0.97]} scale={[0.5, 1.4, 0.7]} material={mannequinMat}>
          <sphereGeometry args={[0.014, 12, 10]} />
        </mesh>
        <Hair appearance={appearance} material={hairMat} />
        <FacialHair style={appearance.facialHairStyle} material={hairMat} />
      </group>
    </group>
  );
};
