export interface SegmentOption<T extends string | number> {
  readonly value: T;
  readonly label: string;
  /** Short secondary text, e.g. "Print". */
  readonly detail?: string;
}

/**
 * A native radio group drawn as a compact segmented control. Radios keep
 * arrow-key navigation and form semantics; only their appearance changes.
 */
export function OptionSegments<T extends string | number>({
  name,
  legend,
  options,
  value,
  onChange,
  disabled = false,
  hint,
}: {
  readonly name: string;
  readonly legend: string;
  readonly options: readonly SegmentOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly disabled?: boolean;
  readonly hint?: string;
}) {
  const hintId = hint ? `${name}-hint` : undefined;
  return (
    <fieldset
      className="option-group"
      disabled={disabled}
      aria-describedby={hintId}
    >
      <legend>{legend}</legend>
      <div className="option-segments">
        {options.map((option) => (
          <label className="option-segment" key={String(option.value)}>
            <input
              type="radio"
              name={name}
              value={String(option.value)}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span>
              <strong>{option.label}</strong>
              {option.detail ? <small>{option.detail}</small> : null}
            </span>
          </label>
        ))}
      </div>
      {hint ? (
        <p id={hintId} className="extract-dialog-hint">
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}
