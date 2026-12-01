import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Home from './pages/Home.jsx';
import CreateSession from './pages/CreateSession.jsx';
import JoinSession from './pages/JoinSession.jsx';
import SessionRoute from './pages/SessionRoute.jsx';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/create" element={<CreateSession />} />
        <Route path="/join" element={<JoinSession />} />
        <Route path="/join/:code" element={<JoinSession />} />
        <Route path="/session/:code" element={<SessionRoute />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
