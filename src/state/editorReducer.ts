import {stairHost, rehostWindow, windowRun} from '../tools/placement.ts'
import {isStair} from '../utils/paths.ts'
import {bilcoFits, worldVertices} from "../utils/paths.ts"
import type {
  EditorAction,
  EditorState,
  FloorData,
  FloorPreset,
  MapEntity,
  Orientation,
  Project,
  Selection,
  WallPoint,
  WallSegment,
} from "../types";
import {
  currentFloorName,
  FLOOR_PRESET_LABELS,
  floorPresetRank,
  inferFloorPresetFromName,
  isAtticPreset,
  isBasementPreset,
  sortFloorsByPresetOrder,
} from "../constants/floors.ts";
import { MAX_ZOOM, MIN_ZOOM, clamp, normalize } from "../utils/geometry.ts";
import { atticPresetFor } from "../utils/rectanglePresets.ts";
import { atticAreaMetadata, hasRaisedCeiling, isAtticArea } from "../utils/atticAreas.ts";

export function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function createInitialFloor(name = "1ST FLOOR", floorPreset: FloorPreset = "FIRST_FLOOR"): FloorData {
  return {
    id: uid("floor"),
    name,
    floorPreset,
    unconditioned: false,
    entities: [],
    wallPoints: [],
    wallSegments: [],
  };
}

export function createInitialProject(): Project {
  return {
    projectId: uid("project"),
    projectName: "New Assessment",
    address: "",
    orientation: "S",
    averageCeilingHeightFt: 9,
    floors: [],
    activeFloorId: "",
    metadata: {
      windowDefaultWidthFt: 3,
      windowDefaultHeightFt: 4,
      doorDefaultType: "single",
      bumpOutFlats: 3,
      bumpOutLongEdgeFt: 10,
      toolLockEnabled: false,
      lockedToolId: null,
    },
  };
}

export function createInitialEditorState(): EditorState {
  return {
    project: createInitialProject(),
    activeTool: "select",
    selection: { kind: "none" },
    camera: { x: 80, y: 80, zoom: 10 },
    wallDraftPointId: null,
    previewEntity: null,
    historyPast: [],
    historyFuture: [],
  };
}

function withHistory(state: EditorState, nextProject: Project): EditorState {
  return {
    ...state,
    project: nextProject,
    historyPast: [...state.historyPast, state.project],
    historyFuture: [],
  };
}

function updateActiveFloor(project: Project, updater: (floor: FloorData) => FloorData): Project {
  if (!project.floors.some((floor) => floor.id === project.activeFloorId)) {
    return project;
  }
  return {
    ...project,
    floors: project.floors.map((floor) => (floor.id === project.activeFloorId ? updater(floor) : floor)),
  };
}

function getActiveFloor(project: Project): FloorData | undefined {
  return project.floors.find((floor) => floor.id === project.activeFloorId) ?? project.floors[0];
}

function cleanSelection(selection: Selection, floor?: FloorData): Selection {
  if (!floor) {
    return { kind: "none" };
  }
  if (selection.kind === "entity" && !floor.entities.some((entity) => entity.id === selection.id)) {
    return { kind: "none" };
  }
  if (selection.kind === "wallSegment" && !floor.wallSegments.some((segment) => segment.id === selection.id)) {
    return { kind: "none" };
  }
  if (selection.kind === "wallPoint" && !floor.wallPoints.some((point) => point.id === selection.id)) {
    return { kind: "none" };
  }
  return selection;
}

function removeWallPointIfUnconnected(floor: FloorData, pointId: string): FloorData {
  const stillUsed = floor.wallSegments.some(
    (segment) => segment.startPointId === pointId || segment.endPointId === pointId,
  );
  if (stillUsed) {
    return floor;
  }
  return {
    ...floor,
    wallPoints: floor.wallPoints.filter((point) => point.id !== pointId),
  };
}

function upsertEntity(list: MapEntity[], next: MapEntity): MapEntity[] {
  const index = list.findIndex((entity) => entity.id === next.id);
  if (index === -1) {
    return [...list, next];
  }
  const clone = [...list];
  clone[index] = next;
  return clone;
}

function cloneRectanglesForDuplicate(sourceFloor: FloorData): MapEntity[] {
  return sourceFloor.entities
    .filter((entity) => entity.type === "rectangle" && !isAtticArea(entity))
    .map((entity) => ({
      ...entity,
      id: uid("ent"),
      metadata: { ...entity.metadata },
    }));
}

