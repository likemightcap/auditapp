import { useEffect, useMemo, useRef, useState } from "react";
import {
  doorTypeChoices,
  glassCoverageChoices,
  labelFor,
  SLIDING_DOOR_GLASS_COVERAGE,
  SLIDING_DOOR_TYPE,
} from "../shared/openings";

export interface SlidingGlassDoorModalSubmit {
  widthFt: number;
  heightFt: number;
}

interface SlidingGlassDoorModalProps {
  picker?:React.ReactNode;
  isOpen: boolean;
  variant?: "modal" | "docked";
  onCollapse?: () => void;
  initialWidthFt: number;
  initialHeightFt: number;
  onCancel: () => void;
  onSubmit: (payload: SlidingGlassDoorModalSubmit) => void;
  onLiveChange?: (payload: SlidingGlassDoorModalSubmit) => void;
}

function clampToPositiveInt(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.max(1, Math.round(value));
}

export function SlidingGlassDoorModal({
  picker,
  isOpen,
  variant = "modal",
  onCollapse,
  initialWidthFt,
  initialHeightFt,
  onCancel,
  onSubmit,
  onLiveChange,
}: SlidingGlassDoorModalProps) {
  const [widthFt, setWidthFt] = useState(6);
  const [heightFt, setHeightFt] = useState(7);
  const [widthDraft, setWidthDraft] = useState("6");
  const [heightDraft, setHeightDraft] = useState("7");
  const [isLiveChangeReady, setIsLiveChangeReady] = useState(false);
  const initialLivePayloadRef = useRef<SlidingGlassDoorModalSubmit | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setIsLiveChangeReady(false);
    const nextWidth = clampToPositiveInt(initialWidthFt);
    const nextHeight = clampToPositiveInt(initialHeightFt);
    setWidthFt(nextWidth);
    setHeightFt(nextHeight);
    setWidthDraft(String(nextWidth));
    setHeightDraft(String(nextHeight));
    initialLivePayloadRef.current = {
      widthFt: nextWidth,
      heightFt: nextHeight,
    };
  }, [initialHeightFt, initialWidthFt, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setIsLiveChangeReady(false);
      return;
    }
    const frame = requestAnimationFrame(() => setIsLiveChangeReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, [initialHeightFt, initialWidthFt, isOpen]);

  const canSubmit = useMemo(() => widthFt >= 1 && heightFt >= 1, [heightFt, widthFt]);

  useEffect(() => {
    if (!isOpen || !onLiveChange || !canSubmit || !isLiveChangeReady) {
      return;
    }
    const payload: SlidingGlassDoorModalSubmit = { widthFt, heightFt };
    const baseline = initialLivePayloadRef.current;
    if (baseline && baseline.widthFt === payload.widthFt && baseline.heightFt === payload.heightFt) {
      return;
    }
    initialLivePayloadRef.current=payload;
    onLiveChange(payload);
  }, [canSubmit, heightFt, isLiveChangeReady, isOpen, onLiveChange, widthFt]);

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
        <h2>SLIDING GLASS DOOR</h2>
        {picker}

        <div className="modal-row">
          <label>WIDTH:</label>
          <div className="stepper">
            <button
              type="button"
              onClick={() => {
                setWidthFt((value) => {
                  const next = Math.max(1, value - 1);
                  setWidthDraft(String(next));
                  return next;
                });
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
                setWidthFt(clampToPositiveInt(parsed));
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
              }}
            />
            <span className="unit">'</span>
            <button
              type="button"
              onClick={() => {
                setWidthFt((value) => {
                  const next = Math.max(1, value + 1);
                  setWidthDraft(String(next));
                  return next;
                });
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
                setHeightFt((value) => {
                  const next = Math.max(1, value - 1);
                  setHeightDraft(String(next));
                  return next;
                });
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
                setHeightFt(clampToPositiveInt(parsed));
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
              }}
            />
            <span className="unit">'</span>
            <button
              type="button"
              onClick={() => {
                setHeightFt((value) => {
                  const next = Math.max(1, value + 1);
                  setHeightDraft(String(next));
                  return next;
                });
              }}
            >
              ▲
            </button>
          </div>
        </div>

        <div className="modal-row">
          <label>DOOR TYPE:</label>
          <span>{labelFor(doorTypeChoices, SLIDING_DOOR_TYPE)}</span>
        </div>
        <div className="modal-row">
          <label>GLASS:</label>
          <span>{labelFor(glassCoverageChoices, SLIDING_DOOR_GLASS_COVERAGE)}</span>
        </div>

        <div className="modal-actions">
          <button
            type="button"
            className="okay"
            disabled={!canSubmit}
            onClick={() => onSubmit({ widthFt, heightFt })}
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
