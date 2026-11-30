import {q,run,tx} from '../db.js';
import {esc,rp,coba} from '../app.js';

let tab='karyawan';

const now=()=>new Date().toISOString().slice(0,10);
const tanggal=v=>v?new Date(String(v).replace(' ','T')).toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'}):'-';

function setup(){
 run(`CREATE TABLE IF NOT EXISTS staf_karyawan(
  id INTEGER PRIMARY KEY,
  nama TEXT NOT NULL,
  jabatan TEXT NOT NULL,
  telepon TEXT,
  masuk TEXT,
  status TEXT NOT NULL DEFAULT 'AKTIF',
  skema TEXT NOT NULL DEFAULT 'BULANAN',
  upah REAL NOT NULL DEFAULT 0,
  tunjangan REAL NOT NULL DEFAULT 0,
  potongan REAL NOT NULL DEFAULT 0,
  komisi REAL NOT NULL DEFAULT 0,
  dibuat TEXT DEFAULT(datetime('now','localtime'))
 )`);

 run(`CREATE TABLE IF NOT EXISTS staf_kinerja(
  id INTEGER PRIMARY KEY,
  karyawan_id INTEGER NOT NULL,
  jenis TEXT NOT NULL,
  catatan TEXT NOT NULL,
  nilai REAL DEFAULT 0,
  evaluasi TEXT,
  tanggal TEXT NOT NULL,
  dibuat TEXT DEFAULT(datetime('now','localtime'))
 )`);

 run(`CREATE TABLE IF NOT EXISTS staf_pengajuan(
  id INTEGER PRIMARY KEY,
  karyawan_id INTEGER NOT NULL,
  jenis TEXT NOT NULL,
  mulai TEXT NOT NULL,
  selesai TEXT NOT NULL,
  alasan TEXT,
  potongan REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'DIAJUKAN',
  catatan TEXT,
  dibuat TEXT DEFAULT(datetime('now','localtime')),
  diputuskan TEXT
 )`);

 run(`CREATE TABLE IF NOT EXISTS staf_payroll(
  id INTEGER PRIMARY KEY,
  karyawan_id INTEGER NOT NULL,
  periode TEXT NOT NULL,
  upah REAL NOT NULL,
  tunjangan REAL NOT NULL,
  potongan REAL NOT NULL,
  komisi REAL NOT NULL,
  total REAL NOT NULL,
  dibuat TEXT DEFAULT(datetime('now','localtime')),
  UNIQUE(karyawan_id,periode)
 )`);
}

const pegawai=()=>q('SELECT * FROM staf_karyawan ORDER BY nama');

const pilihPegawai=(v='')=>pegawai().map(p=>
 `<option value="${p.id}" ${String(p.id)===String(v)?'selected':''}>
 ${esc(p.nama)} — ${esc(p.jabatan)}
 </option>`
).join('');

const panel=(title,desc,body)=>`
<section class="owner-panel">
 <h2>${title}</h2>
 <p class="manajemen-desc">${desc}</p>
 ${body}
</section>`;

