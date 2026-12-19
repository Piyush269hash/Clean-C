import { useEffect, useState, useCallback } from 'react';
import { Phone, Navigation, AlertTriangle, ShieldAlert, CheckCircle2, Truck } from 'lucide-react';
import { EmployeeHindiLayout } from '../../layouts/EmployeeHindiLayout';
import { AlertBanner, Badge, Button, Card, Input, ProgressBar, Spinner } from '../../components/ui';
import { apiFetch } from '../../lib/api';

interface DriverOrder {
  id: string;
  orderNumber: string;
  serviceType: string;
  status: string;
  totalGarmentCount: number;
  navigationUrl: string | null;
  address: { line1: string; areaName: string; pincode: string };
  customer: { user: { name: string; phone: string } };
}

export function DriverDashboardPage() {
  const [data, setData] = useState<{
    employee: { status: string; employeeCode: string; locationSharingEnabled: boolean };
    pair: { name: string; washer: { user: { name: string; phone: string } } } | null;
    orders: DriverOrder[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [issueText, setIssueText] = useState('');

  const load = useCallback(() => {
    apiFetch<typeof data>('/api/v1/driver/dashboard')
      .then(setData)
      .catch((e) => setErr(e instanceof Error ? e.message : 'डेटा लोड नहीं हो सका'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function updateStatus(orderId: string, status: 'EN_ROUTE' | 'ARRIVED' | 'CUSTOMER_UNAVAILABLE') {
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/v1/driver/orders/${orderId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      setMsg('ऑर्डर की स्थिति अपडेट हो गई।');
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'स्थिति अपडेट नहीं हो सकी');
    }
  }

  async function reportEmergency() {
    await apiFetch('/api/v1/driver/issues', {
      method: 'POST',
      body: JSON.stringify({ type: 'EMERGENCY', description: issueText || 'ड्राइवर भैया द्वारा आपातकालीन सहायता अनुरोध' }),
    });
    setMsg('आपातकालीन सूचना एडमिन को भेज दी गई है।');
    load();
  }

  if (loading || !data) {
    return <EmployeeHindiLayout roleLabel="ड्राइवर भैया" basePath="/driver"><Spinner label="लोड हो रहा है..." /></EmployeeHindiLayout>;
  }

  const completedCount = data.orders.filter((o) => o.status === 'COMPLETED').length;
  const activeCount = data.orders.length - completedCount;

  return (
    <EmployeeHindiLayout roleLabel="ड्राइवर भैया" basePath="/driver">
      <div className="space-y-4">
        {msg && <AlertBanner tone="success" message={msg} />}
        {err && <AlertBanner tone="error" message={err} />}

        {/* Quick Top Summary */}
        <div className="grid grid-cols-3 gap-2.5">
          <Card className="p-3 text-center">
            <p className="text-[11px] text-[#849087]">कुल ऑर्डर</p>
            <p className="font-heading text-xl font-bold text-[#174C3C]">{data.orders.length}</p>
          </Card>
          <Card className="p-3 text-center">
            <p className="text-[11px] text-[#849087]">बाकी</p>
            <p className="font-heading text-xl font-bold text-amber-600">{activeCount}</p>
          </Card>
          <Card className="p-3 text-center">
            <p className="text-[11px] text-[#849087]">पूरे हुए</p>
            <p className="font-heading text-xl font-bold text-[#43A982]">{completedCount}</p>
          </Card>
        </div>

        <Card className="space-y-2 bg-[#E7F4ED]/60 border-[#43A982]/25">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-[#174C3C]">आपकी स्थिति</span>
            <Badge tone={data.employee.status === 'AVAILABLE' ? 'green' : 'amber'}>{data.employee.status}</Badge>
          </div>
          {data.pair ? (
            <p className="text-xs text-[#202923]">
              जोड़ी: <strong>{data.pair.name}</strong> • वॉशर आंटी: <strong>{data.pair.washer.user.name}</strong> ({data.pair.washer.user.phone})
            </p>
          ) : (
            <p className="text-xs text-amber-700">आज के लिए कोई जोड़ी असाइन नहीं है।</p>
          )}
        </Card>

        <h2 className="font-heading font-bold text-base text-[#174C3C]">आज के ऑर्डर</h2>

        {data.orders.length === 0 ? (
          <Card><p className="text-sm text-[#849087]">आज कोई ऑर्डर असाइन नहीं है।</p></Card>
        ) : (
          data.orders.map((o) => {
            const stepNum = o.status === 'ASSIGNED' ? 1 : o.status === 'EN_ROUTE' ? 2 : 3;
            return (
              <Card key={o.id} className="space-y-3.5 shadow-sm">
                <div className="flex justify-between items-start">
                  <div>
                    <p className="font-heading font-bold text-base text-[#174C3C]">{o.orderNumber}</p>
                    <p className="text-xs text-[#849087]">{o.totalGarmentCount} कपड़े • {o.serviceType}</p>
                  </div>
                  <Badge tone={o.status === 'COMPLETED' ? 'green' : 'mint'}>{o.status}</Badge>
                </div>

                <ProgressBar value={stepNum} max={3} />

                <div className="text-sm space-y-1 bg-[#FAFBF8] p-3.5 rounded-xl border border-[#202923]/8">
                  <p className="font-semibold text-[#202923]">ग्राहक: {o.customer.user.name}</p>
                  <p className="text-xs text-[#849087]">{o.address.line1}, {o.address.areaName} ({o.address.pincode})</p>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <a
                    href={`tel:${o.customer.user.phone}`}
                    className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#E7F4ED] text-[#174C3C] text-sm font-semibold active:scale-95 transition-transform"
                  >
                    <Phone className="h-4 w-4" /> कॉल करें
                  </a>
                  {o.navigationUrl ? (
                    <a
                      href={o.navigationUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#174C3C] text-white text-sm font-semibold active:scale-95 transition-transform shadow-xs"
                    >
                      <Navigation className="h-4 w-4" /> रास्ता देखें
                    </a>
                  ) : (
                    <span className="inline-flex items-center justify-center px-3 py-2.5 rounded-xl bg-stone-100 text-[#849087] text-xs">
                      लोकेशन पिन नहीं है
                    </span>
                  )}
                </div>

                {o.status === 'ASSIGNED' && (
                  <Button size="lg" className="w-full" onClick={() => updateStatus(o.id, 'EN_ROUTE')}>
                    <Truck className="h-4 w-4" /> निकल गए हैं (Start Trip)
                  </Button>
                )}
                {o.status === 'EN_ROUTE' && (
                  <Button size="lg" variant="secondary" className="w-full" onClick={() => updateStatus(o.id, 'ARRIVED')}>
                    <CheckCircle2 className="h-4 w-4" /> घर पहुँच गए हैं (Arrived)
                  </Button>
                )}
                {o.status === 'ARRIVED' && (
                  <Button size="md" variant="danger" className="w-full" onClick={() => updateStatus(o.id, 'CUSTOMER_UNAVAILABLE')}>
                    ग्राहक उपलब्ध नहीं (5 मिनट प्रतीक्षा के बाद)
                  </Button>
                )}
              </Card>
            );
          })
        )}

        <Card className="border-red-200 bg-red-50/40 space-y-2.5">
          <h3 className="text-sm font-bold text-red-700 flex items-center gap-1.5">
            <ShieldAlert className="h-4 w-4" /> समस्या या आपातकाल (Emergency)
          </h3>
          <Input
            value={issueText}
            onChange={(e) => setIssueText(e.target.value)}
            placeholder="समस्या लिखें..."
          />
          <Button variant="danger" size="md" onClick={reportEmergency} className="w-full">
            <AlertTriangle className="h-4 w-4" /> आपातकालीन अलर्ट भेजें
          </Button>
        </Card>
      </div>
    </EmployeeHindiLayout>
  );
}

export function DriverAttendancePage() {
  const [records, setRecords] = useState<Array<{ id: string; date: string; status: string }>>([]);
  useEffect(() => {
    apiFetch<{ attendance: typeof records }>('/api/v1/driver/attendance').then((r) => setRecords(r.attendance));
  }, []);
  return (
    <EmployeeHindiLayout roleLabel="ड्राइवर भैया" basePath="/driver">
      <div className="space-y-3">
        <h1 className="font-heading font-bold text-lg text-[#174C3C]">मेरी हाज़िरी</h1>
        {records.length === 0 ? (
          <Card><p className="text-sm text-[#849087]">अभी कोई हाज़िरी रिकॉर्ड नहीं है।</p></Card>
        ) : (
          records.map((r) => (
            <Card key={r.id} className="flex justify-between text-sm">
              <span>{r.date}</span>
              <Badge tone="mint">{r.status}</Badge>
            </Card>
          ))
        )}
      </div>
    </EmployeeHindiLayout>
  );
}

export function DriverProfilePage() {
  return (
    <EmployeeHindiLayout roleLabel="ड्राइवर भैया" basePath="/driver">
      <Card className="space-y-2 text-sm">
        <h1 className="font-heading font-bold text-lg text-[#174C3C]">प्रोफ़ाइल और नियम</h1>
        <p className="text-[#849087]">कार्य समय: सुबह 10:00 बजे – शाम 6:00 बजे (लंच ब्रेक: 12:00 – 1:00 बजे)</p>
        <p className="text-[#849087]">लोकेशन शेयरिंग केवल ड्यूटी के समय सक्रिय रहती है।</p>
      </Card>
    </EmployeeHindiLayout>
  );
}
