const $ = (id) => document.getElementById(id);
let token = null;
const labels = { menunggu_pembayaran: 'Menunggu pembayaran', diproses: 'Diproses', berhasil: 'Berhasil', selesai: 'Selesai', kedaluwarsa: 'Kedaluwarsa' };
const number = new Intl.NumberFormat('id-ID');
const currency = (n) => `Rp${number.format(n)}`;
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function loadReport() {
  $('report-message').textContent = 'Memuat laporan...';
  const query = new URLSearchParams();
  if ($('from').value) query.set('from', $('from').value);
  if ($('to').value) query.set('to', $('to').value);
  try {
    const response = await fetch(`/api/v1/admin/report?${query}`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 401) { signOut(); $('login-message').textContent = 'Sesi berakhir. Silakan masuk kembali.'; return; }
    if (response.status === 403) { signOut(); $('login-message').textContent = 'Akun ini belum memiliki akses admin.'; return; }
    if (!response.ok) throw new Error(response.status === 400 ? 'Periksa kembali rentang tanggal yang dipilih.' : 'Laporan tidak dapat dimuat. Coba lagi.');
    const { data } = await response.json();
    $('bookings').textContent = number.format(data.summary.bookings);
    $('participants').textContent = number.format(data.summary.participants);
    $('revenue').textContent = currency(data.summary.revenue);
    $('pending').textContent = number.format(data.summary.pending);
    $('recent').innerHTML = data.recent.map((r) => `<tr><td><b>${escapeHtml(r.nama_pemesan)}</b><small>${escapeHtml(r.nama_paket)} · ${escapeHtml(r.kode_pesanan)}</small></td><td>${escapeHtml(r.tanggal_kunjungan)}</td><td><span class="status">${escapeHtml(labels[r.status] || r.status)}</span></td><td>${currency(r.total)}</td></tr>`).join('');
    $('empty').hidden = data.recent.length > 0;
    $('statuses').innerHTML = data.statuses.map((r) => `<div><span>${escapeHtml(labels[r.status] || r.status)}</span><b>${number.format(r.count)}</b></div>`).join('') || '<p>Belum ada data.</p>';
    $('packages').innerHTML = data.packages.map((r, i) => `<div><span><i>${String(i + 1).padStart(2, '0')}</i> ${escapeHtml(r.nama_paket)}</span><b>${number.format(r.count)}</b></div>`).join('') || '<p>Belum ada data.</p>';
    $('report-message').textContent = '';
  } catch (error) { $('report-message').textContent = error.message || 'Laporan tidak dapat dimuat.'; }
}
function signOut() { token = null; $('dashboard').hidden = true; $('login').hidden = false; $('logout').hidden = true; $('recent').innerHTML = ''; $('statuses').innerHTML = ''; $('packages').innerHTML = ''; }
async function login(response) {
  $('login-message').textContent = 'Memeriksa akun...';
  try {
    const result = await fetch('/report/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id_token: response.credential }) });
    const data = await result.json();
    if (!result.ok) throw new Error(data.error?.message || 'Login gagal.');
    token = data.access_token;
    $('login').hidden = true; $('dashboard').hidden = false; $('logout').hidden = false;
    await loadReport();
  } catch (error) { $('login-message').textContent = error.message || 'Login gagal. Silakan coba kembali.'; }
}
$('filters').addEventListener('submit', (e) => { e.preventDefault(); loadReport(); });
$('reset').addEventListener('click', () => { $('filters').reset(); loadReport(); });
$('logout').addEventListener('click', signOut);
window.addEventListener('load', () => {
  if (!window.google?.accounts?.id) { $('login-message').textContent = 'Login Google tidak dapat dimuat. Periksa koneksi dan muat ulang halaman.'; return; }
  google.accounts.id.initialize({ client_id: '719232078562-6dj99gu23rhhogvln3hfqibq23emevb0.apps.googleusercontent.com', callback: login });
  google.accounts.id.renderButton($('google-button'), { theme: 'outline', size: 'large', text: 'signin_with', width: 280, locale: 'id' });
  $('login-message').textContent = '';
});
