import { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, ShieldAlert, PlusCircle, Play, KeyRound } from 'lucide-react';
import { EmployeeHindiLayout } from '../../layouts/EmployeeHindiLayout';
import { AlertBanner, Badge, Button, Card, Input, ProgressBar, Spinner } from '../../components/ui';
import { apiFetch } from '../../lib/api';

interface WasherOrder {
  id: string;
  orderNumber: string;
  serviceType: string;
  washingMethod: string;
  status: string;
  totalGarmentCount: number;
  address: { line1: string; areaName: string };
  customer: { user: { name: string; phone: string } };
  items: Array<{ id: string; garmentNameSnapshot: string; quantity: number; verifiedQuantity: number | null }>;
}

export function WasherDashboardPage() {
  const [data, setData] = useState<{
    employee: { status: string; employeeCode: string };
    pair: { name: string; driver: { user: { name: string; phone: string } } } | null;
    orders: WasherOrder[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [extraIron, setExtraIron] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<typeof data>('/api/v1/washer/dashboard')
      .then(setData)
      .catch((e) => setErr(e instanceof Error ? e.message : 'डेटा लोड नहीं हो सका'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function verifyOtp(orderId: string) {
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/v1/washer/orders/${orderId}/verify-otp`, {
        method: 'POST',
        body: JSON.stringify({ code: otpInputs[orderId] || '' }),
      });
      setMsg('OTP सत्यापित हो गया। अब आप काम शुरू कर सकती हैं।');
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'OTP गलत है');
    }
  }

  async function verifyAllGarments(order: WasherOrder) {
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/v1/washer/orders/${order.id}/verify-garments`, {
        method: 'POST',
        body: JSON.stringify({
          items: order.items.map((i) => ({ orderItemId: i.id, verifiedQuantity: i.quantity })),
        }),
      });
      setMsg('सभी कपड़ों की गिनती सत्यापित हो गई।');
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'गिनती सत्यापित नहीं हो सकी');
    }
  }

  async function startService(orderId: string) {
    setErr(null);
    try {
      await apiFetch(`/api/v1/washer/orders/${orderId}/start`, { method: 'POST' });
      setMsg('काम शुरू हो गया।');
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'काम शुरू नहीं हो सका');
    }
  }

  async function completeService(orderId: string) {
    setErr(null);
    try {
      await apiFetch(`/api/v1/washer/orders/${orderId}/complete`, { method: 'POST' });
      setMsg('ऑर्डर सफलतापूर्वक पूरा हो गया!');
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'ऑर्डर पूरा नहीं हो सका');
    }
  }

  async function requestExtraClothes(orderId: string) {
    if (extraIron <= 0) return;
    await apiFetch(`/api/v1/washer/orders/${orderId}/extra-clothes`, {
      method: 'POST',
      body: JSON.stringify({ extraIronCount: extraIron, notes: 'ग्राहक के पास अतिरिक्त कपड़े मिले' }),
    });
    setExtraIron(0);
    setMsg('अतिरिक्त कपड़ों का अनुरोध ग्राहक को भेज दिया गया है।');
    load();
  }

  if (loading || !data) {
    return <EmployeeHindiLayout roleLabel="वॉशर आंटी" basePath="/washer"><Spinner label="लोड हो रहा है..." /></EmployeeHindiLayout>;
  }

  const completedCount = data.orders.filter((o) => o.status === 'COMPLETED').length;

  return (
    <EmployeeHindiLayout roleLabel="वॉशर आंटी" basePath="/washer">
      <div className="space-y-4">
        {msg && <AlertBanner tone="success" message={msg} />}
        {err && <AlertBanner tone="error" message={err} />}

        <div className="grid grid-cols-3 gap-2.5">
          <Card className="p-3 text-center">
            <p className="text-[11px] text-[#6F809C]">कुल ऑर्डर</p>
            <p className="font-heading text-xl font-bold text-[#082B65]">{data.orders.length}</p>
          </Card>
          <Card className="p-3 text-center">
            <p className="text-[11px] text-[#6F809C]">बाकी</p>
            <p className="font-heading text-xl font-bold text-amber-600">{data.orders.length - completedCount}</p>
          </Card>
          <Card className="p-3 text-center">
            <p className="text-[11px] text-[#6F809C]">पूरे हुए</p>
            <p className="font-heading text-xl font-bold text-[#0878E8]">{completedCount}</p>
          </Card>
        </div>

        <Card className="space-y-1.5 bg-[#EAF4FF]/60 border-[#0878E8]/25">
          <div className="flex justify-between items-center">
            <span className="text-sm font-bold text-[#082B65]">आपकी स्थिति</span>
            <Badge tone={data.employee.status === 'AVAILABLE' ? 'green' : 'amber'}>{data.employee.status}</Badge>
          </div>
          {data.pair && (
            <p className="text-xs text-[#12223D]">
              जोड़ी: <strong>{data.pair.name}</strong> • ड्राइवर भैया: <strong>{data.pair.driver.user.name}</strong>
            </p>
          )}
        </Card>

        <h2 className="font-heading font-bold text-base text-[#082B65]">आज के ऑर्डर</h2>

        {data.orders.length === 0 ? (
          <Card><p className="text-sm text-[#6F809C]">आज कोई ऑर्डर असाइन नहीं है।</p></Card>
        ) : (
          data.orders.map((o) => {
            const stepNum =
              o.status === 'ARRIVED'
                ? 1
                : o.status === 'OTP_VERIFIED'
                  ? 2
                  : o.status === 'IN_PROGRESS'
                    ? 3
                    : o.status === 'COMPLETED'
                      ? 4
                      : 0;
            const allVerified = o.items.every((i) => i.verifiedQuantity !== null);

            return (
              <Card key={o.id} className="space-y-3.5 shadow-sm">
                <div className="flex justify-between items-start">
                  <div>
                    <p className="font-heading font-bold text-base text-[#082B65]">{o.orderNumber}</p>
                    <p className="text-xs text-[#6F809C]">
                      {o.serviceType} • विधि: {o.washingMethod}
                    </p>
                  </div>
                  <Badge tone={o.status === 'COMPLETED' ? 'green' : 'mint'}>{o.status}</Badge>
                </div>

                <ProgressBar value={stepNum} max={4} />

                <div className="bg-[#F7FAFE] p-3.5 rounded-xl border border-[#12223D]/8 text-xs space-y-1.5">
                  <p className="font-semibold text-sm text-[#12223D]">ग्राहक: {o.customer.user.name} ({o.customer.user.phone})</p>
                  <p className="text-[#6F809C]">{o.address.line1}, {o.address.areaName}</p>
                  <div className="pt-1.5 border-t border-[#12223D]/8 space-y-1">
                    {o.items.map((item) => (
                      <p key={item.id} className="flex justify-between">
                        <span>{item.garmentNameSnapshot} × {item.quantity}</span>
                        {item.verifiedQuantity !== null && (
                          <span className="text-[#0878E8] font-semibold">सत्यापित ✓</span>
                        )}
                      </p>
                    ))}
                  </div>
                </div>

                {o.status === 'ARRIVED' && (
                  <div className="space-y-2.5 bg-[#EAF4FF]/50 p-3 rounded-xl">
                    <Input
                      label="ग्राहक से 6 अंकों का OTP पूछें"
                      value={otpInputs[o.id] || ''}
                      onChange={(e) => setOtpInputs({ ...otpInputs, [o.id]: e.target.value })}
                      placeholder="123456"
                      maxLength={6}
                    />
                    <Button size="lg" className="w-full" onClick={() => verifyOtp(o.id)}>
                      <KeyRound className="h-4 w-4" /> OTP सत्यापित करें
                    </Button>
                  </div>
                )}

                {o.status === 'OTP_VERIFIED' && (
                  <Button size="lg" className="w-full" onClick={() => startService(o.id)}>
                    <Play className="h-4 w-4" /> काम शुरू करें (Start Service)
                  </Button>
                )}

                {o.status === 'IN_PROGRESS' && (
                  <div className="space-y-2.5">
                    {!allVerified && (
                      <Button size="lg" variant="outline" className="w-full" onClick={() => verifyAllGarments(o)}>
                        <CheckCircle2 className="h-4 w-4" /> सभी कपड़ों की गिनती सही है (सत्यापित करें)
                      </Button>
                    )}
                    <div className="flex gap-2 items-center">
                      <Input
                        type="number"
                        min={0}
                        value={extraIron}
                        onChange={(e) => setExtraIron(Number(e.target.value))}
                        placeholder="अतिरिक्त प्रेस"
                      />
                      <Button size="md" variant="outline" onClick={() => requestExtraClothes(o.id)}>
                        <PlusCircle className="h-4 w-4" /> अतिरिक्त भेजें
                      </Button>
                    </div>
                    <Button
                      size="lg"
                      variant="secondary"
                      className="w-full"
                      disabled={!allVerified}
                      onClick={() => completeService(o.id)}
                    >
                      <CheckCircle2 className="h-4 w-4" /> काम पूरा हुआ (Complete)
                    </Button>
                  </div>
                )}
              </Card>
            );
          })
        )}

        <Button
          variant="danger"
          size="md"
          className="w-full"
          onClick={() => apiFetch('/api/v1/washer/issues', {
            method: 'POST',
            body: JSON.stringify({ type: 'EMERGENCY', description: 'वॉशर आंटी आपातकालीन सहायता' }),
          }).then(() => setMsg('आपातकालीन सूचना एडमिन को भेज दी गई है।'))}
        >
          <ShieldAlert className="h-4 w-4" /> आपातकालीन मदद (Emergency)
        </Button>
      </div>
    </EmployeeHindiLayout>
  );
}

export function WasherAttendancePage() {
  const [records, setRecords] = useState<Array<{ id: string; date: string; status: string }>>([]);
  useEffect(() => {
    apiFetch<{ attendance: typeof records }>('/api/v1/washer/attendance').then((r) => setRecords(r.attendance));
  }, []);
  return (
    <EmployeeHindiLayout roleLabel="वॉशर आंटी" basePath="/washer">
      <div className="space-y-3">
        <h1 className="font-heading font-bold text-lg text-[#082B65]">मेरी हाज़िरी</h1>
        {records.length === 0 ? (
          <Card><p className="text-sm text-[#6F809C]">अभी कोई हाज़िरी रिकॉर्ड नहीं है।</p></Card>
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

export function WasherProfilePage() {
  return (
    <EmployeeHindiLayout roleLabel="वॉशर आंटी" basePath="/washer">
      <Card className="space-y-2 text-sm">
        <h1 className="font-heading font-bold text-lg text-[#082B65]">प्रोफ़ाइल और नियम</h1>
        <p className="text-[#6F809C]">ग्राहक के घर पर पहुँचने के बाद OTP और कपड़ों की गिनती अवश्य सत्यापित करें।</p>
      </Card>
    </EmployeeHindiLayout>
  );
}
