import { DeleteObject } from "./DeleteObject";
import { FeetStepper } from "./FeetStepper";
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
  variant?: "modal" | "docked" | "floating";
  onDelete?: () => void;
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
  onDelete,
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

  const resize = (nextWidth: number, nextHeight: number) => {
    setWidthFt(nextWidth);
    setHeightFt(nextHeight);
    setSelectedPreset(findPresetKey(nextWidth, nextHeight) ?? CUSTOM_PRESET_KEY);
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

  const isFloating = variant === "floating";
  const isDocked = variant === "docked" || isFloating;

  return (
    <div
      className={isFloating ? "object-frame" : `modal-backdrop ${isDocked ? "modal-backdrop-docked" : ""}`}
      onPointerDown={isDocked ? undefined : onCancel}
    >
      <section
        className={isFloating ? "object-frame" : `text-modal ${isDocked ? "modal-panel-docked" : ""}`}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {isDocked && onDelete && <DeleteObject onDelete={onDelete} />}
        <h2>{title}</h2>

        <div className="modal-row object-more object-presets">
          <label>SIZE:</label>
          <div className="choices">{WINDOW_PRESETS.map(({widthFt:w,heightFt:h})=><button key={presetKey(w,h)} aria-pressed={selectedPreset===presetKey(w,h)} onClick={()=>resize(w,h)}>{w}′ × {h}′</button>)}</div>
        </div>

        <FeetStepper label="Width" value={widthFt} floating={isFloating} onChange={(next) => resize(next, heightFt)} />

        <FeetStepper label="Height" value={heightFt} floating={isFloating} onChange={(next) => resize(widthFt, next)} />

        {showProperties && (
          <>
            <div className="modal-row object-more">
              <label>GLAZING:</label>
              <select value={glazing} onChange={(event) => setGlazing(event.target.value)}>
                {glazingChoices.map((choice) => (
                  <option key={choice.code} value={choice.code}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="modal-row object-more">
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
            {isFloating ? "Done" : "OKAY"}
          </button>
          <button type="button" className="cancel" onClick={onCancel}>
            {isFloating ? "Cancel" : "CANCEL"}
          </button>
        </div>
      </section>
    </div>
  );
}
