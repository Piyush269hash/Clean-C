import React, { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Circle, Star, AlertTriangle } from 'lucide-react';
import { CustomerLayout } from '../../layouts/CustomerLayout';
import { AlertBanner, Badge, Button, Card, Input, Spinner } from '../../components/ui';
import { apiFetch } from '../../lib/api';

interface TimelineStep {
  key: string;
  label: string;
  completed: boolean;
  timestamp: string | null;
}

interface OrderDetail {
  id: string;
  orderNumber: string;
  serviceType: string;
  washingMethod: string;
  status: string;
  totalGarmentCount: number;
  serviceSubtotalInr: number;
  comboDiscountInr: number;
  bookingFeeInr: number;
  finalAmountInr: number;
  address: { line1: string; areaName: string; pincode: string };
  items: Array<{ id: string; garmentNameSnapshot: string; quantity: number; lineTotalInr: number }>;
  revisions: Array<{ id: string; additionalAmountInr: number; status: string; notes: string | null }>;
  pair?: {
    name: string;
    driver: { user: { name: string; phone: string } };
    washer: { user: { name: string; phone: string } };
  } | null;
  reviews?: Array<{ rating: number; comment: string | null }>;
}

export function CustomerOrderDetailPage() {
  const { id } = useParams();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [timeline, setTimeline] = useState<TimelineStep[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [complaintCat, setComplaintCat] = useState('POOR_QUALITY');
  const [complaintDesc, setComplaintDesc] = useState('');

  const loadOrder = useCallback(() => {
    if (!id) return;
    apiFetch<{ order: OrderDetail; timeline: TimelineStep[] }>(`/api/v1/customer/orders/${id}`)
      .then((res) => {
        setOrder(res.order);
        setTimeline(res.timeline);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load order'))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  async function handleCancel() {
    if (!order) return;
    setError(null);
    try {
      const res = await apiFetch<{ refundCalc: { reason: string } }>(
        `/api/v1/customer/orders/${order.id}/cancel`,
        { method: 'POST', body: JSON.stringify({ reason: 'Cancelled by customer from app' }) },
      );
      setMessage(`Order cancelled. ${res.refundCalc.reason}`);
      loadOrder();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    }
  }

  async function handleRevisionRespond(revId: string, approve: boolean) {
    if (!order) return;
    try {
      await apiFetch(`/api/v1/customer/orders/${order.id}/revisions/${revId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ approve }),
      });
      setMessage(approve ? 'Extra garments approved.' : 'Extra garments rejected.');
      loadOrder();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  }

  async function handleReview(e: React.FormEvent) {
    e.preventDefault();
    if (!order) return;
    try {
      await apiFetch(`/api/v1/customer/orders/${order.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ rating, comment }),
      });
      setMessage('Thank you for your feedback!');
      loadOrder();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit review');
    }
  }

  async function handleComplaint(e: React.FormEvent) {
    e.preventDefault();
    if (!order) return;
    try {
      await apiFetch('/api/v1/customer/complaints', {
        method: 'POST',
        body: JSON.stringify({ orderId: order.id, category: complaintCat, description: complaintDesc }),
      });
      setMessage('Complaint submitted. Our support team will review it shortly.');
      setComplaintDesc('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit complaint');
    }
  }

  if (loading) return <CustomerLayout><Spinner /></CustomerLayout>;
  if (!order) return <CustomerLayout><AlertBanner tone="error" message={error || 'Order not found'} /></CustomerLayout>;

  return (
    <CustomerLayout>
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-heading text-xl font-bold text-[#174C3C]">{order.orderNumber}</h1>
            <p className="text-xs text-[#849087]">
              {order.serviceType.replaceAll('_', ' ')} • {order.address.areaName} ({order.address.pincode})
            </p>
          </div>
          <Badge tone={order.status === 'COMPLETED' ? 'green' : 'mint'}>{order.status}</Badge>
        </div>

        {message && <AlertBanner tone="success" message={message} />}
        {error && <AlertBanner tone="error" message={error} />}

        <Card className="space-y-3">
          <h2 className="font-heading font-semibold text-base">Live Order Tracking</h2>
          <div className="space-y-2.5">
            {timeline.map((step) => (
              <div key={step.key} className="flex items-center gap-3 text-sm">
                {step.completed ? (
                  <CheckCircle2 className="h-5 w-5 text-[#43A982] shrink-0" />
                ) : (
                  <Circle className="h-5 w-5 text-[#849087]/40 shrink-0" />
                )}
                <span className={step.completed ? 'font-medium text-[#202923]' : 'text-[#849087]'}>
                  {step.label}
                </span>
              </div>
            ))}
          </div>
        </Card>

        {order.pair && (
          <Card className="space-y-1.5 text-sm">
            <h2 className="font-heading font-semibold text-base">Assigned Team</h2>
            <p>Pair: <span className="font-medium">{order.pair.name}</span></p>
            <p className="text-[#849087]">Driver Bhaiya: {order.pair.driver.user.name} ({order.pair.driver.user.phone})</p>
            <p className="text-[#849087]">Washer Aunty: {order.pair.washer.user.name} ({order.pair.washer.user.phone})</p>
          </Card>
        )}

        {order.revisions.filter((r) => r.status === 'PENDING_CUSTOMER').map((rev) => (
          <Card key={rev.id} className="border-amber-300 bg-amber-50/50 space-y-2">
            <p className="font-semibold text-sm">Extra Clothes Approval Requested (₹{rev.additionalAmountInr})</p>
            {rev.notes && <p className="text-xs text-[#849087]">{rev.notes}</p>}
            <div className="flex gap-2">
              <Button size="sm" onClick={() => handleRevisionRespond(rev.id, true)}>Approve</Button>
              <Button size="sm" variant="outline" onClick={() => handleRevisionRespond(rev.id, false)}>Decline</Button>
            </div>
          </Card>
        ))}

        <Card className="space-y-3">
          <h2 className="font-heading font-semibold text-base">Garments & Bill</h2>
          <div className="divide-y divide-[#202923]/8 text-sm">
            {order.items.map((item) => (
              <div key={item.id} className="py-2 flex justify-between">
                <span>{item.garmentNameSnapshot} × {item.quantity}</span>
                <span className="font-medium">₹{item.lineTotalInr}</span>
              </div>
            ))}
          </div>
          <div className="border-t border-[#202923]/10 pt-2 text-sm space-y-1">
            {order.comboDiscountInr > 0 && (
              <div className="flex justify-between text-[#43A982]">
                <span>Combo Discount</span>
                <span>-₹{order.comboDiscountInr}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-[#849087]">Booking Fee</span>
              <span>₹{order.bookingFeeInr}</span>
            </div>
            <div className="flex justify-between font-bold text-[#174C3C]">
              <span>Total Paid</span>
              <span>₹{order.finalAmountInr}</span>
            </div>
          </div>

          {['PAYMENT_PENDING', 'CONFIRMED', 'AWAITING_ASSIGNMENT', 'ASSIGNED', 'EN_ROUTE'].includes(order.status) && (
            <Button variant="danger" size="sm" onClick={handleCancel}>
              Cancel Order
            </Button>
          )}
        </Card>

        {order.status === 'COMPLETED' && (!order.reviews || order.reviews.length === 0) && (
          <Card>
            <form onSubmit={handleReview} className="space-y-3">
              <h2 className="font-heading font-semibold text-base flex items-center gap-2">
                <Star className="h-4 w-4 text-amber-500" /> Rate Your Experience
              </h2>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className={`px-3 py-1.5 rounded-lg text-sm font-medium cursor-pointer ${
                      rating === n ? 'bg-[#174C3C] text-white' : 'bg-[#E7F4ED] text-[#174C3C]'
                    }`}
                  >
                    {n} ★
                  </button>
                ))}
              </div>
              <Input
                label="Feedback (optional)"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="How was the washing/ironing quality?"
              />
              <Button type="submit" size="sm">Submit Review</Button>
            </form>
          </Card>
        )}

        <Card>
          <form onSubmit={handleComplaint} className="space-y-3">
            <h2 className="font-heading font-semibold text-base flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" /> Report an Issue (6-hour window)
            </h2>
            <select
              value={complaintCat}
              onChange={(e) => setComplaintCat(e.target.value)}
              className="w-full rounded-xl border border-[#202923]/15 px-3 py-2 text-sm bg-white"
            >
              <option value="WASH_DAMAGE">Washing Damage (50% wash compensation)</option>
              <option value="IRON_DAMAGE">Ironing Damage (50% iron compensation)</option>
              <option value="POOR_QUALITY">Poor Quality</option>
              <option value="LOST_CLOTHES">Lost Clothes (Admin Review)</option>
              <option value="DELAY">Delay</option>
              <option value="OTHER">Other</option>
            </select>
            <Input
              label="Describe the issue"
              value={complaintDesc}
              onChange={(e) => setComplaintDesc(e.target.value)}
              placeholder="Please share details..."
              required
            />
            <Button type="submit" size="sm" variant="outline">Submit Support Ticket</Button>
          </form>
        </Card>
      </div>
    </CustomerLayout>
  );
}
