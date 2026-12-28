import React, { useState } from 'react';
import {
  X,
  LogIn,
  UserPlus,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  LogOut,
  User,
  AlertTriangle
} from 'lucide-react';
import { useAuth, ADMIN_EMAIL, CS_EMAIL } from '../context/AuthContext';
import { useShop } from '../context/ShopContext';

export default function LoginModal() {
  const {
    user,
    isLoginModalOpen,
    setIsLoginModalOpen,
    login,
    signup,
    logout,
    getAuthErrorMessage
  } = useAuth();
  const { navigate } = useShop();

  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  if (!isLoginModalOpen) return null;

  const resetForm = () => {
    setName('');
    setEmail('');
    setPassword('');
    setErrorMessage(null);
    setMode('login');
  };

  const handleClose = () => {
    setIsLoginModalOpen(false);
    resetForm();
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('يرجى كتابة البريد الإلكتروني وكلمة المرور.');
      return;
    }

    setIsSubmitting(true);
    try {
      const loggedInUser = await login(email, password);
      setIsLoginModalOpen(false);
      resetForm();
      // Admin or customer-service account → go straight to the admin portal
      // (the CS account lands on the Orders tab automatically)
      const loginEmail = loggedInUser && loggedInUser.email && loggedInUser.email.toLowerCase();
      if (loginEmail === ADMIN_EMAIL || loginEmail === CS_EMAIL) {
        navigate('/admin');
      }
    } catch (err) {
      setErrorMessage(getAuthErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!name.trim()) {
      setErrorMessage('يرجى كتابة اسمك.');
      return;
    }
    if (!email.trim() || !password) {
      setErrorMessage('يرجى كتابة البريد الإلكتروني وكلمة المرور.');
      return;
    }

    setIsSubmitting(true);
    try {
      const newUser = await signup(name, email, password);
      setIsLoginModalOpen(false);
      resetForm();
      // If the admin or CS email signs up, take it to the admin portal too
      const signupEmail = newUser && newUser.email && newUser.email.toLowerCase();
      if (signupEmail === ADMIN_EMAIL || signupEmail === CS_EMAIL) {
        navigate('/admin');
      }
    } catch (err) {
      setErrorMessage(getAuthErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogoutFromModal = async () => {
    await logout();
    setIsLoginModalOpen(false);
    resetForm();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200" dir="rtl">
      <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-100 text-right max-h-[92vh] overflow-y-auto">
        {/* زر الإغلاق */}
        <button
          onClick={handleClose}
          className="absolute top-4 left-4 z-20 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* الحساب مسجل الدخول بالفعل — عرض بيانات الحساب */}
        {user ? (
          <div className="p-6 sm:p-8">
            <div className="text-center mb-5">
              <div className="w-16 h-16 rounded-2xl bg-emerald-600 text-white flex items-center justify-center mx-auto mb-3 shadow-lg shadow-emerald-600/30">
                <User className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-black text-slate-900 mb-1">
                {user.displayName || 'حسابي'}
              </h3>
              <p className="text-xs text-slate-500 font-mono" dir="ltr">{user.email}</p>
              {(user.email.toLowerCase() === ADMIN_EMAIL || user.email.toLowerCase() === CS_EMAIL) && (
                <span className="inline-flex items-center gap-1 mt-2 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black border border-emerald-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  {user.email.toLowerCase() === ADMIN_EMAIL ? 'حساب الإدارة' : 'حساب خدمة العملاء'}
                </span>
              )}
            </div>

            {(user.email.toLowerCase() === ADMIN_EMAIL || user.email.toLowerCase() === CS_EMAIL) && (
              <button
                type="button"
                onClick={() => {
                  setIsLoginModalOpen(false);
                  navigate('/admin');
                }}
                className="w-full py-3 mb-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm rounded-xl shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition active:scale-98 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{user.email.toLowerCase() === ADMIN_EMAIL ? 'فتح لوحة الإدارة' : 'فتح إدارة الطلبات'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLogoutFromModal}
              className="w-full py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-sm rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        ) : (
          <>
            {/* رأس النافذة */}
            <div className="p-6 bg-gradient-to-b from-slate-50 to-white border-b border-slate-100 text-center">
              <div className="w-16 h-16 rounded-2xl bg-emerald-600 text-white flex items-center justify-center mx-auto mb-3 shadow-lg shadow-emerald-600/30">
                <LogIn className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-black text-slate-900 mb-1">
                {mode === 'login' ? 'تسجيل الدخول إلى سوق هبة' : 'إنشاء حساب جديد'}
              </h3>
              <p className="text-xs text-slate-500">
                {mode === 'login'
                  ? 'سجل الدخول بحسابك لمتابعة طلباتك والتمتع بتجربة أسرع'
                  : 'أنشئ حسابك في ثوانٍ واستمتع بتجربة تسوق مخصصة'}
              </p>
            </div>

            {/* أزرار التبديل بين الدخول وإنشاء الحساب */}
            <div className="flex bg-slate-100 p-1 m-5 mb-0 rounded-xl text-xs font-bold gap-1">
              <button
                type="button"
                onClick={() => { setMode('login'); setErrorMessage(null); }}
                className={`flex-1 py-2 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  mode === 'login' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>تسجيل الدخول</span>
              </button>
              <button
                type="button"
                onClick={() => { setMode('signup'); setErrorMessage(null); }}
                className={`flex-1 py-2 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  mode === 'signup' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>حساب جديد</span>
              </button>
            </div>

            {/* النموذج */}
            <form onSubmit={mode === 'login' ? handleLogin : handleSignup} className="p-6 space-y-4">
              {errorMessage && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-bold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {mode === 'signup' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    الاسم الكامل:
                  </label>
                  <div className="relative">
                    <User className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="text"
                      autoFocus
                      placeholder="مثال: محمد أحمد"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full pr-10 pl-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 font-bold"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  البريد الإلكتروني:
                </label>
                <div className="relative">
                  <Mail className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="email"
                    autoFocus={mode === 'login'}
                    required
                    placeholder="example@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    dir="ltr"
                    className="w-full pr-10 pl-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 font-mono text-left"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  كلمة المرور:
                </label>
                <div className="relative">
                  <Lock className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    dir="ltr"
                    className="w-full pr-10 pl-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 font-mono text-left"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {mode === 'signup' && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    6 أحرف على الأقل.
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-black text-sm rounded-xl shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition active:scale-98 cursor-pointer"
              >
                {mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                <span>
                  {isSubmitting
                    ? 'جاري المعالجة...'
                    : mode === 'login'
                      ? 'تسجيل الدخول'
                      : 'إنشاء الحساب'}
                </span>
              </button>

              <p className="text-center text-[11px] text-slate-500">
                {mode === 'login' ? 'ليس لديك حساب؟ ' : 'لديك حساب بالفعل؟ '}
                <button
                  type="button"
                  onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setErrorMessage(null); }}
                  className="text-emerald-700 hover:text-emerald-800 font-black cursor-pointer"
                >
                  {mode === 'login' ? 'أنشئ حساباً جديداً' : 'سجل الدخول'}
                </button>
              </p>
            </form>
          </>
        )}
      </div>
    </div>
  );
}