function karyawan(){
 const d=pegawai();

 return `
 ${panel(
 'Tambah karyawan',
 'Masukkan data karyawan sebagai data induk seluruh modul Staf.',
 `<form id="staf-karyawan-form" class="manajemen-form">

 <label>Nama lengkap
 <input name="nama" required maxlength="100">
 </label>

 <label>Jabatan
 <input name="jabatan" required maxlength="80">
 </label>

 <label>Nomor telepon
 <input name="telepon" maxlength="30">
 </label>

 <label>Tanggal masuk
 <input name="masuk" type="date" value="${now()}">
 </label>

 <label>Skema upah
 <select name="skema">
 <option value="BULANAN">Bulanan</option>
 <option value="HARIAN">Harian</option>
 <option value="PER_JAM">Per jam</option>
 <option value="KOMISI">Komisi</option>
 </select>
 </label>

 <label>Upah pokok / tarif
 <input name="upah" type="number" min="0" step="1" value="0" required>
 </label>

 <label>Tunjangan default
 <input name="tunjangan" type="number" min="0" step="1" value="0">
 </label>

 <label>Potongan default
 <input name="potongan" type="number" min="0" step="1" value="0">
 </label>

 <label>Komisi default
 <input name="komisi" type="number" min="0" step="1" value="0">
 </label>

 <button class="utama">Tambah karyawan</button>
 </form>`
 )}

 ${panel(
 'Data karyawan',
 `${d.length} karyawan terdaftar.`,
 `<div class="manajemen-tabel-wrap">
 <table class="manajemen-tabel">
 <thead>
 <tr>
 <th>Nama</th>
 <th>Jabatan</th>
 <th>Skema</th>
 <th>Upah</th>
 <th>Status</th>
 <th>Aksi</th>
 </tr>
 </thead>
 <tbody>
 ${d.map(p=>`
 <tr>
 <td>
 <b>${esc(p.nama)}</b>
 <small class="manajemen-waktu">${esc(p.telepon||'-')}</small>
 </td>
 <td>${esc(p.jabatan)}</td>
 <td>${esc(p.skema)}</td>
 <td>${rp(p.upah)}</td>
 <td>${esc(p.status)}</td>
 <td>
 <button type="button" data-nonaktif="${p.id}" style="padding:6px 9px">
 ${p.status==='AKTIF'?'Nonaktifkan':'Aktifkan'}
 </button>
 <button type="button" data-hapuspegawai="${p.id}" style="padding:6px 9px">
 Hapus
 </button>
 </td>
 </tr>
 `).join('')||'<tr><td colspan="6">Belum ada karyawan.</td></tr>'}
 </tbody>
 </table>
 </div>`
 )}
 `;
}

function payroll(){
 const d=q(`
 SELECT p.*,k.nama,k.jabatan
 FROM staf_payroll p
 JOIN staf_karyawan k ON k.id=p.karyawan_id
 ORDER BY p.periode DESC,p.id DESC
 LIMIT 100
 `);

 return `
 ${panel(
 'Skema upah, tunjangan, potongan & komisi',
 'Atur nilai default melalui Daftar Karyawan. Nilai pada rekap dapat disesuaikan untuk setiap periode.',
 `<form id="staf-payroll-form" class="manajemen-form">

 <label>Karyawan
 <select name="pegawai" required>
 ${pilihPegawai()}
 </select>
 </label>

 <label>Periode gaji
 <input name="periode" type="month" value="${now().slice(0,7)}" required>
 </label>

 <label>Upah pokok
 <input name="upah" type="number" min="0" value="0" required>
 </label>

 <label>Tunjangan
 <input name="tunjangan" type="number" min="0" value="0" required>
 </label>

 <label>Potongan
 <input name="potongan" type="number" min="0" value="0" required>
 </label>

 <label>Payroll / komisi
 <input name="komisi" type="number" min="0" value="0" required>
 </label>

 <button class="utama">Simpan rekap gaji</button>
 </form>

 <p class="manajemen-desc">
 Total bersih dihitung otomatis:
 upah + tunjangan + komisi − potongan.
 </p>`
 )}

 ${panel(
 'Rekap periode gaji',
 'Rekap tersimpan sebagai snapshot periode.',
 `<div class="manajemen-tabel-wrap">
 <table class="manajemen-tabel">
 <thead>
 <tr>
 <th>Periode</th>
 <th>Karyawan</th>
 <th>Upah</th>
 <th>Tunjangan</th>
 <th>Komisi</th>
 <th>Potongan</th>
 <th>Total bersih</th>
 </tr>
 </thead>
 <tbody>
 ${d.map(x=>`
 <tr>
 <td>${esc(x.periode)}</td>
 <td>${esc(x.nama)}</td>
 <td>${rp(x.upah)}</td>
 <td>${rp(x.tunjangan)}</td>
 <td>${rp(x.komisi)}</td>
 <td>${rp(x.potongan)}</td>
 <td><b>${rp(x.total)}</b></td>
 </tr>
 `).join('')||'<tr><td colspan="7">Belum ada rekap gaji.</td></tr>'}
 </tbody>
 </table>
 </div>`
 )}
 `;
}

