import { useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import {
  getRedirectResult,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { ExternalLink, Server, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { getApiBaseUrl, isNativeApp, setApiBaseUrl } from '../lib/api';

const SYSTEM_LOGO_URL = '/assets/aistudio/logo_b2a870c0.jpg';

export function AuthGate() {
  const [signingIn, setSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const native = isNativeApp();
  const [showServerCfg, setShowServerCfg] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => getApiBaseUrl());
  const [serverSaved, setServerSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void getRedirectResult(auth).catch((err: unknown) => {
      if (!active) return;
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          'Tên miền localhost chưa được cấp phép trong Firebase Console (Authentication → Authorized domains). Hãy thêm "localhost" hoặc dùng nút đăng nhập qua trình duyệt bên trên.'
        );
        return;
      }
      const msg = err instanceof Error ? err.message : 'Đăng nhập Google thất bại.';
      setErrorMsg(msg);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!native) return;
    let cancelled = false;
    const listenerPromise = CapApp.addListener('appUrlOpen', async ({ url }) => {
      if (!url || !url.startsWith('com.maytinhmuine.smarthome://auth')) return;
      await Browser.close().catch(() => {});
      try {
        setSigningIn(true);
        setErrorMsg(null);
        const parsed = new URL(url);
        const idToken = parsed.searchParams.get('id_token');
        const errParam = parsed.searchParams.get('error');
        if (errParam) {
          throw new Error(errParam);
        }
        if (!idToken) {
          throw new Error('Không nhận được mã xác thực Google từ trình duyệt.');
        }
        const credential = GoogleAuthProvider.credential(idToken);
        await signInWithCredential(auth, credential);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Đăng nhập Google thất bại.');
        }
      } finally {
        if (!cancelled) {
          setSigningIn(false);
        }
      }
    });

    return () => {
      cancelled = true;
      void listenerPromise.then((handle) => handle.remove()).catch(() => {});
    };
  }, [native]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    setPopupBlocked(false);
    try {
      if (native) {
        const base = getApiBaseUrl();
        if (base) {
          let portalReady = false;
          let portalStatus: number | null = null;
          try {
            const controller = new AbortController();
            const timer = window.setTimeout(() => controller.abort(), 4500);
            const checkRes = await fetch(`${base}/apk-auth`, {
              method: 'GET',
              cache: 'no-store',
              signal: controller.signal,
            });
            window.clearTimeout(timer);
            portalStatus = checkRes.status;
            portalReady = checkRes.ok;
          } catch {
            portalReady = false;
          }

          if (portalReady) {
            await Browser.open({ url: `${base}/apk-auth` });
            setSigningIn(false);
            return;
          }

          try {
            await signInWithRedirect(auth, googleProvider);
            return;
          } catch (redirectErr) {
            const code = (redirectErr as { code?: string })?.code ?? '';
            if (code === 'auth/unauthorized-domain') {
              const reason =
                portalStatus === 404
                  ? `Máy chủ ${base} chưa được Publish (HTTP 404).`
                  : `Không kết nối được cổng đăng nhập tại ${base}.`;
              setErrorMsg(
                `${reason} Để đăng nhập trực tiếp trong APK, hãy vào Firebase Console → Authentication → Settings → Authorized domains và thêm "localhost", hoặc Publish máy chủ AI Studio trước.`
              );
              return;
            }
            throw redirectErr;
          }
        }
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Bạn đã đóng cửa sổ đăng nhập Google.');
      } else if (code === 'auth/popup-blocked') {
        setPopupBlocked(true);
        setErrorMsg(
          'Trình duyệt đang chặn cửa sổ bật lên (Popup). Hãy cho phép Popup hoặc bấm "Mở tab mới" để đăng nhập Google.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          native
            ? 'Tên miền "localhost" chưa được thêm vào Authorized domains trên Firebase Console (Authentication → Settings → Authorized domains).'
            : 'Tên miền hiện tại chưa được cấp phép OAuth. Vui lòng thử lại sau hoặc mở tab chính thức.'
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Đăng nhập Google thất bại.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleDirectInAppSignIn = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          'Tên miền "localhost" chưa được cấp phép OAuth trong Firebase Console (Authentication → Settings → Authorized domains).'
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Đăng nhập Google thất bại.');
      }
      setSigningIn(false);
    }
  };

  const handleSaveServerUrl = () => {
    const next = setApiBaseUrl(serverUrl);
    setServerUrl(next);
    setServerSaved(true);
    window.setTimeout(() => setServerSaved(false), 2000);
  };

  const standaloneUrl = typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F3F5F8] px-4 py-10 text-slate-900 dark:bg-[#0A0D12] dark:text-[#F8FAFC]">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] bg-gradient-to-b from-amber-500/[0.08] via-transparent to-transparent dark:from-amber-400/[0.06]"
      />

      <div className="relative w-full max-w-md rounded-[28px] border border-slate-200/85 bg-white p-7 shadow-[0_24px_60px_rgba(15,23,42,0.08)] sm:p-9 dark:border-white/10 dark:bg-[#12161D] dark:shadow-[0_24px_60px_rgba(0,0,0,0.5)]">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-sky-500/30 bg-[#05184D] shadow-sm dark:border-sky-400/35">
            <img
              src={SYSTEM_LOGO_URL}
              alt="Logo Máy Tính Mũi Né"
              className="h-full w-full scale-[1.64] object-cover select-none"
            />
          </div>

          <h1 className="mt-5 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            MÁY TÍNH MŨI NÉ
          </h1>
          <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-300">
            Hệ thống điều khiển nhà thông minh
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Đăng nhập bằng tài khoản Google để mỗi người có không gian phòng, thiết bị Tuya, kịch bản và bo ESP32-C3 riêng biệt.
          </p>
        </div>

        <div className="mt-7 space-y-3">
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleGoogleSignIn()}
            className="flex w-full items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-semibold text-slate-900 shadow-sm transition-all hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60 dark:border-white/15 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
          >
            <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>{signingIn ? 'Đang kết nối Google...' : 'Đăng nhập bằng Google'}</span>
          </button>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
              <p>{errorMsg}</p>
              {popupBlocked && !native && (
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 font-semibold underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Mở ở tab mới
                </a>
              )}
            </div>
          )}

          {native && (
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleDirectInAppSignIn()}
                className="mx-auto block text-[11px] font-medium text-slate-400 underline-offset-2 hover:text-slate-600 hover:underline dark:text-slate-500 dark:hover:text-slate-300"
              >
                Hoặc đăng nhập trực tiếp trong app (nếu đã cấp phép localhost)
              </button>

              <button
                type="button"
                onClick={() => setShowServerCfg((v) => !v)}
                className="mx-auto flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                <Server className="h-3.5 w-3.5" />
                <span>{showServerCfg ? 'Ẩn cấu hình máy chủ API' : 'Cấu hình máy chủ API (APK)'}</span>
              </button>

              {showServerCfg && (
                <div className="mt-2.5 space-y-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    URL máy chủ Backend (HTTPS/HTTP)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                      placeholder="https://your-server.example.com"
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-amber-500 dark:border-white/15 dark:bg-[#0D1117] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleSaveServerUrl}
                      className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950"
                    >
                      {serverSaved ? 'Đã lưu' : 'Lưu'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>Dữ liệu thiết bị &amp; phiên Tuya QR được tách riêng theo tài khoản</span>
        </div>
      </div>
    </div>
  );
}
