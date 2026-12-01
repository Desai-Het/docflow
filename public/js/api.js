// Small fetch wrapper shared by every page. All mutations send the CSRF header.
(function () {
  'use strict';

  class ApiError extends Error {
    constructor(status, message, body) {
      super(message);
      this.status = status;
      this.body = body;
    }
  }

  async function request(method, url, body, { isForm = false } = {}) {
    const headers = { 'X-Requested-With': 'DocFlow', Accept: 'application/json' };
    let payload;
    if (body !== undefined) {
      if (isForm) payload = body;
      else {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
    }
    let res;
    try {
      res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' });
    } catch {
      throw new ApiError(0, 'Network error. Check your connection and try again.');
    }
    let data = null;
    const type = res.headers.get('content-type') || '';
    if (type.includes('application/json')) data = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 401 && !url.startsWith('/api/auth/')) {
        // Come back to this page (e.g. a shared document link) after signing in.
        const next = window.location.pathname + window.location.search;
        window.location.href = `/?next=${encodeURIComponent(next)}`;
        return new Promise(() => {}); // navigation in progress
      }
      throw new ApiError(res.status, (data && data.error) || `Request failed (${res.status}).`, data);
    }
    return data;
  }

  window.DocFlow = Object.assign(window.DocFlow || {}, {
    ApiError,
    get: (url) => request('GET', url),
    post: (url, body) => request('POST', url, body),
    put: (url, body) => request('PUT', url, body),
    patch: (url, body) => request('PATCH', url, body),
    del: (url) => request('DELETE', url),
    upload: (url, formData) => request('POST', url, formData, { isForm: true }),
  });
})();
