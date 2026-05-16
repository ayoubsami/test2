'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function Navbar() {
  const router = useRouter();

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  };

  return (
    <nav style={{
      padding: '1.5rem 2rem',
      borderBottom: '1px solid var(--card-border)',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      backdropFilter: 'blur(10px)',
      position: 'sticky',
      top: 0,
      zIndex: 100
    }}>
      <Link href="/" style={{ fontSize: '1.5rem', fontWeight: 'bold', letterSpacing: '-1px' }}>
        <span style={{ color: 'var(--primary)' }}>Sonic</span>Flow
      </Link>
      <div style={{ display: 'flex', gap: '2rem', alignItems: 'center' }}>
        <Link href="/dashboard" style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Dashboard</Link>
        <Link href="/upload" style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Upload</Link>
        <button 
          onClick={handleLogout}
          className="btn"
          style={{ fontSize: '0.9rem', color: 'var(--error)', padding: '0.5rem 1rem' }}
        >
          Logout
        </button>
      </div>
    </nav>
  );
}
