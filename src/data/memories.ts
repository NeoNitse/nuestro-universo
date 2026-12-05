import * as THREE from 'three';
import { GALAXY_CONFIG } from '../config/galaxyConfig';

export interface PolarCoordinate {
  readonly radius: number;
  readonly angle: number;
  readonly y: number;
}

export interface PhotoMemory {
  readonly id: string;
  readonly imagePath: string;
  readonly caption: string;
  readonly dedication: string;
  readonly polar: PolarCoordinate;
}

export interface FloatingPhraseData {
  readonly text: string;
  readonly polar: PolarCoordinate;
  readonly scale: number;
}

function createArmPolar(
  branchIndex: 0 | 1 | 2 | 3,
  radius: number,
  angleOffset: number,
  y: number
): PolarCoordinate {
  const { innerRadius, outerRadius, branches, spin } = GALAXY_CONFIG.galaxy;
  const normalizedR = THREE.MathUtils.clamp(
    (radius - innerRadius) / (outerRadius - innerRadius),
    0,
    1
  );
  const baseBranchAngle = (branchIndex / branches) * Math.PI * 2;
  const logSpinAngle = Math.log(1.0 + normalizedR * 4.4) * spin;
  const organicWave = Math.sin(normalizedR * 9.5 + branchIndex * 1.57) * 0.09;

  return {
    radius,
    angle: baseBranchAngle + logSpinAngle + organicWave + angleOffset,
    y,
  };
}

