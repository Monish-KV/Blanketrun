import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { ToastContainer } from './components/ui/ToastContainer';
import { DashboardView } from './views/DashboardView';
import { SheltersView } from './views/SheltersView';
import { DonationsView } from './views/DonationsView';
import { WarmthGapView } from './views/WarmthGapView';
import { AllocationView } from './views/AllocationView';
import { VolunteerView } from './views/VolunteerView';

function BlanketRunShell() {
  const { activeSection, toasts, dismissToast } = useApp();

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
