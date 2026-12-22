import { defaults, type Settings } from '../tools/settings'
import type { MapEntity, Point } from '../types'
import { useState, createContext, useContext, useEffect, useMemo, useReducer } from 'react'
import type { ReactNode } from 'react'
import type { EditorAction, EditorState, Project } from '../types'
import type { LayoutSession } from '../layout/LayoutSession'
import { createInitialEditorState, editorReducer } from './editorReducer'

type Chain = Point[]
interface EditorContextValue {
  toolSettings: MapEntity
  configureTool: (e: MapEntity) => void
  locked: boolean
  setLocked: (v: boolean) => void
  completePlacement: () => void
  chain: Chain
  setChain: (c: Chain) => void
  showDetails: boolean
  setShowDetails: (b: boolean) => void
  state: EditorState
  dispatch: React.Dispatch<EditorAction>
  integration?: LayoutSession
}

const EditorContext = createContext<EditorContextValue | null>(null)

export function EditorProvider({
  children,
  initialProject,
  integration,
}: {
  children: ReactNode
  initialProject?: Project
  integration?: LayoutSession
}) {
  const [state, dispatch] = useReducer(editorReducer, initialProject, (project) =>
    project
      ? editorReducer(createInitialEditorState(), { type: 'LOAD_PROJECT', project })
      : createInitialEditorState(),
  )
  useEffect(() => {
    integration?.observe(state.project)
  }, [integration, state])
  const [settings, setSettings] = useState<Settings>({})
  const [chain, setChain] = useState<Chain>([])
  const [locked, setLocked] = useState(false)
  const [showDetails, setShowDetails] = useState(false)
  const key = JSON.stringify([state.project.projectId, state.project.activeFloorId, state.activeTool])
  const toolSettings = useMemo(
    () =>
      settings[key] ??
      defaults(
        state.activeTool,
        state.project.floors.find((f) => f.id === state.project.activeFloorId) ?? state.project.floors[0],
        state.project,
      ),
    [key, settings, state.activeTool, state.project],
  )
  useEffect(() => {
    setChain([])
    setLocked(false)
  }, [key])
  const value = {
    state,
    dispatch,
    integration,
    toolSettings,
    locked,
    setLocked,
    completePlacement: () => {
      if (!locked) dispatch({ type: 'SET_TOOL', tool: 'select' })
    },
    chain,
    setChain,
    showDetails,
    setShowDetails,
    configureTool: (e: MapEntity) => setSettings((prev) => ({ ...prev, [key]: e })),
  }
  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>
}

export function useEditor(): EditorContextValue {
  const context = useContext(EditorContext)
  if (!context) {
    throw new Error('useEditor must be used within EditorProvider')
  }
  return context
}
