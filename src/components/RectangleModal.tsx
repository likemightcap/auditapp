import { DeleteObject } from "./DeleteObject";
import type {MapEntity} from '../types'
import { useEffect, useMemo, useRef, useState } from "react";
import type { CeilingType, FloorPreset } from "../types";
import { CAPE_COD_MIN_SPAN_FT, isCapeCodCeiling } from "../utils/capeCodCeiling";

export interface RectangleModalSubmit {
  label: string;
  widthFt: number;
  heightFt: number;
  color: string;
  unconditioned: boolean;
  // Attic drawn beside living space on a regular level.
  atticArea?: boolean;
  ceilingType: CeilingType;
  standardHeightFt: number;
  lowHeightFt: number;
  highHeightFt: number;
}

export interface RectangleModalInitialValues extends RectangleModalSubmit {}

interface RectangleModalProps {
  placement?:boolean; shape?:MapEntity;
  isOpen: boolean;
  variant?: "modal" | "docked";
  onDelete?: () => void;
  bumpOutHostEdge?: "top" | "bottom" | "left" | "right" | null;
  isAtticFloor?: boolean;
  atticPreset?: "Flat" | "Vault";
  floorPreset?: FloorPreset;
  floorUnconditioned?: boolean;
  initialValues: RectangleModalInitialValues;
  onCancel: () => void;
  onSubmit: (payload: RectangleModalSubmit) => void;
  onLiveChange?: (payload: RectangleModalSubmit) => void;
}

const COLORS = ["BLUE", "GREEN", "RED", "YELLOW"] as const;
const STANDARD_LABEL_OPTIONS = [
  "",
  "Garage",
  "Shed",
  "Kneewall",
  "Sunroom",
  "Porch/Patio",
  "Car Port",
  "Open Space",
  "Garage (conditioned)",
  "Custom",
] as const;
const BASEMENT_LABEL_OPTIONS = ["Basement", "Crawlspace", "Slab"] as const;
const ATTIC_LABEL_OPTIONS = ["Flat", "Slope", "Vault", "Storage Space"] as const;

type RectangleLabelOption = string;

function resolveLabelSelection(
  initialLabel: string,
  options: readonly string[],
): { option: RectangleLabelOption; customLabel: string } {
  const trimmed = initialLabel.trim();
  if (!trimmed) {
    return { option: options[0] ?? "", customLabel: "" };
  }

  const matched = options.find(
    (option) => option !== "Custom" && option.toLowerCase() === trimmed.toLowerCase(),
  );

  if (matched) {
    return { option: matched, customLabel: "" };
  }

  if (!options.includes("Custom")) {
    return { option: options[0] ?? "", customLabel: "" };
  }

  return { option: "Custom", customLabel: initialLabel };
}

function normalizeRectangleColor(value: string): string {
  const normalized = String(value).toUpperCase();
  return COLORS.includes(normalized as (typeof COLORS)[number]) ? normalized : "BLUE";
}

function defaultRectangleColorForOptions(unconditioned: boolean, ceilingType: CeilingType): string {
  if (unconditioned) {
    return "RED";
  }
  if (
    ceilingType === "cathedral" ||
    ceilingType === "cathedral-horizontal" ||
    isCapeCodCeiling(ceilingType) ||
    ceilingType === "sloped" ||
    ceilingType === "sloped-horizontal"
  ) {
    return "GREEN";
  }
  return "BLUE";
}

function colorSwatch(color: string): { fill: string; border: string } {
  switch (color.toUpperCase()) {
    case "BLUE":
      return { fill: "#a9dcd0", border: "#5fa897" };
    case "GREEN":
      return { fill: "#b5d38c", border: "#82a354" };
    case "RED":
      return { fill: "#eda893", border: "#c2735b" };
    case "YELLOW":
      return { fill: "#f0cf6b", border: "#c79f33" };
    default:
      return { fill: "#a9dcd0", border: "#5fa897" };
  }
}

function clampToPositiveInt(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.max(1, Math.round(value));
}

function adjustValue(setter: (next: number) => void, current: number, delta: number) {
  setter(clampToPositiveInt(current + delta));
}

