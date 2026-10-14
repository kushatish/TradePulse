import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { FiPieChart, FiList, FiCreditCard } from 'react-icons/fi';
import MyOrders from './MyOrders';
import Wallet from './Wallet';
import Portfolio from './Portfolio';
export default function Dashboard() {
  return (
    <div className="container">
      <div className="mb-7">
        <p className="eyebrow">Your workspace</p>
        <h1>Stay on top of every move.</h1>
      </div>
      <div className="grid lg:grid-cols-[190px_1fr] gap-6">
        <nav aria-label="Workspace navigation" className="flex lg:flex-col gap-2 overflow-x-auto">
          {[
            ['portfolio', 'Portfolio', FiPieChart],
            ['orders', 'Orders', FiList],
            ['wallet', 'Wallet', FiCreditCard],
          ].map(([path, label, Icon]) => (
            <NavLink
              key={path}
              to={`/dashboard/${path}`}
              className={({ isActive }) =>
                `flex gap-3 items-center px-4 py-3 rounded-xl text-sm whitespace-nowrap ${isActive ? 'bg-blue-600 text-white font-bold' : 'text-slate-500 hover:bg-white'}`
              }
            >
              <Icon />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="min-w-0">
          <Routes>
            <Route index element={<Navigate to="portfolio" replace />} />
            <Route path="portfolio" element={<Portfolio />} />
            <Route path="orders" element={<MyOrders />} />
            <Route path="wallet" element={<Wallet />} />
            <Route path="*" element={<Navigate to="/dashboard/portfolio" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}