function kinerja(){
 const d=q(`
 SELECT c.*,k.nama
 FROM staf_kinerja c
 JOIN staf_karyawan k ON k.id=c.karyawan_id
 ORDER BY c.tanggal DESC,c.id DESC
 `);

 return `
 ${panel(
 'Catatan kinerja & disiplin',
 'Catat riwayat pelanggaran, penilaian, dan evaluasi setiap karyawan.',
 `<form id="staf-kinerja-form" class="manajemen-form">

 <label>Karyawan
 <select name="pegawai" required>
 ${pilihPegawai()}
 </select>
 </label>

 <label>Jenis catatan
 <select name="jenis">
 <option>RIWAYAT PELANGGARAN</option>
 <option>PENILAIAN</option>
 <option>EVALUASI</option>
 </select>
 </label>

 <label>Tanggal
 <input name="tanggal" type="date" value="${now()}" required>
 </label>

 <label>Nilai (opsional)
 <input name="nilai" type="number" min="0" max="100" step="0.1" placeholder="0–100">
 </label>

 <label>Catatan
 <textarea name="catatan" required rows="3"
 placeholder="Tuliskan kejadian, hasil penilaian, atau evaluasi"></textarea>
 </label>

 <label>Rencana tindak lanjut / evaluasi
 <textarea name="evaluasi" rows="2"></textarea>
 </label>

 <button class="utama">Simpan catatan</button>
 </form>`
 )}

 ${panel(
 'Riwayat catatan',
 'Semua catatan tersimpan berdasarkan karyawan dan tanggal.',
 `<div class="manajemen-tabel-wrap">
 <table class="manajemen-tabel">
 <thead>
 <tr>
 <th>Tanggal</th>
 <th>Karyawan</th>
 <th>Jenis</th>
 <th>Nilai</th>
 <th>Catatan</th>
 <th>Evaluasi</th>
 </tr>
 </thead>
 <tbody>
 ${d.map(x=>`
 <tr>
 <td>${tanggal(x.tanggal)}</td>
 <td>${esc(x.nama)}</td>
 <td>${esc(x.jenis)}</td>
 <td>${x.nilai??'-'}</td>
 <td>${esc(x.catatan)}</td>
 <td>${esc(x.evaluasi||'-')}</td>
 </tr>
 `).join('')||'<tr><td colspan="6">Belum ada catatan.</td></tr>'}
 </tbody>
 </table>
 </div>`
 )}
 `;
}

function pengajuan(){
 const d=q(`
 SELECT a.*,k.nama
 FROM staf_pengajuan a
 JOIN staf_karyawan k ON k.id=a.karyawan_id
 ORDER BY a.id DESC
 `);

 return `
 ${panel(
 'Form pengajuan izin, sakit & cuti',
 'Pengajuan masuk dengan status menunggu. Manajemen dapat menyetujui atau menolak serta mencatat dampak potongan gaji.',
 `<form id="staf-pengajuan-form" class="manajemen-form">

 <label>Karyawan
 <select name="pegawai" required>
 ${pilihPegawai()}
 </select>
 </label>

 <label>Jenis pengajuan
 <select name="jenis">
 <option>IZIN</option>
 <option>SAKIT</option>
 <option>CUTI</option>
 <option>LAINNYA</option>
 </select>
 </label>

 <label>Tanggal mulai
 <input name="mulai" type="date" value="${now()}" required>
 </label>

 <label>Tanggal selesai
 <input name="selesai" type="date" value="${now()}" required>
 </label>

 <label>Alasan
 <input name="alasan" maxlength="200" required>
 </label>

 <label>Potongan gaji (Rp)
 <input name="potongan" type="number" min="0" value="0">
 </label>

 <button class="utama">Kirim pengajuan</button>
 </form>`
 )}

 ${panel(
 'Status persetujuan',
 'Persetujuan dan nilai potongan tercatat. Potongan hanya masuk payroll setelah pengajuan disetujui.',
 `<div class="manajemen-tabel-wrap">
 <table class="manajemen-tabel">
 <thead>
 <tr>
 <th>Karyawan</th>
 <th>Jenis</th>
 <th>Periode</th>
 <th>Alasan</th>
 <th>Potongan</th>
 <th>Status</th>
 <th>Aksi</th>
 </tr>
 </thead>
 <tbody>
 ${d.map(x=>`
 <tr>
 <td>${esc(x.nama)}</td>
 <td>${esc(x.jenis)}</td>
 <td>${tanggal(x.mulai)} – ${tanggal(x.selesai)}</td>
 <td>${esc(x.alasan||'-')}</td>
 <td>${rp(x.potongan)}</td>
 <td>${esc(x.status)}</td>
 <td>
 ${x.status==='DIAJUKAN'?`
 <button type="button" data-keputusan="DISETUJUI" data-id="${x.id}" style="padding:6px">
 Setujui
 </button>
 <button type="button" data-keputusan="DITOLAK" data-id="${x.id}" style="padding:6px">
 Tolak
 </button>
 `:'-'}
 </td>
 </tr>
 `).join('')||'<tr><td colspan="7">Belum ada pengajuan.</td></tr>'}
 </tbody>
 </table>
 </div>`
 )}
 `;
}

