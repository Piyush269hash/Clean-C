import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  IndianRupee,
  Layers,
  MapPin,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import { AdminLayout } from '../../layouts/AdminLayout';
import { AlertBanner, Badge, Button, Card, ProgressBar, Spinner } from '../../components/ui';
import { apiFetch } from '../../lib/api';

interface Summary {
  totalOrdersToday: number;
  requestedOrders: number;
  assignedOrders: number;
  ongoingOrders: number;
  completedOrders: number;
  incompleteOrders: number;
  cancelledOrders: number;
  instantIronOrders: number;
  todaysRevenueInr: number;
  pendingRefunds: number;
  activePairs: number;
  availableEmployees: number;
  awaitingAssignment: number;
  delayedOrders: number;
  openComplaints: number;
  openIssues: number;
  mapsStatus: { configured: boolean; message: string };
  serviceMix: Array<{ serviceType: string; count: number; revenueInr: number }>;
  areaBreakdown: Array<{ areaName: string; count: number; revenueInr: number }>;
  last7DaysTrend: Array<{ date: string; orders: number; revenueInr: number }>;
  pairUtilization: Array<{
    id: string;
    name: string;
    status: string;
    currentLoad: number;
    maxDailyCapacity: number;
    driverName: string;
    washerName: string;
  }>;
  actionQueues: {
    awaitingAssignment: Array<{
      id: string;
      orderNumber: string;
      serviceType: string;
      customer: { user: { name: string } };
      address: { areaName: string };
    }>;
    openComplaints: Array<{
      id: string;
      category: string;
      description: string;
      order: { orderNumber: string };
    }>;
    openIssues: Array<{
      id: string;
      type: string;
      description: string;
      employee: { user: { name: string; role: string } };
      order?: { orderNumber: string } | null;
    }>;
  };
}

