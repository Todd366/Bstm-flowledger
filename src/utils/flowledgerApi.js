const SUPABASE_URL = process.env.REACT_APP_SUPABASE_URL;
const SUPABASE_KEY = process.env.REACT_APP_SUPABASE_ANON_KEY;
const BUCKET = 'flowledger-evidence';

async function refreshFlowLedgerSession(session) {
  if (!session.refreshToken || (session.expiresAt && session.expiresAt > Date.now() + 60000)) return session;
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,{
    method:'POST',
    headers:{apikey:SUPABASE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({refresh_token:session.refreshToken})
  });
  const result = await response.json().catch(()=>null);
  if (!response.ok || !result?.access_token) throw new Error('Your session expired. Sign in again to continue.');
  session.accessToken=result.access_token;
  session.refreshToken=result.refresh_token || session.refreshToken;
  session.expiresAt=Date.now()+Number(result.expires_in || 3600)*1000;
  return session;
}

const headers = token => ({
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json'
});

async function request(path, token, options = {}) {
  const response = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers: { ...headers(token), ...(options.headers || {}) }
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || body?.hint || body?.details || `Server request failed (${response.status})`);
  return body;
}

const fromBatch = b => ({
  id: b.id, company_id: b.company_id, product: b.productName || b.product,
  supplier: b.supplier || 'Unknown', quantity: Number(b.quantity),
  unit_cost: Number(b.unitCost ?? b.unit_cost ?? 0), created_by: b.createdBy || b.created_by,
  created_at: b.createdAt || b.created_at || new Date().toISOString(),
  status: b.status || 'in_storage', custody: b.custody || 'company',
  intake_photos: b.photos || b.intake_photos || []
});
const toBatch = b => ({
  id:b.id,productName:b.product,supplier:b.supplier,quantity:b.quantity,
  unitCost:Number(b.unit_cost || 0),createdBy:b.created_by,createdAt:b.created_at,
  status:b.status,custody:b.custody,photos:b.intake_photos || {}
});
const fromDispatch = d => ({
  id:d.id,company_id:d.company_id,batch_id:d.batchId || d.batch_id,
  quantity:Number(d.quantity),status:d.status,custody:d.custody || 'company',
  prepared_by:d.preparedBy || d.prepared_by,prepared_at:d.preparedAt || d.prepared_at,
  approved_by:d.approvedBy || d.approved_by,approved_at:d.approvedAt || d.approved_at,
  transporter:d.transporter || null,driver:d.driver || null,driver_id:d.driverUserId || d.driver_id || null,vehicle:d.vehicle || null,
  expected_at:d.expectedDelivery || d.expected_at || null,
  departed_at:d.departedAt || d.departed_at || null,departed_by:d.departedBy || d.departed_by || null,
  received_at:d.receivedAt || d.received_at || null,received_by:d.receivedBy || d.received_by || null,
  received_qty:d.quantityReceived || d.received_qty || null,reject_reason:d.rejectReason || null,
  photos:d.photos || {}
});
const toDispatch = d => ({
  id:d.id,batchId:d.batch_id,quantity:d.quantity,status:d.status,custody:d.custody,
  preparedBy:d.prepared_by,preparedAt:d.prepared_at,approvedBy:d.approved_by,
  approvedAt:d.approved_at,transporter:d.transporter,driver:d.driver,driverUserId:d.driver_id,vehicle:d.vehicle,
  expectedDelivery:d.expected_at,departedAt:d.departed_at,departedBy:d.departed_by,
  receivedAt:d.received_at,receivedBy:d.received_by,quantityReceived:d.received_qty,
  rejectReason:d.reject_reason,photos:d.photos || {}
});
const fromIncident = i => ({
  id:i.id,company_id:i.company_id,batch_id:i.batchId || i.batch_id,
  dispatch_id:i.dispatchId || i.dispatch_id,type:i.type,
  qty_expected:i.quantityExpected ?? i.qty_expected,qty_received:i.quantityReceived ?? i.qty_received,
  condition:i.condition || null,damaged_qty:i.damagedQty || null,reason:i.reason || null,
  custody_at_incident:i.custodyAtIncident || i.custody_at_incident || null,
  reported_by:i.reportedBy || i.reported_by,reported_at:i.reportedAt || i.reported_at,
  photos:i.photos || {},est_loss:i.estimatedLoss || null
});
const toIncident = i => ({
  id:i.id,dispatchId:i.dispatch_id,batchId:i.batch_id,type:i.type,
  quantityExpected:i.qty_expected,quantityReceived:i.qty_received,condition:i.condition,
  damagedQty:i.damaged_qty,reason:i.reason,custodyAtIncident:i.custody_at_incident,
  reportedBy:i.reported_by,reportedAt:i.reported_at,photos:i.photos || {}
});
const fromReceipt = r => ({
  id:r.id,company_id:r.company_id,batch_id:r.batchId || r.batch_id,
  dispatch_id:r.dispatchId || r.dispatch_id,quantity_received:Number(r.quantityReceived ?? r.quantity_received),
  condition:r.condition,received_by:r.receivedBy || r.received_by,
  received_at:r.receivedAt || r.received_at,has_incident:!!r.hasIncident,
  signature_path:r.signaturePath || null,signed_by:r.signedBy || null,signed_at:r.signedAt || null,
  photos:r.photos || {}
});
const toReceipt = r => ({
  id:r.id,dispatchId:r.dispatch_id,batchId:r.batch_id,quantityReceived:r.quantity_received,
  condition:r.condition,receivedBy:r.received_by,receivedAt:r.received_at,
  hasIncident:r.has_incident,signaturePath:r.signature_path,photos:r.photos || {}
});

