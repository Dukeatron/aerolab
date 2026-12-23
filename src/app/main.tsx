import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Presenter } from './Show';
import './style.css';

createRoot(document.getElementById('root')!).render(location.search === '?presenter' ? <Presenter /> : <App />);
