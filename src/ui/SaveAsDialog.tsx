import { createSignal, untrack } from 'solid-js';
import { Dialog } from './Dialog';
import styles from './SaveAsDialog.module.css';

export interface SaveAsDialogProps {
  readonly currentName: string | null;
  readonly onClose: () => void;
  readonly onSave: (name: string) => void;
}

/** The Save As dialog (T5.3): one name field, applied immediately. */
export function SaveAsDialog(props: SaveAsDialogProps) {
  // The dialog edits a copy: the initial name is read once, not tracked.
  const initial = untrack(() => (props.currentName ?? 'untitled').replace(/\.joole\.json$/i, ''));
  const [name, setName] = createSignal(initial);
  let input: HTMLInputElement | undefined;
  queueMicrotask(() => input?.select());
  const save = () => {
    if (!name().trim()) {
      return;
    }
    props.onSave(name());
    props.onClose();
  };
  return (
    <Dialog title="Save Project As" onClose={props.onClose} testId="save-as-dialog">
      <label class={styles.label}>
        File name
        <input
          ref={input}
          type="text"
          data-testid="save-as-name"
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              save();
            }
          }}
        />
      </label>
      <div class={styles.actions}>
        <button type="button" data-testid="save-as-go" disabled={!name().trim()} onClick={save}>
          Save
        </button>
      </div>
    </Dialog>
  );
}
