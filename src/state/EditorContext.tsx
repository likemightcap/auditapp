import { createContext, useContext, useEffect, useMemo, useReducer } from "react";
import type { ReactNode } from "react";
import type { EditorAction, EditorState, Project } from "../types";
import type { LayoutSession } from "../layout/LayoutSession";
import { createInitialEditorState, editorReducer } from "./editorReducer";

interface EditorContextValue {
  state: EditorState;
  dispatch: React.Dispatch<EditorAction>;
  integration?: LayoutSession;
}

const EditorContext = createContext<EditorContextValue | null>(null);

export function EditorProvider({ children, initialProject, integration }: { children: ReactNode; initialProject?: Project; integration?: LayoutSession }) {
  const [state, dispatch] = useReducer(editorReducer, initialProject, (project) => project
    ? editorReducer(createInitialEditorState(), { type: "LOAD_PROJECT", project })
    : createInitialEditorState());
  useEffect(() => { integration?.observe(state.project); }, [integration, state]);
  const value = useMemo(() => ({ state, dispatch, integration }), [state, integration]);
  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

export function useEditor(): EditorContextValue {
  const context = useContext(EditorContext);
  if (!context) {
    throw new Error("useEditor must be used within EditorProvider");
  }
  return context;
}
