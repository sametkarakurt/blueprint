import express from 'express';
const app = express();
app.get('/api/meals', (req, res) => res.json([]));
app.get('/api/meals/:id', (req, res) => res.json({}));
app.delete('/api/meals/:id', (req, res) => res.status(204).end());
