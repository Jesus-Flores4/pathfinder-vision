// Draggable four-corner editor drawn as an SVG over the original image.
// The SVG's viewBox is the image's pixel size, so every coordinate here is an image-pixel coordinate:
// screen positions are converted with the SVG's own transform (getScreenCTM), never passed to OpenCV directly.
import type { Pt, Quad } from './protocol';
import { clampPt } from './geometry';

const NS = 'http://www.w3.org/2000/svg';
const LABELS = ['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'];
const SHORT = ['TL', 'TR', 'BR', 'BL'];

export class CornerEditor {
  private w = 1; private h = 1;
  private q: Quad | null = null;
  private poly: SVGPolygonElement;
  private handles: SVGGElement[] = [];
  private enabled = true;

  constructor(private svg: SVGSVGElement, private onChange: (q: Quad) => void) {
    this.poly = document.createElementNS(NS, 'polygon');
    this.poly.setAttribute('class', 'quad');
    svg.appendChild(this.poly);
    for (let i = 0; i < 4; i++) {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'handle');
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'button');
      g.setAttribute('aria-roledescription', 'draggable corner');
      g.setAttribute('aria-label', `${LABELS[i]} corner. Drag, or use the arrow keys.`);
      const ring = document.createElementNS(NS, 'circle'); ring.setAttribute('class', 'ring');
      const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('class', 'dot');
      const text = document.createElementNS(NS, 'text'); text.textContent = SHORT[i];
      g.append(ring, dot, text);
      this.bindDrag(g, i);
      svg.appendChild(g);
      this.handles.push(g);
    }
    new ResizeObserver(() => this.render()).observe(svg);
    this.hide();
  }

  setImageSize(w: number, h: number) {
    this.w = w; this.h = h;
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }

  show(q: Quad) { this.q = q.map((p) => clampPt(p, this.w, this.h)) as Quad; this.svg.style.display = ''; this.render(); }
  hide() { this.q = null; this.svg.style.display = 'none'; }
  get quad(): Quad | null { return this.q ? (this.q.map((p) => ({ ...p })) as Quad) : null; }
  setEnabled(on: boolean) { this.enabled = on; this.svg.classList.toggle('locked', !on); }

  /** Image pixels per screen pixel, so handles keep the same on-screen size at any zoom. */
  private unit() { const r = this.svg.getBoundingClientRect(); return r.width ? this.w / r.width : 1; }

  private render() {
    if (!this.q) return;
    const u = this.unit();
    this.poly.setAttribute('points', this.q.map((p) => `${p.x},${p.y}`).join(' '));
    this.poly.style.strokeWidth = String(2.5 * u);
    this.handles.forEach((g, i) => {
      const p = this.q![i];
      g.setAttribute('transform', `translate(${p.x} ${p.y})`);
      const [ring, dot, text] = g.children as unknown as [SVGCircleElement, SVGCircleElement, SVGTextElement];
      ring.setAttribute('r', String(16 * u)); ring.style.strokeWidth = String(2 * u);
      dot.setAttribute('r', String(4 * u));
      text.setAttribute('y', String(-22 * u)); text.style.fontSize = `${12 * u}px`;
      g.setAttribute('aria-description', `At x ${Math.round(p.x)}, y ${Math.round(p.y)} image pixels`);
    });
  }

  private toImage(ev: PointerEvent): Pt {
    const ctm = this.svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
    return clampPt({ x: pt.x, y: pt.y }, this.w, this.h);
  }

  private move(i: number, p: Pt) {
    if (!this.q) return;
    this.q[i] = clampPt(p, this.w, this.h);
    this.render();
    this.onChange(this.quad!);
  }

  private bindDrag(g: SVGGElement, i: number) {
    let dragging = false;
    g.addEventListener('pointerdown', (ev) => {
      if (!this.enabled) return;
      dragging = true; g.setPointerCapture(ev.pointerId); g.classList.add('active'); ev.preventDefault();
    });
    g.addEventListener('pointermove', (ev) => { if (dragging) this.move(i, this.toImage(ev)); });
    const end = (ev: PointerEvent) => { if (!dragging) return; dragging = false; g.classList.remove('active'); g.releasePointerCapture(ev.pointerId); };
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
    g.addEventListener('keydown', (ev) => {
      if (!this.enabled || !this.q) return;
      const step = (ev.shiftKey ? 0.02 : 0.004) * Math.max(this.w, this.h);
      const d: Record<string, Pt> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
      const v = d[ev.key]; if (!v) return;
      ev.preventDefault();
      this.move(i, { x: this.q[i].x + v.x, y: this.q[i].y + v.y });
    });
  }
}
