import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { WifiOff } from 'lucide-react';
import { AuthProvider } from './context/AuthContext';
import { LnctLogo } from './components/Logo';
import { BottomNav } from './components/BottomNav';
import { HomePage } from './pages/HomePage';
import { RouteDetailPage } from './pages/RouteDetailPage';
import { SharePage } from './pages/SharePage';
import { AdminPage } from './pages/AdminPage';

export default function App() {
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="min-h-screen flex flex-col bg-lnct-surface pb-20">
          {/* Top App Bar */}
          <header className="sticky top-0 z-40 bg-lnct-navy text-white shadow-md">
            <div className="max-w-2xl mx-auto px-4 h-14 flex items-center justify-between">
              <Link to="/" className="flex items-center gap-2.5">
                <LnctLogo className="w-9 h-9 shrink-0" />
                <div>
                  <span className="font-extrabold text-base tracking-tight block leading-none">
                    LNCT Bus Tracker
                  </span>
                  <span className="text-[11px] text-amber-300 font-semibold">
                    Bhopal &bull; Routes 1–30
                  </span>
                </div>
              </Link>
              <Link
                to="/share"
                className="px-3 py-1.5 rounded-xl bg-lnct-crimson text-white text-xs font-bold shadow hover:bg-red-700 transition"
              >
                Share Live
              </Link>
            </div>
          </header>

          {/* Offline Banner */}
          {!online && (
            <div className="bg-amber-500 text-white text-xs font-bold py-2 px-4 text-center flex items-center justify-center gap-2">
              <WifiOff className="w-4 h-4" />
              You are offline. Live bus updates paused until connection returns.
            </div>
          )}

          {/* Main Content */}
          <main className="flex-1 max-w-2xl w-full mx-auto px-3.5 py-4">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/route/:number" element={<RouteDetailPage />} />
              <Route path="/share" element={<SharePage />} />
              <Route path="/admin" element={<AdminPage />} />
            </Routes>
          </main>

          <BottomNav />
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}
