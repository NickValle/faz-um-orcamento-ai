export class ApiError extends Error {
  constructor(message, { status = 0, code = 'ERROR', errors = null, data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.data = data;
  }
}

const AUTH_FREE = [/^\/api\/auth\//, /^\/api\/public\//, /^\/api\/health$/];

async function request(method, url, body) {
  const init = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError('Sem conexão com o servidor. Verifique sua internet e tente novamente.', {
      code: 'NETWORK'
    });
  }

  if (res.status === 401 && !AUTH_FREE.some((re) => re.test(url))) {
    if (location.pathname !== '/entrar' && location.pathname !== '/login.html') {
      location.href = `/entrar?next=${encodeURIComponent(location.hash || '')}`;
    }
  }

  if (res.status === 204) return null;

  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const err = data?.error || {};
    throw new ApiError(err.message || `Erro ${res.status}`, {
      status: res.status,
      code: err.code || 'ERROR',
      errors: err.errors || null,
      data: err
    });
  }
  return data;
}

async function download(url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new ApiError('Não foi possível exportar os dados.', { status: res.status });
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename="?([^";]+)"?/.exec(cd);
  const name = m ? m[1] : 'download';
  const a = document.createElement('a');
  const objUrl = URL.createObjectURL(blob);
  a.href = objUrl;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 3000);
  return name;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body = {}) => request('PUT', url, body),
  patch: (url, body = {}) => request('PATCH', url, body),
  delete: (url) => request('DELETE', url),
  download
};
