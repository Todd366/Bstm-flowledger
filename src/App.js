import React, { useEffect, useState } from 'react';
import { isAllowedFlowLedgerRole } from './utils/flowledgerValidation';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { loadCompanyData, persistCollection, persistReceiptWorkflow, prepareDispatchWorkflow, revokeSession, reportClientError } from './utils/flowledgerApi';
import { Package, LogOut, Download } from 'lucide-react';
import LiveMap from './components/LiveMap';
import TrustBadge from './components/TrustBadge';
import NotificationBell from './components/NotificationBell';
import EvidenceGallery from './components/EvidenceGallery';
import ErrorBoundary from './components/ErrorBoundary';
import AnalyticsDashboard from './components/AnalyticsDashboard';
import StorekeeperView from './components/StorekeeperView';
import DispatcherView from './components/DispatcherView';
import DriverView from './components/DriverView';
import ReceiverView from './components/ReceiverView';

// ─── Storage Hook ───────────────────────────────────────────────────────────

const calculateTransporterScores = (dispatches, incidents) => {
  const scores = {};
  dispatches.forEach(dispatch => {
    if (!dispatch.transporter) return;
    if (!scores[dispatch.transporter]) scores[dispatch.transporter] = { total: 0, incidents: 0 };
    scores[dispatch.transporter].total += 1;
  });
  incidents.forEach(incident => {
    const dispatch = dispatches.find(item => item.id === incident.dispatchId);
    if (dispatch?.transporter && scores[dispatch.transporter]) scores[dispatch.transporter].incidents += 1;
  });
  Object.values(scores).forEach(score => {
    score.trustScore = score.total ? Math.round(((score.total - score.incidents) / score.total) * 100) : 100;
  });
  return scores;
};

const useStorage = () => {
  const [data, setData] = useState({
    batches: [], dispatches: [], receipts: [], incidents: [], drivers: [], appErrors: [], notifications: [],
    analytics: { transporterScores: {} }
  });
  const [storageError, setStorageError] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [saving, setSaving] = useState(false);
  const [session, setSession] = useState(null);
  const [sessionUser, setSessionUser] = useState(null);

  const load = async (token, signedInUser) => {
    setLoadingData(true);
    setStorageError('');
    try {
      const loaded = await loadCompanyData({ token, user: signedInUser });
      setData({ ...loaded, notifications: [], analytics: { transporterScores: calculateTransporterScores(loaded.dispatches, loaded.incidents) } });
      setSession(token);
      setSessionUser(signedInUser);
    } catch (error) {
      setStorageError(error.message || 'Could not load company records.');
      try { await reportClientError({ token, user: signedInUser, error, componentStack: 'Initial company data load' }); } catch (reportFailure) { console.error('Could not report load failure:', reportFailure.message); }
      throw error;
    } finally {
      setLoadingData(false);
    }
  };

  const save = async (key, valueOrUpdater) => {
    const value = typeof valueOrUpdater === 'function' ? valueOrUpdater(data[key]) : valueOrUpdater;
    setSaving(true);
    setStorageError('');
    try {
      if (key !== 'notifications' && key !== 'analytics') {
        if (!session) throw new Error('Your server session has expired. Sign in again.');
        const savedValue = await persistCollection(key, value, { token: session, user: sessionUser, previousRecords: data[key] || [] });
        setData(prev => ({ ...prev, [key]: savedValue || value }));
      } else {
        setData(prev => ({ ...prev, [key]: value }));
      }
      return true;
    } catch (error) {
      setStorageError(error.message || 'Save failed. Your changes were not confirmed.');
      await reportError(error, 'Saving collection: ' + key);
      throw error;
    } finally {
      setSaving(false);
    }
  };

  const clearSession = () => { setSession(null); setSessionUser(null); };

  const reportError = async (error, componentStack) => {
    try { await reportClientError({ token: session, user: sessionUser, error, componentStack }); }
    catch (reportFailure) { console.error('FlowLedger error report could not be saved:', reportFailure.message); }
  };

  const prepareDispatch = async dispatch => {
    if (!session) throw new Error('Your server session has expired. Sign in again.');
    setSaving(true); setStorageError('');
    try {
      const saved = await prepareDispatchWorkflow({ dispatch, token: session, user: sessionUser });
      setData(prev => ({ ...prev, dispatches: [...prev.dispatches, saved], batches: prev.batches.map(batch => batch.id === dispatch.batchId ? { ...batch, remainingQuantity: Math.max(0, Number(batch.remainingQuantity ?? batch.quantity) - dispatch.quantity), status: Number(batch.remainingQuantity ?? batch.quantity) - dispatch.quantity > 0 ? 'in_storage' : 'dispatch_prepared' } : batch) }));
      return saved;
    } catch (error) { setStorageError(error.message || 'Dispatch preparation failed.'); await reportError(error, 'Preparing dispatch'); throw error; }
    finally { setSaving(false); }
  };

  const completeReceipt = async ({ receipt, incident }) => {
    if (!session) throw new Error('Your server session has expired. Sign in again.');
    setSaving(true); setStorageError('');
    try {
      const saved = await persistReceiptWorkflow({ receipt, incident, token: session, user: sessionUser });
      setData(prev => ({
        ...prev,
        receipts: [...prev.receipts, saved.receipt],
        incidents: saved.incident ? [...prev.incidents, saved.incident] : prev.incidents,
        dispatches: prev.dispatches.map(d => d.id === receipt.dispatchId ? { ...d, status:'completed', custody:'receiver', receivedAt:receipt.receivedAt, receivedBy:receipt.receivedBy, receivedQty:receipt.quantityReceived } : d)
      }));
      return saved;
    } catch (error) { setStorageError(error.message || 'Receipt completion failed.'); await reportError(error, 'Completing receipt'); throw error; }
    finally { setSaving(false); }
  };

  const addNotification = (type, message, severity = 'info') => {
    const n = { id: Date.now(), type, message, severity, timestamp: new Date().toISOString(), read: false };
    setData(prev => ({ ...prev, notifications: [n, ...(prev.notifications || [])].slice(0, 50) }));
  };

  const updateAnalytics = (dispatchesOverride) => {
    const dispatches = dispatchesOverride || data.dispatches;
    const scores = calculateTransporterScores(dispatches, data.incidents);
    setData(prev => ({ ...prev, analytics: { ...prev.analytics, transporterScores: scores } }));
  };

  return { data, save, addNotification, updateAnalytics, load, clearSession, completeReceipt, prepareDispatch, reportError, storageError, loadingData, saving };
};

