import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Crashed } from '../components/Boundary';
import '../styles/base.css';

/** Starts one of the extension's pages. Whatever goes wrong, there is something to see. */
export async function mount(page: () => Promise<ReactNode>): Promise<void> {
  const element = document.getElementById('root');
  if (!element) throw new Error('The page has no #root');
  const root = createRoot(element);
  try {
    root.render(<StrictMode>{await page()}</StrictMode>);
  } catch (error) {
    console.error('The page could not start', error);
    root.render(<Crashed />);
  }
}
