'use client';
import { useState, useRef, useEffect } from 'react';
import Hls from 'hls.js';

export default function Player({ song }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [quality, setQuality] = useState('auto');
  const audioRef = useRef(null);
  const hlsRef = useRef(null);

  const applyQuality = (q) => {
    if (!hlsRef.current) return;
    if (q === 'auto') {
      hlsRef.current.nextLevel = -1;
    } else {
      const targetBitrateMap = {
        '64k': 64000,
        '128k': 128000,
        '320k': 320000
      };
      const targetBitrate = targetBitrateMap[q];
      const levelIndex = hlsRef.current.levels.findIndex(level => level.bitrate === targetBitrate);
      if (levelIndex !== -1) {
        hlsRef.current.nextLevel = levelIndex;
      }
    }
  };

  useEffect(() => {
    applyQuality(quality);
  }, [quality]);

  useEffect(() => {
    if (audioRef.current && song && song.processingStatus === 'READY') {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }

      const playlistUrl = song.masterPlaylistUrl || song.playlist128Url;

      if (Hls.isSupported()) {
        const hls = new Hls();
        hls.loadSource(playlistUrl);
        hls.attachMedia(audioRef.current);
        hlsRef.current = hls;

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (isPlaying) {
            audioRef.current.play().catch(err => console.error("Audio playback error:", err));
          }
          applyQuality(quality);
        });
      } else if (audioRef.current.canPlayType('application/vnd.apple.mpegurl')) {
        // Native HLS support (Safari)
        audioRef.current.src = playlistUrl;
        if (isPlaying) {
          audioRef.current.play().catch(err => console.error("Audio playback error:", err));
        }
      }
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [song]);

  const togglePlay = () => {
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play();
    }
    setIsPlaying(!isPlaying);
  };

  const handleTimeUpdate = () => {
    const current = audioRef.current.currentTime;
    const duration = audioRef.current.duration;
    if (duration) setProgress((current / duration) * 100);
  };

  const handleSeek = (e) => {
    const seekTime = (e.target.value / 100) * audioRef.current.duration;
    audioRef.current.currentTime = seekTime;
    setProgress(e.target.value);
  };

  if (!song || song.processingStatus !== 'READY') return null;

  return (
    <div style={{
      position: 'fixed',
      bottom: 0,
      left: 0,
      right: 0,
      background: 'rgba(10, 10, 11, 0.95)',
      backdropFilter: 'blur(20px)',
      borderTop: '1px solid var(--card-border)',
      padding: '1rem 2rem',
      display: 'flex',
      alignItems: 'center',
      gap: '2rem',
      zIndex: 1000
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontWeight: 'bold', fontSize: '1rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {song.title}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginTop: '0.25rem' }}>
          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', background: 'var(--secondary)', padding: '2px 6px', borderRadius: '4px' }}>HLS</span>
          <select 
            value={quality} 
            onChange={(e) => setQuality(e.target.value)}
            style={{ 
              background: 'none', 
              color: 'var(--primary)', 
              border: 'none', 
              fontSize: '0.8rem',
              fontWeight: 'bold',
              cursor: 'pointer'
            }}
          >
            <option value="auto">Auto (Adaptive)</option>
            <option value="64k">64 kbps</option>
            <option value="128k">128 kbps</option>
            <option value="320k">320 kbps</option>
          </select>
        </div>
      </div>

      <div style={{ flex: 2, display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'center' }}>
          <button 
            onClick={togglePlay}
            style={{ 
              background: 'var(--primary)', 
              width: '40px', 
              height: '40px', 
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'white'
            }}
          >
            {isPlaying ? '⏸' : '▶'}
          </button>
        </div>
        <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <input 
            type="range" 
            value={progress} 
            onChange={handleSeek}
            style={{ flex: 1, accentColor: 'var(--primary)' }}
          />
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-end' }}>
        <input 
          type="range" 
          min="0" max="1" step="0.01" 
          onChange={(e) => audioRef.current.volume = e.target.value}
          style={{ width: '100px', accentColor: 'var(--primary)' }}
        />
      </div>

      <audio 
        ref={audioRef}
        onTimeUpdate={handleTimeUpdate}
        onEnded={() => setIsPlaying(false)}
      />
    </div>
  );
}
