interface ViewControlsProps {
  label: string
  disabled?: boolean
  atMinimum?: boolean
  atMaximum?: boolean
  onFit: () => void
  onZoomIn: () => void
  onZoomOut: () => void
}

export const ZOOM_STEP = 1.25

export function ViewControls({ label, disabled, atMinimum, atMaximum, onFit, onZoomIn, onZoomOut }: ViewControlsProps) {
  return (
    <div className="view-controls" role="group" aria-label={label}>
      <button type="button" className="view-control" disabled={disabled} onClick={onFit} aria-label="Fit layout" title="Fit layout">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5" />
          <circle cx="12" cy="12" r="2.6" />
        </svg>
      </button>
      <div className="view-control-pair">
        <button type="button" className="view-control" disabled={disabled || atMaximum} onClick={onZoomIn} aria-label="Zoom in" title="Zoom in">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>
        <button type="button" className="view-control" disabled={disabled || atMinimum} onClick={onZoomOut} aria-label="Zoom out" title="Zoom out">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
        </button>
      </div>
    </div>
  )
}
