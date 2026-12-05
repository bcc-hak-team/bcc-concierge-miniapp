import { useEffect, useState } from 'react';
import { apiToken, apiUrl, saveConnection } from './api';
import Analytics from './pages/Analytics';
import Evals from './pages/Evals';
import Moments from './pages/Moments';
import Overview from './pages/Overview';
import Risk from './pages/Risk';
import Sessions from './pages/Sessions';

type Tab = 'overview' | 'analytics' | 'moments' | 'sessions' | 'risk' | 'evals';
const TABS: [Tab, string][] = [['overview', 'Обзор'], ['analytics', 'Эффект для банка'], ['moments', 'Решения'], ['sessions', 'Сессии'], ['risk', 'Антифрод'], ['evals', 'Evals']];

function initialTab(): Tab {
  const h = location.hash.replace('#', '') as Tab;
  return TABS.some(([t]) => t === h) ? h : 'overview';
}

export default function App() {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [refreshKey, setRefreshKey] = useState(0);
  const [auto, setAuto] = useState(false);
  const [settings, setSettings] = useState(false);
  const [session, setSession] = useState<string | null>(null);

  useEffect(() => { location.hash = tab; }, [tab]);
  useEffect(() => {
    const f = () => setTab(initialTab());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setRefreshKey((k) => k + 1), 5000);
    return () => clearInterval(t);
  }, [auto]);

  const openSession = (id: string) => { setSession(id); setTab('sessions'); };

  return (
    <div className="app">
      <header className="top">
        <div className="brand"><span className="logo">BCC</span> Concierge · админка <span className="ro">только чтение</span></div>
        <nav className="tabs">
          {TABS.map(([t, name]) => <button key={t} className={'tab ' + (tab === t ? 'active' : '')} onClick={() => setTab(t)}>{name}</button>)}
        </nav>
        <div className="actions">
          <label className="auto"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> авто 5 с</label>
          <button className="btn" onClick={() => setRefreshKey((k) => k + 1)}>Обновить</button>
          <button className="btn ghost" onClick={() => setSettings(true)} title={apiUrl()}>⚙ {new URL(apiUrl()).host}</button>
        </div>
      </header>
      <main className="main">
        {tab === 'overview' ? <Overview refreshKey={refreshKey} /> : null}
        {tab === 'analytics' ? <Analytics refreshKey={refreshKey} /> : null}
        {tab === 'moments' ? <Moments refreshKey={refreshKey} onSession={openSession} /> : null}
        {tab === 'sessions' ? <Sessions refreshKey={refreshKey} open={session} setOpen={setSession} /> : null}
        {tab === 'risk' ? <Risk refreshKey={refreshKey} onSession={openSession} /> : null}
        {tab === 'evals' ? <Evals refreshKey={refreshKey} /> : null}
      </main>
      {settings ? <Settings onClose={() => { setSettings(false); setRefreshKey((k) => k + 1); }} /> : null}
    </div>
  );
}

function Settings({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState(apiUrl());
  const [token, setToken] = useState(apiToken());
  return (
    <div className="drawer-wrap" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); saveConnection(url, token); onClose(); }}>
        <h2>Подключение</h2>
        <label>Адрес бэкенда<input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://localhost:8787" /></label>
        <label>ADMIN_TOKEN<input className="input" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="локально можно пусто" autoComplete="off" /></label>
        <p className="muted small">Хранится только в этом браузере (localStorage). Локальный бэкенд без ADMIN_TOKEN пускает с 127.0.0.1; на Render нужен токен.</p>
        <div className="row-end"><button type="button" className="btn ghost" onClick={onClose}>Отмена</button><button className="btn primary">Сохранить</button></div>
      </form>
    </div>
  );
}
