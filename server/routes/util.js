export function sendError(res, status, code, message, extra = {}) {
  return res.status(status).json({ error: { code, message, ...extra } });
}

export function sendValidation(res, errors, message = 'Verifique os campos destacados.') {
  return res.status(422).json({ error: { code: 'VALIDATION', message, errors } });
}

export function sendNotFound(res, message = 'Recurso não encontrado.') {
  return sendError(res, 404, 'NOT_FOUND', message);
}

/** Converte ":id" para inteiro positivo; retorna null se inválido. */
export function parseId(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}