export async function loadFlowLedger(session) {
  await refreshFlowLedgerSession(session);
  const token=session.accessToken;
  const [batches,dispatches,incidents,receipts,profiles] = await Promise.all([
    request('/rest/v1/fl_batches?select=*&order=created_at.desc',token),
    request('/rest/v1/fl_dispatches?select=*&order=prepared_at.desc',token),
    request('/rest/v1/fl_incidents?select=*&order=reported_at.desc',token),
    request('/rest/v1/fl_receipts?select=*&order=received_at.desc',token),
    request('/rest/v1/fl_profiles?select=id,name,role&order=name.asc',token)
  ]);
  return {
    batches:batches.map(toBatch),dispatches:dispatches.map(toDispatch),
    incidents:incidents.map(toIncident),receipts:receipts.map(toReceipt),
    profiles,notifications:[],analytics:{transporterScores:{}}
  };
}

async function persistRows(table, rows, token, conflictMode = 'merge-duplicates') {
  if (!rows.length) return;
  await request(`/rest/v1/${table}?on_conflict=id`,token,{
    method:'POST',headers:{Prefer:`resolution=${conflictMode},return=minimal`},
    body:JSON.stringify(rows)
  });
}

async function uploadPhotoSet(photoSet, session, recordId) {
  if (!photoSet || typeof photoSet !== 'object') return {};
  const result = {};
  for (const [kind, photo] of Object.entries(photoSet)) {
    if (photo?.data?.startsWith('data:image/')) result[kind] = await uploadEvidence(photo,session,recordId,kind);
    else result[kind] = photo;
  }
  return result;
}

export async function persistFlowLedgerCollection(key, value, session) {
  await refreshFlowLedgerSession(session);
  const company_id = session.companyId;
  const scoped = (value || []).map(row => ({...row,company_id}));
  if (key === 'batches') {
    const rows = [];
    for (const row of scoped) rows.push(fromBatch({...row,photos:await uploadPhotoSet(row.photos,session,row.id)}));
    return persistRows('fl_batches',rows,session.accessToken);
  }
  if (key === 'dispatches') {
    const rows = [];
    for (const row of scoped) rows.push(fromDispatch({...row,photos:await uploadPhotoSet(row.photos,session,row.id)}));
    return persistRows('fl_dispatches',rows,session.accessToken);
  }
  if (key === 'incidents') {
    const dispatches = await request('/rest/v1/fl_dispatches?select=id,batch_id',session.accessToken);
    const batchByDispatch = Object.fromEntries(dispatches.map(d=>[d.id,d.batch_id]));
    const rows = [];
    for (const i of scoped) rows.push(fromIncident({...i,batchId:i.batchId || batchByDispatch[i.dispatchId],photos:await uploadPhotoSet(i.photos,session,i.id)}));
    return persistRows('fl_incidents',rows,session.accessToken,'ignore-duplicates');
  }
  if (key === 'receipts') {
    const dispatches = await request('/rest/v1/fl_dispatches?select=id,batch_id',session.accessToken);
    const batchByDispatch = Object.fromEntries(dispatches.map(d=>[d.id,d.batch_id]));
    const rows = [];
    for (const r of scoped) {
      const photos = await uploadPhotoSet(r.photos,session,r.id);
      const signature = r.signature?.data ? await uploadEvidence(r.signature,session,r.id,'receiver-signature') : null;
      rows.push(fromReceipt({...r,batchId:r.batchId || batchByDispatch[r.dispatchId],photos,signaturePath:signature?.path,signedBy:session.userId,signedAt:signature ? new Date().toISOString() : null}));
    }
    return persistRows('fl_receipts',rows,session.accessToken,'ignore-duplicates');
  }
}

export async function uploadEvidence(photo, session, recordId, kind) {
  if (!photo?.data?.startsWith('data:image/')) throw new Error('Evidence photo is missing or invalid.');
  const [meta, encoded] = photo.data.split(',');
  const mime = /data:(.*?);/.exec(meta)?.[1] || 'image/jpeg';
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  const sha256 = Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');
  const evidenceId = photo.id || Date.now();
  const extension = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const path = `${session.companyId}/${recordId}/${kind}-${evidenceId}.${extension}`;
  const response = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`,{
    method:'POST',headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${session.accessToken}`,'Content-Type':mime,'x-upsert':'true'},body:bytes
  });
  if (!response.ok) throw new Error('Evidence upload failed. The record was not marked as saved.');
  await request('/rest/v1/fl_photos?on_conflict=id',session.accessToken,{
    method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},
    body:JSON.stringify({id:`PHO-${recordId}-${kind}-${evidenceId}`,company_id:session.companyId,batch_id:null,kind,sha256,bytes:bytes.length,taken_at:photo.timestamp || new Date().toISOString(),taken_by:session.userId,path})
  });
  return {path,sha256,bytes:bytes.length};
}
