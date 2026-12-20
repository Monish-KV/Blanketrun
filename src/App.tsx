import { AppProvider, useApp } from './context/AppContext';
import { AuthScreen } from './components/AuthScreen';
import { Layout } from './components/Layout';
import { ToastContainer } from './components/ui/ToastContainer';
import { DashboardView } from './views/DashboardView';
import { SheltersView } from './views/SheltersView';
import { DonationsView } from './views/DonationsView';
import { WarmthGapView } from './views/WarmthGapView';
import { AllocationView } from './views/AllocationView';
import { VolunteerView } from './views/VolunteerView';
import { EmailNotificationsView } from './views/EmailNotificationsView';

function BlanketRunShell() {
  const {
    activeSection,
    toasts,
    dismissToast,
    authLoading,
    authUser,
    demoModeEntered,
    handleAuthenticated,
    enterDemoMode,
  } = useApp();

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center p-6">
        <div className="bg-white border border-[#E2E8F0] rounded-lg px-6 py-5 text-center space-y-2">
          <div className="w-6 h-6 mx-auto rounded-full border-2 border-[#E2E8F0] border-t-[#2563EB] animate-spin" />
          <p className="text-sm font-medium text-[#101C2C]">Checking session...</p>
          <p className="text-xs text-[#64748B]">Verifying Amazon Cognito authentication status</p>
        </div>
      </div>
    );
  }

  if (!authUser && !demoModeEntered) {
    return (
      <>
        <AuthScreen
          onAuthenticated={handleAuthenticated}
          onEnterDemoMode={enterDemoMode}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return <DashboardView />;
      case 'shelters':
        return <SheltersView />;
      case 'donations':
        return <DonationsView />;
      case 'warmth_gap':
        return <WarmthGapView />;
      case 'allocation':
        return <AllocationView />;
      case 'volunteers':
        return <VolunteerView />;
      case 'email_notifications':
        return <EmailNotificationsView />;
      default:
        return <DashboardView />;
    }
  };

  return (
    <>
      <Layout>{renderSection()}</Layout>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <BlanketRunShell />
    </AppProvider>
  );
}
