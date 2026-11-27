/**
 * Слой доступа к API. Все данные — с бэкенда (server/index.js),
 * фронтенд не хранит секретов и не вызывает LLM напрямую.
 */

export class ApiError extends Error {
  constructor(code, message, status, details) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

async function request(path, { method = 'GET', body, raw = false } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK', 'Нет сети. Проверьте подключение', 0);
  }

  if (raw) {
    if (!response.ok) {
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        /* ignore */
      }
      throw new ApiError(
        payload?.error?.code || 'HTTP_ERROR',
        payload?.error?.message || `Ошибка ${response.status}`,
        response.status
      );
    }
    return response;
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    throw new ApiError(
      payload?.error?.code || 'HTTP_ERROR',
      payload?.error?.message || `Ошибка ${response.status}`,
      response.status,
      payload?.error?.details
    );
  }

  return payload;
}

/* ---------------- Сессия ---------------- */

export const getSession = () => request('/api/me');
export const refreshSession = () => request('/api/auth/refresh', { method: 'POST' });
export const login = (email, password) => request('/api/auth/login', { method: 'POST', body: { email, password } });
export const register = (email, password) => request('/api/auth/register', { method: 'POST', body: { email, password } });
export const loginAsGuest = () => request('/api/auth/guest', { method: 'POST' });
export const logout = () => request('/api/auth/logout', { method: 'POST' });
export const requestPasswordReset = (email) =>
  request('/api/auth/password-reset', { method: 'POST', body: { email } });

/* ---------------- Метаданные ---------------- */

export const getStyles = () => request('/api/meta/styles');
export const getLimits = () => request('/api/meta/limits');
export const getHealth = () => request('/api/health');

/* ---------------- Тарифы ---------------- */

export const getPlans = () => request('/api/plans');
export const activatePro = (days) =>
  request('/api/billing/activate', { method: 'POST', body: { plan: 'pro', days } });
export const cancelPlan = () => request('/api/billing/cancel', { method: 'POST' });

/* ---------------- Вордстат ---------------- */

export const suggestSeoKeys = ({ text, seoKeys = [], limit = 20 }) =>
  request('/api/wordstat/suggest', {
    method: 'POST',
    body: { text, seoKeys, limit },
  });

/* ---------------- Документы ---------------- */

export const listDocuments = () => request('/api/documents');
export const getDocument = (id) => request(`/api/documents/${id}`);
export const deleteDocument = (id) => request(`/api/documents/${id}`, { method: 'DELETE' });
export const deleteAllDocuments = () => request('/api/documents', { method: 'DELETE' });

export const createDocument = ({ text, title, seoKeys }) =>
  request('/api/documents', {
    method: 'POST',
    body: { text, title, seoKeys },
  });

export async function uploadDocument({ file, seoKeys, title }) {
  const form = new FormData();
  form.append('file', file);
  if (seoKeys?.length) form.append('seoKeys', seoKeys.join(','));
  if (title) form.append('title', title);

  let response;
  try {
    response = await fetch('/api/documents', {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    });
  } catch {
    throw new ApiError('NETWORK', 'Нет сети. Проверьте подключение', 0);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      payload?.error?.code || 'UPLOAD_ERROR',
      payload?.error?.message || 'Не удалось загрузить файл',
      response.status
    );
  }
  return payload;
}

/* ---------------- Генерация ---------------- */

export const startRewrite = (documentId, { styleId, mode = 'rewrite', seoKeys = [], tone }) =>
  request(`/api/documents/${documentId}/rewrite`, {
    method: 'POST',
    body: { styleId, mode, seoKeys, tone },
  });

export const getJob = (jobId) => request(`/api/jobs/${jobId}`);
export const cancelJob = (jobId) => request(`/api/jobs/${jobId}/cancel`, { method: 'POST' });

/** Опрос задачи до завершения. Возвращает финальный job. */
export async function waitForJob(jobId, { intervalMs = 700, onProgress, signal } = {}) {
  for (;;) {
    if (signal?.aborted) throw new ApiError('CANCELLED', 'Генерация отменена', 0);
    const { job } = await getJob(jobId);
    onProgress?.(job);

    if (job.status === 'done' || job.status === 'failed') return job;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/* ---------------- Версии ---------------- */

export const listVersions = (documentId) => request(`/api/documents/${documentId}/versions`);
export const getVersion = (id) => request(`/api/versions/${id}`);
export const saveVersion = (id, resultText) =>
  request(`/api/versions/${id}`, { method: 'PATCH', body: { resultText } });
export const rollbackVersion = (id) => request(`/api/versions/${id}/rollback`, { method: 'POST' });
export const getFacts = (id) => request(`/api/versions/${id}/facts`);

/* ---------------- Уникальность (Text.ru) ---------------- */

export const checkUniqueness = (versionId) =>
  request(`/api/versions/${versionId}/uniqueness`, { method: 'POST' });

export const getUniqueness = (versionId) => request(`/api/versions/${versionId}/uniqueness`);

/* ---------------- Экспорт ---------------- */

export async function downloadVersion(versionId, format = 'docx') {
  const response = await request(`/api/versions/${versionId}/export?format=${format}`, {
    raw: true,
  });
  const blob = await response.blob();

  const disposition = response.headers.get('Content-Disposition') || '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match ? match[1] : `tekst.${format}`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------------- Админка ---------------- */

export const adminOperations = () => request('/api/admin/operations');
export const adminErrors = () => request('/api/admin/errors');
export const adminLimits = () => request('/api/admin/limits');
export const adminUsers = () => request('/api/admin/users');
export const adminSetPlan = (userId, payload) =>
  request(`/api/admin/users/${userId}/plan`, { method: 'POST', body: payload });
export const adminRetry = (jobId) => request(`/api/admin/jobs/${jobId}/retry`, { method: 'POST' });

export const DEMO_TEXT = `Уважаемые пациенты!

В рамках нашего медицинского центра осуществляется проведение комплексного ультразвукового исследования. В настоящее время стоимость обследования составляет 2 400 ₽, при записи до 30.11.2026 действует скидка 20%.

Необходимо отметить, что приём ведёт Тетерников Александр Владимирович — кандидат медицинских наук, хирург и онколог. Консультация специалиста является бесплатной при проведении УЗИ в день визита.

Запись по телефону +7 (863) 33-33-966 или на сайте https://zdorovie-nazii.ru/. Количество исследований не ограничено.`;