export function stafView(){
 setup();

 const d=pegawai();

 const content=
 tab==='karyawan'?karyawan():
 tab==='payroll'?payroll():
 tab==='kinerja'?kinerja():
 pengajuan();

 const menunggu=q(`
 SELECT COUNT(*) n
 FROM staf_pengajuan
 WHERE status='DIAJUKAN'
 `)[0].n;

 return `
 <div class="owner-nav" role="tablist" aria-label="Menu Staf">

 ${[
 ['karyawan','01','Daftar Karyawan'],
 ['payroll','02','Penggajian, Kompensasi & Payroll/Komisi'],
 ['kinerja','03','Catatan Kinerja & Disiplin'],
 ['pengajuan','04','Pengajuan & Persetujuan']
 ].map(([v,no,label])=>`
 <button type="button"
 role="tab"
 aria-selected="${tab===v}"
 class="${tab===v?'on':''}"
 data-staf-tab="${v}">
 <span>${no}</span>${label}
 </button>
 `).join('')}

 </div>

 <div class="owner-metrik">

 <article class="owner-metrik-kartu">
 <span>Total karyawan</span>
 <strong>${d.length}</strong>
 <small>Terdaftar</small>
 </article>

 <article class="owner-metrik-kartu">
 <span>Karyawan aktif</span>
 <strong>${d.filter(x=>x.status==='AKTIF').length}</strong>
 <small>Status aktif</small>
 </article>

 <article class="owner-metrik-kartu">
 <span>Pengajuan menunggu</span>
 <strong>${menunggu}</strong>
 <small>Perlu persetujuan</small>
 </article>

 </div>

 ${content}
 `;
}