function StepperField({
  value,
  onChange,
}: {
  value: number;
  onChange: (next: number) => void;
}) {
  const [draftValue, setDraftValue] = useState(String(value));

  useEffect(() => {
    setDraftValue(String(value));
  }, [value]);

  return (
    <div className="stepper">
      <button type="button" onClick={() => adjustValue(onChange, value, -1)}>
        ▼
      </button>
      <input
        type="number"
        min={1}
        step={1}
        value={draftValue}
        onChange={(event) => {
          const raw = event.target.value;
          setDraftValue(raw);
          if (raw.trim() === "") {
            return;
          }
          const parsed = Number(raw);
          if (!Number.isFinite(parsed)) {
            return;
          }
          onChange(clampToPositiveInt(parsed));
        }}
        onBlur={() => {
          if (draftValue.trim() === "") {
            setDraftValue(String(value));
            return;
          }
          const parsed = Number(draftValue);
          if (!Number.isFinite(parsed)) {
            setDraftValue(String(value));
            return;
          }
          const normalized = clampToPositiveInt(parsed);
          onChange(normalized);
          setDraftValue(String(normalized));
        }}
      />
      <span className="unit">'</span>
      <button type="button" onClick={() => adjustValue(onChange, value, 1)}>
        ▲
      </button>
    </div>
  );
}

