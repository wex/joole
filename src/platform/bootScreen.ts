/**
 * The start-up screen (T6.1): static markup in `index.html` (see
 * `public/boot.css`) so the page never stays black while the start-up chain
 * runs its awaits. `main.ts` reports each stage through `bootStatus`, calls
 * `bootDone` right before the shell mounts, and reports a failure through
 * `bootFailure`, which swaps the status for the error text and a Reload
 * button. The strict CSP forbids inline scripts, so the button is wired here
 * instead of in the markup.
 */

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(`#boot ${selector}`);
}

/** Updates the one status line of the boot screen. */
export function bootStatus(text: string): void {
  const status = element<HTMLDivElement>('[data-boot-status]');
  if (status) status.textContent = text;
}

/**
 * Reports a start-up failure: the status line is replaced by the error text
 * and a Reload button. Returns false so a catch block can stay one line.
 */
export function bootFailure(error: unknown): false {
  console.error('Joole failed to start:', error);
  const boot = document.querySelector<HTMLDivElement>('#boot');
  const message = element<HTMLDivElement>('[data-boot-error]');
  if (message) {
    message.textContent = `Joole failed to start: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }
  const reload = element<HTMLButtonElement>('[data-boot-reload]');
  if (reload) {
    reload.addEventListener('click', () => location.reload());
  }
  if (boot) boot.classList.add('failed');
  return false;
}

/** Removes the boot screen, right before the editor shell mounts. */
export function bootDone(): void {
  document.querySelector('#boot')?.remove();
}
