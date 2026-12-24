// node tools/test-deinflect.mjs: the expected root must be among the candidates
import { createRequire } from 'node:module';
const { candidates } = createRequire(import.meta.url)('../js/deinflect.js');
const T = `membaca baca|mengkaji kaji|menulis tulis|menyapu sapu|perjalanan jalan|dimakan makan|memukul pukul|mengarang karang|mengambil ambil|mengecat cat|melihat lihat|menyanyi nyanyi|menanti nanti|memfitnah fitnah|mencari cari|mendengar dengar|menjual jual|menziarahi ziarah|menggunakan guna
berlari lari|bekerja kerja|belajar ajar|pelajar ajar|pelajaran ajar|berenang renang|terbaca baca|terasa rasa|tercapai capai|pembaca baca|penulis tulis|pengarang karang|penyapu sapu|pekerja kerja|petinju tinju|pelari lari|pengecat cat|perkataan kata|keadaan ada|kebaikan baik|kemudahan mudah|secantik cantik|sebaik-baiknya baik
makanan makan|bacalah baca|bukunya buku|rumahku rumah|siapakah siapa|dimakannya makan|mempelajari ajar|memperbesarkan besar|diperbesar besar|ketertiban tertib|keterlaluan lalu|buku-buku buku|buah-buahan buah|berjalan-jalan jalan|tolong-menolong tolong|kebudak-budakan budak|sayuran sayur|kubaca baca|pembangunan bangun|pendidikan didik|penyelesaian selesai|mengetahui tahu|memerlukan perlu|berpakaian pakai|menerima terima|mengeluarkan luar|kesihatan sihat|peperangan perang`;
let bad = 0;
for (const x of T.split(/[|\n]/)) { const [w, r] = x.trim().split(' '), c = candidates(w), i = c.findIndex(y => y.base === r); if (i < 0) { bad++; console.log('✗', w, r, '|', c.slice(0, 8).map(y => y.base).join(' ')); } }
console.log(bad ? `${bad} failed` : 'All passed'); process.exit(bad ? 1 : 0);
