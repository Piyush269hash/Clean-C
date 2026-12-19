import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Home, CalendarCheck, User, LogOut, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function EmployeeHindiLayout({
  roleLabel,
  basePath,
  children,
}: {
  roleLabel: string;
  basePath: '/driver' | '/washer';
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const navItems = [
    { to: basePath, label: 'आज के ऑर्डर', icon: Home },
    { to: `${basePath}/attendance`, label: 'हाज़िरी', icon: CalendarCheck },
    { to: `${basePath}/profile`, label: 'प्रोफ़ाइल', icon: User },
  ];

  return (
    <div className="min-h-screen bg-[#F7FAFE] pb-20">
      <header className="sticky top-0 z-30 bg-[#082B65] text-white px-4 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-xl bg-[#0878E8] flex items-center justify-center">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <p className="font-heading font-bold text-sm leading-tight">Clean C — {roleLabel}</p>
            <p className="text-[11px] text-white/80">{user?.name}</p>
          </div>
        </div>
        <button
          onClick={async () => {
            await logout();
            navigate('/login');
          }}
          className="text-xs bg-white/10 px-3 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" /> बाहर निकलें
        </button>
      </header>

      <main className="max-w-lg mx-auto px-4 py-5">{children}</main>

      <nav className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#12223D]/10 flex justify-around py-2">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center gap-0.5 px-3 py-1 text-xs font-medium ${
                active ? 'text-[#082B65]' : 'text-[#6F809C]'
              }`}
            >
              <Icon className="h-5 w-5" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
