import { NavLink } from 'react-router-dom';
import { Bus, Radio, ShieldCheck } from 'lucide-react';

export function BottomNav() {
  const linkClass = ({ isActive }) =>
    `flex-1 flex flex-col items-center justify-center py-2.5 gap-0.5 text-xs font-semibold transition ${
      isActive ? 'text-lnct-navy' : 'text-slate-500 hover:text-slate-800'
    }`;

  return (
    <nav
      aria-label="Primary Navigation"
      className="fixed bottom-0 inset-x-0 z-50 bg-white border-t border-slate-200 shadow-lg pb-safe"
    >
      <div className="max-w-2xl mx-auto flex">
        <NavLink to="/" end className={linkClass}>
          {({ isActive }) => (
            <>
              <Bus className={`w-5 h-5 ${isActive ? 'text-lnct-crimson' : ''}`} />
              <span>All Buses</span>
            </>
          )}
        </NavLink>
        <NavLink to="/share" className={linkClass}>
          {({ isActive }) => (
            <>
              <Radio className={`w-5 h-5 ${isActive ? 'text-lnct-crimson' : ''}`} />
              <span>I&apos;m on Bus</span>
            </>
          )}
        </NavLink>
        <NavLink to="/admin" className={linkClass}>
          {({ isActive }) => (
            <>
              <ShieldCheck className={`w-5 h-5 ${isActive ? 'text-lnct-crimson' : ''}`} />
              <span>Admin</span>
            </>
          )}
        </NavLink>
      </div>
    </nav>
  );
}
