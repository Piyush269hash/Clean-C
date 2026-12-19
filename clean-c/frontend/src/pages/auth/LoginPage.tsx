import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, Phone, ShieldCheck, Zap, UserCheck } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useAuth, type AuthUser } from '../../context/AuthContext';
import { AlertBanner, Button, Card, Input } from '../../components/ui';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'CUSTOMER' | 'STAFF'>('CUSTOMER');
  const [phone, setPhone] = useState('+919876543210');
  const [name, setName] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);

  const [identifier, setIdentifier] = useState('admin@cleanc.in');
  const [password, setPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ devOtp?: string }>('/api/v1/auth/customer/request-otp', {
        method: 'POST',
        body: JSON.stringify({ phone, name: name || undefined }),
      });
      setOtpSent(true);
      if (res.devOtp) {
        setDevOtpHint(res.devOtp);
        setOtpCode(res.devOtp);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send OTP');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/v1/auth/customer/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ phone, code: otpCode, name: name || undefined }),
      });
      login(res.user);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid OTP');
    } finally {
      setLoading(false);
    }
  }

  async function handleStaffLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/v1/auth/staff/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      login(res.user);
      if (res.user.role === 'ADMIN') navigate('/admin');
      else if (res.user.role === 'DRIVER') navigate('/driver');
      else if (res.user.role === 'WASHER') navigate('/washer');
      else navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  async function quickDemoLogin(role: 'CUSTOMER' | 'ADMIN' | 'DRIVER' | 'WASHER') {
    setError(null);
    setLoading(true);
    try {
      if (role === 'CUSTOMER') {
        const otpRes = await apiFetch<{ devOtp?: string }>('/api/v1/auth/customer/request-otp', {
          method: 'POST',
          body: JSON.stringify({ phone: '+919876543210' }),
        });
        const res = await apiFetch<{ user: AuthUser }>('/api/v1/auth/customer/verify-otp', {
          method: 'POST',
          body: JSON.stringify({ phone: '+919876543210', code: otpRes.devOtp || '123456' }),
        });
        login(res.user);
        navigate('/');
      } else {
        const creds =
          role === 'ADMIN'
            ? { identifier: 'admin@cleanc.in', password: 'Admin@CleanC2026' }
            : role === 'DRIVER'
              ? { identifier: '+919000000101', password: 'Staff@CleanC2026' }
              : { identifier: '+919000000201', password: 'Staff@CleanC2026' };
        const res = await apiFetch<{ user: AuthUser }>('/api/v1/auth/staff/login', {
          method: 'POST',
          body: JSON.stringify(creds),
        });
        login(res.user);
        navigate(role === 'ADMIN' ? '/admin' : role === 'DRIVER' ? '/driver' : '/washer');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quick login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFBF8] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="h-13 w-13 rounded-2xl bg-[#174C3C] text-white flex items-center justify-center mx-auto shadow-sm">
            <Sparkles className="h-6 w-6" />
          </div>
          <h1 className="font-heading text-2xl font-bold text-[#174C3C]">Clean C</h1>
          <p className="text-sm text-[#849087]">Doorstep Laundry & Ironing • Jaipur</p>
        </div>

        {/* 1-Tap Quick Demo Access */}
        <Card className="p-4 bg-[#E7F4ED]/60 border-[#43A982]/25 space-y-2.5">
          <p className="text-xs font-semibold text-[#174C3C] flex items-center gap-1.5">
            <Zap className="h-3.5 w-3.5 text-[#43A982]" /> 1-Tap Demo Access (Dev Mode)
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="primary" disabled={loading} onClick={() => quickDemoLogin('CUSTOMER')}>
              <UserCheck className="h-3.5 w-3.5" /> Customer
            </Button>
            <Button size="sm" variant="secondary" disabled={loading} onClick={() => quickDemoLogin('ADMIN')}>
              <ShieldCheck className="h-3.5 w-3.5" /> Admin
            </Button>
            <Button size="sm" variant="outline" disabled={loading} onClick={() => quickDemoLogin('DRIVER')}>
              ड्राइवर भैया
            </Button>
            <Button size="sm" variant="outline" disabled={loading} onClick={() => quickDemoLogin('WASHER')}>
              वॉशर आंटी
            </Button>
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-2 bg-[#E7F4ED] p-1 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('CUSTOMER');
              setError(null);
            }}
            className={`py-2.5 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
              mode === 'CUSTOMER' ? 'bg-white text-[#174C3C] shadow-xs' : 'text-[#174C3C]/70 hover:text-[#174C3C]'
            }`}
          >
            Customer (OTP)
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('STAFF');
              setError(null);
            }}
            className={`py-2.5 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
              mode === 'STAFF' ? 'bg-white text-[#174C3C] shadow-xs' : 'text-[#174C3C]/70 hover:text-[#174C3C]'
            }`}
          >
            Staff & Admin
          </button>
        </div>

        <Card className="space-y-4">
          {error && <AlertBanner tone="error" message={error} />}

          {mode === 'CUSTOMER' ? (
            !otpSent ? (
              <form onSubmit={handleRequestOtp} className="space-y-4">
                <Input
                  label="Mobile Number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+919876543210"
                  required
                />
                <Input
                  label="Your Name (for new users)"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Priya Sharma"
                />
                <Button type="submit" size="lg" className="w-full" loading={loading}>
                  <Phone className="h-4 w-4" /> Send OTP
                </Button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                {devOtpHint && (
                  <AlertBanner
                    tone="info"
                    title="Development OTP Mode"
                    message={`Auto-filled dev OTP: ${devOtpHint} (disabled in production)`}
                  />
                )}
                <Input
                  label="Enter 6-digit OTP"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                  maxLength={6}
                  required
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1"
                    onClick={() => setOtpSent(false)}
                  >
                    Back
                  </Button>
                  <Button type="submit" className="flex-1" loading={loading}>
                    Verify & Login
                  </Button>
                </div>
              </form>
            )
          ) : (
            <form onSubmit={handleStaffLogin} className="space-y-4">
              <Input
                label="Phone or Email"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="admin@cleanc.in or +91..."
                required
              />
              <Input
                label="Password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
              <Button type="submit" size="lg" className="w-full" loading={loading}>
                <ShieldCheck className="h-4 w-4" /> Sign In
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
