import React from 'react';
import { MapPin, Truck } from 'lucide-react';

const LiveMap = ({ dispatches = [] }) => {
  const inTransit = dispatches.filter(dispatch => dispatch.status === 'in_transit');

  return (
    <section className="rounded-xl border border-blue-100 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-bold"><MapPin className="h-5 w-5 text-blue-600" /> Dispatch status</h3>
          <p className="text-xs text-gray-500">Operational status only — live GPS tracking is not connected.</p>
        </div>
        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">{inTransit.length} in transit</span>
      </div>
      {inTransit.length === 0 ? (
        <div className="py-10 text-center">
          <Truck className="mx-auto mb-3 h-12 w-12 text-gray-300" />
          <p className="font-medium text-gray-700">No deliveries in transit</p>
        </div>
      ) : (
        <div className="space-y-3">
          {inTransit.map(dispatch => (
            <article key={dispatch.id} className="rounded-lg border p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{dispatch.productName}</p>
                  <p className="mt-1 text-sm text-gray-600">{dispatch.driver || 'Driver not recorded'} · {dispatch.vehicle || 'Vehicle not recorded'}</p>
                  <p className="mt-1 text-xs text-gray-500">Dispatch {dispatch.id}</p>
                </div>
                <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">In transit</span>
              </div>
              <p className="mt-3 text-sm text-gray-600">Expected delivery: {dispatch.expectedDelivery ? new Date(dispatch.expectedDelivery).toLocaleString() : 'Not recorded'}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};

export default LiveMap;