function cloneRectanglesForLevelCopyAsBasic(
  sourceFloor: FloorData,
  targetPreset: FloorPreset,
  targetFloorUnconditioned: boolean,
  directlyAbove: boolean,
): MapEntity[] {
  const isAtticTarget = isAtticPreset(targetPreset);
  const isBasementTarget = isBasementPreset(targetPreset);

  return sourceFloor.entities
    // An attic area already closes off the space above it, so it is never repeated on another level.
    .filter((entity) => entity.type === "rectangle" && !isAtticArea(entity))
    .map((entity) => {
      const outline: MapEntity["metadata"] =
        entity.metadata.shapeType === "polygon" ? { shapeType: "polygon", vertices: entity.metadata.vertices } : {};
      if (directlyAbove && !isAtticTarget && !isBasementTarget && hasRaisedCeiling(entity)) {
        return { ...entity, id: uid("ent"), label: "VAULT", metadata: { ...outline, ...atticAreaMetadata() } };
      }
      const label = isAtticTarget ? atticPresetFor(entity) : isBasementTarget ? "BASEMENT" : "";
      const pitched = isAtticTarget && label !== "FLAT";
      return {
        ...entity,
        id: uid("ent"),
        label,
        metadata: {
          ...outline,
          color: pitched ? "YELLOW" : isAtticTarget || (isBasementTarget && targetFloorUnconditioned) ? "RED" : "BLUE",
          unconditioned: false,
          ceilingType: pitched ? entity.metadata.ceilingType : "standard",
          standardHeightFt: 8,
          lowHeightFt: pitched ? entity.metadata.lowHeightFt ?? 8 : 8,
          highHeightFt: pitched ? entity.metadata.highHeightFt ?? 12 : 12,
          ...(pitched && entity.metadata.capeCodCenterRatio !== undefined
            ? { capeCodCenterRatio: entity.metadata.capeCodCenterRatio } : {}),
        },
      };
    });
}

function conditionedRectangleBaselineForFloor(floor: FloorData): RectBounds[] {
  return floor.entities
    .filter((entity) => entity.type === "rectangle" && !Boolean(entity.metadata.unconditioned))
    .map((entity) => rectBoundsFromRectangle(entity));
}

function floorPresetFor(floor: FloorData): FloorPreset {
  return floor.floorPreset ?? inferFloorPresetFromName(floor.name);
}

function resolveFloorUnconditioned(preset: FloorPreset, requested: boolean): boolean {
  if (isAtticPreset(preset)) {
    return true;
  }
  if (isBasementPreset(preset)) {
    return requested;
  }
  return false;
}

function normalizeFloorForPreset(floor: FloorData): FloorData {
  const preset = floorPresetFor(floor);
  return {
    ...floor,
    floorPreset: preset,
    name: currentFloorName(floor.name) || FLOOR_PRESET_LABELS[preset],
    unconditioned: resolveFloorUnconditioned(preset, Boolean(floor.unconditioned)),
  };
}

function normalizeAndSortFloors(floors: FloorData[]): FloorData[] {
  return sortFloorsByPresetOrder(floors.map((floor) => normalizeFloorForPreset(floor)));
}

function getFirstFloorId(floors: FloorData[]): string {
  return floors[0]?.id ?? "";
}

function normalizeEntityForGrid(entity: MapEntity): MapEntity {
  if (entity.type !== "rectangle" && entity.type !== "line") {
    return entity;
  }

  return {
    ...entity,
    x: Math.round(entity.x),
    y: Math.round(entity.y),
    width: Math.round(entity.width),
    height: Math.round(entity.height),
  };
}

interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

type EntityBounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

function isUtilityType(type: MapEntity["type"]): boolean {
  return (
    type === "condenser" ||
    type === "heater" ||
    type === "dhw" ||
    type === "gas" ||
    type === "electric" ||
    type === "other"
  );
}

function rectBoundsFromRectangle(entity: MapEntity): RectBounds {
  const x1 = Math.min(entity.x, entity.x + entity.width);
  const y1 = Math.min(entity.y, entity.y + entity.height);
  return {
    x: x1,
    y: y1,
    width: Math.abs(entity.width),
    height: Math.abs(entity.height),
  };
}

function boundsForEntity(entity: MapEntity): EntityBounds {
  if (entity.type === "rectangle") {
    const rect = rectBoundsFromRectangle(entity);
    return {
      left: rect.x,
      right: rect.x + rect.width,
      top: rect.y,
      bottom: rect.y + rect.height,
    };
  }

  if (entity.type === "skylight" || isUtilityType(entity.type)) {
    const halfWidth = Math.abs(entity.width) / 2;
    const halfHeight = Math.abs(entity.height) / 2;
    return {
      left: entity.x - halfWidth,
      right: entity.x + halfWidth,
      top: entity.y - halfHeight,
      bottom: entity.y + halfHeight,
    };
  }

  return {
    left: entity.x,
    right: entity.x + Math.abs(entity.width),
    top: entity.y,
    bottom: entity.y + Math.abs(entity.height),
  };
}

function boundsOverlap(a: EntityBounds, b: EntityBounds): boolean {
  const horizontal = Math.min(a.right, b.right) > Math.max(a.left, b.left);
  const vertical = Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
  return horizontal && vertical;
}

