/** Pond diorama view: builds meshes from a Puzzle and animates rule events. */
import * as THREE from 'three';
import { Tile, type Puzzle, type Frog, type Dir, type FireEvent, xy, step } from './rules';
import type { Tweens } from '../engine/tween';
import { ease } from '../engine/tween';
import type { Particles } from '../engine/particles';
import { modelInstance, assetUrl } from '../engine/models';
import { audio } from '../engine/audio';

export const YAW = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];
const C = {
  water: '#8cc6dd', waterDeep: '#74b3cf', bank: '#a9cf8f', bankSide: '#7fae6c', pad: '#6fb35a', padHi: '#8fcb6e',
  rock: '#9aa7ad', reed: '#5f9a54', cattail: '#8a5a3c', arrow: '#fff1b8', arrowEdge: '#e9a23b', tongue: '#ff8fb1',
  select: '#ffffff', hop: '#fff6a8', path: '#ffffff', firefly: '#ffe57a', beetleA: '#4fb3a9', beetleB: '#e98a6f',
};

const mat = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...o });

interface BugView { cell: number; g: THREE.Group; wings: THREE.Mesh[]; phase: number; alive: boolean; shadow: THREE.Mesh }
interface FrogView { g: THREE.Group; body: THREE.Group; arrow: THREE.Group; yaw: number }

export class PondView {
  readonly root = new THREE.Group();
  private board = new THREE.Group();
  private overlay = new THREE.Group();
  private bugs: BugView[] = [];
  frogs: FrogView[] = [];
  private ripples: { m: THREE.Mesh; t: number; dur: number; s: number }[] = [];
  private p!: Puzzle;
  private frogTemplate: THREE.Group | null = null;
  private selRing: THREE.Mesh;
  private time = 0;

