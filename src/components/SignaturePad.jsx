import React, { useEffect, useRef, useState } from 'react';

export default function SignaturePad({ onChange }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const [hasInk,setHasInk] = useState(false);

  useEffect(()=>{
    const canvas=canvasRef.current;
    const ctx=canvas.getContext('2d');
    ctx.lineWidth=2.5;
    ctx.lineCap='round';
    ctx.lineJoin='round';
    ctx.strokeStyle='#111827';
  },[]);

  const point=(event)=>{
    const canvas=canvasRef.current;
    const rect=canvas.getBoundingClientRect();
    return {x:(event.clientX-rect.left)*(canvas.width/rect.width),y:(event.clientY-rect.top)*(canvas.height/rect.height)};
  };
  const start=event=>{
    event.preventDefault();
    const canvas=canvasRef.current;
    canvas.setPointerCapture(event.pointerId);
    const p=point(event);
    const ctx=canvas.getContext('2d');
    ctx.beginPath();ctx.moveTo(p.x,p.y);drawing.current=true;
  };
  const move=event=>{
    if(!drawing.current)return;
    event.preventDefault();
    const p=point(event);
    const ctx=canvasRef.current.getContext('2d');
    ctx.lineTo(p.x,p.y);ctx.stroke();
    setHasInk(true);
  };
  const end=()=>{
    if(!drawing.current)return;
    drawing.current=false;
    const data=canvasRef.current.toDataURL('image/png');
    onChange({data,timestamp:new Date().toISOString()});
  };
  const clear=()=>{
    const canvas=canvasRef.current;
    canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
    setHasInk(false);onChange(null);
  };
  return <section className="rounded-xl border border-gray-200 bg-white p-3">
    <div className="mb-2 flex items-center justify-between">
      <p className="text-sm font-semibold text-gray-800">Receiver signature</p>
      <button type="button" onClick={clear} className="text-xs font-semibold text-blue-700" disabled={!hasInk}>Clear</button>
    </div>
    <canvas ref={canvasRef} width="720" height="220" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onPointerLeave={end}
      className="h-36 w-full touch-none rounded-lg border border-dashed border-gray-300 bg-gray-50"/>
    <p className="mt-2 text-xs text-gray-500">{hasInk?'Signature captured.':'Sign above using a finger or stylus.'}</p>
  </section>;
}
