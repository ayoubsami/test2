'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';

export default function Upload() {
  const [title, setTitle] = useState('');
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState('');
  const router = useRouter();

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file || !title) return;

    setUploading(true);
    setMessage('');

    const formData = new FormData();
    formData.append('title', title);
    formData.append('song', file);

    const res = await fetch('/api/songs/upload', {
      method: 'POST',
      body: formData,
    });

    const data = await res.json();
    setUploading(false);

    if (res.ok) {
      setMessage('Upload successful! Redirecting...');
      setTimeout(() => router.push('/dashboard'), 1500);
    } else {
      setMessage(data.message || 'Upload failed');
    }
  };

  return (
    <div>
      <Navbar />
      <div className="container">
        <div style={{ maxWidth: '600px', margin: '2rem auto' }}>
          <h1 className="title">Upload New Song</h1>
          
          <div className="glass-card">
            {message && (
              <p style={{ 
                padding: '1rem', 
                borderRadius: '0.5rem', 
                background: message.includes('success') ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                color: message.includes('success') ? 'var(--success)' : 'var(--error)',
                marginBottom: '1.5rem',
                textAlign: 'center'
              }}>
                {message}
              </p>
            )}

            <form onSubmit={handleUpload}>
              <div className="input-group">
                <label>Song Title</label>
                <input 
                  type="text" 
                  value={title} 
                  onChange={(e) => setTitle(e.target.value)} 
                  placeholder="Enter song title"
                  required
                />
              </div>

              <div className="input-group">
                <label>Audio File (MP3)</label>
                <div style={{
                  border: '2px dashed var(--card-border)',
                  borderRadius: '0.5rem',
                  padding: '2rem',
                  textAlign: 'center',
                  background: 'rgba(255, 255, 255, 0.02)',
                  position: 'relative'
                }}>
                  <input 
                    type="file" 
                    accept="audio/mpeg" 
                    onChange={(e) => setFile(e.target.files[0])} 
                    required
                    style={{
                      position: 'absolute',
                      inset: 0,
                      opacity: 0,
                      cursor: 'pointer'
                    }}
                  />
                  <p style={{ color: 'var(--text-muted)' }}>
                    {file ? file.name : 'Click or drag MP3 file here'}
                  </p>
                </div>
              </div>

              <button 
                type="submit" 
                className="btn btn-primary" 
                style={{ width: '100%', marginTop: '1rem' }}
                disabled={uploading}
              >
                {uploading ? 'Uploading...' : 'Start Upload'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
