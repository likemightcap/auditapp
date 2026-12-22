import {ModelSwitch} from '../model3d/ModelSwitch'
import {Glyph,Options} from '../tools/Panels'
import {isStair,stairNames} from '../utils/paths'
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { calculateProjectDetailsReport } from "../utils/calculations";
import { useEditor } from "../state/EditorContext";
import { createEntityFromTool } from "../state/editorReducer";
import { TOOL_DEFINITIONS } from "../tools/toolDefinitions";
import { exportProjectAsJson, importProjectFromJson } from "../utils/persistence";
import { parseLayoutProject } from "../layout/layoutDocument";
import { useLayoutActivity } from "../layout/useLayoutActivity";
import { getUtilityIconByToolId, isUtilityToolId } from "../assets/utilityIcons";
import compassIcon from "../../assets/svgs/compass-icon.svg";
import { UtilityLabelModal } from "./UtilityLabelModal";
import type { UtilityLabelInitialValues, UtilityLabelSubmit } from "./UtilityLabelModal";
import { ExportPdfModal } from "./ExportPdfModal";
import type { ExportPdfStyleOptions, ExportPdfThemePreset } from "./ExportPdfModal";
import { GRAYSCALE_COLOR_TOKEN } from "./ExportPdfModal";
import { screenToWorld, snapPointToGrid } from "../utils/geometry";
import type { MapEntity, Orientation, Project, ToolId } from "../types";
import { FloorSceneClient } from "../layout-export/renderClient";
import { floorViewport, type ProjectFrame } from "../layout-export/projectFrame";


const ORIENTATION_LABELS: Record<Orientation, string> = {
  N: "North",
  NE: "Northeast",
  E: "East",
  SE: "Southeast",
  S: "South",
  SW: "Southwest",
  W: "West",
  NW: "Northwest",
};

function toSafeFileBaseName(projectName: string): string {
  const normalized = String(projectName ?? "")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return normalized || "home-layout";
}

interface UtilityDragState {
  toolId: ToolId;
  pointerId: number;
  x: number;
  y: number;
}

interface UtilityLabelModalState {
  entityId: string;
  initialValues: UtilityLabelInitialValues;
}

interface LevelRender {
  name: string;
  pngDataUrl: string;
}

const UTILITY_EXPORT_ENTITY_SELECTORS = [
  ".map-entity-condenser",
  ".map-entity-heater",
  ".map-entity-dhw",
  ".map-entity-gas",
  ".map-entity-electric",
  ".map-entity-other",
  ".ghost-entity-utility",
].join(", ");

function isUtilityEntityType(type: MapEntity["type"]): boolean {
  return type === "condenser" || type === "heater" || type === "dhw" || type === "gas" || type === "electric" || type === "other";
}

function removeElementsBySelector(root: ParentNode, selector: string): void {
  for (const element of Array.from(root.querySelectorAll(selector))) {
    element.remove();
  }
}

function findWorkspaceBackgroundRect(svg: SVGSVGElement): SVGRectElement | null {
  return svg.querySelector("rect[fill='url(#workspace-bg)']");
}

function getGridLines(svg: SVGSVGElement): SVGLineElement[] {
  return Array.from(svg.querySelectorAll("line[data-export-grid='true']"));
}

function markGridLines(svg: SVGSVGElement): void {
  const baseGridLines = svg.querySelectorAll<SVGLineElement>("line[stroke='#a8c8ee']");
  for (const line of Array.from(baseGridLines)) {
    line.setAttribute("data-export-grid", "true");
  }
}

function recolorVisibleStrokes(svg: SVGSVGElement, stroke: string): void {
  const stroked = svg.querySelectorAll<SVGElement>("line,path,rect,circle,ellipse,polygon,polyline");
  for (const element of Array.from(stroked)) {
    const currentStroke = element.getAttribute("stroke");
    if (!currentStroke) {
      continue;
    }
    const normalized = currentStroke.trim().toLowerCase();
    if (normalized === "none" || normalized === "transparent" || normalized.startsWith("url(")) {
      continue;
    }
    element.setAttribute("stroke", stroke);
  }
}

