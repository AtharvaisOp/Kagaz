import { useId, useState } from 'react';

/**
 * A password input with a show/hide toggle. Document passwords are not site
 * credentials, so password managers are asked not to save or fill them.
 */
export function PasswordField({
  id,
  label,
  value,
  onChange,
  hint,
  error,
  disabled,
  autoFocus,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hint?: string;
  /** Shown only after the user has interacted, to avoid shouting on open. */
  readonly error?: string | null;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const hintId = useId();
  const errorId = useId();
  const describedBy =
    [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') ||
    undefined;
  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-field-control">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          data-dialog-autofocus={autoFocus ? '' : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="password-field-toggle"
          aria-controls={id}
          aria-label={
            visible
              ? `Hide ${label.toLowerCase()}`
              : `Show ${label.toLowerCase()}`
          }
          disabled={disabled}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint ? (
        <p id={hintId} className="extract-dialog-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="extract-dialog-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
