'use client';

/**
 * Manual crop after a camera / gallery photo (the app uses image_cropper for this).
 * Drag the corners (or the box) so only the note is inside, then "Use photo".
 */
import { useEffect, useRef, useState, useMemo } from 'react';
import { NeonButton, GhostButton } from './ui';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
} // fractions 0..1

export function CropModal({
  file,
  title,
  onDone,
  onCancel,
}: {
  file: Blob;
  title: string;
  onDone: (cropped: Blob) => void;
  onCancel: () => void;
}) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  const [rect, setRect] = useState<Rect>({ x: 0.04, y: 0.04, w: 0.92, h: 0.92 });
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: string; sx: number; sy: number; r: Rect } | null>(null);

  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const mode = e.currentTarget.dataset.mode ?? 'move';
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { mode, sx: e.clientX, sy: e.clientY, r: rect };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const box = boxRef.current?.getBoundingClientRect();
    if (!d || !box) return;
    const dx = (e.clientX - d.sx) / box.width;
    const dy = (e.clientY - d.sy) / box.height;
    const r = { ...d.r };
    const min = 0.08;
    if (d.mode === 'move') {
      r.x = Math.min(1 - r.w, Math.max(0, r.x + dx));
      r.y = Math.min(1 - r.h, Math.max(0, r.y + dy));
    } else {
      if (d.mode.includes('l')) {
        const nx = Math.min(r.x + r.w - min, Math.max(0, r.x + dx));
        r.w += r.x - nx;
        r.x = nx;
      }
      if (d.mode.includes('r')) r.w = Math.min(1 - r.x, Math.max(min, r.w + dx));
      if (d.mode.includes('t')) {
        const ny = Math.min(r.y + r.h - min, Math.max(0, r.y + dy));
        r.h += r.y - ny;
        r.y = ny;
      }
      if (d.mode.includes('b')) r.h = Math.min(1 - r.y, Math.max(min, r.h + dy));
    }
    setRect(r);
  };
  const onPointerUp = () => (drag.current = null);

  async function apply() {
    setBusy(true);
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const sx = Math.round(rect.x * bmp.width);
      const sy = Math.round(rect.y * bmp.height);
      const sw = Math.max(1, Math.round(rect.w * bmp.width));
      const sh = Math.max(1, Math.round(rect.h * bmp.height));
      const c = document.createElement('canvas');
      c.width = sw;
      c.height = sh;
      c.getContext('2d')!.drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh);
      bmp.close();
      const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/jpeg', 0.95));
      onDone(blob);
    } finally {
      setBusy(false);
    }
  }

  const handle = (mode: string, style: React.CSSProperties) => (
    <div
      data-mode={mode}
      onPointerDown={onPointerDown}
      className="absolute w-6 h-6 -m-3 rounded-full bg-cyan border-2 border-onyx-deep touch-none"
      style={style}
    />
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col p-4 gap-3" onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
      <div className="text-center">
        <div className="label-small">{title}</div>
        <p className="text-sm text-text-secondary mt-1">Drag the corners so only the whole note is inside the box.</p>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center">
        {url && (
          <div ref={boxRef} className="relative max-h-full select-none">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="Photo to crop" className="max-h-[65vh] max-w-full object-contain block" draggable={false} />
            <div
              data-mode="move"
              onPointerDown={onPointerDown}
              className="absolute border-2 border-cyan touch-none cursor-move shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
              style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }}
            >
              {handle('tl', { left: 0, top: 0 })}
              {handle('tr', { right: 0, top: 0, marginRight: -12 })}
              {handle('bl', { left: 0, bottom: 0, marginBottom: -12 })}
              {handle('br', { right: 0, bottom: 0, marginRight: -12, marginBottom: -12 })}
            </div>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 max-w-md w-full mx-auto">
        <GhostButton onClick={onCancel}>Cancel</GhostButton>
        <NeonButton onClick={apply} disabled={busy} className="h-12">
          USE PHOTO
        </NeonButton>
      </div>
    </div>
  );
}