export function bindStaf(el,render){

 el.querySelectorAll('[data-staf-tab]').forEach(b=>{
  b.onclick=()=>{
   tab=b.dataset.stafTab;
   render();
  };
 });

 const fk=el.querySelector('#staf-karyawan-form');

 if(fk)fk.onsubmit=e=>{
  e.preventDefault();

  const f=e.currentTarget;

  coba(async()=>{
   await tx(()=>run(`
    INSERT INTO staf_karyawan(
     nama,jabatan,telepon,masuk,skema,
     upah,tunjangan,potongan,komisi
    ) VALUES(?,?,?,?,?,?,?,?,?)
   `,[
    f.nama.value.trim(),
    f.jabatan.value.trim(),
    f.telepon.value.trim(),
    f.masuk.value,
    f.skema.value,
    Number(f.upah.value),
    Number(f.tunjangan.value),
    Number(f.potongan.value),
    Number(f.komisi.value)
   ]));

   render();
  });
 };

 el.querySelectorAll('[data-nonaktif]').forEach(b=>{
  b.onclick=()=>coba(async()=>{
   const p=q(
    'SELECT status FROM staf_karyawan WHERE id=?',
    [+b.dataset.nonaktif]
   )[0];

   await tx(()=>run(
    'UPDATE staf_karyawan SET status=? WHERE id=?',
    [p.status==='AKTIF'?'NONAKTIF':'AKTIF',+b.dataset.nonaktif]
   ));

   render();
  });
 });

 el.querySelectorAll('[data-hapuspegawai]').forEach(b=>{
  b.onclick=()=>{
   const id=+b.dataset.hapuspegawai;

   if(!confirm('Hapus karyawan ini? Riwayat penggajian, kinerja, dan pengajuan tidak ikut dihapus.'))return;

   coba(async()=>{
    await tx(()=>run(
     'DELETE FROM staf_karyawan WHERE id=?',
     [id]
    ));

    render();
   });
  };
 });

 const fp=el.querySelector('#staf-payroll-form');

 if(fp){

  const sync=()=>{
   const p=pegawai().find(x=>x.id===Number(fp.pegawai.value));

   if(p){
    fp.upah.value=p.upah;
    fp.tunjangan.value=p.tunjangan;
    fp.potongan.value=p.potongan;
    fp.komisi.value=p.komisi;
   }
  };

  fp.pegawai.onchange=sync;
  sync();

  fp.onsubmit=e=>{
   e.preventDefault();

   const f=e.currentTarget;

   const v=[
    Number(f.upah.value),
    Number(f.tunjangan.value),
    Number(f.potongan.value),
    Number(f.komisi.value)
   ];

   if(v.some(x=>!Number.isFinite(x)||x<0))
    return alert('Nilai gaji tidak valid.');

   coba(async()=>{
    await tx(()=>run(`
     INSERT INTO staf_payroll(
      karyawan_id,periode,upah,tunjangan,
      potongan,komisi,total
     ) VALUES(?,?,?,?,?,?,?)
     ON CONFLICT(karyawan_id,periode)
     DO UPDATE SET
      upah=excluded.upah,
      tunjangan=excluded.tunjangan,
      potongan=excluded.potongan,
      komisi=excluded.komisi,
      total=excluded.total
    `,[
     Number(f.pegawai.value),
     f.periode.value,
     ...v,
     v[0]+v[1]+v[3]-v[2]
    ]));

    render();
   });
  };
 }

 const fg=el.querySelector('#staf-kinerja-form');

 if(fg)fg.onsubmit=e=>{
  e.preventDefault();

  const f=e.currentTarget;

  coba(async()=>{
   await tx(()=>run(`
    INSERT INTO staf_kinerja(
     karyawan_id,jenis,catatan,nilai,evaluasi,tanggal
    ) VALUES(?,?,?,?,?,?)
   `,[
    Number(f.pegawai.value),
    f.jenis.value,
    f.catatan.value.trim(),
    f.nilai.value===''?null:Number(f.nilai.value),
    f.evaluasi.value.trim(),
    f.tanggal.value
   ]));

   render();
  });
 };

 const fa=el.querySelector('#staf-pengajuan-form');

 if(fa)fa.onsubmit=e=>{
  e.preventDefault();

  const f=e.currentTarget;

  if(f.selesai.value<f.mulai.value)
   return alert('Tanggal selesai tidak boleh sebelum tanggal mulai.');

  coba(async()=>{
   await tx(()=>run(`
    INSERT INTO staf_pengajuan(
     karyawan_id,jenis,mulai,selesai,alasan,potongan
    ) VALUES(?,?,?,?,?,?)
   `,[
    Number(f.pegawai.value),
    f.jenis.value,
    f.mulai.value,
    f.selesai.value,
    f.alasan.value.trim(),
    Number(f.potongan.value||0)
   ]));

   render();
  });
 };

 el.querySelectorAll('[data-keputusan]').forEach(b=>{
  b.onclick=()=>coba(async()=>{
   await tx(()=>run(`
    UPDATE staf_pengajuan
    SET status=?,diputuskan=datetime('now','localtime')
    WHERE id=? AND status='DIAJUKAN'
   `,[
    b.dataset.keputusan,
    +b.dataset.id
   ]));

   render();
  });
 });

}
