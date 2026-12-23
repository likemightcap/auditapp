import { useEffect, useRef, useState } from "react";
import { sortFloorsByPresetOrder } from "../constants/floors";
import { useEditor } from "../state/EditorContext";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

// Preset names are stored in capitals; names an auditor typed in mixed case are shown as entered.
const sentenceCase = (name: string) =>
  name === name.toUpperCase() ? name.charAt(0) + name.slice(1).toLowerCase() : name;

interface FloorTabsProps {
  onRequestCreate: () => void;
  onRequestEdit: (floorId: string) => void;
  onRequestResetCanvas: () => void;
}

export function FloorTabs({ onRequestCreate, onRequestEdit, onRequestResetCanvas }: FloorTabsProps) {
  const { state, dispatch } = useEditor();
  const orderedFloors = sortFloorsByPresetOrder(state.project.floors);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressPointerIdRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  const getInstallHelpMessage = () => {
    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua);
    if (isIos) {
      return "On iPhone/iPad, open the Share menu and choose Add to Home Screen.";
    }
    return "To install on this device, use your browser's Add to Home Screen or Install App option.";
  };

  useEffect(() => {
    const updateInstalled = () => {
      const standaloneMedia = window.matchMedia("(display-mode: standalone)").matches;
      const navigatorStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
      setIsInstalled(standaloneMedia || navigatorStandalone);
    };

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredInstallPrompt(event as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredInstallPrompt(null);
    };

    updateInstalled();
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
    }
    longPressTimerRef.current = null;
    longPressPointerIdRef.current = null;
  };

  const handleInstall = async () => {
    if (!deferredInstallPrompt || typeof deferredInstallPrompt.prompt !== "function") {
      window.alert(getInstallHelpMessage());
      return;
    }

    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      setDeferredInstallPrompt(null);
      if (choice.outcome === "accepted") {
        setIsInstalled(true);
      }
    } catch {
      setDeferredInstallPrompt(null);
      window.alert(getInstallHelpMessage());
    }
  };

  return (
    <div className="floor-tabs" role="tablist" aria-label="Floors">
      <div className="floor-tabs-left">
      {orderedFloors.map((floor) => (
        <button
          key={floor.id}
          type="button"
          role="tab"
          className={`floor-tab ${state.project.activeFloorId === floor.id ? "active" : ""} ${floor.unconditioned ? "unconditioned" : ""}`}
          onClick={() => dispatch({ type: "SET_ACTIVE_FLOOR", floorId: floor.id })}
          onContextMenu={(event) => {
            event.preventDefault();
            onRequestEdit(floor.id);
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) {
              return;
            }
            clearLongPress();
            longPressPointerIdRef.current = event.pointerId;
            longPressStartRef.current = { x: event.clientX, y: event.clientY };
            longPressTimerRef.current = setTimeout(() => {
              onRequestEdit(floor.id);
              clearLongPress();
            }, 520);
          }}
          onPointerMove={(event) => {
            if (longPressPointerIdRef.current !== event.pointerId) {
              return;
            }
            const dx = event.clientX - longPressStartRef.current.x;
            const dy = event.clientY - longPressStartRef.current.y;
            if (Math.hypot(dx, dy) > 12) {
              clearLongPress();
            }
          }}
          onPointerUp={(event) => {
            if (longPressPointerIdRef.current === event.pointerId) {
              clearLongPress();
            }
          }}
          onPointerCancel={(event) => {
            if (longPressPointerIdRef.current === event.pointerId) {
              clearLongPress();
            }
          }}
        >
          {sentenceCase(floor.name)}
        </button>
      ))}
      <button
        type="button"
        className="floor-tab add"
        onClick={onRequestCreate}
      >
        + New
      </button>
      </div>

      <button
        type="button"
        className="floor-tab canvas-reset"
        onClick={onRequestResetCanvas}
        aria-label="Reset canvas controls"
        title="Reset canvas controls"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M20 6v5h-5M4 18v-5h5M6.9 9.1A7 7 0 0 1 19 11M17.1 14.9A7 7 0 0 1 5 13"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {!isInstalled && (
        <button type="button" className="floor-tab install" onClick={handleInstall}>
          Download App
        </button>
      )}
    </div>
  );
}
