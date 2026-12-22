import { Router } from 'express';
import {
  getSettings,
  saveSettings,
  listCatalog,
  createCatalogItem,
  updateCatalogItem,
  deleteCatalogItem
} from '../repo.js';
import { parseId, sendNotFound, sendValidation } from './util.js';

export function settingsRoutes(db) {
  const router = Router();

  router.get('/settings', (req, res) => {
    res.json({ settings: getSettings(db, req.user.id) });
  });

  router.put('/settings', (req, res) => {
    const result = saveSettings(db, req.user.id, req.body);
    if (!result.ok) return sendValidation(res, result.errors);
    res.json({ settings: result.settings });
  });

  /* ----------------------------- Catálogo ----------------------------- */

  router.get('/catalog', (req, res) => {
    res.json({ items: listCatalog(db, req.user.id) });
  });

  router.post('/catalog', (req, res) => {
    const result = createCatalogItem(db, req.user.id, req.body);
    if (result.error === 'VALIDATION') return sendValidation(res, result.errors);
    res.status(201).json({ item: result.item });
  });

  router.put('/catalog/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return sendNotFound(res, 'Item não encontrado.');
    const result = updateCatalogItem(db, req.user.id, id, req.body);
    if (result.error === 'NOT_FOUND') return sendNotFound(res, 'Item não encontrado.');
    if (result.error === 'VALIDATION') return sendValidation(res, result.errors);
    res.json({ item: result.item });
  });

  router.delete('/catalog/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return sendNotFound(res, 'Item não encontrado.');
    const ok = deleteCatalogItem(db, req.user.id, id);
    if (!ok) return sendNotFound(res, 'Item não encontrado.');
    res.status(204).end();
  });

  return router;
}
