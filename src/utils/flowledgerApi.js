const API_URL = process.env.REACT_APP_SUPABASE_URL;
const API_KEY = process.env.REACT_APP_SUPABASE_ANON_KEY;
const BUCKET = 'flowledger-evidence';

const headers = (token, extra = {}) => ({
  apikey: API_KEY,
  Authorization: 'Bearer ' + (typeof token === 'string' ? token : token.accessToken),
  ...extra
});

async function authorizedFetch(url, token, options = {}) {
  const send = () => fetch(url, { ...options, headers: headers(token, options.headers || {}) });
  let response = await send();
  if (response.status === 401 && token && typeof token === 'object' && token.refreshToken) {
    const refreshed = await fetch(API_URL + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', headers: { apikey: API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: token.refreshToken })
    });
    const refreshedSession = await refreshed.json().catch(() => ({}));
    if (!refreshed.ok || !refreshedSession.access_token) { token.accessToken = null; throw new Error('Your session expired. Sign in again to continue.'); }
    token.accessToken = refreshedSession.access_token;
    token.refreshToken = refreshedSession.refresh_token || token.refreshToken;
    response = await send();
  }
  return response;
}

async function api(path, token, options = {}) {
  const response = await authorizedFetch(API_URL + path, token, options);
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(body?.message || body?.hint || body?.details || 'FlowLedger server request failed.');
    error.status = response.status;
    throw error;
  }
  return body;
}
function dataUrlBlob(dataUrl) {
  const [meta, encoded] = String(dataUrl).split(',');
  if (!meta || !encoded) throw new Error('Evidence image is invalid.');
  const mime = meta.match(/data:([^;]+)/)?.[1] || 'image/jpeg';
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function sha256(blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function storeEvidence(photo, { token, companyId, recordId, kind, user, batchId, dispatchId }) {
  if (!photo?.data) return photo;
  const blob = dataUrlBlob(photo.data);
  const digest = await sha256(blob);
  const safeId = crypto.randomUUID();
  const extension = blob.type === 'image/png' ? 'png' : 'jpg';
  const path = `${companyId}/${recordId}/${kind}-${safeId}.${extension}`;
  const metadataId = `PHO-${String(recordId).replace(/[^a-zA-Z0-9-]/g, '')}-${safeId}`;
  const upload = await authorizedFetch(API_URL + '/storage/v1/object/' + BUCKET + '/' + path, token, {
    method: 'POST',
    headers: headers(token, { 'Content-Type': blob.type }),
    body: blob
  });
  if (!upload.ok) {
    const error = await upload.json().catch(() => ({}));
    throw new Error(error.message || 'Evidence upload failed. The record was not saved.');
  }
  await api('/rest/v1/fl_photos', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({
      id: metadataId, company_id: companyId, batch_id: batchId || null, record_id: recordId, dispatch_id: dispatchId || null,
      kind, sha256: digest, bytes: blob.size, taken_at: photo.timestamp || new Date().toISOString(),
      taken_by: user.name, path
    })
  });
  return { id: photo.id, timestamp: photo.timestamp, path, sha256: digest, bytes: blob.size, signedUrl: await signedEvidenceUrl(path, token) };
}

function stripSignedUrls(value) {
  if (Array.isArray(value)) return value.map(stripSignedUrls);
  if (!value || typeof value !== 'object') return value;
  const clean = {};
  Object.entries(value).forEach(([key, item]) => { if (key !== 'signedUrl') clean[key] = stripSignedUrls(item); });
  return clean;
}

async function storePhotoSet(photos, context) {
  const result = {};
  for (const [kind, photo] of Object.entries(photos || {})) {
    result[kind] = Array.isArray(photo)
      ? await Promise.all(photo.map((item, index) => storeEvidence(item, { ...context, kind: `${kind}-${index}` })))
      : await storeEvidence(photo, { ...context, kind });
  }
  return result;
}

async function signedEvidenceUrl(path, token) {
  if (!path) return null;
  const encodedPath = String(path).split('/').map(encodeURIComponent).join('/');
  let result;
  try {
    result = await api(`/storage/v1/object/sign/${BUCKET}/${encodedPath}`, token, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 3600 })
    });
  } catch (error) { console.warn('Could not resolve stored evidence URL:', error.message); return null; }
  const signed = result?.signedURL || result?.signedUrl;
  if (!signed) return null;
  return signed.startsWith('http') ? signed : `${API_URL}/storage/v1${signed.startsWith('/') ? signed : `/${signed}`}`;
}

async function resolvePhotoSet(photos, token) {
  const resolved = {};
  for (const [key, value] of Object.entries(photos || {})) {
    if (Array.isArray(value)) {
      resolved[key] = await Promise.all(value.map(async photo => photo?.path ? { ...photo, signedUrl: await signedEvidenceUrl(photo.path, token) } : photo));
    } else {
      resolved[key] = value?.path ? { ...value, signedUrl: await signedEvidenceUrl(value.path, token) } : value;
    }
  }
  return resolved;
}

