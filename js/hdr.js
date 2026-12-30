// Brilho HDR: a exposição se adapta como o olho (tudo calculado na placa de vídeo, sem ler pixels)
// e as fontes muito fortes ganham o risco horizontal de lente.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const HDR_LEVELS = { off: 0, normal: 1, strong: 2 };

// key: luminosidade média "esperada" em cada visual; threshold: a partir de quanto o bloom aparece
export const HDR_LOOKS = {
  dusk:  { key: 0.2, threshold: 1.55 },
  night: { key: 0.04, threshold: 1.0 },
  day:   { key: 0.36, threshold: 1.6 },
};

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const material = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false });
const LUMA = 'vec3(0.2126, 0.7152, 0.0722)';

export class HdrPass extends Pass {
  constructor() {
    super();
    this.level = 1;
    this.look = HDR_LOOKS.dusk;
    this.dt = 0.016;
    const target = (w, h, extra = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, ...extra });
    // 64×64 de luminosidade; o último mipmap (1×1) é a média da tela
    this.luma = target(64, 64, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.adapted = [target(1, 1), target(1, 1)];
    this.streak = target(1, 1);
    this.bright = target(1, 1);   // só o que é muito forte, já reduzido e suavizado
    this.quad = new FullScreenQuad();
    this.measure = material({ map: { value: null } }, `uniform sampler2D map; varying vec2 vUv;
      void main() { gl_FragColor = vec4(vec3(log(min(dot(texture2D(map, vUv).rgb, ${LUMA}), 4.0) + 0.001)), 1.0); }`);
    this.adapt = material({ luma: { value: this.luma.texture }, previous: { value: null }, rate: { value: 1 } },
      `uniform sampler2D luma, previous; uniform float rate; varying vec2 vUv;
      void main() {
        float now = exp(textureLod(luma, vec2(0.5), 6.0).r);
        float before = texture2D(previous, vec2(0.5)).r;
        gl_FragColor = vec4(vec3(before <= 0.0 ? now : mix(before, now, rate)), 1.0);
      }`);
    // primeiro reduz a imagem fazendo a média de cada bloco, para pontinhos não virarem uma fileira de bolinhas
    this.extract = material({ map: { value: null }, texel: { value: new THREE.Vector2() } }, `uniform sampler2D map; uniform vec2 texel; varying vec2 vUv;
      void main() {
        vec3 sum = vec3(0.0);
        for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) {
          vec3 c = min(texture2D(map, vUv + (vec2(x, y) - 1.5) * texel).rgb, vec3(8.0));
          sum += c * max(dot(c, ${LUMA}) - 1.7, 0.0);
        }
        gl_FragColor = vec4(sum / 16.0, 1.0);
      }`);
    this.flare = material({ map: { value: this.bright.texture }, step: { value: 0 } }, `uniform sampler2D map; uniform float step; varying vec2 vUv;
      void main() {
        vec3 sum = vec3(0.0);
        for (int i = -32; i <= 32; i++) sum += texture2D(map, vUv + vec2(float(i) * step, 0.0)).rgb * exp(-abs(float(i)) * 0.11);
        gl_FragColor = vec4(sum * 0.02 * vec3(0.75, 0.85, 1.0), 1.0);
      }`);
    this.composite = material({ map: { value: null }, streak: { value: this.streak.texture }, adapted: { value: null }, key: { value: 0.2 }, amount: { value: 1 } },
      `uniform sampler2D map, streak, adapted; uniform float key, amount; varying vec2 vUv;
      void main() {
        float average = max(texture2D(adapted, vec2(0.5)).r, 0.001);
        float exposure = clamp(pow(key / average, 0.35 + 0.1 * amount), 0.72, 1.35);
        vec3 c = texture2D(map, vUv).rgb + texture2D(streak, vUv).rgb * amount;
        gl_FragColor = vec4(c * exposure, 1.0);
      }`);
  }

  setSize(width, height) {
    const w = Math.ceil(width / 4), h = Math.ceil(height / 4);
    this.streak.setSize(w, h);
    this.bright.setSize(w, h);
    this.extract.uniforms.texel.value.set(1 / width, 1 / height);
  }

  draw(renderer, mat, target) {
    this.quad.material = mat;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  render(renderer, writeBuffer, readBuffer) {
    this.measure.uniforms.map.value = readBuffer.texture;
    this.draw(renderer, this.measure, this.luma);
    const [next, previous] = this.adapted;
    this.adapt.uniforms.previous.value = previous.texture;
    this.adapt.uniforms.rate.value = 1 - Math.exp(-this.dt * 2.2);
    this.draw(renderer, this.adapt, next);
    this.adapted = [previous, next];
    this.extract.uniforms.map.value = readBuffer.texture;
    this.draw(renderer, this.extract, this.bright);
    this.flare.uniforms.step.value = 1 / this.streak.width;
    this.draw(renderer, this.flare, this.streak);
    const u = this.composite.uniforms;
    u.map.value = readBuffer.texture;
    u.adapted.value = next.texture;
    u.key.value = this.look.key;
    u.amount.value = this.level;
    this.draw(renderer, this.composite, this.renderToScreen ? null : writeBuffer);
  }
}
