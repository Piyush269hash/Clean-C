import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Minus, MapPin, CreditCard, CheckCircle2, Zap } from 'lucide-react';
import { CustomerLayout } from '../../layouts/CustomerLayout';
import { AlertBanner, Badge, Button, Card, Input, Spinner } from '../../components/ui';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';

interface Garment {
  id: string;
  name: string;
  slug: string;
  ironPriceInr: number;
  washPriceInr: number;
  handWashPriceInr: number | null;
  isExcluded: boolean;
}

interface Address {
  id: string;
  label: string;
  line1: string;
  areaName: string;
  pincode: string;
  serviceArea?: { name: string } | null;
}

interface TimeSlot {
  id: string;
  label: string;
  isBreak: boolean;
  availableCapacity: number;
}

interface PriceBreakdown {
  totalGarmentCount: number;
  washSubtotalInr: number;
  ironSubtotalInr: number;
  serviceSubtotalInr: number;
  comboDiscountInr: number;
  handWashSurchargeInr: number;
  bookingFeeInr: number;
  bookingFeeWaived: boolean;
  finalAmountInr: number;
  notices: string[];
}

export function BookOrderPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [garments, setGarments] = useState<Garment[]>([]);
  const [handWashEnabled, setHandWashEnabled] = useState(false);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [slots, setSlots] = useState<TimeSlot[]>([]);

  const [serviceType, setServiceType] = useState<string>(
    searchParams.get('service') || 'WASH_IRON_COMBO',
  );
  const [washingMethod, setWashingMethod] = useState<'MACHINE' | 'HAND' | 'NONE'>('MACHINE');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [addressId, setAddressId] = useState('');
  const [scheduledDate, setScheduledDate] = useState(new Date().toISOString().slice(0, 10));
  const [scheduledSlotId, setScheduledSlotId] = useState('');

  // New address form
  const [showNewAddr, setShowNewAddr] = useState(false);
  const [newAddr, setNewAddr] = useState({
    label: 'Home',
    line1: '',
    areaName: 'Jagatpura',
    pincode: '302017',
  });

  // Instant Iron check
  const [instantInfo, setInstantInfo] = useState<{
    available: boolean;
    exceeds30Minutes?: boolean;
    promiseMessage?: string;
    message?: string;
    bestPair?: { pairId: string; pairName: string; etaMinutes: number };
  } | null>(null);
  const [sessionKey] = useState(() => `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  const [garmentSearch, setGarmentSearch] = useState('');
  const [breakdown, setBreakdown] = useState<PriceBreakdown | null>(null);

  useEffect(() => {
    if (!user) {
      navigate('/login');
      return;
    }
    Promise.all([
      apiFetch<{ garments: Garment[]; pricingConfig: { handWashEnabled: boolean } }>(
        '/api/v1/customer/catalog/garments',
      ),
      apiFetch<{ addresses: Address[] }>('/api/v1/customer/addresses'),
      apiFetch<{ slots: TimeSlot[] }>(`/api/v1/customer/catalog/slots?date=${scheduledDate}`),
    ])
      .then(([gRes, aRes, sRes]) => {
        setGarments(gRes.garments);
        setHandWashEnabled(Boolean(gRes.pricingConfig?.handWashEnabled));
        setAddresses(aRes.addresses);
        if (aRes.addresses[0]) setAddressId(aRes.addresses[0].id);
        setSlots(sRes.slots);
        const firstOpen = sRes.slots.find((s) => !s.isBreak && s.availableCapacity > 0);
        if (firstOpen) setScheduledSlotId(firstOpen.id);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load catalog'))
      .finally(() => setLoading(false));
  }, [user, navigate, scheduledDate]);

  useEffect(() => {
    if (serviceType === 'ONLY_IRON' || serviceType === 'INSTANT_IRON') {
      setWashingMethod('NONE');
    } else if (washingMethod === 'NONE') {
      setWashingMethod('MACHINE');
    }
  }, [serviceType, washingMethod]);

  const selectedItems = Object.entries(quantities)
    .filter(([, qty]) => qty > 0)
    .map(([garmentCategoryId, quantity]) => ({ garmentCategoryId, quantity }));

  async function handleAddAddress(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ address: Address }>('/api/v1/customer/addresses', {
        method: 'POST',
        body: JSON.stringify(newAddr),
      });
      setAddresses((prev) => [res.address, ...prev]);
      setAddressId(res.address.id);
      setShowNewAddr(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save address');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCheckInstantAndQuote() {
    setError(null);
    if (!addressId) {
      setError('Please select or add an address');
      return;
    }
    setSubmitting(true);
    try {
      let etaMinutes: number | null = null;
      if (serviceType === 'INSTANT_IRON') {
        const check = await apiFetch<typeof instantInfo>('/api/v1/instant-iron/check', {
          method: 'POST',
          body: JSON.stringify({ addressId }),
        });
        setInstantInfo(check);
        if (!check?.available) {
          setSubmitting(false);
          return;
        }
        etaMinutes = check.bestPair?.etaMinutes ?? null;
      }

      const quote = await apiFetch<{ breakdown: PriceBreakdown }>('/api/v1/customer/orders/quote', {
        method: 'POST',
        body: JSON.stringify({
          serviceType,
          washingMethod,
          items: selectedItems,
          etaMinutes,
        }),
      });
      setBreakdown(quote.breakdown);
      setStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not calculate quote');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePlaceAndPayMock() {
    setError(null);
    setSubmitting(true);
    try {
      let reservedPairId: string | null = null;
      if (serviceType === 'INSTANT_IRON' && instantInfo?.bestPair?.pairId) {
        await apiFetch('/api/v1/instant-iron/reserve', {
          method: 'POST',
          body: JSON.stringify({ pairId: instantInfo.bestPair.pairId, sessionKey }),
        });
        reservedPairId = instantInfo.bestPair.pairId;
      }

      const orderRes = await apiFetch<{ order: { id: string } }>('/api/v1/customer/orders', {
        method: 'POST',
        body: JSON.stringify({
          serviceType,
          washingMethod,
          addressId,
          scheduledSlotId: serviceType === 'INSTANT_IRON' ? null : scheduledSlotId,
          scheduledDate,
          pairId: reservedPairId,
          sessionKey: reservedPairId ? sessionKey : null,
          etaMinutes: instantInfo?.bestPair?.etaMinutes ?? null,
          items: selectedItems,
          idempotencyKey: `ui_${sessionKey}_${selectedItems.length}`,
        }),
      });

      const payInit = await apiFetch<{
        paymentId: string;
        providerOrderId: string;
        isMock: boolean;
      }>('/api/v1/payments/initiate', {
        method: 'POST',
        body: JSON.stringify({ orderId: orderRes.order.id }),
      });

      await apiFetch('/api/v1/payments/verify', {
        method: 'POST',
        body: JSON.stringify({
          paymentId: payInit.paymentId,
          providerOrderId: payInit.providerOrderId,
          providerPaymentId: `mock_pay_${Date.now()}`,
        }),
      });

      navigate(`/orders/${orderRes.order.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment or booking failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <CustomerLayout>
        <Spinner label="Loading booking options..." />
      </CustomerLayout>
    );
  }

  const activeGarments = garments.filter((g) => !g.isExcluded);
  const filteredGarments = activeGarments.filter((g) =>
    g.name.toLowerCase().includes(garmentSearch.toLowerCase()),
  );
  const excludedGarments = garments.filter((g) => g.isExcluded);
  const totalSelectedCount = selectedItems.reduce((s, i) => s + i.quantity, 0);

  function addPreset(slug: string, count: number) {
    const g = activeGarments.find((item) => item.slug === slug);
    if (!g) return;
    setQuantities((p) => ({ ...p, [g.id]: (p[g.id] || 0) + count }));
  }

  return (
    <CustomerLayout>
      <div className="space-y-5">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="font-heading text-xl font-bold text-[#082B65]">Book Clean C Service</h1>
            <Badge tone="mint">Step {step} of 4</Badge>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[
              { n: 1, label: 'Service' },
              { n: 2, label: 'Garments' },
              { n: 3, label: 'Address' },
              { n: 4, label: 'Pay' },
            ].map((s) => (
              <button
                key={s.n}
                type="button"
                disabled={s.n > step}
                onClick={() => s.n < step && setStep(s.n as 1 | 2 | 3 | 4)}
                className={`py-2 px-2 rounded-xl text-xs font-semibold text-center transition-all ${
                  step === s.n
                    ? 'bg-[#082B65] text-white shadow-xs'
                    : step > s.n
                      ? 'bg-[#EAF4FF] text-[#082B65] cursor-pointer hover:bg-[#0878E8]/20'
                      : 'bg-white border border-[#12223D]/10 text-[#6F809C]'
                }`}
              >
                {s.n}. {s.label}
              </button>
            ))}
          </div>
        </div>

        {error && <AlertBanner tone="error" message={error} />}

        {step === 1 && (
          <Card className="space-y-4">
            <h2 className="font-heading font-semibold text-base">1. Select Service Type</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { id: 'INSTANT_IRON', label: 'Instant Iron (30-min target)' },
                { id: 'WASH_IRON_COMBO', label: 'Wash + Iron Combo (20% Off)' },
                { id: 'ONLY_WASH', label: 'Only Wash' },
                { id: 'ONLY_IRON', label: 'Only Iron' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setServiceType(s.id)}
                  className={`p-3.5 rounded-xl border text-left text-sm font-medium cursor-pointer ${
                    serviceType === s.id
                      ? 'border-[#082B65] bg-[#EAF4FF] text-[#082B65]'
                      : 'border-[#12223D]/15 bg-white'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {(serviceType === 'ONLY_WASH' || serviceType === 'WASH_IRON_COMBO') && (
              <div className="space-y-2 pt-2">
                <h3 className="text-sm font-semibold">Washing Method</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setWashingMethod('MACHINE')}
                    className={`p-3 rounded-xl border text-left text-xs cursor-pointer ${
                      washingMethod === 'MACHINE'
                        ? 'border-[#082B65] bg-[#EAF4FF]'
                        : 'border-[#12223D]/15'
                    }`}
                  >
                    <p className="font-semibold text-sm">Machine Wash</p>
                    <p className="text-[#6F809C] mt-0.5">
                      Uses your washing machine & detergent. Customer provides water & electricity.
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={!handWashEnabled}
                    onClick={() => setWashingMethod('HAND')}
                    className={`p-3 rounded-xl border text-left text-xs ${
                      !handWashEnabled
                        ? 'opacity-50 cursor-not-allowed bg-stone-50 border-stone-200'
                        : washingMethod === 'HAND'
                          ? 'border-[#082B65] bg-[#EAF4FF] cursor-pointer'
                          : 'border-[#12223D]/15 cursor-pointer'
                    }`}
                  >
                    <p className="font-semibold text-sm">
                      Hand Wash {!handWashEnabled && '(Pending Admin Price Config)'}
                    </p>
                    <p className="text-[#6F809C] mt-0.5">
                      Washer Aunty brings supplies. Enabled once admin sets hand-wash rates.
                    </p>
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button onClick={() => setStep(2)}>Next: Select Garments</Button>
            </div>
          </Card>
        )}

        {step === 2 && (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-heading font-semibold text-base">2. Select Garments</h2>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" type="button" onClick={() => addPreset('shirt', 5)}>+5 Shirts</Button>
                <Button size="sm" variant="outline" type="button" onClick={() => addPreset('pant', 2)}>+2 Pants</Button>
                <Button size="sm" variant="outline" type="button" onClick={() => addPreset('bedsheet', 1)}>+1 Bedsheet</Button>
              </div>
            </div>

            <Input
              value={garmentSearch}
              onChange={(e) => setGarmentSearch(e.target.value)}
              placeholder="Search garment (e.g. Shirt, Jeans, Bedsheet)..."
            />

            <div className="divide-y divide-[#12223D]/8">
              {filteredGarments.map((g) => {
                const qty = quantities[g.id] || 0;
                const priceLabel =
                  serviceType === 'ONLY_IRON' || serviceType === 'INSTANT_IRON'
                    ? `₹${g.ironPriceInr}`
                    : serviceType === 'ONLY_WASH'
                      ? `₹${g.washPriceInr}`
                      : `Wash ₹${g.washPriceInr} + Iron ₹${g.ironPriceInr}`;
                return (
                  <div key={g.id} className="py-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-medium text-sm">{g.name}</p>
                      <p className="text-xs text-[#6F809C]">{priceLabel}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setQuantities((p) => ({ ...p, [g.id]: Math.max(0, (p[g.id] || 0) - 1) }))
                        }
                        className="h-9 w-9 rounded-xl border border-[#12223D]/15 bg-white hover:bg-stone-50 active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-7 text-center text-sm font-bold">{qty}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setQuantities((p) => ({ ...p, [g.id]: (p[g.id] || 0) + 1 }))
                        }
                        className="h-9 w-9 rounded-xl bg-[#EAF4FF] text-[#082B65] hover:bg-[#0878E8] hover:text-white active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {totalSelectedCount > 0 && totalSelectedCount <= 20 && (
              <AlertBanner
                tone="info"
                message={`Add ${21 - totalSelectedCount} more clothes to waive the booking fee automatically (>20 clothes)!`}
              />
            )}
            {totalSelectedCount > 20 && (
              <AlertBanner tone="success" message="Booking fee waived (>20 clothes)!" />
            )}

            <AlertBanner
              tone="warning"
              message={`Not accepted: ${excludedGarments.map((g) => g.name).join(', ')}.`}
            />

            <div className="flex justify-between pt-2">
              <Button variant="outline" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button
                size="lg"
                disabled={selectedItems.length === 0}
                onClick={() => setStep(3)}
              >
                Next: Address &amp; Time ({totalSelectedCount} items)
              </Button>
            </div>
          </Card>
        )}

        {step === 3 && (
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-heading font-semibold text-base">3. Address & Schedule</h2>
              <Button size="sm" variant="outline" onClick={() => setShowNewAddr((v) => !v)}>
                <MapPin className="h-3.5 w-3.5" /> {showNewAddr ? 'Cancel' : 'Add New Address'}
              </Button>
            </div>

            {showNewAddr && (
              <form onSubmit={handleAddAddress} className="p-4 rounded-xl bg-[#F7FAFE] border border-[#12223D]/10 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Label"
                    value={newAddr.label}
                    onChange={(e) => setNewAddr({ ...newAddr, label: e.target.value })}
                    required
                  />
                  <Input
                    label="Jaipur Pincode (e.g. 302017)"
                    value={newAddr.pincode}
                    onChange={(e) => setNewAddr({ ...newAddr, pincode: e.target.value })}
                    required
                  />
                </div>
                <Input
                  label="Flat / House / Hostel & Street"
                  value={newAddr.line1}
                  onChange={(e) => setNewAddr({ ...newAddr, line1: e.target.value })}
                  required
                />
                <Input
                  label="Area / Locality"
                  value={newAddr.areaName}
                  onChange={(e) => setNewAddr({ ...newAddr, areaName: e.target.value })}
                  required
                />
                <Button type="submit" size="sm" loading={submitting}>
                  Save Address
                </Button>
              </form>
            )}

            <div className="space-y-2">
              {addresses.map((addr) => (
                <button
                  key={addr.id}
                  type="button"
                  onClick={() => setAddressId(addr.id)}
                  className={`w-full p-3.5 rounded-xl border text-left text-sm cursor-pointer ${
                    addressId === addr.id
                      ? 'border-[#082B65] bg-[#EAF4FF]'
                      : 'border-[#12223D]/15 bg-white'
                  }`}
                >
                  <p className="font-semibold">
                    {addr.label} • {addr.areaName} ({addr.pincode})
                  </p>
                  <p className="text-xs text-[#6F809C]">{addr.line1}</p>
                </button>
              ))}
            </div>

            {serviceType !== 'INSTANT_IRON' ? (
              <div className="space-y-2 pt-2">
                <h3 className="text-sm font-semibold">Select Date & Time Slot</h3>
                <Input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {slots.map((slot) => (
                    <button
                      key={slot.id}
                      type="button"
                      disabled={slot.isBreak || slot.availableCapacity <= 0}
                      onClick={() => setScheduledSlotId(slot.id)}
                      className={`p-2.5 rounded-xl border text-xs text-left ${
                        slot.isBreak || slot.availableCapacity <= 0
                          ? 'opacity-45 cursor-not-allowed bg-stone-50'
                          : scheduledSlotId === slot.id
                            ? 'border-[#082B65] bg-[#EAF4FF] cursor-pointer'
                            : 'border-[#12223D]/15 cursor-pointer'
                      }`}
                    >
                      <p className="font-medium">{slot.label}</p>
                      <p className="text-[#6F809C]">
                        {slot.isBreak ? 'Lunch Break' : `${slot.availableCapacity} slots left`}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <AlertBanner
                tone="info"
                title="Instant Iron Priority"
                message="In 30 minutes, a washer aunty will be at your doorstep. We will check live pair availability on the next step."
              />
            )}

            {instantInfo && !instantInfo.available && (
              <AlertBanner
                tone="warning"
                title="No Pair Available"
                message={instantInfo.message || 'No pair available right now. Please schedule a wash or try again later.'}
              />
            )}

            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setStep(2)}>
                Back
              </Button>
              <Button loading={submitting} onClick={handleCheckInstantAndQuote}>
                Review Booking & Price
              </Button>
            </div>
          </Card>
        )}

        {step === 4 && breakdown && (
          <Card className="space-y-4">
            <h2 className="font-heading font-semibold text-base">4. Booking Summary & Payment</h2>

            {instantInfo?.available && (
              <AlertBanner
                tone={instantInfo.exceeds30Minutes ? 'warning' : 'success'}
                title={instantInfo.bestPair ? `Pair: ${instantInfo.bestPair.pairName} (ETA ~${instantInfo.bestPair.etaMinutes} min)` : undefined}
                message={instantInfo.promiseMessage || ''}
              />
            )}

            <div className="bg-[#F7FAFE] rounded-xl p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-[#6F809C]">Total Clothes</span>
                <span className="font-medium">{breakdown.totalGarmentCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6F809C]">Service Subtotal</span>
                <span className="font-medium">₹{breakdown.serviceSubtotalInr + breakdown.comboDiscountInr}</span>
              </div>
              {breakdown.comboDiscountInr > 0 && (
                <div className="flex justify-between text-[#0878E8]">
                  <span>Combo 20% Discount</span>
                  <span>-₹{breakdown.comboDiscountInr}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#6F809C]">Booking Fee</span>
                <span className="font-medium">
                  {breakdown.bookingFeeWaived ? '₹0 (Waived >20 clothes)' : `₹${breakdown.bookingFeeInr}`}
                </span>
              </div>
              <div className="border-t border-[#12223D]/10 pt-2 flex justify-between text-base font-bold text-[#082B65]">
                <span>Total Payable</span>
                <span>₹{breakdown.finalAmountInr}</span>
              </div>
            </div>

            {breakdown.notices.map((n, idx) => (
              <AlertBanner key={idx} tone="info" message={n} />
            ))}

            <AlertBanner
              tone="info"
              title="Development Mock Payment Mode"
              message="Razorpay credentials are not configured; this button executes a clearly labeled development mock payment (disabled in production)."
            />

            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setStep(3)}>
                Back
              </Button>
              <Button loading={submitting} onClick={handlePlaceAndPayMock}>
                <CreditCard className="h-4 w-4" /> Pay ₹{breakdown.finalAmountInr} (Dev Mock)
              </Button>
            </div>
          </Card>
        )}
      </div>
    </CustomerLayout>
  );
}
