import LandingPage from './pages/LandingPage';
import Workspace from './pages/Workspace';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useEffect, useState } from 'react';

function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('dev-launchpad-theme') === 'light' ? 'light' : 'dark';
    } catch (error) {
      console.error('Unable to read saved theme preference:', error);
      return 'dark';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('dev-launchpad-theme', theme);
    } catch (error) {
      console.error('Unable to save theme preference:', error);
    }
  }, [theme]);

  return (
    <div className={theme === 'light' ? 'theme-light' : undefined}>
      <BrowserRouter>
        <Routes>
          <Route path='/' element={<LandingPage />} />
          <Route
            path='/builder'
            element={<Workspace theme={theme} onThemeToggle={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')} />}
          />
        </Routes>
      </BrowserRouter>
    </div>
  );
}

export default App;
