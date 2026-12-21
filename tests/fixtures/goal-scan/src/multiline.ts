export const create = (m) => fetch('/api/meals', {
  method: 'POST',
  body: JSON.stringify(m),
});
export const save = (m) => fetch('/api/meals', options(m));
