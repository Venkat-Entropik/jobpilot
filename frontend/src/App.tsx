import { Center, Spinner } from '@chakra-ui/react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { useMe } from './hooks/app';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Profile from './pages/Profile';
import Preferences from './pages/Preferences';
import Sources from './pages/Sources';
import AiSettings from './pages/AiSettings';
import Integrations from './pages/Integrations';
import Jobs from './pages/Jobs';
import Applications from './pages/Applications';
import Automation from './pages/Automation';
import Settings from './pages/Settings';
import { ErrorState } from './components/common';

function RequireAuth({ children }: { children: JSX.Element }) {
  const { data, isLoading, error, refetch } = useMe();
  if (isLoading) return <Center h="100vh"><Spinner size="xl" color="brand.500" /></Center>;
  if (error) return <Center h="100vh" p={6}><ErrorState error={error} onRetry={() => refetch()} /></Center>;
  if (!data) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="profile" element={<Profile />} />
        <Route path="preferences" element={<Preferences />} />
        <Route path="sources" element={<Sources />} />
        <Route path="ai" element={<AiSettings />} />
        <Route path="integrations" element={<Integrations />} />
        <Route path="jobs" element={<Jobs />} />
        <Route path="applications" element={<Applications />} />
        <Route path="automation" element={<Automation />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
