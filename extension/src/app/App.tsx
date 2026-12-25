import { Logo } from '../components/Logo';

export function App() {
  return (
    <main className="grid h-full place-items-center">
      <h1 className="sr-only">Bedrock</h1>
      <Logo size={60} />
    </main>
  );
}
