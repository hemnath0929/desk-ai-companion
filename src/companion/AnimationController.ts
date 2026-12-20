import * as THREE from 'three';
import type { AnimationState } from '../shared/types';

export interface AxolotlRig {
  root: THREE.Object3D;
  bodyb?: THREE.Object3D;
  body?: THREE.Object3D;
  head?: THREE.Object3D;
  gillTop?: THREE.Object3D;   // bone3
  gillRight?: THREE.Object3D; // bone2
  gillLeft?: THREE.Object3D;  // bone
  tail?: THREE.Object3D;
  tail2?: THREE.Object3D;
  legs: (THREE.Object3D | undefined)[]; // leg0..leg3
}

interface RestPose {
  pos: THREE.Vector3;
  rot: THREE.Euler;
}

interface PoseTarget {
  bodyY: number;
  bodyRotX: number;
  bodyRotY: number;
  bodyRotZ: number;
  headRotX: number;
  headRotY: number;
  headRotZ: number;
  gillTopX: number;
  gillSideY: number;
  tailRotY: number;
  tailRotX: number;
  tail2RotY: number;
  legFrontX: number;
  legBackX: number;
  legSpreadZ: number;
}

const ZERO_POSE: PoseTarget = {
  bodyY: 0,
  bodyRotX: 0,
  bodyRotY: 0,
  bodyRotZ: 0,
  headRotX: 0,
  headRotY: 0,
  headRotZ: 0,
  gillTopX: 0,
  gillSideY: 0,
  tailRotY: 0,
  tailRotX: 0,
  tail2RotY: 0,
  legFrontX: 0,
  legBackX: 0,
  legSpreadZ: 0,
};

/**
 * Procedural Animation State Machine for the Blockbench glTF Axolotl rig.
 * Forward direction of the model is -Z.
 * All 12 required states are driven smoothly using the real hierarchical pivot nodes.
 */
export class AnimationController {
  private rig: AxolotlRig;
  private rest = new Map<THREE.Object3D, RestPose>();
  private current: PoseTarget = { ...ZERO_POSE };
  private elapsed = 0;
  private stateTime = 0;
  private state: AnimationState = 'IDLE';
  private lookTarget = { yaw: 0, pitch: 0 }; // exact local radians
  private lookCurrent = { yaw: 0, pitch: 0 };
  private speed = 1.0;

  constructor(rig: AxolotlRig) {
    this.rig = rig;
    const allNodes = [
      rig.bodyb,
      rig.body,
      rig.head,
      rig.gillTop,
      rig.gillRight,
      rig.gillLeft,
      rig.tail,
      rig.tail2,
      ...rig.legs,
    ];
    for (const node of allNodes) {
      if (node) {
        this.rest.set(node, {
          pos: node.position.clone(),
          rot: node.rotation.clone(),
        });
      }
    }
  }

  setState(next: AnimationState): void {
    if (next !== this.state) {
      this.state = next;
      this.stateTime = 0;
    }
  }

  getState(): AnimationState {
    return this.state;
  }

  setSpeed(speed: number): void {
    this.speed = Math.max(0.4, Math.min(2.0, speed || 1.0));
  }

  setLookAngles(yawRad: number, pitchRad: number): void {
    this.lookTarget.yaw = Math.max(-1.05, Math.min(1.05, yawRad));
    this.lookTarget.pitch = Math.max(-0.62, Math.min(0.62, pitchRad));
  }