export async function reportClientError({ token, user, error, componentStack }) {
  if (!token || !user?.companyId) return;
  await api('/rest/v1/fl_app_errors', token, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({
      company_id: user.companyId, user_id: user.id, role: user.role,
      message: String(error?.message || error || 'Unknown UI error').slice(0, 2000),
      component_stack: String(componentStack || '').slice(0, 8000)
    })
  });
}

export async function revokeSession(token) {
  if (!token) return;
  await api('/auth/v1/logout', token, { method: 'POST' });
}

export async function loadCompanyData({ token, user }) {
  const tables = ['fl_batches','fl_dispatches','fl_receipts','fl_incidents'];
  const results = await Promise.all(tables.map(table =>
    api(`/rest/v1/${table}?select=*`, token)
  ));
  const [batches, dispatches, receipts, incidents] = results;
  const drivers = await api('/rest/v1/fl_profiles?select=id,name,role&role=eq.driver&order=name.asc', token);
  const appErrors = user?.role === 'manager' ? await api('/rest/v1/fl_app_errors?select=*&order=occurred_at.desc&limit=25', token) : [];
  const [resolvedBatches, resolvedDispatches, resolvedReceipts, resolvedIncidents] = await Promise.all([
    Promise.all(batches.map(async row => ({ ...row, intake_photos: await resolvePhotoSet(row.intake_photos, token) }))),
    Promise.all(dispatches.map(async row => ({ ...row, photos: await resolvePhotoSet(row.photos, token) }))),
    Promise.all(receipts.map(async row => ({ ...row, photos: await resolvePhotoSet(row.photos, token), signature_signed_url: await signedEvidenceUrl(row.signature_path, token) }))),
    Promise.all(incidents.map(async row => ({ ...row, photos: await resolvePhotoSet(row.photos, token) })))
  ]);
  const resolvedBatchMap = new Map(resolvedBatches.map(row => [row.id, row]));
  return {
    batches: resolvedBatches.map(row => ({
      id: row.id, productName: row.product, supplier: row.supplier, quantity: row.quantity,
      unitCost: Number(row.unit_cost || 0), remainingQuantity: Number(row.remaining_quantity ?? row.quantity), createdBy: row.created_by, createdAt: row.created_at,
      photos: row.intake_photos || {}, status: row.status, custody: row.custody
    })),
    dispatches: resolvedDispatches.map(row => {
      const batch = resolvedBatchMap.get(row.batch_id);
      return {
        id: row.id, batchId: row.batch_id, productName: row.product_name || batch?.product || 'Unknown product',
        quantity: row.quantity, status: row.status, custody: row.custody,
        preparedBy: row.prepared_by, preparedAt: row.prepared_at, approvedBy: row.approved_by,
        approvedAt: row.approved_at, transporter: row.transporter, driver: row.driver, driverId: row.driver_id,
        vehicle: row.vehicle, expectedDelivery: row.expected_at, departedAt: row.departed_at,
        departedBy: row.departed_by, receivedAt: row.received_at, receivedBy: row.received_by,
        receivedQty: row.received_qty, photos: row.photos || {}, signaturePath: row.signature_path
      };
    }),
    receipts: resolvedReceipts.map(row => ({
      id: row.id, batchId: row.batch_id, dispatchId: row.dispatch_id, quantityReceived: row.quantity_received,
      condition: row.condition, receivedBy: row.received_by, receivedAt: row.received_at,
      hasIncident: row.has_incident, signaturePath: row.signature_path, signatureSignedUrl: row.signature_signed_url, photos: row.photos || {}
    })),
    incidents: resolvedIncidents.map(row => ({
      id: row.id, dispatchId: row.dispatch_id, batchId: row.batch_id, type: row.type,
      quantityExpected: row.qty_expected, quantityReceived: row.qty_received,
      condition: row.condition, reason: row.reason, custodyAtIncident: row.custody_at_incident,
      reportedBy: row.reported_by, reportedAt: row.reported_at, photos: row.photos || {}
    })),
    drivers: drivers || [],
    appErrors: appErrors || [],
    notifications: [],
    analytics: { transporterScores: {} }
  };
}

export async function persistSignature(dataUrl, context) {
  const stored = await storeEvidence({ id: crypto.randomUUID(), timestamp: new Date().toISOString(), data: dataUrl }, { ...context, kind: 'receiver-signature' });
  return stored.path;
}

