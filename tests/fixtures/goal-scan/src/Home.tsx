import { Link, useNavigate } from 'react-router-dom';
export function Home() {
  // TODO: boş durum ekle
  const navigate = useNavigate();
  return (
    <div>
      <Link to="/reset-password">Şifremi unuttum</Link>
      <Link to="/meals?sort=date#top">Öğünler</Link>
      <button onClick={() => {}}>Paylaş</button>
      <a href="https://example.com/x">Dış</a>
      <button onClick={() => navigate('/settings')}>Ayarlar</button>
    </div>
  );
}
