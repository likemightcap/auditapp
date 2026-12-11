import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactElement, WheelEvent as ReactWheelEvent } from "react";
import { RectangleModal } from "./RectangleModal";
import { OVERFLOW_DUPLICATE_COVERAGE, dimensionsLabel, placeOutsideLabels, placeOverflowLabel, planRectangleLabels, textBox } from "../map-labels/rectangleLabels";
import type { LabelBox, LabelObstacle, RectangleLabelInput } from "../map-labels/rectangleLabels";
import { zoneOverlayMarkup } from "../domain/hvac/zones";
import { useZoneLines } from "../hvac-zones/zoneLines";
import type { RectangleModalInitialValues, RectangleModalSubmit } from "./RectangleModal";
import { TextModal } from "./TextModal";
import type { TextModalInitialValues, TextModalSubmit } from "./TextModal";
import { DoorModal } from "./DoorModal";
import type { DoorModalSubmit } from "./DoorModal";
import { WindowModal } from "./WindowModal";
import type { WindowModalSubmit } from "./WindowModal";
import { SlidingGlassDoorModal } from "./SlidingGlassDoorModal";
import {
  doorGlassCoverage,
  doorType,
  normalizeFrame,
  normalizeGlazing,
  SLIDING_DOOR_GLASS_COVERAGE,
  SLIDING_DOOR_TYPE,
  windowDefaults,
  windowFrame,
  windowGlazing,
} from "../shared/openings";
import type { SlidingGlassDoorModalSubmit } from "./SlidingGlassDoorModal";
import { UtilityLabelModal } from "./UtilityLabelModal";
import type { UtilityLabelSubmit } from "./UtilityLabelModal";
import { BumpOutModal } from "./BumpOutModal";
import type { BumpOutModalSubmit } from "./BumpOutModal";
import resizeIcon from "../../assets/svgs/resize-icon.svg";
import moveIcon from "../../assets/svgs/move-icon.svg";
import editIcon from "../../assets/svgs/edit-icon.svg";
import lockIcon from "../../assets/svgs/lock-icon.svg";
import floorplanIcon from "../../assets/svgs/floorplan-icon.svg";
import compassIcon from "../../assets/svgs/compass-icon.svg";
import doorToolIcon from "../../assets/building-icons/door.png";
import doubleDoorToolIcon from "../../assets/building-icons/double-door.png";
import slidingGlassToolIcon from "../../assets/building-icons/sliding-glass.png";
import windowToolIcon from "../../assets/building-icons/window.png";
import skylightToolIcon from "../../assets/building-icons/skylight.png";
import { useEditor } from "../state/EditorContext";
import { useLayoutActivity } from "../layout/useLayoutActivity";
import { createEntityFromTool, createWallPoint, createWallSegment } from "../state/editorReducer";
import { getToolDefinition } from "../tools/toolDefinitions";
import { getUtilityIconByEntityType, isUtilityEntityType, isUtilityToolId } from "../assets/utilityIcons";
import { inferFloorPresetFromName, isAtticPreset, isBasementPreset, sortFloorsByPresetOrder } from "../constants/floors";
import {
  CAPE_COD_MIN_SPAN_FT,
  getCapeCodGeometry,
  isCapeCodCeiling,
  moveCapeCodDivider,
} from "../utils/capeCodCeiling";
import type { MapEntity, Orientation, Point, Project, ToolId, WallPoint, WallSegment } from "../types";
import {
  clamp,
  constrainOrthogonal,
  distance,
  MAX_ZOOM,
  MIN_ZOOM,
  midpoint,
  screenToWorld,
  snapPointToGrid,
} from "../utils/geometry";

interface InteractionState {
  type:
    | "none"
    | "pan"
    | "drag-entity"
    | "drag-wall-point"
    | "draw-rect"
    | "draw-line"
    | "resize-rect"
    | "drag-cape-cod-divider"
    | "resize-window"
    | "resize-skylight";
  pointerId: number | null;
  pointerType?: string;
  startScreen: Point;
  startWorld: Point;
  targetId?: string;
  sourceRectangleId?: string;
  windowHandle?: "start" | "end";
  tapAction?: "flip-door" | "deselect-empty" | "select-entity";
  entitySnapshot?: MapEntity;
  pointSnapshot?: WallPoint;
  resizeHandle?: ResizeHandle;
  dividerSide?: "start" | "end";
  previewEntity?: MapEntity;
  dragStarted?: boolean;
  latestWorld?: Point;
}

interface PinchGestureState {
  active: boolean;
  startDistance: number;
  startZoom: number;
  anchorWorld: Point;
}

const EMPTY_FLOOR = {
  id: "",
  name: "",
  entities: [],
  wallPoints: [],
  wallSegments: [],
};

function getFloor(state: ReturnType<typeof useEditor>["state"]) {
  return state.project.floors.find((floor) => floor.id === state.project.activeFloorId) ?? state.project.floors[0] ?? EMPTY_FLOOR;
}

function fmtFeet(value: number): string {
  return `${Math.round(value)}'`;
}

const WINDOW_FILL_THICKNESS = 0.56;
const WINDOW_SELECTION_PADDING = 0.12;
const WINDOW_HANDLE_HIT_SLOP = 0.76;
const WINDOW_RESIZE_ANCHOR_WIDTH = 0.62;
const WINDOW_RESIZE_ANCHOR_HEIGHT = 1.34;
const WINDOW_RESIZE_HANDLE_OUTSET_ALONG_LINE = 2.4;
const RECT_RESIZE_ANCHOR_THICKNESS = 0.62;
const RECT_RESIZE_HANDLE_OUTSET = 2.4;
const RECT_RESIZE_HANDLE_HIT_SLOP = 0.76;
const RECT_RESIZE_CORNER_ANCHOR_RADIUS = 0.32;
const WINDOW_LABEL_OFFSET = 1.02;
const LINEAR_MARKER_COLOR = "#edf5ff";
const SMART_GUIDE_HIGHLIGHT_COLOR = "#67f5ff";
const OPENING_SIZE_LABEL_COLOR = "#1c3358";
const ORIENTATION_ORDER: Orientation[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const ORIENTATION_POINT_POSITIONS: Array<{ direction: Orientation; xPercent: number; yPercent: number }> = [
  { direction: "N", xPercent: 50, yPercent: 8 },
  { direction: "NE", xPercent: 76, yPercent: 20 },
  { direction: "E", xPercent: 89, yPercent: 49 },
  { direction: "SE", xPercent: 76, yPercent: 78 },
  { direction: "S", xPercent: 50, yPercent: 91 },
  { direction: "SW", xPercent: 24, yPercent: 78 },
  { direction: "W", xPercent: 11, yPercent: 49 },
  { direction: "NW", xPercent: 24, yPercent: 20 },
];
const OPENING_SIZE_LABEL_FONT_SIZE = 0.92;
const OPENING_LABEL_UNDER_SELECTED_PADDING = 0.24;
const WINDOW_BOTTOM_LABEL_EXTRA_PADDING = 0.12;
const RECTANGLE_LABEL_DEFAULT_FONT_SIZE = 1.05;
const RECTANGLE_LABEL_MIN_FONT_SIZE = 0.52;
const RECTANGLE_COMPACT_LAYOUT_MAX_HEIGHT = 8;
const DOOR_FILL_COLOR = "#ffaa00";
const OPENING_ACCENT_COLOR = "#00dbff";
const SINGLE_DOOR_DEFAULT_WIDTH = 3;
const DOUBLE_DOOR_DEFAULT_WIDTH = 6;
const DOOR_DEFAULT_HEIGHT = 7;
const SLIDING_DOOR_DEFAULT_WIDTH = 6;
const SLIDING_DOOR_DEFAULT_HEIGHT = 7;
const SINGLE_DOOR_VISUAL_WIDTH = 3;
const DOUBLE_DOOR_VISUAL_WIDTH = 6;
const EDGE_MATCH_EPSILON = 0.001;
const RECT_DRAW_START_EDGE_SNAP_THRESHOLD = 3;
const RECT_EDGE_SNAP_THRESHOLD = 3;
const OPENING_PLACEMENT_SNAP_THRESHOLD = 3;
const OPENING_PREVIEW_SNAP_THRESHOLD = 3;
const OPENING_PLACEMENT_PREVIEW_ID = "__opening-placement-preview__";
const BUMPOUT_ASPECT_RATIO = 0.62;
const BUMPOUT_EDGE_SNAP_THRESHOLD = 2.8;
const BUMPOUT_ANGLE_BIAS_MIN = -1.2;
const BUMPOUT_ANGLE_BIAS_MAX = 1.2;

type BumpOutFlats = 3 | 4 | 5 | 6;

function isBumpOutRectangle(entity: MapEntity): boolean {
  return entity.type === "rectangle" && entity.metadata.shapeType === "bumpout";
}

function matchesSmartGuideTool(entity: MapEntity, tool: ToolId): boolean {
  if (tool === "select") {
    return true;
  }
  if (tool === "window") {
    return entity.type === "window";
  }
  if (tool === "door") {
    return entity.type === "door";
  }
  if (tool === "rectangle") {
    return entity.type === "rectangle" && !isBumpOutRectangle(entity);
  }
  if (tool === "bumpout") {
    return entity.type === "rectangle" && isBumpOutRectangle(entity);
  }
  if (tool === "wall") {
    return false;
  }
  return entity.type === tool;
}

function getBumpOutFlats(entity: MapEntity): BumpOutFlats {
  const value = Number(entity.metadata.bumpOutFlats ?? 5);
  if (value === 3 || value === 4 || value === 5 || value === 6) {
    return value;
  }
  if (value === 7 || value === 9) {
    return 6;
  }
  return 5;
}

function getBumpOutAngleBias(entity: MapEntity): number {
  const value = Number(entity.metadata.bumpOutAngleBias ?? 0);
  if (!Number.isFinite(value)) {
    return 0;
  }
  return clampValue(value, BUMPOUT_ANGLE_BIAS_MIN, BUMPOUT_ANGLE_BIAS_MAX);
}

function bumpOutPolygonPoints(
  width: number,
  height: number,
  flats: BumpOutFlats,
  options?: { cornerInset?: number; rise?: number; crownWidth?: number; angleBias?: number },
): Point[] {
  const w = Math.max(1, width);
  const d = Math.max(1, height);
  const angleBias = clampValue(
    Number(options?.angleBias ?? 0),
    BUMPOUT_ANGLE_BIAS_MIN,
    BUMPOUT_ANGLE_BIAS_MAX,
  );
  const rise = clampValue(
    Math.round(options?.rise ?? d),
    1,
    d,
  );

  // 3 and 5 use an explicit top segment parallel to the connected edge.
  if (flats === 3 || flats === 5) {
    const sideSegments = (flats - 1) / 2;
    const defaultCrown = flats === 3 ? Math.round(w * 0.56) : Math.round(w * 0.34);
    const crownFromInset = Number.isFinite(options?.cornerInset) ? w - Math.round((options?.cornerInset ?? 0) * 2) : NaN;
    const crownRaw = Number.isFinite(crownFromInset) ? crownFromInset : Math.round(options?.crownWidth ?? defaultCrown);
    const maxCrown = Math.max(1, w - sideSegments * 2);
    const crownBiasDelta = Math.round(angleBias * w * 0.26);
    const crownMin = Math.max(1, Math.round(w * (flats === 3 ? 0.18 : 0.12)));
    const crownWidth = clampValue(crownRaw + crownBiasDelta, crownMin, maxCrown);
    const sideSpan = (w - crownWidth) / 2;
    const topY = d - rise;
    const sideProfiles =
      flats === 3
        ? [{ x: 1, y: 1 }]
        : [
            { x: 0.06, y: 0.58 },
            { x: 1, y: 1 },
          ];

    const rightSide: Point[] = [];
    for (let index = 1; index <= sideSegments; index += 1) {
      const profile = sideProfiles[index - 1] ?? { x: index / sideSegments, y: index / sideSegments };
      const adjustedProfileX =
        index === sideSegments
          ? 1
          : clampValue(profile.x * (1 - angleBias * 0.35), 0.04, 1);
      rightSide.push({
        x: w - sideSpan * adjustedProfileX,
        y: d - rise * profile.y,
      });
    }

    const leftCrown: Point = { x: (w - crownWidth) / 2, y: topY };
    const mirroredLeft = rightSide
      .slice(0, -1)
      .reverse()
      .map((point) => ({ x: w - point.x, y: point.y }));

    return [
      { x: 0, y: d },
      { x: w, y: d },
      ...rightSide,
      leftCrown,
      ...mirroredLeft,
    ];
  }

  // 4 and 6 keep a symmetric crown apex and never flatten into an open shape.
  if (flats === 4 || flats === 6) {
    const sideSegments = flats / 2;
    const sideProfiles =
      flats === 4
        ? [
            { x: 0.22, y: 0.66 },
            { x: 1, y: 1 },
          ]
        : [
            { x: 0.08, y: 0.5 },
            { x: 0.35, y: 0.84 },
            { x: 1, y: 1 },
          ];
    const rightSide: Point[] = [];
    for (let index = 1; index <= sideSegments; index += 1) {
      const profile = sideProfiles[index - 1] ?? { x: index / sideSegments, y: index / sideSegments };
      const adjustedProfileX =
        index === sideSegments
          ? 1
          : clampValue(profile.x * (1 - angleBias * 0.45), 0.03, 1);
      rightSide.push({
        x: w - (w / 2) * adjustedProfileX,
        y: d - rise * profile.y,
      });
    }

    const mirroredLeft = rightSide
      .slice(0, -1)
      .reverse()
      .map((point) => ({ x: w - point.x, y: point.y }));

    return [
      { x: 0, y: d },
      { x: w, y: d },
      ...rightSide,
      ...mirroredLeft,
    ];
  }

  const radius = (w * w) / (8 * d) + d / 2;
  const centerX = w / 2;
  const centerY = radius;
  const leftAngle = Math.atan2(d - centerY, -w / 2);
  const rightAngle = Math.atan2(d - centerY, w / 2) + Math.PI * 2;
  const step = (rightAngle - leftAngle) / flats;

  const arcInterior: Point[] = [];
  for (let index = 1; index < flats; index += 1) {
    const angle = leftAngle + step * index;
    arcInterior.push({
      x: centerX + radius * Math.cos(angle),
      y: centerY + radius * Math.sin(angle),
    });
  }

  return [
    { x: 0, y: d },
    { x: w, y: d },
    ...arcInterior.reverse(),
  ];
}

function getBumpOutRenderPoints(entity: MapEntity): Point[] {
  const flats = getBumpOutFlats(entity);
  const hostEdge = (entity.metadata.hostEdge as RectEdge | undefined) ?? "top";
  const cornerInset = Number(entity.metadata.bumpOutCornerInset);
  const rise = Number(entity.metadata.bumpOutRise);
  const crownWidth = Number(entity.metadata.bumpOutCrownWidth);
  const angleBias = getBumpOutAngleBias(entity);
  const styleOptions = {
    cornerInset: Number.isFinite(cornerInset) ? cornerInset : undefined,
    rise: Number.isFinite(rise) ? rise : undefined,
    crownWidth: Number.isFinite(crownWidth) ? crownWidth : undefined,
    angleBias,
  };

  if (hostEdge === "left" || hostEdge === "right") {
    const template = bumpOutPolygonPoints(Math.max(1, entity.height), Math.max(1, entity.width), flats, styleOptions);
    return template.map((point) =>
      hostEdge === "left"
        ? { x: point.y, y: point.x }
        : { x: Math.max(1, entity.width) - point.y, y: point.x },
    );
  }

  const points = bumpOutPolygonPoints(Math.max(1, entity.width), Math.max(1, entity.height), flats, styleOptions);
  if (hostEdge === "bottom") {
    return points.map((point) => ({ x: point.x, y: Math.max(1, entity.height) - point.y }));
  }
  return points;
}

function bumpOutPath(points: Point[]): string {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");
}

function polygonAreaSquareFeet(points: Point[]): number {
  if (points.length < 3) {
    return 0;
  }

  let areaTwice = 0;
  for (let index = 0; index < points.length; index += 1) {
    const nextIndex = (index + 1) % points.length;
    const current = points[index];
    const next = points[nextIndex];
    areaTwice += current.x * next.y - next.x * current.y;
  }

  return Math.abs(areaTwice) / 2;
}

function clipPolygonToRect(polygon: Point[], rect: RectBounds): Point[] {
  const left = rect.x;
  const right = rect.x + rect.width;
  const top = rect.y;
  const bottom = rect.y + rect.height;

  const clipAgainstBoundary = (
    input: Point[],
    isInside: (point: Point) => boolean,
    intersect: (start: Point, end: Point) => Point,
  ): Point[] => {
    if (input.length === 0) {
      return input;
    }

    const output: Point[] = [];
    let previous = input[input.length - 1];
    let previousInside = isInside(previous);

    for (const current of input) {
      const currentInside = isInside(current);

      if (currentInside) {
        if (!previousInside) {
          output.push(intersect(previous, current));
        }
        output.push(current);
      } else if (previousInside) {
        output.push(intersect(previous, current));
      }

      previous = current;
      previousInside = currentInside;
    }

    return output;
  };

  const intersectAtX = (x: number, start: Point, end: Point): Point => {
    const dx = end.x - start.x;
    if (Math.abs(dx) <= Number.EPSILON) {
      return { x, y: end.y };
    }
    const t = (x - start.x) / dx;
    return {
      x,
      y: start.y + (end.y - start.y) * t,
    };
  };

  const intersectAtY = (y: number, start: Point, end: Point): Point => {
    const dy = end.y - start.y;
    if (Math.abs(dy) <= Number.EPSILON) {
      return { x: end.x, y };
    }
    const t = (y - start.y) / dy;
    return {
      x: start.x + (end.x - start.x) * t,
      y,
    };
  };

  let clipped = polygon;
  clipped = clipAgainstBoundary(clipped, (point) => point.x >= left, (start, end) => intersectAtX(left, start, end));
  clipped = clipAgainstBoundary(clipped, (point) => point.x <= right, (start, end) => intersectAtX(right, start, end));
  clipped = clipAgainstBoundary(clipped, (point) => point.y >= top, (start, end) => intersectAtY(top, start, end));
  clipped = clipAgainstBoundary(clipped, (point) => point.y <= bottom, (start, end) => intersectAtY(bottom, start, end));

  return clipped;
}

function overflowRegionGeometricAreaSquareFeet(polygon: Point[], region: DuplicateOverflowRegion): number {
  let area = 0;
  for (const cell of region.cells) {
    const clipped = clipPolygonToRect(polygon, cell);
    area += polygonAreaSquareFeet(clipped);
  }
  return area;
}

function nearestPointOnSegment(point: Point, start: Point, end: Point): { point: Point; t: number; distance: number } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= Number.EPSILON) {
    return { point: { ...start }, t: 0, distance: Math.hypot(point.x - start.x, point.y - start.y) };
  }

  const rawT = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lenSq;
  const t = clampValue(rawT, 0, 1);
  const projected = {
    x: start.x + dx * t,
    y: start.y + dy * t,
  };
  return {
    point: projected,
    t,
    distance: Math.hypot(point.x - projected.x, point.y - projected.y),
  };
}

function classifySegmentEdge(start: Point, end: Point): RectEdge {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dy >= 0 ? "bottom" : "top";
  }
  return dx >= 0 ? "right" : "left";
}

function getBumpOutWorldPoints(entity: MapEntity): Point[] {
  return getBumpOutRenderPoints(entity).map((point) => ({ x: entity.x + point.x, y: entity.y + point.y }));
}

function polygonBounds(points: Point[]): RectBounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

function cross2d(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function pointOnSegmentInclusive(point: Point, start: Point, end: Point, epsilon = 1e-6): boolean {
  const cross = Math.abs(cross2d(start, end, point));
  if (cross > epsilon) {
    return false;
  }
  const minX = Math.min(start.x, end.x) - epsilon;
  const maxX = Math.max(start.x, end.x) + epsilon;
  const minY = Math.min(start.y, end.y) - epsilon;
  const maxY = Math.max(start.y, end.y) + epsilon;
  return point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY;
}

function segmentsIntersectInclusive(a1: Point, a2: Point, b1: Point, b2: Point, epsilon = 1e-6): boolean {
  const d1 = cross2d(a1, a2, b1);
  const d2 = cross2d(a1, a2, b2);
  const d3 = cross2d(b1, b2, a1);
  const d4 = cross2d(b1, b2, a2);

  const properIntersect =
    ((d1 > epsilon && d2 < -epsilon) || (d1 < -epsilon && d2 > epsilon)) &&
    ((d3 > epsilon && d4 < -epsilon) || (d3 < -epsilon && d4 > epsilon));
  if (properIntersect) {
    return true;
  }

  return (
    pointOnSegmentInclusive(b1, a1, a2, epsilon) ||
    pointOnSegmentInclusive(b2, a1, a2, epsilon) ||
    pointOnSegmentInclusive(a1, b1, b2, epsilon) ||
    pointOnSegmentInclusive(a2, b1, b2, epsilon)
  );
}

function pointInPolygonInclusive(point: Point, polygon: Point[], epsilon = 1e-6): boolean {
  for (let index = 0; index < polygon.length; index += 1) {
    const start = polygon[index];
    const end = polygon[(index + 1) % polygon.length];
    if (pointOnSegmentInclusive(point, start, end, epsilon)) {
      return true;
    }
  }

  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersects =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function bumpOutPolygonsIntersect(a: Point[], b: Point[]): boolean {
  if (a.length < 3 || b.length < 3) {
    return false;
  }

  const boundsA = polygonBounds(a);
  const boundsB = polygonBounds(b);
  const overlapsBounds =
    boundsA.x <= boundsB.x + boundsB.width &&
    boundsA.x + boundsA.width >= boundsB.x &&
    boundsA.y <= boundsB.y + boundsB.height &&
    boundsA.y + boundsA.height >= boundsB.y;
  if (!overlapsBounds) {
    return false;
  }

  for (let i = 0; i < a.length; i += 1) {
    const a1 = a[i];
    const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j += 1) {
      const b1 = b[j];
      const b2 = b[(j + 1) % b.length];
      if (segmentsIntersectInclusive(a1, a2, b1, b2)) {
        return true;
      }
    }
  }

  return pointInPolygonInclusive(a[0], b) || pointInPolygonInclusive(b[0], a);
}

function doesBumpOutIntersectAny(
  candidate: MapEntity,
  rectangles: MapEntity[],
  ignoreId?: string,
): boolean {
  if (!isBumpOutRectangle(candidate)) {
    return false;
  }

  const candidatePoints = getBumpOutWorldPoints(candidate);
  for (const other of rectangles) {
    if (!isBumpOutRectangle(other) || other.id === ignoreId || other.id === candidate.id) {
      continue;
    }
    if (bumpOutPolygonsIntersect(candidatePoints, getBumpOutWorldPoints(other))) {
      return true;
    }
  }
  return false;
}

function getHostBumpOutSegment(
  entity: MapEntity,
  rectangles: MapEntity[],
): { start: Point; end: Point; index: number; length: number } | null {
  const hostRectId = entity.metadata.hostRectId as string | undefined;
  const segmentIndexRaw = Number(entity.metadata.bumpOutSegmentIndex);
  if (!hostRectId || !Number.isFinite(segmentIndexRaw)) {
    return null;
  }

  const host = rectangles.find((item) => item.id === hostRectId && isBumpOutRectangle(item));
  if (!host) {
    return null;
  }

  const points = getBumpOutWorldPoints(host);
  if (points.length < 2) {
    return null;
  }

  const segmentIndex = Math.max(0, Math.min(points.length - 1, Math.round(segmentIndexRaw)));
  const start = points[segmentIndex];
  const end = points[(segmentIndex + 1) % points.length];
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  return { start, end, index: segmentIndex, length };
}

function isAxisWithinConnectedRanges(axis: number, ranges: EdgeRange[]): boolean {
  return ranges.some((range) => axis >= range.start - EDGE_MATCH_EPSILON && axis <= range.end + EDGE_MATCH_EPSILON);
}

function isWindowAxisOnConnectedEdge(
  rectId: string,
  edge: RectEdge,
  axis: number,
  connectedEdgeCarveById?: Map<string, ConnectedEdgeRanges>,
): boolean {
  if (!connectedEdgeCarveById) {
    return false;
  }

  const ranges = connectedEdgeCarveById.get(rectId);
  if (!ranges) {
    return false;
  }

  if (edge === "top") {
    return isAxisWithinConnectedRanges(axis, ranges.top);
  }
  if (edge === "bottom") {
    return isAxisWithinConnectedRanges(axis, ranges.bottom);
  }
  if (edge === "left") {
    return isAxisWithinConnectedRanges(axis, ranges.left);
  }
  return isAxisWithinConnectedRanges(axis, ranges.right);
}

function isSnapOnConnectedEdge(
  snap: EdgeSnap,
  connectedEdgeCarveById?: Map<string, ConnectedEdgeRanges>,
): boolean {
  const axis = snap.edge === "top" || snap.edge === "bottom" ? snap.x : snap.y;
  return isWindowAxisOnConnectedEdge(snap.rectId, snap.edge, axis, connectedEdgeCarveById);
}

function nearestWindowHostEdge(
  point: Point,
  rectangles: MapEntity[],
  connectedEdgeCarveById?: Map<string, ConnectedEdgeRanges>,
): EdgeSnap | null {
  let best: EdgeSnap | null = null;

  for (const rectEntity of rectangles) {
    if (!isBumpOutRectangle(rectEntity)) {
      const rect = rectBoundsFromEntity(rectEntity);
      const x1 = rect.x;
      const y1 = rect.y;
      const x2 = rect.x + rect.width;
      const y2 = rect.y + rect.height;
      const candidates: EdgeSnap[] = [
        {
          rectId: rectEntity.id,
          edge: "top",
          x: clampValue(point.x, x1, x2),
          y: y1,
          distance: Math.hypot(point.x - clampValue(point.x, x1, x2), point.y - y1),
        },
        {
          rectId: rectEntity.id,
          edge: "bottom",
          x: clampValue(point.x, x1, x2),
          y: y2,
          distance: Math.hypot(point.x - clampValue(point.x, x1, x2), point.y - y2),
        },
        {
          rectId: rectEntity.id,
          edge: "left",
          x: x1,
          y: clampValue(point.y, y1, y2),
          distance: Math.hypot(point.x - x1, point.y - clampValue(point.y, y1, y2)),
        },
        {
          rectId: rectEntity.id,
          edge: "right",
          x: x2,
          y: clampValue(point.y, y1, y2),
          distance: Math.hypot(point.x - x2, point.y - clampValue(point.y, y1, y2)),
        },
      ];

      for (const candidate of candidates) {
        const axis = candidate.edge === "top" || candidate.edge === "bottom" ? candidate.x : candidate.y;
        if (isWindowAxisOnConnectedEdge(rectEntity.id, candidate.edge, axis, connectedEdgeCarveById)) {
          continue;
        }
        if (!best || candidate.distance < best.distance) {
          best = candidate;
        }
      }
      continue;
    }

    const worldPoints = getBumpOutWorldPoints(rectEntity);
    for (let index = 0; index < worldPoints.length; index += 1) {
      if (index === 0) {
        continue;
      }
      const start = worldPoints[index];
      const end = worldPoints[(index + 1) % worldPoints.length];
      const projected = nearestPointOnSegment(point, start, end);
      const angleDeg = (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
      const candidate: EdgeSnap = {
        rectId: rectEntity.id,
        edge: classifySegmentEdge(start, end),
        x: projected.point.x,
        y: projected.point.y,
        distance: projected.distance,
        segmentIndex: index,
        segmentAngleDeg: angleDeg,
      };
      if (!best || candidate.distance < best.distance) {
        best = candidate;
      }
    }
  }

  return best;
}

function getConnectedLongEdgeHandleForHostEdge(hostEdge: RectEdge): ResizeHandle {
  if (hostEdge === "top") {
    return "s";
  }
  if (hostEdge === "bottom") {
    return "n";
  }
  if (hostEdge === "left") {
    return "e";
  }
  return "w";
}

function isBumpOutResizeHandleAllowed(entity: MapEntity, handle: ResizeHandle): boolean {
  if (!isBumpOutRectangle(entity)) {
    return true;
  }
  const hostEdge = (entity.metadata.hostEdge as RectEdge | undefined) ?? "top";
  const connectedHandle = getConnectedLongEdgeHandleForHostEdge(hostEdge);
  return !handle.includes(connectedHandle);
}

function clampBumpOutRectToHost(
  hostRect: RectBounds,
  hostEdge: RectEdge,
  rect: RectBounds,
): RectBounds {
  if (hostEdge === "top") {
    const width = Math.min(rect.width, hostRect.width);
    const x = clampValue(rect.x, hostRect.x, hostRect.x + hostRect.width - width);
    return { x, y: hostRect.y - rect.height, width, height: rect.height };
  }
  if (hostEdge === "bottom") {
    const width = Math.min(rect.width, hostRect.width);
    const x = clampValue(rect.x, hostRect.x, hostRect.x + hostRect.width - width);
    return { x, y: hostRect.y + hostRect.height, width, height: rect.height };
  }
  if (hostEdge === "left") {
    const height = Math.min(rect.height, hostRect.height);
    const y = clampValue(rect.y, hostRect.y, hostRect.y + hostRect.height - height);
    return { x: hostRect.x - rect.width, y, width: rect.width, height };
  }
  const height = Math.min(rect.height, hostRect.height);
  const y = clampValue(rect.y, hostRect.y, hostRect.y + hostRect.height - height);
  return { x: hostRect.x + hostRect.width, y, width: rect.width, height };
}

function getBumpOutStyleSizeLimits(flats: BumpOutFlats): { minLong: number; minDepth: number } {
  if (flats === 3) {
    return { minLong: 3, minDepth: 2 };
  }
  if (flats === 4) {
    return { minLong: 4, minDepth: 2 };
  }
  if (flats === 5) {
    return { minLong: 5, minDepth: 2 };
  }
  return { minLong: 6, minDepth: 3 };
}

function createBumpOutFromEdge(
  snap: EdgeSnap,
  hostRect: RectBounds,
  flats: BumpOutFlats,
  longEdgeFt: number,
): MapEntity {
  const width = Math.max(3, Math.round(longEdgeFt));
  const height = Math.max(2, Math.round(width * BUMPOUT_ASPECT_RATIO));
  let x = Math.round(snap.x - width / 2);
  let y = Math.round(snap.y - height / 2);
  if (snap.edge === "top") {
    y = hostRect.y - height;
  } else if (snap.edge === "bottom") {
    y = hostRect.y + hostRect.height;
  } else if (snap.edge === "left") {
    x = hostRect.x - height;
  } else {
    x = hostRect.x + hostRect.width;
  }

  const tentativeRect: RectBounds = {
    x,
    y,
    width: snap.edge === "left" || snap.edge === "right" ? height : width,
    height: snap.edge === "left" || snap.edge === "right" ? width : height,
  };
  const clamped = clampBumpOutRectToHost(hostRect, snap.edge, tentativeRect);

  const entity = createEntityFromTool("rectangle", clamped.x, clamped.y);
  entity.width = clamped.width;
  entity.height = clamped.height;
  const maxInset = Math.max(1, Math.floor(entity.width / 2) - 1);
  const cornerInset = clampValue(Math.round(entity.width * 0.22), 1, maxInset);
  const crownWidthDefault = flats === 3 ? Math.round(entity.width * 0.56) : flats === 5 ? Math.round(entity.width * 0.34) : undefined;
  entity.metadata = {
    ...entity.metadata,
    shapeType: "bumpout",
    bumpOutFlats: flats,
    hostRectId: snap.rectId,
    hostEdge: snap.edge,
    bumpOutCornerInset: cornerInset,
    bumpOutRise: entity.height,
    bumpOutCrownWidth: crownWidthDefault,
    bumpOutAngleBias: 0,
  };
  return entity;
}

type DoorKind = "single" | "double" | "sliding";

type DoorToolType = "single" | "double" | "sliding";

function getDoorToolTypeFromMetadata(metadata: Record<string, string | number | boolean | null>): DoorToolType {
  const value = String(metadata.doorDefaultType ?? "single").toLowerCase();
  if (value === "double" || value === "sliding") {
    return value;
  }
  return "single";
}

function isLockableTool(toolId: ToolId): boolean {
  return toolId !== "select" && !isUtilityToolId(toolId);
}

function renderWorkspaceToolIcon(toolId: ToolId, doorType: DoorToolType): ReactElement {
  if (toolId === "select") {
    return (
      <svg className="workspace-tool-lock-main-icon" viewBox="0 0 24 24" aria-hidden="true">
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
      <svg className="workspace-tool-lock-main-icon" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3.2" y="6" width="17.6" height="12" fill="rgba(0,0,0,0.08)" stroke="currentColor" strokeWidth="2.4" />
      </svg>
    );
  }

  if (toolId === "bumpout") {
    return (
      <svg className="workspace-tool-lock-main-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M3 20 L21 20 L21 14 L19 10 L16 8 L8 8 L5 10 L3 14 Z"
          fill="rgba(0,0,0,0.08)"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (toolId === "door") {
    const iconSource =
      doorType === "double"
        ? doubleDoorToolIcon
        : doorType === "sliding"
          ? slidingGlassToolIcon
          : doorToolIcon;
    return (
      <span
        className="tool-icon-image tool-icon-building tool-icon-door tool-icon-building-mask workspace-tool-lock-main-icon"
        style={{ "--building-icon": `url(${iconSource})` } as CSSProperties}
        aria-hidden="true"
      />
    );
  }

  if (toolId === "window") {
    return (
      <span
        className="tool-icon-image tool-icon-building tool-icon-window tool-icon-building-mask workspace-tool-lock-main-icon"
        style={{ "--building-icon": `url(${windowToolIcon})` } as CSSProperties}
        aria-hidden="true"
      />
    );
  }

  if (toolId === "skylight") {
    return (
      <span
        className="tool-icon-image tool-icon-building tool-icon-skylight tool-icon-building-mask workspace-tool-lock-main-icon"
        style={{ "--building-icon": `url(${skylightToolIcon})` } as CSSProperties}
        aria-hidden="true"
      />
    );
  }

  if (toolId === "text") {
    return <span className="workspace-tool-lock-text-icon">T</span>;
  }

  const toolDef = getToolDefinition(toolId);
  return <span className="workspace-tool-lock-fallback-icon">{toolDef?.icon ?? "*"}</span>;
}

function getDoorKind(entity: MapEntity): DoorKind {
  if (entity.type !== "door") {
    return "single";
  }
  const value = String(entity.metadata.doorKind ?? "single").toLowerCase();
  if (value === "double" || value === "sliding") {
    return value;
  }
  return "single";
}

function isSlidingDoor(entity: MapEntity): boolean {
  return entity.type === "door" && getDoorKind(entity) === "sliding";
}

function getDoorVisualWidth(entity: MapEntity): number {
  const kind = getDoorKind(entity);
  if (kind === "double") {
    return DOUBLE_DOOR_VISUAL_WIDTH;
  }
  if (kind === "sliding") {
    return Math.max(1, entity.width);
  }
  return SINGLE_DOOR_VISUAL_WIDTH;
}

function pushLabelFurtherFromOpening(offset: number, padding: number): number {
  if (offset >= 0) {
    return offset + padding;
  }
  return offset - padding;
}

function getRectangleFillColor(color: string): string {
  switch (color.toLowerCase()) {
    case "blue":
      return "rgba(56, 142, 255, 0.5)";
    case "green":
      return "rgba(42, 181, 106, 0.5)";
    case "red":
      return "rgba(217, 74, 67, 0.5)";
    case "yellow":
      return "rgba(242, 202, 69, 0.5)";
    case "white":
      return "rgba(255, 255, 255, 0.5)";
    default:
      return "rgba(56, 142, 255, 0.5)";
  }
}

function getGhostRectangleFillColor(entity: MapEntity): string {
  if (entity.type !== "rectangle") {
    return "rgba(229, 240, 255, 0.08)";
  }

  const sourceColor = Boolean(entity.metadata.unconditioned)
    ? "RED"
    : String(entity.metadata.color ?? "BLUE").toUpperCase();

  switch (sourceColor) {
    case "GREEN":
      return "rgba(42, 181, 106, 0.14)";
    case "RED":
      return "rgba(217, 74, 67, 0.16)";
    case "YELLOW":
      return "rgba(242, 202, 69, 0.15)";
    case "WHITE":
      return "rgba(255, 255, 255, 0.14)";
    case "BLUE":
    default:
      return "rgba(56, 142, 255, 0.14)";
  }
}

function RectangleCeilingOverlay({ entity, anchor }: { entity: MapEntity; anchor?: Point }) {
  if (entity.type !== "rectangle") {
    return null;
  }

  const overlayWidth = Math.max(entity.width, 0.4);
  const overlayHeight = Math.max(entity.height, 0.4);
  if (Boolean(entity.metadata.unconditioned)) {
    return null;
  }

  const ceilingType = entity.metadata.ceilingType ?? "standard";
  if (ceilingType === "none") {
    return null;
  }

  const useCompactStandardLayout =
    ceilingType === "standard" && overlayHeight <= RECTANGLE_COMPACT_LAYOUT_MAX_HEIGHT;

  const standardHeight = Number(entity.metadata.standardHeightFt ?? 8);
  const lowHeight = Number(entity.metadata.lowHeightFt ?? 8);
  const highHeight = Number(entity.metadata.highHeightFt ?? 12);

  const capeCod = isCapeCodCeiling(ceilingType) ? getCapeCodGeometry(entity) : null;
  const xCenter = capeCod ? entity.width / 2 : anchor?.x ?? entity.width / 2;
  const yCenter = capeCod ? entity.height / 2 : anchor?.y ?? entity.height / 2;
  const inset = Math.min(1.2, Math.max(0.55, Math.min(overlayWidth, overlayHeight) * 0.18));
  const isCathedralVertical = ceilingType === "cathedral" || ceilingType === "cape-cod-horizontal";
  const isCathedralHorizontal = ceilingType === "cathedral-horizontal" || ceilingType === "cape-cod";
  const isSlopedHorizontal = ceilingType === "sloped-horizontal";
  const isSlopedVertical = ceilingType === "sloped";
  const isSlopedOrCathedral =
    isCathedralVertical || isCathedralHorizontal || isSlopedHorizontal || isSlopedVertical;

  // Keep standard overlays hidden on tiny rectangles, but preserve sloped/cathedral shape cues.
  if (!isSlopedOrCathedral && (overlayWidth < 8 || overlayHeight < 3)) {
    return null;
  }

  const hideSlopedOrCathedralNumbers = isSlopedOrCathedral && (overlayWidth < 8 || overlayHeight < 3);
  const shouldScaleSlopedOrCathedralNumbers =
    isSlopedOrCathedral && !hideSlopedOrCathedralNumbers && (overlayWidth < 11 || overlayHeight < 4.8);
  const numberScale = shouldScaleSlopedOrCathedralNumbers ? 0.76 : 1;
  const lowLabelFontSize = 0.82 * numberScale;
  const valueLabelFontSize = 0.94 * numberScale;
  const badgeRadius = Math.max(0.42, 0.54 * numberScale);
  const lowBadgeFontSize = Math.max(0.44, lowLabelFontSize * 0.76);
  const valueBadgeFontSize = Math.max(0.48, valueLabelFontSize * 0.74);
  const badgeFill = "rgb(38, 92, 168)";
  const badgeTextFill = "#eaf4ff";
  const lowBadgeRadius = badgeRadius;
  const highBadgeRadius = badgeRadius + 0.02;
  const badgeCornerRadius = 0.16;
  const edgeGap = 0.5;
  const verticalDisplayX = clampValue(
    entity.width - Math.max(1.05, Math.min(2.2, entity.width * 0.2)),
    inset + 0.85,
    entity.width - inset - 0.85,
  );
  const horizontalDisplayY = clampValue(
    entity.height - Math.max(1.0, Math.min(1.8, entity.height * 0.26)),
    inset + 0.8,
    entity.height - inset - 0.8,
  );
  const renderCeilingBadge = (cx: number, cy: number, label: string, fontSize: number, radius: number) => {
    const width = Math.max(1.08, radius * 2.36);
    const height = Math.max(0.84, radius * 1.86);
    return (
      <>
        <rect
          x={cx - width / 2}
          y={cy - height / 2}
          width={width}
          height={height}
          rx={badgeCornerRadius}
          className="ceiling-height-badge"
          fill={badgeFill}
        />
        <text
          x={cx}
          y={cy}
          textAnchor="middle"
          dominantBaseline="middle"
          className="ceiling-number"
          fill={badgeTextFill}
          fontSize={fontSize}
          fontWeight={900}
          style={{ fontSize: `${fontSize}px` }}
        >
          {label}
        </text>
      </>
    );
  };

  if (ceilingType === "standard") {
    const boxWidth = Math.max(3.4, Math.min(entity.width - 1, 5.2));
    const boxHeight = 1.86;
    const compactBoxRightPadding = 0.5;
    const compactCenterX = clampValue(
      entity.width - compactBoxRightPadding - boxWidth / 2,
      boxWidth / 2 + 0.5,
      entity.width - boxWidth / 2 - 0.5,
    );
    const standardCenterX = useCompactStandardLayout ? compactCenterX : xCenter;
    const compactBoxY = clampValue(
      entity.height / 2 - boxHeight / 2,
      0.28,
      Math.max(0.28, entity.height - boxHeight - 0.28),
    );
    const heightValueY = useCompactStandardLayout ? compactBoxY + 1.58 : yCenter + 0.28;
    const heightTitleY = heightValueY - 0.86;
    const boxX = standardCenterX - boxWidth / 2;
    const boxY = heightTitleY - 0.72;
    return (
      <g className="ceiling-overlay" pointerEvents="none">
        <rect
          x={boxX}
          y={boxY}
          width={boxWidth}
          height={boxHeight}
          rx={0.2}
          className="ceiling-height-box"
        />
        <text x={standardCenterX} y={heightTitleY} textAnchor="middle" className="ceiling-caption">
          CEILING
        </text>
        <text x={standardCenterX} y={heightValueY} textAnchor="middle" className="ceiling-label ceiling-number">
          {fmtFeet(standardHeight)}
        </text>
      </g>
    );
  }

  if (isCathedralVertical || isCathedralHorizontal) {
    const centerGap = 1.25;
    const arrowSize = 0.42;
    const leftArrowX = xCenter - centerGap;
    const rightArrowX = xCenter + centerGap;
    const topArrowY = yCenter - centerGap;
    const bottomArrowY = yCenter + centerGap;
    const dividers = capeCod && (
      <g className="cape-cod-dividers">
        {[capeCod.slopeWidthFt, capeCod.spanFt - capeCod.slopeWidthFt].map((position, index) => (
          <line
            key={index}
            x1={capeCod.horizontal ? 0 : position}
            y1={capeCod.horizontal ? position : 0}
            x2={capeCod.horizontal ? entity.width : position}
            y2={capeCod.horizontal ? position : entity.height}
            stroke={LINEAR_MARKER_COLOR}
            strokeWidth={0.16}
            strokeDasharray="0.45 0.3"
          />
        ))}
      </g>
    );

    if (isCathedralHorizontal) {
      const leftLowBadgeX = inset;
      const rightLowBadgeX = entity.width - inset;
      return (
        <g className="ceiling-overlay" pointerEvents="none">
          {dividers}
          <line x1={inset} y1={horizontalDisplayY} x2={leftArrowX - arrowSize} y2={horizontalDisplayY} stroke={LINEAR_MARKER_COLOR} strokeWidth={0.18} />
          <line x1={entity.width - inset} y1={horizontalDisplayY} x2={rightArrowX + arrowSize} y2={horizontalDisplayY} stroke={LINEAR_MARKER_COLOR} strokeWidth={0.18} />

          <polygon
            points={`${leftArrowX - arrowSize},${horizontalDisplayY - arrowSize} ${leftArrowX - arrowSize},${horizontalDisplayY + arrowSize} ${leftArrowX},${horizontalDisplayY}`}
            fill={LINEAR_MARKER_COLOR}
          />
          <polygon
            points={`${rightArrowX + arrowSize},${horizontalDisplayY - arrowSize} ${rightArrowX + arrowSize},${horizontalDisplayY + arrowSize} ${rightArrowX},${horizontalDisplayY}`}
            fill={LINEAR_MARKER_COLOR}
          />

          {!hideSlopedOrCathedralNumbers && (
            <>
              {renderCeilingBadge(leftLowBadgeX, horizontalDisplayY, fmtFeet(lowHeight), lowBadgeFontSize, lowBadgeRadius)}
              {renderCeilingBadge(rightLowBadgeX, horizontalDisplayY, fmtFeet(lowHeight), lowBadgeFontSize, lowBadgeRadius)}
              {renderCeilingBadge(xCenter, horizontalDisplayY, fmtFeet(highHeight), valueBadgeFontSize, highBadgeRadius)}
            </>
          )}
        </g>
      );
    }

    return (
      <g className="ceiling-overlay" pointerEvents="none">
        {dividers}
        <line x1={verticalDisplayX} y1={inset} x2={verticalDisplayX} y2={topArrowY - arrowSize} stroke={LINEAR_MARKER_COLOR} strokeWidth={0.18} />
        <line x1={verticalDisplayX} y1={entity.height - inset} x2={verticalDisplayX} y2={bottomArrowY + arrowSize} stroke={LINEAR_MARKER_COLOR} strokeWidth={0.18} />

        <polygon
          points={`${verticalDisplayX - arrowSize},${topArrowY - arrowSize} ${verticalDisplayX + arrowSize},${topArrowY - arrowSize} ${verticalDisplayX},${topArrowY}`}
          fill={LINEAR_MARKER_COLOR}
        />
        <polygon
          points={`${verticalDisplayX - arrowSize},${bottomArrowY + arrowSize} ${verticalDisplayX + arrowSize},${bottomArrowY + arrowSize} ${verticalDisplayX},${bottomArrowY}`}
          fill={LINEAR_MARKER_COLOR}
        />

        {!hideSlopedOrCathedralNumbers && (
          <>
            {renderCeilingBadge(verticalDisplayX, inset, fmtFeet(lowHeight), lowBadgeFontSize, lowBadgeRadius)}
            {renderCeilingBadge(verticalDisplayX, entity.height - inset, fmtFeet(lowHeight), lowBadgeFontSize, lowBadgeRadius)}
            {renderCeilingBadge(verticalDisplayX, yCenter, fmtFeet(highHeight), valueBadgeFontSize, highBadgeRadius)}
          </>
        )}
      </g>
    );
  }

  if (isSlopedHorizontal) {
    const arrowSize = 0.5;
    const slopedCenterY = horizontalDisplayY;
    const lineStartX = edgeGap + arrowSize;
    const lineEndX = Math.max(lineStartX + 1.2, entity.width - edgeGap - arrowSize);
    const leftArrowTipX = lineStartX - arrowSize;
    const rightArrowTipX = lineEndX + arrowSize;
    const minBadgeX = lineStartX + 0.75;
    const maxBadgeX = lineEndX - 0.75;
    const badgeInsetFromArrowhead = arrowSize + badgeRadius + 0.52;
    const highBadgeX = clampValue(leftArrowTipX + badgeInsetFromArrowhead, minBadgeX, maxBadgeX);
    const lowBadgeX = clampValue(rightArrowTipX - badgeInsetFromArrowhead, minBadgeX, maxBadgeX);
    return (
      <g className="ceiling-overlay" pointerEvents="none">
        <line x1={lineStartX} y1={slopedCenterY} x2={lineEndX} y2={slopedCenterY} stroke={LINEAR_MARKER_COLOR} strokeWidth={0.18} />
        <polygon
          points={`${lineStartX + arrowSize},${slopedCenterY - arrowSize} ${lineStartX + arrowSize},${slopedCenterY + arrowSize} ${lineStartX - arrowSize},${slopedCenterY}`}
          fill={LINEAR_MARKER_COLOR}
        />
        <polygon
          points={`${lineEndX - arrowSize},${slopedCenterY - arrowSize} ${lineEndX - arrowSize},${slopedCenterY + arrowSize} ${lineEndX + arrowSize},${slopedCenterY}`}
          fill={LINEAR_MARKER_COLOR}
        />
        {!hideSlopedOrCathedralNumbers && (
          <>
            {renderCeilingBadge(highBadgeX, slopedCenterY, fmtFeet(highHeight), valueBadgeFontSize, highBadgeRadius)}
            {renderCeilingBadge(lowBadgeX, slopedCenterY, fmtFeet(lowHeight), valueBadgeFontSize, highBadgeRadius)}
          </>
        )}
      </g>
    );
  }

  const arrowSize = 0.5;
  const slopedCenterX = verticalDisplayX;
  const lineTopY = edgeGap;
  const lineBottomY = Math.max(lineTopY + 1.2, entity.height - edgeGap);
  const minBadgeY = lineTopY + 0.35;
  const maxBadgeY = lineBottomY - 0.35;
  const highBadgeY = clampValue(lineTopY + arrowSize + badgeRadius + 0.2, minBadgeY, maxBadgeY);
  const lowBadgeY = clampValue(lineBottomY - arrowSize - badgeRadius - 0.2, minBadgeY, maxBadgeY);
  return (
    <g className="ceiling-overlay" pointerEvents="none">
      <line x1={slopedCenterX} y1={lineBottomY} x2={slopedCenterX} y2={lineTopY} stroke={LINEAR_MARKER_COLOR} strokeWidth={0.18} />
      <polygon points={`${slopedCenterX - arrowSize},${lineTopY + arrowSize} ${slopedCenterX + arrowSize},${lineTopY + arrowSize} ${slopedCenterX},${lineTopY}`} fill={LINEAR_MARKER_COLOR} />
      <polygon points={`${slopedCenterX - arrowSize},${lineBottomY - arrowSize} ${slopedCenterX + arrowSize},${lineBottomY - arrowSize} ${slopedCenterX},${lineBottomY}`} fill={LINEAR_MARKER_COLOR} />
      {!hideSlopedOrCathedralNumbers && (
        <>
          {renderCeilingBadge(slopedCenterX, highBadgeY, fmtFeet(highHeight), valueBadgeFontSize, highBadgeRadius)}
          {renderCeilingBadge(slopedCenterX, lowBadgeY, fmtFeet(lowHeight), valueBadgeFontSize, highBadgeRadius)}
        </>
      )}
    </g>
  );
}

interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface RectWithId extends RectBounds {
  id: string;
}

type RectEdge = "top" | "right" | "bottom" | "left";

interface EdgeSnap {
  rectId: string;
  edge: RectEdge;
  x: number;
  y: number;
  distance: number;
  segmentIndex?: number;
  segmentAngleDeg?: number;
}

type GuideSegment =
  | { orientation: "h"; x1: number; x2: number; y: number; side: "top" | "bottom" }
  | { orientation: "v"; x: number; y1: number; y2: number; side: "left" | "right" };

interface RectangleGuideGroup {
  guides: GuideSegment[];
}

interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface ConnectedEdgeSegment {
  orientation: "h" | "v";
  x1?: number;
  x2?: number;
  y?: number;
  x?: number;
  y1?: number;
  y2?: number;
}

interface EdgeRange {
  start: number;
  end: number;
}

interface ConnectedEdgeRanges {
  top: EdgeRange[];
  right: EdgeRange[];
  bottom: EdgeRange[];
  left: EdgeRange[];
}

interface ConnectedEdgeRenderRanges {
  carveById: Map<string, ConnectedEdgeRanges>;
  dashById: Map<string, ConnectedEdgeRanges>;
}

type ResizeHandle = "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

type PushDirection = "north" | "south" | "east" | "west";

interface ViewportSize {
  width: number;
  height: number;
}

interface RectangleModalState {
  mode: "create" | "edit";
  anchor: Point;
  entityId?: string;
  initialValues: RectangleModalInitialValues;
}

interface TextModalState {
  mode: "create" | "edit";
  anchor: Point;
  entityId?: string;
  initialValues: TextModalInitialValues;
}

interface WindowModalState {
  entityId: string;
  title: string;
  initialWidthFt: number;
  initialHeightFt: number;
  // Windows only; skylights have no glazing or frame fields here.
  initialGlazing?: string;
  initialFrame?: string;
}

interface DoorModalState {
  entityId: string;
  kind: "single" | "double";
  initialWidthFt: number;
  initialHeightFt: number;
  initialMirrored: boolean;
  initialDoorType: string;
  initialGlassCoverage: string;
}

interface SlidingDoorModalState {
  entityId: string;
  initialWidthFt: number;
  initialHeightFt: number;
}

interface UtilityLabelModalState {
  entityId: string;
  utilityType: "condenser" | "heater" | "dhw" | "gas" | "electric" | "other";
  initialText: string;
  initialColor: string;
}

interface SelectionEditSessionState {
  entityId: string;
  floorId: string;
  projectSnapshot: Project;
  historyPastLength: number;
  historyFutureSnapshot: Project[];
}

interface BumpOutModalState {
  initialFlats: BumpOutFlats;
  initialLongEdgeFt: number;
}

type ResizeHintZone =
  | "rect-n"
  | "rect-s"
  | "rect-e"
  | "rect-w"
  | "rect-nw"
  | "rect-ne"
  | "rect-sw"
  | "rect-se"
  | "window-start"
  | "window-end";

interface ResizeHintState {
  entityId: string;
  zone: ResizeHintZone;
}

interface LongPressState {
  timer: ReturnType<typeof setTimeout> | null;
  pointerId: number | null;
  entityId: string | null;
  startScreen: Point;
  fired: boolean;
}

const DEFAULT_RECTANGLE_MODAL_VALUES: RectangleModalInitialValues = {
  label: "",
  widthFt: 12,
  heightFt: 12,
  color: "BLUE",
  unconditioned: false,
  ceilingType: "standard",
  standardHeightFt: 8,
  lowHeightFt: 8,
  highHeightFt: 12,
};

const DEFAULT_TEXT_MODAL_VALUES: TextModalInitialValues = {
  text: "",
  color: "WHITE",
  size: "medium",
};

function getTextColor(color: string): string {
  switch (color.toLowerCase()) {
    case "blue":
      return "#1117ff";
    case "green":
      return "#00ff6a";
    case "red":
      return "#e00000";
    case "yellow":
      return "#ffed00";
    case "white":
    default:
      return "#ffffff";
  }
}

function getTextSize(entity: MapEntity): "small" | "medium" | "large" {
  const size = String(entity.metadata.textSize ?? "medium").toLowerCase();
  if (size === "small" || size === "large") {
    return size;
  }
  return "medium";
}

function getTextScale(size: "small" | "medium" | "large"): number {
  if (size === "small") {
    return 0.82;
  }
  if (size === "large") {
    return 1.28;
  }
  return 1;
}

let textMeasureContext: CanvasRenderingContext2D | null = null;

function getTextMeasureContext(): CanvasRenderingContext2D | null {
  if (textMeasureContext) {
    return textMeasureContext;
  }
  if (typeof document === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  textMeasureContext = canvas.getContext("2d");
  return textMeasureContext;
}

function getTextBounds(label: string, size: "small" | "medium" | "large") {
  const safeLabel = (label || "TEXT").toUpperCase();
  const scale = getTextScale(size);
  const fontSize = 0.95 * scale;
  const letterSpacingPx = fontSize * 0.02;
  const measure = getTextMeasureContext();

  let textWidth = safeLabel.length * fontSize * 0.58;
  let boxLeft = 0;
  let boxRight = textWidth;
  let ascent = fontSize * 0.78;
  let descent = fontSize * 0.24;

  if (measure) {
    measure.font = `900 ${fontSize}px sans-serif`;
    const metrics = measure.measureText(safeLabel);
    textWidth = metrics.width;
    boxLeft = -(metrics.actualBoundingBoxLeft || 0);
    boxRight = metrics.actualBoundingBoxRight || textWidth;
    ascent = metrics.actualBoundingBoxAscent || ascent;
    descent = metrics.actualBoundingBoxDescent || descent;
  }

  textWidth += Math.max(0, safeLabel.length - 1) * letterSpacingPx;
  boxRight += Math.max(0, safeLabel.length - 1) * letterSpacingPx;

  const contentX = Math.min(boxLeft, 0);
  const contentY = -ascent;
  const contentWidth = Math.max(0.35, boxRight - contentX);
  const contentHeight = Math.max(0.35, ascent + descent);
  const pad = Math.max(0.04, fontSize * 0.08);

  return {
    safeLabel,
    contentX,
    contentY,
    contentWidth,
    contentHeight,
    selectionX: contentX - pad,
    selectionY: contentY - pad,
    selectionWidth: contentWidth + pad * 2,
    selectionHeight: contentHeight + pad * 2,
    fontSize,
  };
}

type LinearMarkerOccluder =
  | { type: "rect"; x: number; y: number; width: number; height: number }
  | { type: "polygon"; points: Point[]; bounds: { x: number; y: number; width: number; height: number } };

function isPointInsideLinearMarkerOccluder(point: Point, occluder: LinearMarkerOccluder): boolean {
  if (occluder.type === "rect") {
    return containsPoint(occluder, point.x, point.y);
  }

  const { bounds } = occluder;
  if (
    point.x < bounds.x ||
    point.x > bounds.x + bounds.width ||
    point.y < bounds.y ||
    point.y > bounds.y + bounds.height
  ) {
    return false;
  }

  return pointInPolygonInclusive(point, occluder.points);
}

function isPointOccludedByLinearMarkerOccluders(point: Point, occluders: LinearMarkerOccluder[]): boolean {
  return occluders.some((occluder) => isPointInsideLinearMarkerOccluder(point, occluder));
}

function PerimeterGuides({ guides, occluders }: { guides: GuideSegment[]; occluders: LinearMarkerOccluder[] }) {
  const hOffset = 4.5;
  const vOffset = 4.5;
  const staggerStep = 1.8;
  const minLabelSeparation = 2.4;
  const markerStrokeWidth = 0.21;
  const markerColor = LINEAR_MARKER_COLOR;
  const capSize = 0.46;

  type PositionedGuide = {
    segment: GuideSegment;
    labelX: number;
    labelY: number;
    lineAxis: number;
  };

  const positionedGuides: PositionedGuide[] = [];
  const placedAnchors: Array<{ x: number; y: number }> = [];

  const sortedGuides = [...guides].sort((a, b) => {
    const aLen = a.orientation === "h" ? a.x2 - a.x1 : a.y2 - a.y1;
    const bLen = b.orientation === "h" ? b.x2 - b.x1 : b.y2 - b.y1;
    if (aLen !== bLen) {
      return bLen - aLen;
    }
    if (a.orientation !== b.orientation) {
      return a.orientation === "h" ? -1 : 1;
    }
    return 0;
  });

  for (const segment of sortedGuides) {
    let shiftLevel = 0;
    while (shiftLevel < 7) {
      if (segment.orientation === "h") {
        const midX = (segment.x1 + segment.x2) / 2;
        const outward = segment.side === "top" ? -1 : 1;
        const lineY = segment.y + outward * (hOffset + shiftLevel * staggerStep);
        const labelY = lineY + 0.95;
        const labelX = midX;

        const conflicts = placedAnchors.some((anchor) => {
          const dx = anchor.x - labelX;
          const dy = anchor.y - labelY;
          return Math.hypot(dx, dy) < minLabelSeparation;
        });

        if (!conflicts) {
          const sampleCount = Math.max(2, Math.ceil((segment.x2 - segment.x1) / 1.2));
          let occluded = isPointOccludedByLinearMarkerOccluders({ x: labelX, y: labelY }, occluders);
          if (!occluded) {
            for (let sampleIndex = 0; sampleIndex <= sampleCount; sampleIndex += 1) {
              const t = sampleIndex / sampleCount;
              const sampleX = segment.x1 + (segment.x2 - segment.x1) * t;
              if (isPointOccludedByLinearMarkerOccluders({ x: sampleX, y: lineY }, occluders)) {
                occluded = true;
                break;
              }
            }
          }
          if (!occluded) {
            positionedGuides.push({ segment, labelX, labelY, lineAxis: lineY });
            placedAnchors.push({ x: labelX, y: labelY });
            break;
          }
        }
      } else {
        const midY = (segment.y1 + segment.y2) / 2;
        const outward = segment.side === "left" ? -1 : 1;
        const lineX = segment.x + outward * (vOffset + shiftLevel * staggerStep);
        const labelX = lineX + outward * 0.56;
        const labelY = midY;

        const conflicts = placedAnchors.some((anchor) => {
          const dx = anchor.x - labelX;
          const dy = anchor.y - labelY;
          return Math.hypot(dx, dy) < minLabelSeparation;
        });

        if (!conflicts) {
          const sampleCount = Math.max(2, Math.ceil((segment.y2 - segment.y1) / 1.2));
          let occluded = isPointOccludedByLinearMarkerOccluders({ x: labelX, y: labelY }, occluders);
          if (!occluded) {
            for (let sampleIndex = 0; sampleIndex <= sampleCount; sampleIndex += 1) {
              const t = sampleIndex / sampleCount;
              const sampleY = segment.y1 + (segment.y2 - segment.y1) * t;
              if (isPointOccludedByLinearMarkerOccluders({ x: lineX, y: sampleY }, occluders)) {
                occluded = true;
                break;
              }
            }
          }
          if (!occluded) {
            positionedGuides.push({ segment, labelX, labelY, lineAxis: lineX });
            placedAnchors.push({ x: labelX, y: labelY });
            break;
          }
        }
      }

      shiftLevel += 1;
    }
  }

  return (
    <g className="rect-guides" pointerEvents="none">
      {positionedGuides.map(({ segment, labelX, labelY, lineAxis }, index) => {
        if (segment.orientation === "h") {
          return (
            <g key={`gh-${index}-${segment.y}-${segment.x1}-${segment.x2}`}>
              <line x1={segment.x1} y1={lineAxis} x2={segment.x2} y2={lineAxis} stroke={markerColor} strokeWidth={markerStrokeWidth} />
              <line x1={segment.x1} y1={lineAxis - capSize} x2={segment.x1} y2={lineAxis + capSize} stroke={markerColor} strokeWidth={markerStrokeWidth} />
              <line x1={segment.x2} y1={lineAxis - capSize} x2={segment.x2} y2={lineAxis + capSize} stroke={markerColor} strokeWidth={markerStrokeWidth} />
              <text x={labelX} y={labelY} className="dim-label" textAnchor="middle" dominantBaseline="middle">
                {fmtFeet(segment.x2 - segment.x1)}
              </text>
            </g>
          );
        }

        return (
          <g key={`gv-${index}-${segment.x}-${segment.y1}-${segment.y2}`}>
            <line x1={lineAxis} y1={segment.y1} x2={lineAxis} y2={segment.y2} stroke={markerColor} strokeWidth={markerStrokeWidth} />
            <line x1={lineAxis - capSize} y1={segment.y1} x2={lineAxis + capSize} y2={segment.y1} stroke={markerColor} strokeWidth={markerStrokeWidth} />
            <line x1={lineAxis - capSize} y1={segment.y2} x2={lineAxis + capSize} y2={segment.y2} stroke={markerColor} strokeWidth={markerStrokeWidth} />
            <text
              x={labelX}
              y={labelY}
              className="dim-label"
              textAnchor="middle"
              dominantBaseline="middle"
              transform={`rotate(90 ${labelX} ${labelY})`}
            >
              {fmtFeet(segment.y2 - segment.y1)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function DraftRectangleGuides({ rect }: { rect: RectBounds }) {
  const x1 = rect.x;
  const y1 = rect.y;
  const x2 = rect.x + rect.width;
  const y2 = rect.y + rect.height;
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;
  const hOffset = 2.8;
  const vOffset = 2.8;
  const markerStrokeWidth = 0.21;
  const markerColor = LINEAR_MARKER_COLOR;
  const capSize = 0.42;

  return (
    <g className="rect-guides" pointerEvents="none">
      <line x1={x1} y1={y2 + hOffset} x2={x2} y2={y2 + hOffset} stroke={markerColor} strokeWidth={markerStrokeWidth} />
      <line x1={x1} y1={y2 + hOffset - capSize} x2={x1} y2={y2 + hOffset + capSize} stroke={markerColor} strokeWidth={markerStrokeWidth} />
      <line x1={x2} y1={y2 + hOffset - capSize} x2={x2} y2={y2 + hOffset + capSize} stroke={markerColor} strokeWidth={markerStrokeWidth} />
      <text x={midX} y={y2 + hOffset + 0.8} className="dim-label" textAnchor="middle">
        {fmtFeet(rect.width)}
      </text>

      <line x1={x1 - vOffset} y1={y1} x2={x1 - vOffset} y2={y2} stroke={markerColor} strokeWidth={markerStrokeWidth} />
      <line x1={x1 - vOffset - capSize} y1={y1} x2={x1 - vOffset + capSize} y2={y1} stroke={markerColor} strokeWidth={markerStrokeWidth} />
      <line x1={x1 - vOffset - capSize} y1={y2} x2={x1 - vOffset + capSize} y2={y2} stroke={markerColor} strokeWidth={markerStrokeWidth} />
      <text
        x={x1 - vOffset - 0.56}
        y={midY}
        className="dim-label"
        textAnchor="middle"
        dominantBaseline="middle"
        transform={`rotate(90 ${x1 - vOffset - 0.56} ${midY})`}
      >
        {fmtFeet(rect.height)}
      </text>
    </g>
  );
}

function RectangleDragSizeCue({ rect }: { rect: RectBounds }) {
  const width = Math.max(1, Math.round(Math.abs(rect.width)));
  const height = Math.max(1, Math.round(Math.abs(rect.height)));
  const centerX = rect.x + width / 2;
  const centerY = rect.y + height / 2;
  const minSide = Math.max(1, Math.min(width, height));
  const fontSize = clampValue(minSide * 0.42, 0.95, 5.4);

  return (
    <g pointerEvents="none" className="rect-drag-size-cue">
      <text
        x={centerX}
        y={centerY}
        textAnchor="middle"
        dominantBaseline="middle"
        fill={LINEAR_MARKER_COLOR}
        fontSize={fontSize}
        fontWeight={900}
        style={{ fontSize: `${fontSize}px` }}
      >
        {`${fmtFeet(width)} x ${fmtFeet(height)}`}
      </text>
    </g>
  );
}

function CapeCodDividerSizeCue({ entity }: { entity: MapEntity }) {
  const geometry = getCapeCodGeometry(entity);
  const boundaries = [0, geometry.slopeWidthFt, geometry.spanFt - geometry.slopeWidthFt, geometry.spanFt];
  const sectionNames = geometry.horizontal
    ? ["Top outer section", "Center section", "Bottom outer section"]
    : ["Left outer section", "Center section", "Right outer section"];

  return (
    <g
      pointerEvents="none"
      className="rect-drag-size-cue cape-cod-divider-size-cue"
      transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}
    >
      {sectionNames.map((name, index) => {
        const span = boundaries[index + 1] - boundaries[index];
        const center = (boundaries[index] + boundaries[index + 1]) / 2;
        const value = Number(span.toFixed(2));
        const label = `${value}'`;
        const width = geometry.horizontal ? entity.width : span;
        const height = geometry.horizontal ? span : entity.height;
        const fontSize = Math.max(0.46, Math.min(
          clampValue(Math.min(width, height) * 0.42, 0.95, 5.4),
          Math.max(0.4, width - 0.4) / (label.length * 0.62),
        ));
        return (
          <text
            key={name}
            x={geometry.horizontal ? entity.width / 2 : center}
            y={geometry.horizontal ? center : entity.height / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            fill={LINEAR_MARKER_COLOR}
            fontSize={fontSize}
            fontWeight={900}
            style={{ fontSize: `${fontSize}px` }}
            aria-label={`${name}: ${value} feet`}
          >
            {label}
          </text>
        );
      })}
    </g>
  );
}

function normalizeRectToGrid(rect: RectBounds): RectBounds {
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  return { x, y, width, height };
}

function mergePerimeterGuides(guides: GuideSegment[]): GuideSegment[] {
  const merged: GuideSegment[] = [];

  const horizontalBuckets = new Map<string, Array<{ start: number; end: number }>>();
  const verticalBuckets = new Map<string, Array<{ start: number; end: number }>>();

  for (const guide of guides) {
    if (guide.orientation === "h") {
      const key = `h:${guide.y}:${guide.side}`;
      const bucket = horizontalBuckets.get(key) ?? [];
      bucket.push({ start: guide.x1, end: guide.x2 });
      horizontalBuckets.set(key, bucket);
    } else {
      const key = `v:${guide.x}:${guide.side}`;
      const bucket = verticalBuckets.get(key) ?? [];
      bucket.push({ start: guide.y1, end: guide.y2 });
      verticalBuckets.set(key, bucket);
    }
  }

  for (const [key, ranges] of horizontalBuckets) {
    ranges.sort((a, b) => a.start - b.start || a.end - b.end);
    let current = { ...ranges[0] };
    for (let i = 1; i < ranges.length; i += 1) {
      const next = ranges[i];
      if (next.start <= current.end) {
        current.end = Math.max(current.end, next.end);
      } else {
        const [, yRaw, sideRaw] = key.split(":");
        merged.push({
          orientation: "h",
          y: Number(yRaw),
          side: sideRaw as "top" | "bottom",
          x1: current.start,
          x2: current.end,
        });
        current = { ...next };
      }
    }

    const [, yRaw, sideRaw] = key.split(":");
    merged.push({
      orientation: "h",
      y: Number(yRaw),
      side: sideRaw as "top" | "bottom",
      x1: current.start,
      x2: current.end,
    });
  }

  for (const [key, ranges] of verticalBuckets) {
    ranges.sort((a, b) => a.start - b.start || a.end - b.end);
    let current = { ...ranges[0] };
    for (let i = 1; i < ranges.length; i += 1) {
      const next = ranges[i];
      if (next.start <= current.end) {
        current.end = Math.max(current.end, next.end);
      } else {
        const [, xRaw, sideRaw] = key.split(":");
        merged.push({
          orientation: "v",
          x: Number(xRaw),
          side: sideRaw as "left" | "right",
          y1: current.start,
          y2: current.end,
        });
        current = { ...next };
      }
    }

    const [, xRaw, sideRaw] = key.split(":");
    merged.push({
      orientation: "v",
      x: Number(xRaw),
      side: sideRaw as "left" | "right",
      y1: current.start,
      y2: current.end,
    });
  }

  return merged;
}

function buildMergedPerimeterGuides(component: RectWithId[]): GuideSegment[] {
  const cellSet = new Set<string>();
  for (const rect of component) {
    const startX = Math.round(rect.x);
    const startY = Math.round(rect.y);
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));

    for (let x = startX; x < startX + width; x += 1) {
      for (let y = startY; y < startY + height; y += 1) {
        cellSet.add(`${x},${y}`);
      }
    }
  }

  const edgeCount = new Map<string, number>();
  for (const key of cellSet) {
    const [xRaw, yRaw] = key.split(",");
    const x = Number(xRaw);
    const y = Number(yRaw);

    const edges = [
      `h:${x}:${y}`,
      `h:${x}:${y + 1}`,
      `v:${x}:${y}`,
      `v:${x + 1}:${y}`,
    ];
    for (const edgeKey of edges) {
      edgeCount.set(edgeKey, (edgeCount.get(edgeKey) ?? 0) + 1);
    }
  }

  const exteriorHorizontal = new Map<number, number[]>();
  const exteriorVertical = new Map<number, number[]>();

  for (const [edgeKey, count] of edgeCount) {
    if (count !== 1) {
      continue;
    }
    const [orientation, aRaw, bRaw] = edgeKey.split(":");
    const a = Number(aRaw);
    const b = Number(bRaw);
    if (orientation === "h") {
      const list = exteriorHorizontal.get(b) ?? [];
      list.push(a);
      exteriorHorizontal.set(b, list);
    } else {
      const list = exteriorVertical.get(a) ?? [];
      list.push(b);
      exteriorVertical.set(a, list);
    }
  }

  const guides: GuideSegment[] = [];

  for (const [y, xs] of exteriorHorizontal) {
    xs.sort((a, b) => a - b);
    let runStart = xs[0];
    let previous = xs[0];
    for (let i = 1; i < xs.length; i += 1) {
      const current = xs[i];
      if (current === previous + 1) {
        previous = current;
        continue;
      }

      const sampleX = runStart;
      const hasAbove = cellSet.has(`${sampleX},${y - 1}`);
      const hasBelow = cellSet.has(`${sampleX},${y}`);
      if (hasBelow !== hasAbove) {
        guides.push({
          orientation: "h",
          x1: runStart,
          x2: previous + 1,
          y,
          side: hasBelow ? "top" : "bottom",
        });
      }

      runStart = current;
      previous = current;
    }

    const sampleX = runStart;
    const hasAbove = cellSet.has(`${sampleX},${y - 1}`);
    const hasBelow = cellSet.has(`${sampleX},${y}`);
    if (hasBelow !== hasAbove) {
      guides.push({
        orientation: "h",
        x1: runStart,
        x2: previous + 1,
        y,
        side: hasBelow ? "top" : "bottom",
      });
    }
  }

  for (const [x, ys] of exteriorVertical) {
    ys.sort((a, b) => a - b);
    let runStart = ys[0];
    let previous = ys[0];
    for (let i = 1; i < ys.length; i += 1) {
      const current = ys[i];
      if (current === previous + 1) {
        previous = current;
        continue;
      }

      const sampleY = runStart;
      const hasLeft = cellSet.has(`${x - 1},${sampleY}`);
      const hasRight = cellSet.has(`${x},${sampleY}`);
      if (hasLeft !== hasRight) {
        guides.push({
          orientation: "v",
          x,
          y1: runStart,
          y2: previous + 1,
          side: hasRight ? "left" : "right",
        });
      }

      runStart = current;
      previous = current;
    }

    const sampleY = runStart;
    const hasLeft = cellSet.has(`${x - 1},${sampleY}`);
    const hasRight = cellSet.has(`${x},${sampleY}`);
    if (hasLeft !== hasRight) {
      guides.push({
        orientation: "v",
        x,
        y1: runStart,
        y2: previous + 1,
        side: hasRight ? "left" : "right",
      });
    }
  }

  const outwardGuides = guides.filter((guide) => {
    if (guide.orientation === "h") {
      const sampleX = (guide.x1 + guide.x2) / 2;
      const sampleY = guide.side === "top" ? guide.y - 0.25 : guide.y + 0.25;
      const cellX = Math.floor(sampleX);
      const cellY = Math.floor(sampleY);
      return !cellSet.has(`${cellX},${cellY}`);
    }

    const sampleX = guide.side === "left" ? guide.x - 0.25 : guide.x + 0.25;
    const sampleY = (guide.y1 + guide.y2) / 2;
    const cellX = Math.floor(sampleX);
    const cellY = Math.floor(sampleY);
    return !cellSet.has(`${cellX},${cellY}`);
  });

  return mergePerimeterGuides(outwardGuides);
}

function buildRectangleGuideGroups(rectangles: RectWithId[]): RectangleGuideGroup[] {
  if (rectangles.length === 0) {
    return [];
  }

  const normalized = rectangles.map((rect) => ({
    ...rect,
    ...normalizeRectToGrid(rect),
  }));

  return [{ guides: buildMergedPerimeterGuides(normalized) }];
}

function rectBoundsFromEntity(entity: MapEntity): RectBounds {
  const x1 = Math.min(entity.x, entity.x + entity.width);
  const y1 = Math.min(entity.y, entity.y + entity.height);
  return {
    x: x1,
    y: y1,
    width: Math.abs(entity.width),
    height: Math.abs(entity.height),
  };
}

function rangesOverlapStrict(startA: number, endA: number, startB: number, endB: number): boolean {
  return Math.min(endA, endB) > Math.max(startA, startB);
}

function areRectanglesEdgeConnected(a: RectBounds, b: RectBounds): boolean {
  const aRight = a.x + a.width;
  const aBottom = a.y + a.height;
  const bRight = b.x + b.width;
  const bBottom = b.y + b.height;

  const verticalTouch =
    (nearlyEqualEdge(aRight, b.x) || nearlyEqualEdge(bRight, a.x)) &&
    rangesOverlapStrict(a.y, aBottom, b.y, bBottom);
  if (verticalTouch) {
    return true;
  }

  const horizontalTouch =
    (nearlyEqualEdge(aBottom, b.y) || nearlyEqualEdge(bBottom, a.y)) &&
    rangesOverlapStrict(a.x, aRight, b.x, bRight);
  return horizontalTouch;
}

function isRectangleConnectedToAny(
  rect: RectBounds,
  rectangles: MapEntity[],
  excludeRectId?: string,
): boolean {
  for (const rectangle of rectangles) {
    if (rectangle.type !== "rectangle" || rectangle.id === excludeRectId) {
      continue;
    }
    if (areRectanglesEdgeConnected(rect, rectBoundsFromEntity(rectangle))) {
      return true;
    }
  }
  return false;
}

function snapRectTranslationToNearbyEdges(
  rect: RectBounds,
  rectangles: MapEntity[],
  threshold: number,
  excludeRectId?: string,
): RectBounds {
  const xCandidates: number[] = [];
  const yCandidates: number[] = [];

  for (const rectangle of rectangles) {
    if (rectangle.id === excludeRectId || rectangle.type !== "rectangle") {
      continue;
    }
    const other = rectBoundsFromEntity(rectangle);
    xCandidates.push(other.x, other.x + other.width);
    yCandidates.push(other.y, other.y + other.height);
  }

  let bestDx = 0;
  let bestDxDistance = Number.POSITIVE_INFINITY;
  for (const ownX of [rect.x, rect.x + rect.width]) {
    for (const targetX of xCandidates) {
      const dx = targetX - ownX;
      const distance = Math.abs(dx);
      if (distance <= threshold && distance < bestDxDistance) {
        bestDx = dx;
        bestDxDistance = distance;
      }
    }
  }

  let bestDy = 0;
  let bestDyDistance = Number.POSITIVE_INFINITY;
  for (const ownY of [rect.y, rect.y + rect.height]) {
    for (const targetY of yCandidates) {
      const dy = targetY - ownY;
      const distance = Math.abs(dy);
      if (distance <= threshold && distance < bestDyDistance) {
        bestDy = dy;
        bestDyDistance = distance;
      }
    }
  }

  return {
    x: rect.x + bestDx,
    y: rect.y + bestDy,
    width: rect.width,
    height: rect.height,
  };
}

function snapRectResizeToNearbyEdges(
  rect: RectBounds,
  handle: ResizeHandle,
  rectangles: MapEntity[],
  threshold: number,
  excludeRectId?: string,
): RectBounds {
  const xCandidates: number[] = [];
  const yCandidates: number[] = [];

  for (const rectangle of rectangles) {
    if (rectangle.id === excludeRectId || rectangle.type !== "rectangle") {
      continue;
    }
    const other = rectBoundsFromEntity(rectangle);
    xCandidates.push(other.x, other.x + other.width);
    yCandidates.push(other.y, other.y + other.height);
  }

  const bestSnap = (value: number, candidates: number[]): number => {
    let bestValue = value;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const candidate of candidates) {
      const distance = Math.abs(candidate - value);
      if (distance <= threshold && distance < bestDistance) {
        bestDistance = distance;
        bestValue = candidate;
      }
    }
    return bestValue;
  };

  let x1 = rect.x;
  let y1 = rect.y;
  let x2 = rect.x + rect.width;
  let y2 = rect.y + rect.height;

  const moveWest = handle === "w" || handle === "nw" || handle === "sw";
  const moveEast = handle === "e" || handle === "ne" || handle === "se";
  const moveNorth = handle === "n" || handle === "nw" || handle === "ne";
  const moveSouth = handle === "s" || handle === "sw" || handle === "se";

  if (moveWest && !moveEast) {
    x1 = bestSnap(x1, xCandidates);
  }
  if (moveEast && !moveWest) {
    x2 = bestSnap(x2, xCandidates);
  }
  if (moveNorth && !moveSouth) {
    y1 = bestSnap(y1, yCandidates);
  }
  if (moveSouth && !moveNorth) {
    y2 = bestSnap(y2, yCandidates);
  }

  if (x2 < x1 + 1) {
    if (moveWest && !moveEast) {
      x1 = x2 - 1;
    } else {
      x2 = x1 + 1;
    }
  }
  if (y2 < y1 + 1) {
    if (moveNorth && !moveSouth) {
      y1 = y2 - 1;
    } else {
      y2 = y1 + 1;
    }
  }

  return {
    x: x1,
    y: y1,
    width: Math.max(1, x2 - x1),
    height: Math.max(1, y2 - y1),
  };
}

function quantizeEdgeCoord(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function nearlyEqualEdge(a: number, b: number): boolean {
  return Math.abs(a - b) <= EDGE_MATCH_EPSILON;
}

function rectBoundsForConnectedEdgeMath(entity: MapEntity): RectBounds {
  const rect = rectBoundsFromEntity(entity);
  return {
    x: quantizeEdgeCoord(rect.x),
    y: quantizeEdgeCoord(rect.y),
    width: quantizeEdgeCoord(rect.width),
    height: quantizeEdgeCoord(rect.height),
  };
}

function isUnconditionedRectangle(entity: MapEntity): boolean {
  return entity.type === "rectangle" && Boolean(entity.metadata.unconditioned);
}

function isAtticStorageSpaceRectangle(entity: MapEntity, isActiveFloorAttic: boolean): boolean {
  return (
    isActiveFloorAttic &&
    entity.type === "rectangle" &&
    !isBumpOutRectangle(entity) &&
    String(entity.label ?? "").trim().toUpperCase() === "STORAGE SPACE"
  );
}

function containsPoint(rect: RectBounds, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function getCellsOutsideDuplicateConditionedBaseline(
  rect: RectBounds,
  baseline: Array<{ x: number; y: number; width: number; height: number }>,
): RectBounds[] {
  const minX = Math.floor(rect.x);
  const minY = Math.floor(rect.y);
  const maxX = Math.ceil(rect.x + rect.width);
  const maxY = Math.ceil(rect.y + rect.height);
  const cells: RectBounds[] = [];

  for (let y = minY; y < maxY; y += 1) {
    for (let x = minX; x < maxX; x += 1) {
      const centerX = x + 0.5;
      const centerY = y + 0.5;
      if (!containsPoint(rect, centerX, centerY)) {
        continue;
      }

      const coveredByBaseline = baseline.some((baselineRect) => containsPoint(baselineRect, centerX, centerY));
      if (!coveredByBaseline) {
        cells.push({ x, y, width: 1, height: 1 });
      }
    }
  }

  return cells;
}

function getCellsInsideDuplicateConditionedBaseline(
  rect: RectBounds,
  baseline: Array<{ x: number; y: number; width: number; height: number }>,
): RectBounds[] {
  const minX = Math.floor(rect.x);
  const minY = Math.floor(rect.y);
  const maxX = Math.ceil(rect.x + rect.width);
  const maxY = Math.ceil(rect.y + rect.height);
  const cells: RectBounds[] = [];

  for (let y = minY; y < maxY; y += 1) {
    for (let x = minX; x < maxX; x += 1) {
      const centerX = x + 0.5;
      const centerY = y + 0.5;
      if (!containsPoint(rect, centerX, centerY)) {
        continue;
      }

      const coveredByBaseline = baseline.some((baselineRect) => containsPoint(baselineRect, centerX, centerY));
      if (coveredByBaseline) {
        cells.push({ x, y, width: 1, height: 1 });
      }
    }
  }

  return cells;
}

function getBumpOutCellsByBaselineMode(
  entity: MapEntity,
  baseline: Array<{ x: number; y: number; width: number; height: number }>,
  mode: DuplicateConditionedBaselineMode,
): RectBounds[] {
  const worldPoints = getBumpOutWorldPoints(entity);
  if (worldPoints.length < 3) {
    return [];
  }

  const cellIntersectsPolygon = (cellX: number, cellY: number, polygon: Point[]): boolean => {
    const cell = { x: cellX, y: cellY, width: 1, height: 1 };
    const corners: Point[] = [
      { x: cellX, y: cellY },
      { x: cellX + 1, y: cellY },
      { x: cellX + 1, y: cellY + 1 },
      { x: cellX, y: cellY + 1 },
    ];

    if (corners.some((corner) => pointInPolygonInclusive(corner, polygon))) {
      return true;
    }

    if (polygon.some((point) => containsPoint(cell, point.x, point.y))) {
      return true;
    }

    const cellEdges: Array<[Point, Point]> = [
      [corners[0], corners[1]],
      [corners[1], corners[2]],
      [corners[2], corners[3]],
      [corners[3], corners[0]],
    ];

    for (let index = 0; index < polygon.length; index += 1) {
      const start = polygon[index];
      const end = polygon[(index + 1) % polygon.length];
      for (const [edgeStart, edgeEnd] of cellEdges) {
        if (segmentsIntersectInclusive(start, end, edgeStart, edgeEnd)) {
          return true;
        }
      }
    }

    return false;
  };

  const minX = Math.floor(Math.min(...worldPoints.map((point) => point.x)));
  const minY = Math.floor(Math.min(...worldPoints.map((point) => point.y)));
  const maxX = Math.ceil(Math.max(...worldPoints.map((point) => point.x)));
  const maxY = Math.ceil(Math.max(...worldPoints.map((point) => point.y)));
  const cells: RectBounds[] = [];

  for (let y = minY; y < maxY; y += 1) {
    for (let x = minX; x < maxX; x += 1) {
      if (!cellIntersectsPolygon(x, y, worldPoints)) {
        continue;
      }

      const centerX = x + 0.5;
      const centerY = y + 0.5;

      const coveredByBaseline = baseline.some((baselineRect) => containsPoint(baselineRect, centerX, centerY));
      if ((mode === "outside-baseline" && !coveredByBaseline) || (mode === "inside-baseline" && coveredByBaseline)) {
        cells.push({ x, y, width: 1, height: 1 });
      }
    }
  }

  return cells;
}

type DuplicateConditionedBaselineMode = "outside-baseline" | "inside-baseline";

interface DuplicateConditionedBaselineState {
  baseline: Array<{ x: number; y: number; width: number; height: number }>;
  mode: DuplicateConditionedBaselineMode;
  unconditionedLabelBaseline: Array<{ x: number; y: number; width: number; height: number }>;
}

interface OverflowOutlineSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface OverflowOutlinePoint {
  x: number;
  y: number;
}

interface DuplicateOverflowRegion {
  cells: RectBounds[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  outline: OverflowOutlineSegment[];
}

type OverflowRegionLabel = "OVER UNCONDITIONED SPACE" | "OVERHANG";

function getOverflowRegionFillColor(label: OverflowRegionLabel): string {
  return label === "OVERHANG" ? "rgba(232, 142, 53, 0.48)" : "rgba(242, 202, 69, 0.5)";
}

interface LabeledDuplicateOverflowRegion {
  label: OverflowRegionLabel;
  region: DuplicateOverflowRegion;
}

function buildOverflowOutlineLoops(outline: OverflowOutlineSegment[]): OverflowOutlinePoint[][] {
  if (outline.length === 0) {
    return [];
  }

  const keyFor = (x: number, y: number) => `${x},${y}`;
  const parsePoint = (key: string): OverflowOutlinePoint => {
    const [x, y] = key.split(",").map(Number);
    return { x, y };
  };
  const edgeKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  const adjacency = new Map<string, Set<string>>();
  const unusedEdges = new Set<string>();

  for (const segment of outline) {
    const a = keyFor(segment.x1, segment.y1);
    const b = keyFor(segment.x2, segment.y2);
    if (!adjacency.has(a)) {
      adjacency.set(a, new Set());
    }
    if (!adjacency.has(b)) {
      adjacency.set(b, new Set());
    }
    adjacency.get(a)?.add(b);
    adjacency.get(b)?.add(a);
    unusedEdges.add(edgeKey(a, b));
  }

  const loops: OverflowOutlinePoint[][] = [];

  while (unusedEdges.size > 0) {
    const firstEdge = unusedEdges.values().next().value as string;
    const [startKey, nextKey] = firstEdge.split("|");
    unusedEdges.delete(firstEdge);

    const loopKeys = [startKey, nextKey];
    let previousKey = startKey;
    let currentKey = nextKey;

    while (currentKey !== startKey) {
      const neighbors = [...(adjacency.get(currentKey) ?? [])];
      const candidate = neighbors.find((neighbor) => {
        if (neighbor === previousKey) {
          return false;
        }
        return unusedEdges.has(edgeKey(currentKey, neighbor));
      });

      if (!candidate) {
        break;
      }

      unusedEdges.delete(edgeKey(currentKey, candidate));
      loopKeys.push(candidate);
      previousKey = currentKey;
      currentKey = candidate;
    }

    const points = loopKeys.map(parsePoint);
    loops.push(points);
  }

  return loops;
}

function buildDuplicateOverflowRegions(cells: RectBounds[]): DuplicateOverflowRegion[] {
  if (cells.length === 0) {
    return [];
  }

  const keyFor = (x: number, y: number) => `${x},${y}`;
  const byKey = new Map(cells.map((cell) => [keyFor(cell.x, cell.y), cell]));
  const visited = new Set<string>();
  const regions: DuplicateOverflowRegion[] = [];

  for (const cell of cells) {
    const startKey = keyFor(cell.x, cell.y);
    if (visited.has(startKey)) {
      continue;
    }

    const queue: RectBounds[] = [cell];
    const component: RectBounds[] = [];
    visited.add(startKey);

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) {
        continue;
      }
      component.push(current);

      const neighbors = [
        { x: current.x + 1, y: current.y },
        { x: current.x - 1, y: current.y },
        { x: current.x, y: current.y + 1 },
        { x: current.x, y: current.y - 1 },
      ];

      for (const neighbor of neighbors) {
        const key = keyFor(neighbor.x, neighbor.y);
        if (visited.has(key)) {
          continue;
        }
        const next = byKey.get(key);
        if (!next) {
          continue;
        }
        visited.add(key);
        queue.push(next);
      }
    }

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const part of component) {
      minX = Math.min(minX, part.x);
      minY = Math.min(minY, part.y);
      maxX = Math.max(maxX, part.x + part.width);
      maxY = Math.max(maxY, part.y + part.height);
    }

    const componentSet = new Set(component.map((part) => keyFor(part.x, part.y)));
    const outline: OverflowOutlineSegment[] = [];
    for (const part of component) {
      const x = part.x;
      const y = part.y;

      if (!componentSet.has(keyFor(x, y - 1))) {
        outline.push({ x1: x, y1: y, x2: x + 1, y2: y });
      }
      if (!componentSet.has(keyFor(x + 1, y))) {
        outline.push({ x1: x + 1, y1: y, x2: x + 1, y2: y + 1 });
      }
      if (!componentSet.has(keyFor(x, y + 1))) {
        outline.push({ x1: x, y1: y + 1, x2: x + 1, y2: y + 1 });
      }
      if (!componentSet.has(keyFor(x - 1, y))) {
        outline.push({ x1: x, y1: y, x2: x, y2: y + 1 });
      }
    }

    regions.push({
      cells: component,
      minX,
      minY,
      maxX,
      maxY,
      outline,
    });
  }

  return regions;
}

function buildLabeledDuplicateOverflowRegions(
  cells: RectBounds[],
  unconditionedLabelBaseline: Array<{ x: number; y: number; width: number; height: number }>,
): LabeledDuplicateOverflowRegion[] {
  if (cells.length === 0) {
    return [];
  }

  const overUnconditionedCells: RectBounds[] = [];
  const overhangCells: RectBounds[] = [];

  for (const cell of cells) {
    const centerX = cell.x + cell.width / 2;
    const centerY = cell.y + cell.height / 2;
    const overMarkedUnconditioned = unconditionedLabelBaseline.some((baselineRect) =>
      containsPoint(baselineRect, centerX, centerY),
    );

    if (overMarkedUnconditioned) {
      overUnconditionedCells.push(cell);
    } else {
      overhangCells.push(cell);
    }
  }

  const labeled: LabeledDuplicateOverflowRegion[] = [];
  for (const region of buildDuplicateOverflowRegions(overUnconditionedCells)) {
    labeled.push({ label: "OVER UNCONDITIONED SPACE", region });
  }
  for (const region of buildDuplicateOverflowRegions(overhangCells)) {
    labeled.push({ label: "OVERHANG", region });
  }

  return labeled;
}

function getRectangleCeilingSignature(entity: MapEntity): string {
  const ceilingType = String(entity.metadata.ceilingType ?? "standard");
  const standardHeight = Number(entity.metadata.standardHeightFt ?? 8);
  const lowHeight = Number(entity.metadata.lowHeightFt ?? 8);
  const highHeight = Number(entity.metadata.highHeightFt ?? 12);
  return `${ceilingType}|${standardHeight}|${lowHeight}|${highHeight}`;
}

function getSharedEdgeSegmentsBetweenRects(a: RectBounds, b: RectBounds): ConnectedEdgeSegment[] {
  const segments: ConnectedEdgeSegment[] = [];
  const aRight = quantizeEdgeCoord(a.x + a.width);
  const bRight = quantizeEdgeCoord(b.x + b.width);
  const aBottom = quantizeEdgeCoord(a.y + a.height);
  const bBottom = quantizeEdgeCoord(b.y + b.height);

  if (nearlyEqualEdge(aRight, b.x) || nearlyEqualEdge(bRight, a.x)) {
    const y1 = Math.max(a.y, b.y);
    const y2 = Math.min(aBottom, bBottom);
    if (y2 - y1 > EDGE_MATCH_EPSILON) {
      const x = nearlyEqualEdge(aRight, b.x) ? quantizeEdgeCoord((aRight + b.x) / 2) : quantizeEdgeCoord((bRight + a.x) / 2);
      segments.push({ orientation: "v", x, y1, y2 });
    }
  }

  if (nearlyEqualEdge(aBottom, b.y) || nearlyEqualEdge(bBottom, a.y)) {
    const x1 = Math.max(a.x, b.x);
    const x2 = Math.min(aRight, bRight);
    if (x2 - x1 > EDGE_MATCH_EPSILON) {
      const y = nearlyEqualEdge(aBottom, b.y) ? quantizeEdgeCoord((aBottom + b.y) / 2) : quantizeEdgeCoord((bBottom + a.y) / 2);
      segments.push({ orientation: "h", x1, x2, y });
    }
  }

  return segments;
}

function mergeEdgeRanges(ranges: EdgeRange[]): EdgeRange[] {
  if (ranges.length === 0) {
    return [];
  }

  const sorted = [...ranges]
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (sorted.length === 0) {
    return [];
  }

  const merged: EdgeRange[] = [{ ...sorted[0] }];
  for (let index = 1; index < sorted.length; index += 1) {
    const current = sorted[index];
    const previous = merged[merged.length - 1];
    if (current.start <= previous.end) {
      previous.end = Math.max(previous.end, current.end);
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
}

function getAlignedDashOffset(start: number): number {
  const dashCycle = 0.8; // Matches strokeDasharray="0.5 0.3"
  const normalizedStart = ((start % dashCycle) + dashCycle) % dashCycle;
  return -normalizedStart;
}

function buildConditionedConnectedEdgeRanges(rectangles: MapEntity[]): ConnectedEdgeRenderRanges {
  const conditioned = rectangles.filter((entity) => !isUnconditionedRectangle(entity));
  const boundsById = new Map(conditioned.map((entity) => [entity.id, rectBoundsForConnectedEdgeMath(entity)]));
  const carveById = new Map<string, ConnectedEdgeRanges>(
    conditioned.map((entity) => [
      entity.id,
      { top: [], right: [], bottom: [], left: [] },
    ]),
  );
  const dashById = new Map<string, ConnectedEdgeRanges>(
    conditioned.map((entity) => [
      entity.id,
      { top: [], right: [], bottom: [], left: [] },
    ]),
  );

  const addSegmentToRanges = (rect: RectBounds, ranges: ConnectedEdgeRanges, segment: ConnectedEdgeSegment) => {
    if (segment.orientation === "h") {
      const y = segment.y as number;
      const start = segment.x1 as number;
      const end = segment.x2 as number;
      if (nearlyEqualEdge(y, rect.y)) {
        ranges.top.push({ start, end });
      }
      if (nearlyEqualEdge(y, rect.y + rect.height)) {
        ranges.bottom.push({ start, end });
      }
      return;
    }

    const x = segment.x as number;
    const start = segment.y1 as number;
    const end = segment.y2 as number;
    if (nearlyEqualEdge(x, rect.x)) {
      ranges.left.push({ start, end });
    }
    if (nearlyEqualEdge(x, rect.x + rect.width)) {
      ranges.right.push({ start, end });
    }
  };

  for (let i = 0; i < conditioned.length; i += 1) {
    const a = conditioned[i];
    const aRect = boundsById.get(a.id);
    if (!aRect) {
      continue;
    }
    for (let j = i + 1; j < conditioned.length; j += 1) {
      const b = conditioned[j];
      const bRect = boundsById.get(b.id);
      if (!bRect) {
        continue;
      }

      const shared = getSharedEdgeSegmentsBetweenRects(aRect, bRect);
      if (shared.length === 0) {
        continue;
      }

      const aCarveRanges = carveById.get(a.id);
      const bCarveRanges = carveById.get(b.id);
      const aDashRanges = dashById.get(a.id);
      const bDashRanges = dashById.get(b.id);
      if (!aCarveRanges || !bCarveRanges || !aDashRanges || !bDashRanges) {
        continue;
      }

      const ownerIsA = a.id < b.id;
      const ownerRect = ownerIsA ? aRect : bRect;
      const ownerDashRanges = ownerIsA ? aDashRanges : bDashRanges;

      for (const segment of shared) {
        addSegmentToRanges(aRect, aCarveRanges, segment);
        addSegmentToRanges(bRect, bCarveRanges, segment);
        addSegmentToRanges(ownerRect, ownerDashRanges, segment);
      }
    }
  }

  for (const [id, ranges] of carveById) {
    carveById.set(id, {
      top: mergeEdgeRanges(ranges.top),
      right: mergeEdgeRanges(ranges.right),
      bottom: mergeEdgeRanges(ranges.bottom),
      left: mergeEdgeRanges(ranges.left),
    });
  }

  for (const [id, ranges] of dashById) {
    dashById.set(id, {
      top: mergeEdgeRanges(ranges.top),
      right: mergeEdgeRanges(ranges.right),
      bottom: mergeEdgeRanges(ranges.bottom),
      left: mergeEdgeRanges(ranges.left),
    });
  }

  return { carveById, dashById };
}

function buildSharedCeilingOverlayPlacement(rectangles: MapEntity[]): {
  visibleIds: Set<string>;
  anchorById: Map<string, Point>;
} {
  const visibleIds = new Set<string>();
  const anchorById = new Map<string, Point>();

  const conditioned = rectangles.filter((entity) => !isUnconditionedRectangle(entity));
  const adjacency = new Map<string, Set<string>>();

  for (const entity of conditioned) {
    adjacency.set(entity.id, new Set());
  }

  for (let i = 0; i < conditioned.length; i += 1) {
    const aEntity = conditioned[i];
    const aRect = rectBoundsFromEntity(aEntity);
    for (let j = i + 1; j < conditioned.length; j += 1) {
      const bEntity = conditioned[j];
      if (isCapeCodCeiling(aEntity.metadata.ceilingType) || isCapeCodCeiling(bEntity.metadata.ceilingType)) {
        continue;
      }
      if (getRectangleCeilingSignature(aEntity) !== getRectangleCeilingSignature(bEntity)) {
        continue;
      }
      const bRect = rectBoundsFromEntity(bEntity);
      const shared = getSharedEdgeSegmentsBetweenRects(aRect, bRect);
      if (shared.length === 0) {
        continue;
      }
      adjacency.get(aEntity.id)?.add(bEntity.id);
      adjacency.get(bEntity.id)?.add(aEntity.id);
    }
  }

  const visited = new Set<string>();
  for (const entity of conditioned) {
    if (visited.has(entity.id)) {
      continue;
    }
    const queue = [entity.id];
    const component: string[] = [];
    visited.add(entity.id);

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) {
        continue;
      }
      component.push(current);
      for (const neighbor of adjacency.get(current) ?? []) {
        if (visited.has(neighbor)) {
          continue;
        }
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }

    if (component.length === 0) {
      continue;
    }

    const componentEntities = component
      .map((id) => conditioned.find((entity) => entity.id === id))
      .filter((entity): entity is MapEntity => Boolean(entity));

    if (componentEntities.length === 0) {
      continue;
    }

    const host = componentEntities.reduce((best, current) => {
      const bestArea = Math.abs(best.width) * Math.abs(best.height);
      const currentArea = Math.abs(current.width) * Math.abs(current.height);
      return currentArea > bestArea ? current : best;
    }, componentEntities[0]);

    visibleIds.add(host.id);
  }

  for (const entity of rectangles) {
    if (!isUnconditionedRectangle(entity)) {
      continue;
    }
    visibleIds.add(entity.id);
  }

  for (const id of [...visibleIds]) {
    if (!rectangles.some((entity) => entity.id === id)) {
      visibleIds.delete(id);
      anchorById.delete(id);
    }
  }

  return { visibleIds, anchorById };
}

function expandBounds(bounds: WorldBounds | null, candidate: WorldBounds): WorldBounds {
  if (!bounds) {
    return candidate;
  }
  return {
    minX: Math.min(bounds.minX, candidate.minX),
    minY: Math.min(bounds.minY, candidate.minY),
    maxX: Math.max(bounds.maxX, candidate.maxX),
    maxY: Math.max(bounds.maxY, candidate.maxY),
  };
}

function getEntityWorldBounds(entity: MapEntity): WorldBounds | null {
  if (entity.type === "rectangle") {
    const rect = rectBoundsFromEntity(entity);
    return {
      minX: rect.x,
      minY: rect.y,
      maxX: rect.x + rect.width,
      maxY: rect.y + rect.height,
    };
  }

  if (entity.type === "line") {
    return {
      minX: Math.min(entity.x, entity.x + entity.width),
      minY: Math.min(entity.y, entity.y + entity.height),
      maxX: Math.max(entity.x, entity.x + entity.width),
      maxY: Math.max(entity.y, entity.y + entity.height),
    };
  }

  if (entity.type === "window" || entity.type === "door") {
    const half = Math.max(0.5, Math.abs(entity.width) / 2);
    return {
      minX: entity.x - half,
      minY: entity.y - half,
      maxX: entity.x + half,
      maxY: entity.y + half,
    };
  }

  if (entity.type === "skylight" || isUtilityEntityType(entity.type)) {
    const halfWidth = Math.max(0.5, Math.abs(entity.width) / 2);
    const halfHeight = Math.max(0.5, Math.abs(entity.height) / 2);
    return {
      minX: entity.x - halfWidth,
      minY: entity.y - halfHeight,
      maxX: entity.x + halfWidth,
      maxY: entity.y + halfHeight,
    };
  }

  return {
    minX: entity.x,
    minY: entity.y,
    maxX: entity.x,
    maxY: entity.y,
  };
}

function getGuideWorldBounds(groups: RectangleGuideGroup[]): WorldBounds | null {
  let bounds: WorldBounds | null = null;
  const hOffset = 4.5;
  const vOffset = 4.5;
  const staggerStep = 1.8;
  const estimatedMaxShift = 2;
  const markerReach = hOffset + estimatedMaxShift * staggerStep;
  const edgeLabelPad = 1.1;

  for (const group of groups) {
    for (const guide of group.guides) {
      if (guide.orientation === "h") {
        const guideY = guide.side === "top" ? guide.y - markerReach : guide.y + markerReach;
        bounds = expandBounds(bounds, {
          minX: Math.min(guide.x1, guide.x2) - edgeLabelPad,
          maxX: Math.max(guide.x1, guide.x2) + edgeLabelPad,
          minY: guideY - edgeLabelPad,
          maxY: guideY + edgeLabelPad,
        });
      } else {
        const guideX = guide.side === "left" ? guide.x - (vOffset + estimatedMaxShift * staggerStep) : guide.x + (vOffset + estimatedMaxShift * staggerStep);
        bounds = expandBounds(bounds, {
          minX: guideX - edgeLabelPad,
          maxX: guideX + edgeLabelPad,
          minY: Math.min(guide.y1, guide.y2) - edgeLabelPad,
          maxY: Math.max(guide.y1, guide.y2) + edgeLabelPad,
        });
      }
    }
  }

  return bounds;
}

function clampValue(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function nearestRectangleEdge(point: Point, rectangles: MapEntity[]): EdgeSnap | null {
  let best: EdgeSnap | null = null;

  for (const rectEntity of rectangles) {
    const rect = rectBoundsFromEntity(rectEntity);
    const x1 = rect.x;
    const y1 = rect.y;
    const x2 = rect.x + rect.width;
    const y2 = rect.y + rect.height;

    const candidates: EdgeSnap[] = [
      {
        rectId: rectEntity.id,
        edge: "top",
        x: clampValue(point.x, x1, x2),
        y: y1,
        distance: Math.hypot(point.x - clampValue(point.x, x1, x2), point.y - y1),
      },
      {
        rectId: rectEntity.id,
        edge: "bottom",
        x: clampValue(point.x, x1, x2),
        y: y2,
        distance: Math.hypot(point.x - clampValue(point.x, x1, x2), point.y - y2),
      },
      {
        rectId: rectEntity.id,
        edge: "left",
        x: x1,
        y: clampValue(point.y, y1, y2),
        distance: Math.hypot(point.x - x1, point.y - clampValue(point.y, y1, y2)),
      },
      {
        rectId: rectEntity.id,
        edge: "right",
        x: x2,
        y: clampValue(point.y, y1, y2),
        distance: Math.hypot(point.x - x2, point.y - clampValue(point.y, y1, y2)),
      },
    ];

    for (const candidate of candidates) {
      if (!best || candidate.distance < best.distance) {
        best = candidate;
      }
    }
  }

  return best;
}

function snapRectangleStartToNearbyEdge(point: Point, rectangles: MapEntity[]): Point {
  const nearest = nearestRectangleEdge(point, rectangles);
  if (!nearest || nearest.distance > RECT_DRAW_START_EDGE_SNAP_THRESHOLD) {
    return point;
  }
  return {
    x: Math.round(nearest.x),
    y: Math.round(nearest.y),
  };
}

function edgeRotation(edge: RectEdge): number {
  if (edge === "top") {
    return 0;
  }
  if (edge === "right") {
    return 90;
  }
  if (edge === "bottom") {
    return 180;
  }
  return 270;
}

function getRectEdgeOutwardNormal(edge: RectEdge): Point {
  if (edge === "top") {
    return { x: 0, y: -1 };
  }
  if (edge === "bottom") {
    return { x: 0, y: 1 };
  }
  if (edge === "left") {
    return { x: -1, y: 0 };
  }
  return { x: 1, y: 0 };
}

function getBumpOutSegmentOutwardNormal(entity: MapEntity, rectangles: MapEntity[]): Point | null {
  const hostRectId = entity.metadata.hostRectId as string | undefined;
  const segmentIndexRaw = Number(entity.metadata.bumpOutSegmentIndex);
  if (!hostRectId || !Number.isFinite(segmentIndexRaw)) {
    return null;
  }

  const host = rectangles.find((item) => item.id === hostRectId && isBumpOutRectangle(item));
  if (!host) {
    return null;
  }

  const points = getBumpOutWorldPoints(host);
  if (points.length < 2) {
    return null;
  }

  const segmentIndex = Math.max(0, Math.min(points.length - 1, Math.round(segmentIndexRaw)));
  const start = points[segmentIndex];
  const end = points[(segmentIndex + 1) % points.length];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length <= Number.EPSILON) {
    return null;
  }

  const leftNormal = { x: -dy / length, y: dx / length };
  const rightNormal = { x: dy / length, y: -dx / length };
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const centroid = points.reduce(
    (sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }),
    { x: 0, y: 0 },
  );
  centroid.x /= points.length;
  centroid.y /= points.length;

  const toCentroid = { x: centroid.x - midpoint.x, y: centroid.y - midpoint.y };
  const leftDot = leftNormal.x * toCentroid.x + leftNormal.y * toCentroid.y;
  const rightDot = rightNormal.x * toCentroid.x + rightNormal.y * toCentroid.y;
  return leftDot <= rightDot ? leftNormal : rightNormal;
}

function getWindowExteriorLabelY(entity: MapEntity, rectangles: MapEntity[], selected: boolean): number {
  if (entity.type !== "window") {
    return -WINDOW_LABEL_OFFSET;
  }

  const edge = (entity.metadata.edge as RectEdge | undefined) ?? "top";
  const outward = getBumpOutSegmentOutwardNormal(entity, rectangles) ?? getRectEdgeOutwardNormal(edge);
  const rotationRad = (entity.rotation * Math.PI) / 180;
  const localNegYWorld = {
    x: Math.sin(rotationRad),
    y: -Math.cos(rotationRad),
  };
  const negYFacesOutward =
    localNegYWorld.x * outward.x + localNegYWorld.y * outward.y >= 0;

  const bottomEdgePadding = edge === "bottom" ? WINDOW_BOTTOM_LABEL_EXTRA_PADDING : 0;
  const distance =
    WINDOW_LABEL_OFFSET +
    bottomEdgePadding +
    (selected ? OPENING_LABEL_UNDER_SELECTED_PADDING : 0);

  return negYFacesOutward ? -distance : distance;
}

function getHostRectForEntity(entity: MapEntity, rectangles: MapEntity[]): RectBounds | null {
  const hostRectId = entity.metadata.hostRectId as string | undefined;
  if (!hostRectId) {
    return null;
  }
  const host = rectangles.find((rect) => rect.id === hostRectId);
  return host ? rectBoundsFromEntity(host) : null;
}

function snapWindowCenterAxis(axis: number, width: number): number {
  const wholeWidth = Math.max(1, Math.round(Math.abs(width)));
  if (wholeWidth % 2 === 0) {
    return Math.round(axis);
  }
  return Math.round(axis - 0.5) + 0.5;
}

function lockWindowCenterToHostEdge(world: Point, entity: MapEntity, rectangles: MapEntity[]): Point {
  const bumpOutSegment = getHostBumpOutSegment(entity, rectangles);
  if (bumpOutSegment && bumpOutSegment.length > Number.EPSILON) {
    const dx = bumpOutSegment.end.x - bumpOutSegment.start.x;
    const dy = bumpOutSegment.end.y - bumpOutSegment.start.y;
    const rawT =
      ((world.x - bumpOutSegment.start.x) * dx +
        (world.y - bumpOutSegment.start.y) * dy) /
      (bumpOutSegment.length * bumpOutSegment.length);
    const half = Math.max(0.5, Math.round(Math.abs(entity.width)) / 2);
    const tPad = half / bumpOutSegment.length;
    const t = tPad <= 0.5 ? clampValue(rawT, tPad, 1 - tPad) : 0.5;
    return {
      x: bumpOutSegment.start.x + dx * t,
      y: bumpOutSegment.start.y + dy * t,
    };
  }

  const edge = (entity.metadata.edge as RectEdge | undefined) ?? "top";
  const hostRect = getHostRectForEntity(entity, rectangles);
  if (!hostRect) {
    return {
      x: snapWindowCenterAxis(world.x, entity.width),
      y: snapWindowCenterAxis(world.y, entity.width),
    };
  }

  const x1 = hostRect.x;
  const y1 = hostRect.y;
  const x2 = hostRect.x + hostRect.width;
  const y2 = hostRect.y + hostRect.height;
  const half = Math.max(0.5, Math.round(Math.abs(entity.width)) / 2);

  if (edge === "top") {
    const axis = clampValue(snapWindowCenterAxis(world.x, entity.width), x1 + half, x2 - half);
    return { x: axis, y: Math.round(y1) };
  }
  if (edge === "bottom") {
    const axis = clampValue(snapWindowCenterAxis(world.x, entity.width), x1 + half, x2 - half);
    return { x: axis, y: Math.round(y2) };
  }
  if (edge === "left") {
    const axis = clampValue(snapWindowCenterAxis(world.y, entity.width), y1 + half, y2 - half);
    return { x: Math.round(x1), y: axis };
  }
  const axis = clampValue(snapWindowCenterAxis(world.y, entity.width), y1 + half, y2 - half);
  return { x: Math.round(x2), y: axis };
}

function lockWindowPointToHostEdge(world: Point, entity: MapEntity, rectangles: MapEntity[]): Point {
  const bumpOutSegment = getHostBumpOutSegment(entity, rectangles);
  if (bumpOutSegment && bumpOutSegment.length > Number.EPSILON) {
    const projected = nearestPointOnSegment(world, bumpOutSegment.start, bumpOutSegment.end);
    return {
      x: projected.point.x,
      y: projected.point.y,
    };
  }

  const edge = (entity.metadata.edge as RectEdge | undefined) ?? "top";
  const hostRect = getHostRectForEntity(entity, rectangles);
  if (!hostRect) {
    return { x: Math.round(world.x), y: Math.round(world.y) };
  }

  const x1 = hostRect.x;
  const y1 = hostRect.y;
  const x2 = hostRect.x + hostRect.width;
  const y2 = hostRect.y + hostRect.height;

  if (edge === "top") {
    return { x: Math.round(clampValue(world.x, x1, x2)), y: Math.round(y1) };
  }
  if (edge === "bottom") {
    return { x: Math.round(clampValue(world.x, x1, x2)), y: Math.round(y2) };
  }
  if (edge === "left") {
    return { x: Math.round(x1), y: Math.round(clampValue(world.y, y1, y2)) };
  }
  return { x: Math.round(x2), y: Math.round(clampValue(world.y, y1, y2)) };
}

function lockSkylightCenterToHostRect(world: Point, entity: MapEntity, rectangles: MapEntity[]): Point {
  const hostRect = getHostRectForEntity(entity, rectangles);
  if (!hostRect) {
    return {
      x: Math.round(world.x),
      y: Math.round(world.y),
    };
  }

  const halfWidth = Math.abs(entity.width) / 2;
  const halfHeight = Math.abs(entity.height) / 2;
  const minX = hostRect.x + halfWidth;
  const maxX = hostRect.x + hostRect.width - halfWidth;
  const minY = hostRect.y + halfHeight;
  const maxY = hostRect.y + hostRect.height - halfHeight;

  return {
    x: minX <= maxX ? clampValue(Math.round(world.x), minX, maxX) : Math.round(hostRect.x + hostRect.width / 2),
    y: minY <= maxY ? clampValue(Math.round(world.y), minY, maxY) : Math.round(hostRect.y + hostRect.height / 2),
  };
}

function syncWindowToBumpOutSegment(windowEntity: MapEntity, rectangles: MapEntity[]): MapEntity | null {
  if (windowEntity.type !== "window") {
    return windowEntity;
  }

  const segment = getHostBumpOutSegment(windowEntity, rectangles);
  if (!segment || segment.length <= Number.EPSILON) {
    return windowEntity;
  }

  const width = Math.max(1, Math.round(Math.abs(windowEntity.width)));
  if (segment.length < width) {
    return null;
  }

  const locked = lockWindowCenterToHostEdge(
    { x: windowEntity.x, y: windowEntity.y },
    { ...windowEntity, width },
    rectangles,
  );
  const rotation = (Math.atan2(segment.end.y - segment.start.y, segment.end.x - segment.start.x) * 180) / Math.PI;

  return {
    ...windowEntity,
    x: locked.x,
    y: locked.y,
    width,
    rotation,
  };
}

interface OpeningSpan {
  start: number;
  end: number;
}

function getOpeningSpansForEdge(
  entities: MapEntity[],
  hostRectId: string,
  edge: RectEdge,
  excludeEntityId?: string,
): OpeningSpan[] {
  const horizontal = edge === "top" || edge === "bottom";

  return entities
    .filter((entity) => {
      if (entity.id === excludeEntityId) {
        return false;
      }
      if (entity.type !== "door" && entity.type !== "window") {
        return false;
      }
      return entity.metadata.hostRectId === hostRectId && entity.metadata.edge === edge;
    })
    .map((entity) => {
      const axis = horizontal ? entity.x : entity.y;
      const half = Math.abs(entity.width) / 2;
      return {
        start: axis - half,
        end: axis + half,
      };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

function resolveAxisWithoutOverlap(
  desiredAxis: number,
  axisMin: number,
  axisMax: number,
  halfWidth: number,
  blockers: OpeningSpan[],
): number | null {
  if (axisMin > axisMax) {
    return null;
  }

  const forbidden = blockers
    .map((block) => ({
      start: Math.max(axisMin, block.start - halfWidth),
      end: Math.min(axisMax, block.end + halfWidth),
    }))
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: Array<{ start: number; end: number }> = [];
  for (const range of forbidden) {
    const previous = merged[merged.length - 1];
    if (!previous || range.start >= previous.end) {
      merged.push({ ...range });
    } else {
      previous.end = Math.max(previous.end, range.end);
    }
  }

  const allowed: Array<{ start: number; end: number }> = [];
  let cursor = axisMin;
  for (const range of merged) {
    if (range.start >= cursor) {
      allowed.push({ start: cursor, end: range.start });
    }
    cursor = Math.max(cursor, range.end);
  }
  if (cursor <= axisMax) {
    allowed.push({ start: cursor, end: axisMax });
  }

  if (allowed.length === 0) {
    return null;
  }

  let bestAxis = allowed[0].start;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const range of allowed) {
    if (range.end < range.start) {
      continue;
    }
    const candidate = clampValue(desiredAxis, range.start, range.end);
    const distanceFromDesired = Math.abs(candidate - desiredAxis);
    if (distanceFromDesired < bestDistance) {
      bestDistance = distanceFromDesired;
      bestAxis = candidate;
    }
  }

  return bestAxis;
}

function resolveOpeningPositionWithoutOverlap(
  entity: MapEntity,
  desiredPosition: Point,
  entities: MapEntity[],
  rectangles: MapEntity[],
  excludeEntityId?: string,
  connectedEdgeCarveById?: Map<string, ConnectedEdgeRanges>,
): Point | null {
  const bumpOutSegment = getHostBumpOutSegment(entity, rectangles);
  if (bumpOutSegment && bumpOutSegment.length > Number.EPSILON) {
    const dx = bumpOutSegment.end.x - bumpOutSegment.start.x;
    const dy = bumpOutSegment.end.y - bumpOutSegment.start.y;
    const length = bumpOutSegment.length;
    const halfWidth = Math.abs(entity.width) / 2;
    const axisMin = halfWidth;
    const axisMax = length - halfWidth;
    const desiredAxis =
      ((desiredPosition.x - bumpOutSegment.start.x) * dx +
        (desiredPosition.y - bumpOutSegment.start.y) * dy) /
      length;

    const hostRectId = entity.metadata.hostRectId as string | undefined;
    const segmentIndex = Number(entity.metadata.bumpOutSegmentIndex);
    const blockers = entities
      .filter((candidate) => {
        if (candidate.id === excludeEntityId) {
          return false;
        }
        if (candidate.type !== "door" && candidate.type !== "window") {
          return false;
        }
        if (candidate.metadata.hostRectId !== hostRectId) {
          return false;
        }
        return Number(candidate.metadata.bumpOutSegmentIndex) === segmentIndex;
      })
      .map((candidate) => {
        const axis =
          ((candidate.x - bumpOutSegment.start.x) * dx +
            (candidate.y - bumpOutSegment.start.y) * dy) /
          length;
        const half = Math.abs(candidate.width) / 2;
        return {
          start: axis - half,
          end: axis + half,
        };
      })
      .sort((a, b) => a.start - b.start || a.end - b.end);

    const resolvedAxis = resolveAxisWithoutOverlap(desiredAxis, axisMin, axisMax, halfWidth, blockers);
    if (resolvedAxis === null) {
      return null;
    }

    const t = resolvedAxis / length;
    return {
      x: bumpOutSegment.start.x + dx * t,
      y: bumpOutSegment.start.y + dy * t,
    };
  }

  const edge = entity.metadata.edge as RectEdge | undefined;
  const hostRectId = entity.metadata.hostRectId as string | undefined;
  if (!edge || !hostRectId) {
    return desiredPosition;
  }

  const hostRect = getHostRectForEntity(entity, rectangles);
  if (!hostRect) {
    return desiredPosition;
  }

  const horizontal = edge === "top" || edge === "bottom";
  const halfWidth = Math.abs(entity.width) / 2;
  const axisMin = (horizontal ? hostRect.x : hostRect.y) + halfWidth;
  const axisMax = (horizontal ? hostRect.x + hostRect.width : hostRect.y + hostRect.height) - halfWidth;
  const desiredAxis = horizontal ? desiredPosition.x : desiredPosition.y;

  const blockers = getOpeningSpansForEdge(entities, hostRectId, edge, excludeEntityId);
  if (entity.type === "window") {
    const connectedBlockers = connectedEdgeCarveById?.get(hostRectId);
    if (connectedBlockers) {
      const connectedRanges =
        edge === "top"
          ? connectedBlockers.top
          : edge === "bottom"
            ? connectedBlockers.bottom
            : edge === "left"
              ? connectedBlockers.left
              : connectedBlockers.right;
      for (const range of connectedRanges) {
        blockers.push({ start: range.start, end: range.end });
      }
    }
  }
  const resolvedAxis = resolveAxisWithoutOverlap(desiredAxis, axisMin, axisMax, halfWidth, blockers);
  if (resolvedAxis === null) {
    return null;
  }

  if (horizontal) {
    return {
      x: resolvedAxis,
      y: edge === "top" ? hostRect.y : hostRect.y + hostRect.height,
    };
  }

  return {
    x: edge === "left" ? hostRect.x : hostRect.x + hostRect.width,
    y: resolvedAxis,
  };
}

function applyRectResize(rect: RectBounds, world: Point, handle: ResizeHandle): RectBounds {
  let x1 = rect.x;
  let y1 = rect.y;
  let x2 = rect.x + rect.width;
  let y2 = rect.y + rect.height;

  if (handle === "nw" || handle === "w" || handle === "sw") {
    x1 = Math.min(Math.round(world.x), x2 - 1);
  }
  if (handle === "ne" || handle === "e" || handle === "se") {
    x2 = Math.max(Math.round(world.x), x1 + 1);
  }
  if (handle === "nw" || handle === "n" || handle === "ne") {
    y1 = Math.min(Math.round(world.y), y2 - 1);
  }
  if (handle === "sw" || handle === "s" || handle === "se") {
    y2 = Math.max(Math.round(world.y), y1 + 1);
  }

  return {
    x: x1,
    y: y1,
    width: Math.max(1, x2 - x1),
    height: Math.max(1, y2 - y1),
  };
}

function resizeBumpOutWithHostLock(
  entity: MapEntity,
  sourceRect: RectBounds,
  hostRect: RectBounds,
  hostEdge: RectEdge,
  handle: ResizeHandle,
  world: Point,
): RectBounds {
  const connectedHandle = getConnectedLongEdgeHandleForHostEdge(hostEdge);
  if (handle.includes(connectedHandle)) {
    return sourceRect;
  }
  const flats = getBumpOutFlats(entity);
  const sizeLimits = getBumpOutStyleSizeLimits(flats);
  const tentative = applyRectResize(sourceRect, world, handle);
  const horizontal = hostEdge === "top" || hostEdge === "bottom";

  if (horizontal) {
    const hostMinX = hostRect.x;
    const hostMaxX = hostRect.x + hostRect.width;
    const minLong = Math.max(1, Math.min(sizeLimits.minLong, Math.floor(hostMaxX - hostMinX)));
    const x1 = clampValue(tentative.x, hostMinX, hostMaxX - minLong);
    const x2 = clampValue(tentative.x + tentative.width, x1 + minLong, hostMaxX);
    const width = Math.max(minLong, Math.round(x2 - x1));
    const baseY = hostEdge === "top" ? hostRect.y : hostRect.y + hostRect.height;
    const depth = hostEdge === "top"
      ? Math.max(sizeLimits.minDepth, Math.round(baseY - tentative.y))
      : Math.max(sizeLimits.minDepth, Math.round(tentative.y + tentative.height - baseY));
    return {
      x: Math.round(x1),
      y: hostEdge === "top" ? Math.round(baseY - depth) : Math.round(baseY),
      width,
      height: depth,
    };
  }

  const hostMinY = hostRect.y;
  const hostMaxY = hostRect.y + hostRect.height;
  const minLong = Math.max(1, Math.min(sizeLimits.minLong, Math.floor(hostMaxY - hostMinY)));
  const y1 = clampValue(tentative.y, hostMinY, hostMaxY - minLong);
  const y2 = clampValue(tentative.y + tentative.height, y1 + minLong, hostMaxY);
  const height = Math.max(minLong, Math.round(y2 - y1));
  const baseX = hostEdge === "left" ? hostRect.x : hostRect.x + hostRect.width;
  const depth = hostEdge === "left"
    ? Math.max(sizeLimits.minDepth, Math.round(baseX - tentative.x))
    : Math.max(sizeLimits.minDepth, Math.round(tentative.x + tentative.width - baseX));
  return {
    x: hostEdge === "left" ? Math.round(baseX - depth) : Math.round(baseX),
    y: Math.round(y1),
    width: depth,
    height,
  };
}

function updateBumpOutMetadataOnResize(
  entity: MapEntity,
  sourceRect: RectBounds,
  nextRect: RectBounds,
  handle: ResizeHandle,
): MapEntity["metadata"] {
  const flats = getBumpOutFlats(entity);
  if (flats !== 3 && flats !== 4 && flats !== 5 && flats !== 6) {
    return entity.metadata;
  }

  const hostEdge = (entity.metadata.hostEdge as RectEdge | undefined) ?? "top";
  const horizontal = hostEdge === "top" || hostEdge === "bottom";
  const sourceLong = horizontal ? sourceRect.width : sourceRect.height;
  const nextLong = horizontal ? nextRect.width : nextRect.height;
  const nextDepth = horizontal ? nextRect.height : nextRect.width;

  const rawRise = Number(entity.metadata.bumpOutRise);
  const rawCrown = Number(entity.metadata.bumpOutCrownWidth);
  const defaultCrown = flats === 3 ? Math.round(sourceLong * 0.56) : flats === 5 ? Math.round(sourceLong * 0.34) : 0;
  let crownWidth = Number.isFinite(rawCrown) ? Math.round(rawCrown) : defaultCrown;
  let rise = Number.isFinite(rawRise) ? Math.round(rawRise) : nextDepth;

  const affectsLongStart = horizontal ? handle.includes("w") : handle.includes("n");
  const affectsLongEnd = horizontal ? handle.includes("e") : handle.includes("s");
  const affectsLong = affectsLongStart || affectsLongEnd;
  const affectsDepth =
    (horizontal && (hostEdge === "top" ? handle.includes("n") : handle.includes("s"))) ||
    (!horizontal && (hostEdge === "left" ? handle.includes("w") : handle.includes("e")));

  if (affectsDepth) {
    rise = nextDepth;
  }

  if (affectsLong && (flats === 3 || flats === 5)) {
    const deltaLong = nextLong - sourceLong;
    crownWidth += deltaLong;
  }

  const sideSegments = flats === 3 || flats === 5 ? (flats - 1) / 2 : 0;
  const maxCrown = Math.max(1, nextLong - sideSegments * 2);
  crownWidth = clampValue(crownWidth, 1, maxCrown);
  const maxInset = Math.max(1, Math.floor(nextLong / 2) - 1);
  const inset = clampValue(Math.round((nextLong - crownWidth) / 2), 1, maxInset);
  rise = clampValue(rise, 1, nextDepth);

  return {
    ...entity.metadata,
    bumpOutCornerInset: inset,
    bumpOutRise: rise,
    bumpOutCrownWidth: flats === 3 || flats === 5 ? crownWidth : undefined,
  };
}

function findRectangleContainingPoint(point: Point, rectangles: MapEntity[]): MapEntity | null {
  for (let index = rectangles.length - 1; index >= 0; index -= 1) {
    const rectangle = rectangles[index];
    const bounds = rectBoundsFromEntity(rectangle);
    if (
      point.x >= bounds.x &&
      point.x <= bounds.x + bounds.width &&
      point.y >= bounds.y &&
      point.y <= bounds.y + bounds.height
    ) {
      return rectangle;
    }
  }
  return null;
}

function isSkylightInsideRectangle(skylight: MapEntity, rectangle: MapEntity): boolean {
  if (skylight.type !== "skylight") {
    return false;
  }
  const bounds = rectBoundsFromEntity(rectangle);
  const halfWidth = Math.abs(skylight.width) / 2;
  const halfHeight = Math.abs(skylight.height) / 2;
  const left = skylight.x - halfWidth;
  const right = skylight.x + halfWidth;
  const top = skylight.y - halfHeight;
  const bottom = skylight.y + halfHeight;

  return (
    left >= bounds.x &&
    right <= bounds.x + bounds.width &&
    top >= bounds.y &&
    bottom <= bounds.y + bounds.height
  );
}

function clampRectResizeToAttachedOpenings(
  sourceRect: RectBounds,
  nextRect: RectBounds,
  rectId: string,
  handle: ResizeHandle,
  entities: MapEntity[],
): RectBounds {
  const attached = entities.filter(
    (entity) =>
      (entity.type === "door" || entity.type === "window") &&
      entity.metadata.hostRectId === rectId,
  );
  if (attached.length === 0) {
    return nextRect;
  }

  const moveWest = handle === "w" || handle === "nw" || handle === "sw";
  const moveEast = handle === "e" || handle === "ne" || handle === "se";
  const moveNorth = handle === "n" || handle === "nw" || handle === "ne";
  const moveSouth = handle === "s" || handle === "sw" || handle === "se";

  const sourceX1 = sourceRect.x;
  const sourceY1 = sourceRect.y;
  const sourceX2 = sourceRect.x + sourceRect.width;
  const sourceY2 = sourceRect.y + sourceRect.height;

  const nextX1 = nextRect.x;
  const nextY1 = nextRect.y;
  const nextX2 = nextRect.x + nextRect.width;
  const nextY2 = nextRect.y + nextRect.height;

  const shrinkWest = moveWest && nextX1 > sourceX1;
  const shrinkEast = moveEast && nextX2 < sourceX2;
  const shrinkNorth = moveNorth && nextY1 > sourceY1;
  const shrinkSouth = moveSouth && nextY2 < sourceY2;

  const westLimits: number[] = [];
  const eastLimits: number[] = [];
  const northLimits: number[] = [];
  const southLimits: number[] = [];

  for (const entity of attached) {
    const edge = (entity.metadata.edge as RectEdge | undefined) ?? "top";
    const half = Math.abs(entity.width) / 2;

    if ((shrinkWest || shrinkEast) && (edge === "top" || edge === "bottom")) {
      westLimits.push(entity.x - half);
      eastLimits.push(entity.x + half);
    }

    if ((shrinkNorth || shrinkSouth) && (edge === "left" || edge === "right")) {
      northLimits.push(entity.y - half);
      southLimits.push(entity.y + half);
    }
  }

  let x1 = nextRect.x;
  let y1 = nextRect.y;
  let x2 = nextRect.x + nextRect.width;
  let y2 = nextRect.y + nextRect.height;

  if (shrinkWest && westLimits.length > 0) {
    x1 = Math.min(x1, Math.min(...westLimits));
  }
  if (shrinkEast && eastLimits.length > 0) {
    x2 = Math.max(x2, Math.max(...eastLimits));
  }
  if (shrinkNorth && northLimits.length > 0) {
    y1 = Math.min(y1, Math.min(...northLimits));
  }
  if (shrinkSouth && southLimits.length > 0) {
    y2 = Math.max(y2, Math.max(...southLimits));
  }

  if (x2 < x1 + 1) {
    if (moveWest && !moveEast) {
      x1 = x2 - 1;
    } else {
      x2 = x1 + 1;
    }
  }
  if (y2 < y1 + 1) {
    if (moveNorth && !moveSouth) {
      y1 = y2 - 1;
    } else {
      y2 = y1 + 1;
    }
  }

  return {
    x: x1,
    y: y1,
    width: Math.max(1, x2 - x1),
    height: Math.max(1, y2 - y1),
  };
}

function rangesOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return Math.min(endA, endB) > Math.max(startA, startB);
}

function isConnectedOnPushFace(source: RectBounds, target: RectBounds, direction: PushDirection): boolean {
  if (direction === "east") {
    return (
      target.x === source.x + source.width &&
      rangesOverlap(source.y, source.y + source.height, target.y, target.y + target.height)
    );
  }
  if (direction === "west") {
    return (
      target.x + target.width === source.x &&
      rangesOverlap(source.y, source.y + source.height, target.y, target.y + target.height)
    );
  }
  if (direction === "south") {
    return (
      target.y === source.y + source.height &&
      rangesOverlap(source.x, source.x + source.width, target.x, target.x + target.width)
    );
  }
  return (
    target.y + target.height === source.y &&
    rangesOverlap(source.x, source.x + source.width, target.x, target.x + target.width)
  );
}

function getConnectedPushForRectangleResize(
  sourceEntity: MapEntity,
  nextRect: RectBounds,
  handle: ResizeHandle,
  entities: MapEntity[],
): Array<{ id: string; x: number; y: number }> {
  if (sourceEntity.type !== "rectangle") {
    return [];
  }

  const sourceRect = rectBoundsFromEntity(sourceEntity);

  let direction: PushDirection | null = null;
  let edgeDelta = 0;

  if (handle === "e") {
    edgeDelta = nextRect.x + nextRect.width - (sourceRect.x + sourceRect.width);
    if (edgeDelta !== 0) {
      direction = "east";
    }
  } else if (handle === "w") {
    edgeDelta = nextRect.x - sourceRect.x;
    if (edgeDelta !== 0) {
      direction = "west";
    }
  } else if (handle === "s") {
    edgeDelta = nextRect.y + nextRect.height - (sourceRect.y + sourceRect.height);
    if (edgeDelta !== 0) {
      direction = "south";
    }
  } else if (handle === "n") {
    edgeDelta = nextRect.y - sourceRect.y;
    if (edgeDelta !== 0) {
      direction = "north";
    }
  }

  if (!direction || edgeDelta === 0) {
    return [];
  }

  const rectangles = entities.filter((entity) => entity.type === "rectangle" && entity.id !== sourceEntity.id);
  const rectById = new Map(
    rectangles.map((entity) => [
      entity.id,
      {
        entity,
        rect: rectBoundsFromEntity(entity),
      },
    ]),
  );

  const queue: string[] = [];
  const moved = new Set<string>();

  for (const { entity, rect } of rectById.values()) {
    if (isConnectedOnPushFace(sourceRect, rect, direction)) {
      queue.push(entity.id);
      moved.add(entity.id);
    }
  }

  while (queue.length > 0) {
    const currentId = queue.shift();
    if (!currentId) {
      continue;
    }
    const current = rectById.get(currentId);
    if (!current) {
      continue;
    }

    for (const { entity, rect } of rectById.values()) {
      if (moved.has(entity.id)) {
        continue;
      }
      if (isConnectedOnPushFace(current.rect, rect, direction)) {
        moved.add(entity.id);
        queue.push(entity.id);
      }
    }
  }

  return [...moved]
    .map((id) => rectById.get(id)?.entity)
    .filter((entity): entity is MapEntity => Boolean(entity))
    .map((entity) => ({
      id: entity.id,
      x: direction === "east" || direction === "west" ? entity.x + edgeDelta : entity.x,
      y: direction === "north" || direction === "south" ? entity.y + edgeDelta : entity.y,
    }));
}

function getDragThresholdPx(pointerType: string | undefined): number {
  if (pointerType === "touch") {
    return 12;
  }
  if (pointerType === "pen") {
    return 3;
  }
  return 2;
}

function getRectangleCreateDragThresholdPx(pointerType: string | undefined): number {
  // Slightly higher than general drag threshold to avoid accidental rectangle creation on tap.
  if (pointerType === "touch") {
    return 16;
  }
  if (pointerType === "pen") {
    return 5;
  }
  return 4;
}

// Inputs for the rectangle label planner, shared by the in-rectangle labels and the outside label boxes.
function rectangleLabelInputs(
  entity: MapEntity,
  placement: { visibleIds: Set<string>; anchorById: Map<string, Point> },
): { input: RectangleLabelInput; textCenterX: number } {
  const width = Math.max(entity.width, 0.4);
  const height = Math.max(entity.height, 0.4);
  const name = (entity.label ?? "").trim().toUpperCase();
  const areaSquareFeet = isBumpOutRectangle(entity)
    ? polygonAreaSquareFeet(getBumpOutRenderPoints(entity))
    : width * height;
  const ceilingType = String(entity.metadata.ceilingType ?? "standard");
  const hasStandardCeilingBox = ceilingType === "standard" && placement.visibleIds.has(entity.id);
  const useCompactLabelLayout = hasStandardCeilingBox && height <= RECTANGLE_COMPACT_LAYOUT_MAX_HEIGHT;
  const compactCeilingBoxWidth = Math.max(3.4, Math.min(width - 1, 5.2));
  const compactLabelLaneMaxX = width - compactCeilingBoxWidth - 0.7 - 0.5;
  const textCenterX = useCompactLabelLayout
    ? clampValue(compactLabelLaneMaxX / 2, 0.9, Math.max(0.9, compactLabelLaneMaxX - 0.9))
    : width / 2;
  const laneMaxX = useCompactLabelLayout ? compactLabelLaneMaxX : width;
  const overlayAnchorY = placement.anchorById.get(entity.id)?.y ?? height / 2;
  const nameY = hasStandardCeilingBox
    ? useCompactLabelLayout
      ? clampValue(height / 2 + 0.24, 1, Math.max(1, height - 0.66))
      : Math.max(1.2, overlayAnchorY - 1.3 - 0.82)
    : Math.max(1.2, height * 0.36);
  // Keep a consistent default label size and only scale down when it would overflow this rectangle.
  const availableWidth = Math.max(0.2, laneMaxX - 0.6);
  const estimatedNameWidth = name.length * RECTANGLE_LABEL_DEFAULT_FONT_SIZE * 0.62;
  const nameFont = Math.max(
    RECTANGLE_LABEL_MIN_FONT_SIZE,
    RECTANGLE_LABEL_DEFAULT_FONT_SIZE * (estimatedNameWidth > availableWidth ? availableWidth / estimatedNameWidth : 1),
  );
  return {
    textCenterX,
    input: {
      width, height, laneMaxX, name, nameFont,
      areaFont: Math.max(0.46, Math.min(0.72, nameFont * 0.68)),
      nameY: clampValue(nameY, 1, Math.max(1, height - 0.66)),
      // Below a standard ceiling box the labels cannot be nudged downward past the box.
      centerLimit: hasStandardCeilingBox && !useCompactLabelLayout ? overlayAnchorY - 1.3 - 0.15 : undefined,
      areaText: `${Math.max(1, Math.round(areaSquareFeet))} FT²`,
      dimensionsText: dimensionsLabel(entity.width, entity.height),
    },
  };
}

// World-space boxes of the rectangle's own labels (and ceiling box), so area labels for overhang regions avoid them.
function rectangleLabelAvoidBoxes(
  entity: MapEntity,
  placement: { visibleIds: Set<string>; anchorById: Map<string, Point> },
): LabelBox[] {
  const { input, textCenterX } = rectangleLabelInputs(entity, placement);
  const plan = planRectangleLabels(input);
  const boxes: LabelBox[] = [];
  const add = (box: LabelBox) => boxes.push({ ...box, x: box.x + entity.x, y: box.y + entity.y });
  if (plan.mode === "inside") {
    add(textBox(input.areaText, plan.areaFont, textCenterX, plan.areaY));
    add(textBox(input.dimensionsText, plan.dimensionsFont, textCenterX, plan.dimensionsY, 0.6));
    if (input.name) {
      add(textBox(input.name, plan.nameFont, textCenterX, plan.nameY, 0.66));
    }
  }
  const anchor = placement.anchorById.get(entity.id);
  if (anchor && placement.visibleIds.has(entity.id)) {
    add({ x: anchor.x - 2.4, y: anchor.y - 1.3, width: 4.8, height: 2.6 });
  }
  return boxes;
}

interface WorkspaceProps {
  resetNavigationSignal?: number;
}

export function Workspace({ resetNavigationSignal = 0 }: WorkspaceProps) {

    const cycleOrientation = () => {
      const currentIndex = ORIENTATION_ORDER.indexOf(state.project.orientation);
      const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % ORIENTATION_ORDER.length : 0;
      dispatch({ type: "SET_ORIENTATION", orientation: ORIENTATION_ORDER[nextIndex] });
    };
  const { state, dispatch, integration } = useEditor();
  const floor = getFloor(state);
  const activeFloorPreset = floor.floorPreset ?? inferFloorPresetFromName(floor.name);
  const isActiveFloorAttic = isAtticPreset(activeFloorPreset);
  const isActiveFloorFirst = activeFloorPreset === "FIRST_FLOOR";
  const lockedToolId = typeof state.project.metadata.lockedToolId === "string" ? (state.project.metadata.lockedToolId as ToolId) : null;
  const toolLockEnabled = Boolean(state.project.metadata.toolLockEnabled) && lockedToolId !== null;
  const activeToolIsLockable = isLockableTool(state.activeTool);
  const activeToolIsLocked = toolLockEnabled && lockedToolId === state.activeTool;
  const defaultDoorToolType = getDoorToolTypeFromMetadata(state.project.metadata);
  const bumpOutFlatsFromMetadata = Number(state.project.metadata.bumpOutFlats ?? 3);
  const defaultBumpOutFlats: BumpOutFlats =
    bumpOutFlatsFromMetadata === 3 || bumpOutFlatsFromMetadata === 4 || bumpOutFlatsFromMetadata === 5 || bumpOutFlatsFromMetadata === 6
      ? bumpOutFlatsFromMetadata
      : bumpOutFlatsFromMetadata === 7 || bumpOutFlatsFromMetadata === 9
        ? 6
        : 3;
  const defaultBumpOutLongEdgeFt = Math.max(3, Math.round(Number(state.project.metadata.bumpOutLongEdgeFt ?? 10)));

  const maybeAutoReturnToSelect = (toolId: ToolId) => {
    const selectedLockedTool = typeof state.project.metadata.lockedToolId === "string" ? state.project.metadata.lockedToolId : null;
    const lockIsEnabled = Boolean(state.project.metadata.toolLockEnabled);
    const keepTool = lockIsEnabled && selectedLockedTool === toolId;
    if (!keepTool) {
      dispatch({ type: "SET_TOOL", tool: "select" });
    }
  };

  const svgRef = useRef<SVGSVGElement | null>(null);
  const initializedViewRef = useRef(false);
  const previousActiveToolRef = useRef<ToolId>(state.activeTool);
  const [hoverWorld, setHoverWorld] = useState<Point | null>(null);
  const [draftEntity, setDraftEntity] = useState<MapEntity | null>(null);
  const [rectangleModalState, setRectangleModalState] = useState<RectangleModalState | null>(null);
  const [textModalState, setTextModalState] = useState<TextModalState | null>(null);
  const [doorModalState, setDoorModalState] = useState<DoorModalState | null>(null);
  const [slidingDoorModalState, setSlidingDoorModalState] = useState<SlidingDoorModalState | null>(null);
  const [windowModalState, setWindowModalState] = useState<WindowModalState | null>(null);
  const [utilityLabelModalState, setUtilityLabelModalState] = useState<UtilityLabelModalState | null>(null);
  const [bumpOutModalState, setBumpOutModalState] = useState<BumpOutModalState | null>(null);
  const [collapsedSelectionPanelEntityId, setCollapsedSelectionPanelEntityId] = useState<string | null>(null);
  const [bumpOutConfig, setBumpOutConfig] = useState<{ flats: BumpOutFlats; longEdgeFt: number }>({
    flats: defaultBumpOutFlats,
    longEdgeFt: defaultBumpOutLongEdgeFt,
  });
  const [cameraPanelCollapsed, setCameraPanelCollapsed] = useState(false);
  const [showSupportingFloorplan, setShowSupportingFloorplan] = useState(false);
  const [resizeHint, setResizeHint] = useState<ResizeHintState | null>(null);
  const [hoveredSelectedEntityId, setHoveredSelectedEntityId] = useState<string | null>(null);
  const [hoveredSmartGuideEntityId, setHoveredSmartGuideEntityId] = useState<string | null>(null);
  const [supportsPointerHover, setSupportsPointerHover] = useState(() => window.matchMedia("(hover: hover)").matches);
  const [openingPlacementPreview, setOpeningPlacementPreview] = useState<MapEntity | null>(null);
  const [pointerScreen, setPointerScreen] = useState<Point | null>(null);
  const [viewportSize, setViewportSize] = useState<ViewportSize>({ width: 0, height: 0 });
  const touchPointsRef = useRef<Map<number, Point>>(new Map());
  const longPressRef = useRef<LongPressState>({
    timer: null,
    pointerId: null,
    entityId: null,
    startScreen: { x: 0, y: 0 },
    fired: false,
  });
  const pinchGestureRef = useRef<PinchGestureState>({
    active: false,
    startDistance: 0,
    startZoom: 0,
    anchorWorld: { x: 0, y: 0 },
  });
  const cameraUpdateFrameRef = useRef<number | null>(null);
  const pendingPanDeltaRef = useRef<Point>({ x: 0, y: 0 });
  const pendingSetCameraRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const interactionRef = useRef<InteractionState>({
    type: "none",
    pointerId: null,
    startScreen: { x: 0, y: 0 },
    startWorld: { x: 0, y: 0 },
  });
  const selectionEditSessionRef = useRef<SelectionEditSessionState | null>(null);

  const clearTouchGestureState = () => {
    touchPointsRef.current.clear();
    pinchGestureRef.current = {
      active: false,
      startDistance: 0,
      startZoom: 0,
      anchorWorld: { x: 0, y: 0 },
    };
  };

  const flushQueuedCameraUpdate = () => {
    cameraUpdateFrameRef.current = null;

    if (pendingSetCameraRef.current) {
      const nextCamera = pendingSetCameraRef.current;
      pendingSetCameraRef.current = null;
      pendingPanDeltaRef.current = { x: 0, y: 0 };
      dispatch({ type: "SET_CAMERA", camera: nextCamera });
      return;
    }

    const pan = pendingPanDeltaRef.current;
    if (pan.x !== 0 || pan.y !== 0) {
      pendingPanDeltaRef.current = { x: 0, y: 0 };
      dispatch({ type: "PAN_CAMERA", dx: pan.x, dy: pan.y });
    }
  };

  const scheduleCameraUpdate = () => {
    if (cameraUpdateFrameRef.current !== null) {
      return;
    }
    cameraUpdateFrameRef.current = window.requestAnimationFrame(flushQueuedCameraUpdate);
  };

  const queuePanCamera = (dx: number, dy: number) => {
    pendingPanDeltaRef.current = {
      x: pendingPanDeltaRef.current.x + dx,
      y: pendingPanDeltaRef.current.y + dy,
    };
    scheduleCameraUpdate();
  };

  const queueSetCamera = (camera: { x: number; y: number; zoom: number }) => {
    pendingSetCameraRef.current = camera;
    pendingPanDeltaRef.current = { x: 0, y: 0 };
    scheduleCameraUpdate();
  };

  useEffect(() => {
    return () => {
      if (cameraUpdateFrameRef.current !== null) {
        window.cancelAnimationFrame(cameraUpdateFrameRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        clearTouchGestureState();
      }
    };

    const onWindowBlur = () => {
      clearTouchGestureState();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("blur", onWindowBlur);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, []);

  useEffect(() => {
    const hoverMedia = window.matchMedia("(hover: hover)");
    const updateSupport = () => {
      setSupportsPointerHover(hoverMedia.matches);
    };

    updateSupport();
    hoverMedia.addEventListener("change", updateSupport);

    return () => {
      hoverMedia.removeEventListener("change", updateSupport);
    };
  }, []);

  useEffect(() => {
    setHoveredSmartGuideEntityId(null);
  }, [state.activeTool, floor.id]);

  const pointById = useMemo(() => new Map(floor.wallPoints.map((point) => [point.id, point])), [floor.wallPoints]);
  const rectangleEntities = useMemo(
    () => floor.entities.filter((entity) => entity.type === "rectangle"),
    [floor.entities],
  );
  const bumpOutHostRectangles = useMemo(
    () => rectangleEntities.filter((entity) => !isBumpOutRectangle(entity)),
    [rectangleEntities],
  );
  const selectedRectangleEntity = useMemo(() => {
    const selection = state.selection;
    if (selection.kind !== "entity") {
      return null;
    }
    const candidate = floor.entities.find((entity) => entity.id === selection.id);
    if (!candidate || candidate.type !== "rectangle") {
      return null;
    }
    return candidate;
  }, [floor.entities, state.selection]);
  const selectedBumpOutEntity = useMemo(() => {
    if (!selectedRectangleEntity || !isBumpOutRectangle(selectedRectangleEntity)) {
      return null;
    }
    return selectedRectangleEntity;
  }, [selectedRectangleEntity]);

  useEffect(() => {
    setBumpOutConfig({
      flats: defaultBumpOutFlats,
      longEdgeFt: defaultBumpOutLongEdgeFt,
    });
  }, [defaultBumpOutFlats, defaultBumpOutLongEdgeFt]);

  const selectedOpeningEdge = useMemo(() => {
    const selection = state.selection;
    if (selection.kind !== "entity") {
      return null;
    }
    const candidate = floor.entities.find((entity) => entity.id === selection.id);
    if (!candidate) {
      return null;
    }
    const supportsWindowHandles = candidate.type === "window" || isSlidingDoor(candidate);
    if (!supportsWindowHandles) {
      return null;
    }
    return (candidate.metadata.edge as RectEdge | undefined) ?? "top";
  }, [floor.entities, state.selection]);

  const selectedSkylightEntity = useMemo(() => {
    const selection = state.selection;
    if (selection.kind !== "entity") {
      return null;
    }
    const candidate = floor.entities.find((entity) => entity.id === selection.id);
    if (!candidate || candidate.type !== "skylight") {
      return null;
    }
    return candidate;
  }, [floor.entities, state.selection]);

  const selectedWindowEntity = useMemo(() => {
    const selection = state.selection;
    if (selection.kind !== "entity") {
      return null;
    }
    const candidate = floor.entities.find((entity) => entity.id === selection.id);
    if (!candidate || (candidate.type !== "window" && !isSlidingDoor(candidate))) {
      return null;
    }
    return candidate;
  }, [floor.entities, state.selection]);

  const rectangleGuideGroups = useMemo(() => {
    const rectangles: RectWithId[] = floor.entities
      .filter((entity) => entity.type === "rectangle")
      .map((entity) => {
        const rect = rectBoundsFromEntity(entity);
        return {
          id: entity.id,
          ...rect,
        };
      });

    return buildRectangleGuideGroups(rectangles);
  }, [floor.entities]);

  const linearMarkerOccluders = useMemo<LinearMarkerOccluder[]>(() => {
    const occluders: LinearMarkerOccluder[] = [];
    for (const entity of floor.entities) {
      if (entity.type !== "rectangle") {
        continue;
      }

      if (isBumpOutRectangle(entity)) {
        const points = getBumpOutWorldPoints(entity);
        if (points.length < 3) {
          continue;
        }
        occluders.push({
          type: "polygon",
          points,
          bounds: polygonBounds(points),
        });
        continue;
      }

      const rect = rectBoundsFromEntity(entity);
      occluders.push({ type: "rect", ...rect });
    }
    return occluders;
  }, [floor.entities]);

  const conditionedConnectedEdgeRanges = useMemo(
    () => buildConditionedConnectedEdgeRanges(rectangleEntities),
    [rectangleEntities],
  );

  const sharedCeilingOverlayPlacement = useMemo(
    () => buildSharedCeilingOverlayPlacement(rectangleEntities),
    [rectangleEntities],
  );

  // Rectangles too small for their labels get a labelled box outside the structure with a leader line.
  const smallRectangleLabels = useMemo(
    () =>
      rectangleEntities.flatMap((entity) => {
        const { input } = rectangleLabelInputs(entity, sharedCeilingOverlayPlacement);
        if (planRectangleLabels(input).mode !== "outside") {
          return [];
        }
        const rect = rectBoundsFromEntity(entity);
        return [{ id: entity.id, x: rect.x, y: rect.y, width: rect.width, height: rect.height,
          areaText: input.areaText, dimensionsText: input.dimensionsText, name: input.name }];
      }),
    [rectangleEntities, sharedCeilingOverlayPlacement],
  );
  const [outsideLabelObstacles, setOutsideLabelObstacles] = useState<LabelObstacle[]>([]);
  // Measure everything drawn on the floor (linear feet lines, opening labels, utilities...) in feet so the
  // outside boxes can stay clear of all of it.
  useLayoutEffect(() => {
    const svg = svgRef.current;
    const scene = svg?.querySelector<SVGGElement>(":scope > g");
    if (!svg || !scene || smallRectangleLabels.length === 0) {
      setOutsideLabelObstacles((current) => (current.length ? [] : current));
      return;
    }
    const origin = svg.getBoundingClientRect();
    const camera = state.camera;
    const measured: LabelObstacle[] = [];
    for (const element of scene.querySelectorAll("line, text, rect, path, circle, ellipse, polygon, polyline, image")) {
      if (
        element.closest(".rect-outside-labels, .workspace-floorplan-ghost, defs, mask, clipPath, pattern") ||
        (element.tagName === "line" && (element.parentNode as Element | null) === scene)
      ) {
        continue;
      }
      const box = element.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) {
        continue;
      }
      measured.push({
        x: (box.left - origin.left - camera.x) / camera.zoom,
        y: (box.top - origin.top - camera.y) / camera.zoom,
        width: box.width / camera.zoom,
        height: box.height / camera.zoom,
      });
    }
    setOutsideLabelObstacles(measured);
    // Camera changes only move the view; element positions in feet are unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smallRectangleLabels, floor.entities, floor.wallPoints, floor.wallSegments]);
  const outsideRectangleLabels = useMemo(() => {
    if (!smallRectangleLabels.length) {
      return [];
    }
    const bounds = rectangleEntities.map(rectBoundsFromEntity);
    return placeOutsideLabels(
      smallRectangleLabels,
      {
        minX: Math.min(...bounds.map((rect) => rect.x)),
        minY: Math.min(...bounds.map((rect) => rect.y)),
        maxX: Math.max(...bounds.map((rect) => rect.x + rect.width)),
        maxY: Math.max(...bounds.map((rect) => rect.y + rect.height)),
      },
      outsideLabelObstacles,
    );
  }, [smallRectangleLabels, rectangleEntities, outsideLabelObstacles]);

  const selectedEditableEntity = useMemo(() => {
    const selection = state.selection;
    if (selection.kind !== "entity") {
      return null;
    }
    const candidate = floor.entities.find((entity) => entity.id === selection.id);
    const editable =
      candidate &&
      (candidate.type === "rectangle" ||
        candidate.type === "text" ||
        candidate.type === "window" ||
        candidate.type === "skylight" ||
        candidate.type === "door" ||
        isUtilityEntityType(candidate.type));
    if (!editable || !candidate) {
      return null;
    }
    return candidate;
  }, [floor.entities, state.selection]);

  const sliderZoomTargetWorld = useMemo<Point | null>(() => {
    if (state.selection.kind === "entity") {
      const selectedEntityId = state.selection.id;
      const selected = floor.entities.find((entity) => entity.id === selectedEntityId);
      if (selected) {
        const selectedBounds = getEntityWorldBounds(selected);
        if (selectedBounds) {
          return {
            x: (selectedBounds.minX + selectedBounds.maxX) / 2,
            y: (selectedBounds.minY + selectedBounds.maxY) / 2,
          };
        }
      }
    }

    let objectBounds: WorldBounds | null = null;
    for (const entity of floor.entities) {
      const entityBounds = getEntityWorldBounds(entity);
      if (entityBounds) {
        objectBounds = expandBounds(objectBounds, entityBounds);
      }
    }

    if (!objectBounds) {
      return null;
    }

    return {
      x: (objectBounds.minX + objectBounds.maxX) / 2,
      y: (objectBounds.minY + objectBounds.maxY) / 2,
    };
  }, [floor.entities, state.selection]);

  const frameTargetBounds = useMemo(() => {
    let bounds: WorldBounds | null = null;

    for (const entity of floor.entities) {
      const entityBounds = getEntityWorldBounds(entity);
      if (entityBounds) {
        bounds = expandBounds(bounds, entityBounds);
      }
    }

    for (const point of floor.wallPoints) {
      bounds = expandBounds(bounds, {
        minX: point.x - 0.6,
        minY: point.y - 0.6,
        maxX: point.x + 0.6,
        maxY: point.y + 0.6,
      });
    }

    for (const segment of floor.wallSegments) {
      const start = pointById.get(segment.startPointId);
      const end = pointById.get(segment.endPointId);
      if (!start || !end) {
        continue;
      }
      bounds = expandBounds(bounds, {
        minX: Math.min(start.x, end.x),
        minY: Math.min(start.y, end.y),
        maxX: Math.max(start.x, end.x),
        maxY: Math.max(start.y, end.y),
      });
    }

    const markerBounds = getGuideWorldBounds(rectangleGuideGroups);
    if (markerBounds) {
      bounds = expandBounds(bounds, markerBounds);
    }

    return bounds;
  }, [floor.entities, floor.wallPoints, floor.wallSegments, pointById, rectangleGuideGroups]);

  const worldViewport = useMemo(() => {
    const width = viewportSize.width || svgRef.current?.clientWidth || 1200;
    const height = viewportSize.height || svgRef.current?.clientHeight || 800;
    const topLeft = screenToWorld({ x: 0, y: 0 }, state.camera);
    const bottomRight = screenToWorld({ x: width, y: height }, state.camera);
    return {
      minX: Math.floor(topLeft.x) - 2,
      maxX: Math.ceil(bottomRight.x) + 2,
      minY: Math.floor(topLeft.y) - 2,
      maxY: Math.ceil(bottomRight.y) + 2,
    };
  }, [state.camera, viewportSize.height, viewportSize.width]);

  const verticalGridLines = useMemo(() => {
    const lines: number[] = [];
    for (let x = worldViewport.minX; x <= worldViewport.maxX; x += 1) {
      lines.push(x);
    }
    return lines;
  }, [worldViewport.maxX, worldViewport.minX]);

  const horizontalGridLines = useMemo(() => {
    const lines: number[] = [];
    for (let y = worldViewport.minY; y <= worldViewport.maxY; y += 1) {
      lines.push(y);
    }
    return lines;
  }, [worldViewport.maxY, worldViewport.minY]);

  useEffect(() => {
    if (initializedViewRef.current) {
      return;
    }
    const workspace = svgRef.current;
    if (!workspace) {
      return;
    }

    const targetCellsWide = 80;
    const nextZoom = clamp(workspace.clientWidth / targetCellsWide, MIN_ZOOM, MAX_ZOOM);
    dispatch({ type: "SET_CAMERA", camera: { zoom: nextZoom } });
    initializedViewRef.current = true;
  }, [dispatch]);

  useEffect(() => {
    const workspace = svgRef.current;
    if (!workspace) {
      return;
    }

    const updateSize = () => {
      setViewportSize({ width: workspace.clientWidth, height: workspace.clientHeight });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(workspace);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      const isDeleteKey = event.key === "Delete" || event.key === "Backspace";

      const inputType =
        tagName === "input"
          ? String((target as HTMLInputElement | null)?.type ?? "").toLowerCase()
          : "";
      const isTextEntryField =
        Boolean(target?.isContentEditable) ||
        tagName === "textarea" ||
        (tagName === "input" && (
          inputType === "" ||
          inputType === "text" ||
          inputType === "search" ||
          inputType === "email" ||
          inputType === "url" ||
          inputType === "tel" ||
          inputType === "password" ||
          inputType === "number"
        ));

      if (isDeleteKey && utilityLabelModalState?.entityId && !isTextEntryField) {
        event.preventDefault();
        selectionEditSessionRef.current = null;
        setCollapsedSelectionPanelEntityId(null);
        setUtilityLabelModalState(null);
        dispatch({ type: "REMOVE_ENTITY", entityId: utilityLabelModalState.entityId });
        dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
        return;
      }

      if (isTextEntryField) {
        return;
      }

      if (isDeleteKey) {
        if (state.selection.kind === "entity") {
          const selectedEntityId = state.selection.id;
          const selectedEntity = floor.entities.find((entity) => entity.id === selectedEntityId);
          if (selectedEntity && isUtilityEntityType(selectedEntity.type)) {
            event.preventDefault();
            selectionEditSessionRef.current = null;
            setCollapsedSelectionPanelEntityId(null);
            setUtilityLabelModalState(null);
            dispatch({ type: "REMOVE_ENTITY", entityId: selectedEntity.id });
            dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
            return;
          }
        }
        event.preventDefault();
        dispatch({ type: "DELETE_SELECTION" });
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          dispatch({ type: "REDO" });
        } else {
          dispatch({ type: "UNDO" });
        }
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        dispatch({ type: "REDO" });
      }
      if (event.key === "Escape") {
        dispatch({ type: "CLEAR_WALL_DRAFT" });
        dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
        setDraftEntity(null);
        if (interactionRef.current.type === "drag-cape-cod-divider") {
          const pointerId = interactionRef.current.pointerId;
          finishInteraction();
          if (pointerId !== null && svgRef.current?.hasPointerCapture(pointerId)) {
            svgRef.current.releasePointerCapture(pointerId);
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dispatch, floor.entities, state.selection, utilityLabelModalState?.entityId]);

  useEffect(() => {
    if (state.activeTool !== "door" && state.activeTool !== "window" && state.activeTool !== "bumpout") {
      setOpeningPlacementPreview(null);
    }
  }, [state.activeTool]);

  useEffect(() => {
    const previous = previousActiveToolRef.current;
    if (state.activeTool === "bumpout" && previous !== "bumpout") {
      setBumpOutModalState({
        initialFlats: bumpOutConfig.flats,
        initialLongEdgeFt: bumpOutConfig.longEdgeFt,
      });
    }
    previousActiveToolRef.current = state.activeTool;
  }, [bumpOutConfig.flats, bumpOutConfig.longEdgeFt, state.activeTool]);

  const getEventWorld = (event: { clientX: number; clientY: number }): Point => {
    const rect = svgRef.current?.getBoundingClientRect();
    const screen = {
      x: event.clientX - (rect?.left ?? 0),
      y: event.clientY - (rect?.top ?? 0),
    };
    return snapPointToGrid(screenToWorld(screen, state.camera));
  };

  const getTouchScreenPoint = (event: { clientX: number; clientY: number }): Point => {
    const rect = svgRef.current?.getBoundingClientRect();
    return {
      x: event.clientX - (rect?.left ?? 0),
      y: event.clientY - (rect?.top ?? 0),
    };
  };

  const clearLongPress = () => {
    if (longPressRef.current.timer) {
      clearTimeout(longPressRef.current.timer);
    }
    longPressRef.current = {
      timer: null,
      pointerId: null,
      entityId: null,
      startScreen: { x: 0, y: 0 },
      fired: false,
    };
  };

  const getRectangleModalInitialValues = (entity: MapEntity): RectangleModalInitialValues => ({
    label: entity.label ?? "",
    widthFt: Math.max(1, Math.round(Math.abs(entity.width))),
    heightFt: Math.max(1, Math.round(Math.abs(entity.height))),
    color: String(entity.metadata.color ?? "BLUE").toUpperCase(),
    unconditioned: Boolean(entity.metadata.unconditioned),
    ceilingType: entity.metadata.ceilingType ?? "standard",
    standardHeightFt: Number(entity.metadata.standardHeightFt ?? 8),
    lowHeightFt: Number(entity.metadata.lowHeightFt ?? 8),
    highHeightFt: Number(entity.metadata.highHeightFt ?? 12),
  });

  const getDefaultWindowSize = () => {
    const widthFt = Math.max(1, Math.round(Number(state.project.metadata.windowDefaultWidthFt ?? 3)));
    const heightFt = Math.max(1, Math.round(Number(state.project.metadata.windowDefaultHeightFt ?? 4)));
    return { widthFt, heightFt };
  };

  const getDefaultDoorKind = (): DoorKind => {
    const value = String(state.project.metadata.doorDefaultType ?? "single").toLowerCase();
    if (value === "double" || value === "sliding") {
      return value;
    }
    return "single";
  };

  const openCreateRectangleModal = (anchor: Point) => {
    const getNewRectangleDefaultsForActiveFloor = (): RectangleModalInitialValues => {
      if (activeFloorPreset === "ATTIC") {
        return {
          ...DEFAULT_RECTANGLE_MODAL_VALUES,
          label: "FLAT",
          color: "RED",
          unconditioned: false,
          ceilingType: "standard",
          standardHeightFt: 8,
          lowHeightFt: 8,
          highHeightFt: 12,
        };
      }

      if (activeFloorPreset === "BASEMENT_CRAWLSPACE") {
        return {
          ...DEFAULT_RECTANGLE_MODAL_VALUES,
          label: "BASEMENT",
          color: floor.unconditioned ? "RED" : "BLUE",
          unconditioned: false,
          ceilingType: "standard",
          standardHeightFt: 8,
          lowHeightFt: 8,
          highHeightFt: 12,
        };
      }

      return DEFAULT_RECTANGLE_MODAL_VALUES;
    };

    const initialValues: RectangleModalInitialValues = getNewRectangleDefaultsForActiveFloor();

    setRectangleModalState({
      mode: "create",
      anchor: { x: Math.round(anchor.x), y: Math.round(anchor.y) },
      initialValues,
    });
  };

  const startRectangleCanvasLongPress = (pointerId: number, anchor: Point, startScreen: Point) => {
    clearLongPress();
    longPressRef.current.pointerId = pointerId;
    longPressRef.current.entityId = null;
    longPressRef.current.startScreen = startScreen;
    longPressRef.current.fired = false;
    longPressRef.current.timer = setTimeout(() => {
      longPressRef.current.fired = true;
      setDraftEntity(null);
      dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
      finishInteraction();
      openCreateRectangleModal(anchor);
      clearLongPress();
    }, 520);
  };

  const openCreateTextModal = (anchor: Point) => {
    setTextModalState({
      mode: "create",
      anchor: { x: Math.round(anchor.x), y: Math.round(anchor.y) },
      initialValues: DEFAULT_TEXT_MODAL_VALUES,
    });
  };

  const openEditTextModal = (entity: MapEntity) => {
    if (entity.type !== "text") {
      return;
    }

    setTextModalState({
      mode: "edit",
      anchor: { x: Math.round(entity.x), y: Math.round(entity.y) },
      entityId: entity.id,
      initialValues: {
        text: (entity.label || "").toUpperCase(),
        color: String(entity.metadata.color ?? "WHITE").toUpperCase(),
        size: getTextSize(entity),
      },
    });
  };

  const openWindowSizeModal = (entity: MapEntity) => {
    if (entity.type !== "window" && entity.type !== "skylight") {
      return;
    }
    setWindowModalState({
      entityId: entity.id,
      title: entity.type === "skylight" ? "SKYLIGHT" : "WINDOW",
      initialWidthFt: Math.max(1, Math.round(Math.abs(entity.width))),
      initialHeightFt: Math.max(1, Math.round(Math.abs(entity.height))),
      ...(entity.type === "window" ? { initialGlazing: windowGlazing(entity), initialFrame: windowFrame(entity) } : {}),
    });
  };

  const openSlidingDoorModal = (entity: MapEntity) => {
    if (!isSlidingDoor(entity)) {
      return;
    }
    setSlidingDoorModalState({
      entityId: entity.id,
      initialWidthFt: Math.max(1, Math.round(Math.abs(entity.width))),
      initialHeightFt: Math.max(1, Math.round(Math.abs(entity.height))),
    });
  };

  const openDoorModal = (entity: MapEntity) => {
    if (entity.type !== "door") {
      return;
    }
    const kind = getDoorKind(entity);
    if (kind === "sliding") {
      openSlidingDoorModal(entity);
      return;
    }
    setDoorModalState({
      entityId: entity.id,
      kind,
      initialWidthFt: Math.max(1, Math.round(Math.abs(entity.width))),
      initialHeightFt: Math.max(1, Math.round(Math.abs(entity.height))),
      initialMirrored: Boolean(entity.metadata.mirrored),
      initialDoorType: doorType(entity) ?? "",
      initialGlassCoverage: doorGlassCoverage(entity) ?? "",
    });
  };

  const openUtilityLabelModal = (entity: MapEntity) => {
    if (!isUtilityEntityType(entity.type)) {
      return;
    }
    setUtilityLabelModalState({
      entityId: entity.id,
      utilityType: entity.type,
      initialText: entity.label ?? "",
      initialColor: String(entity.metadata.color ?? "WHITE").toUpperCase(),
    });
  };

  const closeSelectionPanels = () => {
    setRectangleModalState((current) => (current?.mode === "edit" ? null : current));
    setTextModalState((current) => (current?.mode === "edit" ? null : current));
    setDoorModalState(null);
    setSlidingDoorModalState(null);
    setWindowModalState(null);
    setUtilityLabelModalState(null);
  };

  const collapseSelectionPanel = () => {
    const targetId =
      selectedEditableEntity?.id ??
      activeSelectionPanelEntityId;
    if (!targetId) {
      return;
    }
    setCollapsedSelectionPanelEntityId(targetId);
    closeSelectionPanels();
  };

  const beginSelectionEditSession = (entity: MapEntity) => {
    selectionEditSessionRef.current = {
      entityId: entity.id,
      floorId: floor.id,
      projectSnapshot: state.project,
      historyPastLength: state.historyPast.length,
      historyFutureSnapshot: [...state.historyFuture],
    };
  };

  const clearSelectionEditSession = () => {
    selectionEditSessionRef.current = null;
  };

  const hasActiveSelectionEditSessionFor = (entityId: string): boolean => {
    const session = selectionEditSessionRef.current;
    return Boolean(session && session.entityId === entityId && session.floorId === floor.id);
  };

  const commitSelectionFocusMode = () => {
    const session = selectionEditSessionRef.current;
    if (session && session.floorId === floor.id) {
      dispatch({
        type: "COMMIT_ACTIVE_FLOOR_ENTITY_EDITS",
        projectSnapshot: session.projectSnapshot,
        historyPastLength: session.historyPastLength,
      });
    }

    clearSelectionEditSession();
    setCollapsedSelectionPanelEntityId(null);
    dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
    closeSelectionPanels();
  };

  const cancelSelectionFocusMode = () => {
    const session = selectionEditSessionRef.current;
    clearSelectionEditSession();
    setCollapsedSelectionPanelEntityId(null);
    dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
    closeSelectionPanels();

    if (session && session.floorId === floor.id) {
      dispatch({
        type: "CANCEL_ACTIVE_FLOOR_ENTITY_EDITS",
        projectSnapshot: session.projectSnapshot,
        historyPastLength: session.historyPastLength,
        historyFuture: session.historyFutureSnapshot,
      });
    }
  };

  const openEntityEditModal = (entity: MapEntity) => {
    const activeSession = selectionEditSessionRef.current;
    if (!activeSession || activeSession.entityId !== entity.id || activeSession.floorId !== floor.id) {
      beginSelectionEditSession(entity);
    }

    setCollapsedSelectionPanelEntityId(null);

    closeSelectionPanels();

    if (entity.type === "rectangle") {
      openEditRectangleModal(entity);
      return;
    }
    if (entity.type === "text") {
      openEditTextModal(entity);
      return;
    }
    if (entity.type === "window") {
      openWindowSizeModal(entity);
      return;
    }
    if (entity.type === "skylight") {
      openWindowSizeModal(entity);
      return;
    }
    if (entity.type === "door") {
      openDoorModal(entity);
      return;
    }
    if (isUtilityEntityType(entity.type)) {
      openUtilityLabelModal(entity);
    }
  };

  const activeSelectionPanelEntityId = (() => {
    if (rectangleModalState?.mode === "edit" && rectangleModalState.entityId) {
      return rectangleModalState.entityId;
    }
    if (textModalState?.mode === "edit" && textModalState.entityId) {
      return textModalState.entityId;
    }
    if (doorModalState?.entityId) {
      return doorModalState.entityId;
    }
    if (slidingDoorModalState?.entityId) {
      return slidingDoorModalState.entityId;
    }
    if (windowModalState?.entityId) {
      return windowModalState.entityId;
    }
    if (utilityLabelModalState?.entityId) {
      return utilityLabelModalState.entityId;
    }
    return null;
  })();

  const activeBumpOutHostEdge = useMemo<RectEdge | null>(() => {
    if (rectangleModalState?.mode !== "edit" || !rectangleModalState.entityId) {
      return null;
    }
    const candidate = floor.entities.find((entity) => entity.id === rectangleModalState.entityId);
    if (!candidate || !isBumpOutRectangle(candidate)) {
      return null;
    }
    return (candidate.metadata.hostEdge as RectEdge | undefined) ?? "top";
  }, [floor.entities, rectangleModalState]);

  const hasCreateStyleModalOpen =
    rectangleModalState?.mode === "create" ||
    textModalState?.mode === "create" ||
    bumpOutModalState !== null;

  useLayoutActivity(integration, "workspace", () =>
    interactionRef.current.type !== "none" ||
    selectionEditSessionRef.current !== null ||
    hasCreateStyleModalOpen, state.project);

  useEffect(() => {
    if (hasCreateStyleModalOpen) {
      return;
    }

    if (!selectedEditableEntity) {
      const session = selectionEditSessionRef.current;
      if (session && session.floorId === floor.id) {
        dispatch({
          type: "COMMIT_ACTIVE_FLOOR_ENTITY_EDITS",
          projectSnapshot: session.projectSnapshot,
          historyPastLength: session.historyPastLength,
        });
      }
      clearSelectionEditSession();
      setCollapsedSelectionPanelEntityId(null);
      if (activeSelectionPanelEntityId !== null) {
        closeSelectionPanels();
      }
      return;
    }

    if (collapsedSelectionPanelEntityId === selectedEditableEntity.id) {
      return;
    }

    if (activeSelectionPanelEntityId === selectedEditableEntity.id) {
      return;
    }

    openEntityEditModal(selectedEditableEntity);
  }, [
    activeSelectionPanelEntityId,
    bumpOutModalState,
    collapsedSelectionPanelEntityId,
    dispatch,
    floor.id,
    hasCreateStyleModalOpen,
    selectedEditableEntity,
  ]);

  const resolveBumpOutRectFromModal = (
    existing: MapEntity,
    nextWidthFt: number,
    nextHeightFt: number,
  ): RectBounds => {
    const sourceRect = rectBoundsFromEntity(existing);
    const hostRectId = existing.metadata.hostRectId as string | undefined;
    const hostEdge = (existing.metadata.hostEdge as RectEdge | undefined) ?? "top";
    const hostEntity =
      hostRectId
        ? floor.entities.find(
            (entity) =>
              entity.id === hostRectId &&
              entity.type === "rectangle" &&
              !isBumpOutRectangle(entity),
          )
        : null;

    if (!hostEntity) {
      return {
        x: sourceRect.x,
        y: sourceRect.y,
        width: Math.max(1, Math.round(nextWidthFt)),
        height: Math.max(1, Math.round(nextHeightFt)),
      };
    }

    const hostRect = rectBoundsFromEntity(hostEntity);
    const flats = getBumpOutFlats(existing);
    const limits = getBumpOutStyleSizeLimits(flats);
    const horizontalHost = hostEdge === "top" || hostEdge === "bottom";

    if (horizontalHost) {
      const minLong = Math.max(1, Math.min(limits.minLong, Math.round(hostRect.width)));
      const long = clampValue(Math.max(1, Math.round(nextWidthFt)), minLong, Math.round(hostRect.width));
      const depth = Math.max(limits.minDepth, Math.round(nextHeightFt));
      const currentCenterX = sourceRect.x + sourceRect.width / 2;
      const x = Math.round(clampValue(currentCenterX - long / 2, hostRect.x, hostRect.x + hostRect.width - long));
      const y = hostEdge === "top" ? Math.round(hostRect.y - depth) : Math.round(hostRect.y + hostRect.height);
      return {
        x,
        y,
        width: long,
        height: depth,
      };
    }

    const minLong = Math.max(1, Math.min(limits.minLong, Math.round(hostRect.height)));
    const long = clampValue(Math.max(1, Math.round(nextHeightFt)), minLong, Math.round(hostRect.height));
    const depth = Math.max(limits.minDepth, Math.round(nextWidthFt));
    const currentCenterY = sourceRect.y + sourceRect.height / 2;
    const y = Math.round(clampValue(currentCenterY - long / 2, hostRect.y, hostRect.y + hostRect.height - long));
    const x = hostEdge === "left" ? Math.round(hostRect.x - depth) : Math.round(hostRect.x + hostRect.width);
    return {
      x,
      y,
      width: depth,
      height: long,
    };
  };

  const bumpOutModalHandle = (hostEdge: RectEdge, longChanged: boolean, depthChanged: boolean): ResizeHandle => {
    if (hostEdge === "top") {
      if (longChanged && depthChanged) {
        return "ne";
      }
      if (depthChanged) {
        return "n";
      }
      return "e";
    }
    if (hostEdge === "bottom") {
      if (longChanged && depthChanged) {
        return "se";
      }
      if (depthChanged) {
        return "s";
      }
      return "e";
    }
    if (hostEdge === "left") {
      if (longChanged && depthChanged) {
        return "sw";
      }
      if (depthChanged) {
        return "w";
      }
      return "s";
    }
    if (longChanged && depthChanged) {
      return "se";
    }
    if (depthChanged) {
      return "e";
    }
    return "s";
  };

  const tryPlaceDoorOrWindow = (
    type: "door" | "window",
    world: Point,
    requestedDoorKind?: DoorKind,
    maxSnapDistance = OPENING_PLACEMENT_SNAP_THRESHOLD,
  ): MapEntity | null => {
    const snap =
      type === "window"
        ? nearestWindowHostEdge(world, rectangleEntities, conditionedConnectedEdgeRanges.carveById)
        : nearestRectangleEdge(world, rectangleEntities);
    if (!snap || snap.distance > maxSnapDistance) {
      return null;
    }

    const entity = createEntityFromTool(type, Math.round(snap.x), Math.round(snap.y));
    if (type === "door") {
      const kind = requestedDoorKind ?? "single";
      entity.metadata.doorKind = kind;
      entity.width =
        kind === "double"
          ? DOUBLE_DOOR_DEFAULT_WIDTH
          : kind === "sliding"
            ? SLIDING_DOOR_DEFAULT_WIDTH
            : SINGLE_DOOR_DEFAULT_WIDTH;
      entity.height = kind === "sliding" ? SLIDING_DOOR_DEFAULT_HEIGHT : DOOR_DEFAULT_HEIGHT;
      entity.label = "";
      if (kind === "sliding") {
        entity.metadata.doorType = SLIDING_DOOR_TYPE;
        entity.metadata.doorGlassCoverage = SLIDING_DOOR_GLASS_COVERAGE;
      }
    } else {
      const defaults = getDefaultWindowSize();
      entity.width = defaults.widthFt;
      entity.height = defaults.heightFt;
      entity.label = "";
      // The defaults apply to windows placed from now on; windows already on the map keep their own properties.
      const properties = windowDefaults(state.project);
      entity.metadata.windowGlazing = properties.glazing;
      entity.metadata.windowFrame = properties.frame;
    }

    const isBumpOutHost = rectangleEntities.some((item) => item.id === snap.rectId && isBumpOutRectangle(item));
    entity.rotation =
      type === "window" && isBumpOutHost && typeof snap.segmentAngleDeg === "number"
        ? snap.segmentAngleDeg
        : edgeRotation(snap.edge);
    entity.metadata.hostRectId = snap.rectId;
    entity.metadata.edge = snap.edge;
    if (type === "window" && isBumpOutHost && typeof snap.segmentIndex === "number") {
      entity.metadata.bumpOutSegmentIndex = snap.segmentIndex;
    }
    entity.metadata.flipped = false;
    entity.metadata.mirrored = false;

    const doorKind = entity.type === "door" ? getDoorKind(entity) : null;
    const lockedPosition =
      type === "window" || doorKind === "sliding"
        ? lockWindowCenterToHostEdge({ x: snap.x, y: snap.y }, entity, rectangleEntities)
        : lockWindowPointToHostEdge({ x: snap.x, y: snap.y }, entity, rectangleEntities);

    const resolvedPosition = resolveOpeningPositionWithoutOverlap(
      entity,
      lockedPosition,
      floor.entities,
      rectangleEntities,
      entity.id,
      conditionedConnectedEdgeRanges.carveById,
    );
    if (!resolvedPosition) {
      return null;
    }

    entity.x = resolvedPosition.x;
    entity.y = resolvedPosition.y;

    return entity;
  };

  const openEditRectangleModal = (entity: MapEntity) => {
    setRectangleModalState({
      mode: "edit",
      anchor: { x: entity.x, y: entity.y },
      entityId: entity.id,
      initialValues: getRectangleModalInitialValues(entity),
    });
  };

  const startPinchGestureIfReady = () => {
    if (touchPointsRef.current.size !== 2) {
      return;
    }
    if (!pinchGestureRef.current.active) {
      clearLongPress();
      setDraftEntity(null);
      dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
      if (interactionRef.current.pointerId !== null) {
        svgRef.current?.releasePointerCapture(interactionRef.current.pointerId);
      }
      interactionRef.current = {
        type: "none",
        pointerId: null,
        startScreen: { x: 0, y: 0 },
        startWorld: { x: 0, y: 0 },
      };
    }
    const points = [...touchPointsRef.current.values()];
    const a = points[0];
    const b = points[1];
    const startDistance = Math.hypot(b.x - a.x, b.y - a.y);
    if (startDistance <= 0) {
      return;
    }
    const midpointScreen = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    pinchGestureRef.current = {
      active: true,
      startDistance,
      startZoom: state.camera.zoom,
      anchorWorld: screenToWorld(midpointScreen, state.camera),
    };
  };

  const maybeApplyPinchGesture = (): boolean => {
    if (touchPointsRef.current.size !== 2 || !pinchGestureRef.current.active) {
      return false;
    }

    const points = [...touchPointsRef.current.values()];
    const a = points[0];
    const b = points[1];
    const currentDistance = Math.hypot(b.x - a.x, b.y - a.y);
    if (currentDistance <= 0) {
      return true;
    }

    const midpointScreen = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const scale = currentDistance / pinchGestureRef.current.startDistance;
    const nextZoom = clamp(pinchGestureRef.current.startZoom * scale, MIN_ZOOM, MAX_ZOOM);
    const nextCameraX = midpointScreen.x - pinchGestureRef.current.anchorWorld.x * nextZoom;
    const nextCameraY = midpointScreen.y - pinchGestureRef.current.anchorWorld.y * nextZoom;

    queueSetCamera({
      x: nextCameraX,
      y: nextCameraY,
      zoom: nextZoom,
    });
    return true;
  };

  const registerTouchPointer = (event: {
    pointerType: string;
    pointerId: number;
    clientX: number;
    clientY: number;
  }): boolean => {
    if (event.pointerType !== "touch") {
      return false;
    }
    touchPointsRef.current.set(event.pointerId, getTouchScreenPoint(event));
    svgRef.current?.setPointerCapture(event.pointerId);
    startPinchGestureIfReady();
    return touchPointsRef.current.size >= 2;
  };

  const beginPan = (
    event: ReactPointerEvent<SVGElement>,
    options?: { tapAction?: InteractionState["tapAction"] },
  ) => {
    interactionRef.current = {
      type: "pan",
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startScreen: { x: event.clientX, y: event.clientY },
      startWorld: getEventWorld(event),
      dragStarted: false,
      tapAction: options?.tapAction,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const handleBackgroundDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    setOpeningPlacementPreview(null);
    setHoveredSmartGuideEntityId(null);

    if (event.pointerType === "touch" || event.pointerType === "pen") {
      event.preventDefault();
    }

    if (registerTouchPointer(event)) {
      return;
    }

    if (event.button === 1 || event.button === 2 || event.altKey) {
      event.preventDefault();
      beginPan(event);
      return;
    }

    const world = getEventWorld(event);
    setHoverWorld(world);

    if (state.activeTool === "rectangle") {
      const selection = state.selection;
      const selectedRectangleId =
        selection.kind === "entity" &&
        floor.entities.some((candidate) => candidate.id === selection.id && candidate.type === "rectangle")
          ? selection.id
          : null;
      const drawStartRectangles = selectedRectangleId
        ? rectangleEntities.filter((candidate) => candidate.id !== selectedRectangleId)
        : rectangleEntities;
      const nearestEdge = nearestRectangleEdge(world, drawStartRectangles);
      const nearEligibleEdge = Boolean(nearestEdge && nearestEdge.distance <= RECT_DRAW_START_EDGE_SNAP_THRESHOLD);
      const containingRectangle = findRectangleContainingPoint(world, rectangleEntities);
      if (containingRectangle && !nearEligibleEdge) {
        return;
      }

      const baseStart = snapPointToGrid(world);
      const snappedStart = nearEligibleEdge && nearestEdge
        ? { x: Math.round(nearestEdge.x), y: Math.round(nearestEdge.y) }
        : snapRectangleStartToNearbyEdge(baseStart, drawStartRectangles);
      const nextEntity = createEntityFromTool("rectangle", snappedStart.x, snappedStart.y);
      const rectangleDefaults =
        activeFloorPreset === "ATTIC"
          ? {
              label: "FLAT",
              color: "RED",
              unconditioned: false,
              ceilingType: "standard" as const,
              standardHeightFt: 8,
              lowHeightFt: 8,
              highHeightFt: 12,
            }
          : activeFloorPreset === "BASEMENT_CRAWLSPACE"
            ? {
                label: "BASEMENT",
                color: floor.unconditioned ? "RED" : "BLUE",
                unconditioned: false,
                ceilingType: "standard" as const,
                standardHeightFt: 8,
                lowHeightFt: 8,
                highHeightFt: 12,
              }
            : {
                label: "",
                color: "BLUE",
                unconditioned: false,
                ceilingType: "standard" as const,
                standardHeightFt: 8,
                lowHeightFt: 8,
                highHeightFt: 12,
              };
      nextEntity.label = rectangleDefaults.label;
      nextEntity.metadata = {
        ...nextEntity.metadata,
        color: rectangleDefaults.color,
        unconditioned: rectangleDefaults.unconditioned,
        ceilingType: rectangleDefaults.ceilingType,
        standardHeightFt: rectangleDefaults.standardHeightFt,
        lowHeightFt: rectangleDefaults.lowHeightFt,
        highHeightFt: rectangleDefaults.highHeightFt,
      };
      nextEntity.width = 1;
      nextEntity.height = 1;

      startRectangleCanvasLongPress(
        event.pointerId,
        snappedStart,
        { x: event.clientX, y: event.clientY },
      );

      interactionRef.current = {
        type: "draw-rect",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startScreen: { x: event.clientX, y: event.clientY },
        startWorld: snappedStart,
        entitySnapshot: nextEntity,
        sourceRectangleId: undefined,
        dragStarted: false,
      };
      svgRef.current?.setPointerCapture(event.pointerId);
      return;
    }

    if (state.activeTool === "text") {
      openCreateTextModal(world);
      return;
    }

    if (state.activeTool === "bumpout") {
      const snap = nearestRectangleEdge(world, bumpOutHostRectangles);
      if (!snap || snap.distance > BUMPOUT_EDGE_SNAP_THRESHOLD) {
        return;
      }
      if (isSnapOnConnectedEdge(snap, conditionedConnectedEdgeRanges.carveById)) {
        return;
      }
      const hostRect = bumpOutHostRectangles.find((candidate) => candidate.id === snap.rectId);
      if (!hostRect) {
        return;
      }
      const placed = createBumpOutFromEdge(
        snap,
        rectBoundsFromEntity(hostRect),
        bumpOutConfig.flats,
        bumpOutConfig.longEdgeFt,
      );
      if (doesBumpOutIntersectAny(placed, rectangleEntities)) {
        return;
      }
      dispatch({ type: "UPSERT_ENTITY", entity: placed });
      dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
      maybeAutoReturnToSelect("bumpout");
      return;
    }

    if (state.activeTool === "select") {
      if (event.pointerType === "touch") {
        beginPan(event, { tapAction: "deselect-empty" });
      } else {
        dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
        beginPan(event);
      }
      return;
    }

    if (state.activeTool === "wall") {
      const draftId = state.wallDraftPointId;
      const draftPoint = draftId ? pointById.get(draftId) : undefined;

      const nearExisting = floor.wallPoints.find((point) => distance(point, world) <= 0.75);
      const targetPoint = nearExisting ?? createWallPoint(world.x, world.y);

      if (!nearExisting) {
        dispatch({ type: "ADD_WALL_POINT", point: targetPoint });
      }

      if (!draftPoint) {
        dispatch({ type: "START_WALL_DRAFT", pointId: targetPoint.id });
        dispatch({ type: "SET_SELECTION", selection: { kind: "wallPoint", id: targetPoint.id } });
        return;
      }

      const constrained = constrainOrthogonal(draftPoint, targetPoint);
      let nextPoint = targetPoint;
      if (targetPoint.id !== draftPoint.id) {
        if (!nearExisting) {
          nextPoint = { ...targetPoint, ...snapPointToGrid(constrained) };
          dispatch({ type: "MOVE_WALL_POINT", pointId: targetPoint.id, x: nextPoint.x, y: nextPoint.y });
        }

        if (nearExisting) {
          dispatch({ type: "MOVE_WALL_POINT", pointId: nearExisting.id, x: constrained.x, y: constrained.y });
        }

        const segment = createWallSegment(draftPoint.id, nextPoint.id);
        dispatch({ type: "ADD_WALL_SEGMENT", segment });
        dispatch({ type: "SET_SELECTION", selection: { kind: "wallSegment", id: segment.id } });
        dispatch({ type: "START_WALL_DRAFT", pointId: nextPoint.id });
      }
      return;
    }

    const tool = getToolDefinition(state.activeTool);
    if (!tool?.entityType) {
      return;
    }

    if (tool.entityType === "door" || tool.entityType === "window") {
      const placed =
        tool.entityType === "door"
          ? tryPlaceDoorOrWindow("door", world, getDefaultDoorKind())
          : tryPlaceDoorOrWindow("window", world);
      if (!placed) {
        return;
      }
      dispatch({ type: "UPSERT_ENTITY", entity: placed });
      dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
      maybeAutoReturnToSelect(tool.entityType);
      return;
    }

    if (tool.entityType === "skylight") {
      const hostRectangle = findRectangleContainingPoint(world, rectangleEntities);
      if (!hostRectangle) {
        return;
      }
      const nextEntity = createEntityFromTool("skylight", Math.round(world.x), Math.round(world.y));
      nextEntity.metadata = {
        ...nextEntity.metadata,
        hostRectId: hostRectangle.id,
      };
      interactionRef.current = {
        type: "draw-rect",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startScreen: { x: event.clientX, y: event.clientY },
        startWorld: { x: Math.round(world.x), y: Math.round(world.y) },
        entitySnapshot: nextEntity,
        sourceRectangleId: undefined,
        dragStarted: false,
      };
      svgRef.current?.setPointerCapture(event.pointerId);
      return;
    }

    if (tool.entityType === "line") {
      const nextEntity = createEntityFromTool(tool.entityType, world.x, world.y);
      setDraftEntity(nextEntity);
      interactionRef.current = {
        type: "draw-line",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startScreen: { x: event.clientX, y: event.clientY },
        startWorld: world,
        entitySnapshot: nextEntity,
      };
      svgRef.current?.setPointerCapture(event.pointerId);
      return;
    }

    if (isUtilityEntityType(tool.entityType)) {
      return;
    }

    const entity = createEntityFromTool(tool.entityType, world.x, world.y);

    dispatch({ type: "UPSERT_ENTITY", entity });
    dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      event.preventDefault();
    }

    if (longPressRef.current.pointerId === event.pointerId) {
      const dx = event.clientX - longPressRef.current.startScreen.x;
      const dy = event.clientY - longPressRef.current.startScreen.y;
      if (Math.hypot(dx, dy) > 14) {
        clearLongPress();
      }
    }

    const interaction = interactionRef.current;

    if (interaction.type === "pan") {
      if (!interaction.dragStarted) {
        const movedX = event.clientX - interaction.startScreen.x;
        const movedY = event.clientY - interaction.startScreen.y;
        if (Math.hypot(movedX, movedY) <= getDragThresholdPx(interaction.pointerType)) {
          return;
        }
        interactionRef.current = { ...interaction, dragStarted: true };
      }
      queuePanCamera(event.movementX, event.movementY);
      return;
    }

    if (event.pointerType === "touch" && touchPointsRef.current.has(event.pointerId)) {
      touchPointsRef.current.set(event.pointerId, getTouchScreenPoint(event));
      if (maybeApplyPinchGesture()) {
        return;
      }
    }

    const world = getEventWorld(event);
    setHoverWorld(world);
    const rect = svgRef.current?.getBoundingClientRect();
    if (rect) {
      setPointerScreen({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    }
    if ((state.activeTool === "door" || state.activeTool === "window" || state.activeTool === "bumpout") && interaction.type === "none") {
      const previewCandidate =
        state.activeTool === "door"
          ? tryPlaceDoorOrWindow("door", world, getDefaultDoorKind(), OPENING_PREVIEW_SNAP_THRESHOLD)
          : state.activeTool === "window"
            ? tryPlaceDoorOrWindow("window", world, undefined, OPENING_PREVIEW_SNAP_THRESHOLD)
            : (() => {
                const snap = nearestRectangleEdge(world, bumpOutHostRectangles);
                if (!snap || snap.distance > BUMPOUT_EDGE_SNAP_THRESHOLD) {
                  return null;
                }
                if (isSnapOnConnectedEdge(snap, conditionedConnectedEdgeRanges.carveById)) {
                  return null;
                }
                const hostRect = bumpOutHostRectangles.find((candidate) => candidate.id === snap.rectId);
                if (!hostRect) {
                  return null;
                }
                return createBumpOutFromEdge(
                  snap,
                  rectBoundsFromEntity(hostRect),
                  bumpOutConfig.flats,
                  bumpOutConfig.longEdgeFt,
                );
              })();

      const previewCandidateValidated =
        previewCandidate && isBumpOutRectangle(previewCandidate) && doesBumpOutIntersectAny(previewCandidate, rectangleEntities)
          ? null
          : previewCandidate;

      if (!previewCandidateValidated) {
        setOpeningPlacementPreview((current) => (current ? null : current));
      } else {
        const nextPreview: MapEntity = {
          ...previewCandidateValidated,
          id: OPENING_PLACEMENT_PREVIEW_ID,
        };
        setOpeningPlacementPreview((current) => {
          if (
            current &&
            current.type === nextPreview.type &&
            current.x === nextPreview.x &&
            current.y === nextPreview.y &&
            current.width === nextPreview.width &&
            current.height === nextPreview.height &&
            current.rotation === nextPreview.rotation &&
            current.metadata.hostRectId === nextPreview.metadata.hostRectId &&
            current.metadata.edge === nextPreview.metadata.edge &&
            current.metadata.doorKind === nextPreview.metadata.doorKind &&
            current.metadata.shapeType === nextPreview.metadata.shapeType &&
            current.metadata.bumpOutFlats === nextPreview.metadata.bumpOutFlats
          ) {
            return current;
          }
          return nextPreview;
        });
      }
    } else {
      setOpeningPlacementPreview((current) => (current ? null : current));
    }

    if (interaction.type === "none") {
      return;
    }

    if (interaction.type === "drag-cape-cod-divider" && interaction.entitySnapshot && interaction.dividerSide) {
      if (event.pointerId !== interaction.pointerId) {
        return;
      }
      const entity = interaction.entitySnapshot;
      const geometry = getCapeCodGeometry(entity);
      const angle = entity.rotation * Math.PI / 180;
      const dx = (event.clientX - interaction.startScreen.x) / state.camera.zoom;
      const dy = (event.clientY - interaction.startScreen.y) / state.camera.zoom;
      const deltaFt = geometry.horizontal
        ? -dx * Math.sin(angle) + dy * Math.cos(angle)
        : dx * Math.cos(angle) + dy * Math.sin(angle);
      const centerRatio = moveCapeCodDivider(geometry, interaction.dividerSide, deltaFt);
      const preview: MapEntity = {
        ...entity,
        metadata: { ...entity.metadata, capeCodCenterRatio: centerRatio },
      };
      interaction.previewEntity = preview;
      dispatch({ type: "SET_PREVIEW_ENTITY", entity: preview });
      return;
    }

    if (interaction.type === "drag-entity" && interaction.targetId && interaction.entitySnapshot) {
      interaction.latestWorld = world;

      if (!interaction.dragStarted) {
        const movedX = event.clientX - interaction.startScreen.x;
        const movedY = event.clientY - interaction.startScreen.y;
        if (Math.hypot(movedX, movedY) <= getDragThresholdPx(interaction.pointerType)) {
          return;
        }
        interactionRef.current = { ...interaction, dragStarted: true };
      }

      const dx = world.x - interaction.startWorld.x;
      const dy = world.y - interaction.startWorld.y;

      if (interaction.entitySnapshot.type === "door") {
        const locked = isSlidingDoor(interaction.entitySnapshot)
          ? lockWindowCenterToHostEdge(
              {
                x: interaction.entitySnapshot.x + dx,
                y: interaction.entitySnapshot.y + dy,
              },
              interaction.entitySnapshot,
              rectangleEntities,
            )
          : lockWindowPointToHostEdge(
              {
                x: interaction.entitySnapshot.x + dx,
                y: interaction.entitySnapshot.y + dy,
              },
              interaction.entitySnapshot,
              rectangleEntities,
            );
        const next =
          resolveOpeningPositionWithoutOverlap(
            interaction.entitySnapshot,
            locked,
            floor.entities,
            rectangleEntities,
            interaction.entitySnapshot.id,
            conditionedConnectedEdgeRanges.carveById,
          ) ?? { x: interaction.entitySnapshot.x, y: interaction.entitySnapshot.y };
        dispatch({
          type: "SET_PREVIEW_ENTITY",
          entity: {
            ...interaction.entitySnapshot,
            x: next.x,
            y: next.y,
          },
        });
        return;
      }

      if (interaction.entitySnapshot.type === "window") {
        const locked = lockWindowCenterToHostEdge(
          {
            x: interaction.entitySnapshot.x + dx,
            y: interaction.entitySnapshot.y + dy,
          },
          interaction.entitySnapshot,
          rectangleEntities,
        );
        const next =
          resolveOpeningPositionWithoutOverlap(
            interaction.entitySnapshot,
            locked,
            floor.entities,
            rectangleEntities,
            interaction.entitySnapshot.id,
            conditionedConnectedEdgeRanges.carveById,
          ) ?? { x: interaction.entitySnapshot.x, y: interaction.entitySnapshot.y };
        dispatch({
          type: "SET_PREVIEW_ENTITY",
          entity: {
            ...interaction.entitySnapshot,
            x: next.x,
            y: next.y,
          },
        });
        return;
      }

      if (interaction.entitySnapshot.type === "skylight") {
        const locked = lockSkylightCenterToHostRect(
          {
            x: interaction.entitySnapshot.x + dx,
            y: interaction.entitySnapshot.y + dy,
          },
          interaction.entitySnapshot,
          rectangleEntities,
        );
        dispatch({
          type: "SET_PREVIEW_ENTITY",
          entity: {
            ...interaction.entitySnapshot,
            x: locked.x,
            y: locked.y,
          },
        });
        return;
      }

      if (interaction.entitySnapshot.type === "rectangle") {
        if (isBumpOutRectangle(interaction.entitySnapshot)) {
          const hostRect = getHostRectForEntity(interaction.entitySnapshot, rectangleEntities);
          const hostEdge = (interaction.entitySnapshot.metadata.hostEdge as RectEdge | undefined) ?? "top";
          if (!hostRect) {
            return;
          }
          const nextRect = clampBumpOutRectToHost(
            hostRect,
            hostEdge,
            {
              x: Math.round(interaction.entitySnapshot.x + dx),
              y: Math.round(interaction.entitySnapshot.y + dy),
              width: Math.max(1, Math.round(interaction.entitySnapshot.width)),
              height: Math.max(1, Math.round(interaction.entitySnapshot.height)),
            },
          );
          const movedBumpOut: MapEntity = {
            ...interaction.entitySnapshot,
            x: nextRect.x,
            y: nextRect.y,
          };
          if (doesBumpOutIntersectAny(movedBumpOut, rectangleEntities, interaction.entitySnapshot.id)) {
            return;
          }
          dispatch({
            type: "SET_PREVIEW_ENTITY",
            entity: movedBumpOut,
          });
          return;
        }

        const snappedPoint = snapPointToGrid({
          x: interaction.entitySnapshot.x + dx,
          y: interaction.entitySnapshot.y + dy,
        });
        const sourceRect = rectBoundsFromEntity(interaction.entitySnapshot);
        const isStorageSpaceRect = isAtticStorageSpaceRectangle(interaction.entitySnapshot, isActiveFloorAttic);
        const snapEnabled =
          !isStorageSpaceRect &&
          !isRectangleConnectedToAny(
            sourceRect,
            rectangleEntities,
            interaction.entitySnapshot.id,
          );
        const movedRect = snapEnabled
          ? snapRectTranslationToNearbyEdges(
              {
                x: snappedPoint.x,
                y: snappedPoint.y,
                width: sourceRect.width,
                height: sourceRect.height,
              },
              rectangleEntities,
              RECT_EDGE_SNAP_THRESHOLD,
              interaction.entitySnapshot.id,
            )
          : {
              x: snappedPoint.x,
              y: snappedPoint.y,
              width: sourceRect.width,
              height: sourceRect.height,
            };

        dispatch({
          type: "SET_PREVIEW_ENTITY",
          entity: {
            ...interaction.entitySnapshot,
            x: movedRect.x,
            y: movedRect.y,
          },
        });
        return;
      }

      const snapped = snapPointToGrid({
        x: interaction.entitySnapshot.x + dx,
        y: interaction.entitySnapshot.y + dy,
      });
      dispatch({
        type: "SET_PREVIEW_ENTITY",
        entity: {
          ...interaction.entitySnapshot,
          x: snapped.x,
          y: snapped.y,
        },
      });
      return;
    }

    if (interaction.type === "drag-wall-point" && interaction.targetId && interaction.pointSnapshot) {
      if (!interaction.dragStarted) {
        const movedX = event.clientX - interaction.startScreen.x;
        const movedY = event.clientY - interaction.startScreen.y;
        if (Math.hypot(movedX, movedY) <= getDragThresholdPx(interaction.pointerType)) {
          return;
        }
        interactionRef.current = { ...interaction, dragStarted: true };
      }
      const next = snapPointToGrid(world);
      dispatch({ type: "MOVE_WALL_POINT", pointId: interaction.targetId, x: next.x, y: next.y });
      return;
    }

    if (interaction.type === "resize-rect" && interaction.targetId && interaction.entitySnapshot && interaction.resizeHandle) {
      const sourceRect =
        interaction.entitySnapshot.type === "skylight"
          ? {
              x: interaction.entitySnapshot.x - interaction.entitySnapshot.width / 2,
              y: interaction.entitySnapshot.y - interaction.entitySnapshot.height / 2,
              width: interaction.entitySnapshot.width,
              height: interaction.entitySnapshot.height,
            }
          : rectBoundsFromEntity(interaction.entitySnapshot);
      let resizedRect = applyRectResize(sourceRect, world, interaction.resizeHandle);
      const isBumpOutResize =
        interaction.entitySnapshot.type === "rectangle" && isBumpOutRectangle(interaction.entitySnapshot);
      if (isBumpOutResize) {
        const hostRect = getHostRectForEntity(interaction.entitySnapshot, rectangleEntities);
        const hostEdge = (interaction.entitySnapshot.metadata.hostEdge as RectEdge | undefined) ?? "top";
        if (!hostRect) {
          return;
        }
        resizedRect = resizeBumpOutWithHostLock(
          interaction.entitySnapshot,
          sourceRect,
          hostRect,
          hostEdge,
          interaction.resizeHandle,
          world,
        );
      }
      const snapEnabled =
        interaction.entitySnapshot.type === "rectangle" &&
        !isAtticStorageSpaceRectangle(interaction.entitySnapshot, isActiveFloorAttic) &&
        !isRectangleConnectedToAny(sourceRect, rectangleEntities, interaction.entitySnapshot.id);
      const nextRect =
        isBumpOutResize
          ? resizedRect
          : interaction.entitySnapshot.type === "rectangle"
          ? clampRectResizeToAttachedOpenings(
              sourceRect,
              snapEnabled
                ? snapRectResizeToNearbyEdges(
                    resizedRect,
                    interaction.resizeHandle,
                    rectangleEntities,
                    RECT_EDGE_SNAP_THRESHOLD,
                    interaction.entitySnapshot.id,
                  )
                : resizedRect,
              interaction.entitySnapshot.id,
              interaction.resizeHandle,
              floor.entities,
            )
          : resizedRect;
      if (isCapeCodCeiling(interaction.entitySnapshot.metadata.ceilingType)) {
        const horizontal = interaction.entitySnapshot.metadata.ceilingType === "cape-cod-horizontal";
        if (horizontal && nextRect.height < CAPE_COD_MIN_SPAN_FT) {
          if (interaction.resizeHandle.includes("n")) {
            nextRect.y = sourceRect.y + sourceRect.height - CAPE_COD_MIN_SPAN_FT;
          }
          nextRect.height = CAPE_COD_MIN_SPAN_FT;
        } else if (!horizontal && nextRect.width < CAPE_COD_MIN_SPAN_FT) {
          if (interaction.resizeHandle.includes("w")) {
            nextRect.x = sourceRect.x + sourceRect.width - CAPE_COD_MIN_SPAN_FT;
          }
          nextRect.width = CAPE_COD_MIN_SPAN_FT;
        }
      }
      const updated: MapEntity =
        interaction.entitySnapshot.type === "skylight"
          ? {
              ...interaction.entitySnapshot,
              x: nextRect.x + nextRect.width / 2,
              y: nextRect.y + nextRect.height / 2,
              width: nextRect.width,
              height: nextRect.height,
            }
          : {
              ...interaction.entitySnapshot,
              x: nextRect.x,
              y: nextRect.y,
              width: nextRect.width,
              height: nextRect.height,
            };
      if (isBumpOutResize) {
        updated.metadata = updateBumpOutMetadataOnResize(
          interaction.entitySnapshot,
          sourceRect,
          nextRect,
          interaction.resizeHandle,
        );
        if (doesBumpOutIntersectAny(updated, rectangleEntities, interaction.entitySnapshot.id)) {
          return;
        }
      }
      dispatch({ type: "SET_PREVIEW_ENTITY", entity: updated });
      return;
    }

    if (interaction.type === "resize-window" && interaction.targetId && interaction.entitySnapshot) {
      const snapshot = interaction.entitySnapshot;
      const isWindowLike = snapshot.type === "window" || isSlidingDoor(snapshot);
      if (!isWindowLike) {
        return;
      }

      const bumpOutSegment = getHostBumpOutSegment(snapshot, rectangleEntities);
      if (bumpOutSegment && bumpOutSegment.length > Number.EPSILON) {
        const dx = bumpOutSegment.end.x - bumpOutSegment.start.x;
        const dy = bumpOutSegment.end.y - bumpOutSegment.start.y;
        const length = bumpOutSegment.length;
        const currentCenterAxis =
          ((snapshot.x - bumpOutSegment.start.x) * dx +
            (snapshot.y - bumpOutSegment.start.y) * dy) /
          length;
        const currentStart = currentCenterAxis - snapshot.width / 2;
        const currentEnd = currentCenterAxis + snapshot.width / 2;
        const handle = interaction.windowHandle ?? "end";
        const fixedAxis = handle === "start" ? currentEnd : currentStart;
        const rawDragged =
          ((world.x - bumpOutSegment.start.x) * dx +
            (world.y - bumpOutSegment.start.y) * dy) /
          length;
        let minDragged = handle === "start" ? 0 : fixedAxis + 1;
        let maxDragged = handle === "start" ? fixedAxis - 1 : length;

        const hostRectId = snapshot.metadata.hostRectId as string | undefined;
        const segmentIndex = Number(snapshot.metadata.bumpOutSegmentIndex);
        const blockers = floor.entities
          .filter((entity) => {
            if (entity.id === snapshot.id) {
              return false;
            }
            if (entity.type !== "door" && entity.type !== "window") {
              return false;
            }
            if (entity.metadata.hostRectId !== hostRectId) {
              return false;
            }
            return Number(entity.metadata.bumpOutSegmentIndex) === segmentIndex;
          })
          .map((entity) => {
            const axis =
              ((entity.x - bumpOutSegment.start.x) * dx +
                (entity.y - bumpOutSegment.start.y) * dy) /
              length;
            const half = Math.abs(entity.width) / 2;
            return { start: axis - half, end: axis + half };
          });

        if (handle === "start") {
          for (const block of blockers) {
            if (block.end <= fixedAxis && block.start < fixedAxis) {
              minDragged = Math.max(minDragged, block.end);
            }
          }
        } else {
          for (const block of blockers) {
            if (block.start >= fixedAxis && block.end > fixedAxis) {
              maxDragged = Math.min(maxDragged, block.start);
            }
          }
        }

        const draggedAxis =
          minDragged <= maxDragged ? clampValue(rawDragged, minDragged, maxDragged) : rawDragged;
        const nextLength = Math.max(1, Math.round(Math.abs(draggedAxis - fixedAxis)));
        const centerAxis = (draggedAxis + fixedAxis) / 2;
        const updated: MapEntity = {
          ...snapshot,
          x: bumpOutSegment.start.x + (dx * centerAxis) / length,
          y: bumpOutSegment.start.y + (dy * centerAxis) / length,
          width: nextLength,
        };

        const resolvedPosition = resolveOpeningPositionWithoutOverlap(
          updated,
          { x: updated.x, y: updated.y },
          floor.entities,
          rectangleEntities,
          updated.id,
          conditionedConnectedEdgeRanges.carveById,
        );
        if (!resolvedPosition) {
          return;
        }

        updated.x = resolvedPosition.x;
        updated.y = resolvedPosition.y;

        dispatch({ type: "SET_PREVIEW_ENTITY", entity: updated });
        return;
      }

      const edge = (snapshot.metadata.edge as RectEdge | undefined) ?? "top";
      const hostRectId = snapshot.metadata.hostRectId as string | undefined;
      const hostRect = getHostRectForEntity(snapshot, rectangleEntities);
      if (!hostRect || !hostRectId) {
        return;
      }
      const locked = lockWindowPointToHostEdge(world, snapshot, rectangleEntities);
      const horizontalEdge = edge === "top" || edge === "bottom";

      const currentStart = horizontalEdge ? snapshot.x - snapshot.width / 2 : snapshot.y - snapshot.width / 2;
      const currentEnd = horizontalEdge ? snapshot.x + snapshot.width / 2 : snapshot.y + snapshot.width / 2;
      const handle = interaction.windowHandle ?? "end";
      const fixedAxis = handle === "start" ? currentEnd : currentStart;
      const axisMin = horizontalEdge ? hostRect.x : hostRect.y;
      const axisMax = horizontalEdge ? hostRect.x + hostRect.width : hostRect.y + hostRect.height;
      const rawDragged = horizontalEdge ? locked.x : locked.y;
      let minDragged = handle === "start" ? axisMin : fixedAxis + 1;
      let maxDragged = handle === "start" ? fixedAxis - 1 : axisMax;

      const blockers = getOpeningSpansForEdge(floor.entities, hostRectId, edge, snapshot.id);
      if (handle === "start") {
        for (const block of blockers) {
          if (block.end <= fixedAxis && block.start < fixedAxis) {
            minDragged = Math.max(minDragged, block.end);
          }
        }
      } else {
        for (const block of blockers) {
          if (block.start >= fixedAxis && block.end > fixedAxis) {
            maxDragged = Math.min(maxDragged, block.start);
          }
        }
      }

      const draggedAxis =
        minDragged <= maxDragged ? clampValue(rawDragged, minDragged, maxDragged) : rawDragged;
      const nextLength = Math.max(1, Math.round(Math.abs(draggedAxis - fixedAxis)));
      const centerAxis = (draggedAxis + fixedAxis) / 2;
      const nextX = horizontalEdge ? centerAxis : snapshot.x;
      const nextY = horizontalEdge ? snapshot.y : centerAxis;

      const updated: MapEntity = {
        ...snapshot,
        x: nextX,
        y: nextY,
        width: nextLength,
      };

      const resolvedPosition = resolveOpeningPositionWithoutOverlap(
        updated,
        { x: updated.x, y: updated.y },
        floor.entities,
        rectangleEntities,
        updated.id,
        conditionedConnectedEdgeRanges.carveById,
      );
      if (!resolvedPosition) {
        return;
      }

      updated.x = resolvedPosition.x;
      updated.y = resolvedPosition.y;

      dispatch({ type: "SET_PREVIEW_ENTITY", entity: updated });
      return;
    }

    if (interaction.type === "resize-skylight" && interaction.targetId && interaction.entitySnapshot) {
      const snapshot = interaction.entitySnapshot;
      if (snapshot.type !== "skylight") {
        return;
      }

      const dx = world.x - interaction.startWorld.x;
      const dy = world.y - interaction.startWorld.y;
      const updated: MapEntity = {
        ...snapshot,
        width: Math.max(1, Math.round(Math.abs(snapshot.width + dx))),
        height: Math.max(1, Math.round(Math.abs(snapshot.height + dy))),
      };
      dispatch({ type: "SET_PREVIEW_ENTITY", entity: updated });
      return;
    }

    if (interaction.type === "draw-rect" && interaction.entitySnapshot) {
      const dx = event.clientX - interaction.startScreen.x;
      const dy = event.clientY - interaction.startScreen.y;
      const hasMoved =
        interaction.dragStarted || Math.hypot(dx, dy) > getRectangleCreateDragThresholdPx(interaction.pointerType);

      if (!hasMoved) {
        return;
      }

      if (!interaction.dragStarted) {
        interactionRef.current = { ...interaction, dragStarted: true };
      }

      const start = interaction.startWorld;
      const end = snapPointToGrid(world);
      const minX = Math.round(Math.min(start.x, end.x));
      const minY = Math.round(Math.min(start.y, end.y));
      const maxX = Math.round(Math.max(start.x, end.x));
      const maxY = Math.round(Math.max(start.y, end.y));

      if (interaction.entitySnapshot.type === "skylight") {
        const hostRectId = interaction.entitySnapshot.metadata.hostRectId as string | undefined;
        const hostRect = hostRectId
          ? rectangleEntities.find((rectangle) => rectangle.id === hostRectId)
          : null;
        if (!hostRect) {
          return;
        }

        const host = rectBoundsFromEntity(hostRect);
        const clampedEndX = clampValue(end.x, host.x, host.x + host.width);
        const clampedEndY = clampValue(end.y, host.y, host.y + host.height);
        const drawMinX = Math.round(Math.min(start.x, clampedEndX));
        const drawMinY = Math.round(Math.min(start.y, clampedEndY));
        const drawMaxX = Math.round(Math.max(start.x, clampedEndX));
        const drawMaxY = Math.round(Math.max(start.y, clampedEndY));
        const width = Math.max(1, drawMaxX - drawMinX);
        const height = Math.max(1, drawMaxY - drawMinY);
        const nextDraft = {
          ...interaction.entitySnapshot,
          x: drawMinX,
          y: drawMinY,
          width,
          height,
        };
        setDraftEntity(nextDraft);
        dispatch({ type: "SET_PREVIEW_ENTITY", entity: nextDraft });
        return;
      }

      const nextDraft = {
        ...interaction.entitySnapshot,
        x: minX,
        y: minY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
      };
      const moveWest = end.x < start.x;
      const moveEast = end.x > start.x;
      const moveNorth = end.y < start.y;
      const moveSouth = end.y > start.y;

      let drawHandle: ResizeHandle = "se";
      if (moveNorth && moveWest) {
        drawHandle = "nw";
      } else if (moveNorth && moveEast) {
        drawHandle = "ne";
      } else if (moveSouth && moveWest) {
        drawHandle = "sw";
      } else if (moveSouth && moveEast) {
        drawHandle = "se";
      } else if (moveWest) {
        drawHandle = "w";
      } else if (moveEast) {
        drawHandle = "e";
      } else if (moveNorth) {
        drawHandle = "n";
      } else if (moveSouth) {
        drawHandle = "s";
      }

      const snappedDraftRect = snapRectResizeToNearbyEdges(
        {
          x: nextDraft.x,
          y: nextDraft.y,
          width: Math.max(1, Math.abs(nextDraft.width)),
          height: Math.max(1, Math.abs(nextDraft.height)),
        },
        drawHandle,
        rectangleEntities,
        RECT_EDGE_SNAP_THRESHOLD,
      );
      const snappedDraft = {
        ...nextDraft,
        x: snappedDraftRect.x,
        y: snappedDraftRect.y,
        width: snappedDraftRect.width,
        height: snappedDraftRect.height,
      };
      setDraftEntity(snappedDraft);
      dispatch({ type: "SET_PREVIEW_ENTITY", entity: snappedDraft });
      return;
    }

    if (interaction.type === "draw-line" && draftEntity) {
      const start = interaction.startWorld;
      const end = snapPointToGrid(world);

      const constrained = constrainOrthogonal(start, end);
      const nextDraft = { ...draftEntity, width: constrained.x - start.x, height: constrained.y - start.y };
      setDraftEntity(nextDraft);
    }
  };

  const finishInteraction = () => {
    setResizeHint(null);
    interactionRef.current = {
      type: "none",
      pointerId: null,
      startScreen: { x: 0, y: 0 },
      startWorld: { x: 0, y: 0 },
    };
  };

  const handlePointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      event.preventDefault();
    }

    if (longPressRef.current.pointerId === event.pointerId) {
      clearLongPress();
    }

    if (event.pointerType === "touch") {
      touchPointsRef.current.delete(event.pointerId);
      if (touchPointsRef.current.size < 2) {
        pinchGestureRef.current.active = false;
      }
    }

    const interaction = interactionRef.current;

    if (interaction.type === "drag-cape-cod-divider") {
      if (event.pointerId !== interaction.pointerId) {
        return;
      }
      const preview = interaction.previewEntity;
      if (
        event.type !== "pointercancel" &&
        preview &&
        interaction.entitySnapshot &&
        getCapeCodGeometry(preview).centerRatio !== getCapeCodGeometry(interaction.entitySnapshot).centerRatio
      ) {
        dispatch({ type: "UPSERT_ENTITY", entity: preview });
      }
      dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
      finishInteraction();
      if (svgRef.current?.hasPointerCapture(event.pointerId)) {
        svgRef.current.releasePointerCapture(event.pointerId);
      }
      return;
    }

    if (
      interaction.type === "pan" &&
      interaction.tapAction === "deselect-empty" &&
      !interaction.dragStarted
    ) {
      dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
    }

    if (
      interaction.type === "pan" &&
      interaction.tapAction === "select-entity" &&
      interaction.targetId &&
      !interaction.dragStarted
    ) {
      dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: interaction.targetId } });
    }

    if (
      interaction.type === "drag-entity" &&
      interaction.tapAction === "flip-door" &&
      interaction.targetId &&
      interaction.entitySnapshot?.type === "door" &&
      !isSlidingDoor(interaction.entitySnapshot) &&
      !interaction.dragStarted
    ) {
      const entity = interaction.entitySnapshot;
      const flipped = Boolean(entity.metadata.flipped);
      const updated: MapEntity = {
        ...entity,
        rotation: edgeRotation((entity.metadata.edge as RectEdge | undefined) ?? "top"),
        metadata: {
          ...entity.metadata,
          flipped: !flipped,
        },
      };
      dispatch({ type: "UPSERT_ENTITY", entity: updated });
      dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: updated.id } });
      dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
    } else if (interaction.type === "drag-entity" && interaction.targetId && interaction.entitySnapshot) {
      if (!interaction.dragStarted) {
        dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
      } else {
      const snapshot = interaction.entitySnapshot;
      const referenceWorld = interaction.latestWorld ?? getEventWorld(event);
      const dx = referenceWorld.x - interaction.startWorld.x;
      const dy = referenceWorld.y - interaction.startWorld.y;

      if (snapshot.type === "door") {
        const locked = isSlidingDoor(snapshot)
          ? lockWindowCenterToHostEdge(
              {
                x: snapshot.x + dx,
                y: snapshot.y + dy,
              },
              snapshot,
              rectangleEntities,
            )
          : lockWindowPointToHostEdge(
              {
                x: snapshot.x + dx,
                y: snapshot.y + dy,
              },
              snapshot,
              rectangleEntities,
            );
        const next =
          resolveOpeningPositionWithoutOverlap(
            snapshot,
            locked,
            floor.entities,
            rectangleEntities,
            snapshot.id,
            conditionedConnectedEdgeRanges.carveById,
          ) ?? { x: snapshot.x, y: snapshot.y };
        dispatch({ type: "MOVE_ENTITY", entityId: interaction.targetId, x: next.x, y: next.y });
      } else if (snapshot.type === "window") {
        const locked = lockWindowCenterToHostEdge(
          {
            x: snapshot.x + dx,
            y: snapshot.y + dy,
          },
          snapshot,
          rectangleEntities,
        );
        const next =
          resolveOpeningPositionWithoutOverlap(
            snapshot,
            locked,
            floor.entities,
            rectangleEntities,
            snapshot.id,
            conditionedConnectedEdgeRanges.carveById,
          ) ?? { x: snapshot.x, y: snapshot.y };
        dispatch({ type: "MOVE_ENTITY", entityId: interaction.targetId, x: next.x, y: next.y });
      } else if (snapshot.type === "skylight") {
        const locked = lockSkylightCenterToHostRect(
          {
            x: snapshot.x + dx,
            y: snapshot.y + dy,
          },
          snapshot,
          rectangleEntities,
        );
        dispatch({ type: "MOVE_ENTITY", entityId: interaction.targetId, x: locked.x, y: locked.y });
      } else if (snapshot.type === "rectangle" && state.previewEntity?.id === snapshot.id) {
        dispatch({
          type: "MOVE_ENTITY",
          entityId: interaction.targetId,
          x: state.previewEntity.x,
          y: state.previewEntity.y,
        });
      } else {
        const snapped = snapPointToGrid({
          x: snapshot.x + dx,
          y: snapshot.y + dy,
        });
        dispatch({
          type: "MOVE_ENTITY",
          entityId: interaction.targetId,
          x: snapped.x,
          y: snapped.y,
        });
      }

      dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
      }
    }

    if (interaction.type === "draw-rect" && interaction.entitySnapshot) {
      if (interaction.dragStarted && draftEntity) {
        const snappedBase =
          interaction.entitySnapshot.type === "skylight"
            ? {
                ...draftEntity,
                width: Math.max(1, Math.round(Math.abs(draftEntity.width))),
                height: Math.max(1, Math.round(Math.abs(draftEntity.height))),
              }
            : {
                ...draftEntity,
                x: Math.round(draftEntity.x),
                y: Math.round(draftEntity.y),
                width: Math.max(1, Math.round(Math.abs(draftEntity.width))),
                height: Math.max(1, Math.round(Math.abs(draftEntity.height))),
              };

        const snapped =
          interaction.entitySnapshot.type === "skylight"
            ? {
                ...snappedBase,
                x: snappedBase.x + snappedBase.width / 2,
                y: snappedBase.y + snappedBase.height / 2,
              }
            : snappedBase;

        if (interaction.entitySnapshot.type === "skylight") {
          const hostRectId = snapped.metadata.hostRectId as string | undefined;
          const hostRect = hostRectId
            ? rectangleEntities.find((rectangle) => rectangle.id === hostRectId)
            : null;
          if (!hostRect || !isSkylightInsideRectangle(snapped, hostRect)) {
            dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
            setDraftEntity(null);
            return;
          }
        }

        dispatch({ type: "UPSERT_ENTITY", entity: snapped });
        dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
        if (interaction.entitySnapshot.type === "skylight") {
          maybeAutoReturnToSelect("skylight");
        }
        if (interaction.entitySnapshot.type === "rectangle") {
          maybeAutoReturnToSelect("rectangle");
        }
        dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
        setDraftEntity(null);
      } else {
        dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
        setDraftEntity(null);
        if (interaction.entitySnapshot.type === "skylight") {
          const hostRectId = interaction.entitySnapshot.metadata.hostRectId as string | undefined;
          const hostRect = hostRectId
            ? rectangleEntities.find((rectangle) => rectangle.id === hostRectId)
            : null;
          if (hostRect && isSkylightInsideRectangle(interaction.entitySnapshot, hostRect)) {
            dispatch({ type: "UPSERT_ENTITY", entity: interaction.entitySnapshot });
            dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
            maybeAutoReturnToSelect("skylight");
          }
        } else if (interaction.sourceRectangleId) {
          dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: interaction.sourceRectangleId } });
        }
      }
    }

    if (interaction.type === "draw-line" && draftEntity) {
      const normalized = {
        ...draftEntity,
        x: Math.round(draftEntity.x),
        y: Math.round(draftEntity.y),
        width: Math.max(1, Math.round(Math.abs(draftEntity.width))),
        height: Math.max(1, Math.round(Math.abs(draftEntity.height))),
      };
      const snapped = {
        ...normalized,
      };
      dispatch({ type: "UPSERT_ENTITY", entity: snapped });
      dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
      setDraftEntity(null);
      maybeAutoReturnToSelect("line");
    }

    if (
      (interaction.type === "resize-rect" ||
        interaction.type === "resize-window" ||
        interaction.type === "resize-skylight") &&
      interaction.targetId &&
      interaction.entitySnapshot &&
      state.previewEntity &&
      state.previewEntity.id === interaction.targetId
    ) {
      const nextEntity = state.previewEntity;
      const snapshot = interaction.entitySnapshot;
      const changed =
        nextEntity.x !== snapshot.x ||
        nextEntity.y !== snapshot.y ||
        nextEntity.width !== snapshot.width ||
        nextEntity.height !== snapshot.height;
      if (changed) {
        if (
          interaction.type === "resize-rect" &&
          interaction.resizeHandle &&
          snapshot.type === "rectangle" &&
          nextEntity.type === "rectangle" &&
          !isBumpOutRectangle(snapshot)
        ) {
          const pushedRectangles = getConnectedPushForRectangleResize(
            snapshot,
            rectBoundsFromEntity(nextEntity),
            interaction.resizeHandle,
            floor.entities,
          );

          if (pushedRectangles.length > 0) {
            dispatch({
              type: "APPLY_RECT_RESIZE_WITH_PUSH",
              entity: nextEntity,
              pushedRectangles,
            });
          } else {
            dispatch({ type: "UPSERT_ENTITY", entity: nextEntity });
          }
        } else {
          dispatch({ type: "UPSERT_ENTITY", entity: nextEntity });
        }

        if (
          interaction.type === "resize-rect" &&
          snapshot.type === "rectangle" &&
          nextEntity.type === "rectangle" &&
          isBumpOutRectangle(nextEntity)
        ) {
          const nextRectangles = rectangleEntities.map((entity) =>
            entity.id === nextEntity.id ? nextEntity : entity,
          );
          const hostedWindows = floor.entities.filter(
            (entity) =>
              entity.type === "window" &&
              entity.metadata.hostRectId === nextEntity.id &&
              Number.isFinite(Number(entity.metadata.bumpOutSegmentIndex)),
          );

          for (const hostedWindow of hostedWindows) {
            const synced = syncWindowToBumpOutSegment(hostedWindow, nextRectangles);
            if (!synced) {
              dispatch({ type: "REMOVE_ENTITY", entityId: hostedWindow.id });
              continue;
            }
            if (
              synced.x !== hostedWindow.x ||
              synced.y !== hostedWindow.y ||
              synced.rotation !== hostedWindow.rotation ||
              synced.width !== hostedWindow.width
            ) {
              dispatch({ type: "UPSERT_ENTITY", entity: synced });
            }
          }
        }
        dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: nextEntity.id } });
        if (isCapeCodCeiling(nextEntity.metadata.ceilingType)) {
          setRectangleModalState((current) => current?.entityId === nextEntity.id
            ? { ...current, initialValues: getRectangleModalInitialValues(nextEntity) }
            : current);
        }
      }
    }

    if (
      interaction.type === "resize-rect" ||
      interaction.type === "resize-window" ||
      interaction.type === "resize-skylight"
    ) {
      dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
    }

    if (interaction.pointerId !== null) {
      svgRef.current?.releasePointerCapture(interaction.pointerId);
    }
    finishInteraction();

    if (event.button === 2) {
      dispatch({ type: "CLEAR_WALL_DRAFT" });
    }
  };

  const handleLostPointerCapture = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "touch") {
      touchPointsRef.current.delete(event.pointerId);
      if (touchPointsRef.current.size < 2) {
        pinchGestureRef.current.active = false;
      }
    }

    if (interactionRef.current.pointerId === event.pointerId) {
      dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
      setDraftEntity(null);
      clearLongPress();
      finishInteraction();
    }
  };

  const resetCanvasNavigationState = () => {
    clearTouchGestureState();
    if (cameraUpdateFrameRef.current !== null) {
      window.cancelAnimationFrame(cameraUpdateFrameRef.current);
      cameraUpdateFrameRef.current = null;
    }
    pendingPanDeltaRef.current = { x: 0, y: 0 };
    pendingSetCameraRef.current = null;
    clearLongPress();
    dispatch({ type: "CLEAR_PREVIEW_ENTITY" });
    setDraftEntity(null);
    setOpeningPlacementPreview(null);
    setResizeHint(null);
    setHoveredSelectedEntityId(null);
    finishInteraction();
  };

  const lastResetNavigationSignalRef = useRef(resetNavigationSignal);
  useEffect(() => {
    if (resetNavigationSignal !== lastResetNavigationSignalRef.current) {
      lastResetNavigationSignalRef.current = resetNavigationSignal;
      resetCanvasNavigationState();
    }
  }, [resetNavigationSignal]);

  const handleWheel = (event: ReactWheelEvent<SVGSVGElement>) => {
    event.preventDefault();
    const rect = svgRef.current?.getBoundingClientRect();
    const pivot = {
      x: event.clientX - (rect?.left ?? 0),
      y: event.clientY - (rect?.top ?? 0),
    };
    const factor = event.deltaY > 0 ? 0.92 : 1.08;
    dispatch({ type: "ZOOM_CAMERA", nextZoom: state.camera.zoom * factor, pivot });
  };

  const centerFrameWorkspace = () => {
    const workspace = svgRef.current;
    if (!workspace || !frameTargetBounds) {
      return;
    }

    const padding = 4;
    const width = Math.max(1, frameTargetBounds.maxX - frameTargetBounds.minX + padding * 2);
    const height = Math.max(1, frameTargetBounds.maxY - frameTargetBounds.minY + padding * 2);
    const viewportWidth = workspace.clientWidth;
    const viewportHeight = workspace.clientHeight;
    const nextZoom = clamp(Math.min(viewportWidth / width, viewportHeight / height), MIN_ZOOM, MAX_ZOOM);

    const centerX = (frameTargetBounds.minX + frameTargetBounds.maxX) / 2;
    const centerY = (frameTargetBounds.minY + frameTargetBounds.maxY) / 2;

    dispatch({
      type: "SET_CAMERA",
      camera: {
        zoom: nextZoom,
        x: viewportWidth / 2 - centerX * nextZoom,
        y: viewportHeight / 2 - centerY * nextZoom,
      },
    });
  };

  const handleZoomSliderChange = (value: number) => {
    const workspace = svgRef.current;
    if (!workspace) {
      return;
    }
    if (sliderZoomTargetWorld) {
      dispatch({
        type: "SET_CAMERA",
        camera: {
          zoom: value,
          x: workspace.clientWidth / 2 - sliderZoomTargetWorld.x * value,
          y: workspace.clientHeight / 2 - sliderZoomTargetWorld.y * value,
        },
      });
      return;
    }
    dispatch({
      type: "ZOOM_CAMERA",
      nextZoom: value,
      pivot: {
        x: workspace.clientWidth / 2,
        y: workspace.clientHeight / 2,
      },
    });
  };

  const handleEntityDown = (event: ReactPointerEvent<SVGGElement>, entity: MapEntity) => {
    setOpeningPlacementPreview(null);
    setHoveredSmartGuideEntityId(null);

    event.stopPropagation();
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      event.preventDefault();
    }

    if (registerTouchPointer(event)) {
      return;
    }

    if (state.activeTool === "text") {
      const world = getEventWorld(event);
      if (entity.type === "text") {
        dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: entity.id } });

        interactionRef.current = {
          type: "drag-entity",
          pointerId: event.pointerId,
          pointerType: event.pointerType,
          startScreen: { x: event.clientX, y: event.clientY },
          startWorld: world,
          targetId: entity.id,
          entitySnapshot: entity,
        };
        svgRef.current?.setPointerCapture(event.pointerId);
        return;
      }

      openCreateTextModal(world);
      return;
    }

    if (state.activeTool === "bumpout") {
      const world = getEventWorld(event);
      const snap = nearestRectangleEdge(world, bumpOutHostRectangles);
      if (!snap || snap.distance > BUMPOUT_EDGE_SNAP_THRESHOLD) {
        return;
      }
      if (isSnapOnConnectedEdge(snap, conditionedConnectedEdgeRanges.carveById)) {
        return;
      }
      const hostRect = bumpOutHostRectangles.find((candidate) => candidate.id === snap.rectId);
      if (!hostRect) {
        return;
      }
      const placed = createBumpOutFromEdge(
        snap,
        rectBoundsFromEntity(hostRect),
        bumpOutConfig.flats,
        bumpOutConfig.longEdgeFt,
      );
      dispatch({ type: "UPSERT_ENTITY", entity: placed });
      dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
      maybeAutoReturnToSelect("bumpout");
      return;
    }

    if (state.activeTool === "rectangle") {
      const selection = state.selection;
      const isSelectedRectangle =
        entity.type === "rectangle" &&
        selection.kind === "entity" &&
        selection.id === entity.id;

      if (isSelectedRectangle) {
        const world = getEventWorld(event);
        interactionRef.current = {
          type: "drag-entity",
          pointerId: event.pointerId,
          pointerType: event.pointerType,
          startScreen: { x: event.clientX, y: event.clientY },
          startWorld: world,
          targetId: entity.id,
          entitySnapshot: entity,
        };
        svgRef.current?.setPointerCapture(event.pointerId);
        return;
      }

      const world = getEventWorld(event);
      const selectedRectangleId =
        selection.kind === "entity" &&
        floor.entities.some((candidate) => candidate.id === selection.id && candidate.type === "rectangle")
          ? selection.id
          : null;
      const drawStartRectangles = selectedRectangleId
        ? rectangleEntities.filter((candidate) => candidate.id !== selectedRectangleId)
        : rectangleEntities;
      const nearestEdge = nearestRectangleEdge(world, drawStartRectangles);

      if (nearestEdge && nearestEdge.distance <= RECT_DRAW_START_EDGE_SNAP_THRESHOLD) {
        const snappedStart = { x: Math.round(nearestEdge.x), y: Math.round(nearestEdge.y) };
        const nextEntity = createEntityFromTool("rectangle", snappedStart.x, snappedStart.y);
        nextEntity.width = 1;
        nextEntity.height = 1;

        startRectangleCanvasLongPress(
          event.pointerId,
          snappedStart,
          { x: event.clientX, y: event.clientY },
        );

        interactionRef.current = {
          type: "draw-rect",
          pointerId: event.pointerId,
          pointerType: event.pointerType,
          startScreen: { x: event.clientX, y: event.clientY },
          startWorld: snappedStart,
          entitySnapshot: nextEntity,
          sourceRectangleId: nearestEdge.rectId,
          dragStarted: false,
        };
        svgRef.current?.setPointerCapture(event.pointerId);
        return;
      }

      if (entity.type === "rectangle") {
        
        const bounds = rectBoundsFromEntity(entity);
        const distanceToNearestEdge = Math.min(
          Math.abs(world.x - bounds.x),
          Math.abs(bounds.x + bounds.width - world.x),
          Math.abs(world.y - bounds.y),
          Math.abs(bounds.y + bounds.height - world.y),
        );

        if (distanceToNearestEdge <= RECT_DRAW_START_EDGE_SNAP_THRESHOLD) {
          const baseStart = snapPointToGrid(world);
          const snappedStart = snapRectangleStartToNearbyEdge(baseStart, rectangleEntities);
          const nextEntity = createEntityFromTool("rectangle", snappedStart.x, snappedStart.y);
          nextEntity.width = 1;
          nextEntity.height = 1;

          startRectangleCanvasLongPress(
            event.pointerId,
            snappedStart,
            { x: event.clientX, y: event.clientY },
          );

          interactionRef.current = {
            type: "draw-rect",
            pointerId: event.pointerId,
            pointerType: event.pointerType,
            startScreen: { x: event.clientX, y: event.clientY },
            startWorld: snappedStart,
            entitySnapshot: nextEntity,
            sourceRectangleId: entity.id,
            dragStarted: false,
          };
          svgRef.current?.setPointerCapture(event.pointerId);
          return;
        }

        dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: entity.id } });
        return;
      }
      return;
    }

    if (state.activeTool === "door") {
      const world = getEventWorld(event);
      if (entity.type === "door") {
        const isSelected = state.selection.kind === "entity" && state.selection.id === entity.id;
        if (isSelected) {
          const canFlipWithTap = !isSlidingDoor(entity);
          interactionRef.current = {
            type: "drag-entity",
            pointerId: event.pointerId,
            pointerType: event.pointerType,
            startScreen: { x: event.clientX, y: event.clientY },
            startWorld: world,
            targetId: entity.id,
            entitySnapshot: entity,
            tapAction: canFlipWithTap ? "flip-door" : undefined,
            dragStarted: false,
          };
          svgRef.current?.setPointerCapture(event.pointerId);
          return;
        }

        dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: entity.id } });
        return;
      }

      const placed = tryPlaceDoorOrWindow("door", world, getDefaultDoorKind());
      if (!placed) {
        return;
      }
      dispatch({ type: "UPSERT_ENTITY", entity: placed });
      dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
      maybeAutoReturnToSelect("door");
      return;
    }

    if (state.activeTool === "window") {
      const world = getEventWorld(event);
      if (entity.type === "window") {
        dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: entity.id } });

        interactionRef.current = {
          type: "drag-entity",
          pointerId: event.pointerId,
          pointerType: event.pointerType,
          startScreen: { x: event.clientX, y: event.clientY },
          startWorld: world,
          targetId: entity.id,
          entitySnapshot: entity,
        };
        svgRef.current?.setPointerCapture(event.pointerId);
        return;
      }

      const placed = tryPlaceDoorOrWindow("window", world);
      if (!placed) {
        return;
      }
      dispatch({ type: "UPSERT_ENTITY", entity: placed });
      dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
      maybeAutoReturnToSelect("window");
      return;
    }

    if (state.activeTool === "skylight") {
      const world = getEventWorld(event);
      if (entity.type === "skylight") {
        dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: entity.id } });
        interactionRef.current = {
          type: "drag-entity",
          pointerId: event.pointerId,
          pointerType: event.pointerType,
          startScreen: { x: event.clientX, y: event.clientY },
          startWorld: world,
          targetId: entity.id,
          entitySnapshot: entity,
        };
        svgRef.current?.setPointerCapture(event.pointerId);
        return;
      }

      const hostRectangle = findRectangleContainingPoint(world, rectangleEntities);
      if (!hostRectangle) {
        return;
      }

      const nextEntity = createEntityFromTool("skylight", Math.round(world.x), Math.round(world.y));
      nextEntity.metadata = {
        ...nextEntity.metadata,
        hostRectId: hostRectangle.id,
      };
      interactionRef.current = {
        type: "draw-rect",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startScreen: { x: event.clientX, y: event.clientY },
        startWorld: { x: Math.round(world.x), y: Math.round(world.y) },
        entitySnapshot: nextEntity,
        sourceRectangleId: undefined,
        dragStarted: false,
      };
      svgRef.current?.setPointerCapture(event.pointerId);
      return;
    }

    const wasSelected =
      state.selection.kind === "entity" &&
      state.selection.id === entity.id;

    if (state.activeTool === "select" && entity.type === "door") {
      const world = getEventWorld(event);
      if (wasSelected) {
        const canFlipWithTap = !isSlidingDoor(entity);
        interactionRef.current = {
          type: "drag-entity",
          pointerId: event.pointerId,
          pointerType: event.pointerType,
          startScreen: { x: event.clientX, y: event.clientY },
          startWorld: world,
          targetId: entity.id,
          entitySnapshot: entity,
          tapAction: canFlipWithTap ? "flip-door" : undefined,
          dragStarted: false,
        };
        svgRef.current?.setPointerCapture(event.pointerId);
        return;
      }

      interactionRef.current = {
        type: "pan",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startScreen: { x: event.clientX, y: event.clientY },
        startWorld: world,
        dragStarted: false,
        tapAction: "select-entity",
        targetId: entity.id,
      };
      svgRef.current?.setPointerCapture(event.pointerId);
      return;
    }

    if (state.activeTool === "select" && !wasSelected) {
      const world = getEventWorld(event);
      interactionRef.current = {
        type: "pan",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startScreen: { x: event.clientX, y: event.clientY },
        startWorld: world,
        dragStarted: false,
        tapAction: "select-entity",
        targetId: entity.id,
      };
      svgRef.current?.setPointerCapture(event.pointerId);
      return;
    }

    dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: entity.id } });

    if (state.activeTool !== "select") {
      return;
    }

    const world = getEventWorld(event);

    if (entity.type === "window") {
      interactionRef.current = {
        type: "drag-entity",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startScreen: { x: event.clientX, y: event.clientY },
        startWorld: world,
        targetId: entity.id,
        entitySnapshot: entity,
      };
      svgRef.current?.setPointerCapture(event.pointerId);
      return;
    }

    if (entity.type === "skylight") {
      interactionRef.current = {
        type: "drag-entity",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startScreen: { x: event.clientX, y: event.clientY },
        startWorld: world,
        targetId: entity.id,
        entitySnapshot: entity,
      };
      svgRef.current?.setPointerCapture(event.pointerId);
      return;
    }

    interactionRef.current = {
      type: "drag-entity",
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startScreen: { x: event.clientX, y: event.clientY },
      startWorld: world,
      targetId: entity.id,
      entitySnapshot: entity,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const handleWallPointDown = (event: ReactPointerEvent<SVGCircleElement>, point: WallPoint) => {
    event.stopPropagation();
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      event.preventDefault();
    }

    if (registerTouchPointer(event)) {
      return;
    }

    if (state.activeTool === "text") {
      const world = getEventWorld(event);
      openCreateTextModal(world);
      return;
    }

    dispatch({ type: "SET_SELECTION", selection: { kind: "wallPoint", id: point.id } });

    if (state.activeTool !== "select" && state.activeTool !== "wall") {
      return;
    }

    const world = getEventWorld(event);
    interactionRef.current = {
      type: "drag-wall-point",
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startScreen: { x: event.clientX, y: event.clientY },
      startWorld: world,
      targetId: point.id,
      pointSnapshot: point,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const handleWallSegmentClick = (event: ReactPointerEvent<SVGLineElement>, segment: WallSegment) => {
    event.stopPropagation();
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      event.preventDefault();
    }

    if (registerTouchPointer(event)) {
      return;
    }

    if (state.activeTool === "text") {
      const world = getEventWorld(event);
      openCreateTextModal(world);
      return;
    }

    dispatch({ type: "SET_SELECTION", selection: { kind: "wallSegment", id: segment.id } });
  };

  const handleWallDimensionEdit = (segment: WallSegment) => {
    const start = pointById.get(segment.startPointId);
    const end = pointById.get(segment.endPointId);
    if (!start || !end) {
      return;
    }
    const current = distance(start, end).toFixed(1);
    const next = window.prompt("Wall length (ft)", current);
    if (!next) {
      return;
    }
    const numeric = Number(next);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      return;
    }
    dispatch({ type: "SET_WALL_SEGMENT_LENGTH", segmentId: segment.id, lengthFt: numeric });
  };

  const setResizeHintZone = (entityId: string, zone: ResizeHintZone) => {
    setResizeHint({ entityId, zone });
  };

  const clearResizeHintZone = (entityId: string, zone: ResizeHintZone) => {
    setResizeHint((current) =>
      current && current.entityId === entityId && current.zone === zone ? null : current,
    );
  };

  const startRectangleResize = (
    event: ReactPointerEvent<SVGElement>,
    entity: MapEntity,
    handle: ResizeHandle,
  ) => {
    if (!isBumpOutResizeHandleAllowed(entity, handle)) {
      return;
    }

    event.stopPropagation();
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      event.preventDefault();
    }

    if (registerTouchPointer(event)) {
      return;
    }

    setResizeHintZone(entity.id, `rect-${handle}` as ResizeHintZone);

    dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: entity.id } });
    interactionRef.current = {
      type: "resize-rect",
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startScreen: { x: event.clientX, y: event.clientY },
      startWorld: getEventWorld(event),
      targetId: entity.id,
      entitySnapshot: entity,
      resizeHandle: handle,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const startCapeCodDividerDrag = (
    event: ReactPointerEvent<SVGElement>,
    entity: MapEntity,
    side: "start" | "end",
  ) => {
    event.stopPropagation();
    event.preventDefault();
    if (event.button !== 0 || registerTouchPointer(event)) {
      return;
    }
    clearLongPress();
    setHoveredSelectedEntityId(null);
    interactionRef.current = {
      type: "drag-cape-cod-divider",
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startScreen: { x: event.clientX, y: event.clientY },
      startWorld: getEventWorld(event),
      targetId: entity.id,
      entitySnapshot: entity,
      dividerSide: side,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
    dispatch({ type: "SET_PREVIEW_ENTITY", entity });
  };

  const startWindowResize = (
    event: ReactPointerEvent<SVGElement>,
    entity: MapEntity,
    handleHint: "start" | "end",
  ) => {
    event.stopPropagation();
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      event.preventDefault();
    }

    if (registerTouchPointer(event)) {
      return;
    }

    const startWorld = getEventWorld(event);
    const bumpOutSegment = getHostBumpOutSegment(entity, rectangleEntities);
    if (bumpOutSegment && bumpOutSegment.length > Number.EPSILON) {
      const dx = bumpOutSegment.end.x - bumpOutSegment.start.x;
      const dy = bumpOutSegment.end.y - bumpOutSegment.start.y;
      const pointerAxis =
        ((startWorld.x - bumpOutSegment.start.x) * dx +
          (startWorld.y - bumpOutSegment.start.y) * dy) /
        bumpOutSegment.length;
      const centerAxis =
        ((entity.x - bumpOutSegment.start.x) * dx +
          (entity.y - bumpOutSegment.start.y) * dy) /
        bumpOutSegment.length;
      const resolvedHandle = pointerAxis < centerAxis ? "start" : pointerAxis > centerAxis ? "end" : handleHint;

      setResizeHintZone(entity.id, `window-${resolvedHandle}` as ResizeHintZone);

      dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: entity.id } });
      interactionRef.current = {
        type: "resize-window",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startScreen: { x: event.clientX, y: event.clientY },
        startWorld,
        targetId: entity.id,
        entitySnapshot: entity,
        windowHandle: resolvedHandle,
      };
      svgRef.current?.setPointerCapture(event.pointerId);
      return;
    }

    const edge = (entity.metadata.edge as RectEdge | undefined) ?? "top";
    const horizontalEdge = edge === "top" || edge === "bottom";
    const pointerAxis = horizontalEdge ? startWorld.x : startWorld.y;
    const centerAxis = horizontalEdge ? entity.x : entity.y;
    const resolvedHandle = pointerAxis < centerAxis ? "start" : pointerAxis > centerAxis ? "end" : handleHint;

    setResizeHintZone(entity.id, `window-${resolvedHandle}` as ResizeHintZone);

    dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: entity.id } });
    interactionRef.current = {
      type: "resize-window",
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startScreen: { x: event.clientX, y: event.clientY },
      startWorld,
      targetId: entity.id,
      entitySnapshot: entity,
      windowHandle: resolvedHandle,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const startSkylightResize = (event: ReactPointerEvent<SVGElement>, entity: MapEntity, handle: ResizeHandle) => {
    event.stopPropagation();
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      event.preventDefault();
    }

    if (registerTouchPointer(event)) {
      return;
    }

    dispatch({ type: "SET_SELECTION", selection: { kind: "entity", id: entity.id } });
    interactionRef.current = {
      type: "resize-rect",
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startScreen: { x: event.clientX, y: event.clientY },
      startWorld: getEventWorld(event),
      targetId: entity.id,
      entitySnapshot: entity,
      resizeHandle: handle,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const renderedEntities = floor.entities
    .map((entity, index) => ({ entity, index }))
    .sort((a, b) => {
      const aLayer = a.entity.type === "rectangle" ? 0 : 1;
      const bLayer = b.entity.type === "rectangle" ? 0 : 1;
      if (aLayer !== bLayer) {
        return aLayer - bLayer;
      }
      return a.index - b.index;
    })
    .map((item) => item.entity);

  const previewAdjustedEntities = useMemo(() => {
    if (!state.previewEntity) {
      return renderedEntities;
    }
    return renderedEntities.map((entity) =>
      entity.id === state.previewEntity?.id ? state.previewEntity : entity,
    );
  }, [renderedEntities, state.previewEntity]);

  const displayEntities = useMemo(() => {
    if (!openingPlacementPreview) {
      return previewAdjustedEntities;
    }
    return [...previewAdjustedEntities, openingPlacementPreview];
  }, [openingPlacementPreview, previewAdjustedEntities]);

  const renderedNonTextEntities = displayEntities.filter((entity) => entity.type !== "text");
  const renderedTextEntities = displayEntities.filter((entity) => entity.type === "text");
  const supportingFloorForGhost = useMemo(() => {
    const orderedFloors = sortFloorsByPresetOrder(state.project.floors);
    const activeFloor = orderedFloors.find((candidate) => candidate.id === floor.id);
    if (!activeFloor) {
      return null;
    }

    const activePreset = activeFloor.floorPreset ?? inferFloorPresetFromName(activeFloor.name);
    if (isBasementPreset(activePreset)) {
      return (
        orderedFloors.find((candidate) => {
          if (candidate.id === activeFloor.id) {
            return false;
          }
          const candidatePreset = candidate.floorPreset ?? inferFloorPresetFromName(candidate.name);
          return candidatePreset === "FIRST_FLOOR";
        }) ?? null
      );
    }

    const activeIndex = orderedFloors.findIndex((candidate) => candidate.id === activeFloor.id);
    if (activeIndex <= 0) {
      return null;
    }

    return orderedFloors[activeIndex - 1] ?? null;
  }, [floor.id, state.project.floors]);
  const canShowSupportingFloorplan = Boolean(supportingFloorForGhost);
  const supportingFloorPointById = useMemo(
    () => new Map((supportingFloorForGhost?.wallPoints ?? []).map((point) => [point.id, point])),
    [supportingFloorForGhost],
  );
  const supportingFloorNonTextEntities = useMemo(() => {
    if (!supportingFloorForGhost) {
      return [] as MapEntity[];
    }
    return supportingFloorForGhost.entities
      .map((entity, index) => ({ entity, index }))
      .sort((a, b) => {
        const aLayer = a.entity.type === "rectangle" ? 0 : 1;
        const bLayer = b.entity.type === "rectangle" ? 0 : 1;
        if (aLayer !== bLayer) {
          return aLayer - bLayer;
        }
        return a.index - b.index;
      })
      .map((item) => item.entity)
      .filter((entity) => entity.type !== "text");
  }, [supportingFloorForGhost]);

  useEffect(() => {
    if (!canShowSupportingFloorplan && showSupportingFloorplan) {
      setShowSupportingFloorplan(false);
    }
  }, [canShowSupportingFloorplan, showSupportingFloorplan]);

  const duplicateConditionedBaseline = useMemo<DuplicateConditionedBaselineState | null>(() => {
    if (isActiveFloorFirst) {
      const orderedFloors = sortFloorsByPresetOrder(state.project.floors);
      const basementFloor =
        orderedFloors.find((candidate) => {
          const candidatePreset = candidate.floorPreset ?? inferFloorPresetFromName(candidate.name);
          return isBasementPreset(candidatePreset);
        }) ?? null;

      if (!basementFloor) {
        return null;
      }

      const baseline = basementFloor.entities
        .filter((entity) => entity.type === "rectangle")
        .map((entity) => rectBoundsFromEntity(entity));

      if (baseline.length === 0) {
        return null;
      }

      return {
        baseline,
        mode: "outside-baseline",
        unconditionedLabelBaseline: [],
      };
    }

    const orderedFloors = sortFloorsByPresetOrder(state.project.floors);
    const activeIndex = orderedFloors.findIndex((candidate) => candidate.id === floor.id);
    if (activeIndex <= 0) {
      return null;
    }

    const supportingFloor = orderedFloors[activeIndex - 1];
    if (!supportingFloor) {
      return null;
    }

    if (isActiveFloorAttic) {
      const baseline = supportingFloor.entities
        .filter((entity) => entity.type === "rectangle" && Boolean(entity.metadata.unconditioned))
        .map((entity) => rectBoundsFromEntity(entity));

      if (baseline.length === 0) {
        return null;
      }

      return {
        baseline,
        mode: "inside-baseline",
        unconditionedLabelBaseline: baseline,
      };
    }

    const baseline = supportingFloor.entities
      .filter((entity) => entity.type === "rectangle" && !Boolean(entity.metadata.unconditioned))
      .map((entity) => rectBoundsFromEntity(entity));
    const unconditionedLabelBaseline = supportingFloor.entities
      .filter((entity) => entity.type === "rectangle" && Boolean(entity.metadata.unconditioned))
      .map((entity) => rectBoundsFromEntity(entity));

    if (baseline.length === 0) {
      return null;
    }

    return {
      baseline,
      mode: "outside-baseline",
      unconditionedLabelBaseline,
    };
  }, [floor.id, isActiveFloorAttic, isActiveFloorFirst, state.project.floors]);

  // Overhang / over-unconditioned regions of a rectangle, shared by the hatch drawing and its area labels.
  const labeledOverflowRegionsFor = (entity: MapEntity): LabeledDuplicateOverflowRegion[] => {
    if (!duplicateConditionedBaseline || Boolean(entity.metadata.unconditioned)) {
      return [];
    }
    const cells = isBumpOutRectangle(entity)
      ? getBumpOutCellsByBaselineMode(entity, duplicateConditionedBaseline.baseline, duplicateConditionedBaseline.mode)
      : (duplicateConditionedBaseline.mode === "outside-baseline"
          ? getCellsOutsideDuplicateConditionedBaseline
          : getCellsInsideDuplicateConditionedBaseline)(
          { x: entity.x, y: entity.y, width: Math.max(entity.width, 0.4), height: Math.max(entity.height, 0.4) },
          duplicateConditionedBaseline.baseline,
        );
    return buildLabeledDuplicateOverflowRegions(cells, duplicateConditionedBaseline.unconditionedLabelBaseline ?? []);
  };

  // Every label on the map is drawn in one layer above all shapes (windows, doors, utilities...), so nothing covers them.
  const renderEntityLabels = (entity: MapEntity) => {
    const selected = state.selection.kind === "entity" && state.selection.id === entity.id;
    if (entity.type === "rectangle") {
      const inputs = rectangleLabelInputs(entity, sharedCeilingOverlayPlacement);
      const plan = planRectangleLabels(inputs.input);
      const worldPoints = isBumpOutRectangle(entity)
        ? getBumpOutRenderPoints(entity).map((point) => ({ x: entity.x + point.x, y: entity.y + point.y }))
        : [];
      const ownerAreaFt2 = isBumpOutRectangle(entity)
        ? polygonAreaSquareFeet(getBumpOutRenderPoints(entity))
        : Math.max(entity.width, 0.4) * Math.max(entity.height, 0.4);
      return (
        <>
          {!isActiveFloorAttic && sharedCeilingOverlayPlacement.visibleIds.has(entity.id) && (
            <RectangleCeilingOverlay entity={entity} anchor={sharedCeilingOverlayPlacement.anchorById.get(entity.id)} />
          )}
          {plan.mode === "inside" && (
            <>
              <text
                x={inputs.textCenterX}
                y={plan.areaY}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="rgba(235, 246, 255, 0.94)"
                fontSize={plan.areaFont}
                fontWeight={800}
                letterSpacing="0.02em"
                style={{ fontSize: `${plan.areaFont}px` }}
              >
                {inputs.input.areaText}
              </text>
              <text
                x={inputs.textCenterX}
                y={plan.dimensionsY}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="rgba(235, 246, 255, 0.9)"
                fontSize={plan.dimensionsFont}
                fontWeight={700}
                style={{ fontSize: `${plan.dimensionsFont}px` }}
              >
                {inputs.input.dimensionsText}
              </text>
              {inputs.input.name && (
                <text
                  x={inputs.textCenterX}
                  y={plan.nameY}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#ffffff"
                  fontSize={plan.nameFont}
                  fontWeight={900}
                  style={{ fontSize: `${plan.nameFont}px` }}
                >
                  {inputs.input.name}
                </text>
              )}
            </>
          )}
          {labeledOverflowRegionsFor(entity).map(({ region, label }, regionIndex) => {
            const regionAreaFt2 = isBumpOutRectangle(entity)
              ? Math.max(1, Math.round(overflowRegionGeometricAreaSquareFeet(worldPoints, region)))
              : region.cells.length;
            const labelFontSize = clampValue(
              Math.min(region.maxX - region.minX, region.maxY - region.minY) * 0.22,
              0.34,
              0.62,
            );
            // A region that is the whole rectangle repeats the rectangle's own area, so its label is dropped;
            // otherwise it moves clear of the rectangle's labels.
            const overflowLabel =
              regionAreaFt2 >= ownerAreaFt2 * OVERFLOW_DUPLICATE_COVERAGE
                ? null
                : placeOverflowLabel({
                    cells: region.cells,
                    center: { x: (region.minX + region.maxX) / 2, y: (region.minY + region.maxY) / 2 + labelFontSize * 0.1 },
                    text: `${regionAreaFt2} FT²`,
                    fontSize: labelFontSize,
                    avoid: rectangleLabelAvoidBoxes(entity, sharedCeilingOverlayPlacement),
                  });
            return (
              overflowLabel && (
                <text
                  key={`${entity.id}-overflow-label-${label}-${regionIndex}`}
                  x={overflowLabel.x - entity.x}
                  y={overflowLabel.y - entity.y + overflowLabel.fontSize * 0.2}
                  textAnchor="middle"
                  fill="#6d4f09"
                  fontSize={overflowLabel.fontSize}
                  fontWeight={900}
                  stroke="rgba(255, 252, 237, 0.72)"
                  strokeWidth={0.028}
                  paintOrder="stroke"
                >
                  {`${regionAreaFt2} FT²`}
                </text>
              )
            );
          })}
        </>
      );
    }
    const sizeText = `${fmtFeet(entity.width)} x ${fmtFeet(entity.height)}`;
    if (entity.type === "door") {
      const edge = (entity.metadata.edge as RectEdge | undefined) ?? "top";
      const flipSign = Boolean(entity.metadata.flipped) ? -1 : 1;
      const labelY = flipSign === 1 ? -WINDOW_LABEL_OFFSET : WINDOW_LABEL_OFFSET;
      const renderedLabelY =
        selected && edge === "bottom" ? pushLabelFurtherFromOpening(labelY, OPENING_LABEL_UNDER_SELECTED_PADDING) : labelY;
      return (
        <>
          <text
            x={0}
            y={renderedLabelY}
            textAnchor="middle"
            fill={OPENING_SIZE_LABEL_COLOR}
            fontSize={OPENING_SIZE_LABEL_FONT_SIZE}
            fontWeight={900}
            transform={edge === "bottom" ? `rotate(180 0 ${renderedLabelY})` : undefined}
          >
            {sizeText}
          </text>
          {getDoorKind(entity) === "sliding" && (
            <text
              x={0}
              y={-renderedLabelY}
              textAnchor="middle"
              fill={OPENING_SIZE_LABEL_COLOR}
              fontSize={OPENING_SIZE_LABEL_FONT_SIZE * 0.78}
              fontWeight={900}
              transform={edge === "bottom" ? `rotate(180 0 ${-renderedLabelY})` : undefined}
            >
              SLIDING DOOR
            </text>
          )}
        </>
      );
    }
    if (entity.type === "window") {
      const windowLabelY = getWindowExteriorLabelY(entity, rectangleEntities, selected);
      const normalizedRotation = ((entity.rotation % 360) + 360) % 360;
      const labelNeedsFlip = normalizedRotation > 90 && normalizedRotation < 270;
      return (
        <text
          x={0}
          y={windowLabelY}
          textAnchor="middle"
          fill={OPENING_SIZE_LABEL_COLOR}
          fontSize={OPENING_SIZE_LABEL_FONT_SIZE}
          fontWeight={900}
          transform={labelNeedsFlip ? `rotate(180 0 ${windowLabelY})` : undefined}
        >
          {sizeText}
        </text>
      );
    }
    if (entity.type === "skylight") {
      return (
        <text
          x={0}
          y={entity.height / 2 + 0.88 + (selected ? OPENING_LABEL_UNDER_SELECTED_PADDING : 0)}
          textAnchor="middle"
          fill={OPENING_SIZE_LABEL_COLOR}
          fontSize={OPENING_SIZE_LABEL_FONT_SIZE}
          fontWeight={900}
        >
          {sizeText}
        </text>
      );
    }
    if (isUtilityEntityType(entity.type)) {
      return (
        entity.label && (
          <text
            x={0}
            y={entity.height / 2 + 0.72}
            textAnchor="middle"
            className="map-text-label"
            fill={getTextColor(String(entity.metadata.color ?? "WHITE"))}
            fontSize={0.74}
            style={{ fontSize: "0.74px" }}
          >
            {entity.label.toUpperCase()}
          </text>
        )
      );
    }
    return (
      entity.label &&
      entity.type !== "text" && (
        <text x={0} y={entity.height / 2 + 0.6} textAnchor="middle" className="object-label">
          {entity.label}
        </text>
      )
    );
  };

  // Zone outlines sit above the rectangles and under windows, doors and every label; badges are drawn by the zone layer.
  const zoneLines = useZoneLines();
  const firstNonRectangleIndex = renderedNonTextEntities.findIndex((entity) => entity.type !== "rectangle");
  const zoneLinesLayer =
    zoneLines.length > 0 ? (
      <g
        className="map-zone-lines"
        pointerEvents="none"
        dangerouslySetInnerHTML={{
          __html: zoneOverlayMarkup(zoneLines, state.camera.zoom, { idPrefix: "zone-line", inset: 3, width: 2, radius: 8, parts: "lines" }),
        }}
      />
    ) : null;

  const selectedEntityForTopHighlight = (() => {
    const selection = state.selection;
    if (selection.kind !== "entity") {
      return null;
    }
    return floor.entities.find((entity) => entity.id === selection.id) ?? null;
  })();

  const smartGuideEntityForTopHighlight = (() => {
    if (state.activeTool === "select") {
      return null;
    }
    if (!hoveredSmartGuideEntityId) {
      return null;
    }
    if (interactionRef.current.type !== "none") {
      return null;
    }
    const hovered = floor.entities.find((entity) => entity.id === hoveredSmartGuideEntityId);
    if (!hovered) {
      return null;
    }
    if (!matchesSmartGuideTool(hovered, state.activeTool)) {
      return null;
    }
    if (state.selection.kind === "entity" && state.selection.id === hovered.id) {
      return null;
    }
    return hovered;
  })();

  const renderTopSelectionHighlight = (entity: MapEntity): ReactElement | null => {
    const stroke = "#ffe59a";

    if (entity.type === "text") {
      const bounds = getTextBounds(entity.label, getTextSize(entity));
      return (
        <rect
          x={bounds.selectionX}
          y={bounds.selectionY}
          width={bounds.selectionWidth}
          height={bounds.selectionHeight}
          fill="transparent"
          stroke={stroke}
          strokeWidth={0.16}
          rx={0.1}
        />
      );
    }

    if (entity.type === "rectangle") {
      if (isBumpOutRectangle(entity)) {
        return (
          <path
            d={`${bumpOutPath(getBumpOutRenderPoints(entity))} Z`}
            fill="none"
            stroke={stroke}
            strokeWidth={0.28}
            strokeLinejoin="round"
          />
        );
      }

      return (
        <rect
          x={0}
          y={0}
          width={Math.max(entity.width, 0.4)}
          height={Math.max(entity.height, 0.4)}
          rx={0.1}
          fill="transparent"
          stroke={stroke}
          strokeWidth={0.28}
        />
      );
    }

    if (entity.type === "window") {
      return (
        <rect
          x={-entity.width / 2 - WINDOW_SELECTION_PADDING}
          y={-WINDOW_FILL_THICKNESS / 2 - WINDOW_SELECTION_PADDING}
          width={entity.width + WINDOW_SELECTION_PADDING * 2}
          height={WINDOW_FILL_THICKNESS + WINDOW_SELECTION_PADDING * 2}
          fill="transparent"
          stroke={stroke}
          strokeWidth={0.2}
          rx={0.14}
        />
      );
    }

    if (entity.type === "door") {
      const doorVisualWidth = Math.max(1, getDoorVisualWidth(entity));
      const doorKind = getDoorKind(entity);
      if (doorKind === "sliding") {
        return (
          <rect
            x={-doorVisualWidth / 2 - WINDOW_SELECTION_PADDING}
            y={-WINDOW_FILL_THICKNESS / 2 - WINDOW_SELECTION_PADDING}
            width={doorVisualWidth + WINDOW_SELECTION_PADDING * 2}
            height={WINDOW_FILL_THICKNESS + WINDOW_SELECTION_PADDING * 2}
            fill="transparent"
            stroke={stroke}
            strokeWidth={0.2}
            rx={0.14}
          />
        );
      }

      const flipSign = Boolean(entity.metadata.flipped) ? -1 : 1;
      return (
        <rect
          x={-doorVisualWidth / 2 - 0.2}
          y={(flipSign === 1 ? 0 : -doorVisualWidth) - 0.2}
          width={doorVisualWidth + 0.4}
          height={doorVisualWidth + 0.4}
          fill="transparent"
          stroke={stroke}
          strokeWidth={0.2}
          rx={0.14}
        />
      );
    }

    if (entity.type === "line") {
      const pad = 0.24;
      const minX = Math.min(0, entity.width) - pad;
      const minY = Math.min(0, entity.height) - pad;
      const maxX = Math.max(0, entity.width) + pad;
      const maxY = Math.max(0, entity.height) + pad;
      return (
        <rect
          x={minX}
          y={minY}
          width={Math.max(0.4, maxX - minX)}
          height={Math.max(0.4, maxY - minY)}
          fill="transparent"
          stroke={stroke}
          strokeWidth={0.2}
          rx={0.14}
        />
      );
    }

    return (
      <rect
        x={-entity.width / 2 - 0.2}
        y={-entity.height / 2 - 0.2}
        width={Math.max(entity.width, 0.4) + 0.4}
        height={Math.max(entity.height, 0.4) + 0.4}
        fill="transparent"
        stroke={stroke}
        strokeWidth={0.2}
        rx={0.14}
      />
    );
  };
  const hideLinearMarkers =
    interactionRef.current.type === "draw-rect" ||
    (interactionRef.current.type === "resize-rect" && interactionRef.current.entitySnapshot?.type === "rectangle") ||
    (interactionRef.current.type === "drag-entity" && interactionRef.current.entitySnapshot?.type === "rectangle");

  const resizeCueRectangleEntity =
    state.previewEntity?.type === "rectangle" ? state.previewEntity : selectedRectangleEntity;

  const hideCameraControls =
    interactionRef.current.type === "draw-rect" && interactionRef.current.entitySnapshot?.type === "rectangle";
  const showCameraTools = !cameraPanelCollapsed && !hideCameraControls;
  const activeResizeInteraction =
    interactionRef.current.type === "resize-rect" ||
    interactionRef.current.type === "resize-window" ||
    interactionRef.current.type === "resize-skylight";
  const activeResizeZone: ResizeHintState | null = (() => {
    if (resizeHint) {
      return resizeHint;
    }

    const interaction = interactionRef.current;
    if ((interaction.type === "resize-rect" || interaction.type === "resize-skylight") && interaction.targetId && interaction.resizeHandle) {
      return { entityId: interaction.targetId, zone: `rect-${interaction.resizeHandle}` as ResizeHintZone };
    }

    if (interaction.type === "resize-window" && interaction.targetId && interaction.windowHandle) {
      return { entityId: interaction.targetId, zone: `window-${interaction.windowHandle}` as ResizeHintZone };
    }

    return null;
  })();

  const resizeCursorAngle = (() => {
    const target = activeResizeZone;
    if (!target) {
      return 0;
    }

    switch (target.zone) {
      case "rect-n":
      case "rect-s":
        return 90;
      case "rect-ne":
      case "rect-sw":
        return -45;
      case "rect-nw":
      case "rect-se":
        return 45;
      case "window-start":
      case "window-end": {
        const entity = floor.entities.find((candidate) => candidate.id === target.entityId);
        if (!entity) {
          return 0;
        }
        const edge = (entity.metadata.edge as RectEdge | undefined) ?? "top";
        return edge === "left" || edge === "right" ? 90 : 0;
      }
      case "rect-e":
      case "rect-w":
      default:
        return 0;
    }
  })();
  const showResizeCursorOverlay = Boolean(resizeHint) || activeResizeInteraction;
  const resizeCursorWorld = interactionRef.current.latestWorld ?? hoverWorld;
  const resizeCursorScreen = resizeCursorWorld
    ? {
        x: state.camera.x + resizeCursorWorld.x * state.camera.zoom,
        y: state.camera.y + resizeCursorWorld.y * state.camera.zoom,
      }
    : null;
  const draggingEntity = interactionRef.current.type === "drag-entity";
  const hoveringSelectedEntity =
    state.selection.kind === "entity" &&
    hoveredSelectedEntityId !== null &&
    hoveredSelectedEntityId === state.selection.id;
  const showMoveCursorOverlay =
    interactionRef.current.type !== "drag-cape-cod-divider" &&
    !showResizeCursorOverlay && (draggingEntity || hoveringSelectedEntity);
  const moveCursorWorld = interactionRef.current.latestWorld ?? hoverWorld;
  const moveCursorScreen = pointerScreen ??
    (moveCursorWorld
      ? {
          x: state.camera.x + moveCursorWorld.x * state.camera.zoom,
          y: state.camera.y + moveCursorWorld.y * state.camera.zoom,
        }
      : null);
  const showCustomCursorOverlay =
    (showResizeCursorOverlay && resizeCursorScreen) ||
    (showMoveCursorOverlay && moveCursorScreen);
  const showCollapsedEditIcon =
    Boolean(selectedEditableEntity) &&
    collapsedSelectionPanelEntityId === selectedEditableEntity?.id;
  const hideSelectionEditModalDuringInteraction =
    activeSelectionPanelEntityId !== null &&
    (
      (interactionRef.current.type === "drag-entity" &&
        interactionRef.current.targetId === activeSelectionPanelEntityId) ||
      interactionRef.current.type === "resize-rect" ||
      interactionRef.current.type === "resize-window" ||
      interactionRef.current.type === "resize-skylight" ||
      (interactionRef.current.type === "pan" && state.selection.kind === "entity")
    );
  const selectedBumpOutAngleBias = selectedBumpOutEntity ? getBumpOutAngleBias(selectedBumpOutEntity) : 0;
  const handleEntitySmartGuidePointerEnter = (event: ReactPointerEvent<SVGElement>, entity: MapEntity) => {
    const hoverCapableInput = event.pointerType === "mouse" || event.pointerType === "pen";
    if (!hoverCapableInput) {
      return;
    }
    if (!supportsPointerHover && event.pointerType !== "pen") {
      return;
    }
    if (!matchesSmartGuideTool(entity, state.activeTool)) {
      return;
    }
    if (interactionRef.current.type !== "none") {
      return;
    }
    setHoveredSmartGuideEntityId(entity.id);
  };

  const handleEntitySmartGuidePointerLeave = (entityId: string) => {
    setHoveredSmartGuideEntityId((current) => (current === entityId ? null : current));
  };

  const selectedBumpOutControlScreen = useMemo(() => {
    if (!selectedBumpOutEntity || viewportSize.width <= 0 || viewportSize.height <= 0) {
      return null;
    }
    const rect = rectBoundsFromEntity(selectedBumpOutEntity);
    const leftAnchorWorldX = rect.x - RECT_RESIZE_HANDLE_OUTSET;
    const leftAnchorScreenX = state.camera.x + leftAnchorWorldX * state.camera.zoom;
    const controlHalfWidthPx = 17;
    const gapFromAnchorPx = 10;
    const rawX = leftAnchorScreenX - (controlHalfWidthPx + gapFromAnchorPx);
    const rawY = state.camera.y + (rect.y + rect.height / 2) * state.camera.zoom;
    return {
      x: clampValue(rawX, 22, Math.max(22, viewportSize.width - 22)),
      y: clampValue(rawY, 64, Math.max(64, viewportSize.height - 64)),
    };
  }, [selectedBumpOutEntity, state.camera.x, state.camera.y, state.camera.zoom, viewportSize.height, viewportSize.width]);

  const orientationCompassLabels = useMemo(() => {
    const selectedIndex = ORIENTATION_ORDER.indexOf(state.project.orientation);
    const offset = selectedIndex >= 0 ? (selectedIndex - 4 + ORIENTATION_ORDER.length) % ORIENTATION_ORDER.length : 0;
    return ORIENTATION_POINT_POSITIONS.map((position, index) => {
      const labelIndex = (index + offset) % ORIENTATION_ORDER.length;
      return {
        ...position,
        label: ORIENTATION_ORDER[labelIndex],
      };
    });
  }, [state.project.orientation]);

  const focusSelectionHole = useMemo<{ path: string; bounds: WorldBounds } | null>(() => {
    const pathFromWorldPoints = (points: Point[]): { path: string; bounds: WorldBounds } | null => {
      if (points.length < 3) {
        return null;
      }
      const path = `${bumpOutPath(points)} Z`;
      const bounds = polygonBounds(points);
      return {
        path,
        bounds: {
          minX: bounds.x,
          minY: bounds.y,
          maxX: bounds.x + bounds.width,
          maxY: bounds.y + bounds.height,
        },
      };
    };

    const toWorldPoint = (entity: MapEntity, localX: number, localY: number): Point => {
      const rotationRad = (entity.rotation * Math.PI) / 180;
      const cos = Math.cos(rotationRad);
      const sin = Math.sin(rotationRad);
      return {
        x: entity.x + localX * cos - localY * sin,
        y: entity.y + localX * sin + localY * cos,
      };
    };

    const orientedRectPoints = (
      entity: MapEntity,
      centerX: number,
      centerY: number,
      width: number,
      height: number,
    ): Point[] => {
      const halfW = width / 2;
      const halfH = height / 2;
      return [
        toWorldPoint(entity, centerX - halfW, centerY - halfH),
        toWorldPoint(entity, centerX + halfW, centerY - halfH),
        toWorldPoint(entity, centerX + halfW, centerY + halfH),
        toWorldPoint(entity, centerX - halfW, centerY + halfH),
      ];
    };

    const selection = state.selection;
    if (selection.kind === "none") {
      return null;
    }

    if (selection.kind === "entity") {
      const selected = floor.entities.find((entity) => entity.id === selection.id);
      if (!selected) {
        return null;
      }
      if (selected.type === "rectangle") {
        if (isBumpOutRectangle(selected)) {
          const points = getBumpOutWorldPoints(selected);
          return pathFromWorldPoints(points);
        }

        const rect = rectBoundsFromEntity(selected);
        return {
          path: `M ${rect.x} ${rect.y} H ${rect.x + rect.width} V ${rect.y + rect.height} H ${rect.x} Z`,
          bounds: {
            minX: rect.x,
            minY: rect.y,
            maxX: rect.x + rect.width,
            maxY: rect.y + rect.height,
          },
        };
      }

      if (selected.type === "window") {
        const points = orientedRectPoints(
          selected,
          0,
          0,
          Math.max(1, selected.width),
          WINDOW_FILL_THICKNESS,
        );
        return pathFromWorldPoints(points);
      }

      if (selected.type === "door") {
        const doorKind = getDoorKind(selected);
        const doorVisualWidth = Math.max(1, getDoorVisualWidth(selected));

        if (doorKind === "sliding") {
          const points = orientedRectPoints(
            selected,
            0,
            0,
            doorVisualWidth,
            WINDOW_FILL_THICKNESS,
          );
          return pathFromWorldPoints(points);
        }

        const flipSign = Boolean(selected.metadata.flipped) ? -1 : 1;
        const localTop = flipSign === 1 ? 0 : -doorVisualWidth;
        const localBottom = localTop + doorVisualWidth;
        const points = [
          toWorldPoint(selected, -doorVisualWidth / 2, localTop),
          toWorldPoint(selected, doorVisualWidth / 2, localTop),
          toWorldPoint(selected, doorVisualWidth / 2, localBottom),
          toWorldPoint(selected, -doorVisualWidth / 2, localBottom),
        ];
        return pathFromWorldPoints(points);
      }

      const bounds = getEntityWorldBounds(selected);
      if (!bounds) {
        return null;
      }
      return {
        path: `M ${bounds.minX} ${bounds.minY} H ${bounds.maxX} V ${bounds.maxY} H ${bounds.minX} Z`,
        bounds,
      };
    }

    if (selection.kind === "wallPoint") {
      const point = pointById.get(selection.id);
      if (!point) {
        return null;
      }
      const pad = 0.42;
      return {
        path: `M ${point.x - pad} ${point.y - pad} H ${point.x + pad} V ${point.y + pad} H ${point.x - pad} Z`,
        bounds: {
          minX: point.x - pad,
          minY: point.y - pad,
          maxX: point.x + pad,
          maxY: point.y + pad,
        },
      };
    }

    const segment = floor.wallSegments.find((candidate) => candidate.id === selection.id);
    if (!segment) {
      return null;
    }
    const start = pointById.get(segment.startPointId);
    const end = pointById.get(segment.endPointId);
    if (!start || !end) {
      return null;
    }
    const pad = 0.4;
    const minX = Math.min(start.x, end.x) - pad;
    const minY = Math.min(start.y, end.y) - pad;
    const maxX = Math.max(start.x, end.x) + pad;
    const maxY = Math.max(start.y, end.y) + pad;
    return {
      path: `M ${minX} ${minY} H ${maxX} V ${maxY} H ${minX} Z`,
      bounds: {
        minX,
        minY,
        maxX,
        maxY,
      },
    };
  }, [floor.entities, floor.wallSegments, pointById, state.selection]);

  const focusOverlayPath = useMemo(() => {
    if (!focusSelectionHole) {
      return null;
    }

    const worldPad = 6;
    const minX = worldViewport.minX - worldPad;
    const minY = worldViewport.minY - worldPad;
    const maxX = worldViewport.maxX + worldPad;
    const maxY = worldViewport.maxY + worldPad;
    const hole = focusSelectionHole;

    return [
      `M ${minX} ${minY}`,
      `H ${maxX}`,
      `V ${maxY}`,
      `H ${minX}`,
      "Z",
      hole.path,
    ].join(" ");
  }, [focusSelectionHole, worldViewport.maxX, worldViewport.maxY, worldViewport.minX, worldViewport.minY]);

  const showFocusOverlay =
    Boolean(focusOverlayPath) &&
    state.selection.kind !== "none" &&
    (interactionRef.current.type === "none" || interactionRef.current.type === "drag-cape-cod-divider");

  const focusModeSizeCue = useMemo<{
    x: number;
    y: number;
    textAnchor: "middle";
    label: string;
    fontSize: number;
  } | null>(() => {
    if (!showFocusOverlay || !selectedRectangleEntity || !focusSelectionHole) {
      return null;
    }

    const rect = rectBoundsFromEntity(selectedRectangleEntity);
    const width = Math.max(1, Math.round(Math.abs(rect.width)));
    const height = Math.max(1, Math.round(Math.abs(rect.height)));
    const minSide = Math.max(1, Math.min(width, height));
    const fontSize = clampValue(minSide * 0.42, 0.95, 5.4);
    const label = `${fmtFeet(width)} x ${fmtFeet(height)}`;
    const bounds = focusSelectionHole.bounds;
    const x = (bounds.minX + bounds.maxX) / 2;
    const topAnchorY = rect.y - RECT_RESIZE_HANDLE_OUTSET;
    const y = topAnchorY - Math.max(1.1, fontSize * 0.64);
    const clampedX = clampValue(x, worldViewport.minX + 1.2, worldViewport.maxX - 1.2);
    const clampedY = clampValue(y, worldViewport.minY + 1.2, worldViewport.maxY - 1.2);
    return {
      x: clampedX,
      y: clampedY,
      textAnchor: "middle",
      label,
      fontSize,
    };
  }, [focusSelectionHole, selectedRectangleEntity, showFocusOverlay, worldViewport.maxX, worldViewport.maxY, worldViewport.minX, worldViewport.minY]);

  return (
    <div className="workspace-wrap">
      {activeToolIsLockable && (
        <button
          type="button"
          className={`workspace-edit-btn workspace-tool-lock-btn ${activeToolIsLocked ? "is-locked" : ""}`}
          aria-label={`${activeToolIsLocked ? "Unlock" : "Lock"} ${state.activeTool} tool`}
          title={activeToolIsLocked ? "Unlock tool" : "Lock tool"}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            dispatch({ type: "SET_TOOL_LOCK", enabled: !activeToolIsLocked, toolId: state.activeTool });
          }}
        >
          {renderWorkspaceToolIcon(state.activeTool, defaultDoorToolType)}
          {activeToolIsLocked && <img src={lockIcon} alt="" className="workspace-tool-lock-overlay" />}
        </button>
      )}
      <svg
        ref={svgRef}
        className={`workspace ${showCustomCursorOverlay ? "workspace-custom-cursor-active" : ""}`}
        onPointerDown={handleBackgroundDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={handleLostPointerCapture}
        onDoubleClick={(event) => {
          const target = event.target as Element | null;
          const isEmptyGridTarget = target === event.currentTarget || target?.tagName.toLowerCase() === "rect";
          if (isEmptyGridTarget && state.activeTool !== "select") {
            dispatch({ type: "SET_TOOL", tool: "select" });
          }
        }}
        onPointerLeave={() => {
          setResizeHint((current) => (current ? null : current));
          setHoveredSelectedEntityId(null);
          setHoveredSmartGuideEntityId(null);
          setOpeningPlacementPreview(null);
          setPointerScreen(null);
        }}
        onContextMenu={(event) => event.preventDefault()}
        onWheel={handleWheel}
      >
        <defs>
          <pattern
            id="duplicate-conditioned-hatch"
            patternUnits="userSpaceOnUse"
            width={2.2}
            height={2.2}
            patternTransform="rotate(45)"
          >
            <line x1={0} y1={0} x2={0} y2={2.2} stroke="#a07a16" strokeWidth={0.13} />
          </pattern>

          <linearGradient id="workspace-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#97bff3" />
            <stop offset="55%" stopColor="#97bff3" />
            <stop offset="100%" stopColor="#97bff3" />
          </linearGradient>
        </defs>

        <rect x="0" y="0" width="100%" height="100%" fill="url(#workspace-bg)" />

        <g transform={`translate(${state.camera.x}, ${state.camera.y}) scale(${state.camera.zoom})`}>
          {verticalGridLines.map((x) => (
            <line
              key={`vx-${x}`}
              x1={x}
              y1={worldViewport.minY}
              x2={x}
              y2={worldViewport.maxY}
              stroke="#a8c8ee"
              strokeWidth={x % 5 === 0 ? 1 : 1}
              vectorEffect="non-scaling-stroke"
              shapeRendering="crispEdges"
              opacity={1}
            />
          ))}
          {horizontalGridLines.map((y) => (
            <line
              key={`hy-${y}`}
              x1={worldViewport.minX}
              y1={y}
              x2={worldViewport.maxX}
              y2={y}
              stroke="#a8c8ee"
              strokeWidth={y % 5 === 0 ? 1 : 1}
              vectorEffect="non-scaling-stroke"
              shapeRendering="crispEdges"
              opacity={1}
            />
          ))}

          {/* Under the linear feet markers, so a leader line never covers their labels. */}
          {outsideRectangleLabels.length > 0 && (
            <g className="rect-outside-labels" pointerEvents="none">
              {outsideRectangleLabels.map((label) => (
                <g key={`outside-label-${label.id}`}>
                  <line
                    x1={label.leader.x1}
                    y1={label.leader.y1}
                    x2={label.leader.x2}
                    y2={label.leader.y2}
                    stroke="#ffffff"
                    strokeWidth={0.16}
                  />
                  <rect
                    x={label.box.x}
                    y={label.box.y}
                    width={label.box.width}
                    height={label.box.height}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth={0.16}
                  />
                  {label.lines.map((line, index) => (
                    <text
                      key={index}
                      x={label.box.x + label.box.width / 2}
                      y={line.y}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill="#ffffff"
                      fontSize={line.font}
                      fontWeight={line.weight}
                      style={{ fontSize: `${line.font}px` }}
                    >
                      {line.text}
                    </text>
                  ))}
                </g>
              ))}
            </g>
          )}

          {!hideLinearMarkers &&
            rectangleGuideGroups.map((group, index) => (
              <PerimeterGuides key={`rg-perimeter-${index}`} guides={group.guides} occluders={linearMarkerOccluders} />
            ))}

          {showSupportingFloorplan && supportingFloorForGhost && (
            <g className="workspace-floorplan-ghost" pointerEvents="none">
              {supportingFloorForGhost.wallSegments.map((segment) => {
                const start = supportingFloorPointById.get(segment.startPointId);
                const end = supportingFloorPointById.get(segment.endPointId);
                if (!start || !end) {
                  return null;
                }
                return (
                  <line
                    key={`ghost-wall-${segment.id}`}
                    x1={start.x}
                    y1={start.y}
                    x2={end.x}
                    y2={end.y}
                    stroke="#e5f0ff"
                    strokeWidth={0.42}
                    strokeOpacity={0.42}
                    vectorEffect="non-scaling-stroke"
                  />
                );
              })}

              {supportingFloorNonTextEntities.map((entity) => {
                if (entity.type === "rectangle" && isBumpOutRectangle(entity)) {
                  const points = getBumpOutRenderPoints(entity);
                  const path = bumpOutPath(points);
                  return (
                    <g key={`ghost-entity-${entity.id}`} transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}>
                      <path
                        d={`${path} Z`}
                        fill={getGhostRectangleFillColor(entity)}
                        stroke="#e5f0ff"
                        strokeWidth={0.2}
                        strokeOpacity={0.5}
                      />
                    </g>
                  );
                }

                if (entity.type === "rectangle") {
                  return (
                    <g key={`ghost-entity-${entity.id}`} transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}>
                      <rect
                        x={0}
                        y={0}
                        width={Math.max(entity.width, 0.4)}
                        height={Math.max(entity.height, 0.4)}
                        rx={0.1}
                        fill={getGhostRectangleFillColor(entity)}
                        stroke="#e5f0ff"
                        strokeWidth={0.2}
                        strokeOpacity={0.46}
                      />
                    </g>
                  );
                }

                if (entity.type === "line") {
                  return (
                    <g key={`ghost-entity-${entity.id}`} transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}>
                      <line
                        x1={0}
                        y1={0}
                        x2={entity.width}
                        y2={entity.height}
                        stroke="#e5f0ff"
                        strokeWidth={0.26}
                        strokeOpacity={0.44}
                      />
                    </g>
                  );
                }

                if (entity.type === "window") {
                  return (
                    <g
                      key={`ghost-entity-${entity.id}`}
                      className="ghost-entity ghost-entity-window"
                      transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}
                    >
                      <rect
                        x={-entity.width / 2}
                        y={-WINDOW_FILL_THICKNESS / 2}
                        width={entity.width}
                        height={WINDOW_FILL_THICKNESS}
                        fill="#d9ebff"
                        fillOpacity={0.26}
                        stroke="#d9ebff"
                        strokeWidth={0.22}
                        strokeOpacity={0.56}
                      />
                    </g>
                  );
                }

                if (entity.type === "door") {
                  const doorKind = getDoorKind(entity);
                  const doorVisualWidth = Math.max(1, getDoorVisualWidth(entity));
                  const flipSign = Boolean(entity.metadata.flipped) ? -1 : 1;
                  const mirrorSign = Boolean(entity.metadata.mirrored) ? -1 : 1;
                  const halfLeaf = doorVisualWidth / 2;
                  const wedgePath = `M ${-doorVisualWidth / 2} 0 L ${doorVisualWidth / 2} 0 A ${doorVisualWidth} ${doorVisualWidth} 0 0 1 ${-doorVisualWidth / 2} ${doorVisualWidth} Z`;
                  const leftLeafPath = `M ${-doorVisualWidth / 2} 0 L 0 0 A ${halfLeaf} ${halfLeaf} 0 0 1 ${-doorVisualWidth / 2} ${halfLeaf} Z`;
                  const rightLeafPath = `M ${doorVisualWidth / 2} 0 L 0 0 A ${halfLeaf} ${halfLeaf} 0 0 0 ${doorVisualWidth / 2} ${halfLeaf} Z`;

                  if (doorKind === "sliding") {
                    return (
                      <g key={`ghost-entity-${entity.id}`} transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}>
                        <rect
                          x={-doorVisualWidth / 2}
                          y={-WINDOW_FILL_THICKNESS / 2}
                          width={doorVisualWidth}
                          height={WINDOW_FILL_THICKNESS}
                          fill="none"
                          stroke="#d9ebff"
                          strokeWidth={0.22}
                          strokeOpacity={0.58}
                        />
                        <line
                          x1={0}
                          y1={-WINDOW_FILL_THICKNESS / 2}
                          x2={0}
                          y2={WINDOW_FILL_THICKNESS / 2}
                          stroke="#d9ebff"
                          strokeWidth={0.14}
                          strokeOpacity={0.58}
                        />
                      </g>
                    );
                  }

                  return (
                    <g key={`ghost-entity-${entity.id}`} transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}>
                      <g transform={`scale(${mirrorSign} ${flipSign})`}>
                        {doorKind === "double" ? (
                          <>
                            <path d={leftLeafPath} fill="none" stroke="#d9ebff" strokeWidth={0.2} strokeOpacity={0.58} />
                            <path d={rightLeafPath} fill="none" stroke="#d9ebff" strokeWidth={0.2} strokeOpacity={0.58} />
                            <line
                              x1={-doorVisualWidth / 2}
                              y1={0}
                              x2={doorVisualWidth / 2}
                              y2={0}
                              stroke="#d9ebff"
                              strokeWidth={0.18}
                              strokeOpacity={0.58}
                            />
                          </>
                        ) : (
                          <>
                            <path d={wedgePath} fill="none" stroke="#d9ebff" strokeWidth={0.2} strokeOpacity={0.58} />
                            <line
                              x1={-doorVisualWidth / 2}
                              y1={0}
                              x2={doorVisualWidth / 2}
                              y2={0}
                              stroke="#d9ebff"
                              strokeWidth={0.18}
                              strokeOpacity={0.58}
                            />
                          </>
                        )}
                      </g>
                    </g>
                  );
                }

                if (entity.type === "skylight") {
                  return (
                    <g key={`ghost-entity-${entity.id}`} transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}>
                      <rect
                        x={-entity.width / 2}
                        y={-entity.height / 2}
                        width={Math.max(entity.width, 0.4)}
                        height={Math.max(entity.height, 0.4)}
                        fill="none"
                        stroke="#d9ebff"
                        strokeWidth={0.2}
                        strokeOpacity={0.54}
                      />
                      <line
                        x1={-entity.width / 2}
                        y1={-entity.height / 2}
                        x2={entity.width / 2}
                        y2={entity.height / 2}
                        stroke="#d9ebff"
                        strokeWidth={0.12}
                        strokeOpacity={0.44}
                      />
                      <line
                        x1={entity.width / 2}
                        y1={-entity.height / 2}
                        x2={-entity.width / 2}
                        y2={entity.height / 2}
                        stroke="#d9ebff"
                        strokeWidth={0.12}
                        strokeOpacity={0.44}
                      />
                    </g>
                  );
                }

                if (isUtilityEntityType(entity.type)) {
                  return (
                    <g
                      key={`ghost-entity-${entity.id}`}
                      className="ghost-entity ghost-entity-utility"
                      transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}
                    >
                      <rect
                        x={-entity.width / 2}
                        y={-entity.height / 2}
                        width={Math.max(entity.width, 0.4)}
                        height={Math.max(entity.height, 0.4)}
                        rx={0.08}
                        fill="none"
                        stroke="#d9ebff"
                        strokeWidth={0.18}
                        strokeOpacity={0.46}
                      />
                    </g>
                  );
                }

                return null;
              })}
            </g>
          )}

          {floor.wallSegments.map((segment) => {
            const start = pointById.get(segment.startPointId);
            const end = pointById.get(segment.endPointId);
            if (!start || !end) {
              return null;
            }
            const len = distance(start, end);
            const mid = midpoint(start, end);
            const selected = state.selection.kind === "wallSegment" && state.selection.id === segment.id;
            return (
              <g key={segment.id}>
                <line
                  x1={start.x}
                  y1={start.y}
                  x2={end.x}
                  y2={end.y}
                  stroke={selected ? "#ffec9a" : "#ffffff"}
                  strokeWidth={0.5}
                  onPointerDown={(event) => handleWallSegmentClick(event, segment)}
                />
                <line
                  x1={start.x}
                  y1={start.y}
                  x2={end.x}
                  y2={end.y}
                  stroke="transparent"
                  strokeWidth={1.5}
                  onPointerDown={(event) => handleWallSegmentClick(event, segment)}
                />
                <text
                  x={mid.x}
                  y={mid.y - 0.45}
                  className="dim-label"
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    handleWallDimensionEdit(segment);
                  }}
                >
                  {fmtFeet(len)}
                </text>
              </g>
            );
          })}

          {floor.wallPoints.map((point) => {
            const selected = state.selection.kind === "wallPoint" && state.selection.id === point.id;
            return (
              <g key={point.id}>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={0.48}
                  fill="transparent"
                  onPointerDown={(event) => handleWallPointDown(event, point)}
                />
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={selected ? 0.28 : 0.2}
                  fill={selected ? "#ffe59a" : "#d9f6ff"}
                  stroke="#2f4f4f"
                  strokeWidth={0.05}
                  pointerEvents="none"
                />
              </g>
            );
          })}

          {renderedNonTextEntities.map((entity, entityIndex) => {
            const isOpeningPreviewEntity = entity.id === OPENING_PLACEMENT_PREVIEW_ID;
            const selected = state.selection.kind === "entity" && state.selection.id === entity.id;
            const common = {
              transform: `translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`,
            };
            return (
              <Fragment key={entity.id}>
              {entityIndex === firstNonRectangleIndex && zoneLinesLayer}
              <g
                className={`map-entity map-entity-${entity.type}`}
                {...common}
                opacity={isOpeningPreviewEntity ? 0.45 : 1}
                pointerEvents={isOpeningPreviewEntity ? "none" : undefined}
                onPointerDown={(event) => handleEntityDown(event, entity)}
                onPointerEnter={(event) => {
                  handleEntitySmartGuidePointerEnter(event, entity);
                  if (state.selection.kind === "entity" && state.selection.id === entity.id) {
                    setHoveredSelectedEntityId(entity.id);
                  }
                }}
                onPointerLeave={() => {
                  handleEntitySmartGuidePointerLeave(entity.id);
                  if (state.selection.kind === "entity" && state.selection.id === entity.id) {
                    setHoveredSelectedEntityId((current) => (current === entity.id ? null : current));
                  }
                }}
              >
                {entity.type === "line" ? (
                  <line
                    x1={0}
                    y1={0}
                    x2={entity.width}
                    y2={entity.height}
                    stroke="#ffffff"
                    strokeWidth={0.42}
                    shapeRendering="crispEdges"
                  />
                ) : entity.type === "door" ? (
                  <g>
                    {(() => {
                      const doorVisualWidth = Math.max(1, getDoorVisualWidth(entity));
                      const doorKind = getDoorKind(entity);
                      const flipSign = Boolean(entity.metadata.flipped) ? -1 : 1;
                      const mirrorSign = Boolean(entity.metadata.mirrored) ? -1 : 1;
                      const wedgePath = `M ${-doorVisualWidth / 2} 0 L ${doorVisualWidth / 2} 0 A ${doorVisualWidth} ${doorVisualWidth} 0 0 1 ${-doorVisualWidth / 2} ${doorVisualWidth} Z`;
                      const halfLeaf = doorVisualWidth / 2;
                      const leftLeafPath = `M ${-doorVisualWidth / 2} 0 L 0 0 A ${halfLeaf} ${halfLeaf} 0 0 1 ${-doorVisualWidth / 2} ${halfLeaf} Z`;
                      const rightLeafPath = `M ${doorVisualWidth / 2} 0 L 0 0 A ${halfLeaf} ${halfLeaf} 0 0 0 ${doorVisualWidth / 2} ${halfLeaf} Z`;

                      if (doorKind === "sliding") {
                        return (
                          <>
                            {selected && (
                              <rect
                                x={-doorVisualWidth / 2 - WINDOW_SELECTION_PADDING}
                                y={-WINDOW_FILL_THICKNESS / 2 - WINDOW_SELECTION_PADDING}
                                width={doorVisualWidth + WINDOW_SELECTION_PADDING * 2}
                                height={WINDOW_FILL_THICKNESS + WINDOW_SELECTION_PADDING * 2}
                                fill="transparent"
                                stroke="#ffe59a"
                                strokeWidth={0.2}
                                rx={0.14}
                              />
                            )}
                            <rect
                              x={-doorVisualWidth / 2}
                              y={-WINDOW_FILL_THICKNESS / 2}
                              width={doorVisualWidth}
                              height={WINDOW_FILL_THICKNESS}
                              fill={OPENING_ACCENT_COLOR}
                              stroke="#ffffff"
                              strokeWidth={0.22}
                            />
                            <line
                              x1={0}
                              y1={-WINDOW_FILL_THICKNESS / 2}
                              x2={0}
                              y2={WINDOW_FILL_THICKNESS / 2}
                              stroke="#ffffff"
                              strokeWidth={0.14}
                            />
                          </>
                        );
                      }

                      return (
                        <>
                          {selected && (
                            <rect
                              x={-doorVisualWidth / 2 - 0.2}
                              y={(flipSign === 1 ? 0 : -doorVisualWidth) - 0.2}
                              width={doorVisualWidth + 0.4}
                              height={doorVisualWidth + 0.4}
                              fill="transparent"
                              stroke="#ffe59a"
                              strokeWidth={0.2}
                              rx={0.14}
                            />
                          )}
                          <g transform={`scale(${mirrorSign} ${flipSign})`}>
                            {doorKind === "double" ? (
                              <>
                                <path d={leftLeafPath} fill={DOOR_FILL_COLOR} fillOpacity={0.92} />
                                <path d={leftLeafPath} fill="none" stroke="#ffffff" strokeWidth={0.22} />
                                <path d={rightLeafPath} fill={DOOR_FILL_COLOR} fillOpacity={0.92} />
                                <path d={rightLeafPath} fill="none" stroke="#ffffff" strokeWidth={0.22} />
                                <line
                                  x1={-doorVisualWidth / 2}
                                  y1={0}
                                  x2={-doorVisualWidth / 2}
                                  y2={halfLeaf}
                                  stroke="#ffffff"
                                  strokeWidth={0.22}
                                />
                                <line
                                  x1={doorVisualWidth / 2}
                                  y1={0}
                                  x2={doorVisualWidth / 2}
                                  y2={halfLeaf}
                                  stroke="#ffffff"
                                  strokeWidth={0.22}
                                />
                                <line
                                  x1={-doorVisualWidth / 2}
                                  y1={0}
                                  x2={doorVisualWidth / 2}
                                  y2={0}
                                  stroke="#ffffff"
                                  strokeWidth={0.22}
                                />
                              </>
                            ) : (
                              <>
                                <path d={wedgePath} fill={DOOR_FILL_COLOR} fillOpacity={0.92} />
                                <path d={wedgePath} fill="none" stroke="#ffffff" strokeWidth={0.22} />
                                <line
                                  x1={-doorVisualWidth / 2}
                                  y1={0}
                                  x2={-doorVisualWidth / 2}
                                  y2={doorVisualWidth}
                                  stroke="#ffffff"
                                  strokeWidth={0.22}
                                />
                                <line
                                  x1={-doorVisualWidth / 2}
                                  y1={0}
                                  x2={doorVisualWidth / 2}
                                  y2={0}
                                  stroke="#ffffff"
                                  strokeWidth={0.22}
                                />
                              </>
                            )}
                          </g>
                        </>
                      );
                    })()}
                  </g>
                ) : entity.type === "window" ? (
                  <g>
                    {selected && (
                      <rect
                        x={-entity.width / 2 - WINDOW_SELECTION_PADDING}
                        y={-WINDOW_FILL_THICKNESS / 2 - WINDOW_SELECTION_PADDING}
                        width={entity.width + WINDOW_SELECTION_PADDING * 2}
                        height={WINDOW_FILL_THICKNESS + WINDOW_SELECTION_PADDING * 2}
                        fill="transparent"
                        stroke="#ffe59a"
                        strokeWidth={0.2}
                        rx={0.14}
                      />
                    )}
                    <rect
                      x={-entity.width / 2}
                      y={-WINDOW_FILL_THICKNESS / 2}
                      width={entity.width}
                      height={WINDOW_FILL_THICKNESS}
                      fill={OPENING_ACCENT_COLOR}
                      stroke="#ffffff"
                      strokeWidth={0.22}
                    />
                  </g>
                ) : entity.type === "skylight" ? (
                  <g>
                    {selected && (
                      <rect
                        x={-entity.width / 2 - 0.2}
                        y={-entity.height / 2 - 0.2}
                        width={entity.width + 0.4}
                        height={entity.height + 0.4}
                        fill="transparent"
                        stroke="#ffe59a"
                        strokeWidth={0.2}
                        rx={0.14}
                      />
                    )}
                    <rect
                      x={-entity.width / 2}
                      y={-entity.height / 2}
                      width={entity.width}
                      height={entity.height}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={0.22}
                    />
                    <rect
                      x={-entity.width / 2 + 0.25}
                      y={-entity.height / 2 + 0.25}
                      width={Math.max(0.2, entity.width - 0.5)}
                      height={Math.max(0.2, entity.height - 0.5)}
                      fill={OPENING_ACCENT_COLOR}
                    />
                  </g>
                ) : isUtilityEntityType(entity.type) ? (
                  <g>
                    {selected && (
                      <rect
                        x={-entity.width / 2 - 0.2}
                        y={-entity.height / 2 - 0.2}
                        width={entity.width + 0.4}
                        height={entity.height + 0.4}
                        fill="transparent"
                        stroke="#ffe59a"
                        strokeWidth={0.2}
                        rx={0.14}
                      />
                    )}
                    <image
                      href={getUtilityIconByEntityType(entity.type)}
                      x={-entity.width / 2}
                      y={-entity.height / 2}
                      width={Math.max(entity.width, 0.4)}
                      height={Math.max(entity.height, 0.4)}
                      preserveAspectRatio="xMidYMid meet"
                    />
                  </g>
                ) : entity.type === "rectangle" && isBumpOutRectangle(entity) ? (
                  <g>
                    {(() => {
                      const width = Math.max(entity.width, 0.4);
                      const height = Math.max(entity.height, 0.4);
                      const points = getBumpOutRenderPoints(entity);
                      const path = bumpOutPath(points);
                      const hostEdge = (entity.metadata.hostEdge as RectEdge | undefined) ?? "top";
                      const isUnconditioned = Boolean(entity.metadata.unconditioned);
                      const duplicateOverflowCells =
                        duplicateConditionedBaseline && !isUnconditioned
                          ? getBumpOutCellsByBaselineMode(
                              entity,
                              duplicateConditionedBaseline.baseline,
                              duplicateConditionedBaseline.mode,
                            )
                          : [];
                      const labeledDuplicateOverflowRegions = buildLabeledDuplicateOverflowRegions(
                        duplicateOverflowCells,
                        duplicateConditionedBaseline?.unconditionedLabelBaseline ?? [],
                      );
                      const overflowClipId = `bumpout-overflow-clip-${entity.id}`;
                      const strokeColor = "#ffffff";
                      const strokeWidth = 0.22;
                      const hostCutStrokeWidth = strokeWidth + 0.08;
                      const strokeMaskId = `bumpout-stroke-mask-${entity.id}`;
                      const connectedRanges = conditionedConnectedEdgeRanges.carveById.get(entity.id) ?? {
                        top: [],
                        right: [],
                        bottom: [],
                        left: [],
                      };
                      const dashRanges = conditionedConnectedEdgeRanges.dashById.get(entity.id) ?? {
                        top: [],
                        right: [],
                        bottom: [],
                        left: [],
                      };

                      const hostConnectedRanges =
                        hostEdge === "top"
                          ? connectedRanges.bottom
                          : hostEdge === "bottom"
                            ? connectedRanges.top
                            : hostEdge === "left"
                              ? connectedRanges.right
                              : connectedRanges.left;
                      const hostDashRanges =
                        hostEdge === "top"
                          ? dashRanges.bottom
                          : hostEdge === "bottom"
                            ? dashRanges.top
                            : hostEdge === "left"
                              ? dashRanges.right
                              : dashRanges.left;

                      const renderHostEdgeRangeLines = (
                        ranges: EdgeRange[],
                        keyPrefix: string,
                        options?: {
                          dashed?: boolean;
                          stroke?: string;
                          strokeWidth?: number;
                          shapeRendering?: "crispEdges" | "geometricPrecision";
                        },
                      ) => {
                        const segments: ReactElement[] = [];
                        if (hostEdge === "top" || hostEdge === "bottom") {
                          const y = hostEdge === "top" ? height : 0;
                          const edgeStart = entity.x;
                          const edgeEnd = entity.x + width;
                          for (const range of ranges) {
                            const start = Math.max(edgeStart, range.start);
                            const end = Math.min(edgeEnd, range.end);
                            if (end <= start) {
                              continue;
                            }
                            segments.push(
                              <line
                                key={`${keyPrefix}-${start}-${end}`}
                                x1={start - entity.x}
                                y1={y}
                                x2={end - entity.x}
                                y2={y}
                                stroke={options?.stroke ?? strokeColor}
                                strokeWidth={options?.strokeWidth ?? strokeWidth}
                                strokeDasharray={options?.dashed ? "0.5 0.3" : undefined}
                                strokeDashoffset={options?.dashed ? getAlignedDashOffset(start) : undefined}
                                strokeLinecap="butt"
                                shapeRendering={options?.shapeRendering ?? "geometricPrecision"}
                              />,
                            );
                          }
                          return segments;
                        }

                        const x = hostEdge === "left" ? width : 0;
                        const edgeStart = entity.y;
                        const edgeEnd = entity.y + height;
                        for (const range of ranges) {
                          const start = Math.max(edgeStart, range.start);
                          const end = Math.min(edgeEnd, range.end);
                          if (end <= start) {
                            continue;
                          }
                          segments.push(
                            <line
                              key={`${keyPrefix}-${start}-${end}`}
                              x1={x}
                              y1={start - entity.y}
                              x2={x}
                              y2={end - entity.y}
                              stroke={options?.stroke ?? strokeColor}
                              strokeWidth={options?.strokeWidth ?? strokeWidth}
                              strokeDasharray={options?.dashed ? "0.5 0.3" : undefined}
                              strokeDashoffset={options?.dashed ? getAlignedDashOffset(start) : undefined}
                              strokeLinecap="butt"
                              shapeRendering={options?.shapeRendering ?? "geometricPrecision"}
                            />,
                          );
                        }
                        return segments;
                      };

                      return (
                        <>
                          {isUnconditioned && (
                            <g pointerEvents="none">
                              <line x1={0} y1={0} x2={width} y2={height} stroke="#c53d3d" strokeWidth={0.24} />
                              <line x1={width} y1={0} x2={0} y2={height} stroke="#c53d3d" strokeWidth={0.24} />
                            </g>
                          )}
                          <path
                            d={`${path} Z`}
                            fill={getRectangleFillColor(entity.metadata.color ?? "Blue")}
                            stroke="none"
                            shapeRendering="crispEdges"
                          />
                          {labeledDuplicateOverflowRegions.length > 0 && (
                            <g pointerEvents="none">
                              <defs>
                                <clipPath id={overflowClipId}>
                                  <path d={`${path} Z`} />
                                </clipPath>
                              </defs>
                              {labeledDuplicateOverflowRegions.map(({ region, label }, regionIndex) => {
                                const overflowFillColor = getOverflowRegionFillColor(label);
                                const outlineLoops = buildOverflowOutlineLoops(region.outline);

                                return (
                                  <g key={`${entity.id}-dup-overflow-region-${label}-${regionIndex}`}>
                                    <g clipPath={`url(#${overflowClipId})`}>
                                      {region.cells.map((cell) => (
                                        <g key={`${entity.id}-dup-overflow-${cell.x}-${cell.y}`}>
                                          <rect
                                            x={cell.x - entity.x}
                                            y={cell.y - entity.y}
                                            width={cell.width}
                                            height={cell.height}
                                            fill={overflowFillColor}
                                          />
                                          <rect
                                            x={cell.x - entity.x}
                                            y={cell.y - entity.y}
                                            width={cell.width}
                                            height={cell.height}
                                            fill="url(#duplicate-conditioned-hatch)"
                                            opacity={0.62}
                                          />
                                        </g>
                                      ))}

                                      {outlineLoops.map((loop, loopIndex) => {
                                        const pathData = loop
                                          .map((point, pointIndex) => {
                                            const x = point.x - entity.x;
                                            const y = point.y - entity.y;
                                            return `${pointIndex === 0 ? "M" : "L"} ${x} ${y}`;
                                          })
                                          .join(" ");

                                        return (
                                          <path
                                            key={`${entity.id}-dup-overflow-outline-${regionIndex}-${loopIndex}`}
                                            d={`${pathData} Z`}
                                            fill="none"
                                            stroke="#b58518"
                                            strokeWidth={0.08}
                                            strokeLinejoin="round"
                                            strokeLinecap="round"
                                            vectorEffect="non-scaling-stroke"
                                          />
                                        );
                                      })}
                                    </g>

                                  </g>
                                );
                              })}
                            </g>
                          )}
                          <mask id={strokeMaskId} maskUnits="userSpaceOnUse" x={-1} y={-1} width={width + 2} height={height + 2}>
                            <rect x={-1} y={-1} width={width + 2} height={height + 2} fill="#ffffff" />
                            {renderHostEdgeRangeLines(hostConnectedRanges, `${entity.id}-cut-host`, {
                              stroke: "#000000",
                              strokeWidth: hostCutStrokeWidth,
                              shapeRendering: "crispEdges",
                            })}
                          </mask>
                          <path
                            d={`${path} Z`}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={strokeWidth}
                            strokeLinejoin="round"
                            shapeRendering="crispEdges"
                            mask={`url(#${strokeMaskId})`}
                          />
                          <g pointerEvents="none">
                            {renderHostEdgeRangeLines(hostDashRanges, `${entity.id}-dash-host`, { dashed: true })}
                          </g>
                        </>
                      );
                    })()}
                  </g>
                ) : entity.type === "rectangle" ? (
                  <g>
                    {(() => {
                      const width = Math.max(entity.width, 0.4);
                      const height = Math.max(entity.height, 0.4);
                      const isUnconditioned = Boolean(entity.metadata.unconditioned);
                      const duplicateOverflowCells =
                        duplicateConditionedBaseline && !isUnconditioned
                          ? duplicateConditionedBaseline.mode === "outside-baseline"
                            ? getCellsOutsideDuplicateConditionedBaseline(
                                { x: entity.x, y: entity.y, width, height },
                                duplicateConditionedBaseline.baseline,
                              )
                            : getCellsInsideDuplicateConditionedBaseline(
                                { x: entity.x, y: entity.y, width, height },
                                duplicateConditionedBaseline.baseline,
                              )
                          : [];
                      const labeledDuplicateOverflowRegions = buildLabeledDuplicateOverflowRegions(
                        duplicateOverflowCells,
                        duplicateConditionedBaseline?.unconditionedLabelBaseline ?? [],
                      );
                      const strokeColor = selected ? "#ffe59a" : "#ffffff";
                      const strokeWidth = selected ? 0.28 : 0.22;
                      const strokeMaskId = `rect-stroke-mask-${entity.id}`;
                      const cutStrokeWidth = strokeWidth + 0.08;
                      const connectedRanges = conditionedConnectedEdgeRanges.carveById.get(entity.id) ?? {
                        top: [],
                        right: [],
                        bottom: [],
                        left: [],
                      };
                      const dashRanges = conditionedConnectedEdgeRanges.dashById.get(entity.id) ?? {
                        top: [],
                        right: [],
                        bottom: [],
                        left: [],
                      };

                      const renderHorizontalRangeLines = (
                        y: number,
                        ranges: EdgeRange[],
                        keyPrefix: string,
                        options?: { dashed?: boolean; stroke?: string; strokeWidth?: number; shapeRendering?: "crispEdges" | "geometricPrecision" },
                      ) => {
                        const edgeStart = entity.x;
                        const edgeEnd = entity.x + width;
                        const segments: ReactElement[] = [];

                        for (const range of ranges) {
                          const start = Math.max(edgeStart, range.start);
                          const end = Math.min(edgeEnd, range.end);
                          if (end <= start) {
                            continue;
                          }
                          segments.push(
                            <line
                              key={`${keyPrefix}-${start}-${end}`}
                              x1={start - entity.x}
                              y1={y}
                              x2={end - entity.x}
                              y2={y}
                              stroke={options?.stroke ?? strokeColor}
                              strokeWidth={options?.strokeWidth ?? strokeWidth}
                              strokeDasharray={options?.dashed ? "0.5 0.3" : undefined}
                              strokeDashoffset={options?.dashed ? getAlignedDashOffset(start) : undefined}
                              strokeLinecap="butt"
                              shapeRendering={options?.shapeRendering ?? "geometricPrecision"}
                            />,
                          );
                        }

                        return segments;
                      };

                      const renderVerticalRangeLines = (
                        x: number,
                        ranges: EdgeRange[],
                        keyPrefix: string,
                        options?: { dashed?: boolean; stroke?: string; strokeWidth?: number; shapeRendering?: "crispEdges" | "geometricPrecision" },
                      ) => {
                        const edgeStart = entity.y;
                        const edgeEnd = entity.y + height;
                        const segments: ReactElement[] = [];

                        for (const range of ranges) {
                          const start = Math.max(edgeStart, range.start);
                          const end = Math.min(edgeEnd, range.end);
                          if (end <= start) {
                            continue;
                          }
                          segments.push(
                            <line
                              key={`${keyPrefix}-${start}-${end}`}
                              x1={x}
                              y1={start - entity.y}
                              x2={x}
                              y2={end - entity.y}
                              stroke={options?.stroke ?? strokeColor}
                              strokeWidth={options?.strokeWidth ?? strokeWidth}
                              strokeDasharray={options?.dashed ? "0.5 0.3" : undefined}
                              strokeDashoffset={options?.dashed ? getAlignedDashOffset(start) : undefined}
                              strokeLinecap="butt"
                              shapeRendering={options?.shapeRendering ?? "geometricPrecision"}
                            />,
                          );
                        }

                        return segments;
                      };

                      return (
                        <>
                          {isUnconditioned && (
                            <g pointerEvents="none">
                              <line x1={0} y1={0} x2={width} y2={height} stroke="#c53d3d" strokeWidth={0.24} />
                              <line x1={width} y1={0} x2={0} y2={height} stroke="#c53d3d" strokeWidth={0.24} />
                            </g>
                          )}
                          <rect
                            x={0}
                            y={0}
                            width={width}
                            height={height}
                            rx={0.1}
                            fill={getRectangleFillColor(entity.metadata.color ?? "Blue")}
                            shapeRendering="crispEdges"
                          />
                          {labeledDuplicateOverflowRegions.length > 0 && (
                            <g pointerEvents="none">
                              {labeledDuplicateOverflowRegions.map(({ region, label }, regionIndex) => {
                                const overflowFillColor = getOverflowRegionFillColor(label);
                                const outlineLoops = buildOverflowOutlineLoops(region.outline);

                                return (
                                  <g key={`${entity.id}-dup-overflow-region-${label}-${regionIndex}`}>
                                    {region.cells.map((cell) => (
                                      <g key={`${entity.id}-dup-overflow-${cell.x}-${cell.y}`}>
                                        <rect
                                          x={cell.x - entity.x}
                                          y={cell.y - entity.y}
                                          width={cell.width}
                                          height={cell.height}
                                          fill={overflowFillColor}
                                        />
                                        <rect
                                          x={cell.x - entity.x}
                                          y={cell.y - entity.y}
                                          width={cell.width}
                                          height={cell.height}
                                          fill="url(#duplicate-conditioned-hatch)"
                                          opacity={0.62}
                                        />
                                      </g>
                                    ))}

                                    {outlineLoops.map((loop, loopIndex) => {
                                      const pathData = loop
                                        .map((point, pointIndex) => {
                                          const x = point.x - entity.x;
                                          const y = point.y - entity.y;
                                          return `${pointIndex === 0 ? "M" : "L"} ${x} ${y}`;
                                        })
                                        .join(" ");

                                      return (
                                        <path
                                          key={`${entity.id}-dup-overflow-outline-${regionIndex}-${loopIndex}`}
                                          d={`${pathData} Z`}
                                          fill="none"
                                          stroke="#b58518"
                                          strokeWidth={0.08}
                                          strokeLinejoin="round"
                                          strokeLinecap="round"
                                          vectorEffect="non-scaling-stroke"
                                        />
                                      );
                                    })}

                                  </g>
                                );
                              })}
                            </g>
                          )}
                          {!isUnconditioned && (
                            <mask id={strokeMaskId} maskUnits="userSpaceOnUse" x={-1} y={-1} width={width + 2} height={height + 2}>
                              <rect x={-1} y={-1} width={width + 2} height={height + 2} fill="#ffffff" />
                              {renderHorizontalRangeLines(0, connectedRanges.top, `${entity.id}-cut-top`, {
                                stroke: "#000000",
                                strokeWidth: cutStrokeWidth,
                                shapeRendering: "crispEdges",
                              })}
                              {renderHorizontalRangeLines(height, connectedRanges.bottom, `${entity.id}-cut-bottom`, {
                                stroke: "#000000",
                                strokeWidth: cutStrokeWidth,
                                shapeRendering: "crispEdges",
                              })}
                              {renderVerticalRangeLines(0, connectedRanges.left, `${entity.id}-cut-left`, {
                                stroke: "#000000",
                                strokeWidth: cutStrokeWidth,
                                shapeRendering: "crispEdges",
                              })}
                              {renderVerticalRangeLines(width, connectedRanges.right, `${entity.id}-cut-right`, {
                                stroke: "#000000",
                                strokeWidth: cutStrokeWidth,
                                shapeRendering: "crispEdges",
                              })}
                            </mask>
                          )}
                          <rect
                            x={0}
                            y={0}
                            width={width}
                            height={height}
                            rx={0.1}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={strokeWidth}
                            shapeRendering="crispEdges"
                            mask={!isUnconditioned ? `url(#${strokeMaskId})` : undefined}
                          />
                          {!isUnconditioned && (
                            <g pointerEvents="none">
                              {renderHorizontalRangeLines(0, dashRanges.top, `${entity.id}-dash-top`, { dashed: true })}
                              {renderHorizontalRangeLines(height, dashRanges.bottom, `${entity.id}-dash-bottom`, { dashed: true })}
                              {renderVerticalRangeLines(0, dashRanges.left, `${entity.id}-dash-left`, { dashed: true })}
                              {renderVerticalRangeLines(width, dashRanges.right, `${entity.id}-dash-right`, { dashed: true })}
                            </g>
                          )}
                        </>
                      );
                    })()}
                  </g>
                ) : (
                  <rect
                    x={-entity.width / 2}
                    y={-entity.height / 2}
                    width={Math.max(entity.width, 0.4)}
                    height={Math.max(entity.height, 0.4)}
                    rx={0.1}
                    fill="#3f757c"
                    stroke={selected ? "#ffe59a" : "#ffffff"}
                    strokeWidth={selected ? 0.28 : 0.22}
                    shapeRendering="crispEdges"
                  />
                )}

              </g>
              </Fragment>
            );
          })}
          {firstNonRectangleIndex === -1 && zoneLinesLayer}

          <g className="map-labels-layer" pointerEvents="none">
            {renderedNonTextEntities.map((entity) => (
              <g
                key={entity.id}
                transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}
                opacity={entity.id === OPENING_PLACEMENT_PREVIEW_ID ? 0.45 : 1}
              >
                {renderEntityLabels(entity)}
              </g>
            ))}
          </g>

          {draftEntity && (
            <g transform={`translate(${draftEntity.x} ${draftEntity.y})`}>
              {draftEntity.type === "line" ? (
                <line
                  x1={0}
                  y1={0}
                  x2={draftEntity.width}
                  y2={draftEntity.height}
                  stroke="#ffffff"
                  strokeWidth={0.42}
                  shapeRendering="crispEdges"
                />
              ) : (
                <rect
                  x={0}
                  y={0}
                  width={Math.max(draftEntity.width, 0.2)}
                  height={Math.max(draftEntity.height, 0.2)}
                  fill="rgba(255, 255, 255, 0.08)"
                  stroke="#ffffff"
                  strokeWidth={0.24}
                  shapeRendering="crispEdges"
                />
              )}
            </g>
          )}

          {!hideLinearMarkers && draftEntity?.type === "rectangle" && (
            <DraftRectangleGuides
              rect={{
                x: draftEntity.x,
                y: draftEntity.y,
                width: Math.abs(draftEntity.width),
                height: Math.abs(draftEntity.height),
              }}
            />
          )}

          {draftEntity?.type === "rectangle" &&
            interactionRef.current.type === "draw-rect" &&
            interactionRef.current.dragStarted && (
              <RectangleDragSizeCue
                rect={{
                  x: draftEntity.x,
                  y: draftEntity.y,
                  width: Math.abs(draftEntity.width),
                  height: Math.abs(draftEntity.height),
                }}
              />
            )}

          {draftEntity?.type === "skylight" &&
            interactionRef.current.type === "draw-rect" &&
            interactionRef.current.dragStarted && (
              <RectangleDragSizeCue
                rect={{
                  x: draftEntity.x,
                  y: draftEntity.y,
                  width: Math.abs(draftEntity.width),
                  height: Math.abs(draftEntity.height),
                }}
              />
            )}

          {interactionRef.current.type === "resize-rect" &&
            interactionRef.current.entitySnapshot?.type === "rectangle" &&
            resizeCueRectangleEntity && <RectangleDragSizeCue rect={rectBoundsFromEntity(resizeCueRectangleEntity)} />}

          {showFocusOverlay && focusOverlayPath && (
            <path
              d={focusOverlayPath}
              fill="rgba(11, 22, 40, 0.42)"
              fillRule="evenodd"
              onPointerDown={(event) => {
                event.stopPropagation();
                if (event.pointerType === "touch" || event.pointerType === "pen") {
                  event.preventDefault();
                }

                if (registerTouchPointer(event)) {
                  return;
                }

                if (event.button === 1 || event.button === 2 || event.altKey) {
                  event.preventDefault();
                  beginPan(event);
                  return;
                }

                // Tap to deselect, drag to pan while keeping selection active.
                beginPan(event, { tapAction: "deselect-empty" });
              }}
            />
          )}

          {focusModeSizeCue && interactionRef.current.type !== "drag-cape-cod-divider" && (
            <g pointerEvents="none" className="rect-drag-size-cue">
              <text
                x={focusModeSizeCue.x}
                y={focusModeSizeCue.y}
                textAnchor={focusModeSizeCue.textAnchor}
                dominantBaseline="middle"
                fill={LINEAR_MARKER_COLOR}
                fontSize={focusModeSizeCue.fontSize}
                fontWeight={900}
                style={{ fontSize: `${focusModeSizeCue.fontSize}px` }}
              >
                {focusModeSizeCue.label}
              </text>
            </g>
          )}

          {interactionRef.current.type === "drag-cape-cod-divider" &&
            state.previewEntity &&
            state.previewEntity.id === interactionRef.current.targetId && (
              <CapeCodDividerSizeCue entity={state.previewEntity} />
            )}

          {selectedRectangleEntity && (() => {
            if (!showFocusOverlay || isActiveFloorAttic || !isCapeCodCeiling(selectedRectangleEntity.metadata.ceilingType)) {
              return null;
            }
            const entity = state.previewEntity?.id === selectedRectangleEntity.id
              ? state.previewEntity
              : selectedRectangleEntity;
            const geometry = getCapeCodGeometry(entity);
            return (
              <g
                className="cape-cod-divider-handles"
                transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}
              >
                {(["start", "end"] as const).map((side) => {
                  const position = side === "start" ? geometry.slopeWidthFt : geometry.spanFt - geometry.slopeWidthFt;
                  return (
                    <line
                      key={side}
                      x1={geometry.horizontal ? 0 : position}
                      y1={geometry.horizontal ? position : 0}
                      x2={geometry.horizontal ? entity.width : position}
                      y2={geometry.horizontal ? position : entity.height}
                      stroke="transparent"
                      strokeWidth={Math.max(0.8, 16 / state.camera.zoom)}
                      pointerEvents="stroke"
                      style={{ cursor: geometry.horizontal ? "ns-resize" : "ew-resize" }}
                      role="slider"
                      tabIndex={0}
                      aria-label={`Cape Cod ${side} divider`}
                      aria-orientation={geometry.horizontal ? "vertical" : "horizontal"}
                      aria-valuemin={side === "start" ? 2 : (geometry.spanFt + 2) / 2}
                      aria-valuemax={side === "start" ? (geometry.spanFt - 2) / 2 : geometry.spanFt - 2}
                      aria-valuenow={position}
                      aria-valuetext={`${geometry.centerWidthFt} feet flat center`}
                      onPointerEnter={() => setHoveredSelectedEntityId(null)}
                      onPointerDown={(event) => startCapeCodDividerDrag(event, entity, side)}
                      onDoubleClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1
                          : event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : 0;
                        if (!delta) {
                          return;
                        }
                        event.preventDefault();
                        event.stopPropagation();
                        dispatch({
                          type: "UPSERT_ENTITY",
                          entity: {
                            ...entity,
                            metadata: {
                              ...entity.metadata,
                              capeCodCenterRatio: moveCapeCodDivider(geometry, side, delta),
                            },
                          },
                        });
                      }}
                    />
                  );
                })}
              </g>
            );
          })()}

          {selectedRectangleEntity && (() => {
            const rect = rectBoundsFromEntity(selectedRectangleEntity);
            const x1 = rect.x;
            const y1 = rect.y;
            const x2 = rect.x + rect.width;
            const y2 = rect.y + rect.height;
            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2;
            const activeRectZone =
              resizeHint?.entityId === selectedRectangleEntity.id ? resizeHint.zone : null;
            const isActiveRectResize =
              interactionRef.current.type === "resize-rect" && interactionRef.current.targetId === selectedRectangleEntity.id;
            const activeRectResizeZone = isActiveRectResize
              ? (`rect-${interactionRef.current.resizeHandle}` as ResizeHintZone)
              : null;
            const showRectZoneHint = (zone: ResizeHintZone) =>
              activeRectZone === zone || activeRectResizeZone === zone;
            const canUseHandle = (handle: ResizeHandle) =>
              isBumpOutResizeHandleAllowed(selectedRectangleEntity, handle);
            const horizontalAnchorLength = Math.max(1.6, rect.width * 0.75);
            const verticalAnchorLength = Math.max(1.6, rect.height * 0.75);
            const edgeAnchors: Array<{
              x: number;
              y: number;
              handle: ResizeHandle;
              cursor: string;
              width: number;
              height: number;
            }> = [
              {
                x: midX,
                y: y1 - RECT_RESIZE_HANDLE_OUTSET,
                handle: "n",
                cursor: "ns-resize",
                width: horizontalAnchorLength,
                height: RECT_RESIZE_ANCHOR_THICKNESS,
              },
              {
                x: midX,
                y: y2 + RECT_RESIZE_HANDLE_OUTSET,
                handle: "s",
                cursor: "ns-resize",
                width: horizontalAnchorLength,
                height: RECT_RESIZE_ANCHOR_THICKNESS,
              },
              {
                x: x1 - RECT_RESIZE_HANDLE_OUTSET,
                y: midY,
                handle: "w",
                cursor: "ew-resize",
                width: RECT_RESIZE_ANCHOR_THICKNESS,
                height: verticalAnchorLength,
              },
              {
                x: x2 + RECT_RESIZE_HANDLE_OUTSET,
                y: midY,
                handle: "e",
                cursor: "ew-resize",
                width: RECT_RESIZE_ANCHOR_THICKNESS,
                height: verticalAnchorLength,
              },
            ];
            const cornerAnchors: Array<{ x: number; y: number; handle: ResizeHandle; cursor: string }> = [
              { x: x1 - RECT_RESIZE_HANDLE_OUTSET, y: y1 - RECT_RESIZE_HANDLE_OUTSET, handle: "nw", cursor: "nwse-resize" },
              { x: x2 + RECT_RESIZE_HANDLE_OUTSET, y: y1 - RECT_RESIZE_HANDLE_OUTSET, handle: "ne", cursor: "nesw-resize" },
              { x: x1 - RECT_RESIZE_HANDLE_OUTSET, y: y2 + RECT_RESIZE_HANDLE_OUTSET, handle: "sw", cursor: "nesw-resize" },
              { x: x2 + RECT_RESIZE_HANDLE_OUTSET, y: y2 + RECT_RESIZE_HANDLE_OUTSET, handle: "se", cursor: "nwse-resize" },
            ];

            return (
              <g className="rect-resize-controls">
                {isBumpOutRectangle(selectedRectangleEntity) && (
                  <rect
                    x={x1}
                    y={y1}
                    width={Math.max(0.2, rect.width)}
                    height={Math.max(0.2, rect.height)}
                    fill="none"
                    stroke="#ffe59a"
                    strokeWidth={0.16}
                    rx={0.1}
                    pointerEvents="none"
                  />
                )}
                {edgeAnchors.map((anchor) => (
                  <g key={`${anchor.handle}-${anchor.x}-${anchor.y}`}>
                    <rect
                      x={anchor.x - anchor.width / 2 - RECT_RESIZE_HANDLE_HIT_SLOP}
                      y={anchor.y - anchor.height / 2 - RECT_RESIZE_HANDLE_HIT_SLOP}
                      width={anchor.width + RECT_RESIZE_HANDLE_HIT_SLOP * 2}
                      height={anchor.height + RECT_RESIZE_HANDLE_HIT_SLOP * 2}
                      rx={0.12}
                      fill="rgba(255, 229, 154, 0.001)"
                      pointerEvents="all"
                      style={{ cursor: canUseHandle(anchor.handle) ? anchor.cursor : "default" }}
                      onPointerEnter={() =>
                        canUseHandle(anchor.handle) &&
                        setResizeHintZone(selectedRectangleEntity.id, `rect-${anchor.handle}` as ResizeHintZone)
                      }
                      onPointerLeave={() =>
                        canUseHandle(anchor.handle) &&
                        clearResizeHintZone(selectedRectangleEntity.id, `rect-${anchor.handle}` as ResizeHintZone)
                      }
                      onPointerDown={(event) => canUseHandle(anchor.handle) && startRectangleResize(event, selectedRectangleEntity, anchor.handle)}
                    />
                    {showRectZoneHint(`rect-${anchor.handle}` as ResizeHintZone) && (
                      <rect
                        x={anchor.x - anchor.width / 2 - 0.12}
                        y={anchor.y - anchor.height / 2 - 0.12}
                        width={anchor.width + 0.24}
                        height={anchor.height + 0.24}
                        rx={0.12}
                        fill="rgba(255, 229, 154, 0.26)"
                        stroke="#ffe59a"
                        strokeWidth={0.08}
                        pointerEvents="none"
                      />
                    )}
                    <rect
                      x={anchor.x - anchor.width / 2}
                      y={anchor.y - anchor.height / 2}
                      width={anchor.width}
                      height={anchor.height}
                      rx={0.04}
                      fill="#ffe59a"
                      stroke="#ffe59a"
                      strokeWidth={0.06}
                      pointerEvents="none"
                    />
                  </g>
                ))}

                {cornerAnchors.map((anchor) => (
                  <g key={`${anchor.handle}-${anchor.x}-${anchor.y}`}>
                    <circle
                      cx={anchor.x}
                      cy={anchor.y}
                      r={RECT_RESIZE_CORNER_ANCHOR_RADIUS + RECT_RESIZE_HANDLE_HIT_SLOP}
                      fill="rgba(255, 229, 154, 0.001)"
                      pointerEvents="all"
                      style={{ cursor: canUseHandle(anchor.handle) ? anchor.cursor : "default" }}
                      onPointerEnter={() =>
                        canUseHandle(anchor.handle) &&
                        setResizeHintZone(selectedRectangleEntity.id, `rect-${anchor.handle}` as ResizeHintZone)
                      }
                      onPointerLeave={() =>
                        canUseHandle(anchor.handle) &&
                        clearResizeHintZone(selectedRectangleEntity.id, `rect-${anchor.handle}` as ResizeHintZone)
                      }
                      onPointerDown={(event) => canUseHandle(anchor.handle) && startRectangleResize(event, selectedRectangleEntity, anchor.handle)}
                    />
                    {showRectZoneHint(`rect-${anchor.handle}` as ResizeHintZone) && (
                      <circle
                        cx={anchor.x}
                        cy={anchor.y}
                        r={RECT_RESIZE_CORNER_ANCHOR_RADIUS + 0.12}
                        fill="rgba(255, 229, 154, 0.26)"
                        stroke="#ffe59a"
                        strokeWidth={0.08}
                        pointerEvents="none"
                      />
                    )}
                    <circle
                      cx={anchor.x}
                      cy={anchor.y}
                      r={RECT_RESIZE_CORNER_ANCHOR_RADIUS}
                      fill="#ffe59a"
                      stroke="#ffe59a"
                      strokeWidth={0.06}
                      pointerEvents="none"
                    />
                  </g>
                ))}
              </g>
            );
          })()}

          {selectedWindowEntity && (() => {
            const startHandleX = selectedWindowEntity.x - selectedWindowEntity.width / 2 - WINDOW_RESIZE_HANDLE_OUTSET_ALONG_LINE;
            const endHandleX = selectedWindowEntity.x + selectedWindowEntity.width / 2 + WINDOW_RESIZE_HANDLE_OUTSET_ALONG_LINE;
            const handleCursor = selectedOpeningEdge === "left" || selectedOpeningEdge === "right" ? "ns-resize" : "ew-resize";
            const isActiveWindowResize =
              interactionRef.current.type === "resize-window" && interactionRef.current.targetId === selectedWindowEntity.id;
            const showWindowStartHint =
              (resizeHint?.entityId === selectedWindowEntity.id && resizeHint.zone === "window-start") ||
              (isActiveWindowResize && interactionRef.current.windowHandle === "start");
            const showWindowEndHint =
              (resizeHint?.entityId === selectedWindowEntity.id && resizeHint.zone === "window-end") ||
              (isActiveWindowResize && interactionRef.current.windowHandle === "end");

            return (
              <g
                className="rect-resize-controls"
                transform={`translate(${selectedWindowEntity.x} ${selectedWindowEntity.y}) rotate(${selectedWindowEntity.rotation})`}
              >
                <rect
                  x={startHandleX - selectedWindowEntity.x - WINDOW_RESIZE_ANCHOR_WIDTH / 2 - WINDOW_HANDLE_HIT_SLOP}
                  y={-WINDOW_RESIZE_ANCHOR_HEIGHT / 2 - WINDOW_HANDLE_HIT_SLOP}
                  width={WINDOW_RESIZE_ANCHOR_WIDTH + WINDOW_HANDLE_HIT_SLOP * 2}
                  height={WINDOW_RESIZE_ANCHOR_HEIGHT + WINDOW_HANDLE_HIT_SLOP * 2}
                  fill="rgba(255, 229, 154, 0.001)"
                  pointerEvents="all"
                  onPointerEnter={() => setResizeHintZone(selectedWindowEntity.id, "window-start")}
                  onPointerLeave={() => clearResizeHintZone(selectedWindowEntity.id, "window-start")}
                  onPointerDown={(event) => startWindowResize(event, selectedWindowEntity, "start")}
                  style={{ cursor: handleCursor }}
                />
                {showWindowStartHint && (
                  <rect
                    x={startHandleX - selectedWindowEntity.x - WINDOW_RESIZE_ANCHOR_WIDTH / 2 - 0.12}
                    y={-WINDOW_RESIZE_ANCHOR_HEIGHT / 2 - 0.12}
                    width={WINDOW_RESIZE_ANCHOR_WIDTH + 0.24}
                    height={WINDOW_RESIZE_ANCHOR_HEIGHT + 0.24}
                    rx={0.12}
                    fill="rgba(255, 229, 154, 0.26)"
                    stroke="#ffe59a"
                    strokeWidth={0.08}
                    pointerEvents="none"
                  />
                )}
                <rect
                  x={startHandleX - selectedWindowEntity.x - WINDOW_RESIZE_ANCHOR_WIDTH / 2}
                  y={-WINDOW_RESIZE_ANCHOR_HEIGHT / 2}
                  width={WINDOW_RESIZE_ANCHOR_WIDTH}
                  height={WINDOW_RESIZE_ANCHOR_HEIGHT}
                  rx={0.04}
                  fill="#ffe59a"
                  stroke="#ffe59a"
                  strokeWidth={0.06}
                  pointerEvents="none"
                />

                <rect
                  x={endHandleX - selectedWindowEntity.x - WINDOW_RESIZE_ANCHOR_WIDTH / 2 - WINDOW_HANDLE_HIT_SLOP}
                  y={-WINDOW_RESIZE_ANCHOR_HEIGHT / 2 - WINDOW_HANDLE_HIT_SLOP}
                  width={WINDOW_RESIZE_ANCHOR_WIDTH + WINDOW_HANDLE_HIT_SLOP * 2}
                  height={WINDOW_RESIZE_ANCHOR_HEIGHT + WINDOW_HANDLE_HIT_SLOP * 2}
                  fill="rgba(255, 229, 154, 0.001)"
                  pointerEvents="all"
                  onPointerEnter={() => setResizeHintZone(selectedWindowEntity.id, "window-end")}
                  onPointerLeave={() => clearResizeHintZone(selectedWindowEntity.id, "window-end")}
                  onPointerDown={(event) => startWindowResize(event, selectedWindowEntity, "end")}
                  style={{ cursor: handleCursor }}
                />
                {showWindowEndHint && (
                  <rect
                    x={endHandleX - selectedWindowEntity.x - WINDOW_RESIZE_ANCHOR_WIDTH / 2 - 0.12}
                    y={-WINDOW_RESIZE_ANCHOR_HEIGHT / 2 - 0.12}
                    width={WINDOW_RESIZE_ANCHOR_WIDTH + 0.24}
                    height={WINDOW_RESIZE_ANCHOR_HEIGHT + 0.24}
                    rx={0.12}
                    fill="rgba(255, 229, 154, 0.26)"
                    stroke="#ffe59a"
                    strokeWidth={0.08}
                    pointerEvents="none"
                  />
                )}
                <rect
                  x={endHandleX - selectedWindowEntity.x - WINDOW_RESIZE_ANCHOR_WIDTH / 2}
                  y={-WINDOW_RESIZE_ANCHOR_HEIGHT / 2}
                  width={WINDOW_RESIZE_ANCHOR_WIDTH}
                  height={WINDOW_RESIZE_ANCHOR_HEIGHT}
                  rx={0.04}
                  fill="#ffe59a"
                  stroke="#ffe59a"
                  strokeWidth={0.06}
                  pointerEvents="none"
                />
              </g>
            );
          })()}

          {selectedSkylightEntity && (() => {
            const x1 = selectedSkylightEntity.x - selectedSkylightEntity.width / 2;
            const y1 = selectedSkylightEntity.y - selectedSkylightEntity.height / 2;
            const x2 = selectedSkylightEntity.x + selectedSkylightEntity.width / 2;
            const y2 = selectedSkylightEntity.y + selectedSkylightEntity.height / 2;
            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2;
            const activeRectZone =
              resizeHint?.entityId === selectedSkylightEntity.id ? resizeHint.zone : null;
            const isActiveSkylightResize =
              interactionRef.current.type === "resize-rect" && interactionRef.current.targetId === selectedSkylightEntity.id;
            const activeRectResizeZone = isActiveSkylightResize
              ? (`rect-${interactionRef.current.resizeHandle}` as ResizeHintZone)
              : null;
            const showRectZoneHint = (zone: ResizeHintZone) =>
              activeRectZone === zone || activeRectResizeZone === zone;

            const horizontalAnchorLength = Math.max(1.6, Math.abs(selectedSkylightEntity.width) * 0.75);
            const verticalAnchorLength = Math.max(1.6, Math.abs(selectedSkylightEntity.height) * 0.75);
            const edgeAnchors: Array<{
              x: number;
              y: number;
              handle: ResizeHandle;
              cursor: string;
              width: number;
              height: number;
            }> = [
              {
                x: midX,
                y: y1 - RECT_RESIZE_HANDLE_OUTSET,
                handle: "n",
                cursor: "ns-resize",
                width: horizontalAnchorLength,
                height: RECT_RESIZE_ANCHOR_THICKNESS,
              },
              {
                x: midX,
                y: y2 + RECT_RESIZE_HANDLE_OUTSET,
                handle: "s",
                cursor: "ns-resize",
                width: horizontalAnchorLength,
                height: RECT_RESIZE_ANCHOR_THICKNESS,
              },
              {
                x: x1 - RECT_RESIZE_HANDLE_OUTSET,
                y: midY,
                handle: "w",
                cursor: "ew-resize",
                width: RECT_RESIZE_ANCHOR_THICKNESS,
                height: verticalAnchorLength,
              },
              {
                x: x2 + RECT_RESIZE_HANDLE_OUTSET,
                y: midY,
                handle: "e",
                cursor: "ew-resize",
                width: RECT_RESIZE_ANCHOR_THICKNESS,
                height: verticalAnchorLength,
              },
            ];
            const cornerAnchors: Array<{ x: number; y: number; handle: ResizeHandle; cursor: string }> = [
              { x: x1 - RECT_RESIZE_HANDLE_OUTSET, y: y1 - RECT_RESIZE_HANDLE_OUTSET, handle: "nw", cursor: "nwse-resize" },
              { x: x2 + RECT_RESIZE_HANDLE_OUTSET, y: y1 - RECT_RESIZE_HANDLE_OUTSET, handle: "ne", cursor: "nesw-resize" },
              { x: x1 - RECT_RESIZE_HANDLE_OUTSET, y: y2 + RECT_RESIZE_HANDLE_OUTSET, handle: "sw", cursor: "nesw-resize" },
              { x: x2 + RECT_RESIZE_HANDLE_OUTSET, y: y2 + RECT_RESIZE_HANDLE_OUTSET, handle: "se", cursor: "nwse-resize" },
            ];

            return (
              <g className="rect-resize-controls">
                {edgeAnchors.map((anchor) => (
                  <g key={`sk-${anchor.handle}-${anchor.x}-${anchor.y}`}>
                    <rect
                      x={anchor.x - anchor.width / 2 - RECT_RESIZE_HANDLE_HIT_SLOP}
                      y={anchor.y - anchor.height / 2 - RECT_RESIZE_HANDLE_HIT_SLOP}
                      width={anchor.width + RECT_RESIZE_HANDLE_HIT_SLOP * 2}
                      height={anchor.height + RECT_RESIZE_HANDLE_HIT_SLOP * 2}
                      rx={0.12}
                      fill="rgba(255, 229, 154, 0.001)"
                      pointerEvents="all"
                      style={{ cursor: anchor.cursor }}
                      onPointerEnter={() => setResizeHintZone(selectedSkylightEntity.id, `rect-${anchor.handle}` as ResizeHintZone)}
                      onPointerLeave={() => clearResizeHintZone(selectedSkylightEntity.id, `rect-${anchor.handle}` as ResizeHintZone)}
                      onPointerDown={(event) => startSkylightResize(event, selectedSkylightEntity, anchor.handle)}
                    />
                    {showRectZoneHint(`rect-${anchor.handle}` as ResizeHintZone) && (
                      <rect
                        x={anchor.x - anchor.width / 2 - 0.12}
                        y={anchor.y - anchor.height / 2 - 0.12}
                        width={anchor.width + 0.24}
                        height={anchor.height + 0.24}
                        rx={0.12}
                        fill="rgba(255, 229, 154, 0.26)"
                        stroke="#ffe59a"
                        strokeWidth={0.08}
                        pointerEvents="none"
                      />
                    )}
                    <rect
                      x={anchor.x - anchor.width / 2}
                      y={anchor.y - anchor.height / 2}
                      width={anchor.width}
                      height={anchor.height}
                      rx={0.04}
                      fill="#ffe59a"
                      stroke="#ffe59a"
                      strokeWidth={0.06}
                      pointerEvents="none"
                    />
                  </g>
                ))}

                {cornerAnchors.map((anchor) => (
                  <g key={`sk-${anchor.handle}-${anchor.x}-${anchor.y}`}>
                    <circle
                      cx={anchor.x}
                      cy={anchor.y}
                      r={RECT_RESIZE_CORNER_ANCHOR_RADIUS + RECT_RESIZE_HANDLE_HIT_SLOP}
                      fill="rgba(255, 229, 154, 0.001)"
                      pointerEvents="all"
                      style={{ cursor: anchor.cursor }}
                      onPointerEnter={() => setResizeHintZone(selectedSkylightEntity.id, `rect-${anchor.handle}` as ResizeHintZone)}
                      onPointerLeave={() => clearResizeHintZone(selectedSkylightEntity.id, `rect-${anchor.handle}` as ResizeHintZone)}
                      onPointerDown={(event) => startSkylightResize(event, selectedSkylightEntity, anchor.handle)}
                    />
                    {showRectZoneHint(`rect-${anchor.handle}` as ResizeHintZone) && (
                      <circle
                        cx={anchor.x}
                        cy={anchor.y}
                        r={RECT_RESIZE_CORNER_ANCHOR_RADIUS + 0.12}
                        fill="rgba(255, 229, 154, 0.26)"
                        stroke="#ffe59a"
                        strokeWidth={0.08}
                        pointerEvents="none"
                      />
                    )}
                    <circle
                      cx={anchor.x}
                      cy={anchor.y}
                      r={RECT_RESIZE_CORNER_ANCHOR_RADIUS}
                      fill="#ffe59a"
                      stroke="#ffe59a"
                      strokeWidth={0.06}
                      pointerEvents="none"
                    />
                  </g>
                ))}
              </g>
            );
          })()}

          {state.activeTool === "wall" && state.wallDraftPointId && hoverWorld && pointById.get(state.wallDraftPointId) && (
            <line
              x1={pointById.get(state.wallDraftPointId)?.x}
              y1={pointById.get(state.wallDraftPointId)?.y}
              x2={constrainOrthogonal(pointById.get(state.wallDraftPointId) as WallPoint, hoverWorld).x}
              y2={constrainOrthogonal(pointById.get(state.wallDraftPointId) as WallPoint, hoverWorld).y}
              stroke="#7ef4ff"
              strokeDasharray="0.3 0.2"
              strokeWidth={0.1}
            />
          )}

          {renderedTextEntities.map((entity) => {
            const selected = state.selection.kind === "entity" && state.selection.id === entity.id;
            const bounds = getTextBounds(entity.label, getTextSize(entity));
            return (
              <g
                key={entity.id}
                className="map-entity map-entity-text"
                transform={`translate(${entity.x} ${entity.y}) rotate(${entity.rotation})`}
                onPointerDown={(event) => handleEntityDown(event, entity)}
                onPointerEnter={(event) => {
                  handleEntitySmartGuidePointerEnter(event, entity);
                  if (state.selection.kind === "entity" && state.selection.id === entity.id) {
                    setHoveredSelectedEntityId(entity.id);
                  }
                }}
                onPointerLeave={() => {
                  handleEntitySmartGuidePointerLeave(entity.id);
                  if (state.selection.kind === "entity" && state.selection.id === entity.id) {
                    setHoveredSelectedEntityId((current) => (current === entity.id ? null : current));
                  }
                }}
              >
                {selected && (
                  <rect
                    x={bounds.selectionX}
                    y={bounds.selectionY}
                    width={bounds.selectionWidth}
                    height={bounds.selectionHeight}
                    fill="transparent"
                    stroke="#ffe59a"
                    strokeWidth={0.16}
                    rx={0.1}
                  />
                )}
                <rect
                  x={bounds.contentX}
                  y={bounds.contentY}
                  width={bounds.contentWidth}
                  height={bounds.contentHeight}
                  fill="transparent"
                />
                <text
                  x={0}
                  y={0}
                  className="map-text-label"
                  fill={getTextColor(String(entity.metadata.color ?? "WHITE"))}
                  fontSize={bounds.fontSize}
                  style={{ fontSize: `${bounds.fontSize}px` }}
                >
                  {bounds.safeLabel}
                </text>
              </g>
            );
          })}

          {selectedEntityForTopHighlight && (
            <g
              transform={`translate(${selectedEntityForTopHighlight.x} ${selectedEntityForTopHighlight.y}) rotate(${selectedEntityForTopHighlight.rotation})`}
              pointerEvents="none"
            >
              {renderTopSelectionHighlight(selectedEntityForTopHighlight)}
            </g>
          )}

          {smartGuideEntityForTopHighlight && (
            <g
              transform={`translate(${smartGuideEntityForTopHighlight.x} ${smartGuideEntityForTopHighlight.y}) rotate(${smartGuideEntityForTopHighlight.rotation})`}
              pointerEvents="none"
            >
              {(() => {
                const entity = smartGuideEntityForTopHighlight;

                if (entity.type === "text") {
                  const bounds = getTextBounds(entity.label, getTextSize(entity));
                  return (
                    <rect
                      x={bounds.selectionX}
                      y={bounds.selectionY}
                      width={bounds.selectionWidth}
                      height={bounds.selectionHeight}
                      fill="transparent"
                      stroke={SMART_GUIDE_HIGHLIGHT_COLOR}
                      strokeWidth={0.12}
                      rx={0.1}
                    />
                  );
                }

                if (entity.type === "rectangle") {
                  if (isBumpOutRectangle(entity)) {
                    return (
                      <path
                        d={`${bumpOutPath(getBumpOutRenderPoints(entity))} Z`}
                        fill="none"
                        stroke={SMART_GUIDE_HIGHLIGHT_COLOR}
                        strokeWidth={0.16}
                        strokeLinejoin="round"
                      />
                    );
                  }

                  return (
                    <rect
                      x={0}
                      y={0}
                      width={Math.max(entity.width, 0.4)}
                      height={Math.max(entity.height, 0.4)}
                      rx={0.1}
                      fill="transparent"
                      stroke={SMART_GUIDE_HIGHLIGHT_COLOR}
                      strokeWidth={0.16}
                    />
                  );
                }

                if (entity.type === "window") {
                  return (
                    <rect
                      x={-entity.width / 2 - WINDOW_SELECTION_PADDING}
                      y={-WINDOW_FILL_THICKNESS / 2 - WINDOW_SELECTION_PADDING}
                      width={entity.width + WINDOW_SELECTION_PADDING * 2}
                      height={WINDOW_FILL_THICKNESS + WINDOW_SELECTION_PADDING * 2}
                      fill="transparent"
                      stroke={SMART_GUIDE_HIGHLIGHT_COLOR}
                      strokeWidth={0.12}
                      rx={0.14}
                    />
                  );
                }

                if (entity.type === "door") {
                  const doorVisualWidth = Math.max(1, getDoorVisualWidth(entity));
                  const doorKind = getDoorKind(entity);
                  if (doorKind === "sliding") {
                    return (
                      <rect
                        x={-doorVisualWidth / 2 - WINDOW_SELECTION_PADDING}
                        y={-WINDOW_FILL_THICKNESS / 2 - WINDOW_SELECTION_PADDING}
                        width={doorVisualWidth + WINDOW_SELECTION_PADDING * 2}
                        height={WINDOW_FILL_THICKNESS + WINDOW_SELECTION_PADDING * 2}
                        fill="transparent"
                        stroke={SMART_GUIDE_HIGHLIGHT_COLOR}
                        strokeWidth={0.12}
                        rx={0.14}
                      />
                    );
                  }

                  const flipSign = Boolean(entity.metadata.flipped) ? -1 : 1;
                  return (
                    <rect
                      x={-doorVisualWidth / 2 - 0.2}
                      y={(flipSign === 1 ? 0 : -doorVisualWidth) - 0.2}
                      width={doorVisualWidth + 0.4}
                      height={doorVisualWidth + 0.4}
                      fill="transparent"
                      stroke={SMART_GUIDE_HIGHLIGHT_COLOR}
                      strokeWidth={0.12}
                      rx={0.14}
                    />
                  );
                }

                if (entity.type === "line") {
                  const pad = 0.24;
                  const minX = Math.min(0, entity.width) - pad;
                  const minY = Math.min(0, entity.height) - pad;
                  const maxX = Math.max(0, entity.width) + pad;
                  const maxY = Math.max(0, entity.height) + pad;
                  return (
                    <rect
                      x={minX}
                      y={minY}
                      width={Math.max(0.4, maxX - minX)}
                      height={Math.max(0.4, maxY - minY)}
                      fill="transparent"
                      stroke={SMART_GUIDE_HIGHLIGHT_COLOR}
                      strokeWidth={0.12}
                      rx={0.14}
                    />
                  );
                }

                return (
                  <rect
                    x={-entity.width / 2 - 0.2}
                    y={-entity.height / 2 - 0.2}
                    width={Math.max(entity.width, 0.4) + 0.4}
                    height={Math.max(entity.height, 0.4) + 0.4}
                    fill="transparent"
                    stroke={SMART_GUIDE_HIGHLIGHT_COLOR}
                    strokeWidth={0.12}
                    rx={0.14}
                  />
                );
              })()}
            </g>
          )}

        </g>

        {showResizeCursorOverlay && resizeCursorScreen && (
          <g transform={`translate(${resizeCursorScreen.x} ${resizeCursorScreen.y}) rotate(${resizeCursorAngle})`} pointerEvents="none">
            <image href={resizeIcon} x={-10} y={-10} width={20} height={20} preserveAspectRatio="xMidYMid meet" />
          </g>
        )}

        {showMoveCursorOverlay && moveCursorScreen && (
          <g transform={`translate(${moveCursorScreen.x} ${moveCursorScreen.y})`} pointerEvents="none">
            <image href={moveIcon} x={-10} y={-10} width={20} height={20} preserveAspectRatio="xMidYMid meet" />
          </g>
        )}

      </svg>

      {showCollapsedEditIcon && selectedEditableEntity && (
        <button
          type="button"
          className="workspace-edit-btn workspace-collapsed-edit-btn"
          aria-label="Open selected object editor"
          title="Edit selected object"
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            openEntityEditModal(selectedEditableEntity);
          }}
        >
          <img src={editIcon} alt="" className="workspace-edit-btn-icon" />
        </button>
      )}

      {state.selection.kind !== "entity" && (
        <div className="workspace-orientation-stack">
          <div className="workspace-compass" aria-hidden="true">
            <img src={compassIcon} alt="" className="workspace-compass-icon" />
            {orientationCompassLabels.map((item) => (
              <span
                key={`compass-label-${item.direction}`}
                className="workspace-compass-label"
                style={{ left: `${item.xPercent}%`, top: `${item.yPercent}%` }}
              >
                {item.label}
              </span>
            ))}
          </div>

          <button
            type="button"
            className="header-orientation-btn workspace-orientation-btn"
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              cycleOrientation();
            }}
            aria-label="Cycle orientation"
            title={`Orientation: ${state.project.orientation}`}
          >
            {state.project.orientation}
          </button>
        </div>
      )}

      <div
        className="workspace-camera-stack"
        onPointerDown={(event) => {
          event.stopPropagation();
        }}
        onPointerMove={(event) => {
          event.stopPropagation();
        }}
        onPointerUp={(event) => {
          event.stopPropagation();
        }}
      >
        <button
          type="button"
          className={`workspace-floorplan-btn ${showSupportingFloorplan ? "is-active" : ""}`}
          onClick={() => setShowSupportingFloorplan((current) => !current)}
          title={
            canShowSupportingFloorplan
              ? showSupportingFloorplan
                ? "Hide supporting floor plan"
                : "Show supporting floor plan"
              : "No supporting floor available"
          }
          aria-label={showSupportingFloorplan ? "Hide supporting floor plan" : "Show supporting floor plan"}
          aria-pressed={showSupportingFloorplan}
          disabled={!canShowSupportingFloorplan}
        >
          <img src={floorplanIcon} alt="" className="workspace-floorplan-btn-icon" />
        </button>

        <div
          className={`workspace-camera-controls ${showCameraTools ? "" : "is-collapsed"}`}
          aria-label="Workspace camera controls"
        >
          {showCameraTools && (
            <>
              <div className="workspace-zoom-slider-wrap">
                <input
                  type="range"
                  min={MIN_ZOOM}
                  max={MAX_ZOOM}
                  step={0.01}
                  value={state.camera.zoom}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                  }}
                  onPointerMove={(event) => {
                    event.stopPropagation();
                  }}
                  onPointerUp={(event) => {
                    event.stopPropagation();
                  }}
                  onChange={(event) => handleZoomSliderChange(Number(event.target.value))}
                  className="workspace-zoom-slider"
                  aria-label="Zoom"
                />
              </div>

              <button
                type="button"
                className="workspace-frame-btn"
                onClick={centerFrameWorkspace}
                title="Frame workspace"
                aria-label="Frame workspace"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M8 8l8 8M16 8l-8 8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </>
          )}

          <button
            type="button"
            className="workspace-eye-btn"
            onClick={() => setCameraPanelCollapsed((current) => !current)}
            title={showCameraTools ? "Hide zoom tools" : "Show zoom tools"}
            aria-label={showCameraTools ? "Hide zoom tools" : "Show zoom tools"}
          >
            {showCameraTools ? (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <line x1="5" y1="19" x2="19" y2="5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {selectedBumpOutEntity && selectedBumpOutControlScreen && (
        <div
          className="workspace-bumpout-angle-control"
          style={{ left: `${selectedBumpOutControlScreen.x}px`, top: `${selectedBumpOutControlScreen.y}px` }}
          onPointerDown={(event) => {
            event.stopPropagation();
          }}
          onPointerMove={(event) => {
            event.stopPropagation();
          }}
          onPointerUp={(event) => {
            event.stopPropagation();
          }}
        >
          <input
            type="range"
            min={Math.round(BUMPOUT_ANGLE_BIAS_MIN * 100)}
            max={Math.round(BUMPOUT_ANGLE_BIAS_MAX * 100)}
            step={1}
            value={Math.round(selectedBumpOutAngleBias * 100)}
            onPointerDown={(event) => {
              event.stopPropagation();
            }}
            onChange={(event) => {
              const nextBias = clampValue(
                Number(event.target.value) / 100,
                BUMPOUT_ANGLE_BIAS_MIN,
                BUMPOUT_ANGLE_BIAS_MAX,
              );
              dispatch({
                type: "UPSERT_ENTITY",
                entity: {
                  ...selectedBumpOutEntity,
                  metadata: {
                    ...selectedBumpOutEntity.metadata,
                    bumpOutAngleBias: nextBias,
                  },
                },
              });
            }}
            className="workspace-bumpout-angle-slider"
            aria-label="Adjust bump out segment angles"
          />
        </div>
      )}

      <RectangleModal
        isOpen={
          rectangleModalState !== null &&
          (rectangleModalState.mode !== "edit" || !hideSelectionEditModalDuringInteraction)
        }
        variant={rectangleModalState?.mode === "edit" ? "docked" : "modal"}
        onCollapse={rectangleModalState?.mode === "edit" ? collapseSelectionPanel : undefined}
        bumpOutHostEdge={activeBumpOutHostEdge}
        isAtticFloor={isActiveFloorAttic}
        floorPreset={activeFloorPreset}
        floorUnconditioned={Boolean(floor.unconditioned)}
        initialValues={rectangleModalState?.initialValues ?? DEFAULT_RECTANGLE_MODAL_VALUES}
        onCancel={() => {
          if (rectangleModalState?.mode === "edit") {
            cancelSelectionFocusMode();
            return;
          }
          setRectangleModalState(null);
        }}
        onLiveChange={(payload: RectangleModalSubmit) => {
          if (!rectangleModalState || rectangleModalState.mode !== "edit" || !rectangleModalState.entityId) {
            return;
          }
          if (!hasActiveSelectionEditSessionFor(rectangleModalState.entityId)) {
            return;
          }

          const existing = floor.entities.find((entity) => entity.id === rectangleModalState.entityId);
          if (!existing || existing.type !== "rectangle") {
            return;
          }

          const metadata = {
            color: payload.color,
            unconditioned: payload.unconditioned,
            ceilingType: isActiveFloorAttic ? "standard" : payload.ceilingType,
            standardHeightFt: isActiveFloorAttic ? 8 : payload.standardHeightFt,
            lowHeightFt: isActiveFloorAttic ? 8 : payload.lowHeightFt,
            highHeightFt: isActiveFloorAttic ? 12 : payload.highHeightFt,
            ...(isCapeCodCeiling(payload.ceilingType)
              ? {
                  capeCodCenterRatio: existing.metadata.capeCodCenterRatio ?? getCapeCodGeometry({
                    width: payload.widthFt,
                    height: payload.heightFt,
                    metadata: { ceilingType: payload.ceilingType },
                  }).centerRatio,
                }
              : {}),
          };

          const isBumpOut = isBumpOutRectangle(existing);
          const sourceRect = rectBoundsFromEntity(existing);
          const nextBaseRect = isBumpOut
            ? resolveBumpOutRectFromModal(
                existing,
                Math.max(1, Math.round(payload.widthFt)),
                Math.max(1, Math.round(payload.heightFt)),
              )
            : {
                x: existing.x,
                y: existing.y,
                width: Math.max(1, Math.round(payload.widthFt)),
                height: Math.max(1, Math.round(payload.heightFt)),
              };

          let bumpOutMetadata = existing.metadata;
          if (isBumpOut) {
            const hostEdge = (existing.metadata.hostEdge as RectEdge | undefined) ?? "top";
            const horizontalHost = hostEdge === "top" || hostEdge === "bottom";
            const sourceLong = horizontalHost ? sourceRect.width : sourceRect.height;
            const nextLong = horizontalHost ? nextBaseRect.width : nextBaseRect.height;
            const sourceDepth = horizontalHost ? sourceRect.height : sourceRect.width;
            const nextDepth = horizontalHost ? nextBaseRect.height : nextBaseRect.width;
            const syntheticHandle = bumpOutModalHandle(
              hostEdge,
              nextLong !== sourceLong,
              nextDepth !== sourceDepth,
            );
            bumpOutMetadata = updateBumpOutMetadataOnResize(
              existing,
              sourceRect,
              nextBaseRect,
              syntheticHandle,
            );
          }

          const updated: MapEntity = {
            ...existing,
            label: payload.label.trim().toUpperCase(),
            x: nextBaseRect.x,
            y: nextBaseRect.y,
            width: nextBaseRect.width,
            height: nextBaseRect.height,
            metadata: {
              ...bumpOutMetadata,
              ...metadata,
            },
          };
          if (
            existing.label === updated.label &&
            existing.x === updated.x &&
            existing.y === updated.y &&
            existing.width === updated.width &&
            existing.height === updated.height &&
            Object.entries(updated.metadata).every(([key, value]) => existing.metadata[key] === value)
          ) {
            return;
          }
          dispatch({ type: "UPSERT_ENTITY", entity: updated });

          if (isBumpOutRectangle(updated)) {
            const nextRectangles = rectangleEntities.map((entity) =>
              entity.id === updated.id ? updated : entity,
            );
            const hostedWindows = floor.entities.filter(
              (entity) =>
                entity.type === "window" &&
                entity.metadata.hostRectId === updated.id &&
                Number.isFinite(Number(entity.metadata.bumpOutSegmentIndex)),
            );

            for (const hostedWindow of hostedWindows) {
              const synced = syncWindowToBumpOutSegment(hostedWindow, nextRectangles);
              if (!synced) {
                dispatch({ type: "REMOVE_ENTITY", entityId: hostedWindow.id });
                continue;
              }
              if (
                synced.x !== hostedWindow.x ||
                synced.y !== hostedWindow.y ||
                synced.rotation !== hostedWindow.rotation ||
                synced.width !== hostedWindow.width
              ) {
                dispatch({ type: "UPSERT_ENTITY", entity: synced });
              }
            }
          }
        }}
        onSubmit={(payload: RectangleModalSubmit) => {
          if (!rectangleModalState) {
            return;
          }

          const metadata = {
            color: payload.color,
            unconditioned: payload.unconditioned,
            ceilingType: isActiveFloorAttic ? "standard" : payload.ceilingType,
            standardHeightFt: isActiveFloorAttic ? 8 : payload.standardHeightFt,
            lowHeightFt: isActiveFloorAttic ? 8 : payload.lowHeightFt,
            highHeightFt: isActiveFloorAttic ? 12 : payload.highHeightFt,
            ...(isCapeCodCeiling(payload.ceilingType)
              ? {
                  capeCodCenterRatio: getCapeCodGeometry({
                    width: payload.widthFt,
                    height: payload.heightFt,
                    metadata: { ceilingType: payload.ceilingType },
                  }).centerRatio,
                }
              : {}),
          };

          if (rectangleModalState.mode === "edit" && rectangleModalState.entityId) {
            commitSelectionFocusMode();
            return;
          }

          const rectangle = createEntityFromTool("rectangle", rectangleModalState.anchor.x, rectangleModalState.anchor.y);
          rectangle.label = payload.label.trim().toUpperCase();
          rectangle.width = Math.max(1, Math.round(payload.widthFt));
          rectangle.height = Math.max(1, Math.round(payload.heightFt));
          rectangle.metadata = {
            ...rectangle.metadata,
            ...metadata,
          };

          dispatch({ type: "UPSERT_ENTITY", entity: rectangle });
          dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
          maybeAutoReturnToSelect("rectangle");
          setRectangleModalState(null);
        }}
      />

      <BumpOutModal
        isOpen={bumpOutModalState !== null}
        initialFlats={bumpOutModalState?.initialFlats ?? bumpOutConfig.flats}
        initialLongEdgeFt={bumpOutModalState?.initialLongEdgeFt ?? bumpOutConfig.longEdgeFt}
        onCancel={() => {
          setBumpOutModalState(null);
          maybeAutoReturnToSelect("bumpout");
        }}
        onSubmit={(payload: BumpOutModalSubmit) => {
          setBumpOutConfig({ flats: payload.flats, longEdgeFt: Math.max(3, Math.round(payload.longEdgeFt)) });
          setBumpOutModalState(null);
        }}
      />

      <TextModal
        isOpen={
          textModalState !== null &&
          (textModalState.mode !== "edit" || !hideSelectionEditModalDuringInteraction)
        }
        variant={textModalState?.mode === "edit" ? "docked" : "modal"}
        onCollapse={textModalState?.mode === "edit" ? collapseSelectionPanel : undefined}
        mode={textModalState?.mode ?? "create"}
        initialValues={textModalState?.initialValues ?? DEFAULT_TEXT_MODAL_VALUES}
        onLiveChange={(payload: TextModalSubmit) => {
          if (!textModalState || textModalState.mode !== "edit" || !textModalState.entityId) {
            return;
          }
          if (!hasActiveSelectionEditSessionFor(textModalState.entityId)) {
            return;
          }

          const existing = floor.entities.find((entity) => entity.id === textModalState.entityId);
          if (!existing || existing.type !== "text") {
            return;
          }

          const updated: MapEntity = {
            ...existing,
            label: payload.text.toUpperCase(),
            metadata: {
              ...existing.metadata,
              color: payload.color,
              textSize: payload.size,
            },
          };

          dispatch({ type: "UPSERT_ENTITY", entity: updated });
        }}
        onCancel={() => {
          const wasCreate = textModalState?.mode === "create";
          const wasEdit = textModalState?.mode === "edit";
          if (wasEdit) {
            cancelSelectionFocusMode();
            return;
          }
          setTextModalState(null);
          if (wasCreate) {
            maybeAutoReturnToSelect("text");
          }
        }}
        onSubmit={(payload: TextModalSubmit) => {
          if (!textModalState) {
            return;
          }

          if (textModalState.mode === "edit" && textModalState.entityId) {
            commitSelectionFocusMode();
            return;
          }

          const textEntity = createEntityFromTool("text", textModalState.anchor.x, textModalState.anchor.y);
          textEntity.label = payload.text.toUpperCase();
          textEntity.metadata = {
            ...textEntity.metadata,
            color: payload.color,
            textSize: payload.size,
          };

          dispatch({ type: "UPSERT_ENTITY", entity: textEntity });
          dispatch({ type: "SET_SELECTION", selection: { kind: "none" } });
          setTextModalState(null);
          maybeAutoReturnToSelect("text");
        }}
      />

      <DoorModal
        isOpen={doorModalState !== null && !hideSelectionEditModalDuringInteraction}
        variant="docked"
        onCollapse={collapseSelectionPanel}
        title={doorModalState?.kind === "double" ? "DOUBLE DOOR" : "DOOR"}
        initialWidthFt={doorModalState?.initialWidthFt ?? SINGLE_DOOR_DEFAULT_WIDTH}
        initialHeightFt={doorModalState?.initialHeightFt ?? 7}
        initialMirrored={doorModalState?.initialMirrored ?? false}
        initialDoorType={doorModalState?.initialDoorType ?? ""}
        initialGlassCoverage={doorModalState?.initialGlassCoverage ?? ""}
        onCancel={cancelSelectionFocusMode}
        onLiveChange={(payload: DoorModalSubmit) => {
          if (!doorModalState) {
            return;
          }
          if (!hasActiveSelectionEditSessionFor(doorModalState.entityId)) {
            return;
          }

          const existing = floor.entities.find((entity) => entity.id === doorModalState.entityId);
          if (!existing || existing.type !== "door") {
            setDoorModalState(null);
            return;
          }

          const updated: MapEntity = {
            ...existing,
            width: Math.max(1, Math.round(payload.widthFt)),
            height: Math.max(1, Math.round(payload.heightFt)),
            metadata: {
              ...existing.metadata,
              mirrored: payload.mirrored,
            },
          };
          // Unset properties are removed rather than stored as empty values.
          if (payload.doorType) updated.metadata.doorType = payload.doorType;
          else delete updated.metadata.doorType;
          if (payload.glassCoverage) updated.metadata.doorGlassCoverage = payload.glassCoverage;
          else delete updated.metadata.doorGlassCoverage;

          const resolvedPosition = resolveOpeningPositionWithoutOverlap(
            updated,
            { x: updated.x, y: updated.y },
            floor.entities,
            rectangleEntities,
            updated.id,
            conditionedConnectedEdgeRanges.carveById,
          );
          if (!resolvedPosition) {
            return;
          }

          updated.x = resolvedPosition.x;
          updated.y = resolvedPosition.y;

          // An unchanged opening is not dispatched again, so a re-render can never re-send the same edit.
          if (JSON.stringify(updated) === JSON.stringify(existing)) {
            return;
          }
          dispatch({ type: "UPSERT_ENTITY", entity: updated });
        }}
        onSubmit={() => {
          commitSelectionFocusMode();
        }}
      />

      <SlidingGlassDoorModal
        isOpen={slidingDoorModalState !== null && !hideSelectionEditModalDuringInteraction}
        variant="docked"
        onCollapse={collapseSelectionPanel}
        initialWidthFt={slidingDoorModalState?.initialWidthFt ?? SLIDING_DOOR_DEFAULT_WIDTH}
        initialHeightFt={slidingDoorModalState?.initialHeightFt ?? SLIDING_DOOR_DEFAULT_HEIGHT}
        onCancel={cancelSelectionFocusMode}
        onLiveChange={(payload: SlidingGlassDoorModalSubmit) => {
          if (!slidingDoorModalState) {
            return;
          }
          if (!hasActiveSelectionEditSessionFor(slidingDoorModalState.entityId)) {
            return;
          }

          const existing = floor.entities.find((entity) => entity.id === slidingDoorModalState.entityId);
          if (!existing || !isSlidingDoor(existing)) {
            setSlidingDoorModalState(null);
            return;
          }

          const updated: MapEntity = {
            ...existing,
            width: Math.max(1, Math.round(payload.widthFt)),
            height: Math.max(1, Math.round(payload.heightFt)),
          };

          const resolvedPosition = resolveOpeningPositionWithoutOverlap(
            updated,
            { x: updated.x, y: updated.y },
            floor.entities,
            rectangleEntities,
            updated.id,
            conditionedConnectedEdgeRanges.carveById,
          );
          if (!resolvedPosition) {
            return;
          }

          updated.x = resolvedPosition.x;
          updated.y = resolvedPosition.y;

          // An unchanged opening is not dispatched again, so a re-render can never re-send the same edit.
          if (JSON.stringify(updated) === JSON.stringify(existing)) {
            return;
          }
          dispatch({ type: "UPSERT_ENTITY", entity: updated });
        }}
        onSubmit={() => {
          commitSelectionFocusMode();
        }}
      />

      <WindowModal
        isOpen={windowModalState !== null && !hideSelectionEditModalDuringInteraction}
        variant="docked"
        onCollapse={collapseSelectionPanel}
        title={windowModalState?.title ?? "WINDOW"}
        initialWidthFt={windowModalState?.initialWidthFt ?? 3}
        initialHeightFt={windowModalState?.initialHeightFt ?? 4}
        initialGlazing={windowModalState?.initialGlazing}
        initialFrame={windowModalState?.initialFrame}
        onCancel={cancelSelectionFocusMode}
        onLiveChange={(payload: WindowModalSubmit) => {
          if (!windowModalState) {
            return;
          }
          if (!hasActiveSelectionEditSessionFor(windowModalState.entityId)) {
            return;
          }

          const existing = floor.entities.find((entity) => entity.id === windowModalState.entityId);
          if (!existing || (existing.type !== "window" && existing.type !== "skylight")) {
            return;
          }

          if (existing.type === "skylight") {
            dispatch({
              type: "UPSERT_ENTITY",
              entity: {
                ...existing,
                width: Math.max(1, Math.round(payload.widthFt)),
                height: Math.max(1, Math.round(payload.heightFt)),
              },
            });
            return;
          }

          const updated: MapEntity = {
            ...existing,
            width: Math.max(1, Math.round(payload.widthFt)),
            height: Math.max(1, Math.round(payload.heightFt)),
            metadata: {
              ...existing.metadata,
              windowGlazing: normalizeGlazing(payload.glazing ?? existing.metadata.windowGlazing),
              windowFrame: normalizeFrame(payload.frame ?? existing.metadata.windowFrame),
            },
          };

          const resolvedPosition = resolveOpeningPositionWithoutOverlap(
            updated,
            { x: updated.x, y: updated.y },
            floor.entities,
            rectangleEntities,
            updated.id,
            conditionedConnectedEdgeRanges.carveById,
          );
          if (!resolvedPosition) {
            return;
          }

          updated.x = resolvedPosition.x;
          updated.y = resolvedPosition.y;

          // An unchanged opening is not dispatched again, so a re-render can never re-send the same edit.
          if (JSON.stringify(updated) === JSON.stringify(existing)) {
            return;
          }
          dispatch({ type: "UPSERT_ENTITY", entity: updated });
        }}
        onSubmit={() => {
          commitSelectionFocusMode();
        }}
      />

      <UtilityLabelModal
        isOpen={utilityLabelModalState !== null && !hideSelectionEditModalDuringInteraction}
        variant="docked"
        onCollapse={collapseSelectionPanel}
        initialValues={{
          utilityType: utilityLabelModalState?.utilityType ?? "other",
          text: utilityLabelModalState?.initialText ?? "",
          color: utilityLabelModalState?.initialColor ?? "WHITE",
        }}
        onCancel={cancelSelectionFocusMode}
        onSubmit={(payload: UtilityLabelSubmit) => {
          if (utilityLabelModalState) {
            const existing = floor.entities.find((entity) => entity.id === utilityLabelModalState.entityId);
            if (existing && isUtilityEntityType(existing.type)) {
              const updated: MapEntity = {
                ...existing,
                label: payload.text.toUpperCase(),
                metadata: {
                  ...existing.metadata,
                  color: payload.color,
                },
              };
              dispatch({ type: "UPSERT_ENTITY", entity: updated });
            }
          }
          commitSelectionFocusMode();
        }}
      />

    </div>
  );
}
