import React, { useState, useEffect, createContext, useContext } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile
} from 'firebase/auth';
import { auth } from '../firebase';

// The account that gets admin access (override with VITE_ADMIN_EMAIL at build time)
export const ADMIN_EMAIL = (import.meta.env.VITE_ADMIN_EMAIL || 'admin@souqheba.com').toLowerCase();

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  useEffect(() => {
    if (!auth) {
      console.warn('Firebase Auth is not initialized — login will be unavailable.');
      setAuthLoading(false);
      return undefined;
    }
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
    });
    return unsubscribe;
  }, []);

  const isAdminUser = Boolean(user && user.email && user.email.toLowerCase() === ADMIN_EMAIL);

  // Translate Firebase auth error codes to Arabic messages
  const getAuthErrorMessage = (err) => {
    const code = err?.code || '';
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
      case 'auth/invalid-email':
        return 'البريد الإلكتروني غير صالح.';
      case 'auth/email-already-in-use':
        return 'هذا البريد الإلكتروني مسجل بالفعل — سجل الدخول بدلاً من إنشاء حساب جديد.';
      case 'auth/weak-password':
        return 'كلمة المرور ضعيفة — استخدم 6 أحرف على الأقل.';
      case 'auth/missing-password':
        return 'يرجى كتابة كلمة المرور.';
      case 'auth/operation-not-allowed':
        return 'تسجيل الدخول بالبريد غير مفعّل بعد — فعّل Email/Password من لوحة تحكم Firebase.';
      case 'auth/network-request-failed':
        return 'فشل الاتصال بالشبكة — تحقق من الإنترنت وحاول مرة أخرى.';
      case 'auth/too-many-requests':
        return 'محاولات كثيرة فاشلة — انتظر قليلاً ثم حاول مرة أخرى.';
      default:
        return err?.message || 'حدث خطأ غير متوقع، حاول مرة أخرى.';
    }
  };

  const login = async (email, password) => {
    if (!auth) throw new Error('خدمة تسجيل الدخول غير متاحة حالياً.');
    const res = await signInWithEmailAndPassword(auth, email.trim(), password);
    return res.user;
  };

  const signup = async (name, email, password) => {
    if (!auth) throw new Error('خدمة تسجيل الدخول غير متاحة حالياً.');
    const res = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name && name.trim()) {
      try {
        await updateProfile(res.user, { displayName: name.trim() });
      } catch (profileErr) {
        console.warn('Could not set display name:', profileErr);
      }
    }
    return res.user;
  };

  const logout = async () => {
    if (!auth) return;
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        isAdminUser,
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