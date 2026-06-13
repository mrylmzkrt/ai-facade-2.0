import './globals.css';

export const metadata = {
  title: 'Facade AI DXF',
  description: 'Convert facade photos into editable DXF base drawings.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
