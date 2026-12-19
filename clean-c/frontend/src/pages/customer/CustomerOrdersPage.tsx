import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CustomerLayout } from '../../layouts/CustomerLayout';
import { Badge, Button, Card, EmptyState, Spinner } from '../../components/ui';
import { apiFetch } from '../../lib/api';

interface OrderSummary {
  id: string;
  orderNumber: string;
  serviceType: string;
  status: string;
  totalGarmentCount: number;
  finalAmountInr: number;
  createdAt: string;
  address: { areaName: string };
}

export function CustomerOrdersPage() {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ orders: OrderSummary[] }>('/api/v1/customer/orders')
      .then((res) => setOrders(res.orders))
      .finally(() => setLoading(false));
  }, []);

  return (
    <CustomerLayout>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="font-heading text-xl font-bold text-[#174C3C]">My Orders</h1>
          <Link to="/book">
            <Button size="sm">New Booking</Button>
          </Link>
        </div>

        {loading ? (
          <Spinner />
        ) : orders.length === 0 ? (
          <EmptyState
            title="No orders yet"
            description="Book your first doorstep wash or iron service in Jaipur."
            action={
              <Link to="/book">
                <Button>Book Now</Button>
              </Link>
            }
          />
        ) : (
          <div className="space-y-3">
            {orders.map((o) => (
              <Link key={o.id} to={`/orders/${o.id}`} className="block">
                <Card className="hover:border-[#43A982] transition-colors flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm text-[#202923]">
                      {o.orderNumber} • {o.serviceType.replaceAll('_', ' ')}
                    </p>
                    <p className="text-xs text-[#849087] mt-0.5">
                      {o.totalGarmentCount} clothes • {o.address?.areaName} •{' '}
                      {new Date(o.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="text-right space-y-1">
                    <Badge tone={o.status === 'COMPLETED' ? 'green' : o.status === 'CANCELLED' ? 'red' : 'mint'}>
                      {o.status}
                    </Badge>
                    <p className="text-sm font-bold text-[#174C3C]">₹{o.finalAmountInr}</p>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}
