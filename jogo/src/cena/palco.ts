// Renderizador, luzes, brilho (bloom), câmera e o laço de desenho.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { Agua } from './agua';
import { Camera } from './camera';
import { criaCeu, criaEstrelas } from './ceu';
import { PALETA } from './paleta';

// Teto de pixel ratio; os de baixo entram quando o celular não dá conta.
const QUALIDADES = [1.75, 1.25, 1, 0.8];
const QUADRO_LENTO = 1 / 36;
const AMOSTRA = 90;

/** Maior passo de animação, em segundos. */
const PASSO = 0.05;

export class Palco {
  readonly canvas: HTMLCanvasElement;
  readonly cena = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.3, 1200);
  readonly cam: Camera;
  readonly agua = new Agua();
  /** Chamado a cada quadro, antes do desenho. */
  readonly quadros: ((dt: number, t: number) => void)[] = [];
  /** Chamado depois de cada mudança de tamanho. */
  readonly aoRedimensionar: (() => void)[] = [];
  escalaPontos = 600;
  /** Campo de visão imposto pelo convés do canhão. Nulo: o da tela. */
  private campoFixo: number | null = null;
  private dpr = 1;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly ceu = criaCeu();
  private readonly estrelas = criaEstrelas();
  private tempo = 0;
  private antes = 0;
  private pedido = 0;
  private rodando = false;
  private qualidade = 0;
  private soma = 0;
  private contados = 0;
  private folga = 0;
  private readonly movel = window.matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
  private readonly raio = new THREE.Raycaster();
  private readonly planoMar = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // Se o estilo da página não disser nada, o mar ocupa a tela.
    if (getComputedStyle(canvas).position === 'static') {
      Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', display: 'block' });
    }
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.cena.fog = new THREE.FogExp2(PALETA.horizonte, PALETA.nevoa);
    this.cam = new Camera(this.camera);
    this.cena.add(this.agua.malha, this.ceu, this.estrelas);
    this.montaLuzes();

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.cena, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.78, 0.72, 0.86));
    this.composer.addPass(new OutputPass());

    const ajusta = () => this.redimensiona();
    window.addEventListener('resize', ajusta);
    new ResizeObserver(ajusta).observe(canvas);
    this.redimensiona();
  }

  private montaLuzes(): void {
    this.cena.add(new THREE.HemisphereLight(0x9fd3ee, 0x0a2630, 1.15));
    const luar = new THREE.DirectionalLight(0xd6e6ff, 2.1);
    luar.position.copy(PALETA.luaDir).multiplyScalar(80);
    this.cena.add(luar);
    // Contraluz morna, como lanterna de convés, para os cascos não virarem silhueta.
    const morna = new THREE.DirectionalLight(0xffc98a, 0.75);
    morna.position.set(0.5, 0.5, 1).multiplyScalar(60);
    this.cena.add(morna);
  }

  get largura(): number {
    return this.canvas.clientWidth || window.innerWidth;
  }

  get alturaTela(): number {
    return this.canvas.clientHeight || window.innerHeight;
  }

  redimensiona(): void {
    const l = this.largura;
    const a = this.alturaTela;
    const dpr = Math.min(window.devicePixelRatio || 1, QUALIDADES[this.qualidade]!);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(l, a, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(l, a);
    this.dpr = dpr;
    this.camera.aspect = l / a;
    this.aplicaCampo();
    for (const f of this.aoRedimensionar) f();
    // Mudar o tamanho apaga o canvas: redesenha já, sem piscar.
    if (this.rodando) this.composer.render(0);
  }

  /** Impõe um campo de visão, em graus. Nulo devolve o da tela. */
  campo(graus: number | null): void {
    if (graus === this.campoFixo) return;
    this.campoFixo = graus;
    this.aplicaCampo();
  }

  private aplicaCampo(): void {
    this.camera.fov = this.campoFixo ?? (this.camera.aspect < 0.8 ? 50 : 38);
    this.camera.updateProjectionMatrix();
    this.escalaPontos = (this.alturaTela * this.dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
  }

  // Ponto do mar debaixo do ponteiro.
  pontoNoMar(clientX: number, clientY: number, destino: THREE.Vector3): THREE.Vector3 | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raio.setFromCamera(ndc, this.camera);
    return this.raio.ray.intersectPlane(this.planoMar, destino);
  }

  private passo(dt: number): void {
    // Quadro lento vira vários passos curtos: tudo segue no tempo certo, só com menos imagens.
    const n = Math.max(1, Math.ceil(dt / PASSO));
    for (let k = 0; k < n; k++) {
      this.tempo += dt / n;
      for (const f of this.quadros) f(dt / n, this.tempo);
      this.cam.atualiza(dt / n, this.tempo);
    }
    this.agua.atualiza(this.tempo);
    this.ceu.position.copy(this.camera.position);
    this.estrelas.position.copy(this.camera.position);
    this.estrelas.rotation.y = this.tempo * 0.004;
    this.composer.render(dt);
  }

  // Em celular lento, baixa a resolução um degrau por vez.
  private mede(dt: number): void {
    if (!this.movel || this.qualidade >= QUALIDADES.length - 1) return;
    if (this.folga > 0) {
      this.folga -= dt;
      return;
    }
    if (dt > 0.25) return; // engasgo de troca de aba
    this.soma += dt;
    if (++this.contados < AMOSTRA) return;
    const lento = this.soma / this.contados > QUADRO_LENTO;
    this.soma = 0;
    this.contados = 0;
    if (!lento) return;
    this.qualidade++;
    this.folga = 2;
    this.redimensiona();
  }

  private readonly quadro = (agora: number): void => {
    const dt = Math.max(0, (agora - this.antes) / 1000);
    this.antes = agora;
    this.mede(dt);
    this.passo(Math.min(dt, 1));
    this.pedido = requestAnimationFrame(this.quadro);
  };

  /** Liga o laço. Para sozinho com a aba escondida. */
  comeca(): void {
    if (this.rodando) return;
    this.rodando = true;
    const retoma = () => {
      cancelAnimationFrame(this.pedido);
      if (document.hidden) return;
      this.antes = performance.now();
      this.folga = 3;
      this.soma = 0;
      this.contados = 0;
      this.pedido = requestAnimationFrame(this.quadro);
    };
    document.addEventListener('visibilitychange', retoma);
    this.passo(0);
    retoma();
  }
}