export async function prepareDispatchWorkflow({ dispatch, token, user }) {
  const photos = await storePhotoSet(dispatch.photos || {}, {
    token, companyId: user.companyId, recordId: dispatch.id, user, batchId: dispatch.batchId, dispatchId: dispatch.id
  });
  await api('/rest/v1/rpc/fl_prepare_dispatch', token, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_dispatch: {
      id: dispatch.id, batch_id: dispatch.batchId, product_name: dispatch.productName, quantity: dispatch.quantity,
      prepared_by: user.name, prepared_at: dispatch.preparedAt, photos: stripSignedUrls(photos)
    } })
  });
  return { ...dispatch, photos, custody: 'company' };
}

export async function persistReceiptWorkflow({ receipt, incident, token, user }) {
  const context = { token, companyId: user.companyId, user, batchId: receipt.batchId, dispatchId: receipt.dispatchId };
  const receiptPhotos = await storePhotoSet(receipt.photos || {}, { ...context, recordId: receipt.id });
  const signaturePath = await persistSignature(receipt.signatureData, { ...context, recordId: receipt.id });
  const signatureSignedUrl = await signedEvidenceUrl(signaturePath, token);
  let incidentPhotos = null;
  if (incident) incidentPhotos = await storePhotoSet(incident.photos || {}, { ...context, recordId: incident.id });
  const receiptPayload = {
    id: receipt.id, batch_id: receipt.batchId, dispatch_id: receipt.dispatchId,
    quantity_received: receipt.quantityReceived, condition: receipt.condition,
    received_by: receipt.receivedBy, received_at: receipt.receivedAt,
    has_incident: Boolean(receipt.hasIncident), signature_path: signaturePath,
    signed_at: receipt.receivedAt, photos: stripSignedUrls(receiptPhotos)
  };
  const incidentPayload = incident ? {
    id: incident.id, batch_id: incident.batchId, dispatch_id: incident.dispatchId,
    type: incident.type, qty_expected: incident.quantityExpected, qty_received: incident.quantityReceived,
    condition: incident.condition, reason: incident.reason || null,
    custody_at_incident: incident.custodyAtIncident || null,
    reported_by: incident.reportedBy, reported_at: incident.reportedAt, photos: stripSignedUrls(incidentPhotos)
  } : null;
  await api('/rest/v1/rpc/fl_complete_receipt', token, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_receipt: receiptPayload, p_incident: incidentPayload })
  });
  const savedReceipt = { ...receipt, photos: receiptPhotos, signaturePath, signatureSignedUrl };
  delete savedReceipt.signatureData;
  const savedIncident = incident ? { ...incident, photos: incidentPhotos } : null;
  return { receipt: savedReceipt, incident: savedIncident };
}

