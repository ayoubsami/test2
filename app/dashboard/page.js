'use client';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Player from '@/components/Player';

export default function Dashboard() {
  const [songs, setSongs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentSong, setCurrentSong] = useState(null);
  const router = useRouter();

  const fetchSongs = useCallback(async () => {
    const res = await fetch('/api/songs');
    if (res.ok) {
      const data = await res.json();
      setSongs(data);
    } else if (res.status === 401) {
      router.push('/login');
    }
    setLoading(false);
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchSongs();
  }, [fetchSongs]);

  useEffect(() => {
    // Poll for status updates only if there are processing songs
    const hasProcessingSongs = songs.some(
      s => s.processingStatus === 'PROCESSING' || s.processingStatus === 'PENDING'
    );

    if (hasProcessingSongs) {
      const interval = setInterval(() => {
        fetchSongs();
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [fetchSongs, songs]);

  const getStatusColor = (status) => {
    switch (status) {
      case 'READY': return 'var(--success)';
      case 'FAILED': return 'var(--error)';
      case 'PROCESSING': return 'var(--primary)';
      default: return 'var(--text-muted)';
    }
  };

  return (
    <div>
      <Navbar />
      <div className="container" style={{ paddingBottom: '100px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3rem' }}>
          <h1 className="title">My Library</h1>
          <button onClick={() => router.push('/upload')} className="btn btn-primary">
            + Upload Song
          </button>
        </div>

        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Loading your music...</p>
        ) : songs.length === 0 ? (
          <div className="glass-card" style={{ textAlign: 'center', padding: '4rem' }}>
            <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>Your library is empty.</p>
            <button onClick={() => router.push('/upload')} className="btn btn-primary">
              Upload your first track
            </button>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '1rem' }}>
            {songs.map((song) => (
              <div 
                key={song.id} 
                className="glass-card"
                style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  justifyContent: 'space-between',
                  padding: '1.25rem 2rem',
                  cursor: song.processingStatus === 'READY' ? 'pointer' : 'default',
                  transition: 'background 0.2s ease',
                  background: currentSong?.id === song.id ? 'rgba(139, 92, 246, 0.1)' : 'var(--card-bg)',
                  opacity: song.processingStatus === 'READY' ? 1 : 0.7
                }}
                onClick={() => {
                  if (song.processingStatus === 'READY') setCurrentSong(song);
                }}
              >
                <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'center' }}>
                  <div style={{ 
                    width: '48px', 
                    height: '48px', 
                    background: 'var(--secondary)', 
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.2rem'
                  }}>
                    {song.processingStatus === 'READY' ? '🎵' : '⏳'}
                  </div>
                  <div>
                    <h3 style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>{song.title}</h3>
                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                        {song.filename}
                      </p>
                      <span style={{ 
                        fontSize: '0.7rem', 
                        padding: '2px 8px', 
                        borderRadius: '12px',
                        background: 'rgba(255,255,255,0.05)',
                        color: getStatusColor(song.processingStatus),
                        border: `1px solid ${getStatusColor(song.processingStatus)}`
                      }}>
                        {song.processingStatus}
                      </span>
                    </div>
                  </div>
                </div>
                {song.processingStatus === 'READY' && (
                  <button 
                    style={{ 
                      color: 'var(--primary)', 
                      fontWeight: 'bold',
                      padding: '0.5rem 1rem',
                      borderRadius: '0.5rem',
                      border: '1px solid var(--primary)'
                    }}
                  >
                    {currentSong?.id === song.id ? 'Playing' : 'Play'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <Player song={currentSong} />
    </div>
  );
}
