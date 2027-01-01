import { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Wallet,
  Truck,
  Calculator,
  Menu,
  PlusCircle,
  Receipt,
  ClipboardCheck,
  Moon,
  Sun,
  LogOut,
} from 'lucide-react';
import { StoreLogo } from '../StoreLogo';
import { SyncStatusBadge } from '../ui/SyncStatusBadge';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../ui/ToastContext';
import { ROLES, ROLE_LABELS } from '../../config/appConfig';
import { OwnerMoreView } from '../views/OwnerViews';
import { StaffQuickAddView } from '../views/StaffViews';
import { OwnerDashboardPage } from '../../features/dashboard/OwnerDashboardPage';
import { CreditLedgerPage } from '../../features/credits/CreditLedgerPage';
import { SuppliersPage } from '../../features/operations/SuppliersPage';
import { ExpensesPage } from '../../features/operations/ExpensesPage';
import { ShiftClosingPage } from '../../features/operations/ShiftClosingPage';
import { hideNativeSplash, registerAndroidBackButton } from '../../services/nativeBridge';
import { subscribeIntegrationsConfig } from '../../services/integrationsConfig';

const OWNER_TABS = [
  { id: 'dashboard', label: 'الرئيسية', icon: LayoutDashboard },
  { id: 'credits', label: 'الديون', icon: Wallet },
  { id: 'suppliers', label: 'الموردون', icon: Truck },
  { id: 'cash', label: 'الصندوق', icon: Calculator },
  { id: 'more', label: 'المزيد', icon: Menu },
];

const STAFF_TABS = [
  { id: 'quick_add', label: 'إضافة سريعة', icon: PlusCircle },
  { id: 'credits', label: 'الديون', icon: Wallet },
  { id: 'expenses', label: 'المصاريف', icon: Receipt },
  { id: 'shift', label: 'المناوبة', icon: ClipboardCheck },
];

export function AppShell({ profileOverride = null }) {
  const { profile: authProfile, signOutUser } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const profile = profileOverride || authProfile;

  const isOwner = profile?.role === ROLES.OWNER;
  const tabs = isOwner ? OWNER_TABS : STAFF_TABS;
  const homeTabId = tabs[0].id;

  const [activeTab, setActiveTab] = useState(homeTabId);
  const [moreSubView, setMoreSubView] = useState(null);

  const handleNavigate = (tabId, subView = null) => {
    setActiveTab(tabId);
    setMoreSubView(subView);
  };

  useEffect(() => {
    void hideNativeSplash();
  }, []);

  useEffect(() => {
    return subscribeIntegrationsConfig();
  }, []);

  useEffect(() => {
    return registerAndroidBackButton({
      canNavigateBack: () => Boolean(moreSubView) || activeTab !== homeTabId,
      onNavigateBack: () => {
        if (moreSubView) {
          setMoreSubView(null);
        } else if (activeTab !== homeTabId) {
          setActiveTab(homeTabId);
        }
      },
      onExitPrompt: () => {
        showToast({ message: 'اضغط مرة أخرى للخروج', type: 'info', duration: 2000 });
      },
    });
  }, [activeTab, moreSubView, homeTabId, showToast]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 pt-safe">
        <div className="max-w-lg mx-auto px-4 pb-2 flex items-center justify-between gap-2">
          <StoreLogo
            size="sm"
            showName
            subtitle={`${profile?.name || ''} • ${ROLE_LABELS[profile?.role] || ''}`}
            className="min-w-0 flex-1"
          />

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`hidden sm:inline-flex text-[11px] font-extrabold px-2.5 py-1 rounded-full ${
                isOwner
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              }`}
            >
              {ROLE_LABELS[profile?.role]}
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
              className="min-w-[48px] min-h-[48px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center active:scale-95 transition"
            >
              {isDark ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={signOutUser}
              aria-label="تسجيل الخروج"
              className="min-w-[48px] min-h-[48px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center active:scale-95 transition"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Dedicated Online/Offline Sync Status Strip (fits cleanly on 360px viewports) */}
        <div className="max-w-lg mx-auto px-4 pb-2.5 flex items-center justify-between gap-2">
          <SyncStatusBadge />
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-4 pb-nav-safe">
        {isOwner ? (
          <>
            {activeTab === 'dashboard' && (
              <OwnerDashboardPage onNavigate={handleNavigate} profileOverride={profile} />
            )}
            {activeTab === 'credits' && <CreditLedgerPage profileOverride={profile} />}
            {activeTab === 'suppliers' && <SuppliersPage profileOverride={profile} />}
            {activeTab === 'cash' && <ShiftClosingPage profileOverride={profile} />}
            {activeTab === 'more' && (
              <OwnerMoreView
                subView={moreSubView}
                onSubViewChange={setMoreSubView}
                initialSubView={moreSubView}
                profileOverride={profile}
              />
            )}
          </>
        ) : (
          <>
            {activeTab === 'quick_add' && <StaffQuickAddView profileOverride={profile} />}
            {activeTab === 'credits' && <CreditLedgerPage profileOverride={profile} />}
            {activeTab === 'expenses' && <ExpensesPage profileOverride={profile} />}
            {activeTab === 'shift' && <ShiftClosingPage profileOverride={profile} />}
          </>
        )}
      </main>

      {/* Role-Based Bottom Navigation */}
      <nav
        aria-label="التنقل الرئيسي"
        className="fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="max-w-lg mx-auto px-2 pt-1.5 flex items-center justify-around gap-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleNavigate(tab.id, null)}
                aria-current={active ? 'page' : undefined}
                className={`flex-1 min-h-[52px] rounded-2xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition ${
                  active
                    ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50/90 dark:bg-emerald-950/60'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="truncate max-w-full px-1">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
