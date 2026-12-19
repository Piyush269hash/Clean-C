import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Home, PlusCircle, ClipboardList, User, HelpCircle, LogOut, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function CustomerLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const navItems = [
    { to: '/', label: 'Home', icon: Home },
    { to: '/book', label: 'Book', icon: PlusCircle },
    { to: '/orders', label: 'Orders', icon: ClipboardList },
    { to: '/support', label: 'Support', icon: HelpCircle },
    { to: '/profile', label: 'Profile', icon: User },
  ];

  return (
    <div className="min-h-screen bg-[#F7FAFE] pb-20 md:pb-8">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[#12223D]/8">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#082B65] flex items-center justify-center text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <span className="font-heading font-bold text-lg text-[#082B65]">Clean C</span>
              <span className="hidden sm:inline-block ml-2 text-xs bg-[#EAF4FF] text-[#082B65] px-2 py-0.5 rounded-full font-medium">
                Jaipur
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const active = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                    active ? 'bg-[#EAF4FF] text-[#082B65]' : 'text-[#6F809C] hover:text-[#12223D]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-3">
            {user ? (
              <button
                onClick={async () => {
                  await logout();
                  navigate('/login');
                }}
                className="text-xs font-medium text-[#6F809C] hover:text-red-600 flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            ) : (
              <Link
                to="/login"
                className="text-sm font-medium bg-[#082B65] text-white px-4 py-2 rounded-xl"
              >
                Login
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6">{children}</main>

      {/* Mobile bottom nav */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#12223D]/10 flex justify-around py-2">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] font-medium ${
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
