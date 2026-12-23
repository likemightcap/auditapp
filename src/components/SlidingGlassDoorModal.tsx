import { DeleteObject } from "./DeleteObject";
import { FeetStepper } from "./FeetStepper";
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
  variant?: "modal" | "docked" | "floating";
  onDelete?: () => void;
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
  onDelete,
  initialWidthFt,
  initialHeightFt,
  onCancel,
  onSubmit,
  onLiveChange,
}: SlidingGlassDoorModalProps) {
  const [widthFt, setWidthFt] = useState(6);
  const [heightFt, setHeightFt] = useState(7);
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
        <h2>SLIDING GLASS DOOR</h2>
        {picker && <div className="object-more object-wide">{picker}</div>}

        <FeetStepper label="Width" value={widthFt} floating={isFloating} onChange={setWidthFt} />

        <FeetStepper label="Height" value={heightFt} floating={isFloating} onChange={setHeightFt} />

        <div className="modal-row object-more">
          <label>DOOR TYPE:</label>
          <span>{labelFor(doorTypeChoices, SLIDING_DOOR_TYPE)}</span>
        </div>
        <div className="modal-row object-more">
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
