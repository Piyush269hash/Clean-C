import React, { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AdminLayout } from '../../layouts/AdminLayout';
import { AlertBanner, Badge, Button, Card, Input, Spinner } from '../../components/ui';
import { apiFetch } from '../../lib/api';

interface AdminOrderRow {
  id: string;
  orderNumber: string;
  serviceType: string;
  status: string;
  finalAmountInr: number;
  createdAt: string;
  customer: { user: { name: string; phone: string } };
  address: { areaName: string; pincode: string };
  pair?: { name: string } | null;
}

export function AdminOrdersPage() {
  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    const qs = statusFilter ? `?status=${statusFilter}` : '';
    apiFetch<{ orders: AdminOrderRow[] }>(`/api/v1/admin/orders${qs}`)
      .then((res) => setOrders(res.orders))
      .finally(() => setLoading(false));
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <AdminLayout>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-heading text-xl font-bold text-[#082B65]">All Orders</h1>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-[#12223D]/15 px-3 py-2 text-sm bg-white"
          >
            <option value="">All Statuses</option>
            <option value="AWAITING_ASSIGNMENT">Awaiting Assignment</option>
            <option value="ASSIGNED">Assigned</option>
            <option value="EN_ROUTE">En Route</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>

        {loading ? (
          <Spinner />
        ) : (
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#F7FAFE] border-b border-[#12223D]/10 text-xs text-[#6F809C]">
                <tr>
                  <th className="p-3.5">Order</th>
                  <th className="p-3.5">Customer</th>
                  <th className="p-3.5">Service</th>
                  <th className="p-3.5">Area</th>
                  <th className="p-3.5">Pair</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Amount</th>
                  <th className="p-3.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#12223D]/8">
                {orders.map((o) => (
                  <tr key={o.id} className="hover:bg-[#F7FAFE]">
                    <td className="p-3.5 font-medium">{o.orderNumber}</td>
                    <td className="p-3.5">{o.customer.user.name}<br /><span className="text-xs text-[#6F809C]">{o.customer.user.phone}</span></td>
                    <td className="p-3.5 text-xs">{o.serviceType}</td>
                    <td className="p-3.5 text-xs">{o.address.areaName} ({o.address.pincode})</td>
                    <td className="p-3.5 text-xs">{o.pair?.name || 'Unassigned'}</td>
                    <td className="p-3.5"><Badge tone="mint">{o.status}</Badge></td>
                    <td className="p-3.5 font-semibold">₹{o.finalAmountInr}</td>
                    <td className="p-3.5">
                      <Link to={`/admin/orders/${o.id}`} className="text-[#082B65] font-medium hover:underline">
                        Manage
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </AdminLayout>
  );
}

export function AdminOrderDetailPage() {
  const { id } = useParams();
  const [order, setOrder] = useState<{
    id: string;
    orderNumber: string;
    status: string;
    serviceType: string;
    finalAmountInr: number;
    pairId: string | null;
    customer: { user: { name: string; phone: string } };
    address: { line1: string; areaName: string; pincode: string };
    items: Array<{ id: string; garmentNameSnapshot: string; quantity: number; verifiedQuantity: number | null; lineTotalInr: number }>;
    statusHistory: Array<{ id: string; fromStatus: string | null; toStatus: string; reason: string | null; createdAt: string }>;
  } | null>(null);
  const [pairs, setPairs] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [selectedPairId, setSelectedPairId] = useState('');
  const [overrideStatus, setOverrideStatus] = useState('ASSIGNED');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    Promise.all([
      apiFetch<{ order: typeof order }>(`/api/v1/admin/orders/${id}`),
      apiFetch<{ pairs: typeof pairs }>('/api/v1/admin/pairs'),
    ]).then(([oRes, pRes]) => {
      setOrder(oRes.order);
      setPairs(pRes.pairs);
      if (pRes.pairs[0]) setSelectedPairId(oRes.order?.pairId || pRes.pairs[0].id);
    });
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/v1/admin/orders/${id}/assign`, {
        method: 'POST',
        body: JSON.stringify({ pairId: selectedPairId, reason: reason || 'Admin assignment' }),
      });
      setMsg('Pair assigned successfully.');
      load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Assignment failed');
    }
  }

  async function handleStatusOverride(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/v1/admin/orders/${id}/status-override`, {
        method: 'POST',
        body: JSON.stringify({ toStatus: overrideStatus, reason: reason || 'Admin override' }),
      });
      setMsg('Status updated with audit log.');
      load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Override failed');
    }
  }

  if (!order) return <AdminLayout><Spinner /></AdminLayout>;

  return (
    <AdminLayout>
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-heading text-xl font-bold text-[#082B65]">{order.orderNumber}</h1>
            <p className="text-sm text-[#6F809C]">
              {order.customer.user.name} ({order.customer.user.phone}) • {order.address.line1}, {order.address.areaName}
            </p>
          </div>
          <Badge tone="green">{order.status}</Badge>
        </div>

        {msg && <AlertBanner tone="success" message={msg} />}
        {err && <AlertBanner tone="error" message={err} />}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card>
            <form onSubmit={handleAssign} className="space-y-3">
              <h2 className="font-heading font-semibold text-base">Assign / Reassign Pair</h2>
              <select
                value={selectedPairId}
                onChange={(e) => setSelectedPairId(e.target.value)}
                className="w-full rounded-xl border border-[#12223D]/15 px-3 py-2 text-sm"
              >
                {pairs.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.status})</option>
                ))}
              </select>
              <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Assignment reason" />
              <Button type="submit" size="sm">Assign Pair</Button>
            </form>
          </Card>

          <Card>
            <form onSubmit={handleStatusOverride} className="space-y-3">
              <h2 className="font-heading font-semibold text-base">Admin Status Override</h2>
              <select
                value={overrideStatus}
                onChange={(e) => setOverrideStatus(e.target.value)}
                className="w-full rounded-xl border border-[#12223D]/15 px-3 py-2 text-sm"
              >
                <option value="ASSIGNED">ASSIGNED</option>
                <option value="IN_PROGRESS">IN_PROGRESS</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="INCOMPLETE">INCOMPLETE</option>
                <option value="CANCELLED">CANCELLED</option>
                <option value="REFUND_PENDING">REFUND_PENDING</option>
              </select>
              <Input label="Audit Reason (Required)" value={reason} onChange={(e) => setReason(e.target.value)} required />
              <Button type="submit" size="sm" variant="outline">Apply Override</Button>
            </form>
          </Card>
        </div>

        <Card className="space-y-2">
          <h2 className="font-heading font-semibold text-base">Status History</h2>
          <div className="space-y-1.5 text-xs">
            {order.statusHistory.map((h) => (
              <div key={h.id} className="flex justify-between border-b border-[#12223D]/6 py-1.5">
                <span>{h.fromStatus || 'NEW'} → <strong>{h.toStatus}</strong> ({h.reason || '—'})</span>
                <span className="text-[#6F809C]">{new Date(h.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </AdminLayout>
  );
}