// ─── Manager View ────────────────────────────────────────────────────────────

const ManagerView = ({ data }) => {
  const exportTimeline = (batch, dispatches, receipts, incidents) => {
    const pdf = new jsPDF();
    pdf.setFontSize(18); pdf.text('FlowLedger Custody Timeline', 14, 18);
    pdf.setFontSize(10); pdf.text(`Batch: ${batch.id} | Product: ${batch.productName}`, 14, 27);
    pdf.text(`Quantity: ${batch.quantity} | Supplier: ${batch.supplier || 'Unknown'}`, 14, 33);
    const rows = [];
    rows.push(['Batch created', batch.createdAt || '', batch.createdBy || '', `${batch.quantity} units`]);
    dispatches.forEach(d => {
      rows.push(['Dispatch prepared', d.preparedAt || '', d.preparedBy || '', `${d.quantity} units`]);
      if (d.approvedAt) rows.push(['Dispatch approved', d.approvedAt, d.approvedBy || '', `${d.driver || ''} / ${d.vehicle || ''}`]);
      if (d.departedAt) rows.push(['Departed', d.departedAt, d.departedBy || d.driver || '', d.status]);
      receipts.filter(r => r.dispatchId === d.id).forEach(r => rows.push(['Received', r.receivedAt, r.receivedBy, `${r.quantityReceived} units • ${r.condition} • signed: ${r.signaturePath ? 'yes' : 'no'}`]));
      incidents.filter(i => i.dispatchId === d.id).forEach(i => rows.push(['Incident: ' + i.type, i.reportedAt, i.reportedBy, `${i.quantityExpected} expected / ${i.quantityReceived} received • ${i.reason || ''}`]));
    });
    autoTable(pdf, { startY: 40, head: [['Event','Date','Actor','Details']], body: rows, styles: { fontSize: 8 } });
    pdf.save(`FlowLedger-${batch.id}-timeline.pdf`);
  };
  const exportBackup = () => {
    const removeTemporaryUrls = value => {
      if (Array.isArray(value)) return value.map(removeTemporaryUrls);
      if (!value || typeof value !== 'object') return value;
      return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'signedUrl').map(([key, item]) => [key, removeTemporaryUrls(item)]));
    };
    const payload = { app: 'FlowLedger-Ω', version: 1, exportedAt: new Date().toISOString(), data: removeTemporaryUrls({ batches: data.batches, dispatches: data.dispatches, receipts: data.receipts, incidents: data.incidents }) };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `flowledger-backup-${new Date().toISOString().slice(0,10)}.json`;
    anchor.click(); URL.revokeObjectURL(url);
  };
  const [tab, setTab] = useState('analytics');
  const [selBatch, setSelBatch] = useState(null);
  const unread = (data.notifications || []).filter(n => !n.read).length;

  if (selBatch) {
    const batch = data.batches.find(b => b.id === selBatch);
    if (!batch) return <div className="rounded-lg border bg-white p-4"><p className="text-sm text-gray-700">This batch is no longer available in the loaded company records.</p><button onClick={() => setSelBatch(null)} className="mt-3 text-blue-700 font-semibold">Back to dashboard</button></div>;
    const dispatches = data.dispatches.filter(d => d.batchId === batch.id);
    const receipts   = data.receipts.filter(r => dispatches.some(d => d.id === r.dispatchId));
    const incidents  = data.incidents.filter(i => dispatches.some(d => d.id === i.dispatchId));

    return (
      <div className="space-y-4">
        <button onClick={() => setSelBatch(null)} className="text-blue-600 font-semibold">← Back</button>
        <h2 className="text-xl font-bold">{batch.productName}</h2>
        <div className="bg-gray-50 p-3 rounded-lg text-sm">
          <p>Batch: {batch.id}</p>
          <p>Qty: {batch.quantity} • P {(batch.quantity * batch.unitCost).toFixed(2)}</p>
          <EvidenceGallery title="Intake evidence" photos={batch.photos} />
        </div>
        <div className="space-y-3">
          <div className="border-l-4 border-blue-500 pl-4 py-2">
            <p className="font-semibold">Created</p>
            <p className="text-sm text-gray-600">{new Date(batch.createdAt).toLocaleString()} — {batch.createdBy}</p>
          </div>
          {dispatches.map(d => (
            <div key={d.id} className="space-y-2">
              <div className="border-l-4 border-yellow-500 pl-4 py-2">
                <p className="font-semibold">Dispatch Prepared</p>
                <p className="text-sm">{new Date(d.preparedAt).toLocaleString()} — {d.preparedBy}</p>
              </div>
              {d.approvedAt && (
                <div className="border-l-4 border-green-500 pl-4 py-2">
                  <p className="font-semibold">Approved</p>
                  <p className="text-sm">Transporter: {d.transporter} • Driver: {d.driver}</p>
                </div>
              )}
              {d.departedAt && (
                <div className="border-l-4 border-purple-500 pl-4 py-2">
                  <p className="font-semibold">Departed</p>
                  <p className="text-sm">{new Date(d.departedAt).toLocaleString()}</p>
                </div>
              )}
              <EvidenceGallery title="Dispatch evidence" photos={d.photos} />
              {receipts.filter(r => r.dispatchId === d.id).map(r => (
                <div key={r.id} className={`border-l-4 ${r.hasIncident ? 'border-red-500 bg-red-50' : 'border-green-500'} pl-4 py-2`}>
                  <p className="font-semibold">Received {r.hasIncident ? '⚠️' : '✅'}</p>
                  <p className="text-sm">Qty: {r.quantityReceived} • {r.condition} • {r.receivedBy}</p>
                  <EvidenceGallery title="Receipt evidence" photos={r.photos} signatureUrl={r.signatureSignedUrl} />
                </div>
              ))}
              {incidents.filter(i => i.dispatchId === d.id).map(inc => (
                <div key={inc.id} className="border-l-4 border-red-500 pl-4 py-2 bg-red-50">
                  <p className="font-semibold text-red-800">🚨 Incident: {inc.type}</p>
                  <p className="text-sm">Expected: {inc.quantityExpected} → Received: {inc.quantityReceived} • {inc.reason}</p>
                  <EvidenceGallery title="Incident evidence" photos={inc.photos} />
                </div>
              ))}
            </div>
          ))}
        </div>
        <button
          onClick={() => exportTimeline(batch, dispatches, receipts, incidents)}
          className="w-full bg-blue-600 text-white p-3 rounded-lg flex items-center justify-center gap-2"
        >
          <Download className="w-5 h-5" />
          Export PDF Timeline
        </button>
      </div>
    );
  }

  const loss = data.incidents.reduce((s, i) => {
    const d = data.dispatches.find(x => x.id === i.dispatchId);
    const b = data.batches.find(x => x.id === d?.batchId);
    return s + (Math.max(0, i.quantityExpected - i.quantityReceived) * (b?.unitCost || 0));
  }, 0);

  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-bold">Manager Dashboard</h2>

      <div className="flex gap-1 border-b overflow-x-auto">
        {[['analytics','Analytics'], ['map','Dispatch status'], ['notif', `Alerts${unread > 0 ? ` (${unread})` : ''}`], ['data','Data & help']].map(([k, l]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm font-semibold whitespace-nowrap ${tab === k ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-600'}`}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === 'analytics' && (
        <div className="space-y-4">
          <AnalyticsDashboard data={data} />
          {loss > 0 && (
            <div className="bg-red-100 border-2 border-red-400 p-4 rounded-lg">
              <p className="font-bold text-red-800">🚨 Documented Loss</p>
              <p className="text-3xl font-bold text-red-600">P {loss.toFixed(2)}</p>
            </div>
          )}
          <div>
            <h3 className="font-bold mb-2">Product Timelines</h3>
            {data.batches.length === 0 ? (
              <p className="text-gray-400 text-center py-4">No batches yet</p>
            ) : (
              data.batches.slice(-5).reverse().map(b => (
                <div
                  key={b.id}
                  onClick={() => setSelBatch(b.id)}
                  className="border p-3 rounded-lg mb-2 cursor-pointer hover:bg-gray-50 hover:border-blue-300 transition-all"
                >
                  <div className="flex justify-between items-center">
                    <div>
                      <p className="font-semibold">{b.productName}</p>
                      <p className="text-xs text-gray-500">{b.id} • {b.status}</p>
                    </div>
                    <span className="text-xs text-blue-600 font-semibold">View →</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'map' && <LiveMap dispatches={data.dispatches} />}

      {tab === 'data' && <section className="space-y-3 rounded-xl border bg-white p-4">
        <h3 className="font-bold">Company data</h3>
        <p className="text-sm text-gray-600">Download a copy of the records currently loaded from the company database. This export is not a substitute for a verified database backup and restore.</p>
        <button onClick={exportBackup} className="w-full rounded-lg bg-blue-700 p-3 font-semibold text-white">Download data backup (JSON)</button>
        <h3 className="pt-2 font-bold">Help</h3>
        <p className="text-sm text-gray-600">For help, contact your company manager. Include the affected batch or dispatch ID, the time, and the error shown. Do not send passwords or authentication tokens.</p>
        <h3 className="pt-2 font-bold">Recent application errors</h3>
        {(data.appErrors || []).length === 0 ? <p className="text-sm text-gray-500">No recorded application errors.</p> : data.appErrors.map(error => <article key={error.id} className="rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="text-xs text-gray-500">{new Date(error.occurred_at).toLocaleString()} · {error.role}</p><p className="mt-1 text-sm font-semibold">{error.message}</p><p className="mt-1 text-xs text-gray-500">{error.id}</p></article>)}
        <h3 className="pt-2 font-bold">Privacy and terms</h3>
        <p className="text-sm text-gray-600">FlowLedger stores custody records, photographs and receiver signatures in private, company-scoped storage. Access is controlled by assigned company roles. Use the system only for authorized work and submit accurate records. This notice is a working draft and has not been legally reviewed; obtain legal approval before external onboarding.</p>
      </section>}

      {tab === 'notif' && (
        <div className="space-y-3">
          <h3 className="font-bold">Notifications</h3>
          {(data.notifications || []).length === 0 ? (
            <p className="text-gray-500 text-center py-8">No notifications</p>
          ) : (
            (data.notifications || []).slice(0, 10).map(n => (
              <div
                key={n.id}
                className={`border rounded-lg p-3 ${
                  n.severity === 'critical' ? 'bg-red-50 border-red-200' :
                  n.severity === 'success'  ? 'bg-green-50 border-green-200' :
                  'bg-blue-50 border-blue-200'
                }`}
              >
                <p className="font-semibold text-sm capitalize">{n.type}</p>
                <p className="text-sm mt-1">{n.message}</p>
                <p className="text-xs text-gray-500 mt-1">{new Date(n.timestamp).toLocaleString()}</p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

// ─── Main App ────────────────────────────────────────────────────────────────

const App = () => {
  const { data, save, addNotification, updateAnalytics, load, clearSession, completeReceipt, prepareDispatch, reportError, storageError, loadingData, saving } = useStorage();
  const [user, setUser] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [authError, setAuthError] = useState('');
  const [authMode, setAuthMode] = useState('login');
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [pendingRegistration, setPendingRegistration] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [recoveryAccessToken, setRecoveryAccessToken] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const token = params.get('access_token');
    if (params.get('type') === 'recovery' && token) {
      setRecoveryAccessToken(token);
      setAuthMode('reset-password');
      setAuthError('Choose a new password for your account.');
    }
  }, []);

  const finishSignIn = async session => {
    const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
    const supabaseKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
    const profileResponse = await fetch(
      `${supabaseUrl}/rest/v1/fl_profiles?select=id,company_id,name,role&id=eq.${encodeURIComponent(session.user.id)}&limit=1`,
      { headers: { apikey: supabaseKey, Authorization: `Bearer ${session.access_token}` } }
    );
    const profiles = await profileResponse.json();
    if (!profileResponse.ok) throw new Error('Could not load your FlowLedger role.');
    const profile = profiles[0];
    const authSession = { accessToken: session.access_token, refreshToken: session.refresh_token };
    if (!profile) {
      setPendingRegistration({ session: authSession, userId: session.user.id });
      setAuthMode('register-company');
      setAuthError('');
      return;
    }
    if (!profile.company_id || !isAllowedFlowLedgerRole(profile.role)) {
      throw new Error('Your account has no active FlowLedger company role. Ask your company manager to provision your profile.');
    }
    const signedInUser = { id: profile.id, name: profile.name, role: String(profile.role).toLowerCase(), companyId: profile.company_id };
    await load(authSession, signedInUser);
    setAccessToken(authSession);
    setUser(signedInUser);
    setPassword('');
    setPendingRegistration(null);
  };

  const login = async () => {
    const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
    const supabaseKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey) { setAuthError('Authentication is not configured for this deployment.'); return; }
    if (!email.trim() || !password) { setAuthError('Enter your email and password.'); return; }
    setAuthBusy(true); setAuthError('');
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method:'POST', headers:{ apikey:supabaseKey, 'Content-Type':'application/json' },
        body:JSON.stringify({ email:email.trim().toLowerCase(), password })
      });
      const session = await response.json();
      if (!response.ok || !session.access_token || !session.user?.id) {
        const message = session.msg || session.message || session.error_description || '';
        throw new Error(/invalid login credentials/i.test(message) ? 'Email or password is incorrect. If you have not registered yet, choose Create account.' : (message || 'Sign-in failed.'));
      }
      await finishSignIn(session);
    } catch(error) { setAuthError(error.message || 'Sign-in failed.'); }
    finally { setAuthBusy(false); }
  };

  const createAccount = async () => {
    const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
    const supabaseKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey) { setAuthError('Authentication is not configured for this deployment.'); return; }
    if (!email.trim() || password.length < 8) { setAuthError('Enter an email and a password of at least 8 characters.'); return; }
    setAuthBusy(true); setAuthError('');
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/signup`, {
        method:'POST', headers:{ apikey:supabaseKey, 'Content-Type':'application/json' },
        body:JSON.stringify({ email:email.trim().toLowerCase(), password, data:{ full_name:fullName.trim() } })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.msg || result.message || result.error_description || 'Account creation failed.');
      if (!result.access_token || !result.user?.id) {
        setAuthError('Account created. Check your email to confirm the address, then sign in to finish company setup.');
        setAuthMode('login'); setPassword('');
        return;
      }
      await finishSignIn(result);
    } catch(error) { setAuthError(error.message || 'Account creation failed.'); }
    finally { setAuthBusy(false); }
  };

  const registerCompany = async () => {
    if (!pendingRegistration?.session) { setAuthError('Your registration session expired. Sign in again.'); return; }
    if (fullName.trim().length < 2 || companyName.trim().length < 2) { setAuthError('Enter your full name and company name.'); return; }
    setAuthBusy(true); setAuthError('');
    try {
      const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
      const supabaseKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
      const response = await fetch(`${supabaseUrl}/rest/v1/rpc/fl_register_company`, {
        method:'POST',
        headers:{ apikey:supabaseKey, Authorization:`Bearer ${pendingRegistration.session.accessToken}`, 'Content-Type':'application/json' },
        body:JSON.stringify({ p_company_name:companyName.trim(), p_full_name:fullName.trim() })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.details || 'Company registration failed.');
      await finishSignIn({ access_token:pendingRegistration.session.accessToken, refresh_token:pendingRegistration.session.refreshToken, user:{id:pendingRegistration.userId} });
    } catch(error) { setAuthError(error.message || 'Company registration failed.'); }
    finally { setAuthBusy(false); }
  };

  const resetPassword = async () => {
    const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
    const supabaseKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
    if (!email.trim()) { setAuthError('Enter your email address first.'); return; }
    setAuthBusy(true); setAuthError('');
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/recover`, {
        method:'POST', headers:{ apikey:supabaseKey, 'Content-Type':'application/json' },
        body:JSON.stringify({ email:email.trim().toLowerCase() })
      });
      if (!response.ok) { const result=await response.json().catch(()=>({})); throw new Error(result.message || 'Password reset request failed.'); }
      setAuthError('If an account exists for this email, a password-reset message has been sent.');
    } catch(error) { setAuthError(error.message); }
    finally { setAuthBusy(false); }
  };

  const updatePassword = async () => {
    const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
    const supabaseKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
    if (!recoveryAccessToken) { setAuthError('The password-reset link is missing or expired. Request a new link.'); return; }
    if (newPassword.length < 8) { setAuthError('Use a password of at least 8 characters.'); return; }
    setAuthBusy(true); setAuthError('');
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
        method:'PUT',
        headers:{ apikey:supabaseKey, Authorization:`Bearer ${recoveryAccessToken}`, 'Content-Type':'application/json' },
        body:JSON.stringify({ password:newPassword })
      });
      const result = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(result.message || result.msg || 'Password update failed. Request a new reset link if this one has expired.');
      window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
      setRecoveryAccessToken('');
      setNewPassword('');
      setAuthMode('login');
      setAuthError('Password updated. Sign in with your new password.');
    } catch(error) { setAuthError(error.message || 'Password update failed.'); }
    finally { setAuthBusy(false); }
  };

  const logout = async () => {
    try { if (accessToken?.accessToken) await revokeSession(accessToken); }
    catch (error) { console.warn('Session revocation failed:', error.message); }
    setAccessToken(null);
    clearSession();
    setUser(null);
    setEmail('');
    setPassword('');
    setAuthError('');
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-900 via-blue-800 to-purple-900 flex items-center justify-center p-4">
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <div className="bg-white bg-opacity-10 w-24 h-24 rounded-3xl flex items-center justify-center mx-auto mb-4 shadow-2xl">
              <Package className="w-14 h-14 text-white" />
            </div>
            <h1 className="text-4xl font-bold text-white tracking-tight">FlowLedger</h1>
            <p className="text-blue-200 text-sm mt-1">Enterprise Custody Intelligence</p>
          </div>
          {authMode === 'reset-password' ? (
            <form className="bg-white rounded-3xl p-8 shadow-2xl" onSubmit={event=>{event.preventDefault();updatePassword();}}>
              <h2 className="text-xl font-bold text-gray-900 mb-2">Set a new password</h2>
              <p className="text-sm text-gray-600 mb-4">Use at least 8 characters. After updating, sign in with the new password.</p>
              <label className="block text-sm font-medium text-gray-700" htmlFor="flowledger-new-password">New password</label>
              <input id="flowledger-new-password" type="password" autoComplete="new-password" minLength="8" required className="w-full p-4 border-2 border-gray-200 rounded-xl my-3" value={newPassword} onChange={event=>setNewPassword(event.target.value)} />
              {authError && <p role="alert" className="text-sm text-blue-800 bg-blue-50 rounded-lg p-3 mb-4">{authError}</p>}
              <button type="submit" disabled={authBusy} className="w-full bg-blue-700 text-white p-4 rounded-xl font-bold disabled:opacity-60">{authBusy?'Updating…':'Update password'}</button>
            </form>
          ) : authMode === 'register-company' ? (
            <form className="bg-white rounded-3xl p-8 shadow-2xl space-y-3" onSubmit={event => { event.preventDefault(); registerCompany(); }}>
              <h2 className="text-xl font-bold text-gray-900">Set up your company</h2>
              <p className="text-sm text-gray-600">Your account is authenticated. Create the company workspace; your account becomes its first manager.</p>
              <label className="block text-sm font-medium text-gray-700" htmlFor="flowledger-full-name">Full name</label>
              <input id="flowledger-full-name" required minLength="2" autoComplete="name" className="w-full p-3 border-2 border-gray-200 rounded-xl" value={fullName} onChange={event=>setFullName(event.target.value)} />
              <label className="block text-sm font-medium text-gray-700" htmlFor="flowledger-company">Company name</label>
              <input id="flowledger-company" required minLength="2" className="w-full p-3 border-2 border-gray-200 rounded-xl" value={companyName} onChange={event=>setCompanyName(event.target.value)} />
              {authError && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg p-3">{authError}</p>}
              <button disabled={authBusy} className="w-full bg-blue-700 text-white p-4 rounded-xl font-bold disabled:opacity-60">{authBusy?'Creating company…':'Create company workspace'}</button>
            </form>
          ) : (
            <form className="bg-white rounded-3xl p-8 shadow-2xl" onSubmit={event => { event.preventDefault(); authMode === 'signup' ? createAccount() : login(); }}>
              <p className="text-gray-600 text-sm text-center mb-4 font-semibold">{authMode === 'signup' ? 'Create your FlowLedger account' : 'Sign in with your FlowLedger account'}</p>
              {authMode === 'signup' && <>
                <label className="block text-sm font-medium text-gray-700" htmlFor="flowledger-full-name">Full name</label>
                <input id="flowledger-full-name" type="text" autoComplete="name" required minLength="2" className="w-full p-4 border-2 border-gray-200 rounded-xl mb-3" value={fullName} onChange={event=>setFullName(event.target.value)} />
              </>}
              <label className="block text-sm font-medium text-gray-700" htmlFor="flowledger-email">Email</label>
              <input id="flowledger-email" type="email" autoComplete="username" required className="w-full p-4 border-2 border-gray-200 rounded-xl mb-3 focus:border-blue-500 focus:outline-none" value={email} onChange={event=>setEmail(event.target.value)} />
              <label className="block text-sm font-medium text-gray-700" htmlFor="flowledger-password">Password</label>
              <input id="flowledger-password" type="password" autoComplete={authMode === 'signup'?'new-password':'current-password'} minLength={authMode === 'signup'?8:undefined} required className="w-full p-4 border-2 border-gray-200 rounded-xl mb-4 focus:border-blue-500 focus:outline-none" value={password} onChange={event=>setPassword(event.target.value)} />
              {authError && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg p-3 mb-4">{authError}</p>}
              <button type="submit" disabled={authBusy} className="w-full bg-gradient-to-r from-blue-600 to-purple-600 text-white p-4 rounded-xl font-bold text-lg shadow-lg disabled:opacity-60">{authBusy ? 'Please wait…' : authMode === 'signup' ? 'Create account' : 'Sign in'}</button>
              <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm">
                {authMode === 'login' ? <>
                  <button type="button" className="text-blue-700 font-semibold" onClick={()=>{setAuthMode('signup');setAuthError('');}}>Create account</button>
                  <button type="button" className="text-gray-600 underline" onClick={resetPassword} disabled={authBusy}>Forgot password?</button>
                </> : <button type="button" className="text-blue-700 font-semibold" onClick={()=>{setAuthMode('login');setAuthError('');}}>Already have an account? Sign in</button>}
              </div>
            </form>
          )}
          <p className="text-blue-300 text-xs text-center mt-4">Powered by BSTM Systems • Botswana</p>
          <p className="mx-auto mt-3 max-w-sm text-center text-xs text-blue-200">Privacy: company records, evidence photos and signatures are stored in private company-scoped storage. Terms and privacy notice are drafts pending legal review. Sign in only with an account authorized by your company.</p>
        </div>
      </div>
    );
  }

  const roleColors = {
    storekeeper: 'from-blue-600 to-blue-700',
    dispatcher:  'from-purple-600 to-purple-700',
    driver:      'from-green-600 to-green-700',
    receiver:    'from-orange-500 to-orange-600',
    manager:     'from-yellow-500 to-orange-500'
  };

  const sharedProps = { data, save, user, addNotification, completeReceipt, onPrepareDispatch: prepareDispatch };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className={`bg-gradient-to-r ${roleColors[user.role] || 'from-blue-600 to-purple-600'} text-white p-4 shadow-lg`}>
        <div className="max-w-2xl mx-auto flex justify-between items-center">
          <div>
            <h1 className="text-xl font-bold">FlowLedger-Ω</h1>
            <p className="text-xs opacity-80">{user.name} • {user.role}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-white bg-opacity-20 px-3 py-1 rounded-full">
              <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
              <span className="text-xs font-semibold">Signed in</span>
            </div>
            <NotificationBell
              count={(data.notifications || []).filter(n => !n.read).length}
              onClick={() => setShowNotifications(open => !open)}
            />
            <button
              onClick={logout}
              className="p-2 bg-white bg-opacity-20 rounded-lg hover:bg-opacity-30 transition-all"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-4 pb-24">
        {showNotifications && <section className="mb-4 rounded-xl border bg-white p-4 shadow-sm" aria-label="Session alerts">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-bold">Session alerts</h2><button onClick={() => setShowNotifications(false)} className="text-sm font-semibold text-blue-700">Close</button></div>
          {(data.notifications || []).length === 0 ? <p className="text-sm text-gray-500">No alerts in this session.</p> : (data.notifications || []).map(n => <article key={n.id} className="border-b py-2 last:border-0"><p className="text-sm font-semibold">{n.type}</p><p className="text-sm text-gray-700">{n.message}</p><p className="text-xs text-gray-500">{new Date(n.timestamp).toLocaleString()}</p></article>)}
        </section>}
        {loadingData && <p className="mb-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">Loading company records…</p>}
        {saving && <p role="status" className="mb-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">Saving to secure company storage…</p>}
        {storageError && <div role="alert" className="mb-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800"><strong>Save/load error:</strong> {storageError}</div>}
        <ErrorBoundary onError={reportError}>
        {user.role === 'storekeeper' && <StorekeeperView {...sharedProps} />}
        {user.role === 'dispatcher'  && <DispatcherView  {...sharedProps} drivers={data.drivers || []} updateAnalytics={updateAnalytics} />}
        {user.role === 'driver'      && <DriverView      {...sharedProps} />}
        {user.role === 'receiver'    && <ReceiverView    {...sharedProps} />}
        {user.role === 'manager'     && <ManagerView     data={data} />}
        </ErrorBoundary>
      </main>

      <footer className="fixed bottom-0 left-0 right-0 bg-white border-t shadow-lg">
        <div className="max-w-2xl mx-auto px-4 py-3 flex justify-between items-center text-xs text-gray-500">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
            <span>Server-synced records</span>
          </div>
          <div className="flex gap-3">
            <span>📦 {data.batches.length}</span>
            <span>🚛 {data.dispatches.filter(d => d.status === 'in_transit').length}</span>
            <span>🚨 {data.incidents.length}</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;
