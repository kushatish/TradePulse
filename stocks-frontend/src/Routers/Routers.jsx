import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import useSession from '../hooks/useSession';
const Login = lazy(() => import('../components/Login'));
const Signup = lazy(() => import('../components/Signup'));
const Register = lazy(() => import('../components/Register'));
const Home = lazy(() => import('../components/Home'));
const Profile = lazy(() => import('../components/Profile'));
const Dashboard = lazy(() => import('../components/Dashboard'));
const StockProfile = lazy(() => import('../components/StockProfile'));
const SuccessPage = lazy(() => import('../components/SuccessPage'));
function Protected({ children }) {
  const location = useLocation();
  const session = useSession();
  return session ? children : <Navigate to="/login" state={{ from: location.pathname }} replace />;
}
export default function Routers() {
  return (
    <Suspense
      fallback={
        <div className="loading" role="status">
          Loading…
        </div>
      }
    >
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/home" element={<Navigate to="/" replace />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/register" element={<Register />} />
        <Route path="/stock/:stockSymbol" element={<StockProfile />} />
        <Route
          path="/dashboard/*"
          element={
            <Protected>
              <Dashboard />
            </Protected>
          }
        />
        <Route
          path="/profile"
          element={
            <Protected>
              <Profile />
            </Protected>
          }
        />
        <Route
          path="/success"
          element={
            <Protected>
              <SuccessPage />
            </Protected>
          }
        />
        <Route
          path="*"
          element={
            <div className="container empty">
              <h1>Page not found</h1>
              <a className="btn mt-6" href="/">
                Return to markets
              </a>
            </div>
          }
        />
      </Routes>
    </Suspense>
  );
}