  update(rawDt: number): void {
    const dt = Math.min(0.05, rawDt) * this.speed;
    this.elapsed += dt;
    this.stateTime += dt;

    const dampLook = 1 - Math.exp(-8.5 * Math.min(0.05, rawDt));
    this.lookCurrent.yaw += (this.lookTarget.yaw - this.lookCurrent.yaw) * dampLook;
    this.lookCurrent.pitch += (this.lookTarget.pitch - this.lookCurrent.pitch) * dampLook;

    const t = this.elapsed;
    const st = this.stateTime;
    const target: PoseTarget = { ...ZERO_POSE };
    const lookYaw = this.lookCurrent.yaw;
    const lookPitch = this.lookCurrent.pitch;

    switch (this.state) {
      case 'IDLE': {
        target.bodyY = Math.sin(t * 2.0) * 0.9;
        target.bodyRotX = Math.sin(t * 1.4) * 0.04;
        target.bodyRotY = lookYaw * 0.24;
        target.bodyRotZ = Math.sin(t * 1.1) * 0.03;
        target.headRotX = lookPitch + Math.sin(t * 1.8) * 0.03;
        target.headRotY = lookYaw * 0.78;
        target.headRotZ = Math.sin(t * 0.9) * 0.03 - lookYaw * 0.1;
        target.gillTopX = Math.sin(t * 3.1) * 0.14;
        target.gillSideY = Math.sin(t * 3.1 + 0.5) * 0.18;
        target.tailRotY = Math.sin(t * 3.2) * 0.2 - lookYaw * 0.16;
        target.tail2RotY = Math.sin(t * 3.2 - 0.85) * 0.3;
        target.legFrontX = Math.sin(t * 2.0) * 0.18;
        target.legBackX = Math.sin(t * 2.0 + 1.4) * 0.16;
        target.legSpreadZ = 0.08 + Math.sin(t * 2.0) * 0.04;
        break;
      }

      case 'HAPPY': {
        const bounce = Math.abs(Math.sin(t * 4.2));
        target.bodyY = bounce * 2.4 - 0.3;
        target.bodyRotX = Math.sin(t * 4.2) * 0.07;
        target.bodyRotY = lookYaw * 0.26;
        target.bodyRotZ = Math.sin(t * 2.8) * 0.07;
        target.headRotX = lookPitch + Math.sin(t * 4.2) * 0.06;
        target.headRotY = lookYaw * 0.8 + Math.sin(t * 2.8) * 0.06;
        target.headRotZ = Math.sin(t * 2.8) * 0.09 - lookYaw * 0.1;
        target.gillTopX = 0.16 + Math.sin(t * 7.0) * 0.16;
        target.gillSideY = 0.2 + Math.sin(t * 7.0) * 0.2;
        target.tailRotY = Math.sin(t * 7.5) * 0.34 - lookYaw * 0.14;
        target.tail2RotY = Math.sin(t * 7.5 - 0.8) * 0.46;
        target.legFrontX = Math.sin(t * 8.4) * 0.3;
        target.legBackX = Math.sin(t * 8.4 + Math.PI) * 0.28;
        target.legSpreadZ = 0.2;
        break;
      }

      case 'SLEEPING': {
        target.bodyY = -1.6 + Math.sin(t * 1.1) * 0.35;
        target.bodyRotX = 0.05;
        target.bodyRotZ = 0.09;
        target.headRotX = -0.22 + Math.sin(t * 1.1) * 0.04;
        target.headRotY = -0.18;
        target.headRotZ = 0.22;
        target.gillTopX = -0.26 + Math.sin(t * 1.1) * 0.04;
        target.gillSideY = -0.28 + Math.sin(t * 1.1) * 0.05;
        target.tailRotY = 0.22 + Math.sin(t * 0.9) * 0.05;
        target.tail2RotY = 0.34;
        target.legFrontX = 0.45;
        target.legBackX = 0.55;
        target.legSpreadZ = 0.32;
        break;
      }

      case 'THINKING': {
        target.bodyY = Math.sin(t * 1.8) * 0.65;
        target.bodyRotY = Math.sin(t * 1.0) * 0.08 + lookYaw * 0.12;
        target.headRotX = 0.16 + Math.sin(t * 1.6) * 0.05;
        target.headRotY = 0.24 + lookYaw * 0.28 + Math.sin(t * 0.9) * 0.1;
        target.headRotZ = 0.26;
        target.gillTopX = 0.1 + Math.sin(t * 4.0) * 0.1;
        target.gillSideY = Math.sin(t * 2.4) * 0.12;
        target.tailRotY = Math.sin(t * 2.2) * 0.16;
        target.tail2RotY = Math.sin(t * 2.2 - 0.9) * 0.24;
        target.legFrontX = 0.12 + Math.sin(t * 2.2) * 0.12;
        target.legBackX = 0.08;
        break;
      }

      case 'MILD_SAD': {
        target.bodyY = -0.6 + Math.sin(t * 1.4) * 0.45;
        target.bodyRotX = -0.04;
        target.bodyRotY = lookYaw * 0.18;
        target.headRotX = -0.14 + lookPitch * 0.65;
        target.headRotY = lookYaw * 0.65;
        target.headRotZ = 0.06;
        target.gillTopX = -0.14 + Math.sin(t * 1.8) * 0.05;
        target.gillSideY = -0.14 + Math.sin(t * 1.8) * 0.06;
        target.tailRotY = Math.sin(t * 1.8) * 0.1;
        target.tail2RotY = Math.sin(t * 1.8 - 0.8) * 0.15;
        target.legFrontX = 0.14;
        target.legBackX = 0.14;
        target.legSpreadZ = 0.06;
        break;
      }

      case 'SAD': {
        target.bodyY = -1.2 + Math.sin(t * 1.1) * 0.3;
        target.bodyRotX = -0.08;
        target.bodyRotY = lookYaw * 0.12;
        target.headRotX = -0.24 + lookPitch * 0.4;
        target.headRotY = lookYaw * 0.45 + Math.sin(t * 0.6) * 0.06;
        target.headRotZ = -0.08;
        target.gillTopX = -0.32 + Math.sin(t * 1.2) * 0.04;
        target.gillSideY = -0.32 + Math.sin(t * 1.2) * 0.05;
        target.tailRotX = 0.12;
        target.tailRotY = Math.sin(t * 1.1) * 0.07;
        target.tail2RotY = Math.sin(t * 1.1 - 0.9) * 0.1;
        target.legFrontX = 0.28;
        target.legBackX = 0.3;
        target.legSpreadZ = 0.16;
        break;
      }

      case 'VERY_SAD': {
        target.bodyY = -1.9 + Math.sin(t * 0.8) * 0.2;
        target.bodyRotX = -0.12;
        target.bodyRotZ = -0.05;
        target.headRotX = -0.34 + Math.sin(t * 0.8) * 0.03;
        target.headRotY = lookYaw * 0.25;
        target.headRotZ = 0.14;
        target.gillTopX = -0.45;
        target.gillSideY = -0.42;
        target.tailRotX = 0.18;
        target.tailRotY = Math.sin(t * 0.7) * 0.04;
        target.tail2RotY = Math.sin(t * 0.7 - 0.8) * 0.06;
        target.legFrontX = 0.42;
        target.legBackX = 0.48;
        target.legSpreadZ = 0.28;
        break;
      }

      case 'TALKING': {
        target.bodyY = Math.sin(t * 5.0) * 1.1;
        target.bodyRotX = Math.sin(t * 5.0) * 0.05;
        target.bodyRotY = lookYaw * 0.2;
        target.bodyRotZ = Math.sin(t * 3.1) * 0.06;
        target.headRotX = Math.sin(t * 10.5) * 0.1 + lookPitch * 0.7;
        target.headRotY = lookYaw * 0.65 + Math.sin(t * 4.2) * 0.08;
        target.headRotZ = Math.sin(t * 5.2) * 0.08;
        target.gillTopX = 0.1 + Math.sin(t * 9.0) * 0.2;
        target.gillSideY = 0.14 + Math.sin(t * 9.0) * 0.2;
        target.tailRotY = Math.sin(t * 6.0) * 0.26;
        target.tail2RotY = Math.sin(t * 6.0 - 0.8) * 0.36;
        target.legFrontX = Math.sin(t * 5.0) * 0.24;
        target.legBackX = Math.sin(t * 5.0 + 1.2) * 0.22;
        break;
      }

      case 'CURIOUS': {
        target.bodyY = 0.8 + Math.sin(t * 2.5) * 0.55;
        target.bodyRotX = 0.08;
        target.bodyRotY = lookYaw * 0.26;
        target.headRotX = lookPitch * 0.9;
        target.headRotY = lookYaw * 0.85;
        target.headRotZ = -0.26;
        target.gillTopX = 0.26 + Math.sin(t * 5.5) * 0.1;
        target.gillSideY = 0.28 + Math.sin(t * 5.5) * 0.1;
        target.tailRotY = Math.sin(t * 4.6) * 0.24;
        target.tail2RotY = Math.sin(t * 4.6 - 0.7) * 0.34;
        target.legFrontX = -0.16;
        target.legBackX = 0.12;
        break;
      }

      case 'CLICK_REACTION': {
        const hop = Math.max(0, Math.sin(Math.min(1, st * 2.2) * Math.PI));
        target.bodyY = hop * 4.8;
        target.bodyRotY = st < 0.7 ? Math.sin((st / 0.7) * Math.PI * 2) * 0.45 : 0;
        target.bodyRotX = hop * 0.2;
        target.headRotX = 0.16;
        target.headRotZ = Math.sin(t * 14) * 0.18;
        target.gillTopX = 0.35 + Math.sin(t * 18) * 0.2;
        target.gillSideY = 0.38 + Math.sin(t * 18) * 0.2;
        target.tailRotY = Math.sin(t * 16) * 0.48;
        target.tail2RotY = Math.sin(t * 16 - 0.7) * 0.6;
        target.legFrontX = Math.sin(t * 16) * 0.5;
        target.legBackX = Math.sin(t * 16 + Math.PI) * 0.45;
        target.legSpreadZ = 0.28;
        break;
      }

      case 'EMOTE_SPIN': {
        const p = Math.min(1, st / 0.95);
        const eased = 1 - Math.pow(1 - p, 3);
        const lift = Math.sin(p * Math.PI) * 4.0;
        target.bodyY = lift;
        target.bodyRotY = eased * Math.PI * 2;
        target.bodyRotX = Math.sin(p * Math.PI) * 0.14;
        target.headRotX = 0.18;
        target.gillTopX = 0.3 + Math.sin(t * 16) * 0.18;
        target.gillSideY = 0.34 + Math.sin(t * 16) * 0.18;
        target.tailRotY = Math.sin(t * 14) * 0.42;
        target.tail2RotY = Math.sin(t * 14 - 0.6) * 0.54;
        target.legSpreadZ = 0.34;
        break;
      }

      case 'EMOTE_WAVE': {
        const dance = Math.sin(t * 9.5);
        target.bodyY = Math.abs(Math.sin(t * 4.75)) * 2.2;
        target.bodyRotZ = dance * 0.18;
        target.bodyRotY = Math.sin(t * 4.75) * 0.24;
        target.headRotZ = -dance * 0.24;
        target.headRotX = 0.1 + Math.abs(dance) * 0.1;
        target.gillTopX = 0.22 + Math.sin(t * 14) * 0.22;
        target.gillSideY = 0.26 + Math.sin(t * 14) * 0.24;
        target.tailRotY = dance * 0.44;
        target.tail2RotY = Math.sin(t * 9.5 - 0.7) * 0.56;
        target.legFrontX = Math.sin(t * 12) * 0.62;
        target.legBackX = -Math.sin(t * 12) * 0.4;
        target.legSpreadZ = 0.22;
        break;
      }

      case 'EMOTE_FLIP': {
        const p = Math.min(1, st / 1.0);
        const eased = 1 - Math.pow(1 - p, 2);
        const arc = Math.sin(p * Math.PI) * 5.2;
        target.bodyY = arc;
        target.bodyRotX = eased * Math.PI * 2;
        target.headRotX = Math.sin(p * Math.PI) * 0.22;
        target.gillTopX = 0.28 + Math.sin(t * 18) * 0.18;
        target.gillSideY = 0.3 + Math.sin(t * 18) * 0.18;
        target.tailRotY = Math.sin(t * 18) * 0.52;
        target.tail2RotY = Math.sin(t * 18 - 0.55) * 0.65;
        target.legFrontX = -0.35;
        target.legBackX = 0.35;
        target.legSpreadZ = 0.3;
        break;
      }

      case 'EMOTE_BOOP': {
        const nod = Math.sin(t * 11.5);
        target.bodyY = st < 0.22 ? -1.4 : Math.sin(Math.min(1, (st - 0.22) * 3) * Math.PI) * 2.0;
        target.bodyRotX = st < 0.22 ? -0.18 : 0.1;
        target.headRotX = st < 0.22 ? -0.24 : 0.22 + nod * 0.1;
        target.headRotZ = nod * 0.36;
        target.headRotY = Math.sin(t * 5.8) * 0.28;
        target.gillTopX = st < 0.22 ? -0.35 : 0.4 + Math.sin(t * 20) * 0.2;
        target.gillSideY = st < 0.22 ? -0.35 : 0.4 + Math.sin(t * 20) * 0.2;
        target.tailRotY = Math.sin(t * 14) * 0.34;
        target.tail2RotY = Math.sin(t * 14 - 0.7) * 0.46;
        target.legFrontX = st < 0.22 ? 0.5 : -0.25;
        target.legBackX = st < 0.22 ? 0.4 : 0.2;
        break;
      }

      case 'CHARGING': {
        target.bodyY = 0.6 + Math.sin(t * 3.0) * 1.1;
        target.bodyRotX = 0.03;
        target.bodyRotY = lookYaw * 0.22;
        target.headRotX = lookPitch * 0.85;
        target.headRotY = lookYaw * 0.76;
        target.headRotZ = Math.sin(t * 2.2) * 0.08;
        target.gillTopX = 0.15 + Math.sin(t * 6.0) * 0.16;
        target.gillSideY = 0.18 + Math.sin(t * 6.0) * 0.18;
        target.tailRotY = Math.sin(t * 5.2) * 0.28;
        target.tail2RotY = Math.sin(t * 5.2 - 0.8) * 0.38;
        target.legFrontX = Math.sin(t * 3.6) * 0.22;
        target.legBackX = Math.sin(t * 3.6 + 1.5) * 0.2;
        break;
      }

      case 'CELEBRATION': {
        const jump = Math.abs(Math.sin(t * 6.4));
        target.bodyY = jump * 4.2;
        target.bodyRotY = Math.sin(t * 3.2) * 0.65;
        target.bodyRotX = Math.sin(t * 6.4) * 0.14;
        target.bodyRotZ = Math.sin(t * 6.4) * 0.12;
        target.headRotX = -0.18;
        target.headRotZ = Math.sin(t * 6.4) * 0.22;
        target.gillTopX = 0.32 + Math.sin(t * 14.0) * 0.22;
        target.gillSideY = 0.32 + Math.sin(t * 14.0) * 0.22;
        target.tailRotY = Math.sin(t * 12.0) * 0.5;
        target.tail2RotY = Math.sin(t * 12.0 - 0.65) * 0.62;
        target.legFrontX = Math.sin(t * 12.8) * 0.52;
        target.legBackX = Math.sin(t * 12.8 + Math.PI) * 0.5;
        target.legSpreadZ = 0.32;
        break;
      }
    }

    // Smooth exponential blend between animation states
    const blend = 1 - Math.exp(-8.0 * Math.min(0.05, rawDt));
    (Object.keys(target) as (keyof PoseTarget)[]).forEach((k) => {
      this.current[k] += (target[k] - this.current[k]) * blend;
    });

    this.applyPose(this.current);
  }