function pointOnRectangleEdge(point: { x: number; y: number }, rect: RectBounds): boolean {
  const x1 = rect.x;
  const y1 = rect.y;
  const x2 = rect.x + rect.width;
  const y2 = rect.y + rect.height;

  const onHorizontalEdge = (point.y === y1 || point.y === y2) && point.x >= x1 && point.x <= x2;
  const onVerticalEdge = (point.x === x1 || point.x === x2) && point.y >= y1 && point.y <= y2;
  return onHorizontalEdge || onVerticalEdge;
}

function pointInsideRect(point: { x: number; y: number }, rect: RectBounds): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

function moveAttachedEntitiesWithRectangle(
  entities: MapEntity[],
  rectangleId: string,
  fromRect: MapEntity,
  dx: number,
  dy: number,
): MapEntity[] {
  if (dx === 0 && dy === 0) {
    return entities;
  }

  const previousBounds = rectBoundsFromRectangle(fromRect);

  return entities.map((entity) => {
    if (entity.id === rectangleId) {
      return entity;
    }

    const isHostedOpening =
      (entity.type === "door" || entity.type === "window") &&
      entity.metadata.hostRectId === rectangleId;
    const isHostedSkylight =
      entity.type === "skylight" &&
      (entity.metadata.hostRectId === rectangleId || pointInsideRect({ x: entity.x, y: entity.y }, previousBounds));

    const hostedStair = isStair(entity.type) && stairHost(entity, entities)?.id === rectangleId;
    if (!isHostedOpening && !isHostedSkylight && !hostedStair) {
      return entity;
    }

    return {
      ...entity,
      x: entity.x + dx,
      y: entity.y + dy,
      metadata:
        entity.type === "skylight" && entity.metadata.hostRectId !== rectangleId
          ? { ...entity.metadata, hostRectId: rectangleId }
          : entity.metadata,
    };
  });
}

function alignOpeningsToRectangleEdges(
  entities: MapEntity[],
  nextRect: MapEntity,
): MapEntity[] {
  const rectId = nextRect.id;
  const next = rectBoundsFromRectangle(nextRect);

  return entities.map((entity) => {
    if ((entity.type !== "door" && entity.type !== "window") || entity.metadata.hostRectId !== rectId) {
      return entity;
    }

    const edge = String(entity.metadata.edge ?? "top") as "top" | "right" | "bottom" | "left";
    const half = Math.abs(entity.width) / 2;
    const run = windowRun(entity,entities);
    if (run) {
      const axis = clamp(run.horizontal ? entity.x : entity.y, run.start+half, run.end-half);
      return rehostWindow({...entity,x:run.horizontal?axis:run.members[0].line,y:run.horizontal?run.members[0].line:axis},entities);
    }

    if (edge === "top" || edge === "bottom") {
      const minX = next.x + half;
      const maxX = next.x + next.width - half;
      return {
        ...entity,
        x: clamp(entity.x, minX, maxX),
        y: edge === "top" ? next.y : next.y + next.height,
      };
    }

    const minY = next.y + half;
    const maxY = next.y + next.height - half;
    return {
      ...entity,
      x: edge === "left" ? next.x : next.x + next.width,
      y: clamp(entity.y, minY, maxY),
    };
  });
}

function clampSkylightInsideRectangle(skylight: MapEntity, rect: RectBounds): MapEntity {
  const halfWidth = Math.abs(skylight.width) / 2;
  const halfHeight = Math.abs(skylight.height) / 2;

  const minX = rect.x + halfWidth;
  const maxX = rect.x + rect.width - halfWidth;
  const minY = rect.y + halfHeight;
  const maxY = rect.y + rect.height - halfHeight;

  const fallbackX = rect.x + rect.width / 2;
  const fallbackY = rect.y + rect.height / 2;

  const resolvedX = minX <= maxX ? clamp(skylight.x, minX, maxX) : fallbackX;
  const resolvedY = minY <= maxY ? clamp(skylight.y, minY, maxY) : fallbackY;

  return {
    ...skylight,
    x: resolvedX,
    y: resolvedY,
  };
}

function alignSkylightsInsideRectangle(
  entities: MapEntity[],
  previousRect: MapEntity,
  nextRect: MapEntity,
): MapEntity[] {
  const previousBounds = rectBoundsFromRectangle(previousRect);
  const nextBounds = rectBoundsFromRectangle(nextRect);
  const rectId = nextRect.id;

  return entities.map((entity) => {
    if (entity.type !== "skylight") {
      return entity;
    }

    const hosted = entity.metadata.hostRectId === rectId;
    const wasInsidePrevious = pointInsideRect({ x: entity.x, y: entity.y }, previousBounds);
    if (!hosted && !wasInsidePrevious) {
      return entity;
    }

    const clamped = clampSkylightInsideRectangle(entity, nextBounds);
    return {
      ...clamped,
      metadata: {
        ...clamped.metadata,
        hostRectId: rectId,
      },
    };
  });
}

function hasInvalidSkylightOverlap(entities: MapEntity[]): boolean {
  const skylights = entities.filter((entity) => entity.type === "skylight");
  for (let index = 0; index < skylights.length; index += 1) {
    const current = boundsForEntity(skylights[index]);
    for (let compare = index + 1; compare < skylights.length; compare += 1) {
      const other = boundsForEntity(skylights[compare]);
      if (boundsOverlap(current, other)) {
        return true;
      }
    }
  }
  return false;
}

