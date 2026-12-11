import app from './index.js';

const routeParam = (value) => Array.isArray(value) ? value[0] : value;

export default function resourceHandler(req, res) {
  const resource = routeParam(req.query?.resource);
  const id = routeParam(req.query?.id);

  if (typeof resource !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(resource)) {
    return res.status(400).json({ error: 'Jenis data tidak ditemukan.' });
  }
  if (id !== undefined && (typeof id !== 'string' || !id || id.includes('/'))) {
    return res.status(400).json({ error: 'Data tidak ditemukan.' });
  }

  req.url = resource === 'support-feedback'
    ? `/api/support-feedback${id ? `/${encodeURIComponent(id)}` : ''}`
    : `/api/resources/${encodeURIComponent(resource)}${id ? `/${encodeURIComponent(id)}` : ''}`;
  return app(req, res);
}
