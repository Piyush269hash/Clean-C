import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth, type UserRole } from './context/AuthContext';
import { Spinner } from './components/ui';
import { LoginPage } from './pages/auth/LoginPage';
import { CustomerHomePage } from './pages/customer/CustomerHomePage';
import { BookOrderPage } from './pages/customer/BookOrderPage';
import { CustomerOrdersPage } from './pages/customer/CustomerOrdersPage';
import { CustomerOrderDetailPage } from './pages/customer/CustomerOrderDetailPage';
import {
  CustomerProfilePage,
  CustomerSupportPage,
} from './pages/customer/CustomerProfileAndSupportPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminOrdersPage, AdminOrderDetailPage } from './pages/admin/AdminOrdersPages';
import {
  AdminEmployeesPage,
  AdminPairsPage,
  AdminMapPage,
  AdminPricingPage,
  AdminGenericListPage,
} from './pages/admin/AdminOperationsPages';
import {
  DriverDashboardPage,
  DriverAttendancePage,
  DriverProfilePage,
} from './pages/driver/DriverPages';
import {
  WasherDashboardPage,
  WasherAttendancePage,
  WasherProfilePage,
} from './pages/washer/WasherPages';

function ProtectedRoute({
  roles,
  children,
}: {
  roles: UserRole[];
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner label="Checking session..." />;
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          {/* Customer Routes */}
          <Route path="/" element={<CustomerHomePage />} />
          <Route path="/book" element={<ProtectedRoute roles={['CUSTOMER']}><BookOrderPage /></ProtectedRoute>} />
          <Route path="/orders" element={<ProtectedRoute roles={['CUSTOMER']}><CustomerOrdersPage /></ProtectedRoute>} />
          <Route path="/orders/:id" element={<ProtectedRoute roles={['CUSTOMER']}><CustomerOrderDetailPage /></ProtectedRoute>} />
          <Route path="/profile" element={<ProtectedRoute roles={['CUSTOMER']}><CustomerProfilePage /></ProtectedRoute>} />
          <Route path="/support" element={<ProtectedRoute roles={['CUSTOMER']}><CustomerSupportPage /></ProtectedRoute>} />

          {/* Admin Routes */}
          <Route path="/admin" element={<ProtectedRoute roles={['ADMIN']}><AdminDashboardPage /></ProtectedRoute>} />
          <Route path="/admin/orders" element={<ProtectedRoute roles={['ADMIN']}><AdminOrdersPage /></ProtectedRoute>} />
          <Route path="/admin/orders/:id" element={<ProtectedRoute roles={['ADMIN']}><AdminOrderDetailPage /></ProtectedRoute>} />
          <Route path="/admin/employees" element={<ProtectedRoute roles={['ADMIN']}><AdminEmployeesPage /></ProtectedRoute>} />
          <Route path="/admin/pairs" element={<ProtectedRoute roles={['ADMIN']}><AdminPairsPage /></ProtectedRoute>} />
          <Route path="/admin/map" element={<ProtectedRoute roles={['ADMIN']}><AdminMapPage /></ProtectedRoute>} />
          <Route path="/admin/pricing" element={<ProtectedRoute roles={['ADMIN']}><AdminPricingPage /></ProtectedRoute>} />
          <Route path="/admin/customers" element={<ProtectedRoute roles={['ADMIN']}><AdminGenericListPage title="Customers" endpoint="/api/v1/admin/customers" dataKey="customers" /></ProtectedRoute>} />
          <Route path="/admin/reviews" element={<ProtectedRoute roles={['ADMIN']}><AdminGenericListPage title="Customer Reviews" endpoint="/api/v1/admin/reviews" dataKey="reviews" /></ProtectedRoute>} />
          <Route path="/admin/complaints" element={<ProtectedRoute roles={['ADMIN']}><AdminGenericListPage title="Complaints" endpoint="/api/v1/admin/complaints" dataKey="complaints" /></ProtectedRoute>} />
          <Route path="/admin/payments" element={<ProtectedRoute roles={['ADMIN']}><AdminGenericListPage title="Payments & Refunds" endpoint="/api/v1/admin/payments-refunds" dataKey="payments" /></ProtectedRoute>} />
          <Route path="/admin/areas" element={<ProtectedRoute roles={['ADMIN']}><AdminGenericListPage title="Jaipur Service Areas" endpoint="/api/v1/admin/service-areas" dataKey="serviceAreas" /></ProtectedRoute>} />
          <Route path="/admin/slots" element={<ProtectedRoute roles={['ADMIN']}><AdminGenericListPage title="Time Slots & Capacity" endpoint="/api/v1/admin/slots" dataKey="slots" /></ProtectedRoute>} />
          <Route path="/admin/attendance" element={<ProtectedRoute roles={['ADMIN']}><AdminGenericListPage title="Employee Attendance" endpoint="/api/v1/admin/attendance" dataKey="attendance" /></ProtectedRoute>} />
          <Route path="/admin/audit-logs" element={<ProtectedRoute roles={['ADMIN']}><AdminGenericListPage title="Audit Logs" endpoint="/api/v1/admin/audit-logs" dataKey="logs" /></ProtectedRoute>} />
          <Route path="/admin/settings" element={<ProtectedRoute roles={['ADMIN']}><AdminGenericListPage title="General Settings" endpoint="/api/v1/admin/settings" dataKey="settings" /></ProtectedRoute>} />

          {/* Driver Routes (Hindi) */}
          <Route path="/driver" element={<ProtectedRoute roles={['DRIVER']}><DriverDashboardPage /></ProtectedRoute>} />
          <Route path="/driver/attendance" element={<ProtectedRoute roles={['DRIVER']}><DriverAttendancePage /></ProtectedRoute>} />
          <Route path="/driver/profile" element={<ProtectedRoute roles={['DRIVER']}><DriverProfilePage /></ProtectedRoute>} />

          {/* Washer Routes (Hindi) */}
          <Route path="/washer" element={<ProtectedRoute roles={['WASHER']}><WasherDashboardPage /></ProtectedRoute>} />
          <Route path="/washer/attendance" element={<ProtectedRoute roles={['WASHER']}><WasherAttendancePage /></ProtectedRoute>} />
          <Route path="/washer/profile" element={<ProtectedRoute roles={['WASHER']}><WasherProfilePage /></ProtectedRoute>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