function hasInvalidUtilityPlacement(entities: MapEntity[]): boolean {
  const utilities = entities.filter((entity) => isUtilityType(entity.type));
  const rectangles = entities.filter((entity) => entity.type === "rectangle");

  for (const utility of utilities) {
    for (const rectangle of rectangles) {
      if (pointOnRectangleEdge({ x: utility.x, y: utility.y }, rectBoundsFromRectangle(rectangle))) {
        return true;
      }
    }
  }

  for (let index = 0; index < utilities.length; index += 1) {
    const current = boundsForEntity(utilities[index]);
    for (let compare = index + 1; compare < utilities.length; compare += 1) {
      const other = boundsForEntity(utilities[compare]);
      if (boundsOverlap(current, other)) {
        return true;
      }
    }
  }

  return false;
}

function hasInvalidEntityPlacement(entities: MapEntity[], before: MapEntity[]): boolean {
  // Existing maps can contain unhosted markers. Allow unrelated edits and repairs.
  if (entities.some(e => {
    if (!isStair(e.type) || stairHost(e,entities)) return false;
    const old=before.find(item=>item.id===e.id);
    return !old || !!stairHost(old,before) || old.x!==e.x || old.y!==e.y || old.width!==e.width || old.height!==e.height;
  })) return true;
  if(entities.some(e=>!bilcoFits(e,entities)))return true;
  return hasInvalidSkylightOverlap(entities) || hasInvalidUtilityPlacement(entities);
}

function applyRectangleMoveWithAttachments(
  entities: MapEntity[],
  rectangleId: string,
  x: number,
  y: number,
): MapEntity[] {
  const existing = entities.find((entity) => entity.id === rectangleId);
  if (!existing || existing.type !== "rectangle") {
    return entities;
  }

  const target = normalizeEntityForGrid({
    ...existing,
    x,
    y,
  });

  if (existing.x === target.x && existing.y === target.y) {
    return entities;
  }

  const dx = target.x - existing.x;
  const dy = target.y - existing.y;
  const moved = moveAttachedEntitiesWithRectangle(entities, rectangleId, existing, dx, dy);
  return moved.map((entity) => (entity.id === rectangleId ? target : entity));
}

// Keep each opening at the same relative position on its edited polygon edge.
function followEditedEdge(opening: MapEntity, before: MapEntity, after: MapEntity) {
  if (opening.metadata.hostRectId !== after.id) return opening;
  const i = Number(opening.metadata.bumpOutSegmentIndex);
  const old = worldVertices(before), next = worldVertices(after);
  if (!old[i] || !next[i]) return opening;
  const a = old[i], b = old[(i + 1) % old.length];
  const c = next[i], d = next[(i + 1) % next.length];
  const t = Math.hypot(opening.x - a.x, opening.y - a.y) / Math.hypot(b.x - a.x, b.y - a.y);
  const x = c.x + t * (d.x - c.x), y = c.y + t * (d.y - c.y);
  return { ...opening, x, y, rotation: Math.atan2(d.y - c.y, d.x - c.x) * 180 / Math.PI };
}

function applyUpsertEntityWithRectangleEffects(entities: MapEntity[], normalized: MapEntity): MapEntity[] {
  let nextEntities = upsertEntity(entities, normalized);
  if (normalized.type === "rectangle") {
    const previousRectangle = entities.find((entity) => entity.id === normalized.id);
    if (previousRectangle?.type === "rectangle") {
      const isBumpOut = normalized.metadata.shapeType === "bumpout";
      if (normalized.metadata.shapeType === "polygon") {
        nextEntities = nextEntities.map(e => followEditedEdge(e, previousRectangle, normalized));
      } else if (!isBumpOut) {
        nextEntities = alignOpeningsToRectangleEdges(nextEntities, normalized);
      }
      nextEntities = alignSkylightsInsideRectangle(nextEntities, previousRectangle, normalized);
    }
  }
  return nextEntities;
}

function setWallSegmentLength(floor: FloorData, segmentId: string, lengthFt: number): FloorData {
  const segment = floor.wallSegments.find((item) => item.id === segmentId);
  if (!segment || lengthFt <= 0) {
    return floor;
  }

  const start = floor.wallPoints.find((point) => point.id === segment.startPointId);
  const end = floor.wallPoints.find((point) => point.id === segment.endPointId);
  if (!start || !end) {
    return floor;
  }

  const direction = normalize(end.x - start.x, end.y - start.y);
  const nextEnd = {
    ...end,
    x: start.x + direction.x * lengthFt,
    y: start.y + direction.y * lengthFt,
  };

  return {
    ...floor,
    wallPoints: floor.wallPoints.map((point) => (point.id === end.id ? nextEnd : point)),
  };
}

