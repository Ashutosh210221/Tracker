import { useNavigate } from 'react-router-dom';
import Buddy from '../components/Buddy.jsx';

export default function Home() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-6">
        <Buddy size={96} />
      </div>

      <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-paper mb-4 max-w-lg leading-tight">
        Stay alert! Know when they're near. 🎉
      </h1>
      <p className="text-dim text-lg max-w-md mb-10 leading-relaxed font-semibold">
        Connect two phones, share a spot on the map, and get a fun (but unmissable!) alert the
        moment someone shows up nearby.
      </p>

      <div className="flex flex-col sm:flex-row gap-4 w-full max-w-sm">
        <button
          onClick={() => navigate('/create')}
          className="toon-btn flex-1 bg-trace text-paper font-display font-bold text-lg py-4 px-4"
        >
          <span className="block">🔭 Receiver</span>
          <span className="block text-xs font-sans font-semibold opacity-70 mt-0.5">gets the alert</span>
        </button>
        <button
          onClick={() => navigate('/join')}
          className="toon-btn flex-1 bg-bubblegum text-paper font-display font-bold text-lg py-4 px-4"
        >
          <span className="block">📍 Sender</span>
          <span className="block text-xs font-sans font-semibold opacity-70 mt-0.5">shares location</span>
        </button>
      </div>

      <div className="toon-card mt-16 max-w-sm text-left p-5">
        <p className="font-display font-bold text-paper mb-1.5">🔒 Built around consent, not secrecy</p>
        <p className="text-sm text-dim leading-relaxed font-semibold">
          The Sender's location is never shared until they open the link and grant permission on
          their own device. Sharing stays visible on their screen the whole time, and they can
          stop it whenever they want.
        </p>
      </div>
    </div>
  );
}
