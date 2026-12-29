// A box over a prescription photo (23 Dec 2026): only what is inside it leaves the device, so the patient's name, phone
// and ID stay out. Drag the box to move it, its corner to size it; with the keyboard, the arrows move it and Shift with
// the arrows sizes it.
import { useRef, useState } from 'react';
import { Crop } from 'lucide-react';
import { boxPixels, clampBox } from './client.ts';
import type { Box } from './client.ts';

/** The part of a picture inside the box, as a new picture (made on this device) */
export function cropPicture(src: string, box: Box): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const { sx, sy, sw, sh } = boxPixels(box, img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = sw; c.height = sh;
      c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      resolve(c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => reject(new Error('That picture could not be opened'));
    img.src = src;
  });
}

export default function CropBox({ src, onUse, onCancel }: { src: string; onUse: (picture: string) => void; onCancel: () => void }) {
  // most prescriptions have the patient at the top: the box starts below that
  const [box, setBox] = useState<Box>({ x: 0.05, y: 0.35, w: 0.9, h: 0.5 });
  const [sure, setSure] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const drag = (kind: 'move' | 'size') => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const r = frame.current!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, b0 = box;
    const on = (m: PointerEvent) => {
      const dx = (m.clientX - x0) / r.width, dy = (m.clientY - y0) / r.height;
      setSure(false);
      setBox(clampBox(kind === 'move' ? { ...b0, x: b0.x + dx, y: b0.y + dy } : { ...b0, w: Math.min(1 - b0.x, b0.w + dx), h: Math.min(1 - b0.y, b0.h + dy) }));
    };
    const off = () => { window.removeEventListener('pointermove', on); window.removeEventListener('pointerup', off); window.removeEventListener('pointercancel', off); };
    window.addEventListener('pointermove', on); window.addEventListener('pointerup', off); window.addEventListener('pointercancel', off);
  };
  const key = (e: React.KeyboardEvent) => {
    const d = ({ ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] } as Record<string, [number, number]>)[e.key];
    if (!d) return;
    e.preventDefault(); setSure(false);
    setBox((b) => clampBox(e.shiftKey ? { ...b, w: Math.min(1 - b.x, b.w + d[0]), h: Math.min(1 - b.y, b.h + d[1]) } : { ...b, x: b.x + d[0], y: b.y + d[1] }));
  };
  return (
    <div className="stack" data-testid="rx-crop">
      <p className="small"><strong>Put the box over the medicines only.</strong> Leave out the patient's name, phone number and ID: only what is inside the box is sent to be read.</p>
      <div className="crop-frame" ref={frame}>
        <img src={src} alt="The prescription" draggable={false} />
        <div className="crop-box" role="group" tabIndex={0} aria-label="The part to read. Arrows move it, Shift with the arrows sizes it" onPointerDown={drag('move')} onKeyDown={key}
          style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}>
          <span className="crop-corner" onPointerDown={drag('size')} aria-hidden="true" />
        </div>
      </div>
      <label className="field check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /><span>No patient name, phone or ID is inside the box</span></label>
      <div className="row gap end">
        <button data-act="file" type="button" className="btn ghost" onClick={onCancel}>Another photo</button>
        <button data-act="page" type="button" className="btn primary" disabled={!sure} onClick={async () => onUse(await cropPicture(src, box))}><Crop size={16} />Read what is in the box</button>
      </div>
    </div>
  );
}
