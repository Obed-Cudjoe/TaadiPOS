import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { useSession } from "./lib/session";
import type { Role } from "./db/db";
import { AppShell } from "./components/AppShell";
import { OwnerShell } from "./components/OwnerShell";
import { ChoosePasswordScreen, DeviceLimitScreen, LockedScreen, LoginScreen, PinScreen, Splash } from "./pages/app/Gate";
import { useDeviceStatus } from "./lib/devices";
import Sell from "./pages/app/Sell";
import { useApplyUpdateOnNavigate } from "./lib/pwa";

const Landing = lazy(() => import("./pages/Landing"));
const Admin = lazy(() => import("./pages/admin/Admin"));
const DemoStart = lazy(() => import("./pages/DemoStart"));
const Privacy = lazy(() => import("./pages/Privacy"));
const ReceiveStock = lazy(() => import("./pages/owner/ReceiveStock"));
const Products = lazy(() => import("./pages/app/Products"));
const Sales = lazy(() => import("./pages/app/Sales"));
const Reports = lazy(() => import("./pages/app/Reports"));
const Settings = lazy(() => import("./pages/app/Settings"));
const MyShift = lazy(() => import("./pages/app/MyShift"));
const Dashboard = lazy(() => import("./pages/owner/Dashboard"));
const Staff = lazy(() => import("./pages/owner/Staff"));
const Activity = lazy(() => import("./pages/owner/Activity"));

const Loading = () => <div className="grid h-full place-items-center p-10 text-navy-300">Loading…</div>;

/** Shop login → staff PIN → rent check. Then each role goes to its own area. */
function PosGate() {
  const { ready, mode, staff, rent, shop, pwState } = useSession();
  const device = useDeviceStatus();
  useApplyUpdateOnNavigate();
  if (!ready) return <Splash />;
  if (mode === "none" || !shop) return <LoginScreen />;
  if (mode === "cloud" && pwState === "required") return <ChoosePasswordScreen />;
  if (mode === "cloud" && device && !device.ok) return <DeviceLimitScreen status={device} />;
  if (!staff) return <PinScreen />;
  if (rent?.locked) return <LockedScreen />;
  return <Outlet />;
}

/** Owners & managers land on the Owner panel; cashiers go straight to the till. */
function RoleHome() {
  const { can } = useSession();
  return <Navigate to={can("manager") ? "/app/owner" : "/app/sell"} replace />;
}

function SellerLayout() {
  return <AppShell><Suspense fallback={<Loading />}><Outlet /></Suspense></AppShell>;
}
function OwnerLayout() {
  const { can } = useSession();
  if (!can("manager")) return <Navigate to="/app/sell" replace />;
  return <OwnerShell><Suspense fallback={<Loading />}><Outlet /></Suspense></OwnerShell>;
}
function RequireRole({ min, children }: { min: Role; children: ReactNode }) {
  const { can } = useSession();
  return can(min) ? <>{children}</> : <Navigate to="/app/owner" replace />;
}

export default function App() {
  return (
    <Suspense fallback={<Splash />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/app" element={<PosGate />}>
          <Route index element={<RoleHome />} />
          {/* Seller (cashier) area */}
          <Route element={<SellerLayout />}>
            <Route path="sell" element={<Sell />} />
            <Route path="shift" element={<MyShift />} />
          </Route>
          {/* Owner / manager panel */}
          <Route path="owner" element={<OwnerLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="sales" element={<Sales />} />
            <Route path="products" element={<Products />} />
            <Route path="receive" element={<ReceiveStock />} />
            <Route path="reports" element={<Reports />} />
            <Route path="staff" element={<Staff />} />
            <Route path="activity" element={<RequireRole min="owner"><Activity /></RequireRole>} />
            <Route path="settings" element={<RequireRole min="manager"><Settings /></RequireRole>} />
          </Route>
          <Route path="*" element={<RoleHome />} />
        </Route>
        <Route path="/demo" element={<DemoStart />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/admin/*" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
