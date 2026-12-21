import { Route, Routes } from 'react-router-dom';
export const extra = [
  { path: '/settings', element: null },
];
export function App() {
  return (<Routes>
    <Route path="/" element={<Home />} />
    <Route path="/meals" element={<Meals />} />
    <Route path="/meals/:id" element={<Detail />} />
  </Routes>);
}
