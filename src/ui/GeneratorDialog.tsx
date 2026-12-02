import { createSignal, For, untrack, type Element } from 'solid-js';
import {
  GENERATOR_DEFINITIONS,
  type GeneratorDefinition,
  type GeneratorKind,
  type GeneratorParams,
} from '../app/generators';
import { Dialog } from './Dialog';
import styles from './GeneratorDialog.module.css';

export interface GeneratorDialogProps {
  readonly definition: GeneratorDefinition;
  readonly onGenerate: (kind: GeneratorKind, params: GeneratorParams) => void;
  readonly onClose: () => void;
}

/** The parametric generator dialog (T5.50): numeric fields driven by the generator definition. */
export function GeneratorDialog(props: GeneratorDialogProps): Element {
  // The definition never changes while the dialog is open: capture it once,
  // because reading it reactively races the close that nulls the parent signal.
  const definition = untrack(() => props.definition);
  const initial = untrack(() => {
    const values: Record<string, number> = {};
    for (const field of definition.fields) values[field.key] = field.default;
    return values;
  });
  const [values, setValues] = createSignal(initial);

  const generate = () => {
    props.onGenerate(definition.kind, values());
    props.onClose();
  };

  return (
    <Dialog title={definition.title} onClose={() => props.onClose()} testId="generator-dialog">
      <For each={definition.fields}>
        {(field) => (
          <label class={styles.label}>
            {field.label}
            <input
              type="number"
              min={field.min}
              max={field.max}
              step={field.step}
              value={values()[field.key]}
              data-testid={`generator-${field.key}`}
              onInput={(event) => {
                const next = { ...values() };
                next[field.key] = Number(event.currentTarget.value) || field.default;
                setValues(next);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  generate();
                }
              }}
            />
          </label>
        )}
      </For>
      <div class={styles.actions}>
        <button type="button" data-testid="generator-generate" onClick={() => generate()}>
          Generate
        </button>
        <button type="button" onClick={() => props.onClose()}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

export { GENERATOR_DEFINITIONS };
