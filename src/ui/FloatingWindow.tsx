import { createSignal, For, onSettled, type Element } from 'solid-js';
import { clampToViewport, resizeRect, type WindowRect } from '@app/windowGeometry';
import styles from './FloatingWindow.module.css';

export interface FloatingWindowProps {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: Element;
  /** Persisted geometry, or null for the default position. */
  readonly initial: WindowRect | null;
  /** Called with the live geometry after every drag or resize. */
  readonly onGeometry: (rect: WindowRect) => void;
  readonly testId?: string;
}

const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;

const DEFAULT_RECT: WindowRect = { x: 120, y: 90, width: 480, height: 380 };

/**
 * The design system's non-modal floating window (T6.7): no scrim, so the
 * editor stays usable underneath. Dragged by the title bar, resized from
 * the edges and corners, kept inside the viewport on window resize, Escape
 * closes it when it has the focus. Geometry is reported through
 * `onGeometry` for persistence. Position and size are set through the
 * CSSOM, never an inline style attribute.
 */
export function FloatingWindow(props: FloatingWindowProps) {
  let el: HTMLDivElement | undefined;
  const [rect, setRect] = createSignal<WindowRect>(props.initial ?? DEFAULT_RECT);
  const [focused, setFocused] = createSignal(false);

  const applyRect = (next: WindowRect) => {
    setRect(next);
    if (el) {
      // The CSSOM path: no inline style attribute in the markup.
      el.style.left = `${next.x}px`;
      el.style.top = `${next.y}px`;
      el.style.width = `${next.width}px`;
      el.style.height = `${next.height}px`;
    }
  };

  onSettled(() => {
    applyRect(clampToViewport(rect(), { width: window.innerWidth, height: window.innerHeight }));
    const onWindowResize = () => {
      const clamped = clampToViewport(rect(), {
        width: window.innerWidth,
        height: window.innerHeight,
      });
      if (clamped.x !== rect().x || clamped.y !== rect().y) {
        applyRect(clamped);
        props.onGeometry(clamped);
      }
    };
    window.addEventListener('resize', onWindowResize);
    // Solid 2: the cleanup is returned, onCleanup is forbidden here.
    return () => window.removeEventListener('resize', onWindowResize);
  });

  /** Shared pointer-drag driver for the title bar and the resize handles. */
  const drag = (
    event: PointerEvent,
    move: (start: WindowRect, dx: number, dy: number) => WindowRect,
  ) => {
    event.preventDefault();
    const start = rect();
    const sx = event.clientX;
    const sy = event.clientY;
    const onMove = (e: PointerEvent) => {
      applyRect(move(start, e.clientX - sx, e.clientY - sy));
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      props.onGeometry(rect());
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
  };

  const keyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      props.onClose();
    }
  };

  return (
    <div
      ref={el}
      class={`${styles.window} ${focused() ? styles.focused : ''}`}
      role="dialog"
      aria-label={props.title}
      data-testid={props.testId ?? 'floating-window'}
      tabindex="-1"
      onKeyDown={keyDown}
      onFocusIn={() => setFocused(true)}
      onFocusOut={() => setFocused(false)}
    >
      <div
        class={styles.titlebar}
        data-testid="floating-window-titlebar"
        onPointerDown={(e) =>
          drag(e, (start, dx, dy) => ({ ...start, x: start.x + dx, y: start.y + dy }))
        }
      >
        <h2 class={styles.title}>{props.title}</h2>
        <button
          type="button"
          class={styles.close}
          aria-label="Close"
          onClick={() => props.onClose()}
        >
          ×
        </button>
      </div>
      <div class={styles.content}>{props.children}</div>
      <For each={HANDLES}>
        {(edges) => (
          <div
            class={`${styles.handle} ${styles[`handle${edges[0]!.toUpperCase()}${edges.slice(1)}` as keyof typeof styles] ?? ''}`}
            data-testid={`floating-window-resize-${edges}`}
            onPointerDown={(e) => drag(e, (start, dx, dy) => resizeRect(start, edges, dx, dy))}
          />
        )}
      </For>
    </div>
  );
}

export { clampToViewport };
