import * as THREE from 'three';
import type { AnimationState } from '../shared/types';

type SpriteKind = 'heart' | 'sparkle' | 'zzz' | 'tear' | 'bolt' | 'dot' | 'confetti';

interface ActiveParticle {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  baseScale: number;
  swayPhase: number;
}

function makePixelTexture(pattern: string[], palette: Record<string, string>): THREE.CanvasTexture {
  const h = pattern.length;
  const w = pattern[0].length;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = pattern[y][x];
      if (ch === '.' || !palette[ch]) continue;
      ctx.fillStyle = palette[ch];
      ctx.fillRect(x, y, 1, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const PATTERNS: Record<SpriteKind, { grid: string[]; palette: Record<string, string> }> = {
  heart: {
    grid: [
      '.rr.rr.',
      'rprrprr',
      'rpppppr',
      '.rpppr.',
      '..rpr..',
      '...r...',
    ],
    palette: { r: '#e85b8e', p: '#ff9ec4' },
  },
  sparkle: {
    grid: [
      '..w..',
      '..y..',
      'wywwy',
      '..y..',
      '..w..',
    ],
    palette: { w: '#ffffff', y: '#ffe680' },
  },
  zzz: {
    grid: [
      'bbbb',
      '..b.',
      '.b..',
      'bbbb',
    ],
    palette: { b: '#c7d2fe' },
  },
  tear: {
    grid: [
      '.b.',
      'bcb',
      'bbb',
      '.b.',
    ],
    palette: { b: '#60a5fa', c: '#dbeafe' },
  },
  bolt: {
    grid: [
      '..yy',
      '.yg.',
      'yyyy',
      '..g.',
      '.y..',
    ],
    palette: { y: '#a7f3d0', g: '#34d399' },
  },
  dot: {
    grid: [
      '.ww.',
      'wwww',
      'wwww',
      '.ww.',
    ],
    palette: { w: '#e4e4e7' },
  },
  confetti: {
    grid: [
      'ab',
      'ba',
    ],
    palette: { a: '#f9a8d4', b: '#fde68a' },
  },
};

export class MoodParticles {
  readonly group = new THREE.Group();
  private textures = new Map<SpriteKind, THREE.CanvasTexture>();
  private particles: ActiveParticle[] = [];
  private spawnAccum = 0;
  private enabled = true;

  constructor() {
    (Object.keys(PATTERNS) as SpriteKind[]).forEach((k) => {
      this.textures.set(k, makePixelTexture(PATTERNS[k].grid, PATTERNS[k].palette));
    });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clearAll();
  }

  clearAll(): void {
    for (const p of this.particles) {
      this.group.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.particles = [];
  }

  burst(kind: SpriteKind, count: number, originY = 7.5): void {
    if (!this.enabled) return;
    for (let i = 0; i < count; i++) {
      this.spawn(kind, (Math.random() - 0.5) * 9, originY + Math.random() * 2, (Math.random() - 0.5) * 7, true);
    }
  }

  private spawn(kind: SpriteKind, x: number, y: number, z: number, energetic = false): void {
    if (this.particles.length >= 22) return;
    const tex = this.textures.get(kind);
    if (!tex) return;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.95,
    });
    const sprite = new THREE.Sprite(mat);
    const scale = kind === 'confetti' ? 2.1 : kind === 'heart' ? 3.2 : 2.6;
    sprite.scale.set(scale, scale, 1);
    sprite.position.set(x, y, z);
    this.group.add(sprite);

    const vy = kind === 'tear' ? -4.5 - Math.random() * 1.8 : energetic ? 6 + Math.random() * 5 : 2.4 + Math.random() * 2.2;
    const vx = energetic ? (Math.random() - 0.5) * 8 : (Math.random() - 0.5) * 1.4;
    const vz = energetic ? (Math.random() - 0.5) * 6 : (Math.random() - 0.5) * 1.2;

    this.particles.push({
      sprite,
      vx,
      vy,
      vz,
      age: 0,
      maxAge: energetic ? 1.0 + Math.random() * 0.5 : 1.7 + Math.random() * 0.7,
      baseScale: scale,
      swayPhase: Math.random() * Math.PI * 2,
    });
  }

  update(dt: number, state: AnimationState): void {
    if (this.enabled) {
      this.spawnAccum += dt;
      if (state === 'HAPPY' && this.spawnAccum > 1.25) {
        this.spawnAccum = 0;
        this.spawn(Math.random() > 0.45 ? 'sparkle' : 'heart', (Math.random() - 0.5) * 10, 7, -4 + Math.random() * 4);
      } else if (state === 'SLEEPING' && this.spawnAccum > 1.35) {
        this.spawnAccum = 0;
        this.spawn('zzz', -1.5 + Math.random() * 3, 6.5, -5.5);
      } else if ((state === 'SAD' || state === 'VERY_SAD') && this.spawnAccum > (state === 'VERY_SAD' ? 1.3 : 2.2)) {
        this.spawnAccum = 0;
        this.spawn('tear', Math.random() > 0.5 ? 2.5 : -2.5, 2.2, -9.2);
      } else if (state === 'CHARGING' && this.spawnAccum > 0.75) {
        this.spawnAccum = 0;
        this.spawn('bolt', (Math.random() - 0.5) * 11, 1 + Math.random() * 5, (Math.random() - 0.5) * 8);
      } else if (state === 'THINKING' && this.spawnAccum > 0.65) {
        this.spawnAccum = 0;
        this.spawn('dot', (Math.random() - 0.5) * 4, 7.2, -5.5);
      } else if (state === 'CELEBRATION' && this.spawnAccum > 0.22) {
        this.spawnAccum = 0;
        this.spawn(Math.random() > 0.35 ? 'confetti' : 'sparkle', (Math.random() - 0.5) * 12, 6.5, (Math.random() - 0.5) * 8, true);
      } else if (state === 'CLICK_REACTION' && this.spawnAccum > 0.3) {
        this.spawnAccum = 0;
        this.spawn('heart', (Math.random() - 0.5) * 9, 6.8, -4 + Math.random() * 4, true);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.group.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const progress = p.age / p.maxAge;
      p.sprite.position.x += (p.vx + Math.sin(p.age * 4 + p.swayPhase) * 1.1) * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      p.sprite.material.opacity = progress < 0.2 ? progress / 0.2 : 1 - (progress - 0.2) / 0.8;
      const pop = progress < 0.15 ? 0.4 + (progress / 0.15) * 0.7 : 1.0 - progress * 0.25;
      p.sprite.scale.set(p.baseScale * pop, p.baseScale * pop, 1);
    }
  }

  dispose(): void {
    this.clearAll();
    this.textures.forEach((t) => t.dispose());
    this.textures.clear();
  }
}
