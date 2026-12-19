import React, { useEffect, useState, useCallback } from 'react';
import { AdminLayout } from '../../layouts/AdminLayout';
import { AlertBanner, Badge, Button, Card, Input, Spinner } from '../../components/ui';
import { apiFetch } from '../../lib/api';

export function AdminEmployeesPage() {
  const [employees, setEmployees] = useState<Array<{
    id: string;
    employeeCode: string;
    roleType: string;
    status: string;
    isActive: boolean;
    user: { name: string; phone: string };
  }>>([]);
  const [form, setForm] = useState({ name: '', phone: '', password: '', roleType: 'DRIVER', employeeCode: '' });
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<{ employees: typeof employees }>('/api/v1/admin/employees').then((r) => setEmployees(r.employees));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/admin/employees', { method: 'POST', body: JSON.stringify(form) });
    setForm({ name: '', phone: '', password: '', roleType: 'DRIVER', employeeCode: '' });
    setMsg('Employee added.');
    load();
  }

  async function toggleStatus(id: string, status: string) {
    await apiFetch(`/api/v1/admin/employees/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    load();
  }

  return (
    <AdminLayout>
      <div className="space-y-5">
        <h1 className="font-heading text-xl font-bold text-[#082B65]">Employee Management</h1>
        {msg && <AlertBanner tone="success" message={msg} />}

        <Card>
          <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Input label="Phone (+91...)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required />
            <Input label="Code (e.g. DRV-002)" value={form.employeeCode} onChange={(e) => setForm({ ...form, employeeCode: e.target.value })} required />
            <Input label="Password" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            <div className="space-y-1.5">
              <label className="block text-sm font-medium">Role</label>
              <select
                value={form.roleType}
                onChange={(e) => setForm({ ...form, roleType: e.target.value })}
                className="w-full rounded-xl border border-[#12223D]/15 px-3 py-2.5 text-sm"
              >
                <option value="DRIVER">Driver Bhaiya</option>
                <option value="WASHER">Washer Aunty</option>
              </select>
            </div>
            <div className="flex items-end">
              <Button type="submit" className="w-full">Add Employee</Button>
            </div>
          </form>
        </Card>

        <Card className="overflow-x-auto p-0">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#F7FAFE] border-b border-[#12223D]/10 text-xs text-[#6F809C]">
              <tr>
                <th className="p-3.5">Code</th>
                <th className="p-3.5">Name</th>
                <th className="p-3.5">Role</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#12223D]/8">
              {employees.map((e) => (
                <tr key={e.id}>
                  <td className="p-3.5 font-medium">{e.employeeCode}</td>
                  <td className="p-3.5">{e.user.name}<br /><span className="text-xs text-[#6F809C]">{e.user.phone}</span></td>
                  <td className="p-3.5">{e.roleType}</td>
                  <td className="p-3.5"><Badge tone={e.status === 'AVAILABLE' ? 'green' : 'amber'}>{e.status}</Badge></td>
                  <td className="p-3.5">
                    <select
                      value={e.status}
                      onChange={(ev) => toggleStatus(e.id, ev.target.value)}
                      className="rounded-lg border border-[#12223D]/15 px-2 py-1 text-xs"
                    >
                      {['AVAILABLE', 'BUSY', 'ON_BREAK', 'UNAVAILABLE', 'OFFLINE', 'EMERGENCY'].map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </AdminLayout>
  );
}

export function AdminPairsPage() {
  const [pairs, setPairs] = useState<Array<{
    id: string;
    name: string;
    status: string;
    currentLoad: number;
    maxDailyCapacity: number;
    driver: { user: { name: string } };
    washer: { user: { name: string } };
  }>>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; roleType: string; user: { name: string } }>>([]);
  const [name, setName] = useState('');
  const [driverId, setDriverId] = useState('');
  const [washerId, setWasherId] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([
      apiFetch<{ pairs: typeof pairs }>('/api/v1/admin/pairs'),
      apiFetch<{ employees: typeof employees }>('/api/v1/admin/employees'),
    ]).then(([p, e]) => {
      setPairs(p.pairs);
      setEmployees(e.employees);
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await apiFetch('/api/v1/admin/pairs', {
        method: 'POST',
        body: JSON.stringify({ name, driverId, washerId }),
      });
      setName('');
      load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to create pair');
    }
  }

  return (
    <AdminLayout>
      <div className="space-y-5">
        <h1 className="font-heading text-xl font-bold text-[#082B65]">Daily Driver-Washer Pairs</h1>
        {err && <AlertBanner tone="error" message={err} />}
        <Card>
          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input label="Pair Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Pair Beta" required />
            <div className="space-y-1.5">
              <label className="block text-sm font-medium">Driver Bhaiya</label>
              <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className="w-full rounded-xl border border-[#12223D]/15 px-3 py-2.5 text-sm" required>
                <option value="">Select Driver</option>
                {employees.filter((e) => e.roleType === 'DRIVER').map((d) => (
                  <option key={d.id} value={d.id}>{d.user.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm font-medium">Washer Aunty</label>
              <select value={washerId} onChange={(e) => setWasherId(e.target.value)} className="w-full rounded-xl border border-[#12223D]/15 px-3 py-2.5 text-sm" required>
                <option value="">Select Washer</option>
                {employees.filter((e) => e.roleType === 'WASHER').map((w) => (
                  <option key={w.id} value={w.id}>{w.user.name}</option>
                ))}
              </select>
            </div>
            <div className="flex items-end"><Button type="submit" className="w-full">Create Pair</Button></div>
          </form>
        </Card>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pairs.map((p) => (
            <Card key={p.id} className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="font-semibold text-[#082B65]">{p.name}</span>
                <Badge tone="mint">{p.status}</Badge>
              </div>
              <p>Driver: {p.driver.user.name}</p>
              <p>Washer: {p.washer.user.name}</p>
              <p className="text-xs text-[#6F809C]">Workload: {p.currentLoad} / {p.maxDailyCapacity}</p>
            </Card>
          ))}
        </div>
      </div>
    </AdminLayout>
  );
}

export function AdminMapPage() {
  const [data, setData] = useState<{
    mapsStatus: { configured: boolean; message: string };
    pairs: Array<{ id: string; name: string; currentLat: number | null; currentLng: number | null }>;
    activeOrders: Array<{ id: string; orderNumber: string; status: string; address: { areaName: string; lat: number | null; lng: number | null } }>;
  } | null>(null);

  useEffect(() => {
    apiFetch<typeof data>('/api/v1/admin/map-overview').then(setData);
  }, []);

  if (!data) return <AdminLayout><Spinner /></AdminLayout>;

  return (
    <AdminLayout>
      <div className="space-y-5">
        <h1 className="font-heading text-xl font-bold text-[#082B65]">Live Operations Map</h1>
        {!data.mapsStatus.configured && (
          <AlertBanner tone="warning" title="Maps Not Configured" message={data.mapsStatus.message} />
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="space-y-2">
            <h2 className="font-heading font-semibold text-base">Active Pair Coordinates</h2>
            {data.pairs.map((p) => (
              <div key={p.id} className="text-sm flex justify-between border-b border-[#12223D]/6 py-1.5">
                <span>{p.name}</span>
                <span className="text-xs text-[#6F809C]">{p.currentLat ?? '—'}, {p.currentLng ?? '—'}</span>
              </div>
            ))}
          </Card>
          <Card className="space-y-2">
            <h2 className="font-heading font-semibold text-base">Active Orders</h2>
            {data.activeOrders.map((o) => (
              <div key={o.id} className="text-sm flex justify-between border-b border-[#12223D]/6 py-1.5">
                <span>{o.orderNumber} ({o.address.areaName})</span>
                <Badge tone="mint">{o.status}</Badge>
              </div>
            ))}
          </Card>
        </div>
      </div>
    </AdminLayout>
  );
}

interface AdminGarment {
  id: string;
  name: string;
  ironPriceInr: number;
  washPriceInr: number;
  handWashPriceInr: number | null;
  isExcluded: boolean;
}

interface ResolvedPricingConfig {
  etaAbove30FeeInr: number | null;
  handWashEnabled: boolean;
  distanceSurchargePerKm: number | null;
  complaintWindowHours: number;
  refundWindowHours: number;
  lostClothesCompensationPolicy: string;
  bookingFeeTiers: Array<{ maxMinutes: number; feeInr: number }>;
  bookingFeeWaiveThreshold: number;
}

interface PriceDraft {
  iron: string;
  wash: string;
  handWash: string;
}

function toDraft(garment: AdminGarment): PriceDraft {
  return {
    iron: String(garment.ironPriceInr),
    wash: String(garment.washPriceInr),
    handWash: garment.handWashPriceInr === null ? '' : String(garment.handWashPriceInr),
  };
}

export function AdminPricingPage() {
  const [garments, setGarments] = useState<AdminGarment[]>([]);
  const [drafts, setDrafts] = useState<Record<string, PriceDraft>>({});
  const [config, setConfig] = useState<ResolvedPricingConfig | null>(null);
  const [policyWindow, setPolicyWindow] = useState<string | null>(null);
  const [unresolvedCount, setUnresolvedCount] = useState(0);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);

  const load = useCallback(() => {
    apiFetch<{
      garments: AdminGarment[];
      resolvedConfig: ResolvedPricingConfig;
      policyWindowReconciliation: string;
      unresolvedDecisions: unknown[];
    }>('/api/v1/admin/pricing').then((res) => {
      setGarments(res.garments);
      setDrafts(Object.fromEntries(res.garments.map((g) => [g.id, toDraft(g)])));
      setConfig(res.resolvedConfig);
      setPolicyWindow(res.policyWindowReconciliation);
      setUnresolvedCount(res.unresolvedDecisions.length);
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  function updateDraft(id: string, field: keyof PriceDraft, value: string) {
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  }

  async function toggleHandWash() {
    if (!config) return;
    setToggling(true);
    setMessage(null);
    try {
      await apiFetch('/api/v1/admin/pricing/config/handWashEnabled', {
        method: 'PUT',
        body: JSON.stringify({ value: !config.handWashEnabled, reason: 'Admin toggle hand wash' }),
      });
      setMessage({
        tone: 'success',
        text: `Hand wash ${config.handWashEnabled ? 'disabled' : 'enabled'}.`,
      });
      load();
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setToggling(false);
    }
  }

  async function saveGarment(garment: AdminGarment) {
    const draft = drafts[garment.id];
    if (!draft) return;

    const parsePrice = (raw: string, allowEmpty: boolean): number | null | undefined => {
      const trimmed = raw.trim();
      if (!trimmed) return allowEmpty ? null : undefined;
      const parsed = Number(trimmed);
      if (!Number.isInteger(parsed) || parsed < 0) return undefined;
      return parsed;
    };

    const iron = parsePrice(draft.iron, false);
    const wash = parsePrice(draft.wash, false);
    const handWash = parsePrice(draft.handWash, true);

    if (iron === undefined || wash === undefined || handWash === undefined) {
      setMessage({
        tone: 'error',
        text: `${garment.name}: prices must be whole rupees of 0 or more. Leave hand wash blank if unset.`,
      });
      return;
    }

    setSavingId(garment.id);
    setMessage(null);
    try {
      await apiFetch(`/api/v1/admin/pricing/garments/${garment.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ironPriceInr: iron,
          washPriceInr: wash,
          handWashPriceInr: handWash,
          reason: 'Admin pricing update from Pricing Config',
        }),
      });
      setMessage({ tone: 'success', text: `${garment.name} prices saved.` });
      load();
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSavingId(null);
    }
  }

  const missingHandWashPrices = garments.filter(
    (g) => !g.isExcluded && (g.handWashPriceInr === null || g.handWashPriceInr <= 0),
  ).length;
  const canEnableHandWash = missingHandWashPrices === 0;

  return (
    <AdminLayout>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-heading text-xl font-bold text-[#082B65]">Pricing Configuration</h1>
          <Button
            size="sm"
            variant={config?.handWashEnabled ? 'secondary' : 'outline'}
            onClick={toggleHandWash}
            loading={toggling}
            disabled={!config || (!config.handWashEnabled && !canEnableHandWash)}
            title={
              !config?.handWashEnabled && !canEnableHandWash
                ? 'Every active garment needs a positive hand-wash price first.'
                : undefined
            }
          >
            Hand Wash: {config?.handWashEnabled ? 'ENABLED' : 'DISABLED'}
          </Button>
        </div>

        {message && <AlertBanner tone={message.tone} message={message.text} />}

        {!config?.handWashEnabled && !canEnableHandWash && (
          <AlertBanner
            tone="warning"
            title="Hand wash cannot be enabled yet"
            message={`${missingHandWashPrices} active garment${missingHandWashPrices === 1 ? '' : 's'} still need a positive hand-wash price. Set the Hand Wash column and save each row.`}
          />
        )}

        <Card className="overflow-x-auto p-0">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#F7FAFE] border-b border-[#12223D]/10 text-xs text-[#6F809C]">
              <tr>
                <th className="p-3.5">Garment</th>
                <th className="p-3.5">Iron (₹)</th>
                <th className="p-3.5">Machine Wash (₹)</th>
                <th className="p-3.5">Hand Wash (₹)</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#12223D]/8">
              {garments.map((g) => {
                const draft = drafts[g.id] ?? toDraft(g);
                const disabled = g.isExcluded;
                return (
                  <tr key={g.id}>
                    <td className="p-3.5 font-medium">{g.name}</td>
                    <td className="p-3.5">
                      <input
                        aria-label={`${g.name} iron price`}
                        type="number"
                        min={0}
                        step={1}
                        value={draft.iron}
                        disabled={disabled}
                        onChange={(e) => updateDraft(g.id, 'iron', e.target.value)}
                        className="w-24 rounded-lg border border-[#12223D]/15 px-2 py-1.5 text-sm disabled:bg-stone-50 disabled:text-[#6F809C]"
                      />
                    </td>
                    <td className="p-3.5">
                      <input
                        aria-label={`${g.name} machine wash price`}
                        type="number"
                        min={0}
                        step={1}
                        value={draft.wash}
                        disabled={disabled}
                        onChange={(e) => updateDraft(g.id, 'wash', e.target.value)}
                        className="w-24 rounded-lg border border-[#12223D]/15 px-2 py-1.5 text-sm disabled:bg-stone-50 disabled:text-[#6F809C]"
                      />
                    </td>
                    <td className="p-3.5">
                      <input
                        aria-label={`${g.name} hand wash price`}
                        type="number"
                        min={0}
                        step={1}
                        placeholder="Unset"
                        value={draft.handWash}
                        disabled={disabled}
                        onChange={(e) => updateDraft(g.id, 'handWash', e.target.value)}
                        className="w-24 rounded-lg border border-[#12223D]/15 px-2 py-1.5 text-sm disabled:bg-stone-50 disabled:text-[#6F809C]"
                      />
                    </td>
                    <td className="p-3.5">
                      <Badge tone={g.isExcluded ? 'red' : 'mint'}>{g.isExcluded ? 'Excluded' : 'Active'}</Badge>
                    </td>
                    <td className="p-3.5 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => saveGarment(g)}
                        loading={savingId === g.id}
                        disabled={disabled}
                      >
                        Save
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        <Card className="space-y-3">
          <div>
            <h2 className="font-heading font-semibold text-base">Rules applied by the backend</h2>
            <p className="text-xs text-[#6F809C]">
              These values are read from the live configuration. Only garment prices and the hand-wash switch are
              editable on this page; anything marked pending needs an owner decision before it is enforced.
            </p>
          </div>

          {config ? (
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-[#6F809C]">Booking fee by ETA</dt>
                <dd className="text-[#12223D]">
                  {config.bookingFeeTiers.map((t) => `≤${t.maxMinutes} min ₹${t.feeInr}`).join(' · ')}
                  {' · '}&gt;30 min {config.etaAbove30FeeInr === null ? 'not configured (₹0)' : `₹${config.etaAbove30FeeInr}`}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6F809C]">Booking fee waiver</dt>
                <dd className="text-[#12223D]">Waived above {config.bookingFeeWaiveThreshold} garments</dd>
              </div>
              <div>
                <dt className="text-xs text-[#6F809C]">Hand wash</dt>
                <dd className="text-[#12223D]">
                  {config.handWashEnabled ? 'Enabled and bookable' : 'Disabled'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6F809C]">Distance surcharge</dt>
                <dd className="text-[#12223D]">
                  {config.distanceSurchargePerKm === null
                    ? 'Not configured — no distance surcharge is applied'
                    : `₹${config.distanceSurchargePerKm}/km`}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6F809C]">Complaint / refund windows</dt>
                <dd className="text-[#12223D]">
                  {config.complaintWindowHours}h complaint · {config.refundWindowHours}h refund ·{' '}
                  {policyWindow === 'PENDING_OWNER_APPROVAL' ? 'reconciliation pending owner approval' : policyWindow}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#6F809C]">Lost-clothes compensation</dt>
                <dd className="text-[#12223D]">
                  {config.lostClothesCompensationPolicy === 'ADMIN_REVIEW'
                    ? 'Admin review only — no automatic payout'
                    : config.lostClothesCompensationPolicy}
                </dd>
              </div>
            </dl>
          ) : (
            <Spinner label="Loading rules..." />
          )}

          <p className="text-xs text-[#6F809C]">
            {unresolvedCount} business rule{unresolvedCount === 1 ? '' : 's'} remain unapproved. They are listed in{' '}
            <span className="font-medium text-[#082B65]">DEPLOYMENT.md §4</span>, not guessed here.
          </p>
        </Card>
      </div>
    </AdminLayout>
  );
}

export function AdminGenericListPage({
  title,
  endpoint,
  dataKey,
}: {
  title: string;
  endpoint: string;
  dataKey: string;
}) {
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiFetch<Record<string, Array<Record<string, unknown>>>>(endpoint)
      .then((res) => setItems(res[dataKey] || []))
      .finally(() => setLoading(false));
  }, [endpoint, dataKey]);

  return (
    <AdminLayout>
      <div className="space-y-4">
        <h1 className="font-heading text-xl font-bold text-[#082B65]">{title}</h1>
        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <Card><p className="text-sm text-[#6F809C]">No records found.</p></Card>
        ) : (
          <div className="space-y-2.5">
            {items.map((item, idx) => (
              <Card key={String(item.id || idx)} className="text-xs font-mono overflow-x-auto">
                <pre className="whitespace-pre-wrap">{JSON.stringify(item, null, 2)}</pre>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