// Removing a room also removes access markers that lose their only support.
function withoutEntity(entities:MapEntity[], id:string) {
  const remaining=entities.filter(e=>e.id!==id && !(e.metadata.doorKind==="bilco" && e.metadata.hostRectId===id));
  return remaining.filter(e=>!isStair(e.type) || stairHost(e,entities)?.id!==id || stairHost(e,remaining));
}

function deleteSelectionFromProject(project: Project, selection: Selection): Project {
  if (selection.kind === "none") {
    return project;
  }

  if (selection.kind === "entity") {
    return updateActiveFloor(project, (floor) => ({
      ...floor,
      entities: withoutEntity(floor.entities, selection.id),
    }));
  }

  if (selection.kind === "wallSegment") {
    return updateActiveFloor(project, (floor) => {
      const removed = floor.wallSegments.find((segment) => segment.id === selection.id);
      if (!removed) {
        return floor;
      }

      let nextFloor: FloorData = {
        ...floor,
        wallSegments: floor.wallSegments.filter((segment) => segment.id !== selection.id),
      };
      nextFloor = removeWallPointIfUnconnected(nextFloor, removed.startPointId);
      nextFloor = removeWallPointIfUnconnected(nextFloor, removed.endPointId);
      return nextFloor;
    });
  }

  return updateActiveFloor(project, (floor) => {
    const pointId = selection.id;
    const nextSegments = floor.wallSegments.filter(
      (segment) => segment.startPointId !== pointId && segment.endPointId !== pointId,
    );
    const nextFloor = {
      ...floor,
      wallSegments: nextSegments,
      wallPoints: floor.wallPoints.filter((point) => point.id !== pointId),
    };
    return nextFloor;
  });
}

export function createWallPoint(x: number, y: number): WallPoint {
  return { id: uid("wp"), x, y };
}

export function createWallSegment(startPointId: string, endPointId: string): WallSegment {
  return { id: uid("ws"), startPointId, endPointId, metadata: {} };
}

export function createEntityFromTool(type: MapEntity["type"], x: number, y: number): MapEntity {
  const defaults: Record<MapEntity["type"], { width: number; height: number; label: string }> = {
    text: { width: 5, height: 2, label: "Label" },
    rectangle: { width: 10, height: 8, label: "" },
    pencil: { width: 1, height: 1, label: "" },
    stairs: { width: 3, height: 10, label: "" },
    atticStairs: { width: 2, height: 5, label: "" },
    atticHatch: { width: 2, height: 3, label: "" },
    line: { width: 12, height: 0, label: "" },
    door: { width: 3, height: 7, label: "" },
    window: { width: 3, height: 4, label: "" },
    skylight: { width: 2, height: 4, label: "" },
    condenser: { width: 2, height: 2, label: "" },
    heater: { width: 2, height: 2, label: "" },
    dhw: { width: 2, height: 2, label: "" },
    gas: { width: 2, height: 2, label: "" },
    electric: { width: 2, height: 2, label: "" },
    other: { width: 2, height: 2, label: "" },
  };

  const preset = defaults[type];
  return {
    id: uid("ent"),
    type,
    x,
    y,
    width: preset.width,
    height: preset.height,
    rotation: 0,
    label: preset.label,
    metadata: {},
  };
}

function setOrientation(project: Project, orientation: Orientation): Project {
  return { ...project, orientation };
}