export async function persistCollection(key, records, { token, user, previousRecords = [] }) {
  const savedRecords = records.map(record => ({ ...record, photos: record.photos ? { ...record.photos } : record.photos }));
  const companyId = user.companyId;
  if (!companyId) throw new Error('Your account has no company assignment.');
  if (key === 'batches') {
    const rows = [];
    for (const item of savedRecords) {
      const photos = await storePhotoSet(item.photos, { token, companyId, recordId: item.id, user, batchId: item.id });
      item.photos = photos;
      rows.push({
        id: item.id, company_id: companyId, product: item.productName, supplier: item.supplier || 'Unknown',
        quantity: Number(item.quantity), remaining_quantity: Number(item.remainingQuantity ?? item.quantity), unit_cost: Number(item.unitCost || 0), created_by: user.name,
        created_at: item.createdAt || new Date().toISOString(), intake_photos: stripSignedUrls(photos),
        status: item.status || 'in_storage', custody: item.custody || 'company', updated_at: new Date().toISOString()
      });
    }
    if (rows.length) await api('/rest/v1/fl_batches?on_conflict=id', token, {
      method: 'POST', headers: { 'Content-Type':'application/json', Prefer:'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows)
    });
    return savedRecords;
  }
  if (key === 'dispatches') {
    const previous = new Map((previousRecords || []).map(item => [item.id, item]));
    for (const item of savedRecords) {
      const old = previous.get(item.id);
      const photos = old
        ? (item.photos || {})
        : await storePhotoSet(item.photos || {}, { token, companyId, recordId:item.id, user, batchId:item.batchId, dispatchId:item.id });
      const departurePhotos = item.departurePhoto && item.departurePhoto.data
        ? await storePhotoSet({ departure: item.departurePhoto }, { token, companyId, recordId:item.id, user, batchId:item.batchId, dispatchId:item.id })
        : {};
      item.photos = { ...photos, ...departurePhotos };
      if (departurePhotos.departure) item.departurePhoto = departurePhotos.departure;
      const row = {
        id:item.id, company_id:companyId, batch_id:item.batchId, quantity:Number(item.quantity),
        status:item.status, custody:item.custody || 'company', prepared_by:item.preparedBy || null,
        prepared_at:item.preparedAt || null, approved_by:item.approvedBy || null, approved_at:item.approvedAt || null,
        transporter:item.transporter || null, driver:item.driver || null, driver_id:item.driverId || null,
        vehicle:item.vehicle || null, expected_at:item.expectedDelivery || null, departed_at:item.departedAt || null,
        departed_by:item.departedBy || (item.departedAt ? user.name : null),
        photos:stripSignedUrls({ ...photos, ...departurePhotos }), updated_at:new Date().toISOString()
      };
      if (!old) {
        await api('/rest/v1/fl_dispatches', token, {
          method:'POST', headers:{'Content-Type':'application/json',Prefer:'return=minimal'}, body:JSON.stringify(row)
        });
      } else {
        const changed = Object.keys(item).some(k => JSON.stringify(item[k]) !== JSON.stringify(old[k]));
        if (!changed) continue;
        const patch = {};
        if (user.role === 'dispatcher' || user.role === 'manager') {
          ['status','custody','approved_by','approved_at','transporter','driver','driver_id','vehicle','expected_at','updated_at'].forEach(k => patch[k] = row[k]);
        } else if (user.role === 'driver') {
          ['status','custody','departed_at','departed_by','photos','updated_at'].forEach(k => patch[k] = row[k]);
        } else if (user.role === 'receiver') {
          ['status','custody','received_at','received_by','received_qty','updated_at'].forEach(k => patch[k] = row[k]);
        } else {
          throw new Error('Your role cannot change dispatch status.');
        }
        if (item.status === 'completed') {
          patch.received_at = item.receivedAt || new Date().toISOString();
          patch.received_by = item.receivedBy || user.name;
          patch.received_qty = item.receivedQty || item.quantityReceived || null;
        }
        await api(`/rest/v1/fl_dispatches?id=eq.${encodeURIComponent(item.id)}`, token, {
          method:'PATCH', headers:{'Content-Type':'application/json',Prefer:'return=minimal'}, body:JSON.stringify(patch)
        });
      }
    }
    return savedRecords;
  }
  if (key === 'receipts') {
    const rows = [];
    for (const item of savedRecords) {
      const photos = await storePhotoSet(item.photos || {}, { token, companyId, recordId:item.id, user, batchId:item.batchId, dispatchId:item.dispatchId });
      const signaturePath = item.signatureData ? await persistSignature(item.signatureData, { token, companyId, recordId:item.id, user, batchId:item.batchId }) : item.signaturePath || null;
      item.photos = photos;
      item.signaturePath = signaturePath;
      delete item.signatureData;
      rows.push({
        id:item.id, company_id:companyId, batch_id:item.batchId, dispatch_id:item.dispatchId,
        quantity_received:Number(item.quantityReceived), condition:item.condition, received_by:item.receivedBy,
        received_at:item.receivedAt, has_incident:Boolean(item.hasIncident), signature_path:signaturePath,
        signed_by:signaturePath ? user.id : null, signed_at:signaturePath ? item.receivedAt : null, photos:stripSignedUrls(photos)
      });
    }
    const previousIds = new Set((previousRecords || []).map(item => item.id));
    const inserts = rows.filter(row => !previousIds.has(row.id));
    if (inserts.length) await api('/rest/v1/fl_receipts', token, {
      method:'POST', headers:{'Content-Type':'application/json',Prefer:'return=minimal'}, body:JSON.stringify(inserts)
    });
    return savedRecords;
  }
  if (key === 'incidents') {
    const rows = [];
    for (const item of savedRecords) {
      const photos = await storePhotoSet(item.photos || {}, { token, companyId, recordId:item.id, user, batchId:item.batchId, dispatchId:item.dispatchId });
      item.photos = photos;
      rows.push({
        id:item.id, company_id:companyId, batch_id:item.batchId, dispatch_id:item.dispatchId,
        type:item.type, qty_expected:item.quantityExpected, qty_received:item.quantityReceived,
        condition:item.condition, reason:item.reason || null, custody_at_incident:item.custodyAtIncident || null,
        reported_by:item.reportedBy || user.name, reported_at:item.reportedAt || new Date().toISOString(),
        photos:stripSignedUrls(photos), updated_at:new Date().toISOString()
      });
    }
    const previousIds = new Set((previousRecords || []).map(item => item.id));
    const inserts = rows.filter(row => !previousIds.has(row.id));
    if (inserts.length) await api('/rest/v1/fl_incidents', token, {
      method:'POST', headers:{'Content-Type':'application/json',Prefer:'return=minimal'}, body:JSON.stringify(inserts)
    });
    return savedRecords;
  }
  if (key === 'analytics' || key === 'notifications') return;
  throw new Error(`Unsupported FlowLedger data collection: ${key}`);
}
