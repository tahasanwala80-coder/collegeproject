import { createContext, useContext, useState, useEffect } from 'react';
import { apiFetch } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('lnct_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem('lnct_token'));

  useEffect(() => {
    if (!token) return;
    apiFetch('/api/auth/me')
      .then((res) => {
        setUser(res.user);
        localStorage.setItem('lnct_user', JSON.stringify(res.user));
      })
      .catch(() => {
        logout();
      });
  }, []);

  function saveAuth(nextToken, nextUser) {
    localStorage.setItem('lnct_token', nextToken);
    localStorage.setItem('lnct_user', JSON.stringify(nextUser));
    setToken(nextToken);
    setUser(nextUser);
  }

  async function loginStudent(collegeId) {
    const res = await apiFetch('/api/auth/student', {
      method: 'POST',
      body: JSON.stringify({ college_id: collegeId }),
    });
    saveAuth(res.token, res.user);
    return res.user;
  }

  async function loginAdmin(collegeId, password) {
    const res = await apiFetch('/api/auth/admin', {
      method: 'POST',
      body: JSON.stringify({ college_id: collegeId, password }),
    });
    saveAuth(res.token, res.user);
    return res.user;
  }

  function logout() {
    localStorage.removeItem('lnct_token');
    localStorage.removeItem('lnct_user');
    setToken(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, token, loginStudent, loginAdmin, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
