import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AnimationState, AxolotlSkinId } from '../shared/types';
import { AnimationController, type AxolotlRig } from './AnimationController';
import { MoodParticles } from './MoodParticles';

export class AxolotlScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-10, -10);
  private meshes: THREE.Mesh[] = [];
  private modelGroup = new THREE.Group();
  private controller: AnimationController | null = null;
  private particles = new MoodParticles();
  private materials: THREE.MeshStandardMaterial[] = [];
  private currentSkin: AxolotlSkinId = 'lucy';
  private textureLoader = new THREE.TextureLoader();
  private skinCache = new Map<AxolotlSkinId, THREE.Texture>();
  private rimLight: THREE.DirectionalLight;
  private rafId: number | null = null;
  private lastTs = 0;
  private disposed = false;
  private contextLost = false;
  private onContextLost?: () => void;
  private desiredState: AnimationState = 'IDLE';
  private desiredSpeed = 1.0;
  private rotationRad = (45 * Math.PI) / 180;
  private camForward = new THREE.Vector3();
  private camRight = new THREE.Vector3();
  private camUp = new THREE.Vector3();
  private tmpVec = new THREE.Vector3();
  private worldUp = new THREE.Vector3(0, 1, 0);

  constructor(
    private container: HTMLElement,
    onLoaded?: () => void,
    onContextLost?: () => void,
  ) {
    this.onContextLost = onContextLost;
    const width = container.clientWidth || 270;
    const height = container.clientHeight || 240;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      powerPreference: 'low-power',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.domElement.style.background = 'transparent';
    this.renderer.domElement.style.display = 'block';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    container.appendChild(this.renderer.domElement);

    // Handle GPU reset / WebGL context loss across laptop sleep & Modern Standby
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.scene = new THREE.Scene();

    // Straight-ahead elevated camera; modelGroup rotates smoothly by rotationAngle (default 45°).
    this.camera = new THREE.PerspectiveCamera(32, width / height, 0.5, 200);
    this.camera.position.set(0, 16, -45);
    this.camera.lookAt(0, 1.2, 2.0);
    this.camera.getWorldDirection(this.camForward);
    this.camRight.crossVectors(this.camForward, this.worldUp).normalize();
    this.camUp.crossVectors(this.camRight, this.camForward).normalize();
    this.modelGroup.rotation.y = this.rotationRad;

    // Clean balanced lighting so the pink Lucy axolotl matches screenshot faithfully
    const hemi = new THREE.HemisphereLight(0xffffff, 0xe8d0dc, 1.15);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(-20, 32, -24);
    this.scene.add(key);

    this.rimLight = new THREE.DirectionalLight(0xffcde5, 0.55);
    this.rimLight.position.set(22, 16, 26);
    this.scene.add(this.rimLight);

    this.scene.add(this.modelGroup);
    this.scene.add(this.particles.group);

    void this.loadModel(onLoaded);
    this.lastTs = performance.now();
    this.animate(this.lastTs);
  }

  private async loadModel(onLoaded?: () => void): Promise<void> {
    const loader = new GLTFLoader();
    try {
      const gltf = await loader.loadAsync('./models/axolotl.gltf');
      if (this.disposed) return;

      const root = gltf.scene;
      // Rotate slightly so head faces camera cleanly like a living companion
      root.position.set(0, -1.2, 0);

      const rig: AxolotlRig = {
        root,
        legs: [undefined, undefined, undefined, undefined],
      };

      root.traverse((obj) => {
        if (obj.name === 'bodyb') rig.bodyb = obj;
        else if (obj.name === 'body') rig.body = obj;
        else if (obj.name === 'head') rig.head = obj;
        else if (obj.name === 'bone3') rig.gillTop = obj;
        else if (obj.name === 'bone2') rig.gillRight = obj;
        else if (obj.name === 'bone') rig.gillLeft = obj;
        else if (obj.name === 'tail') rig.tail = obj;
        else if (obj.name === 'tail2') rig.tail2 = obj;
        else if (obj.name === 'leg0') rig.legs[0] = obj;
        else if (obj.name === 'leg1') rig.legs[1] = obj;
        else if (obj.name === 'leg2') rig.legs[2] = obj;
        else if (obj.name === 'leg3') rig.legs[3] = obj;

        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          this.meshes.push(mesh);
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
              const sm = m as THREE.MeshStandardMaterial;
              sm.alphaTest = 0.5;
              sm.transparent = false;
              sm.side = THREE.DoubleSide;
              sm.roughness = 0.92;
              sm.metalness = 0.0;
              if (sm.map) {
                sm.map.magFilter = THREE.NearestFilter;
                sm.map.minFilter = THREE.NearestFilter;
                sm.map.generateMipmaps = false;
                sm.map.anisotropy = 1;
                sm.map.wrapS = THREE.ClampToEdgeWrapping;
                sm.map.wrapT = THREE.ClampToEdgeWrapping;
                sm.map.colorSpace = THREE.SRGBColorSpace;
                sm.map.needsUpdate = true;
                this.skinCache.set('lucy', sm.map);
              }
              sm.needsUpdate = true;
              if (!this.materials.includes(sm)) this.materials.push(sm);
            }
          }
        }
      });

      this.modelGroup.add(root);
      this.controller = new AnimationController(rig);
      this.controller.setState(this.desiredState);
      this.controller.setSpeed(this.desiredSpeed);

      if (this.currentSkin !== 'lucy') {
        void this.setSkin(this.currentSkin);
      }
      onLoaded?.();
    } catch (err) {
      console.error('Failed to load axolotl.gltf:', err);
    }
  }

  async setSkin(skin: AxolotlSkinId): Promise<void> {
    this.currentSkin = skin;
    if (this.materials.length === 0) return;

    let tex = this.skinCache.get(skin);
    if (!tex) {
      try {
        tex = await this.textureLoader.loadAsync(`./models/skins/${skin}.png`);
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        // Blockbench 3.7.4 embedded texture is pre-flipped vertically for flipY=false,
        // while the standalone PNG skin files are right-side-up (IoU=1.000 when flipY=true).
        tex.flipY = true;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        this.skinCache.set(skin, tex);
      } catch (err) {
        console.error(`Failed to load skin ${skin}:`, err);
        return;
      }
    }

    for (const sm of this.materials) {
      sm.map = tex;
      sm.needsUpdate = true;
    }
  }

  setState(state: AnimationState): void {
    this.desiredState = state;
    this.controller?.setState(state);
    this.updateMoodLighting(state);

    if (state === 'CLICK_REACTION') {
      this.particles.burst('heart', 5, 6.5);
    } else if (state === 'EMOTE_SPIN') {
      this.particles.burst('sparkle', 7, 7.0);
    } else if (state === 'EMOTE_WAVE') {
      this.particles.burst('heart', 4, 6.8);
      this.particles.burst('sparkle', 4, 7.5);
    } else if (state === 'EMOTE_FLIP') {
      this.particles.burst('confetti', 9, 7.0);
    } else if (state === 'EMOTE_BOOP') {
      this.particles.burst('heart', 6, 6.2);
    } else if (state === 'CELEBRATION') {
      this.particles.burst('confetti', 10, 7.0);
    } else if (state === 'CHARGING') {
      this.particles.burst('bolt', 4, 4.5);
    }
  }

  private updateMoodLighting(state: AnimationState): void {
    if (state === 'CHARGING') {
      this.rimLight.color.setHex(0x6ee7b7);
      this.rimLight.intensity = 1.05;
    } else if (state === 'SAD' || state === 'VERY_SAD') {
      this.rimLight.color.setHex(0x93c5fd);
      this.rimLight.intensity = 0.7;
    } else if (state === 'HAPPY' || state === 'CELEBRATION') {
      this.rimLight.color.setHex(0xfde68a);
      this.rimLight.intensity = 0.85;
    } else if (state === 'SLEEPING') {
      this.rimLight.color.setHex(0xa5b4fc);
      this.rimLight.intensity = 0.45;
    } else {
      this.rimLight.color.setHex(0xffcde5);
      this.rimLight.intensity = 0.55;
    }
  }

  setSpeed(speed: number): void {
    this.desiredSpeed = speed;
    this.controller?.setSpeed(speed);
  }

  setParticlesEnabled(enabled: boolean): void {
    this.particles.setEnabled(enabled);
  }

  setRotationAngle(deg: number): void {
    // Wrap nicely into [-180, 180]
    let d = deg ?? 45;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    this.rotationRad = (d * Math.PI) / 180;
    this.modelGroup.rotation.y = this.rotationRad;
  }

  getRotationAngle(): number {
    return (this.rotationRad * 180) / Math.PI;
  }

  /**
   * Computes exact local head yaw & pitch from normalized screen cursor offset (nx, ny in [-1, 1])
   * where +nx is RIGHT of the pet on screen and +ny is BELOW the pet on screen.
   */
  setLookTarget(nx: number, ny: number): void {
    const cx = Math.max(-1, Math.min(1, nx));
    const cy = Math.max(-1, Math.min(1, ny));

    // Zero offset returns head gently toward neutral
    if (Math.abs(cx) < 0.001 && Math.abs(cy) < 0.001) {
      this.controller?.setLookAngles(0, 0);
      return;
    }

    // Build desired world look direction from camera basis (-camForward points toward viewer/screen)
    this.tmpVec
      .copy(this.camForward)
      .multiplyScalar(-1.05)
      .addScaledVector(this.camRight, cx * 1.55)
      .addScaledVector(this.camUp, -cy * 1.05)
      .normalize();

    // Transform into modelGroup local space (undo rotation.y)
    const invAngle = -this.rotationRad;
    const cosA = Math.cos(invAngle);
    const sinA = Math.sin(invAngle);
    const lx = this.tmpVec.x * cosA + this.tmpVec.z * sinA;
    const lz = -this.tmpVec.x * sinA + this.tmpVec.z * cosA;
    const ly = this.tmpVec.y;

    // Local forward of the Blockbench Axolotl head is (0, 0, -1)
    const yaw = Math.atan2(-lx, -lz);
    const horiz = Math.hypot(lx, lz);
    const pitch = Math.atan2(ly, Math.max(0.001, horiz));
    this.controller?.setLookAngles(yaw, pitch);
  }

  /**
   * Checks whether clientX/clientY hits the actual Axolotl geometry (with generous invisible bounding margin so clicking feels effortless).
   */
  hitTest(clientX: number, clientY: number): boolean {
    if (this.meshes.length === 0) return false;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.meshes, false);
    if (hits.length > 0) return true;

    // Forgiving ellipse covering full head + body + tail silhouette
    const dx = this.pointer.x;
    const dy = this.pointer.y + 0.08;
    return dx * dx * 0.62 + dy * dy * 1.1 < 0.42;
  }

  resize(): void {
    const w = this.container.clientWidth || 270;
    const h = this.container.clientHeight || 240;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.onContextLost?.();
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.skinCache.forEach((tex) => {
      tex.needsUpdate = true;
    });
    this.materials.forEach((m) => {
      m.needsUpdate = true;
    });
    this.lastTs = performance.now();
    if (!this.disposed && this.rafId === null) {
      this.animate(this.lastTs);
    }
  };

  isContextLost(): boolean {
    if (this.contextLost) return true;
    try {
      const gl = this.renderer.getContext();
      return Boolean(gl && gl.isContextLost());
    } catch {
      return true;
    }
  }

  /**
   * Ensures the animation loop is alive and resets frame delta after sleep/resume.
   */
  ensureAlive(): boolean {
    if (this.disposed) return false;
    if (this.isContextLost()) return false;
    this.lastTs = performance.now();
    if (this.rafId === null) {
      this.animate(this.lastTs);
    }
    return true;
  }

  private animate = (ts: number): void => {
    if (this.disposed || this.contextLost) return;
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
    this.lastTs = ts;

    this.controller?.update(dt);
    this.particles.update(dt, this.desiredState);
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
    this.particles.dispose();
    this.skinCache.forEach((t) => t.dispose());
    this.skinCache.clear();
    this.materials.forEach((m) => m.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
