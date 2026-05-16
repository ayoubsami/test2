import './globals.css'

export const metadata = {
  title: 'SonicFlow - Your Personal Music Cloud',
  description: 'Upload and stream your favorite tracks anywhere.',
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <main>{children}</main>
      </body>
    </html>
  )
}
