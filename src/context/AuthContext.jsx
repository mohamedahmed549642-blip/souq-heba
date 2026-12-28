import React, { useState, useEffect, createContext, useContext } from 'react';
import { supabase, isSupabaseConfigured } from '../supabaseClient';

// The account that gets admin access (override with VITE_ADMIN_EMAIL at build time)
export const ADMIN_EMAIL = (import.meta.env.VITE_ADMIN_EMAIL || 'admin@souqheba.com').toLowerCase();
// Customer-service account: admin portal access restricted to the Orders tab
export const CS_EMAIL = (import.meta.env.VITE_CS_EMAIL || 'cs@souqheba.com').toLowerCase();

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      console.warn('Supabase is not configured — login will be unavailable.');
      setAuthLoading(false);
      return undefined;
    }

    // Restore any existing session on mount
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setAuthLoading(false);
    }).catch((err) => {
      console.warn('Could not restore session:', err);
      setAuthLoading(false);
    });

    // React to login/logout events (other tabs, token refresh, etc.)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      setAuthLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const isAdminUser = Boolean(user && user.email && user.email.toLowerCase() === ADMIN_EMAIL);
  const isCsUser = Boolean(user && user.email && user.email.toLowerCase() === CS_EMAIL);
  // Which staff role this signed-in account carries: 'admin' | 'cs' | null
  const userRole = isAdminUser ? 'admin' : (isCsUser ? 'cs' : null);

  // Translate Supabase auth errors to Arabic messages
  const getAuthErrorMessage = (err) => {
    const message = err?.message || '';
    const status = err?.status || 0;
    switch (true) {
      case message.includes('Invalid login credentials'):
        return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
      case message.includes('Email not confirmed'):
        return 'لم يتم تأكيد البريد الإلكتروني بعد — تحقق من بريدك الوارد.';
      case message.includes('Email address') && message.includes('invalid'):
        return 'البريد الإلكتروني غير صالح.';
      case message.includes('User already registered') || message.includes('already been registered'):
        return 'هذا البريد الإلكتروني مسجل بالفعل — سجل الدخول بدلاً من إنشاء حساب جديد.';
      case message.includes('at least 6 characters') || message.includes('Password should be'):
        return 'كلمة المرور ضعيفة — استخدم 6 أحرف على الأقل.';
      case message.includes('password') && message.includes('required'):
        return 'يرجى كتابة كلمة المرور.';
      case message.includes('signup requires a valid password') || message.includes('empty password'):
        return 'يرجى كتابة كلمة المرور.';
      case status === 422 || message.includes('Validation failed'):
        return 'بيانات التسجيل غير صالحة — تحقق من البريد وكلمة المرور.';
      case message.includes('fetch') || message.includes('network') || message.includes('Failed to fetch'):
        return 'فشل الاتصال بالشبكة — تحقق من الإنترنت وحاول مرة أخرى.';
      case status === 429:
        return 'محاولات كثيرة فاشلة — انتظر قليلاً ثم حاول مرة أخرى.';
      default:
        return message || 'حدث خطأ غير متوقع، حاول مرة أخرى.';
    }
  };

  const login = async (email, password) => {
    if (!isSupabaseConfigured) throw new Error('خدمة تسجيل الدخول غير متاحة حالياً.');
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password
    });
    if (error) throw error;
    return data.user;
  };

  const signup = async (name, email, password) => {
    if (!isSupabaseConfigured) throw new Error('خدمة تسجيل الدخول غير متاحة حالياً.');
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { name: name && name.trim() ? name.trim() : '' }
      }
    });
    if (error) throw error;
    return data.user;
  };

  const logout = async () => {
    if (!isSupabaseConfigured) return;
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        isAdminUser,
        isCsUser,
        userRole,
        isLoginModalOpen,
        setIsLoginModalOpen,
        login,
        signup,
        logout,
        getAuthErrorMessage
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
