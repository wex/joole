/**
 * Prefab preview (T5.39): a small orbitable wireframe view of the selected
 * prefab. Self-contained canvas projection — the main renderer is a
 * single-canvas multi-view surface, so the preview does its own simple
 * orthographic wireframe projection instead of a second GL target.
 */
import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { parseMap } from '@core/formats/index';
import { analyzeBrush, extractWireframe } from '@core/geom/index';
import { isSnippetText, snippetToPastePatch } from '../app/snippet';
import { applyPatch, createEmptyDocument } from '@core/doc/index';
import type { Vec3 } from '@core/types/index';
import styles from './PrefabPreview.module.css';

interface Edge3 {
  readonly a: Vec3;
  readonly b: Vec3;
}

/** Collects the wireframe edges of every brush in a prefab text. */
function prefabEdges(text: string): Edge3[] {
  try {
    let doc;
    if (isSnippetText(text)) {
      const { patch } = snippetToPastePatch(createEmptyDocument(), text);
      doc = patch ? applyPatch(createEmptyDocument(), patch) : createEmptyDocument();
    } else {
      doc = parseMap(text);
    }
    const edges: Edge3[] = [];
    for (const node of doc.nodes.values()) {
      if (node.kind !== 'brush') continue;
      const wire = extractWireframe(analyzeBrush(node).polygons);
      for (const [ia, ib] of wire.edges) {
        const a = wire.vertices[ia];
        const b = wire.vertices[ib];
        if (a && b) edges.push({ a, b });
      }
    }
    return edges;
  } catch {
    return [];
  }
}

export function PrefabPreview(props: {
  readonly text: () => string | null;
  readonly version: () => number;
}) {
  const [yaw, setYaw] = createSignal(0.6);
  const [pitch, setPitch] = createSignal(0.4);
  const [edges, setEdges] = createSignal<Edge3[]>([]);
  let canvas: HTMLCanvasElement | undefined;
  let dragging = false;

  createEffect(
    () => [props.version(), props.text()] as const,
    ([, text]) => {
      setEdges(text ? prefabEdges(text) : []);
    },
  );

  const draw = () => {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const list = edges();
    if (list.length === 0) return;
    // Centre the model and scale it to fit.
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const { a, b } of list) {
      for (const p of [a, b]) {
        for (let i = 0; i < 3; i++) {
          min[i] = Math.min(min[i]!, p[i]!);
          max[i] = Math.max(max[i]!, p[i]!);
        }
      }
    }
    const centre: Vec3 = [
      (min[0]! + max[0]!) / 2,
      (min[1]! + max[1]!) / 2,
      (min[2]! + max[2]!) / 2,
    ];
    const extent = Math.max(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!, 1);
    const scale = (Math.min(w, h) * 0.8) / extent;
    const cy = Math.cos(yaw());
    const sy = Math.sin(yaw());
    const cp = Math.cos(pitch());
    const sp = Math.sin(pitch());
    const project = (p: Vec3): [number, number] => {
      const x = p[0] - centre[0];
      const y = p[1] - centre[1];
      const z = p[2] - centre[2];
      // yaw around z, then pitch around the rotated x.
      const x1 = x * cy - y * sy;
      const y1 = x * sy + y * cy;
      const y2 = y1 * cp - z * sp;
      const z2 = y1 * sp + z * cp;
      void z2;
      return [w / 2 + x1 * scale, h / 2 - y2 * scale];
    };
    ctx.strokeStyle = '#9ba3ae';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const { a, b } of list) {
      const [ax, ay] = project(a);
      const [bx, by] = project(b);
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
    }
    ctx.stroke();
  };

  createEffect(
    () => [edges(), yaw(), pitch()] as const,
    () => {
      draw();
    },
  );

  onCleanup(() => {
    dragging = false;
  });

  return (
    <Show when={edges().length > 0}>
      <canvas
        ref={canvas}
        class={styles.canvas}
        width={180}
        height={140}
        data-testid="prefab-preview"
        onPointerDown={(e) => {
          dragging = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          setYaw((v) => v + e.movementX * 0.01);
          setPitch((v) => Math.max(-1.5, Math.min(1.5, v + e.movementY * 0.01)));
        }}
        onPointerUp={() => {
          dragging = false;
        }}
      />
    </Show>
  );
}
