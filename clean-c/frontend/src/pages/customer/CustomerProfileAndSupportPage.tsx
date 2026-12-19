import React, { useEffect, useState } from 'react';
import { CustomerLayout } from '../../layouts/CustomerLayout';
import { AlertBanner, Badge, Button, Card, Input, Spinner } from '../../components/ui';
import { apiFetch } from '../../lib/api';

export function CustomerProfilePage() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notifications, setNotifications] = useState<Array<{ id: string; title: string; message: string; createdAt: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ profile: { name: string; phone: string; email: string | null } }>('/api/v1/customer/profile'),
      apiFetch<{ notifications: Array<{ id: string; title: string; message: string; createdAt: string }> }>('/api/v1/customer/notifications'),
    ])
      .then(([p, n]) => {
        setName(p.profile.name);
        setPhone(p.profile.phone);
        setEmail(p.profile.email || '');
        setNotifications(n.notifications);
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/customer/profile', {
      method: 'PATCH',
      body: JSON.stringify({ name, email: email || null }),
    });
    setSaved(true);
  }

  if (loading) return <CustomerLayout><Spinner /></CustomerLayout>;

  return (
    <CustomerLayout>
      <div className="space-y-5">
        <h1 className="font-heading text-xl font-bold text-[#082B65]">My Profile</h1>
        {saved && <AlertBanner tone="success" message="Profile updated successfully." />}
        <Card>
          <form onSubmit={handleSave} className="space-y-4">
            <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} required />
            <Input label="Phone" value={phone} disabled />
            <Input label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Button type="submit">Save Changes</Button>
          </form>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-heading font-semibold text-base">Notifications</h2>
          {notifications.length === 0 ? (
            <p className="text-sm text-[#6F809C]">No notifications yet.</p>
          ) : (
            <div className="space-y-2">
              {notifications.map((n) => (
                <div key={n.id} className="p-3 rounded-xl bg-[#F7FAFE] border border-[#12223D]/8 text-sm">
                  <div className="flex justify-between">
                    <span className="font-semibold">{n.title}</span>
                    <Badge tone="mint">{new Date(n.createdAt).toLocaleDateString()}</Badge>
                  </div>
                  <p className="text-xs text-[#6F809C] mt-1">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </CustomerLayout>
  );
}

export function CustomerSupportPage() {
  const [complaints, setComplaints] = useState<Array<{ id: string; category: string; description: string; status: string; adminDecision: string | null; order: { orderNumber: string } }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ complaints: typeof complaints }>('/api/v1/customer/complaints')
      .then((res) => setComplaints(res.complaints))
      .finally(() => setLoading(false));
  }, []);

  return (
    <CustomerLayout>
      <div className="space-y-4">
        <h1 className="font-heading text-xl font-bold text-[#082B65]">Support & Complaints</h1>
        <AlertBanner
          tone="info"
          message="To report an issue for a specific order, open the order from My Orders and submit a ticket within 6 hours of completion."
        />
        {loading ? (
          <Spinner />
        ) : complaints.length === 0 ? (
          <Card><p className="text-sm text-[#6F809C]">No support tickets found.</p></Card>
        ) : (
          <div className="space-y-3">
            {complaints.map((c) => (
              <Card key={c.id} className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="font-semibold">{c.order.orderNumber} • {c.category}</span>
                  <Badge tone={c.status === 'RESOLVED' ? 'green' : 'amber'}>{c.status}</Badge>
                </div>
                <p className="text-[#6F809C]">{c.description}</p>
                {c.adminDecision && <p className="text-xs text-[#082B65]">Decision: {c.adminDecision}</p>}
              </Card>
            ))}
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}
