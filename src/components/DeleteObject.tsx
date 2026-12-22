export function DeleteObject({ onDelete }: { onDelete: () => void }) {
  return (
    <button
      className="delete-object"
      type="button"
      onClick={onDelete}
      aria-label="Delete selected object"
      title="Delete selected object"
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 001 1h10a1 1 0 001-1l1-14M10 10v7m4-7v7" />
      </svg>
    </button>
  )
}
