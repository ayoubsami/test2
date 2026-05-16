import Link from 'next/link';

export default function Home() {
  return (
    <div style={{ 
      minHeight: '100vh', 
      display: 'flex', 
      flexDirection: 'column', 
      alignItems: 'center', 
      justifyContent: 'center',
      background: 'radial-gradient(circle at top, #1e1b4b 0%, #0a0a0b 100%)'
    }}>
      <div style={{ textAlign: 'center', maxWidth: '800px', padding: '2rem' }}>
        <h1 style={{ fontSize: '4.5rem', fontWeight: '900', letterSpacing: '-2px', marginBottom: '1.5rem' }}>
          Your Music. <br/>
          <span style={{ 
            background: 'linear-gradient(to right, var(--primary), var(--accent))',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent'
          }}>Anywhere.</span>
        </h1>
        <p style={{ fontSize: '1.25rem', color: 'var(--text-muted)', marginBottom: '3rem', lineHeight: '1.6' }}>
          A simple, powerful, and private music cloud for your personal collection. 
          Upload your tracks and stream them on any device.
        </p>
        <div style={{ display: 'flex', gap: '1.5rem', justifyContent: 'center' }}>
          <Link href="/register" className="btn btn-primary" style={{ padding: '1rem 2.5rem', fontSize: '1.1rem' }}>
            Get Started
          </Link>
          <Link href="/login" className="btn" style={{ 
            padding: '1rem 2.5rem', 
            fontSize: '1.1rem', 
            border: '1px solid var(--card-border)',
            background: 'rgba(255,255,255,0.05)'
          }}>
            Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
