import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { placeFloatingEditor, type EditorAnchor, type EditorPlacement } from "../map-labels/floatingEditor";

// Holds the compact editor for doors, windows, skylights, stairs and hatches beside the object being edited.
export function FloatingEditor({ anchor, hidden, children }: { anchor: EditorAnchor; hidden: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0, stageWidth: 0, stageHeight: 0 });
  const side = useRef<EditorPlacement["side"] | undefined>(undefined);
  const [expanded, setExpanded] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  useLayoutEffect(() => {
    const editor = ref.current;
    const stage = editor?.offsetParent;
    if (!editor || !stage) return;
    const measure = () => {
      const next = { width: editor.offsetWidth, height: editor.offsetHeight, stageWidth: stage.clientWidth, stageHeight: stage.clientHeight };
      setSize((current) => (Object.keys(next) as (keyof typeof next)[]).every((key) => current[key] === next[key]) ? current : next);
      setHasMore(editor.querySelector(".object-more") !== null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(editor);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const placement = placeFloatingEditor(anchor, size, { width: size.stageWidth, height: size.stageHeight }, side.current);
  useLayoutEffect(() => { side.current = placement.side; });

  return (
    <div
      ref={ref}
      className="object-editor"
      data-side={placement.side}
      data-expanded={expanded}
      style={{
        left: placement.left, top: placement.top, visibility: size.width && !hidden ? undefined : "hidden",
        ["--pointer" as string]: `${placement.pointer}px`,
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onPointerMove={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
    >
      {children}
      {hasMore && (
        <button type="button" className="object-toggle" aria-expanded={expanded} onClick={() => setExpanded((open) => !open)}>
          {expanded ? "Less" : "More"}
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={expanded ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} /></svg>
        </button>
      )}
    </div>
  );
}