export function resolvePublicAssetPath(relativePath: string): string {
  const cleanRelative = relativePath.replace(/^\.?\//, '');
  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${normalizedBase}${cleanRelative}`;
}

export function polarToCartesian(
  polar: PolarCoordinate,
  target = new THREE.Vector3()
): THREE.Vector3 {
  return target.set(
    Math.cos(polar.angle) * polar.radius,
    polar.y,
    Math.sin(polar.angle) * polar.radius
  );
}

export const PHOTO_MEMORIES: readonly PhotoMemory[] = [
  // Brazo 0: interior, medio, exterior
  {
    id: 'memory-01',
    imagePath: './photos/recuerdo-01.webp',
    caption: 'Su sonrisa',
    dedication: 'Basta verla sonreír un segundo para que todo en mi mundo cobre sentido.',
    polar: createArmPolar(0, 5.2, 0.0, 0.24),
  },
  {
    id: 'memory-02',
    imagePath: './photos/recuerdo-02.webp',
    caption: 'Siempre usted',
    dedication: 'En cualquier tiempo y en cualquier destino, mi elección siempre será usted.',
    polar: createArmPolar(0, 9.6, -0.03, -0.22),
  },
  {
    id: 'memory-03',
    imagePath: './photos/recuerdo-03.webp',
    caption: 'Tan hermosa',
    dedication: 'Hay una luz única en usted que ni mil estrellas juntas podrían igualar.',
    polar: createArmPolar(0, 14.2, 0.03, 0.2),
  },

  // Brazo 1: interior, medio, exterior
  {
    id: 'memory-04',
    imagePath: './photos/recuerdo-04.webp',
    caption: 'Usted brilla más que el árbol',
    dedication: 'Perderme en sus ojos sigue siendo la forma más bonita de encontrar calma.',
    polar: createArmPolar(1, 5.8, 0.02, -0.24),
  },
  {
    id: 'memory-05',
    imagePath: './photos/recuerdo-05.webp',
    caption: 'Mi universo',
    dedication: 'Desde que coincidimos, cada rincón de mi cielo lleva su nombre.',
    polar: createArmPolar(1, 10.3, 0.03, 0.25),
  },
  {
    id: 'memory-06',
    imagePath: './photos/recuerdo-06.webp',
    caption: 'Qué preciosa',
    dedication: 'Admirarla de cerca es confirmar que la belleza más real existe en usted.',
    polar: createArmPolar(1, 14.9, -0.03, -0.2),
  },

  // Brazo 2: interior, medio, exterior
  {
    id: 'memory-07',
    imagePath: './photos/recuerdo-07.webp',
    caption: 'Mi favorita',
    dedication: 'Entre millones de instantes posibles, cualquiera junto a usted es mi preferido.',
    polar: createArmPolar(2, 5.5, -0.02, 0.26),
  },
  {
    id: 'memory-08',
    imagePath: './photos/recuerdo-08.webp',
    caption: 'Usted y yo',
    dedication: 'Dos caminos que se encontraron para construir su propia constelación.',
    polar: createArmPolar(2, 9.9, -0.03, -0.24),
  },
  {
    id: 'memory-09',
    imagePath: './photos/recuerdo-09.webp',
    caption: 'Mi bubucita',
    dedication: 'A su lado hasta el momento más sencillo se vuelve inolvidable.',
    polar: createArmPolar(2, 14.5, 0.03, 0.22),
  },

  // Brazo 3: interior, medio, exterior
  {
    id: 'memory-10',
    imagePath: './photos/recuerdo-10.webp',
    caption: 'Mi alegría',
    dedication: 'Gracias por regalarle tanta paz y tanta dicha a mis días.',
    polar: createArmPolar(3, 6.2, 0.02, -0.25),
  },
  {
    id: 'memory-11',
    imagePath: './photos/recuerdo-11.webp',
    caption: 'A su lado',
    dedication: 'Caminar de su mano es el privilegio más grande que guardo en el alma.',
    polar: createArmPolar(3, 10.7, 0.03, 0.24),
  },
  {
    id: 'memory-12',
    imagePath: './photos/recuerdo-12.webp',
    caption: 'Usted con la suegra',
    dedication: 'Dos mujeres maravillosas compartiendo un recuerdo que atesoro de corazón.',
    polar: createArmPolar(3, 15.3, -0.03, -0.22),
  },
];

export const FLOATING_PHRASES: readonly FloatingPhraseData[] = [
  {
    text: 'Usted es mi universo',
    polar: createArmPolar(0, 7.4, 0.56, 0.44),
    scale: 1.04,
  },
  {
    text: 'Siempre usted',
    polar: createArmPolar(0, 12.0, 0.48, -0.38),
    scale: 1.0,
  },
  {
    text: 'Con usted todo brilla',
    polar: createArmPolar(0, 16.6, 0.42, 0.3),
    scale: 1.06,
  },
  {
    text: 'A su lado todo es mejor',
    polar: createArmPolar(1, 7.8, 0.56, -0.42),
    scale: 1.02,
  },
  {
    text: 'Su sonrisa lo ilumina todo',
    polar: createArmPolar(1, 12.5, 0.48, 0.44),
    scale: 0.98,
  },
  {
    text: 'Qué suerte coincidir con usted',
    polar: createArmPolar(1, 16.9, 0.4, -0.28),
    scale: 1.04,
  },
  {
    text: 'Me encanta verla feliz',
    polar: createArmPolar(2, 7.6, 0.56, -0.4),
    scale: 1.0,
  },
  {
    text: 'Usted hace mejores mis días',
    polar: createArmPolar(2, 12.2, 0.48, 0.42),
    scale: 1.04,
  },
  {
    text: 'Mi lugar favorito es usted',
    polar: createArmPolar(2, 16.7, 0.42, 0.32),
    scale: 1.0,
  },
  {
    text: 'Gracias por estar en mi vida',
    polar: createArmPolar(3, 8.1, 0.56, 0.42),
    scale: 1.04,
  },
  {
    text: 'Cada momento con usted vale oro',
    polar: createArmPolar(3, 12.8, 0.48, -0.42),
    scale: 1.02,
  },
  {
    text: 'Nuestro propio universo',
    polar: createArmPolar(3, 17.1, 0.4, 0.28),
    scale: 1.05,
  },
];