export function AdminDashboardPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ summary: Summary }>('/api/v1/admin/dashboard')
      .then((res) => setSummary(res.summary))
      .finally(() => setLoading(false));
  }, []);

  if (loading || !summary) {
    return (
      <AdminLayout>
        <Spinner label="Loading operational insights..." />
      </AdminLayout>
    );
  }

  const maxTrendOrders = Math.max(1, ...summary.last7DaysTrend.map((d) => d.orders));
  const totalServiceOrders = Math.max(
    1,
    summary.serviceMix.reduce((s, m) => s + m.count, 0),
  );
  const completionRate =
    summary.totalOrdersToday > 0
      ? Math.round((summary.completedOrders / summary.totalOrdersToday) * 100)
      : 0;

  const kpis = [
    { label: 'Total Orders Today', value: summary.totalOrdersToday, tone: 'text-[#082B65]' },
    { label: "Today's Revenue", value: `₹${summary.todaysRevenueInr}`, tone: 'text-[#082B65]' },
    { label: 'Completion Rate', value: `${completionRate}%`, tone: 'text-[#0878E8]' },
    { label: 'Instant Iron Today', value: summary.instantIronOrders, tone: 'text-[#082B65]' },
    { label: 'Awaiting Assignment', value: summary.awaitingAssignment, tone: summary.awaitingAssignment > 0 ? 'text-amber-600' : 'text-[#082B65]' },
    { label: 'Assigned', value: summary.assignedOrders, tone: 'text-[#082B65]' },
    { label: 'Ongoing', value: summary.ongoingOrders, tone: 'text-[#0878E8]' },
    { label: 'Completed', value: summary.completedOrders, tone: 'text-[#082B65]' },
    { label: 'Incomplete', value: summary.incompleteOrders, tone: summary.incompleteOrders > 0 ? 'text-red-600' : 'text-[#12223D]' },
    { label: 'Cancelled', value: summary.cancelledOrders, tone: 'text-[#6F809C]' },
    { label: 'Active Pairs', value: summary.activePairs, tone: 'text-[#082B65]' },
    { label: 'Available Staff', value: summary.availableEmployees, tone: 'text-[#0878E8]' },
    { label: 'Pending Refunds', value: summary.pendingRefunds, tone: summary.pendingRefunds > 0 ? 'text-amber-600' : 'text-[#12223D]' },
    { label: 'Delayed (>30m)', value: summary.delayedOrders, tone: summary.delayedOrders > 0 ? 'text-red-600' : 'text-[#12223D]' },
  ];

  const hasAlerts =
    summary.awaitingAssignment > 0 ||
    summary.openComplaints > 0 ||
    summary.openIssues > 0 ||
    summary.pendingRefunds > 0;

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-heading text-2xl font-bold text-[#082B65]">
              Operations Intelligence &amp; Control
            </h1>
            <p className="text-sm text-[#6F809C]">
              Live Jaipur order flow, pair capacity, service mix, and problem queues
            </p>
          </div>
          <div className="flex gap-2.5">
            <Link to="/admin/pairs">
              <Button variant="outline" size="sm">
                <Users className="h-4 w-4" /> Manage Pairs
              </Button>
            </Link>
            <Link to="/admin/orders">
              <Button size="sm">
                All Orders <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>

        {/* Actionable Attention Strip */}
        {hasAlerts && (
          <Card className="bg-amber-50/70 border-amber-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                Attention Required Today
              </div>
              <div className="flex flex-wrap gap-2">
                {summary.awaitingAssignment > 0 && (
                  <Link to="/admin/orders">
                    <Badge tone="amber">{summary.awaitingAssignment} Awaiting Assignment</Badge>
                  </Link>
                )}
                {summary.openIssues > 0 && (
                  <Link to="/admin/complaints">
                    <Badge tone="red">{summary.openIssues} Employee Issues / Emergencies</Badge>
                  </Link>
                )}
                {summary.openComplaints > 0 && (
                  <Link to="/admin/complaints">
                    <Badge tone="amber">{summary.openComplaints} Open Complaints</Badge>
                  </Link>
                )}
                {summary.pendingRefunds > 0 && (
                  <Link to="/admin/payments">
                    <Badge tone="amber">{summary.pendingRefunds} Pending Refunds</Badge>
                  </Link>
                )}
              </div>
            </div>
          </Card>
        )}

        {!summary.mapsStatus.configured && (
          <AlertBanner tone="warning" title="Google Maps Not Configured" message={summary.mapsStatus.message} />
        )}

        {/* 14 KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-3">
          {kpis.map((m) => (
            <Card key={m.label} className="p-3.5 hover:border-[#0878E8] transition-colors">
              <p className="text-[11px] font-medium text-[#6F809C] leading-tight">{m.label}</p>
              <p className={`font-heading text-xl font-bold mt-1 ${m.tone}`}>{m.value}</p>
            </Card>
          ))}
        </div>

        {/* Infographics Row 1: 7-Day Trend + Order Funnel + Service Mix */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* 7-Day Bar Chart */}
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-heading font-bold text-base text-[#082B65] flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[#0878E8]" /> 7-Day Order Trend
              </h2>
              <span className="text-xs text-[#6F809C]">Last 7 days</span>
            </div>
            <div className="h-40 flex items-end gap-2 pt-4">
              {summary.last7DaysTrend.map((d) => {
                const heightPct = Math.max(8, Math.round((d.orders / maxTrendOrders) * 100));
                return (
                  <div key={d.date} className="flex-1 flex flex-col items-center gap-1.5 group">
                    <span className="text-[10px] font-semibold text-[#082B65] opacity-80 group-hover:opacity-100">
                      {d.orders}
                    </span>
                    <div className="w-full bg-[#EAF4FF] rounded-t-lg h-28 flex items-end overflow-hidden">
                      <div
                        className="w-full bg-[#0878E8] group-hover:bg-[#082B65] transition-all rounded-t-lg"
                        style={{ height: `${heightPct}%` }}
                        title={`${d.date}: ${d.orders} orders (₹${d.revenueInr})`}
                      />
                    </div>
                    <span className="text-[10px] text-[#6F809C]">{d.date.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Service Mix Breakdown */}
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-heading font-bold text-base text-[#082B65] flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#0878E8]" /> Service Mix Today
              </h2>
              <Badge tone="mint">{summary.totalOrdersToday} total</Badge>
            </div>
            <div className="space-y-3">
              {summary.serviceMix.map((s) => (
                <div key={s.serviceType} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-[#12223D]">
                      {s.serviceType.replaceAll('_', ' ')}
                    </span>
                    <span className="text-[#6F809C]">
                      <strong className="text-[#082B65]">{s.count}</strong> orders • ₹{s.revenueInr}
                    </span>
                  </div>
                  <ProgressBar
                    value={s.count}
                    max={totalServiceOrders}
                    color={s.serviceType === 'INSTANT_IRON' ? 'bg-[#082B65]' : 'bg-[#0878E8]'}
                  />
                </div>
              ))}
            </div>
          </Card>

          {/* Pair Capacity Utilization */}
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-heading font-bold text-base text-[#082B65] flex items-center gap-2">
                <Zap className="h-4 w-4 text-[#0878E8]" /> Pair Workload &amp; Capacity
              </h2>
              <Link to="/admin/pairs" className="text-xs font-semibold text-[#0878E8] hover:underline">
                View All
              </Link>
            </div>
            {summary.pairUtilization.length === 0 ? (
              <p className="text-sm text-[#6F809C]">No active pairs for today.</p>
            ) : (
              <div className="space-y-3">
                {summary.pairUtilization.map((p) => (
                  <div key={p.id} className="p-2.5 rounded-xl bg-[#F7FAFE] border border-[#12223D]/8 space-y-1.5">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-[#082B65]">{p.name}</span>
                      <Badge tone={p.status === 'AVAILABLE' ? 'mint' : 'amber'}>{p.status}</Badge>
                    </div>
                    <p className="text-[11px] text-[#6F809C]">
                      {p.driverName} + {p.washerName}
                    </p>
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <ProgressBar value={p.currentLoad} max={p.maxDailyCapacity} />
                      </div>
                      <span className="text-[11px] font-semibold text-[#12223D]">
                        {p.currentLoad}/{p.maxDailyCapacity}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Infographics Row 2: Jaipur Area Demand + Live Problem & Assignment Queues */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card className="space-y-3">
            <h2 className="font-heading font-bold text-base text-[#082B65] flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#0878E8]" /> Jaipur Locality Demand Today
            </h2>
            {summary.areaBreakdown.length === 0 ? (
              <p className="text-sm text-[#6F809C]">No orders placed today yet.</p>
            ) : (
              <div className="space-y-2.5">
                {summary.areaBreakdown.map((a) => (
                  <div key={a.areaName} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[#12223D]">{a.areaName}</span>
                      <span className="text-[#6F809C]">{a.count} orders • ₹{a.revenueInr}</span>
                    </div>
                    <ProgressBar value={a.count} max={Math.max(1, summary.totalOrdersToday)} />
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-heading font-bold text-base text-[#082B65] flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#0878E8]" /> Live Problem &amp; Assignment Queue
              </h2>
              <Link to="/admin/orders" className="text-xs font-semibold text-[#0878E8] hover:underline">
                Open Queue
              </Link>
            </div>
            {summary.actionQueues.awaitingAssignment.length === 0 &&
            summary.actionQueues.openIssues.length === 0 &&
            summary.actionQueues.openComplaints.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#EAF4FF]/60 text-sm text-[#082B65]">
                All clear! No unassigned orders, open complaints, or active emergencies right now.
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                {summary.actionQueues.awaitingAssignment.map((o) => (
                  <Link
                    key={o.id}
                    to={`/admin/orders/${o.id}`}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-amber-50 border border-amber-200 hover:bg-amber-100/70 transition-colors"
                  >
                    <span>
                      <strong>{o.orderNumber}</strong> • {o.customer.user.name} ({o.address.areaName})
                    </span>
                    <Badge tone="amber">Assign Pair →</Badge>
                  </Link>
                ))}
                {summary.actionQueues.openIssues.map((iss) => (
                  <div
                    key={iss.id}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-red-50 border border-red-200"
                  >
                    <span>
                      <strong>{iss.type}</strong> by {iss.employee.user.name}: {iss.description}
                    </span>
                    <Badge tone="red">Action</Badge>
                  </div>
                ))}
                {summary.actionQueues.openComplaints.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-[#F7FAFE] border border-[#12223D]/10"
                  >
                    <span>
                      <strong>{c.order.orderNumber}</strong> ({c.category}): {c.description}
                    </span>
                    <Badge tone="amber">Complaint</Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Policy Transparency Footer */}
        <Card className="flex flex-wrap items-center justify-between gap-3 bg-[#F7FAFE]">
          <div className="flex items-center gap-2 text-xs text-[#6F809C]">
            <IndianRupee className="h-4 w-4 text-[#0878E8]" />
            <span>
              Active Policies: Combo 20% Off (ceil) • ETA &gt;30m Fee ₹150 • Free Booking &gt;20 clothes • Lost Clothes 100% cloth price
            </span>
          </div>
          <Link to="/admin/pricing">
            <Button size="sm" variant="outline">Configure Pricing &amp; Rules</Button>
          </Link>
        </Card>
      </div>
    </AdminLayout>
  );
}