function recolorAllText(svg: SVGSVGElement, fill: string, stroke: string): void {
  const texts = svg.querySelectorAll<SVGTextElement>("text");
  for (const text of Array.from(texts)) {
    text.setAttribute("fill", fill);
    if (stroke === "none") {
      text.setAttribute("stroke", "none");
      text.setAttribute("stroke-width", "0");
      text.style.setProperty("stroke", "none", "important");
      text.style.setProperty("stroke-width", "0", "important");
      text.style.setProperty("paint-order", "normal", "important");
    } else {
      text.setAttribute("stroke", stroke);
      text.style.setProperty("stroke", stroke, "important");
    }
    text.style.setProperty("fill", fill, "important");
  }
}

function applyExportThemePreset(svg: SVGSVGElement, preset: ExportPdfThemePreset): void {
  if (preset === "default" || preset === "standard") {
    return;
  }

  const backgroundRect = findWorkspaceBackgroundRect(svg);
  const gridLines = getGridLines(svg);

  if (preset === "light") {
    if (backgroundRect) {
      backgroundRect.setAttribute("fill", "#ffffff");
    }
    for (const line of gridLines) {
      line.setAttribute("stroke", "#f6f8fb");
      line.setAttribute("opacity", "0.22");
    }

    recolorVisibleStrokes(svg, "#35584f");
    recolorAllText(svg, "#243e37", "none");

    for (const ceilingText of Array.from(svg.querySelectorAll<SVGTextElement>("text.ceiling-number, text.ceiling-caption"))) {
      ceilingText.setAttribute("fill", "#ffffff");
      ceilingText.style.setProperty("fill", "#ffffff", "important");
      ceilingText.setAttribute("stroke", "none");
      ceilingText.setAttribute("stroke-width", "0");
      ceilingText.style.setProperty("stroke", "none", "important");
      ceilingText.style.setProperty("stroke-width", "0", "important");
      ceilingText.style.setProperty("paint-order", "normal", "important");
    }

    for (const marker of Array.from(svg.querySelectorAll<SVGElement>(".rect-guides polygon, .rect-drag-size-cue polygon, .ceiling-overlay polygon"))) {
      marker.setAttribute("fill", "#35584f");
    }
    return;
  }

  if (preset === "dark") {
    if (backgroundRect) {
      backgroundRect.setAttribute("fill", "#1b3530");
    }
    for (const line of gridLines) {
      line.setAttribute("stroke", "#345149");
      line.setAttribute("opacity", "0.78");
    }

    recolorAllText(svg, "#ffffff", "none");
  }
}

function applyExportVisibilityOptions(svg: SVGSVGElement, options: ExportPdfStyleOptions): void {
  // Always exclude the supporting-floor ghost overlay from PDF captures.
  removeElementsBySelector(svg, ".workspace-floorplan-ghost");
  removeElementsBySelector(svg, ".cape-cod-divider-handles, .cape-cod-divider-size-cue");

  if (options.hideGrid) {
    for (const line of getGridLines(svg)) {
      line.remove();
    }
  }

  if (options.hideLinearFeetMarkers) {
    removeElementsBySelector(svg, ".rect-guides");
    removeElementsBySelector(svg, ".rect-drag-size-cue");
    removeElementsBySelector(svg, "text.dim-label");
  }

  if (options.hideLabels) {
    removeElementsBySelector(svg, "text:not(.dim-label)");
    removeElementsBySelector(svg, ".ceiling-height-box");
    removeElementsBySelector(svg, ".ceiling-height-badge");
  }

  if (options.hideUtilities) {
    removeElementsBySelector(svg, UTILITY_EXPORT_ENTITY_SELECTORS);
  }
}

export function applyExportStyleToSvgClone(svg: SVGSVGElement, options: ExportPdfStyleOptions): void {
  markGridLines(svg);
  applyExportThemePreset(svg, options.themePreset);
  applyExportVisibilityOptions(svg, options);
}

