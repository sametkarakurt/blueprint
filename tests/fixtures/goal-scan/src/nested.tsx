import { Route, Routes, Link } from 'react-router-dom';
export function Nested() {
  return (<Routes>
    <Route path="/meals"><Route path=":id" element={<Detail />} /></Route>
    <Route path="/docs/*" element={<Docs />} />
  </Routes>);
}
export const go = () => <Link to="/meals/42">Öğün</Link>;
