import { Link } from 'react-router-dom';
export function Detail({ id }) {
  return <><Link to="/meals/42?x=1#top">Geri</Link><Link to={`/meals/${id}`}>Yenile</Link></>;
}