export function RectangleModal({
  placement,shape,
  isOpen,
  variant = "modal",
  onDelete,
  bumpOutHostEdge = null,
  isAtticFloor: isAtticLevel = false,
  atticPreset = "Flat",
  floorPreset,
  floorUnconditioned = false,
  initialValues,
  onCancel,
  onSubmit,
  onLiveChange,
}: RectangleModalProps) {
  const isBasementFloor = floorPreset === "BASEMENT_CRAWLSPACE";
  const [atticArea, setAtticArea] = useState(Boolean(initialValues.atticArea));
  // The tool panel places living space; an existing area is changed to attic from its editor.
  const canBeAttic = !placement && !isAtticLevel && !isBasementFloor && bumpOutHostEdge === null;
  const isAtticFloor = isAtticLevel || atticArea;
  const initialAtticFloor = isAtticLevel || Boolean(initialValues.atticArea);
  const initialOptions = initialAtticFloor ? ATTIC_LABEL_OPTIONS : isBasementFloor ? BASEMENT_LABEL_OPTIONS : STANDARD_LABEL_OPTIONS;
  const labelOptions: readonly string[] = isAtticFloor
    ? ATTIC_LABEL_OPTIONS
    : isBasementFloor
      ? BASEMENT_LABEL_OPTIONS
      : STANDARD_LABEL_OPTIONS;
  const supportsCustomLabel = labelOptions.some((option) => option === "Custom");
  const isVerticalBumpOutHost = bumpOutHostEdge === "left" || bumpOutHostEdge === "right";
  const widthLabel = bumpOutHostEdge ? (isVerticalBumpOutHost ? "DEPTH:" : "SPAN:") : "WIDTH:";
  const heightLabel = bumpOutHostEdge ? (isVerticalBumpOutHost ? "SPAN:" : "DEPTH:") : "HEIGHT:";

  const [labelOption, setLabelOption] = useState<RectangleLabelOption>("");
  const [customLabel, setCustomLabel] = useState("");
  const [color, setColor] = useState("BLUE");
  const [widthFt, setWidthFt] = useState(12);
  const [heightFt, setHeightFt] = useState(12);
  const [unconditioned, setUnconditioned] = useState(false);
  const [ceilingType, setCeilingType] = useState<CeilingType>("standard");
  const [standardHeightFt, setStandardHeightFt] = useState(8);
  const [lowHeightFt, setLowHeightFt] = useState(8);
  const [highHeightFt, setHighHeightFt] = useState(12);
  const [colorManuallySet, setColorManuallySet] = useState(false);
  const [isLiveChangeReady, setIsLiveChangeReady] = useState(false);
  const initialLivePayloadRef = useRef<RectangleModalSubmit | null>(null);
  const customLabelInputRef = useRef<HTMLInputElement | null>(null);
  const isBasementCrawlspace = isBasementFloor && labelOption === "Crawlspace";
  const isBasementSlab = isBasementFloor && labelOption === "Slab";
  const showBasementCrawlspaceUnconditioned = isBasementCrawlspace && !floorUnconditioned;
  const isOpenSpace = labelOption === "Open Space";
  const effectiveUnconditioned = atticArea || isBasementSlab || isOpenSpace || unconditioned;
  const effectiveCeilingType: CeilingType = isBasementSlab || isOpenSpace ? "none" : ceilingType;
  const capeCodSpanFt = effectiveCeilingType === "cape-cod-horizontal" ? heightFt : widthFt;
  const capeCodSizeError = isCapeCodCeiling(effectiveCeilingType) && capeCodSpanFt < CAPE_COD_MIN_SPAN_FT;

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setIsLiveChangeReady(false);
    const resolvedLabel = resolveLabelSelection(initialValues.label ?? "", initialOptions);
    const nextColor = normalizeRectangleColor(initialValues.color);
    const nextWidthFt = clampToPositiveInt(initialValues.widthFt);
    const nextHeightFt = clampToPositiveInt(initialValues.heightFt);
    const nextUnconditioned = Boolean(initialValues.unconditioned);
    const nextCeilingType = initialValues.ceilingType;
    const nextStandardHeightFt = clampToPositiveInt(initialValues.standardHeightFt);
    const nextLowHeightFt = clampToPositiveInt(initialValues.lowHeightFt);
    const nextHighHeightFt = clampToPositiveInt(initialValues.highHeightFt);

    setAtticArea(Boolean(initialValues.atticArea));
    setLabelOption(resolvedLabel.option);
    setCustomLabel(resolvedLabel.customLabel);
    setColor(nextColor);
    setWidthFt(nextWidthFt);
    setHeightFt(nextHeightFt);
    setUnconditioned(nextUnconditioned);
    setCeilingType(nextCeilingType);
    setStandardHeightFt(nextStandardHeightFt);
    setLowHeightFt(nextLowHeightFt);
    setHighHeightFt(nextHighHeightFt);
    setColorManuallySet(false);

    if (initialAtticFloor) {
      setCeilingType("standard");
      setStandardHeightFt(8);
      setLowHeightFt(8);
      setHighHeightFt(12);
    }

    const isBaselineBasementSlab = isBasementFloor && resolvedLabel.option === "Slab";
    initialLivePayloadRef.current = {
      label: resolvedLabel.option === "Custom" ? resolvedLabel.customLabel.trim() : resolvedLabel.option,
      color: nextColor,
      widthFt: nextWidthFt,
      heightFt: nextHeightFt,
      unconditioned: isBaselineBasementSlab ? true : nextUnconditioned,
      atticArea: Boolean(initialValues.atticArea),
      ceilingType: isBaselineBasementSlab ? "none" : initialAtticFloor ? "standard" : nextCeilingType,
      standardHeightFt: initialAtticFloor ? 8 : nextStandardHeightFt,
      highHeightFt: initialAtticFloor ? 12 : nextHighHeightFt,
      lowHeightFt: initialAtticFloor ? 8 : nextLowHeightFt,
    };
  }, [initialValues, initialAtticFloor, initialOptions, isBasementFloor, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setIsLiveChangeReady(false);
      return;
    }
    const frame = requestAnimationFrame(() => setIsLiveChangeReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, [initialValues, initialAtticFloor, initialOptions, isBasementFloor, isOpen]);

  useEffect(() => {
    if (!isOpen || !supportsCustomLabel || labelOption !== "Custom") {
      return;
    }
    requestAnimationFrame(() => {
      customLabelInputRef.current?.focus();
      customLabelInputRef.current?.select();
    });
  }, [isOpen, labelOption, supportsCustomLabel]);

  const canSubmit = useMemo(() => {
    if (widthFt < 1 || heightFt < 1) {
      return false;
    }
    if (isAtticFloor) {
      return true;
    }
    if (effectiveCeilingType === "none") {
      return true;
    }
    if (effectiveCeilingType === "standard") {
      return standardHeightFt >= 1;
    }
    if (capeCodSizeError) {
      return false;
    }
    if (effectiveCeilingType === "cathedral" || effectiveCeilingType === "cathedral-horizontal" || isCapeCodCeiling(effectiveCeilingType)) {
      return lowHeightFt >= 1 && highHeightFt >= 1 && highHeightFt >= lowHeightFt;
    }
    return lowHeightFt >= 1 && highHeightFt >= 1;
  }, [capeCodSizeError, effectiveCeilingType, heightFt, highHeightFt, isAtticFloor, lowHeightFt, standardHeightFt, widthFt]);

  const sideLabels = useMemo(() => {
    if (ceilingType === "sloped-horizontal") {
      return { first: "LEFT:", second: "RIGHT:" };
    }
    if (ceilingType === "sloped") {
      return { first: "TOP:", second: "BOTTOM:" };
    }
    return { first: "HIGH:", second: "LOW:" };
  }, [ceilingType]);

  useEffect(() => {
    if (!isOpen || !onLiveChange || !canSubmit || !isLiveChangeReady) {
      return;
    }

    const payload: RectangleModalSubmit = {
      label: supportsCustomLabel && labelOption === "Custom" ? customLabel.trim() : labelOption,
      color,
      widthFt,
      heightFt,
      unconditioned: effectiveUnconditioned,
      atticArea,
      ceilingType: isAtticFloor ? "standard" : effectiveCeilingType,
      standardHeightFt: isAtticFloor ? 8 : standardHeightFt,
      highHeightFt: isAtticFloor ? 12 : highHeightFt,
      lowHeightFt: isAtticFloor ? 8 : lowHeightFt,
    };

    const baseline = initialLivePayloadRef.current;
    if (
      baseline &&
      baseline.label === payload.label &&
      baseline.color === payload.color &&
      baseline.widthFt === payload.widthFt &&
      baseline.heightFt === payload.heightFt &&
      baseline.unconditioned === payload.unconditioned &&
      baseline.atticArea === payload.atticArea &&
      baseline.ceilingType === payload.ceilingType &&
      baseline.standardHeightFt === payload.standardHeightFt &&
      baseline.highHeightFt === payload.highHeightFt &&
      baseline.lowHeightFt === payload.lowHeightFt
    ) {
      return;
    }

    initialLivePayloadRef.current=payload;
    onLiveChange(payload);
  }, [
    atticArea,
    canSubmit,
    color,
    customLabel,
    effectiveCeilingType,
    effectiveUnconditioned,
    heightFt,
    highHeightFt,
    isLiveChangeReady,
    isAtticFloor,
    isOpen,
    labelOption,
    lowHeightFt,
    onLiveChange,
    standardHeightFt,
    supportsCustomLabel,
    widthFt,
  ]);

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
        className={`rectangle-modal ${isDocked ? "modal-panel-docked" : ""}`}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {isDocked && onDelete && <DeleteObject onDelete={onDelete} />}
        <h2>{shape?"CUSTOM SHAPE":"RECTANGLE"}</h2>

        {canBeAttic && (
          <div className="modal-row">
            <label>USE:</label>
            <div className="choices presets" role="group" aria-label="Use of this area">
              <button type="button" aria-pressed={!atticArea} onClick={() => {
                if (!atticArea) return;
                setAtticArea(false); setLabelOption(""); setCustomLabel(""); setUnconditioned(false);
                setColor("BLUE"); setColorManuallySet(false); setCeilingType("standard");
              }}>Living space</button>
              <button type="button" aria-pressed={atticArea} onClick={() => {
                if (atticArea) return;
                setAtticArea(true); setLabelOption(atticPreset); setCustomLabel(""); setUnconditioned(true);
                setColor(atticPreset === "Vault" ? "YELLOW" : "RED"); setColorManuallySet(false);
                setCeilingType("standard"); setStandardHeightFt(8); setLowHeightFt(8); setHighHeightFt(12);
              }}>Attic area</button>
            </div>
          </div>
        )}
        {atticArea && <p>Attic beside living space. It counts toward attic insulation, not floor area, volume or HVAC zones.</p>}

        <div className="modal-row">
          <label>PRESET:</label>
          <div className="choices presets">{labelOptions.map(nextOption=><button key={nextOption} type="button" aria-pressed={labelOption===nextOption} onClick={()=>{
              if(!nextOption){setUnconditioned(false);setColor("BLUE");setColorManuallySet(false);setCeilingType("standard");setStandardHeightFt(8);setLowHeightFt(8);setHighHeightFt(12)}
              setLabelOption(nextOption);
              if (!supportsCustomLabel || nextOption !== "Custom") {
                setCustomLabel("");
              }

              if (labelOption === "Open Space" && nextOption !== "Open Space") {
                setCeilingType("standard");
                setUnconditioned(false);
                setColor("BLUE");
                setColorManuallySet(false);
              }
              if (nextOption === "Open Space") {
                setCeilingType("none");
                setUnconditioned(true);
                setColor("YELLOW");
                setColorManuallySet(false);
              }
              if (nextOption === "Garage (conditioned)") {
                setUnconditioned(false);
                setColor(defaultRectangleColorForOptions(false, ceilingType));
                setColorManuallySet(false);
              }
              if (
                nextOption === "Garage" ||
                nextOption === "Shed" ||
                nextOption === "Sunroom" ||
                nextOption === "Kneewall" ||
                nextOption === "Car Port" ||
                nextOption === "Porch/Patio"
              ) {
                setUnconditioned(true);
                setColor("RED");
                setColorManuallySet(false);
              }

              if (isAtticFloor) {
                if (nextOption === "Slope" || nextOption === "Vault") {
                  setColor("YELLOW");
                  setColorManuallySet(false);
                } else if (nextOption === "Storage Space") {
                  setColor("BLUE");
                  setColorManuallySet(false);
                } else if (nextOption === "Flat") {
                  setColor("RED");
                  setColorManuallySet(false);
                }
              }

              if (isBasementFloor && nextOption === "Crawlspace") {
                setColor("YELLOW");
                setColorManuallySet(false);
                setCeilingType("standard");
                setStandardHeightFt(4);
              }

              if (isBasementFloor && nextOption === "Slab") {
                setColor("RED");
                setColorManuallySet(false);
                setCeilingType("none");
                setUnconditioned(true);
              }

              if (isBasementFloor && nextOption === "Basement") {
                setUnconditioned(false);
              }
            }}>{nextOption||"Conditioned Space"}</button>)}</div>
        </div>

        {supportsCustomLabel && labelOption === "Custom" && (
          <div className="modal-row">
            <label>CUSTOM LABEL:</label>
            <input
              ref={customLabelInputRef}
              type="text"
              value={customLabel}
              onChange={(event) => setCustomLabel(event.target.value)}
              placeholder="Type custom label"
              autoFocus
            />
          </div>
        )}

        <div className="modal-row">
          <label>COLOR:</label>
          <div className="modal-chip-row" role="radiogroup" aria-label="Rectangle color">
            {COLORS.map((item) => {
              const swatch = colorSwatch(item);
              const active = color === item;
              return (
                <button
                  key={item}
                  type="button"
                  className={`modal-color-chip ${active ? "is-active" : ""}`}
                  style={{ backgroundColor: swatch.fill, borderColor: swatch.border }}
                  onClick={() => {
                    setColor(item);
                    setColorManuallySet(true);
                  }}
                  aria-label={item === "BLUE" ? "MINT" : item}
                  aria-pressed={active}
                />
              );
            })}
          </div>
        </div>

        {!placement && !shape && (<>
        <div className="modal-row">
          <label>{widthLabel}</label>
          <StepperField value={widthFt} onChange={setWidthFt} />
        </div>

        <div className="modal-row">
          <label>{heightLabel}</label>
          <StepperField value={heightFt} onChange={setHeightFt} />
        </div>

        </>)}
        {!isAtticFloor && (!isBasementFloor || showBasementCrawlspaceUnconditioned) && (
          <div className="modal-row">
            <label>UNCONDITIONED:</label>
            <label className="modal-checkbox rect-unconditioned-checkbox" htmlFor="rectUnconditioned">
              <input
                id="rectUnconditioned"
                type="checkbox"
                checked={effectiveUnconditioned}
                disabled={isOpenSpace}
                onChange={(event) => {
                  const nextUnconditioned = event.target.checked;
                  setUnconditioned(nextUnconditioned);
                  if (!colorManuallySet && !isBasementFloor) {
                    setColor(defaultRectangleColorForOptions(nextUnconditioned, ceilingType));
                  }
                }}
              />
              <span>{isOpenSpace ? "Open to below. Place upper windows here. Set room height below." : "Exclude from area and volume"}</span>
            </label>
          </div>
        )}

        {isAtticLevel && (
          <div className="modal-row">
            <label>EXCLUDE:</label>
            <label className="modal-checkbox rect-unconditioned-checkbox" htmlFor="rectAtticUnconditioned">
              <input
                id="rectAtticUnconditioned"
                type="checkbox"
                checked={unconditioned}
                onChange={(event) => setUnconditioned(event.target.checked)}
              />
              <span>Exclude from total attic area</span>
            </label>
          </div>
        )}

        {!isAtticFloor && !isOpenSpace && (
          <>
            <div className="modal-row ceiling-row">
              <label>CEILING TYPE:</label>
              <select
                value={isBasementSlab ? "none" : ceilingType}
                disabled={isBasementSlab}
                onChange={(event) => {
                  if (isBasementSlab) {
                    return;
                  }
                  const nextCeilingType = event.target.value as CeilingType;
                  setCeilingType(nextCeilingType);
                  if (!colorManuallySet) {
                    setColor(defaultRectangleColorForOptions(unconditioned, nextCeilingType));
                  }
                }}
              >
                <option value="none">NO CEILING</option>
                <option value="standard">STANDARD</option>
                <option value="cathedral">CATHEDRAL (VERTICAL)</option>
                <option value="cathedral-horizontal">CATHEDRAL (HORIZONTAL)</option>
                <option value="cape-cod" disabled={bumpOutHostEdge !== null}>CAPE COD (VERTICAL)</option>
                <option value="cape-cod-horizontal" disabled={bumpOutHostEdge !== null}>CAPE COD (HORIZONTAL)</option>
                <option value="sloped">SLOPED (VERTICAL)</option>
                <option value="sloped-horizontal">SLOPED (HORIZONTAL)</option>
              </select>
            </div>

            {isCapeCodCeiling(effectiveCeilingType) && (
              <p role={capeCodSizeError || highHeightFt < lowHeightFt ? "alert" : undefined}>
                {capeCodSizeError
                  ? "Cape Cod requires at least 6 feet across the three sections. Increase the width (vertical) or height (horizontal)."
                  : highHeightFt < lowHeightFt
                    ? "HIGH must be greater than or equal to LOW."
                    : "Drag either dotted divider in focus mode to resize the flat center. Both slopes stay equal; each section is at least 2 feet wide."}
              </p>
            )}

            {effectiveCeilingType === "none" ? null : effectiveCeilingType === "standard" ? (
              <div className="modal-row">
                <label>{isBasementFloor && labelOption === "Crawlspace" ? "HEIGHT:" : "CEILING HEIGHT:"}</label>
                <StepperField value={standardHeightFt} onChange={setStandardHeightFt} />
              </div>
            ) : (
              <div className="dual-heights">
                <div className="compact-input-row">
                  <label>{sideLabels.first}</label>
                  <StepperField value={highHeightFt} onChange={setHighHeightFt} />
                </div>
                <div className="compact-input-row">
                  <label>{sideLabels.second}</label>
                  <StepperField value={lowHeightFt} onChange={setLowHeightFt} />
                </div>
              </div>
            )}
          </>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="okay"
            disabled={!canSubmit}
            onClick={() =>
              onSubmit({
                label: supportsCustomLabel && labelOption === "Custom" ? customLabel.trim() : labelOption,
                color,
                widthFt,
                heightFt,
                unconditioned: effectiveUnconditioned,
                atticArea,
                ceilingType: isAtticFloor ? "standard" : effectiveCeilingType,
                standardHeightFt: isAtticFloor ? 8 : standardHeightFt,
                highHeightFt: isAtticFloor ? 12 : highHeightFt,
                lowHeightFt: isAtticFloor ? 8 : lowHeightFt,
              })
            }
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
