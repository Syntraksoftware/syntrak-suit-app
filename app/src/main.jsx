import '@fontsource/inter-tight/400.css';
import '@fontsource/inter-tight/500.css';
import '@fontsource/inter-tight/600.css';
import '@fontsource/inter-tight/700.css';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { ensureBackend, probeBackend, tauriSpawn, inTauri } from './backendProcess.js';

createRoot(document.getElementById('root')).render(<App />);

// the Tauri app brings its own backend; the topbar chip shows how that went (via the link)
if (inTauri()) ensureBackend({ probe: probeBackend, spawn: tauriSpawn }).then((r) => console.info(`backend: ${r}`));
