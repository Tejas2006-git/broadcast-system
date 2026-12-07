import React, { createContext, useContext, useState, useEffect } from 'react';
import axios from 'axios';
import { BACKEND_URL } from '../utils/api';

// Use VITE_API_URL whenever configured (production Vercel -> Render), or when outside Vite dev mode.
// During local Vite dev without VITE_API_URL, relative /api requests use the Vite proxy -> http://127.0.0.1:5000.
if (typeof window !== 'undefined' && (import.meta.env.VITE_API_URL || !import.meta.env.DEV)) {
  axios.defaults.baseURL = BACKEND_URL;
}

const AuthContext = createContext(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('token'));
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (token) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
      verifyToken();
    } else {
      setLoading(false);
    }
  }, [token]);

  const verifyToken = async () => {
    try {
      const res = await axios.get('/api/auth/verify');
      if (res.data.success) {
        setUser(res.data.user);
      } else {
        logout();
      }
    } catch {
      logout();
    } finally {
      setLoading(false);
    }
  };

  const login = async (username, password) => {
    try {
      const res = await axios.post('/api/auth/login', { username, password });
      if (res.data?.success) {
        const { token: newToken, user: userData } = res.data;
        setToken(newToken);
        setUser(userData);
        localStorage.setItem('token', newToken);
        axios.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
        return { success: true };
      }
      return { success: false, message: res.data?.message || 'Login failed' };
    } catch (err) {
      if (err.response) {
        const { status, data } = err.response;
        if (data?.message) {
          return { success: false, message: data.message, status };
        }
        if (status === 404) {
          return {
            success: false,
            message: 'Login endpoint (/api/auth/login) not found on port 5000. Another application may be using port 5000.',
            status
          };
        }
        if (status === 502 || status === 504) {
          return {
            success: false,
            message: 'Connection error. Backend server on port 5000 is not responding. Please start backend/server.js.',
            status
          };
        }
        return { success: false, message: `Server returned error (HTTP ${status})`, status };
      }
      return {
        success: false,
        message: 'Connection error. Please check if the backend server is running on port 5000.'
      };
    }
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    localStorage.removeItem('token');
    delete axios.defaults.headers.common['Authorization'];
  };

  return (
    <AuthContext.Provider value={{ user, token, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};
