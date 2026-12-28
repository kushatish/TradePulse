import useSession from '../hooks/useSession';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { FiActivity, FiLogOut, FiUser } from 'react-icons/fi';
import { logout, api } from '../services/api';
export default function Header() {
  const session = useSession();
  const navigate = useNavigate();
  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-50">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-8 py-4 flex flex-wrap items-center gap-5">
        <Link to="/" className="brand font-extrabold text-xl flex items-center gap-2">
          <span className="bg-blue-600 text-white p-2 rounded-xl">
            <FiActivity />
          </span>
          Trade<span className="text-blue-600 -ml-2">Pulse</span>
        </Link>
        <nav aria-label="Main navigation" className="flex gap-5 text-sm ml-auto sm:ml-6">
          <NavLink
            to="/"
            end
            className={({ isActive }) => (isActive ? 'text-blue-600 font-bold' : 'text-slate-500')}
          >
            Markets
          </NavLink>
          <NavLink
            to="/dashboard"
            className={({ isActive }) => (isActive ? 'text-blue-600 font-bold' : 'text-slate-500')}
          >
            Workspace
          </NavLink>
        </nav>
        <span className="tag hidden md:inline ml-auto">PAPER TRADING</span>
        <div className="flex items-center gap-3 sm:ml-auto md:ml-0">
          <button
            type="button"
            className="tag"
            onClick={() => {
              const dark = document.documentElement.classList.toggle('night');
              localStorage.setItem('tp-theme', dark ? 'night' : 'day');
            }}
          >
            Toggle theme
          </button>
          {session ? (
            <>
              <Link to="/profile" className="text-sm flex gap-2 items-center">
                <FiUser />
                {session.username}
              </Link>
              <button
                aria-label="Sign out"
                title="Sign out"
                onClick={() => {
                  api('/user/logout', { method: 'POST' }).catch(() => {});
                  logout();
                  navigate('/');
                }}
                className="text-slate-500"
              >
                <FiLogOut />
              </button>
            </>
          ) : (
            <Link to="/login" className="btn">
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
