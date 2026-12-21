if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && navigator.onLine) {
  const s = document.createElement('script');
  s.defer = true;
  s.src = '/_vercel/insights/script.js';
  document.head.appendChild(s);
}
