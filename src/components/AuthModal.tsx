import { useDialog } from '../hooks/useDialog';
import React, { useState, useEffect } from 'react';
import { trackEvent } from '../lib/analytics';
import { 
  Building2, 
  X, 
  Lock, 
  Mail, 
  User, 
  Phone, 
  CheckCircle2, 
  AlertCircle, 
  ArrowRight,
  Loader2
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Turnstile, isTurnstileEnabled } from './Turnstile';
import { TERMS_VERSION } from '../lib/db';
import { clearPendingSignup, readPendingSignup } from '../lib/pendingSignup';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'signin' | 'signup';
  title?: string;
  subtitle?: string;
  onSuccess?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  initialMode = 'signin',
  title,
  subtitle,
  onSuccess
}) => {
  const { signIn, signUp, resetPassword, confirmEmail, resendConfirmation, isAuthenticated, loading, error, clearError } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset' | 'confirm'>(initialMode);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      // They created an account and still have to confirm it: carry on from the code
      const waiting = readPendingSignup();
      if (waiting) setEmail(waiting);
      setMode(waiting ? 'confirm' : initialMode);
      setCode('');
      setNotice(null);
      setLocalError(null);
      setSuccessMsg(null);
      clearError();
    }
  }, [isOpen, initialMode]);

  // Confirmed with the link in another tab: this tab is signed in too, so stop asking for the code
  useEffect(() => {
    if (isOpen && mode === 'confirm' && isAuthenticated && !successMsg) onClose();
  }, [isAuthenticated]);

  const dialogRef = useDialog<HTMLDivElement>(isOpen, onClose);
  if (!isOpen) return null;

  const resetCaptcha = () => {
    setCaptchaToken(null);
    setCaptchaKey((k) => k + 1);
  };

  const goToConfirm = (message: string | null = null) => {
    setCode('');
    setNotice(message);
    setMode('confirm');
    resetCaptcha();
  };

  const handleResend = async () => {
    setLocalError(null);
    setNotice(null);
    clearError();
    if (isTurnstileEnabled && !captchaToken) {
      setLocalError('Please complete the verification check below, then send a new code.');
      return;
    }
    const res = await resendConfirmation(email, captchaToken ?? undefined);
    if (res.success) setNotice('We sent a new email. Use the newest one.');
    resetCaptcha();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearError();

    if (mode === 'confirm') {
      setNotice(null);
      if (!/^\d{6,10}$/.test(code)) {
        setLocalError('Please enter the code from the email. It is numbers only.');
        return;
      }
      const res = await confirmEmail(email, code);
      if (res.success) {
        setSuccessMsg('Your email is confirmed');
        setTimeout(() => {
          onClose();
          onSuccess?.();
        }, 800);
      }
      return;
    }

    if (mode === 'signup' && !termsAccepted) {
      setLocalError('Please accept the Terms of Use and Privacy Policy to create an account.');
      return;
    }
    if (isTurnstileEnabled && !captchaToken) {
      setLocalError('Please complete the verification check below.');
      return;
    }
    const token = captchaToken ?? undefined;

    if (mode === 'signin') {
      const res = await signIn(email, password, token);
      if (res.success) {
        setSuccessMsg('Signed in successfully!');
        setTimeout(() => {
          onClose();
          onSuccess?.();
        }, 600);
      } else if (res.needsEmailConfirmation) {
        goToConfirm('This account still needs its email confirmed.');
      } else {
        resetCaptcha();
      }
    } else if (mode === 'signup') {
      const res = await signUp(email, fullName, phone, password, token);
      if (res.success) {
        trackEvent('sign_up', { method: 'email', page: window.location.pathname.split('/')[1] || 'home' });
        if (res.needsEmailConfirmation) {
          goToConfirm();
        } else {
          setSuccessMsg('Welcome to OwnersMarket. Your account is ready.');
          setTimeout(() => {
            onClose();
            onSuccess?.();
          }, 800);
        }
      } else {
        resetCaptcha();
      }
    } else {
      const res = await resetPassword(email, token);
      if (res.success) setSuccessMsg('Check your email');
      else resetCaptcha();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title ?? (mode === 'signup' ? 'Create account' : mode === 'signin' ? 'Sign in' : mode === 'confirm' ? 'Confirm your email' : 'Reset your password')} className="outline-none bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <img src="/logo.png" alt="" width={36} height={36} className="w-9 h-9" />
            <div>
              <span className="font-semibold text-slate-900 text-[22px] leading-[1.1] block">
                OwnersMarket
              </span>
              <span className="text-[13px] text-slate-500 font-medium">Homes for sale by owner across Canada</span>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-600 rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Dynamic Context Header (If triggered with specific intent) */}
        {(title || subtitle) && mode !== 'confirm' && (
          <div className="bg-emerald-50/70 border-b border-emerald-100/60 px-6 py-3">
            {title && <h3 className="text-[17px] font-bold text-emerald-950 leading-snug">{title}</h3>}
            {subtitle && <p className="text-[14px] text-slate-700 mt-0.5 leading-snug">{subtitle}</p>}
          </div>
        )}

        {/* Tab switch between Sign In and Sign Up */}
        <div className="flex border-b border-slate-200 bg-slate-50 text-[13px] font-semibold shrink-0">
          <button
            type="button"
            onClick={() => { setMode('signin'); clearError(); setLocalError(null); }}
            className={`flex-1 py-3 text-center transition-all cursor-pointer min-h-[44px] ${
              mode === 'signin'
                ? 'bg-white text-slate-900 border-b-2 border-emerald-700 font-bold'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => { setMode('signup'); clearError(); setLocalError(null); }}
            className={`flex-1 py-3 text-center transition-all cursor-pointer min-h-[44px] ${
              mode === 'signup'
                ? 'bg-white text-slate-900 border-b-2 border-emerald-700 font-bold'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Create account
          </button>
        </div>

        {/* Scrollable Form Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {successMsg ? (
            <div className="py-8 text-center space-y-3">
              <div className="w-12 h-12 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h4 className="text-base font-bold text-slate-900">{successMsg}</h4>
              {successMsg === 'Check your email' ? (
                <p className="text-[13px] text-slate-600 leading-relaxed">
                  If an account exists for that address, we have sent a link to reset your password.
                </p>
              ) : (
                <p className="text-[13px] text-slate-500">One moment…</p>
              )}
              {successMsg === 'Check your email' && (
                <button
                  type="button"
                  onClick={onClose}
                  className="mt-2 text-[13px] font-semibold text-emerald-800 underline cursor-pointer"
                >
                  Close
                </button>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'reset' && (
                <p className="text-[13px] text-slate-600 leading-relaxed">
                  Enter the email you signed up with and we will send you a link to choose a new password.
                </p>
              )}
              
              {/* New account: confirm the email with the code, right here, so nothing on the page is lost */}
              {mode === 'confirm' && (
                <>
                  <div>
                    <h3 className="text-xl font-bold text-slate-900">Check your email</h3>
                    <p className="mt-1.5 text-[15px] text-slate-700 leading-relaxed">
                      We sent a code to <strong className="break-all">{email}</strong>. Enter it here to finish. Keep this page open:
                      anything you started is still here.
                    </p>
                  </div>
                  <div>
                    <label htmlFor="auth-code" className="block text-[13px] font-semibold text-slate-700 mb-1">
                      Code from the email
                    </label>
                    <input
                      id="auth-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoFocus
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      className="w-full px-3.5 py-3 bg-slate-50 border border-slate-300 rounded-xl text-2xl font-semibold tracking-[0.3em] text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:bg-white"
                    />
                    <p className="mt-1.5 text-[13px] text-slate-500 leading-relaxed">
                      Can’t find it? Check your spam folder. If you use the link in the email instead, open it in this same browser.
                    </p>
                  </div>
                  {notice && (
                    <p role="status" className="p-3 bg-emerald-50 border border-emerald-100 text-emerald-950 rounded-xl text-[13px]">{notice}</p>
                  )}
                </>
              )}

              {/* One account for everything */}
              {mode === 'signup' && (
                <p className="text-[13px] text-slate-600 bg-emerald-50 border border-emerald-100 rounded-xl p-3 leading-relaxed">
                  One free account lets you browse homes, message owners, book viewings <strong>and</strong> list your own home.
                </p>
              )}

              {/* Full Name for Sign Up */}
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-fullname" className="block text-[13px] font-semibold text-slate-700 mb-1">
                    Full name
                  </label>
                  <div className="relative">
                    <input
                      id="auth-fullname"
                      type="text"
                      autoComplete="name"
                      required
                      placeholder="e.g. Jordan Smith"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:bg-white"
                    />
                    <User className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                  </div>
                </div>
              )}

              {/* Email */}
              {mode !== 'confirm' && (
              <div>
                <label htmlFor="auth-email" className="block text-[13px] font-semibold text-slate-700 mb-1">
                  Email address
                </label>
                <div className="relative">
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="name@example.ca"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:bg-white"
                  />
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                </div>
              </div>
              )}

              {/* Phone (Optional for Sign Up) */}
              {mode === 'signup' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="auth-phone" className="text-[13px] font-semibold text-slate-700">
                      Phone number (optional)
                    </label>
                    <span className="text-[13px] text-slate-500">Canadian number</span>
                  </div>
                  <div className="relative">
                    <input
                      id="auth-phone"
                      type="tel"
                      autoComplete="tel"
                      placeholder="604-555-0199"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:bg-white"
                    />
                    <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                  </div>
                </div>
              )}

              {/* Password */}
              {mode !== 'reset' && mode !== 'confirm' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="auth-password" className="text-[13px] font-semibold text-slate-700">
                    Password
                  </label>
                  {mode === 'signup' && <span className="text-[13px] text-slate-500">At least 10 characters</span>}
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => { setMode('reset'); clearError(); setLocalError(null); }}
                      className="text-[13px] font-semibold text-emerald-800 hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type="password"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    required
                    minLength={mode === 'signup' ? 10 : undefined}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:bg-white"
                  />
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                </div>
              </div>
              )}

              {/* Mandatory Terms acceptance on Sign Up */}
              {mode === 'signup' && (
                <label className="flex items-start gap-2.5 p-2.5 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    className="w-4 h-4 accent-emerald-700 rounded cursor-pointer mt-0.5 shrink-0"
                  />
                  <div className="text-[13px] text-slate-600 leading-normal">
                    <span>I agree to the </span>
                    <a href="/terms" target="_blank" rel="noopener noreferrer" className="font-bold text-slate-900 underline">Terms of use</a>
                    <span> and </span>
                    <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-bold text-slate-900 underline">Privacy policy</a>.
                    <span className="text-[13px] text-slate-500 block mt-0.5">
                      We record the date and version you accepted ({TERMS_VERSION}).
                    </span>
                  </div>
                </label>
              )}

              {/* Error Alert */}
              {(error || localError) && (
                <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-[13px] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{error || localError}</span>
                </div>
              )}

              {/* Bot protection (only shown when a Cloudflare Turnstile key is configured) */}
              <Turnstile key={captchaKey} onToken={setCaptchaToken} />

              {/* Submit CTA */}
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold text-sm rounded-xl transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer min-h-[48px]"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>One moment…</span>
                  </>
                ) : (
                  <>
                    <span>{mode === 'signin' ? 'Sign in to OwnersMarket' : mode === 'signup' ? 'Create my account' : mode === 'confirm' ? 'Confirm and continue' : 'Send reset link'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              {mode === 'confirm' && (
                <div className="flex flex-wrap items-center justify-between gap-x-4">
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={loading}
                    className="min-h-[44px] text-[13px] font-semibold text-emerald-800 underline disabled:opacity-50 cursor-pointer"
                  >
                    Send a new code
                  </button>
                  <button
                    type="button"
                    onClick={() => { clearPendingSignup(); setMode('signup'); setNotice(null); setLocalError(null); clearError(); }}
                    className="min-h-[44px] text-[13px] font-semibold text-emerald-800 underline cursor-pointer"
                  >
                    Use a different email
                  </button>
                </div>
              )}

            </form>
          )}
        </div>
      </div>
    </div>
  );
};
