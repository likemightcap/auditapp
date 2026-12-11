import { useEffect, useMemo, useRef, useState } from "react";
import { frameChoices, glazingChoices, normalizeFrame, normalizeGlazing } from "../shared/openings";

export interface WindowModalSubmit {
  widthFt: number;
  heightFt: number;
  glazing?: string;
  frame?: string;
}

interface WindowModalProps {
  isOpen: boolean;
  variant?: "modal" | "docked";
  onCollapse?: () => void;
  title?: string;
  initialWidthFt: number;
  initialHeightFt: number;
  // Glazing and frame fields appear only when initial values are supplied (not for skylights).
  initialGlazing?: string;
  initialFrame?: string;
  onCancel: () => void;
  onSubmit: (payload: WindowModalSubmit) => void;
  onLiveChange?: (payload: WindowModalSubmit) => void;
}

const WINDOW_PRESETS: Array<{ widthFt: number; heightFt: number }> = [
  { widthFt: 2, heightFt: 3 },
  { widthFt: 3, heightFt: 4 },
  { widthFt: 3, heightFt: 5 },
  { widthFt: 3, heightFt: 6 },
  { widthFt: 4, heightFt: 4 },
  { widthFt: 4, heightFt: 5 },
  { widthFt: 5, heightFt: 4 },
  { widthFt: 6, heightFt: 4 },
];

const CUSTOM_PRESET_KEY = "custom";

function presetKey(widthFt: number, heightFt: number): string {
  return `${widthFt}x${heightFt}`;
}

function findPresetKey(widthFt: number, heightFt: number): string | null {
  const found = WINDOW_PRESETS.find((preset) => preset.widthFt === widthFt && preset.heightFt === heightFt);
  return found ? presetKey(found.widthFt, found.heightFt) : null;
}

function clampToPositiveInt(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.max(1, Math.round(value));
}

