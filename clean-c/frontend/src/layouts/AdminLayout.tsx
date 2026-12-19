import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ClipboardList,
  Users,
  Link2,
  MapPin,
  CreditCard,
  Tag,
  Map,
  Clock,
  CalendarCheck,
  AlertTriangle,
  Star,
  FileText,
  Settings,
  LogOut,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const ADMIN_NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/admin/orders', label: 'All Orders', icon: ClipboardList },
  { to: '/admin/employees', label: 'Employees', icon: Users },
  { to: '/admin/pairs', label: 'Pairs', icon: Link2 },
  { to: '/admin/map', label: 'Live Map', icon: Map },
  { to: '/admin/customers', label: 'Customers', icon: Users },
  { to: '/admin/reviews', label: 'Reviews', icon: Star },
  { to: '/admin/complaints', label: 'Complaints & Issues', icon: AlertTriangle },
  { to: '/admin/payments', label: 'Payments & Refunds', icon: CreditCard },
  { to: '/admin/pricing', label: 'Pricing Config', icon: Tag },
  { to: '/admin/areas', label: 'Service Areas', icon: MapPin },
  { to: '/admin/slots', label: 'Slots & Capacity', icon: Clock },
  { to: '/admin/attendance', label: 'Attendance', icon: CalendarCheck },
  { to: '/admin/audit-logs', label: 'Audit Logs', icon: FileText },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
];

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[#FAFBF8] flex">
      <aside className="w-64 bg-[#174C3C] text-white hidden lg:flex flex-col shrink-0">
        <div className="p-5 border-b border-white/10 flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-[#43A982] flex items-center justify-center">
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="font-heading font-bold text-base">Clean C Admin</p>
            <p className="text-xs text-white/70">Jaipur Operations</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                  active ? 'bg-[#43A982] text-white' : 'text-white/80 hover:bg-white/10'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10">
          <p className="text-xs text-white/70 truncate">{user?.name}</p>
          <button
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            className="mt-2 flex items-center gap-2 text-xs text-white/80 hover:text-white cursor-pointer"
          >
            <LogOut className="h-4 w-4" /> Logout
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden bg-[#174C3C] text-white px-4 py-3 flex items-center justify-between">
          <span className="font-heading font-bold">Clean C Admin</span>
          <button
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            className="text-xs flex items-center gap-1"
          >
            <LogOut className="h-4 w-4" /> Logout
          </button>
        </header>
        <main className="p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