  private applyPose(p: PoseTarget): void {
    const r = this.rig;
    if (r.bodyb) {
      const rp = this.rest.get(r.bodyb)!;
      r.bodyb.position.y = rp.pos.y + p.bodyY;
      r.bodyb.rotation.set(
        rp.rot.x + p.bodyRotX,
        rp.rot.y + p.bodyRotY,
        rp.rot.z + p.bodyRotZ,
      );
    }
    if (r.head) {
      const rp = this.rest.get(r.head)!;
      r.head.rotation.set(
        rp.rot.x + p.headRotX,
        rp.rot.y + p.headRotY,
        rp.rot.z + p.headRotZ,
      );
    }
    if (r.gillTop) {
      const rp = this.rest.get(r.gillTop)!;
      r.gillTop.rotation.x = rp.rot.x + p.gillTopX;
    }
    if (r.gillRight) {
      const rp = this.rest.get(r.gillRight)!;
      r.gillRight.rotation.y = rp.rot.y - p.gillSideY;
    }
    if (r.gillLeft) {
      const rp = this.rest.get(r.gillLeft)!;
      r.gillLeft.rotation.y = rp.rot.y + p.gillSideY;
    }
    if (r.tail) {
      const rp = this.rest.get(r.tail)!;
      r.tail.rotation.set(rp.rot.x + p.tailRotX, rp.rot.y + p.tailRotY, rp.rot.z);
    }
    if (r.tail2) {
      const rp = this.rest.get(r.tail2)!;
      r.tail2.rotation.y = rp.rot.y + p.tail2RotY;
    }
    const [leg0, leg1, leg2, leg3] = r.legs;
    if (leg0) {
      const rp = this.rest.get(leg0)!;
      leg0.rotation.set(rp.rot.x + p.legFrontX, rp.rot.y, rp.rot.z + p.legSpreadZ);
    }
    if (leg1) {
      const rp = this.rest.get(leg1)!;
      leg1.rotation.set(rp.rot.x + p.legFrontX, rp.rot.y, rp.rot.z - p.legSpreadZ);
    }
    if (leg2) {
      const rp = this.rest.get(leg2)!;
      leg2.rotation.set(rp.rot.x + p.legBackX, rp.rot.y, rp.rot.z - p.legSpreadZ);
    }
    if (leg3) {
      const rp = this.rest.get(leg3)!;
      leg3.rotation.set(rp.rot.x + p.legBackX, rp.rot.y, rp.rot.z + p.legSpreadZ);
    }
  }
}
