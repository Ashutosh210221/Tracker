import { Navigate, useParams } from 'react-router-dom';
import ReceiverDashboard from './ReceiverDashboard.jsx';
import SenderView from './SenderView.jsx';

export default function SessionRoute() {
  const { code } = useParams();
  const upperCode = (code || '').toUpperCase();

  const token = sessionStorage.getItem(`safezone:${upperCode}:token`);
  const role = sessionStorage.getItem(`safezone:${upperCode}:role`);

  // No credentials for this code in this browser tab — most likely someone
  // opened a shared link directly, so send them through the join flow
  // instead of a dead dashboard.
  if (!token || !role) {
    return <Navigate to={`/join/${upperCode}`} replace />;
  }

  return role === 'watcher' ? (
    <ReceiverDashboard code={upperCode} token={token} />
  ) : (
    <SenderView code={upperCode} token={token} />
  );
}