async function rasterizeFloorPng(blob: Blob, options: ExportPdfStyleOptions, scale = 2): Promise<string> {
  const { width, height } = floorViewport;
  const url = URL.createObjectURL(blob);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const next = new Image();
      next.onload = () => resolve(next);
      next.onerror = () => reject(new Error("Unable to load workspace SVG for export."));
      next.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to create export canvas context.");
    }
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.drawImage(image, 0, 0, width, height);

    if (options.hueColor === GRAYSCALE_COLOR_TOKEN) {
      const tempCanvas = document.createElement("canvas");
      tempCanvas.width = canvas.width;
      tempCanvas.height = canvas.height;
      const tempContext = tempCanvas.getContext("2d");
      if (!tempContext) {
        throw new Error("Unable to create grayscale processing context.");
      }
      tempContext.drawImage(canvas, 0, 0);

      context.clearRect(0, 0, width, height);
      context.filter = "grayscale(1)";
      context.drawImage(tempCanvas, 0, 0, width, height);
      context.filter = "none";
    } else if (options.hueColor) {
      context.globalCompositeOperation = "hue";
      context.fillStyle = options.hueColor;
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = "source-over";
    }

    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function createCompassIconPngDataUrl(size: number): Promise<string> {
  const safeSize = Math.max(48, Math.round(size));
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const next = new Image();
    next.onload = () => resolve(next);
    next.onerror = () => reject(new Error("Unable to load compass icon for export."));
    next.src = compassIcon;
  });

  const canvas = document.createElement("canvas");
  canvas.width = safeSize;
  canvas.height = safeSize;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Unable to create compass icon canvas for export.");
  }

  context.clearRect(0, 0, safeSize, safeSize);
  context.drawImage(image, 0, 0, safeSize, safeSize);
  return canvas.toDataURL("image/png");
}

