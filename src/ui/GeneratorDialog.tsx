import { createSignal, For, type Element } from 'solid-js';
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
  const initial: Record<string, number> = {};
  for (const field of props.definition.fields) initial[field.key] = field.default;
  const [values, setValues] = createSignal(initial);

  const generate = () => {
    props.onGenerate(props.definition.kind, values());
    props.onClose();
  };

  return (
    <Dialog title={props.definition.title} onClose={props.onClose} testId="generator-dialog">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          generate();
        }}
      >
        <For each={props.definition.fields}>
          {(field) => (
            <label class={styles.label}>
              <span>{field.label}</span>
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
              />
            </label>
          )}
        </For>
        <div class={styles.actions}>
          <button type="submit" data-testid="generator-generate">
            Generate
          </button>
          <button type="button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export { GENERATOR_DEFINITIONS };