  constructor(scene: THREE.Scene, private tweens: Tweens, private fx: Particles) {
    scene.add(this.root);
    this.root.add(this.board, this.overlay);
    this.selRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 8, 40), new THREE.MeshBasicMaterial({ color: C.select }));
    this.selRing.rotation.x = -Math.PI / 2;
    this.selRing.visible = false;
    this.root.add(this.selRing);
  }

  async loadModels(): Promise<void> {
    this.frogTemplate = await modelInstance(assetUrl('cute-frog.glb'), 0.62);
  }

  pos(c: number, y = 0): THREE.Vector3 {
    const { x, y: r } = xy(this.p, c);
    return new THREE.Vector3(x - (this.p.w - 1) / 2, y, r - (this.p.h - 1) / 2);
  }

  get size() { return { w: this.p.w, h: this.p.h }; }

  build(p: Puzzle, frogs: Frog[]): void {
    this.p = p;
    for (const g of [this.board, this.overlay]) { g.clear(); }
    this.bugs = []; this.frogs = [];
    const W = p.w, H = p.h;
    // bank: rounded rectangle with a hole, slightly raised; water slab below
    const rr = (w: number, h: number, r: number) => {
      const s = new THREE.Shape();
      s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
      s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2);
      s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
      return s;
    };
    const outer = rr(W + 1.5, H + 1.5, 0.9);
    const hole = rr(W + 0.3, H + 0.3, 0.55);
    outer.holes.push(hole as unknown as THREE.Path);
    const bankGeo = new THREE.ExtrudeGeometry(outer, { depth: 0.35, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.1, bevelSegments: 3, curveSegments: 10 });
    bankGeo.rotateX(-Math.PI / 2);
    const bank = new THREE.Mesh(bankGeo, [mat(C.bank), mat(C.bankSide)]);
    bank.position.y = -0.25; bank.receiveShadow = true; bank.castShadow = true;
    this.board.add(bank);
    const water = new THREE.Mesh(new THREE.ShapeGeometry(rr(W + 0.5, H + 0.5, 0.6), 10), mat(C.water, { roughness: 0.35 }));
    water.rotation.x = -Math.PI / 2; water.position.y = -0.02; water.receiveShadow = true;
    this.board.add(water);
    // faint cell tiles so range is countable
    const tileGeo = new THREE.PlaneGeometry(0.9, 0.9);
    const tileMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.1, depthWrite: false });
    for (let c = 0; c < W * H; c++) {
      if (p.tiles[c] !== Tile.Water) continue;
      const t = new THREE.Mesh(tileGeo, tileMat);
      t.rotation.x = -Math.PI / 2; t.position.copy(this.pos(c, -0.005));
      this.board.add(t);
    }
    // bank decorations (deterministic per seed)
    let s = p.seed || 1;
    const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 14; i++) {
      const side = i % 4, t = r() * (W + 0.6) - (W + 0.6) / 2, off = (W + 1.1) / 2;
      const px = side === 0 ? t : side === 1 ? off : side === 2 ? t : -off;
      const pz = side === 0 ? -off : side === 1 ? t : side === 2 ? off : t;
      if (r() < 0.5) this.board.add(this.makeTuft(px, pz, r));
      else { const pb = this.makeRock(0.13 + r() * 0.1, r); pb.position.set(px, 0.1, pz); this.board.add(pb); }
    }
    for (let c = 0; c < W * H; c++) {
      const t = p.tiles[c];
      if (t === Tile.Pad) this.board.add(this.makePad(c, r));
      else if (t === Tile.Rock) { const g = this.makeRock(0.36, r); g.position.copy(this.pos(c, 0)); const g2 = this.makeRock(0.18, r); g2.position.copy(this.pos(c, 0)).add(new THREE.Vector3(0.25, 0, 0.2)); this.board.add(g, g2); }
      else if (t === Tile.Reed) this.board.add(this.makeReeds(c, r));
    }
    for (const b of p.bugs) this.bugs.push(this.makeBug(b, r));
    frogs.forEach((f) => this.frogs.push(this.makeFrog(f)));
  }

  private makePad(c: number, r: () => number): THREE.Group {
    const g = new THREE.Group();
    const notch = 0.55;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.05, 28, 1, false, notch / 2, Math.PI * 2 - notch), mat(C.pad));
    pad.receiveShadow = true;
    const hi = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.052, 24, 1, false, notch / 2, Math.PI * 2 - notch), mat(C.padHi));
    g.add(pad, hi);
    g.rotation.y = r() * Math.PI * 2;
    g.position.copy(this.pos(c, 0.02));
    return g;
  }

  private makeRock(size: number, r: () => number): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), mat(C.rock, { flatShading: true }));
    m.scale.set(1, 0.7 + r() * 0.2, 0.9); m.rotation.y = r() * 3;
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }

  private makeTuft(x: number, z: number, r: () => number): THREE.Group {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.35 + r() * 0.2, 4), mat(i % 2 ? C.reed : '#77b062'));
      b.position.set((r() - 0.5) * 0.25, 0.25, (r() - 0.5) * 0.25); b.rotation.z = (r() - 0.5) * 0.5;
      b.castShadow = true; g.add(b);
    }
    g.position.set(x, 0.1, z);
    return g;
  }

  private makeReeds(c: number, r: () => number): THREE.Group {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.08, 10), mat('#4d7f48'));
    base.position.y = 0.02; g.add(base);
    for (let i = 0; i < 6; i++) {
      const hgt = 0.55 + r() * 0.35;
      const a = (i / 6) * Math.PI * 2 + r(), rad = 0.12 + r() * 0.14;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, hgt, 5), mat(C.reed));
      stem.position.set(Math.cos(a) * rad, hgt / 2, Math.sin(a) * rad); stem.castShadow = true;
      g.add(stem);
      if (i % 2 === 0) {
        const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.16, 3, 6), mat(C.cattail));
        tail.position.set(stem.position.x, hgt + 0.02, stem.position.z); tail.castShadow = true;
        g.add(tail);
      }
    }
    g.position.copy(this.pos(c, 0));
    return g;
  }

  private makeBug(c: number, r: () => number): BugView {
    const g = new THREE.Group();
    const kind = r() < 0.55 ? 0 : 1;
    const wings: THREE.Mesh[] = [];
    if (kind === 0) { // firefly: glowing tail + dark head
      const tail = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), new THREE.MeshStandardMaterial({ color: C.firefly, emissive: '#ffd84a', emissiveIntensity: 1.1, roughness: 0.6 }));
      tail.scale.set(1, 0.9, 1.25); tail.position.z = -0.04;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), mat('#4a4158'));
      head.position.z = 0.09;
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), new THREE.MeshBasicMaterial({ color: '#fff3a0', transparent: true, opacity: 0.22, depthWrite: false }));
      halo.position.z = -0.04;
      g.add(tail, head, halo);
    } else { // beetle: shiny round shell
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(r() < 0.5 ? C.beetleA : C.beetleB, { roughness: 0.5 }));
      shell.scale.set(0.95, 0.85, 1.15);
      const belly = new THREE.Mesh(new THREE.CircleGeometry(0.12, 14), mat('#3d3547'));
      belly.rotation.x = Math.PI / 2; belly.scale.set(0.95, 1.15, 1);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), mat('#3d3547'));
      head.position.set(0, 0.02, 0.13);
      g.add(shell, belly, head);
    }
    const wingMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
    for (const sgn of [-1, 1]) {
      const wgeo = new THREE.CircleGeometry(0.1, 10); wgeo.scale(1, 0.55, 1); wgeo.translate(0.1, 0, 0);
      const w = new THREE.Mesh(wgeo, wingMat);
      const pivot = new THREE.Group(); pivot.add(w); pivot.position.set(0, 0.08, -0.01); pivot.scale.x = sgn;
      g.add(pivot); wings.push(w);
    }
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
    g.rotation.y = r() * Math.PI * 2;
    g.position.copy(this.pos(c, 0.42));
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), new THREE.MeshBasicMaterial({ color: '#3f7e9a', transparent: true, opacity: 0.25, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.copy(this.pos(c, 0.005));
    this.overlay.add(g, shadow);
    return { cell: c, g, wings, phase: r() * 6.28, alive: true, shadow };
  }

  private makeArrow(): THREE.Group {
    // chevron on the pad rim + a small stripe, pointing along +Z
    const s = new THREE.Shape();
    s.moveTo(0, 0.26); s.lineTo(0.22, 0.02); s.lineTo(0.12, 0.02); s.lineTo(0, 0.14); s.lineTo(-0.12, 0.02); s.lineTo(-0.22, 0.02); s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false });
    geo.rotateX(Math.PI / 2); // shape +Y → world +Z, lying flat
    const g = new THREE.Group();
    const edge = new THREE.Mesh(geo, mat(C.arrowEdge));
    edge.scale.set(1.25, 1, 1.25); edge.position.set(0, 0.07, 0.24);
    const face = new THREE.Mesh(geo, mat(C.arrow, { emissive: '#fff1b8', emissiveIntensity: 0.25 }));
    face.position.set(0, 0.1, 0.28);
    g.add(edge, face);
    return g;
  }

  private makeFrog(f: Frog): FrogView {
    const g = new THREE.Group();
    const body = new THREE.Group();
    if (this.frogTemplate) body.add(this.frogTemplate.clone(true));
    else body.add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), mat('#7cc36a')));
    body.position.y = 0.05;
    const arrow = this.makeArrow();
    g.add(body, arrow);
    g.position.copy(this.pos(f.cell, 0));
    g.rotation.y = YAW[f.dir];
    this.overlay.add(g);
    return { g, body, arrow, yaw: YAW[f.dir] };
  }

  // ---- overlays ---------------------------------------------------------------------------
  private marks = new THREE.Group();
  showSelection(frogs: Frog[], sel: number, prev: FireEvent | null, hops: number[]): void {
    this.overlay.remove(this.marks);
    this.marks = new THREE.Group();
    this.overlay.add(this.marks);
    if (sel < 0) { this.selRing.visible = false; return; }
    this.selRing.visible = true;
    this.selRing.position.copy(this.pos(frogs[sel].cell, 0.07));
    if (prev) {
      const dotGeo = new THREE.CircleGeometry(0.09, 16);
      const eatGeo = new THREE.RingGeometry(0.17, 0.25, 24);
      const dm = new THREE.MeshBasicMaterial({ color: C.path, transparent: true, opacity: 0.85, depthWrite: false });
      const em = new THREE.MeshBasicMaterial({ color: C.tongue, transparent: true, opacity: 0.95, depthWrite: false });
      for (const c of prev.path) {
        const d = new THREE.Mesh(dotGeo, dm); d.rotation.x = -Math.PI / 2; d.position.copy(this.pos(c, 0.03)); this.marks.add(d);
      }
      for (const c of prev.eaten) {
        const d = new THREE.Mesh(eatGeo, em); d.rotation.x = -Math.PI / 2; d.position.copy(this.pos(c, 0.035)); this.marks.add(d);
      }
      if (prev.stop === 'frog' || prev.stop === 'blocker') {
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.44, 28), new THREE.MeshBasicMaterial({ color: prev.stop === 'frog' ? '#ffd36b' : '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.copy(this.pos(prev.stopCell, 0.09)); this.marks.add(ring);
      }
    }
    for (const c of hops) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.4, 28), new THREE.MeshBasicMaterial({ color: C.hop, transparent: true, opacity: 0.9, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.copy(this.pos(c, 0.08)); ring.userData.hop = true;
      this.marks.add(ring);
    }
  }

  // ---- animations -------------------------------------------------------------------------
  async rotateFrog(i: number, dir: Dir): Promise<void> {
    const fv = this.frogs[i];
    let target = YAW[dir];
    while (target - fv.yaw > Math.PI) target -= Math.PI * 2;
    while (target - fv.yaw < -Math.PI) target += Math.PI * 2;
    const from = fv.yaw; fv.yaw = target;
    audio.swish();
    await this.tweens.add(0.2, (k) => {
      fv.g.rotation.y = from + (target - from) * k;
      fv.body.scale.set(1 + 0.12 * Math.sin(k * Math.PI), 1 - 0.1 * Math.sin(k * Math.PI), 1 + 0.12 * Math.sin(k * Math.PI));
    }, { ease: ease.outBack });
  }

  async hopFrog(i: number, to: number): Promise<void> {
    const fv = this.frogs[i];
    const a = fv.g.position.clone(), b = this.pos(to, 0);
    audio.tap(1.3);
    await this.tweens.add(0.32, (k) => {
      fv.g.position.lerpVectors(a, b, k);
      fv.g.position.y = Math.sin(k * Math.PI) * 0.55;
    }, { ease: ease.inOutSine });
    fv.body.scale.set(1.15, 0.85, 1.15);
    this.tweens.add(0.2, (k) => fv.body.scale.set(1.15 - 0.15 * k, 0.85 + 0.15 * k, 1.15 - 0.15 * k));
    this.ripple(b, 0.9);
    audio.splash();
  }

  /** Reset frog transforms to a setup (used for undo/retry). */
  placeFrogs(frogs: Frog[]): void {
    frogs.forEach((f, i) => {
      const fv = this.frogs[i];
      fv.g.position.copy(this.pos(f.cell, 0)); fv.yaw = YAW[f.dir]; fv.g.rotation.y = fv.yaw; fv.body.scale.setScalar(1);
      fv.arrow.visible = true;
    });
  }

  resetBugs(): void {
    for (const b of this.bugs) { b.alive = true; b.g.visible = true; b.shadow.visible = true; b.g.scale.setScalar(1); }
  }

  setArrowsVisible(v: boolean): void { for (const f of this.frogs) f.arrow.visible = v; }

  ripple(at: THREE.Vector3, s = 1): void {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 32), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(at.x, 0.01, at.z);
    this.root.add(m);
    this.ripples.push({ m, t: 0, dur: 0.9, s });
  }

  /** Play one tongue event. onBug is called each time a bug is eaten. */
  async fire(ev: FireEvent, onBug: (n: number) => void, chainIdx: number): Promise<void> {
    const fv = this.frogs[ev.frog];
    const from = this.pos(ev.from, 0.32);
    const dirV = new THREE.Vector3(Math.sin(YAW[ev.dir]), 0, Math.cos(YAW[ev.dir]));
    // anticipation squash
    audio.chirp(1 + chainIdx * 0.08, 2);
    await this.tweens.add(0.12, (k) => fv.body.scale.set(1 + 0.15 * k, 1 - 0.18 * k, 1 + 0.15 * k));
    fv.body.scale.set(0.92, 1.15, 0.92);
    this.tweens.add(0.25, (k) => fv.body.scale.set(0.92 + 0.08 * k, 1.15 - 0.15 * k, 0.92 + 0.08 * k), { ease: ease.outBack });
    // tongue
    const tongue = new THREE.Group();
    const tubeGeo = new THREE.CylinderGeometry(0.05, 0.065, 1, 10); tubeGeo.rotateX(Math.PI / 2); tubeGeo.translate(0, 0, 0.5);
    const tm = mat(C.tongue, { roughness: 0.5, emissive: '#ff6f9a', emissiveIntensity: 0.15 });
    const tube = new THREE.Mesh(tubeGeo, tm); tube.castShadow = true;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), tm); tip.castShadow = true;
    tongue.add(tube, tip);
    tongue.position.copy(from).addScaledVector(dirV, 0.22);
    tongue.rotation.y = YAW[ev.dir];
    this.root.add(tongue);
    const reachCells = ev.path.length + (ev.stop === 'frog' || ev.stop === 'blocker' ? 0.62 : 0.3);
    const len = Math.max(0.15, reachCells - 0.22);
    const per = 0.075;
    const eatSet = new Set(ev.eaten);
    let eatenSoFar = 0;
    const bugAtStep = ev.path.map((c) => (eatSet.has(c) ? c : -1));
    let lastStep = -1;
    tube.scale.z = 0.001; tip.position.z = 0;
    audio.swish();
    await this.tweens.add(per * reachCells + 0.06, (k) => {
      const L = len * k;
      tube.scale.z = Math.max(0.001, L); tip.position.z = L;
      const cellsReached = Math.floor(L + 0.22 + 0.1);
      while (lastStep + 1 < cellsReached && lastStep + 1 < bugAtStep.length) {
        lastStep++;
        const c = bugAtStep[lastStep];
        if (c >= 0) { this.eatBug(c, eatenSoFar++); onBug(1); }
      }
    }, { ease: ease.linear });
    while (lastStep + 1 < bugAtStep.length) { lastStep++; const c = bugAtStep[lastStep]; if (c >= 0) { this.eatBug(c, eatenSoFar++); onBug(1); } }
    if (ev.stop === 'frog') {
      const hv = this.frogs[ev.hitFrog];
      audio.tap(1.6);
      this.tweens.add(0.3, (k) => { hv.body.position.y = 0.05 + Math.sin(k * Math.PI) * 0.25; }, { ease: ease.outCubic });
      if (ev.triggered) this.ripple(hv.g.position, 1.2);
    } else if (ev.stop === 'blocker') {
      audio.thud(0.6);
    }
    await this.tweens.wait(0.08);
    await this.tweens.add(0.16, (k) => { const L = len * (1 - k); tube.scale.z = Math.max(0.001, L); tip.position.z = L; }, { ease: ease.inCubic });
    this.root.remove(tongue);
    tubeGeo.dispose(); tm.dispose();
  }

  private eatBug(c: number, n: number): void {
    const b = this.bugs.find((x) => x.cell === c && x.alive);
    if (!b) return;
    b.alive = false;
    const at = b.g.position.clone();
    audio.pop(1 + n * 0.12);
    this.fx.burst(at, { count: 8, colors: ['#fff3a0', '#ffd84a', '#ffffff'], speed: 1.4, up: 1.6, size: 0.09, gravity: 4, life: 0.5, shape: 'star' });
    this.ripple(at, 0.6);
    const g = b.g;
    this.tweens.add(0.15, (k) => g.scale.setScalar(1 - k)).then(() => { g.visible = false; b.shadow.visible = false; });
  }

  async celebrate(stars: number): Promise<void> {
    for (const fv of this.frogs) {
      const d = Math.random() * 0.2;
      this.tweens.add(0.45, (k) => { fv.body.position.y = 0.05 + Math.sin(k * Math.PI) * 0.35 * (stars / 3 + 0.3); }, { delay: d });
    }
    await this.tweens.wait(0.55);
  }

  update(dt: number, reduced: boolean): void {
    this.time += dt;
    const t = this.time;
    for (const b of this.bugs) {
      if (!b.alive) continue;
      const base = this.pos(b.cell, 0.42);
      b.g.position.y = base.y + (reduced ? 0 : Math.sin(t * 2.2 + b.phase) * 0.06);
      b.g.position.x = base.x + (reduced ? 0 : Math.sin(t * 0.9 + b.phase) * 0.05);
      const flap = reduced ? 0.4 : 0.4 + Math.sin(t * 38 + b.phase) * 0.5;
      for (const w of b.wings) w.parent!.rotation.z = flap;
    }
    this.ripples = this.ripples.filter((r) => {
      r.t += dt;
      const k = r.t / r.dur;
      if (k >= 1) { this.root.remove(r.m); r.m.geometry.dispose(); (r.m.material as THREE.Material).dispose(); return false; }
      r.m.scale.setScalar(r.s * (1 + k * 1.8));
      (r.m.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
      return true;
    });
    // gentle selection pulse and idle breathing
    if (this.selRing.visible) this.selRing.scale.setScalar(1 + (reduced ? 0 : Math.sin(t * 5) * 0.04));
    for (const m of this.marks.children) if (m.userData.hop) m.scale.setScalar(1 + (reduced ? 0 : Math.sin(t * 4) * 0.08));
  }

  /** Board-plane bounding box for camera focus. */
  focusBox(): THREE.Box3 {
    const hw = this.p.w / 2 + 0.75, hh = this.p.h / 2 + 0.75;
    return new THREE.Box3(new THREE.Vector3(-hw, -0.2, -hh), new THREE.Vector3(hw, 0.6, hh));
  }

  cellCenter(c: number): THREE.Vector3 { return this.pos(c, 0.05); }
  cellAtPoint(x: number, z: number): number {
    const cx = Math.round(x + (this.p.w - 1) / 2), cy = Math.round(z + (this.p.h - 1) / 2);
    if (cx < 0 || cy < 0 || cx >= this.p.w || cy >= this.p.h) return -1;
    return cy * this.p.w + cx;
  }
  neighbor(c: number, d: Dir): number { return step(this.p, c, d); }
}
