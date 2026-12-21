import axios from 'axios';
export const list = () => fetch('/api/meals');
export const create = (m) => fetch('/api/meals', { method: 'POST', body: JSON.stringify(m) });
export const one = (id) => axios.get(`/api/meals/${id}`);
