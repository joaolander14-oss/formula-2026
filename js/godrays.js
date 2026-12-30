// God rays (luz volumétrica em tela): desenha só o sol, com a cena preta na frente,
// e "arrasta" essa imagem para fora a partir do sol. Onde algo tampa o sol, surge a sombra no raio.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class GodRaysPass extends Pass {
  constructor(scene, camera, hidden) {
    super();
    this.needsSwap = false;
    Object.assign(this, { scene, camera, hidden });
    this.direction = new THREE.Vector3(0, 1, 0);
    this.strength = 0;
    this.black = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false, side: THREE.DoubleSide });

    // o sol: visível na cena e, numa cópia, usado como a fonte dos raios
    this.disc = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ fog: false }));
    scene.add(this.disc);
    this.source = new THREE.Mesh(this.disc.geometry, new THREE.MeshBasicMaterial({ fog: false }));
    this.sourceScene = new THREE.Scene();
    this.sourceScene.add(this.source);

    this.mask = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.rays = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.blur = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { map: { value: this.mask.texture }, center: { value: new THREE.Vector2() } },
      vertexShader,
      fragmentShader: /* glsl */`
        uniform sampler2D map; uniform vec2 center; varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          vec2 step = (center - vUv) * (1.0 / 70.0);
          vec2 uv = vUv + step * hash(vUv);          // tremor que esconde as faixas
          vec3 sum = vec3(0.0); float weight = 1.0;
          for (int i = 0; i < 70; i++) {
            sum += texture2D(map, uv).rgb * weight;
            weight *= 0.978;
            uv += step;
          }
          gl_FragColor = vec4(sum / 27.0, 1.0);
        }`,
    }));
    this.add = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { map: { value: this.rays.texture }, strength: { value: 0 } },
      vertexShader,
      fragmentShader: 'uniform sampler2D map; uniform float strength; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(map, vUv).rgb * strength, 1.0); }',
      blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false,
    }));
    this.forward = new THREE.Vector3();
    this.point = new THREE.Vector3();
  }

  // cor, direção, tamanho do disco e força dos raios
  setSun({ direction, color, size, glow, strength }) {
    this.direction.fromArray(direction).normalize();
    this.disc.material.color.set(color).multiplyScalar(glow);
    this.source.material.color.set(color);
    this.disc.scale.setScalar(size);
    this.source.scale.setScalar(size * 1.5);
    this.strength = strength;
  }

  // chamado antes de desenhar o quadro: o sol fica sempre à mesma distância da câmera
  follow() {
    this.disc.position.copy(this.camera.position).addScaledVector(this.direction, 1500);
    this.source.position.copy(this.disc.position);
  }

  setSize(width, height) {
    this.mask.setSize(Math.ceil(width / 3), Math.ceil(height / 3));
    this.rays.setSize(Math.ceil(width / 3), Math.ceil(height / 3));
  }

  render(renderer, writeBuffer, readBuffer) {
    this.camera.getWorldDirection(this.forward);
    const facing = THREE.MathUtils.smoothstep(this.forward.dot(this.direction), 0.15, 0.7);
    if (!this.strength || !facing) return;   // de costas para o sol não há raios
    this.point.copy(this.disc.position).project(this.camera);
    this.blur.material.uniforms.center.value.set(this.point.x * 0.5 + 0.5, this.point.y * 0.5 + 0.5);
    this.add.material.uniforms.strength.value = this.strength * facing;

    const { scene } = this, background = scene.background, autoClear = renderer.autoClear;
    const visible = [this.disc, ...this.hidden].map(o => [o, o.visible]);
    visible.forEach(([o]) => { o.visible = false; });
    scene.background = null;
    scene.overrideMaterial = this.black;
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.mask);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    const layers = this.camera.layers.mask;
    this.camera.layers.disable(1);
    renderer.render(scene, this.camera);              // obstáculos em preto
    this.camera.layers.mask = layers;
    renderer.render(this.sourceScene, this.camera);   // o sol, onde não estiver tampado
    scene.overrideMaterial = null;
    scene.background = background;
    visible.forEach(([o, v]) => { o.visible = v; });
    renderer.shadowMap.autoUpdate = shadows;

    renderer.setRenderTarget(this.rays);
    this.blur.render(renderer);
    renderer.setRenderTarget(readBuffer);
    this.add.render(renderer);
    renderer.autoClear = autoClear;
  }
}
