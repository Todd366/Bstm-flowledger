import React from 'react';

const EvidenceGallery = ({ title, photos = {}, signatureUrl }) => {
  const items = Object.entries(photos || {}).flatMap(([kind, value]) =>
    (Array.isArray(value) ? value : [value]).filter(item => item?.signedUrl).map((item, index) => ({ kind: Array.isArray(value) ? `${kind} ${index + 1}` : kind, ...item }))
  );
  return <section className="mt-3">
    <h4 className="mb-2 text-sm font-semibold text-gray-700">{title}</h4>
    {items.length === 0 && !signatureUrl ? <p className="text-xs text-gray-400">No stored evidence available.</p> : <div className="grid grid-cols-2 gap-2">
      {items.map(item => <a key={item.path} href={item.signedUrl} target="_blank" rel="noreferrer" className="overflow-hidden rounded-lg border bg-gray-50">
        <img src={item.signedUrl} alt={`${item.kind} evidence`} className="h-28 w-full object-cover" />
        <span className="block truncate px-2 py-1 text-xs font-medium capitalize">{item.kind}</span>
      </a>)}
      {signatureUrl && <a href={signatureUrl} target="_blank" rel="noreferrer" className="rounded-lg border bg-white p-2 text-xs font-semibold text-blue-700">Open receiver signature</a>}
    </div>}
  </section>;
};

export default EvidenceGallery;
