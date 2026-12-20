import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/app.css';
import { CompanionView } from './companion/CompanionView';
import { FloatingMenu } from './menu/FloatingMenu';
import { PanelApp } from './panel/PanelApp';
import { RegionCapture } from './capture/RegionCapture';

function applyWindowSurfaceMode() {
  const hash = window.location.hash.replace(/^#/, '') || 'panel';
  const isTransparent = hash === 'companion' || hash === 'menu' || hash === 'capture';
  document.documentElement.classList.toggle('transparent-mode', isTransparent);
  document.body.classList.toggle('transparent-mode', isTransparent);
  document.documentElement.classList.toggle('panel-mode', !isTransparent);
  document.body.classList.toggle('panel-mode', !isTransparent);
}

applyWindowSurfaceMode();

function AppRouter() {
  const hash = window.location.hash.replace(/^#/, '') || 'panel';
  if (hash === 'companion') return <CompanionView />;
  if (hash === 'menu') return <FloatingMenu />;
  if (hash === 'capture') return <RegionCapture />;
  return <PanelApp />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppRouter />
  </React.StrictMode>,
);
