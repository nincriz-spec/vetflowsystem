import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Loading from './components/Loading.jsx';
import { homePathFor, useAuth } from './context/AuthContext.jsx';

import AuthLayout from './layouts/AuthLayout.jsx';
import ClinicLayout from './layouts/ClinicLayout.jsx';
import AdminLayout from './layouts/AdminLayout.jsx';

import Login from './pages/auth/Login.jsx';
import ForgotPassword from './pages/auth/ForgotPassword.jsx';
import UpdatePassword from './pages/auth/UpdatePassword.jsx';
import ClinicDashboard from './pages/clinic/Dashboard.jsx';
import ClinicStaff from './pages/clinic/Staff.jsx';
import ClinicSettings from './pages/clinic/Settings.jsx';
import ClinicSubscription from './pages/clinic/Subscription.jsx';
import ClinicAppointments from './pages/clinic/Appointments.jsx';
import ClinicQueue from './pages/clinic/Queue.jsx';
import QueueDisplay from './pages/QueueDisplay.jsx';
import ClinicCustomers from './pages/clinic/Customers.jsx';
import CustomerDetail from './pages/clinic/CustomerDetail.jsx';
import ClinicServices from './pages/clinic/Services.jsx';
import ClinicPetDetail from './pages/clinic/PetDetail.jsx';
import ClinicBilling from './pages/clinic/ClinicBilling.jsx';
import ClinicReminders from './pages/clinic/Reminders.jsx';
import ClinicInventory from './pages/clinic/Inventory.jsx';
import ClinicReports from './pages/clinic/Reports.jsx';
import InventoryItem from './pages/clinic/InventoryItem.jsx';
import ClinicInvoice from './pages/clinic/ClinicInvoice.jsx';
import ClinicBillingPrint from './pages/ClinicBillingPrint.jsx';
import PetDocumentPrint from './pages/PetDocumentPrint.jsx';
import DoorQrPrint from './pages/DoorQrPrint.jsx';
import PetTagPrint from './pages/PetTagPrint.jsx';
import { MedLabelPrint, ThanksPrint } from './pages/PrintExtras.jsx';
import CashClosing from './pages/clinic/CashClosing.jsx';
import Boarding from './pages/clinic/Boarding.jsx';
import Admitted from './pages/clinic/Admitted.jsx';
import Restock from './pages/clinic/Restock.jsx';
import CustomerHome from './pages/customer/Home.jsx';
import AdminClinics from './pages/admin/Clinics.jsx';
import ClinicDetail from './pages/admin/ClinicDetail.jsx';
import AdminBilling from './pages/admin/Billing.jsx';
import InvoiceDetail from './pages/admin/InvoiceDetail.jsx';
import AdminReports from './pages/admin/Reports.jsx';
import AdminSettings from './pages/admin/Settings.jsx';
import BillingPrint from './pages/BillingPrint.jsx';
import NotFound from './pages/NotFound.jsx';

// Sends a signed-in person to the area they belong in.
function RoleRedirect() {
  const auth = useAuth();
  if (auth.loading) return <Loading />;
  return <Navigate to={homePathFor(auth)} replace />;
}

export default function App() {
  return (
    <Routes>
      {/* No front page: the address opens the staff login. */}
      <Route index element={<Navigate to="/login" replace />} />

      {/* Sign in, sign up, password reset */}
      <Route element={<AuthLayout />}>
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Navigate to="/login" replace />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="update-password" element={<UpdatePassword />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route path="app" element={<RoleRedirect />} />

        {/* Printable VETFLOW invoices and receipts (the database decides who may read them) */}
        <Route path="print/invoice/:invoiceId" element={<BillingPrint />} />
        <Route path="print/invoice/:invoiceId/receipt/:paymentId" element={<BillingPrint />} />
        <Route path="print/clinic-invoice/:invoiceId" element={<ClinicBillingPrint />} />
        <Route path="print/clinic-invoice/:invoiceId/receipt/:paymentId" element={<ClinicBillingPrint />} />
        <Route path="print/pet/:petId/:doc" element={<PetDocumentPrint />} />
        <Route path="print/pet-tag/:petId" element={<PetTagPrint />} />
        <Route path="print/door-qr" element={<DoorQrPrint />} />
        <Route path="print/thanks/:petId" element={<ThanksPrint />} />
        <Route path="print/med-label/:medId" element={<MedLabelPrint />} />

        {/* Signed in but not clinic staff: VETFLOW is staff-only */}
        <Route path="portal" element={<CustomerHome />} />
      </Route>

      {/* Clinic management portal: staff only */}
      <Route element={<ProtectedRoute require="staff" />}>
        <Route path="clinic" element={<ClinicLayout />}>
          <Route index element={<ClinicDashboard />} />
          <Route path="staff" element={<ClinicStaff />} />
          <Route path="settings" element={<ClinicSettings />} />
          <Route path="closing" element={<CashClosing />} />
          <Route path="boarding" element={<Boarding />} />
          <Route path="admitted" element={<Admitted />} />
          <Route path="restock" element={<Restock />} />
          <Route path="subscription" element={<ClinicSubscription />} />
          <Route path="appointments" element={<ClinicAppointments />} />
          <Route path="queue" element={<ClinicQueue />} />
          <Route path="customers" element={<ClinicCustomers />} />
          <Route path="customers/:customerId" element={<CustomerDetail />} />
          <Route path="pets/:petId" element={<ClinicPetDetail />} />
          <Route path="billing" element={<ClinicBilling />} />
          <Route path="reminders" element={<ClinicReminders />} />
          <Route path="inventory" element={<ClinicInventory />} />
          <Route path="reports" element={<ClinicReports />} />
          <Route path="inventory/:itemId" element={<InventoryItem />} />
          <Route path="billing/:invoiceId" element={<ClinicInvoice />} />
          <Route path="services" element={<ClinicServices />} />
        </Route>
        {/* Waiting-room TV screen for the queue */}
        <Route path="display/queue" element={<QueueDisplay />} />
      </Route>

      {/* VETFLOW Super Admin: platform operators only */}
      <Route element={<ProtectedRoute require="admin" />}>
        <Route path="admin" element={<AdminLayout />}>
          <Route index element={<AdminClinics />} />
          <Route path="clinics/:clinicId" element={<ClinicDetail />} />
          <Route path="billing" element={<AdminBilling />} />
          <Route path="billing/:invoiceId" element={<InvoiceDetail />} />
          <Route path="reports" element={<AdminReports />} />
          <Route path="settings" element={<AdminSettings />} />
        </Route>
      </Route>


      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
