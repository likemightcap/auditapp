import { useEffect, useState } from "react";

function wholeFeet(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.round(value)) : 1;
}

interface FeetStepperProps {
  label: string;
  value: number;
  onChange: (next: number) => void;
  floating?: boolean;
}

// Whole-foot entry shared by the opening editors. Typing may be blank mid-edit; the last valid size stays saved.
export function FeetStepper({ label, value, onChange, floating }: FeetStepperProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft((current) => (current.trim() !== "" && wholeFeet(Number(current)) === value ? current : String(value)));
  }, [value]);

  const step = (delta: number) => {
    const next = Math.max(1, value + delta);
    setDraft(String(next));
    onChange(next);
  };

  return (
    <div className="modal-row object-size">
      <label>{floating ? label : `${label.toUpperCase()}:`}</label>
      <div className="stepper">
        <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} onClick={() => step(-1)}>
          {floating ? "−" : "▼"}
        </button>
        <input
          type="number"
          inputMode="numeric"
          aria-label={`${label} in feet`}
          min={1}
          step={1}
          value={draft}
          onFocus={(event) => { if (floating) event.target.select(); }}
          onChange={(event) => {
            setDraft(event.target.value);
            const parsed = Number(event.target.value);
            if (event.target.value.trim() !== "" && Number.isFinite(parsed)) onChange(wholeFeet(parsed));
          }}
          onBlur={() => setDraft(String(value))}
        />
        <span className="unit">{floating ? "ft" : "'"}</span>
        <button type="button" aria-label={`Increase ${label.toLowerCase()}`} onClick={() => step(1)}>
          {floating ? "+" : "▲"}
        </button>
      </div>
    </div>
  );
}
