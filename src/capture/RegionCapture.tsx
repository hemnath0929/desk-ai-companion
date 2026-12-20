import React, { useEffect, useState } from 'react';

interface RectState {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  dragging: boolean;
}

export const RegionCapture: React.FC = () => {
  const [info, setInfo] = useState<{
    width: number;
    height: number;
    scaleFactor: number;
    displayId: number;
    previewDataUrl?: string;
  } | null>(null);
  const [rect, setRect] = useState<RectState>({
    startX: 0,
    startY: 0,
    curX: 0,
    curY: 0,
    dragging: false,
  });

  useEffect(() => {
    void window.companionAPI.getCaptureDisplayInfo().then(setInfo);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        window.companionAPI.cancelRegionSelection();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const normalized = () => {
    const x = Math.min(rect.startX, rect.curX);
    const y = Math.min(rect.startY, rect.curY);
    const width = Math.abs(rect.curX - rect.startX);
    const height = Math.abs(rect.curY - rect.startY);
    return { x, y, width, height };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) {
      window.companionAPI.cancelRegionSelection();
      return;
    }
    setRect({
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      dragging: true,
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!rect.dragging) return;
    setRect((prev) => ({ ...prev, curX: e.clientX, curY: e.clientY }));
  };

  const handleMouseUp = () => {
    if (!rect.dragging || !info) return;
    const n = normalized();
    setRect((prev) => ({ ...prev, dragging: false }));
    if (n.width < 16 || n.height < 16) {
      window.companionAPI.cancelRegionSelection();
      return;
    }
    void window.companionAPI.submitRegionSelection({
      x: n.x,
      y: n.y,
      width: n.width,
      height: n.height,
      displayWidth: window.innerWidth,
      displayHeight: window.innerHeight,
      scaleFactor: info.scaleFactor,
      displayId: info.displayId,
    });
  };

  const sel = normalized();

  return (
    <div
      className="capture-overlay"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onContextMenu={(e) => {
        e.preventDefault();
        window.companionAPI.cancelRegionSelection();
      }}
    >
      {info?.previewDataUrl && (
        <img src={info.previewDataUrl} alt="" className="capture-bg-img" draggable={false} />
      )}
      {!rect.dragging && <div className="capture-dim" />}
      {rect.dragging && sel.width > 2 && sel.height > 2 && (
        <div
          className="capture-selection"
          style={{
            left: sel.x,
            top: sel.y,
            width: sel.width,
            height: sel.height,
          }}
        >
          <span className="capture-dims">
            {Math.round(sel.width)} × {Math.round(sel.height)}
          </span>
        </div>
      )}
      <div className="capture-hint">
        Drag to select screen area · Press <strong>Esc</strong> or right-click to cancel
      </div>
    </div>
  );
};
