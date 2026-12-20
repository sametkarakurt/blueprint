import { MenuIcon } from './icons';

export function Screen() {
  try { load(); } catch (e) {}
  console.log('debug');
  // TODO: taslak kaydet
  const ok = { color: '#ffffff', padding: 8, margin: 0 };
  const bad = { background: '#ff0000' };
  const gap = { marginTop: 13 };
  return (
    <button onClick={open}>
      <MenuIcon />
    </button>
  );
}