export function WindowModal({
  isOpen,
  variant = "modal",
  onCollapse,
  title = "WINDOW",
  initialWidthFt,
  initialHeightFt,
  initialGlazing,
  initialFrame,
  onCancel,
  onSubmit,
  onLiveChange,
}: WindowModalProps) {
  const showProperties = initialGlazing !== undefined && initialFrame !== undefined;
  const [glazing, setGlazing] = useState(normalizeGlazing(initialGlazing));
  const [frame, setFrame] = useState(normalizeFrame(initialFrame));
  const [widthFt, setWidthFt] = useState(3);
  const [heightFt, setHeightFt] = useState(4);
  const [widthDraft, setWidthDraft] = useState("3");
  const [heightDraft, setHeightDraft] = useState("4");
  const [selectedPreset, setSelectedPreset] = useState<string>(presetKey(3, 4));
  const [isLiveChangeReady, setIsLiveChangeReady] = useState(false);
  const initialLivePayloadRef = useRef<WindowModalSubmit | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setIsLiveChangeReady(false);
    const nextWidth = clampToPositiveInt(initialWidthFt);
    const nextHeight = clampToPositiveInt(initialHeightFt);
    const nextPresetKey = findPresetKey(nextWidth, nextHeight);
    setWidthFt(nextWidth);
    setHeightFt(nextHeight);
    setWidthDraft(String(nextWidth));
    setHeightDraft(String(nextHeight));
    setSelectedPreset(nextPresetKey ?? CUSTOM_PRESET_KEY);
    const nextGlazing = normalizeGlazing(initialGlazing);
    const nextFrame = normalizeFrame(initialFrame);
    setGlazing(nextGlazing);
    setFrame(nextFrame);
    initialLivePayloadRef.current = {
      widthFt: nextWidth,
      heightFt: nextHeight,
      ...(showProperties ? { glazing: nextGlazing, frame: nextFrame } : {}),
    };
  }, [initialFrame, initialGlazing, initialHeightFt, initialWidthFt, isOpen, showProperties]);

  useEffect(() => {
    if (!isOpen) {
      setIsLiveChangeReady(false);
      return;
    }
    const frame = requestAnimationFrame(() => setIsLiveChangeReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, [initialHeightFt, initialWidthFt, isOpen]);

  const canSubmit = useMemo(() => widthFt >= 1 && heightFt >= 1, [heightFt, widthFt]);

  const syncPresetFromValues = (nextWidth: number, nextHeight: number) => {
    const matched = findPresetKey(nextWidth, nextHeight);
    setSelectedPreset(matched ?? CUSTOM_PRESET_KEY);
  };

  useEffect(() => {
    if (!isOpen || !onLiveChange || !canSubmit || !isLiveChangeReady) {
      return;
    }
    const payload: WindowModalSubmit = { widthFt, heightFt, ...(showProperties ? { glazing, frame } : {}) };
    const baseline = initialLivePayloadRef.current;
    if (
      baseline &&
      baseline.widthFt === payload.widthFt &&
      baseline.heightFt === payload.heightFt &&
      baseline.glazing === payload.glazing &&
      baseline.frame === payload.frame
    ) {
      return;
    }
    // Remember what was sent so a re-render with the same values does not send it again.
    initialLivePayloadRef.current = payload;
    onLiveChange(payload);
  }, [canSubmit, frame, glazing, heightFt, isLiveChangeReady, isOpen, onLiveChange, showProperties, widthFt]);

  if (!isOpen) {
    return null;
  }

  const isDocked = variant === "docked";

  return (
    <div
      className={`modal-backdrop ${isDocked ? "modal-backdrop-docked" : ""}`}
      onPointerDown={isDocked ? undefined : onCancel}
    >
      <section
        className={`text-modal ${isDocked ? "modal-panel-docked" : ""}`}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {isDocked && onCollapse && (
          <button
            type="button"
            className="modal-panel-collapse-btn"
            aria-label="Collapse edit panel"
            title="Collapse"
            onClick={onCollapse}
          >
            ▼
          </button>
        )}
        <h2>{title}</h2>

        <div className="modal-row">
          <label>SIZE:</label>
          <select
            value={selectedPreset}
            onChange={(event) => {
              const value = event.target.value;
              setSelectedPreset(value);
              if (value === CUSTOM_PRESET_KEY) {
                return;
              }
              const [nextWidthRaw, nextHeightRaw] = value.split("x");
              const nextWidth = clampToPositiveInt(Number(nextWidthRaw));
              const nextHeight = clampToPositiveInt(Number(nextHeightRaw));
              setWidthFt(nextWidth);
              setHeightFt(nextHeight);
              setWidthDraft(String(nextWidth));
              setHeightDraft(String(nextHeight));
            }}
          >
            {WINDOW_PRESETS.map((preset) => (
              <option key={presetKey(preset.widthFt, preset.heightFt)} value={presetKey(preset.widthFt, preset.heightFt)}>
                {`${preset.widthFt}' x ${preset.heightFt}'`}
              </option>
            ))}
            <option value={CUSTOM_PRESET_KEY}>CUSTOM</option>
          </select>
        </div>

        <div className="modal-row">
          <label>WIDTH:</label>
          <div className="stepper">
            <button
              type="button"
              onClick={() => {
                const nextWidth = Math.max(1, widthFt - 1);
                setWidthFt(nextWidth);
                setWidthDraft(String(nextWidth));
                syncPresetFromValues(nextWidth, heightFt);
              }}
            >
              ▼
            </button>
            <input
              type="number"
              min={1}
              step={1}
              value={widthDraft}
              onChange={(event) => {
                const raw = event.target.value;
                setWidthDraft(raw);
                if (raw.trim() === "") {
                  return;
                }
                const parsed = Number(raw);
                if (!Number.isFinite(parsed)) {
                  return;
                }
                const nextWidth = clampToPositiveInt(parsed);
                setWidthFt(nextWidth);
                syncPresetFromValues(nextWidth, heightFt);
              }}
              onBlur={() => {
                if (widthDraft.trim() === "") {
                  setWidthDraft(String(widthFt));
                  return;
                }
                const parsed = Number(widthDraft);
                if (!Number.isFinite(parsed)) {
                  setWidthDraft(String(widthFt));
                  return;
                }
                const nextWidth = clampToPositiveInt(parsed);
                setWidthFt(nextWidth);
                setWidthDraft(String(nextWidth));
                syncPresetFromValues(nextWidth, heightFt);
              }}
            />
            <span className="unit">'</span>
            <button
              type="button"
              onClick={() => {
                const nextWidth = Math.max(1, widthFt + 1);
                setWidthFt(nextWidth);
                setWidthDraft(String(nextWidth));
                syncPresetFromValues(nextWidth, heightFt);
              }}
            >
              ▲
            </button>
          </div>
        </div>

        <div className="modal-row">
          <label>HEIGHT:</label>
          <div className="stepper">
            <button
              type="button"
              onClick={() => {
                const nextHeight = Math.max(1, heightFt - 1);
                setHeightFt(nextHeight);
                setHeightDraft(String(nextHeight));
                syncPresetFromValues(widthFt, nextHeight);
              }}
            >
              ▼
            </button>
            <input
              type="number"
              min={1}
              step={1}
              value={heightDraft}
              onChange={(event) => {
                const raw = event.target.value;
                setHeightDraft(raw);
                if (raw.trim() === "") {
                  return;
                }
                const parsed = Number(raw);
                if (!Number.isFinite(parsed)) {
                  return;
                }
                const nextHeight = clampToPositiveInt(parsed);
                setHeightFt(nextHeight);
                syncPresetFromValues(widthFt, nextHeight);
              }}
              onBlur={() => {
                if (heightDraft.trim() === "") {
                  setHeightDraft(String(heightFt));
                  return;
                }
                const parsed = Number(heightDraft);
                if (!Number.isFinite(parsed)) {
                  setHeightDraft(String(heightFt));
                  return;
                }
                const nextHeight = clampToPositiveInt(parsed);
                setHeightFt(nextHeight);
                setHeightDraft(String(nextHeight));
                syncPresetFromValues(widthFt, nextHeight);
              }}
            />
            <span className="unit">'</span>
            <button
              type="button"
              onClick={() => {
                const nextHeight = Math.max(1, heightFt + 1);
                setHeightFt(nextHeight);
                setHeightDraft(String(nextHeight));
                syncPresetFromValues(widthFt, nextHeight);
              }}
            >
              ▲
            </button>
          </div>
        </div>

        {showProperties && (
          <>
            <div className="modal-row">
              <label>GLAZING:</label>
              <select value={glazing} onChange={(event) => setGlazing(event.target.value)}>
                {glazingChoices.map((choice) => (
                  <option key={choice.code} value={choice.code}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="modal-row">
              <label>FRAME:</label>
              <select value={frame} onChange={(event) => setFrame(event.target.value)}>
                {frameChoices.map((choice) => (
                  <option key={choice.code} value={choice.code}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="okay"
            disabled={!canSubmit}
            onClick={() => onSubmit({ widthFt, heightFt, ...(showProperties ? { glazing, frame } : {}) })}
          >
            OKAY
          </button>
          <button type="button" className="cancel" onClick={onCancel}>
            CANCEL
          </button>
        </div>
      </section>
    </div>
  );
}
