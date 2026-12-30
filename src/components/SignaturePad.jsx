import React, { useEffect, useRef, useState } from 'react';

export default function SignaturePad({ onChange, name }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const [signed, setSigned] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#111827';
  }, []);

  const point = event => {
    const rect = canvasRef.current.getBoundingClientRect();
    const touch = event.touches?.[0];
    return { x: ((touch ? touch.clientX : event.clientX) - rect.left) * canvasRef.current.width / rect.width, y: ((touch ? touch.clientY : event.clientY) - rect.top) * canvasRef.current.height / rect.height };
  };
  const start = event => {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drawing.current = true;
    const p = point(event);
    const ctx = canvasRef.current.getContext('2d');
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const move = event => {
    if (!drawing.current) return;
    event.preventDefault();
    const p = point(event);
    const ctx = canvasRef.current.getContext('2d');
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    setSigned(true);
    onChange(canvasRef.current.toDataURL('image/png'));
  };
  const stop = () => { drawing.current = false; };
  const clear = () => {
    const canvas = canvasRef.current;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    setSigned(false);
    onChange(null);
  };

  return <div className="rounded-xl border border-gray-300 bg-white p-3">
    <div className="mb-2 flex items-center justify-between">
      <div><p className="text-sm font-semibold">Receiver signature</p><p className="text-xs text-gray-500">Sign below: {name}</p></div>
      <button type="button" onClick={clear} className="text-xs font-semibold text-blue-700">Clear</button>
    </div>
    <canvas ref={canvasRef} width="640" height="180" className="h-36 w-full touch-none rounded-lg border border-dashed border-gray-300 bg-white"
      onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} aria-label="Draw receiver signature" />
    <p className="mt-1 text-xs text-gray-500">{signed ? 'Signature captured on this device; it is saved with the receipt.' : 'Draw your signature using your finger or mouse.'}</p>
  </div>;
}
