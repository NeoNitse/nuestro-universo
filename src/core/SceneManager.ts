import * as THREE from 'three';
import { GALAXY_CONFIG } from '../config/galaxyConfig';

export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();

    const width = window.innerWidth;
    const height = window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(
      GALAXY_CONFIG.camera.fov,
      width / height,
      GALAXY_CONFIG.camera.near,
      GALAXY_CONFIG.camera.far
    );
    this.camera.position.set(...GALAXY_CONFIG.camera.initialPosition);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      stencil: false,
      depth: true,
      powerPreference: 'high-performance',
    });

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(GALAXY_CONFIG.renderer.clearColor, 1);
    this.resize();
  }

  public resize(): void {
    const width = window.innerWidth;
    const height = Math.max(window.innerHeight, 1);
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      GALAXY_CONFIG.renderer.maxPixelRatio
    );

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.renderer.dispose();
  }
}