function applyStickyModeFromCurrent(target: Project, current: Project): Project {
  const legacyRectangleSticky = Boolean(current.metadata.rectangleStickyMode);
  const lockedToolId =
    typeof current.metadata.lockedToolId === "string"
      ? current.metadata.lockedToolId
      : legacyRectangleSticky
        ? "rectangle"
        : null;
  const toolLockEnabled =
    Boolean(current.metadata.toolLockEnabled) ||
    legacyRectangleSticky;
  return {
    ...target,
    metadata: {
      ...target.metadata,
      toolLockEnabled,
      lockedToolId,
    },
  };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "SET_TOOL": {
      const metadata = state.project.metadata;
      const activeToolLockEnabled = Boolean(metadata.toolLockEnabled);
      const lockedToolId = typeof metadata.lockedToolId === "string" ? metadata.lockedToolId : null;
      const shouldClearToolLock =
        activeToolLockEnabled &&
        lockedToolId !== null &&
        action.tool !== lockedToolId;
      return {
        ...state,
        project: shouldClearToolLock
          ? {
              ...state.project,
              metadata: {
                ...state.project.metadata,
                toolLockEnabled: false,
                lockedToolId: null,
              },
            }
          : state.project,
        activeTool: action.tool,
        selection: action.tool === "select" ? state.selection : { kind: "none" },
        wallDraftPointId: action.tool === "wall" ? state.wallDraftPointId : null,
      };
    }
    case "SET_RECTANGLE_STICKY_MODE":
      return {
        ...state,
        project: {
          ...state.project,
          metadata: {
            ...state.project.metadata,
            toolLockEnabled: action.enabled,
            lockedToolId: action.enabled ? "rectangle" : null,
          },
        },
      };
    case "SET_TOOL_LOCK":
      return {
        ...state,
        project: {
          ...state.project,
          metadata: {
            ...state.project.metadata,
            toolLockEnabled: action.enabled,
            lockedToolId: action.enabled ? action.toolId : null,
          },
        },
      };
    case "SET_SELECTION":
      return { ...state, selection: action.selection };
    case "SET_CAMERA":
      return { ...state, camera: { ...state.camera, ...action.camera } };
    case "PAN_CAMERA":
      return { ...state, camera: { ...state.camera, x: state.camera.x + action.dx, y: state.camera.y + action.dy } };
    case "ZOOM_CAMERA": {
      const nextZoom = clamp(action.nextZoom, MIN_ZOOM, MAX_ZOOM);
      const ratio = nextZoom / state.camera.zoom;
      const nextX = action.pivot.x - (action.pivot.x - state.camera.x) * ratio;
      const nextY = action.pivot.y - (action.pivot.y - state.camera.y) * ratio;
      return { ...state, camera: { x: nextX, y: nextY, zoom: nextZoom } };
    }
    case "CLEAR_WALL_DRAFT":
      return { ...state, wallDraftPointId: null };
    case "SET_PREVIEW_ENTITY":
      return { ...state, previewEntity: action.entity };
    case "CLEAR_PREVIEW_ENTITY":
      return { ...state, previewEntity: null };
    case "START_WALL_DRAFT":
      return { ...state, wallDraftPointId: action.pointId };
    case "SET_ORIENTATION":
      return withHistory(state, setOrientation(state.project, action.orientation));
    case "SET_PROJECT_NAME":
      return withHistory(state, { ...state.project, projectName: action.projectName });
    case "SET_ADDRESS":
      return withHistory(state, { ...state.project, address: action.address });
    case "SET_DEFAULT_WINDOW_SIZE": {
      const widthFt = Math.max(1, Math.round(action.widthFt));
      const heightFt = Math.max(1, Math.round(action.heightFt));
      return withHistory(state, {
        ...state.project,
        metadata: {
          ...state.project.metadata,
          windowDefaultWidthFt: widthFt,
          windowDefaultHeightFt: heightFt,
          ...(action.glazing !== undefined ? { windowDefaultGlazing: action.glazing } : {}),
          ...(action.frame !== undefined ? { windowDefaultFrame: action.frame } : {}),
        },
      });
    }
    case "SET_DEFAULT_DOOR_TYPE": {
      return withHistory(state, {
        ...state.project,
        metadata: {
          ...state.project.metadata,
          doorDefaultType: action.doorType,
        },
      });
    }
    case "SET_AVG_CEILING":
      return withHistory(state, { ...state.project, averageCeilingHeightFt: action.value });
    case "ADD_LEVEL": {
      const preset = action.floorPreset;
      if (state.project.floors.some((floor) => floorPresetFor(floor) === preset)) {
        return state;
      }

      const nextFloor = createInitialFloor(action.floorName, preset);
      nextFloor.unconditioned = resolveFloorUnconditioned(preset, action.unconditioned);

      if (action.copyFromFloorId) {
        const source = state.project.floors.find((floor) => floor.id === action.copyFromFloorId);
        if (source) {
          // Only the level immediately below shares its ceiling with the new floor.
          const below = sortFloorsByPresetOrder(state.project.floors)
            .filter((floor) => floorPresetRank(floorPresetFor(floor)) < floorPresetRank(preset)).at(-1);
          nextFloor.entities = cloneRectanglesForLevelCopyAsBasic(source, preset, nextFloor.unconditioned, below?.id === source.id);
          nextFloor.duplicateConditionedBaseline = conditionedRectangleBaselineForFloor(source);
        }
      }

      const nextFloors = normalizeAndSortFloors([...state.project.floors, nextFloor]);
      return withHistory(state, {
        ...state.project,
        floors: nextFloors,
        activeFloorId: nextFloor.id,
      });
    }
    case "DELETE_LEVEL": {
      const exists = state.project.floors.some((floor) => floor.id === action.floorId);
      if (!exists) {
        return state;
      }

      const nextFloors = normalizeAndSortFloors(state.project.floors.filter((floor) => floor.id !== action.floorId));
      const nextActiveFloorId =
        state.project.activeFloorId === action.floorId
          ? getFirstFloorId(nextFloors)
          : state.project.activeFloorId;

      return {
        ...withHistory(state, {
          ...state.project,
          floors: nextFloors,
          activeFloorId: nextActiveFloorId,
        }),
        selection: { kind: "none" },
        wallDraftPointId: null,
        previewEntity: null,
      };
    }
    case "SET_ACTIVE_FLOOR": {
      const floor = state.project.floors.find((item) => item.id === action.floorId);
      if (!floor) {
        return state;
      }
      return {
        ...state,
        project: { ...state.project, activeFloorId: action.floorId },
        selection: { kind: "none" },
        wallDraftPointId: null,
      };
    }
    case "UPDATE_LEVEL":
      if (
        state.project.floors.some(
          (floor) => floor.id !== action.floorId && floorPresetFor(floor) === action.floorPreset,
        )
      ) {
        return state;
      }

      {
        const nextFloors = normalizeAndSortFloors(
          state.project.floors.map((floor) =>
            floor.id === action.floorId
              ? {
                  ...floor,
                  name: action.name,
                  floorPreset: action.floorPreset,
                  unconditioned: resolveFloorUnconditioned(action.floorPreset, action.unconditioned),
                }
              : floor,
          ),
        );

      return withHistory(state, {
        ...state.project,
        floors: nextFloors,
      });
      }
    case "DUPLICATE_LEVEL_RECTANGLES": {
      const source = state.project.floors.find((floor) => floor.id === action.floorId);
      if (!source) {
        return state;
      }

      const nextFloor = createInitialFloor(action.floorName, floorPresetFor(source));
      nextFloor.unconditioned = action.unconditioned;
      nextFloor.duplicateConditionedBaseline = conditionedRectangleBaselineForFloor(source);
      nextFloor.entities = cloneRectanglesForDuplicate(source);

      const nextFloors = normalizeAndSortFloors([...state.project.floors, nextFloor]);

      return withHistory(state, {
        ...state.project,
        floors: nextFloors,
        activeFloorId: nextFloor.id,
      });
    }
    case "SET_ZONE_LINKS": {
      const metadata = action.standaloneZones === undefined ? state.project.metadata :
        {...state.project.metadata, standaloneZones:action.standaloneZones};
      const floors = state.project.floors.map(floor=>({...floor,entities:floor.entities.map(e=>{
        if(e.type!=="heater"&&e.type!=="condenser")return e;
        const assignment=action.assignments.find(a=>a.floorId===floor.id && a.objectId===e.id);
        if(!assignment)return e;
        const metadata={...e.metadata};
        if(assignment.zoneId)metadata.hvacZoneId=assignment.zoneId;
        else delete metadata.hvacZoneId;
        return {...e,metadata};
      })}));
      return withHistory(state,{...state.project,metadata,floors});
    }
    case "UPSERT_ENTITY": {
      const normalized = normalizeEntityForGrid(action.entity);
      const activeFloor = getActiveFloor(state.project);
      if (!activeFloor) {
        return state;
      }

      const nextEntities = applyUpsertEntityWithRectangleEffects(activeFloor.entities, rehostWindow(normalized,activeFloor.entities));

      if (hasInvalidEntityPlacement(nextEntities,activeFloor.entities)) {
        return state;
      }

      const nextProject = updateActiveFloor(state.project, (floor) => ({
        ...floor,
        entities: floor.id === activeFloor.id ? nextEntities : floor.entities,
      }));
      return withHistory(state, nextProject);
    }
    case "APPLY_RECT_RESIZE_WITH_PUSH": {
      const activeFloor = getActiveFloor(state.project);
      if (!activeFloor) {
        return state;
      }

      const normalized = normalizeEntityForGrid(action.entity);
      if (normalized.type !== "rectangle") {
        return state;
      }

      let nextEntities = activeFloor.entities;
      for (const pushed of action.pushedRectangles) {
        nextEntities = applyRectangleMoveWithAttachments(nextEntities, pushed.id, pushed.x, pushed.y);
      }

      nextEntities = applyUpsertEntityWithRectangleEffects(nextEntities, normalized);

      if (hasInvalidEntityPlacement(nextEntities,activeFloor.entities)) {
        return state;
      }

      const nextProject = updateActiveFloor(state.project, (floor) => ({
        ...floor,
        entities: floor.id === activeFloor.id ? nextEntities : floor.entities,
      }));
      return withHistory(state, nextProject);
    }
    case "CANCEL_ACTIVE_FLOOR_ENTITY_EDITS": {
      const safePastLength = clamp(action.historyPastLength, 0, state.historyPast.length);
      return {
        ...state,
        project: action.projectSnapshot,
        historyPast: state.historyPast.slice(0, safePastLength),
        historyFuture: action.historyFuture,
      };
    }
    case "COMMIT_ACTIVE_FLOOR_ENTITY_EDITS": {
      const safePastLength = clamp(action.historyPastLength, 0, state.historyPast.length);
      if (state.project === action.projectSnapshot) {
        return state;
      }
      return {
        ...state,
        historyPast: [...state.historyPast.slice(0, safePastLength), action.projectSnapshot],
        historyFuture: [],
      };
    }
    case "REMOVE_ENTITY": {
      const nextProject = updateActiveFloor(state.project, (floor) => ({
        ...floor,
        entities: withoutEntity(floor.entities, action.entityId),
      }));
      return withHistory(state, nextProject);
    }
    case "MOVE_ENTITY": {
      const activeFloor = getActiveFloor(state.project);
      if (!activeFloor) {
        return state;
      }
      const existing = activeFloor.entities.find((entity) => entity.id === action.entityId);
      if (!existing) {
        return state;
      }

      const normalizedTarget = normalizeEntityForGrid({
        ...existing,
        x: action.x,
        y: action.y,
      });

      if (existing.x === normalizedTarget.x && existing.y === normalizedTarget.y) {
        return state;
      }

      const dx = normalizedTarget.x - existing.x;
      const dy = normalizedTarget.y - existing.y;
      const movedEntities =
        existing.type === "rectangle"
          ? moveAttachedEntitiesWithRectangle(activeFloor.entities, existing.id, existing, dx, dy)
          : activeFloor.entities;

      const nextProject = updateActiveFloor(state.project, (floor) => ({
        ...floor,
        entities: movedEntities.map((entity) =>
          entity.id === action.entityId
            ? rehostWindow(normalizedTarget,activeFloor.entities)
            : entity,
        ),
      }));

      const nextFloor = getActiveFloor(nextProject);
      if (!nextFloor || hasInvalidEntityPlacement(nextFloor.entities,activeFloor.entities)) {
        return state;
      }
      return withHistory(state, nextProject);
    }
    case "ROTATE_ENTITY": {
      const nextProject = updateActiveFloor(state.project, (floor) => ({
        ...floor,
        entities: floor.entities.map((entity) =>
          entity.id === action.entityId ? { ...entity, rotation: action.rotation } : entity,
        ),
      }));
      return withHistory(state, nextProject);
    }
    case "UPDATE_ENTITY_LABEL": {
      const nextProject = updateActiveFloor(state.project, (floor) => ({
        ...floor,
        entities: floor.entities.map((entity) =>
          entity.id === action.entityId ? { ...entity, label: action.label } : entity,
        ),
      }));
      return withHistory(state, nextProject);
    }
    case "ADD_WALL_POINT": {
      const nextProject = updateActiveFloor(state.project, (floor) => ({
        ...floor,
        wallPoints: [...floor.wallPoints, action.point],
      }));
      return withHistory(state, nextProject);
    }
    case "MOVE_WALL_POINT": {
      const nextProject = updateActiveFloor(state.project, (floor) => ({
        ...floor,
        wallPoints: floor.wallPoints.map((point) =>
          point.id === action.pointId ? { ...point, x: action.x, y: action.y } : point,
        ),
      }));
      return withHistory(state, nextProject);
    }
    case "ADD_WALL_SEGMENT": {
      const nextProject = updateActiveFloor(state.project, (floor) => ({
        ...floor,
        wallSegments: [...floor.wallSegments, action.segment],
      }));
      return withHistory(state, nextProject);
    }
    case "REMOVE_WALL_SEGMENT": {
      const nextProject = updateActiveFloor(state.project, (floor) => ({
        ...floor,
        wallSegments: floor.wallSegments.filter((segment) => segment.id !== action.segmentId),
      }));
      return withHistory(state, nextProject);
    }
    case "SET_WALL_SEGMENT_LENGTH": {
      const nextProject = updateActiveFloor(state.project, (floor) =>
        setWallSegmentLength(floor, action.segmentId, action.lengthFt),
      );
      return withHistory(state, nextProject);
    }
    case "DELETE_SELECTION": {
      const nextProject = deleteSelectionFromProject(state.project, state.selection);
      return {
        ...withHistory(state, nextProject),
        selection: { kind: "none" },
      };
    }
    case "UNDO": {
      const previous = state.historyPast[state.historyPast.length - 1];
      if (!previous) {
        return state;
      }
      const projectWithSticky = applyStickyModeFromCurrent(previous, state.project);
      const activeFloor = getActiveFloor(projectWithSticky);
      return {
        ...state,
        project: projectWithSticky,
        historyPast: state.historyPast.slice(0, -1),
        historyFuture: [state.project, ...state.historyFuture],
        selection: cleanSelection(state.selection, activeFloor),
        wallDraftPointId: null,
      };
    }
    case "REDO": {
      const next = state.historyFuture[0];
      if (!next) {
        return state;
      }
      const projectWithSticky = applyStickyModeFromCurrent(next, state.project);
      const activeFloor = getActiveFloor(projectWithSticky);
      return {
        ...state,
        project: projectWithSticky,
        historyPast: [...state.historyPast, state.project],
        historyFuture: state.historyFuture.slice(1),
        selection: cleanSelection(state.selection, activeFloor),
        wallDraftPointId: null,
      };
    }
    case "LOAD_PROJECT":
      {
        const normalizedFloors = normalizeAndSortFloors(action.project.floors ?? []);
        const activeExists = normalizedFloors.some((floor) => floor.id === action.project.activeFloorId);
        const nextProject: Project = {
          ...action.project,
          floors: normalizedFloors,
          activeFloorId: activeExists ? action.project.activeFloorId : getFirstFloorId(normalizedFloors),
        };

      return {
        ...state,
        project: nextProject,
        historyPast: [],
        historyFuture: [],
        selection: { kind: "none" },
        wallDraftPointId: null,
      };
      }
    case "RESET_PROJECT":
      return createInitialEditorState();
    default:
      return state;
  }
}
