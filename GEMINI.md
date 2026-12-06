# Aturan Proyek: Auto TS (ChisaWeb Studio)

- User tidak mengoding manual. Selalu jalankan `npm install`, `npm run build`, perbaiki semua error TypeScript/Vite secara otomatis, dan pastikan build sukses 100% sebelum selesai.
- Jaga arsitektur tetap modular agar setiap komponen terpisah rapi.
- Gunakan React + TypeScript + Vite + Tailwind CSS + Lucide Icons + `tesseract.js`.
- 100% TANPA API AI EKSTERNAL (tanpa Gemini API, tanpa modal API Key, tanpa biaya token). Semua proses deteksi koordinat dan pembersihan gambar berjalan lokal di browser client-side.
- Kunci viewport utama ke `100dvh` dengan kontrol layar sentuh (`touch-action`) yang nyaman di layar HP agar halaman tidak ikut ter-scroll saat menggeser kanvas.
- 100% teks antarmuka (tombol, label, modal, placeholder, notifikasi error) wajib menggunakan Bahasa Indonesia yang natural.