function downloadPdf(bytes: Uint8Array, projectName: string, printAll: boolean) {
  const pdfBytes = new Uint8Array(bytes);
  const blob = new Blob([pdfBytes], { type: "application/pdf" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${toSafeFileBaseName(projectName)}${printAll ? "-all-floors" : ""}.pdf`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function ToolIcon({
  toolId,
  fallback,
}: {
  toolId: ToolId;
  fallback: string;
}) {
  if (isUtilityToolId(toolId)) {
    return <img className="tool-icon-image" src={getUtilityIconByToolId(toolId)} alt="" aria-hidden="true" />;
  }

  if (toolId === "select") {
    return (
      <svg className="tool-icon-svg" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M4 2 L4 20 L8.6 15.9 L11.6 22 L14.6 20.5 L11.5 14.6 L18 14.3 Z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (toolId === "rectangle") {
    return (
      <svg className="tool-icon-svg" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3.2" y="6" width="17.6" height="12" fill="rgba(0,0,0,0.08)" stroke="currentColor" strokeWidth="2.4" />
      </svg>
    );
  }

  if (toolId === "door" || toolId==="window" || toolId==="skylight") return <Glyph name={toolId}/>;

  if (toolId === "text") {
    return <span className="tool-icon-text-heavy">T</span>;
  }

  if (toolId === "bumpout") {
    return (
      <svg className="tool-icon-svg" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M3 20 L21 20 L21 13 L18 8 L15 6 L9 6 L6 8 L3 13 Z"
          fill="rgba(0,0,0,0.08)"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return <span className="icon">{fallback}</span>;
}

function ToolGroup({title,ids,collapsed}:{title:string;ids:ToolId[];collapsed:boolean}){
 const {state,dispatch}=useEditor()
 const active=ids.includes(state.activeTool)&&state.activeTool!=="select"
 const group=useRef<HTMLDivElement>(null)
 useEffect(()=>{
 if(active&&!collapsed&&group.current)group.current.parentElement!.scrollTop=group.current.offsetTop
 },[active,collapsed,state.activeTool])
 return <div ref={group} className="tool-group tool-group-with-overlay">
 <h3>{title}</h3><div className="tool-grid">
 {ids.map(id=>{
 const def=TOOL_DEFINITIONS.find(t=>t.id===id)
 const label=isStair(id)?stairNames[id]:id==="pencil"?"Pencil":def?.label
 const selected=state.activeTool===id
 return <button key={id} className={"tool-btn"+(selected?" active":"")} aria-label={label} title={label} aria-pressed={selected}
 onClick={()=>dispatch({type:"SET_TOOL",tool:id})}>
 {isStair(id)||id==="pencil"||id==="line"?<Glyph name={id}/>:<ToolIcon toolId={id} fallback={def?.icon||""}/>}
 <span className="label">{label}</span></button>
 })}</div>
 {active&&!collapsed&&<Options key={state.project.activeFloorId+state.activeTool}/>}
 </div>
}

function UtilityStickerGroup({
  ids,
  onStartDrag,
}: {
  ids: ToolId[];
  onStartDrag: (toolId: ToolId, event: React.PointerEvent<HTMLButtonElement>) => void;
}) {
  const orderedTools = ids
    .map((id) => TOOL_DEFINITIONS.find((tool) => tool.id === id))
    .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool));

  return (
    <div className="tool-group">
      <h3>UTILITIES</h3>
      <div className="tool-grid">
        {orderedTools.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className="tool-btn utility-sticker-btn"
            draggable={false}
            onClick={(event) => {
              event.preventDefault();
            }}
            onPointerDown={(event) => {
              onStartDrag(tool.id, event);
            }}
          >
            <ToolIcon toolId={tool.id} fallback={tool.icon} />
            <span className="label">{tool.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

interface LeftToolbarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function LeftToolbar({ collapsed, onToggleCollapse }: LeftToolbarProps) {
  const { state, dispatch, integration } = useEditor();
  const {showDetails:isDetailsModalOpen,setShowDetails:setIsDetailsModalOpen}=useEditor()
  const [files,setFiles]=useState(false)
  const detailsReport = useMemo(() => calculateProjectDetailsReport(state.project), [state.project]);
  const [utilityDrag, setUtilityDrag] = useState<UtilityDragState | null>(null);
  const [utilityLabelModalState, setUtilityLabelModalState] = useState<UtilityLabelModalState | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isRenameProjectModalOpen, setIsRenameProjectModalOpen] = useState(false);
  const [renameProjectDraft, setRenameProjectDraft] = useState("");
  const [isExportPdfModalOpen, setIsExportPdfModalOpen] = useState(false);
  const [exportPreviewImageUrl, setExportPreviewImageUrl] = useState<string | null>(null);
  const [exportPreviewLoading, setExportPreviewLoading] = useState(false);
  const exportPreviewRequestRef = useRef(0);
  const exportPreviewDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exportPreviewClient = useRef<FloorSceneClient | null>(null);
  const exportFrame = useRef<{ project: Project; frame: ProjectFrame } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  useLayoutActivity(integration, "toolbar", () => isExportingPdf || utilityDrag !== null ||
    utilityLabelModalState !== null || files, state.project);

  const selectedEntityType = useMemo(() => {
    const selection = state.selection;
    if (selection.kind !== "entity") {
      return null;
    }
    const floor = state.project.floors.find((item) => item.id === state.project.activeFloorId) ?? state.project.floors[0];
    if (!floor) {
      return null;
    }
    const selected = floor.entities.find((entity) => entity.id === selection.id);
    return selected?.type ?? null;
  }, [state.project.activeFloorId, state.project.floors, state.selection]);

  const maybeClearSelectionForTool = (toolId: ToolId) => {
    if (state.selection.kind !== "entity") {
      return;
    }
    if (toolId === "select" || selectedEntityType === toolId) {
      return;
    }
    dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
  };

  useEffect(() => {
    if (!utilityDrag) {
      return;
    }

    const onPointerMove = (event: PointerEvent) => {
      setUtilityDrag((current) =>
        current && current.pointerId === event.pointerId
          ? {
              ...current,
              x: event.clientX,
              y: event.clientY,
            }
          : null,
      );
    };

    const onPointerUp = (event: PointerEvent) => {
      setUtilityDrag((current) => {
        if (!current || current.pointerId !== event.pointerId) {
          return null;
        }

        const workspace = document.querySelector("svg.workspace") as SVGSVGElement | null;
        if (workspace) {
          const rect = workspace.getBoundingClientRect();
          const insideWorkspace =
            event.clientX >= rect.left &&
            event.clientX <= rect.right &&
            event.clientY >= rect.top &&
            event.clientY <= rect.bottom;

          if (insideWorkspace) {
            const world = snapPointToGrid(
              screenToWorld(
                {
                  x: event.clientX - rect.left,
                  y: event.clientY - rect.top,
                },
                state.camera,
              ),
            );
            const sticker = createEntityFromTool(current.toolId as any, world.x, world.y);
            dispatch({ type: "UPSERT_ENTITY", entity: sticker });
            if (sticker.type === "other") {
              dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: sticker.id } });
            } else {
              dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
            }
            dispatch({ type: "SET_TOOL", tool: "select" });
          }
        }
        return null;
      });
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [dispatch, state.camera, utilityDrag]);

  const startUtilityDrag = (toolId: ToolId, event: React.PointerEvent<HTMLButtonElement>) => {
    if (!isUtilityToolId(toolId)) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    maybeClearSelectionForTool(toolId);
    setUtilityDrag({
      toolId,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    });
  };

  const utilityGhost =
    utilityDrag && isUtilityToolId(utilityDrag.toolId) ? (
      <div className="utility-drag-ghost" style={{ left: utilityDrag.x, top: utilityDrag.y }}>
        <img src={getUtilityIconByToolId(utilityDrag.toolId)} alt="" aria-hidden="true" />
      </div>
    ) : null;

  const utilityLabelModal = (
    <UtilityLabelModal
      isOpen={utilityLabelModalState !== null}
      initialValues={utilityLabelModalState?.initialValues ?? { utilityType: "other", text: "", color: "WHITE" }}
      onCancel={() => setUtilityLabelModalState(null)}
      onSubmit={(payload: UtilityLabelSubmit) => {
        if (!utilityLabelModalState) {
          return;
        }

        const floor =
          state.project.floors.find((item) => item.id === state.project.activeFloorId) ??
          state.project.floors[0];
          if (!floor) {
            setUtilityLabelModalState(null);
            return;
          }
        const existing = floor.entities.find((entity) => entity.id === utilityLabelModalState.entityId);
        if (!existing || !isUtilityEntityType(existing.type)) {
          setUtilityLabelModalState(null);
          return;
        }

        dispatch({
          type: "UPSERT_ENTITY",
          entity: {
            ...existing,
            label: payload.text.toUpperCase(),
            metadata: {
              ...existing.metadata,
              color: payload.color,
            },
          },
        });
        dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: existing.id } });
        setUtilityLabelModalState(null);
      }}
    />
  );

  const renameProjectModal = (
    <div className="modal-backdrop" onPointerDown={() => setIsRenameProjectModalOpen(false)}>
      <section className="text-modal" onPointerDown={(event) => event.stopPropagation()}>
        <h2>RENAME PROJECT</h2>
        <div className="modal-row">
          <label htmlFor="renameProjectName">PROJECT NAME:</label>
          <input
            id="renameProjectName"
            className="text-content-input"
            value={renameProjectDraft}
            onChange={(event) => setRenameProjectDraft(event.target.value)}
            placeholder="Enter project name"
            autoFocus
          />
        </div>
        <div className="modal-actions level-modal-actions">
          <button
            type="button"
            className="okay"
            onClick={() => {
              const trimmed = renameProjectDraft.trim();
              if (!trimmed) {
                return;
              }
              dispatch({ type: "SET_PROJECT_NAME", projectName: trimmed });
              setIsRenameProjectModalOpen(false);
            }}
          >
            SAVE
          </button>
          <button type="button" className="cancel" onClick={() => setIsRenameProjectModalOpen(false)}>
            CANCEL
          </button>
        </div>
      </section>
    </div>
  );

  const exportPdf = async (options: ExportPdfStyleOptions, initialFloorId: string, printAll: boolean) => {
    if (isExportingPdf || state.project.floors.length === 0) {
      return;
    }

    const project = state.project;
    const client = new FloorSceneClient("./index.html");
    const levelRenders: LevelRender[] = [];
    let frame = exportFrame.current?.project === project ? exportFrame.current.frame : undefined;

    setIsExportingPdf(true);
    try {
      for (const floor of project.floors) {
        const rendered = await client.render(project, floor.id, options, frame);
        frame = rendered.frame;
        const pngDataUrl = await rasterizeFloorPng(rendered.image, options);
        levelRenders.push({ name: floor.name, pngDataUrl });
      }

      const [{ createLayoutPdf }, { loadReportFonts }] = await Promise.all([
        import("../layout-export/layoutPdf"),
        import("../audit-shell/review/reportFonts"),
      ]);
      const projectName = project.projectName || "NEW ASSESSMENT";
      const bytes = await createLayoutPdf({
        levels: levelRenders,
        initial: project.floors.findIndex((floor) => floor.id === initialFloorId),
        printAll,
        details: detailsReport,
        projectName,
        compass: await createCompassIconPngDataUrl(180),
        fonts: await loadReportFonts(),
      });
      downloadPdf(bytes, projectName, printAll);
    } catch (error) {
      console.error(error);
      window.alert("PDF export failed. Please try again.");
    } finally {
      client.close();
      setIsExportingPdf(false);
    }
  };

  const refreshExportPreview = useCallback((options: ExportPdfStyleOptions, floorId: string) => {
    if (!isExportPdfModalOpen) return;
    const project = state.project;

    if (exportPreviewDebounceRef.current) {
      clearTimeout(exportPreviewDebounceRef.current);
    }
    const requestId = ++exportPreviewRequestRef.current;
    exportPreviewClient.current?.close();
    setExportPreviewLoading(true);
    exportPreviewDebounceRef.current = setTimeout(() => {
      const client = new FloorSceneClient("./index.html");
      exportPreviewClient.current = client;
      void (async () => {
        try {
          const rendered = await client.render(project, floorId, options,
            exportFrame.current?.project === project ? exportFrame.current.frame : undefined);
          if (exportPreviewRequestRef.current !== requestId) return;
          exportFrame.current = { project, frame: rendered.frame };
          const previewDataUrl = await rasterizeFloorPng(rendered.image, options, 1);
          if (exportPreviewRequestRef.current !== requestId) return;
          setExportPreviewImageUrl(previewDataUrl);
        } catch (error) {
          if (exportPreviewRequestRef.current !== requestId) {
            return;
          }
          console.error("Unable to render PDF live preview.", error);
          setExportPreviewImageUrl(null);
        } finally {
          client.close();
          if (exportPreviewRequestRef.current === requestId) {
            exportPreviewClient.current = null;
            setExportPreviewLoading(false);
          }
        }
      })();
    }, 120);
  }, [isExportPdfModalOpen, state.project]);

  useEffect(() => {
    if (!isExportPdfModalOpen) {
      exportPreviewRequestRef.current += 1;
      exportPreviewClient.current?.close();
      exportPreviewClient.current = null;
      if (exportPreviewDebounceRef.current) {
        clearTimeout(exportPreviewDebounceRef.current);
        exportPreviewDebounceRef.current = null;
      }
      setExportPreviewLoading(false);
      return;
    }

  }, [isExportPdfModalOpen]);

  useEffect(() => {
    return () => {
      exportPreviewRequestRef.current += 1;
      exportPreviewClient.current?.close();
      if (exportPreviewDebounceRef.current) {
        clearTimeout(exportPreviewDebounceRef.current);
      }
    };
  }, []);

  const saveProjectToDevice = () => {
    const json = exportProjectAsJson(state.project);
    const blob = new Blob([json], { type: "application/json" });
    const safeName = toSafeFileBaseName(state.project.projectName || "home-layout");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${safeName}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const loadProjectFromDevice = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      const raw = await file.text();
      const imported = integration ? parseLayoutProject(JSON.parse(raw)) : importProjectFromJson(raw);
      if (integration) {
        await integration.flush();
        if (!window.confirm(`Replace the layout for ${integration.label}? Export the current drawing with Save first if you need a backup.`)) return;
        imported.projectName = integration.label;
      }
      const looksValid =
        imported &&
        typeof imported === "object" &&
        Array.isArray(imported.floors) &&
        typeof imported.activeFloorId === "string";

      if (!looksValid) {
        throw new Error("Invalid project format");
      }

      dispatch({ type: "LOAD_PROJECT", project: imported });
      dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
    } catch (error) {
      console.error(error);
      window.alert(integration && error instanceof Error ? `Import was not applied: ${error.message}` :
        "Unable to load file. Please choose a valid project JSON export.");
    } finally {
      event.target.value = "";
    }
  };

  return (
    <aside className={`left-toolbar ${collapsed ? "collapsed" : ""}`}>
      <button
        type="button"
        className="sidebar-collapse-btn"
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={collapsed ? "Expand" : "Collapse"}
        onClick={onToggleCollapse}
      >
        <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d={collapsed ? "M9 6.5 L14.5 12 L9 17.5" : "M15 6.5 L9.5 12 L15 17.5"}
            fill="none"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      <div className="tool-scroll">
        <ToolGroup title="TOOLS" ids={["select","rectangle","text","bumpout","line","pencil"]} collapsed={collapsed}/>
        <ToolGroup title="BUILDING" ids={["door","window","skylight","stairs","atticStairs","atticHatch"]} collapsed={collapsed}/>
        <UtilityStickerGroup ids={["condenser","heater","dhw","gas","electric","other"]} onStartDrag={startUtilityDrag}/>
      </div>
      {collapsed&&state.activeTool!=="select"&&<div className="collapsed-config"><Options key={state.project.activeFloorId+state.activeTool}/></div>}
      <div className="studio-footer">
        <button className="files-toggle" aria-label="Files and export" onClick={()=>setFiles(!files)}>
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M2 5h8l2 3h10v12H2zM2 11h20"/></svg>
          {!collapsed&&"Files & Export"}
        </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="load-file-input"
            onChange={(event) => {
              void loadProjectFromDevice(event);
            }}
          />
          {files&&<><div className="file-shade" onClick={()=>setFiles(false)}/><div className="file-menu" onClick={()=>setFiles(false)}>
          <div className="save-load-row">
            <button
              className="save-load-btn"
              type="button"
              onClick={saveProjectToDevice}
              title="Save"
              aria-label="Save"
            >
              SAVE
            </button>
            <button
              className="save-load-btn"
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Load"
              aria-label="Load"
            >
              LOAD
            </button>
          </div>

          <button
            className="export-pdf-btn"
            type="button"
            onClick={() => {
              setIsExportPdfModalOpen(true);
            }}
            title="Export PDF"
            aria-label="Export PDF"
            disabled={isExportingPdf}
          >
            {isExportingPdf ? "Exporting PDF..." : "EXPORT PDF"}
          </button>

          </div></>}
        <ModelSwitch/>
        <button className="return-btn" onClick={()=>integration?integration.onReturn():window.history.back()} title="Return to Job" aria-label="Return">{collapsed?"←":"←  Return to Job"}</button>
      </div>
      {typeof document !== "undefined" ? createPortal(utilityLabelModal, document.body) : utilityLabelModal}
      {isRenameProjectModalOpen && typeof document !== "undefined"
        ? createPortal(renameProjectModal, document.body)
        : null}
      {isDetailsModalOpen && typeof document !== "undefined"
        ? createPortal(
            <div className="modal-backdrop" onPointerDown={() => setIsDetailsModalOpen(false)}>
              <section className="text-modal details-breakdown-modal" onPointerDown={(event) => event.stopPropagation()}>
                <div className="details-modal-header-row">
                  <div className="details-modal-project-name">{state.project.projectName || "NEW ASSESSMENT"}</div>
                  {!integration && <button
                    type="button"
                    className="view-all-details-btn details-modal-rename-btn"
                    onClick={() => {
                      setRenameProjectDraft(state.project.projectName || "New Assessment");
                      setIsRenameProjectModalOpen(true);
                    }}
                  >
                    RENAME PROJECT
                  </button>}
                </div>
                <h2>TOTALS + LAYOUT DETAILS</h2>

                <section className="details-section">
                  <h3>TOTALS</h3>
                  <div className="details-breakdown-row">
                    <span>Total ft²</span>
                    <strong>{detailsReport.totals.totalSqFt.toFixed(0)}</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Avg Ceiling Height</span>
                    <strong>{detailsReport.totals.averageCeilingHeightFt.toFixed(1)}'</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Total Volume</span>
                    <strong>{detailsReport.totals.totalVolumeFt3.toFixed(0)} ft³</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Front Door Orientation</span>
                    <strong>
                      {ORIENTATION_LABELS[detailsReport.totals.frontDoorOrientation]} ({detailsReport.totals.frontDoorOrientation})
                    </strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Total Attic ft²</span>
                    <strong>{detailsReport.totals.totalAtticSqFt.toFixed(0)}</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Total Basement ft² (Basement label)</span>
                    <strong>{detailsReport.totals.totalBasementSqFt.toFixed(0)}</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Total Crawlspace ft² (Crawlspace label)</span>
                    <strong>{detailsReport.totals.totalCrawlspaceSqFt.toFixed(0)}</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Total Slab ft² (Slab label)</span>
                    <strong>{detailsReport.totals.totalSlabSqFt.toFixed(0)}</strong>
                  </div>
                </section>

                <section className="details-section">
                  <h3>OPENING SUMMARY</h3>
                  <div className="details-breakdown-row">
                    <span>Total Windows</span>
                    <strong>{detailsReport.totals.totalWindowCount}</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Total Doors</span>
                    <strong>{detailsReport.totals.totalDoorCount}</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Total Window Area</span>
                    <strong>{detailsReport.totals.totalWindowAreaFt2.toFixed(0)} ft²</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Total Door Area</span>
                    <strong>{detailsReport.totals.totalDoorAreaFt2.toFixed(0)} ft²</strong>
                  </div>
                </section>

                <section className="details-section">
                  <h3>FLOOR BREAKDOWN</h3>
                  {detailsReport.floorBreakdown.map((floor) => (
                    <div key={`floor-breakdown-${floor.floorId}`} className="details-card">
                      <div className="details-card-title">{floor.floorName}</div>
                      <div className="details-breakdown-row">
                        <span>Floor Total ft²</span>
                        <strong>{floor.totalAreaFt2.toFixed(0)}</strong>
                      </div>
                      <div className="details-breakdown-row">
                        <span>Conditioned ft²</span>
                        <strong>{floor.conditionedAreaFt2.toFixed(0)}</strong>
                      </div>
                      {floor.rectangles.map((rectangle) => (
                        <div key={rectangle.id} className="details-breakdown-row details-breakdown-row-indent">
                          <span>{rectangle.conditioned ? rectangle.name : `${rectangle.name} (unconditioned)`}</span>
                          <strong>{rectangle.areaFt2.toFixed(0)} ft²</strong>
                        </div>
                      ))}
                    </div>
                  ))}
                </section>

                <section className="details-section">
                  <h3>OVERHANGS</h3>
                  <div className="details-breakdown-row">
                    <span>Total Overhang Areas</span>
                    <strong>{detailsReport.overhangs.totalAreaCount}</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Total Overhang ft²</span>
                    <strong>{detailsReport.overhangs.totalAreaFt2.toFixed(0)} ft²</strong>
                  </div>

                  {detailsReport.overhangs.bySide.map((side) => (
                    <div key={`overhang-side-${side.side}`} className="details-breakdown-row details-breakdown-row-indent">
                      <span>
                        {ORIENTATION_LABELS[side.side]} ({side.side})
                      </span>
                      <strong>
                        {side.areaCount} ({side.totalAreaFt2.toFixed(0)} ft²)
                      </strong>
                    </div>
                  ))}

                  {detailsReport.overhangs.areas.map((area, index) => (
                    <div
                      key={`overhang-area-${area.floorId}-${index}`}
                      className="details-breakdown-row details-breakdown-row-indent details-breakdown-row-fine"
                    >
                      <span>
                        {area.floorName} • {ORIENTATION_LABELS[area.side]} ({area.side})
                      </span>
                      <strong>{area.areaFt2.toFixed(0)} ft²</strong>
                    </div>
                  ))}
                </section>

                <section className="details-section">
                  <h3>AREAS OVER UNCONDITIONED SPACE</h3>
                  <div className="details-breakdown-row">
                    <span>Total Areas</span>
                    <strong>{detailsReport.overUnconditionedAreas.totalAreaCount}</strong>
                  </div>
                  <div className="details-breakdown-row">
                    <span>Total ft²</span>
                    <strong>{detailsReport.overUnconditionedAreas.totalAreaFt2.toFixed(0)} ft²</strong>
                  </div>

                  {detailsReport.overUnconditionedAreas.areas.map((area, index) => (
                    <div
                      key={`over-unconditioned-area-${area.floorId}-${index}`}
                      className="details-breakdown-row details-breakdown-row-indent details-breakdown-row-fine"
                    >
                      <span>{area.floorName}</span>
                      <strong>{area.areaFt2.toFixed(0)} ft²</strong>
                    </div>
                  ))}
                </section>

                <div className="modal-actions level-modal-actions">
                  <button type="button" className="cancel" onClick={() => setIsDetailsModalOpen(false)}>
                    CLOSE
                  </button>
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}
      {typeof document !== "undefined" ? createPortal(
        <ExportPdfModal
          isOpen={isExportPdfModalOpen}
          isExporting={isExportingPdf}
          previewImageUrl={exportPreviewImageUrl}
          previewLoading={exportPreviewLoading}
          onCancel={() => setIsExportPdfModalOpen(false)}
          onOptionsChange={refreshExportPreview}
          zonesAvailable={Boolean(integration || state.project.metadata.standaloneZones)}
          floors={state.project.floors}
          activeFloorId={state.project.activeFloorId}
          onExport={(options, floorId, printAll) => {
            void exportPdf(options, floorId, printAll);
            setIsExportPdfModalOpen(false);
          }}
        />,
        document.body,
      ) : null}

      {utilityGhost && typeof document !== "undefined" ? createPortal(utilityGhost, document.body) : null}
    </aside>
  );
}
