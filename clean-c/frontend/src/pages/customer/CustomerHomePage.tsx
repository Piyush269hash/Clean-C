import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Zap, Shirt, Sparkles, Layers, MapPin, ArrowRight, Clock, ChevronRight } from 'lucide-react';
import { CustomerLayout } from '../../layouts/CustomerLayout';
import { Badge, Button, Card } from '../../components/ui';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';

const SERVICES = [
  {
    id: 'INSTANT_IRON',
    title: 'Instant Iron',
    subtitle: 'In 30 minutes, a washer aunty will be at your doorstep.',
    badge: 'Priority • 30m',
    icon: Zap,
    cta: 'Book Instant',
  },
  {
    id: 'WASH_IRON_COMBO',
    title: 'Wash + Iron Combo',
    subtitle: 'Save 20% on combined washing & crisp ironing.',
    badge: '20% Off',
    icon: Layers,
    cta: 'Book Combo',
  },
  {
    id: 'ONLY_WASH',
    title: 'Only Wash',
    subtitle: 'Doorstep machine or hand wash (when enabled).',
    badge: 'From ₹11',
    icon: Sparkles,
    cta: 'Book Wash',
  },
  {
    id: 'ONLY_IRON',
    title: 'Only Iron',
    subtitle: 'Scheduled doorstep steam & dry ironing.',
    badge: 'From ₹10',
    icon: Shirt,
    cta: 'Book Iron',
  },
];

export function CustomerHomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [areas, setAreas] = useState<Array<{ id: string; name: string }>>([]);
  const [activeOrder, setActiveOrder] = useState<{
    id: string;
    orderNumber: string;
    status: string;
    serviceType: string;
    finalAmountInr: number;
  } | null>(null);

  useEffect(() => {
    apiFetch<{ serviceAreas: Array<{ id: string; name: string }> }>('/api/v1/customer/catalog/service-areas')
      .then((res) => setAreas(res.serviceAreas))
      .catch(() => {});

    if (user?.role === 'CUSTOMER') {
      apiFetch<{ orders: Array<{ id: string; orderNumber: string; status: string; serviceType: string; finalAmountInr: number }> }>(
        '/api/v1/customer/orders',
      )
        .then((res) => {
          const ongoing = res.orders.find(
            (o) => !['COMPLETED', 'CANCELLED', 'REFUNDED'].includes(o.status),
          );
          if (ongoing) setActiveOrder(ongoing);
        })
        .catch(() => {});
    }
  }, [user]);

  return (
    <CustomerLayout>
      <div className="space-y-6">
        <Card className="bg-[#082B65] text-white border-none shadow-md overflow-hidden">
          <div className="grid items-center gap-4 md:grid-cols-[1fr_auto]">
            <div className="space-y-3">
              <Badge tone="mint">Jaipur Doorstep Service</Badge>
              <h1 className="font-heading text-2xl md:text-3xl font-bold leading-snug">
                {user ? `Hi ${user.name.split(' ')[0]},` : 'Fresh clothes,'} cared for at your doorstep.
              </h1>
              <p className="text-sm text-white/80 max-w-xl">
                Book a trusted Driver Bhaiya &amp; Washer Aunty pair right at your home.
                Open 10:00 AM – 6:00 PM (Break: 12:00 PM – 1:00 PM).
              </p>
              <div className="pt-2 flex flex-wrap gap-3">
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => navigate('/book?service=INSTANT_IRON')}
                >
                  <Zap className="h-4 w-4" /> Instant Iron (30m)
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  className="bg-white text-[#082B65] border-white hover:bg-[#EAF4FF]"
                  onClick={() => navigate('/book')}
                >
                  Schedule Service <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <img
              src="/washer-aunty-avatar.png"
              alt="Clean C Washer Aunty holding her laundry kit bag"
              className="block h-44 w-36 mx-auto object-contain object-bottom md:h-56 md:w-40 md:mx-0 lg:h-64 lg:w-44"
            />
          </div>
        </Card>

        {activeOrder && (
          <Link to={`/orders/${activeOrder.id}`} className="block">
            <Card className="bg-[#EAF4FF] border-[#0878E8] hover:shadow-md transition-all flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-[#082B65] uppercase tracking-wide">
                  Active Order • Tap to Track
                </p>
                <p className="font-heading font-bold text-base text-[#12223D]">
                  {activeOrder.orderNumber} ({activeOrder.serviceType.replaceAll('_', ' ')})
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="green">{activeOrder.status}</Badge>
                <ChevronRight className="h-5 w-5 text-[#082B65]" />
              </div>
            </Card>
          </Link>
        )}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-lg font-bold text-[#12223D]">Quick Book a Service</h2>
            <span className="text-xs text-[#6F809C]">Tap any card to start</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {SERVICES.map((svc) => {
              const Icon = svc.icon;
              return (
                <Link
                  key={svc.id}
                  to={`/book?service=${svc.id}`}
                  className="group block bg-white rounded-2xl border border-[#12223D]/10 p-4.5 shadow-2xs hover:border-[#0878E8] hover:shadow-md transition-all duration-150 active:scale-[0.99]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="h-11 w-11 rounded-xl bg-[#EAF4FF] text-[#082B65] group-hover:bg-[#082B65] group-hover:text-white transition-colors flex items-center justify-center">
                      <Icon className="h-5 w-5" />
                    </div>
                    <Badge tone="mint">{svc.badge}</Badge>
                  </div>
                  <h3 className="font-heading font-bold text-base mt-3.5 text-[#12223D]">
                    {svc.title}
                  </h3>
                  <p className="text-xs text-[#6F809C] mt-1">{svc.subtitle}</p>
                  <div className="mt-3 pt-2.5 border-t border-[#12223D]/6 flex items-center justify-between text-xs font-semibold text-[#082B65]">
                    <span>{svc.cta}</span>
                    <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        <Card className="space-y-3">
          <div className="flex items-center gap-2 text-[#082B65]">
            <MapPin className="h-4 w-4" />
            <h2 className="font-heading font-semibold text-base">Active Jaipur Service Areas</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {areas.map((a) => (
              <Badge key={a.id} tone="neutral">
                {a.name}
              </Badge>
            ))}
          </div>
          <p className="text-xs text-[#6F809C] flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" /> Booking fee is waived automatically when you book more than 20 clothes.
          </p>
        </Card>
      </div>
    </CustomerLayout>
  );
}
