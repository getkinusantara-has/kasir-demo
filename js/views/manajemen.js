import {panelImporMaster} from '../data-center.js';
import {q,run,tx} from '../db.js';
import {rp,esc,coba} from '../app.js';
import {unduhExcel,bacaExcel,tanggalTag} from '../xlsx-kit.js';

let bagian='inventori',kat='menu',sub='stok',edit=null,rsp=null,subStaf='gaji';
const angka=n=>Number(n||0).toLocaleString('id-ID');
const tanggal=s=>s?new Date(String(s).replace(' ','T')).toLocaleString('id-ID',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'-';

// ===== Inventori: Menu, Barang, Bahan Baku =====
// Menu memakai tabel menu + inventori_log yang sudah ada. Barang & Bahan Baku memakai tabel baru (aditif):
// inv_item, inv_log, inv_pengajuan. Database lama dan tabel transaksi tidak diubah.
const KAT={
 menu:{nama:'Menu',jenis:'inventori-menu',kode:'MENU',satuan:'porsi'},
 barang:{nama:'Barang',jenis:'inventori-barang',kode:'BARANG',satuan:'pcs'},
 bahan:{nama:'Bahan Baku',jenis:'inventori-bahan',kode:'BAHAN',satuan:'kg'}
};
const SUB=[['stok','Daftar stok'],['opname','Stock opname'],['terima','Penerimaan'],['ajuan','Pengajuan']];
const SUB_BAHAN=[...SUB,['resep','Resep menu'],['ramalan','Ramalan']];
const subKat=k=>k==='bahan'?SUB_BAHAN:SUB;
const MAKS=2147483647;

function siapkan(){
 run(`CREATE TABLE IF NOT EXISTS inventori_log(
  log_id INTEGER PRIMARY KEY,menu_id INTEGER,nama_menu TEXT NOT NULL,jenis TEXT NOT NULL,
  jumlah INTEGER NOT NULL,stok_sebelum INTEGER NOT NULL,stok_sesudah INTEGER NOT NULL,
  catatan TEXT,dibuat TEXT NOT NULL DEFAULT(datetime('now','localtime')))`);
 run(`CREATE TABLE IF NOT EXISTS inv_item(
  item_id INTEGER PRIMARY KEY,jenis TEXT NOT NULL CHECK(jenis IN('BARANG','BAHAN')),nama TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'pcs',stok REAL NOT NULL DEFAULT 0 CHECK(stok>=0),stok_min REAL NOT NULL DEFAULT 0 CHECK(stok_min>=0),
  dibuat TEXT NOT NULL DEFAULT(datetime('now','localtime')),UNIQUE(jenis,nama))`);
 run(`CREATE TABLE IF NOT EXISTS inv_log(
  log_id INTEGER PRIMARY KEY,jenis TEXT NOT NULL,item_id INTEGER,nama TEXT NOT NULL,aksi TEXT NOT NULL,
  jumlah REAL NOT NULL,stok_sebelum REAL NOT NULL,stok_sesudah REAL NOT NULL,catatan TEXT,
  dibuat TEXT NOT NULL DEFAULT(datetime('now','localtime')))`);
 run(`CREATE TABLE IF NOT EXISTS inv_pengajuan(
  pengajuan_id INTEGER PRIMARY KEY,jenis TEXT NOT NULL CHECK(jenis IN('MENU','BARANG','BAHAN')),nama TEXT NOT NULL,
  jumlah REAL NOT NULL CHECK(jumlah>0),satuan TEXT NOT NULL,alasan TEXT,
  status TEXT NOT NULL DEFAULT 'DIAJUKAN' CHECK(status IN('DIAJUKAN','DISETUJUI','DITOLAK','DIBATALKAN')),
  dibuat TEXT NOT NULL DEFAULT(datetime('now','localtime')),diputuskan TEXT,terkirim TEXT)`);
 run(`CREATE TABLE IF NOT EXISTS inv_resep(
  resep_id INTEGER PRIMARY KEY,menu_id INTEGER NOT NULL,bahan_id INTEGER NOT NULL,jumlah REAL NOT NULL CHECK(jumlah>0),UNIQUE(menu_id,bahan_id))`);
 run(`CREATE TABLE IF NOT EXISTS inv_ramalan(
  menu_id INTEGER PRIMARY KEY,porsi INTEGER NOT NULL CHECK(porsi>=0),diubah TEXT NOT NULL DEFAULT(datetime('now','localtime')))`);
 if(!q("SELECT 1 FROM pragma_table_info('inv_pengajuan') WHERE name='terkirim'").length)run('ALTER TABLE inv_pengajuan ADD COLUMN terkirim TEXT');
}
// Bentuk seragam: {id,nama,satuan,stok,stok_min,kategori?}. Menu: peringatan stok rendah di 10 atau kurang (seperti sebelumnya).
const items=k=>k==='menu'
 ?q("SELECT menu_id id,nama_menu nama,kategori,'' satuan,stok,10 stok_min FROM menu ORDER BY nama_menu")
 :q('SELECT item_id id,nama,satuan,stok,stok_min FROM inv_item WHERE jenis=? ORDER BY nama',[KAT[k].kode]);
const logs=(k,aksi,n)=>k==='menu'
 ?q('SELECT nama_menu nama,jumlah,stok_sebelum,stok_sesudah,catatan,dibuat FROM inventori_log WHERE jenis=? ORDER BY log_id DESC LIMIT ?',[aksi,n])
 :q('SELECT nama,jumlah,stok_sebelum,stok_sesudah,catatan,dibuat FROM inv_log WHERE jenis=? AND aksi=? ORDER BY log_id DESC LIMIT ?',[KAT[k].kode,aksi,n]);
const ajuanList=(k,n)=>q('SELECT * FROM inv_pengajuan WHERE jenis=? ORDER BY pengajuan_id DESC LIMIT ?',[KAT[k].kode,n]);
// Menu: bilangan bulat. Barang/Bahan Baku: boleh desimal (3 angka di belakang koma). null = tidak valid.
const hitung=(k,v)=>{const s=String(v??'').trim().replace(',','.');if(s==='')return null;const n=Number(s);if(!Number.isFinite(n))return null;return k==='menu'?Math.floor(n):Math.round(n*1000)/1000};
const bulat=n=>Math.round(n*1000)/1000;
// Harus dipanggil di dalam tx().
function setStok(k,item,baru,aksi,catatan){
 const jml=bulat(baru-item.stok);
 if(k==='menu'){
  run('UPDATE menu SET stok=? WHERE menu_id=?',[baru,item.id]);
  run('INSERT INTO inventori_log(menu_id,nama_menu,jenis,jumlah,stok_sebelum,stok_sesudah,catatan) VALUES(?,?,?,?,?,?,?)',[item.id,item.nama,aksi,jml,item.stok,baru,catatan]);
 }else{
  run('UPDATE inv_item SET stok=? WHERE item_id=?',[baru,item.id]);
  run('INSERT INTO inv_log(jenis,item_id,nama,aksi,jumlah,stok_sebelum,stok_sesudah,catatan) VALUES(?,?,?,?,?,?,?,?)',[KAT[k].kode,item.id,item.nama,aksi,jml,item.stok,baru,catatan]);
 }
}

function kepala(judul,deskripsi){return `<div class="owner-kepala"><div><span class="owner-eyebrow">MANAJEMEN / ${judul.toUpperCase()}</span><h1>${judul}</h1><p>${deskripsi}</p></div></div>`}
const pilih=(arr,aktif,attr)=>`<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">${arr.map(([v,n])=>`<button type="button" class="${v===aktif?'utama':''}" ${attr}="${v}">${n}</button>`).join('')}</div>`;
const opsi=it=>it.map(i=>`<option value="${i.id}">${esc(i.nama)} · stok ${angka(i.stok)}${i.satuan?' '+esc(i.satuan):''}</option>`).join('');
const badge=s=>s==='DIAJUKAN'?'<span class="owner-tag owner-tag-amber">Diajukan</span>':s==='DISETUJUI'?'<span class="manajemen-status aman">Disetujui</span>':`<span class="manajemen-status rendah">${s==='DITOLAK'?'Ditolak':'Dibatalkan'}</span>`;
const kosong=(a,b)=>`<div class="manajemen-kosong"><b>${a}</b>${b?`<span>${b}</span>`:''}</div>`;

function tabelRiwayat(k,aksi){
 const d=logs(k,aksi,10),op=aksi==='OPNAME';
 if(!d.length)return kosong(`Belum ada ${op?'stock opname':'penerimaan'} yang dicatat.`);
 return `<div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>Waktu</th><th>Item</th><th>${op?'Selisih':'Diterima'}</th><th>Stok</th><th>Catatan</th></tr></thead><tbody>${d.map(x=>`<tr><td>${tanggal(x.dibuat)}</td><td>${esc(x.nama)}</td><td>${x.jumlah>0?'+':''}${angka(x.jumlah)}</td><td>${angka(x.stok_sebelum)} → <b>${angka(x.stok_sesudah)}</b></td><td>${esc(x.catatan||'-')}</td></tr>`).join('')}</tbody></table></div>`;
}
function tabStok(k,it){
 const menu=k==='menu',c=KAT[k];
 const baris=it.map(i=>{const r=i.stok<=i.stok_min;return `<tr><td><b>${esc(i.nama)}</b></td>${menu?`<td>${esc(i.kategori||'Lainnya')}</td>`:`<td>${esc(i.satuan)}</td>`}<td><b>${angka(i.stok)}</b></td>${menu?'':`<td>${angka(i.stok_min)}</td>`}<td><span class="manajemen-status ${r?'rendah':'aman'}">${r?'Perlu diperiksa':'Tersedia'}</span></td>${menu?'':`<td><button type="button" data-ubah="${i.id}" style="padding:6px 10px;font-size:.78rem">Ubah</button> <button type="button" data-hapus="${i.id}" style="padding:6px 10px;font-size:.78rem">Hapus</button></td>`}</tr>`}).join('');
 const kol=menu?'<th>Menu</th><th>Kategori</th><th>Stok</th><th>Status</th>':'<th>Nama</th><th>Satuan</th><th>Stok</th><th>Minimum</th><th>Status</th><th>Aksi</th>';
 const tambah=menu
  ?'<div class="owner-catatan"><b>Menu baru</b><p>Menu ditambahkan oleh Owner lewat master menu. Di sini stok menu diatur lewat Stock opname dan Penerimaan.</p></div>'
  :`<section class="owner-panel"><h2>Tambah ${c.nama.toLowerCase()}</h2><p class="manajemen-desc">Daftarkan item baru. Stok awal tercatat sebagai riwayat opname. Stok minimum dipakai untuk penanda "Perlu diperiksa".</p><form id="f-item" class="manajemen-form"><label>Nama<input name="nama" maxlength="80" required></label><label>Satuan<input name="satuan" maxlength="20" value="${c.satuan}" required></label><label>Stok awal<input name="stok" type="number" min="0" step="any" inputmode="decimal" value="0" required></label><label>Stok minimum<input name="min" type="number" min="0" step="any" inputmode="decimal" value="0" required></label><button class="utama">Tambah item</button></form></section>`;
 const sunting=!menu&&it.find(x=>x.id===edit);
 const panelUbah=sunting?`<section class="owner-panel"><h2>Ubah ${esc(sunting.nama)}</h2><p class="manajemen-desc">Mengubah nama, satuan, dan stok minimum. Jumlah stok diubah lewat Stock opname atau Penerimaan.</p><form id="f-ubah" class="manajemen-form"><label>Nama<input name="nama" maxlength="80" value="${esc(sunting.nama)}" required></label><label>Satuan<input name="satuan" maxlength="20" value="${esc(sunting.satuan)}" required></label><label>Stok minimum<input name="min" type="number" min="0" step="any" inputmode="decimal" value="${sunting.stok_min}" required></label><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="utama">Simpan perubahan</button><button type="button" id="f-ubah-batal">Batal</button></div></form></section>`:'';
 return `${panelUbah}<section class="owner-panel"><div class="owner-panel-kepala"><div><h2>Daftar persediaan ${c.nama.toLowerCase()}</h2><p>${menu?'Stok saat ini dari master menu kasir':'Stok saat ini yang tercatat di perangkat ini'}</p></div><span class="owner-tag">${it.length} item</span></div>
 <div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr>${kol}</tr></thead><tbody>${baris||`<tr><td colspan="${menu?4:6}">Belum ada ${c.nama.toLowerCase()}.</td></tr>`}</tbody></table></div></section>${tambah}`;
}
function tabStokForm(k,it,tipe){
 const op=tipe==='opname',c=KAT[k];
 const form=it.length
  ?`<form id="f-${tipe}" class="manajemen-form"><label>${c.nama}<select name="pilih" required>${opsi(it)}</select></label><label>${op?'Jumlah fisik':'Jumlah diterima'}<input name="jumlah" type="number" min="${op?0:k==='menu'?1:0.001}" step="${k==='menu'?1:'any'}" inputmode="decimal" required></label><label>Catatan<input name="catatan" maxlength="160" placeholder="${op?'Contoh: hasil hitung akhir shift':'Contoh: penerimaan dari pemasok'}"></label><button class="utama">${op?'Simpan hasil opname':'Catat penerimaan'}</button></form>`
  :kosong(`Belum ada ${c.nama.toLowerCase()}.`,'Tambahkan dulu di tab Daftar stok.');
 return `<section class="owner-panel"><h2>${op?'Stock opname':'Penerimaan'} ${c.nama.toLowerCase()}</h2><p class="manajemen-desc">${op?'Sesuaikan stok sistem dengan hasil penghitungan fisik.':'Tambahkan jumlah yang diterima ke stok.'}</p>${form}</section>
 <section class="owner-panel manajemen-riwayat"><div class="owner-panel-kepala"><div><h2>Riwayat ${op?'stock opname':'penerimaan'}</h2><p>10 catatan terakhir</p></div></div>${tabelRiwayat(k,op?'OPNAME':'TERIMA')}</section>`;
}
function tabAjuan(k,it){
 const c=KAT[k],d=ajuanList(k,30);
 const tombol=x=>x.status==='DIAJUKAN'
  ?[['DISETUJUI','Setujui'],['DITOLAK','Tolak'],['DIBATALKAN','Batalkan']].map(([s,n])=>`<button type="button" data-st="${s}" data-id="${x.pengajuan_id}" style="padding:6px 10px;font-size:.78rem">${n}</button>`).join(' ')
  :x.status==='DISETUJUI'?'<button type="button" data-ke-terima style="padding:6px 10px;font-size:.78rem">Catat penerimaan</button>':'-';
 return `<section class="owner-panel"><h2>Ajukan ${c.nama.toLowerCase()}</h2><p class="manajemen-desc">Catat permintaan pengadaan. Keputusan Owner dicatat manual di sini; kirim ekspor Excel ke Owner bila perlu.</p>
 <form id="f-ajuan" class="manajemen-form"><label>Nama<input name="nama" list="dl-ajuan" maxlength="80" required autocomplete="off"></label><datalist id="dl-ajuan">${it.map(i=>`<option value="${esc(i.nama)}"></option>`).join('')}</datalist><label>Jumlah<input name="jumlah" type="number" min="${k==='menu'?1:0.001}" step="${k==='menu'?1:'any'}" inputmode="decimal" required></label><label>Satuan<input name="satuan" maxlength="20" value="${c.satuan}" required></label><label>Alasan<input name="alasan" maxlength="160" placeholder="Contoh: stok menipis menjelang akhir pekan"></label><button class="utama">Kirim pengajuan</button></form></section>
 <section class="owner-panel manajemen-riwayat"><div class="owner-panel-kepala"><div><h2>Daftar pengajuan</h2><p>Centang pengajuan yang perlu diketahui Owner, lalu kirim. Hanya yang berstatus Diajukan yang bisa dikirim.</p></div><button type="button" id="ajuan-kirim" class="utama">Kirim ke Owner (Excel)</button></div>${d.length?`<div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>Kirim</th><th>Waktu</th><th>Item</th><th>Jumlah</th><th>Alasan</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${d.map(x=>`<tr><td>${x.status==='DIAJUKAN'?`<input type="checkbox" data-kirim="${x.pengajuan_id}" ${x.terkirim?'':'checked'} aria-label="Kirim ke Owner" style="width:18px;height:18px;padding:0">`:'-'}</td><td>${tanggal(x.dibuat)}</td><td><b>${esc(x.nama)}</b></td><td>${angka(x.jumlah)} ${esc(x.satuan)}</td><td>${esc(x.alasan||'-')}</td><td>${badge(x.status)}${x.terkirim?`<small class="manajemen-waktu">Terkirim ke Owner ${tanggal(x.terkirim)}</small>`:''}${x.diputuskan?`<small class="manajemen-waktu">${tanggal(x.diputuskan)}</small>`:''}</td><td>${tombol(x)}</td></tr>`).join('')}</tbody></table></div>`:kosong('Belum ada pengajuan.')}</section>`;
}
// ===== Resep & ramalan: Bahan Baku -> Menu =====
const resepRows=id=>q('SELECT r.resep_id,r.bahan_id,r.jumlah,i.nama,i.satuan,i.stok FROM inv_resep r JOIN inv_item i ON i.item_id=r.bahan_id WHERE r.menu_id=? ORDER BY i.nama',[id]);
const cukupUntuk=r=>r.jumlah>0?Math.floor(Math.round(r.stok/r.jumlah*1e6)/1e6):Infinity;
// Porsi maksimal yang bisa dibuat dari stok sekarang + bahan yang menjadi pembatas.
const kapasitas=rows=>{if(!rows.length)return null;let min=Infinity,batas='';for(const r of rows){const n=cukupUntuk(r);if(n<min){min=n;batas=r.nama}}return{porsi:min,batas}};
function hitungRamalan(){
 const hari=Math.max(1,Math.floor(Number(q("SELECT nilai FROM pengaturan WHERE kunci='ramalan_hari'")[0]?.nilai)||7));
 const jual=new Map(q(`SELECT d.menu_id id,SUM(d.qty) n FROM detail_transaksi d JOIN transaksi t ON t.transaksi_id=d.transaksi_id WHERE t.status='LUNAS' AND date(t.waktu_transaksi)>=date('now','localtime','-27 days') GROUP BY d.menu_id`).map(x=>[x.id,x.n]));
 const awal=q(`SELECT CAST(julianday(date('now','localtime'))-julianday(MIN(date(waktu_transaksi))) AS INTEGER)+1 h FROM transaksi WHERE status='LUNAS' AND date(waktu_transaksi)>=date('now','localtime','-27 days')`)[0]?.h;
 const hariData=Math.min(28,Math.max(1,awal||1));
 const manual=new Map(q('SELECT menu_id id,porsi FROM inv_ramalan').map(x=>[x.id,x.porsi]));
 const resep=q('SELECT menu_id,bahan_id,jumlah FROM inv_resep'),ada=new Set(resep.map(r=>r.menu_id));
 const menus=q('SELECT menu_id id,nama_menu nama FROM menu ORDER BY nama_menu').map(m=>{
  const avg=(jual.get(m.id)||0)/hariData,otomatis=Math.ceil(Math.round(avg*hari*1000)/1000),man=manual.has(m.id)?manual.get(m.id):null;
  return{...m,avg,otomatis,manual:man,pakai:man??otomatis,ada:ada.has(m.id)}});
 const pakai=new Map(menus.map(m=>[m.id,m.pakai])),butuh=new Map();
 for(const r of resep){const p=pakai.get(r.menu_id)||0;if(p>0)butuh.set(r.bahan_id,bulat((butuh.get(r.bahan_id)||0)+p*r.jumlah))}
 const bahan=items('bahan').filter(b=>butuh.has(b.id)).map(b=>{const bt=butuh.get(b.id);return{...b,butuh:bt,kurang:Math.max(0,bulat(bt-b.stok))}});
 return{hari,hariData,menus,bahan,tanpa:menus.filter(m=>m.pakai>0&&!m.ada).map(m=>m.nama)};
}
const tombolKecil='style="padding:6px 10px;font-size:.78rem"';
function tabelButuh(rows,porsi){
 return `<div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>Bahan</th><th>Dibutuhkan</th><th>Stok</th><th>Status</th></tr></thead><tbody>${rows.map(r=>{const b=bulat(r.jumlah*porsi),kurang=b>r.stok;return `<tr><td><b>${esc(r.nama)}</b></td><td>${angka(b)} ${esc(r.satuan)}</td><td>${angka(r.stok)} ${esc(r.satuan)}</td><td><span class="manajemen-status ${kurang?'rendah':'aman'}">${kurang?`Kurang ${angka(bulat(b-r.stok))}`:'Cukup'}</span></td></tr>`}).join('')}</tbody></table></div>`;
}
function tabResep(it){
 const menus=q('SELECT menu_id id,nama_menu nama,stok FROM menu ORDER BY nama_menu');
 const baris=menus.map(m=>{const r=resepRows(m.id),k=kapasitas(r);return `<tr><td><b>${esc(m.nama)}</b></td><td>${r.length||'-'}</td><td>${k?`<b>${angka(k.porsi)}</b> porsi`:'Belum ada resep'}</td><td>${k?esc(k.batas):'-'}</td><td>${angka(m.stok)}</td><td><button type="button" data-atur="${m.id}" ${tombolKecil}>${r.length?'Atur resep':'Buat resep'}</button></td></tr>`}).join('');
 const pm=menus.find(m=>m.id===rsp);let panel='';
 if(pm){
  const r=resepRows(pm.id),k=kapasitas(r);
  panel=`<section class="owner-panel"><div class="owner-panel-kepala"><div><h2>Resep ${esc(pm.nama)}</h2><p>Bahan baku untuk 1 porsi. ${k?`Dengan stok sekarang bisa dibuat <b>${angka(k.porsi)}</b> porsi (dibatasi ${esc(k.batas)}).`:'Belum ada bahan di resep ini.'}</p></div><button type="button" id="resep-tutup">Tutup</button></div>
  ${r.length?`<div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>Bahan</th><th>Per porsi</th><th>Stok</th><th>Cukup untuk</th><th>Aksi</th></tr></thead><tbody>${r.map(x=>`<tr><td><b>${esc(x.nama)}</b></td><td>${angka(x.jumlah)} ${esc(x.satuan)}</td><td>${angka(x.stok)} ${esc(x.satuan)}</td><td>${angka(cukupUntuk(x))} porsi</td><td><button type="button" data-rhapus="${x.resep_id}" ${tombolKecil}>Hapus</button></td></tr>`).join('')}</tbody></table></div>`:''}
  ${it.length?`<form id="f-resep" class="manajemen-form" style="margin-top:14px"><label>Bahan baku<select name="pilih" required>${opsi(it)}</select></label><label>Jumlah per 1 porsi<input name="jumlah" type="number" min="0.001" step="any" inputmode="decimal" required></label><button class="utama">Simpan bahan ke resep</button></form>`:kosong('Belum ada bahan baku.','Tambahkan dulu di tab Daftar stok.')}
  ${r.length?`<div class="manajemen-form" style="margin-top:14px"><label>Alat hitung: mau buat berapa porsi?<input id="hit-porsi" type="number" min="0" step="1" inputmode="numeric" placeholder="Contoh: 40"></label><div id="hit-hasil"></div></div>`:''}</section>`;
 }
 return `${panel}<section class="owner-panel"><div class="owner-panel-kepala"><div><h2>Resep menu</h2><p>Hubungkan bahan baku ke menu untuk menghitung berapa porsi yang bisa dibuat dari stok sekarang.</p></div><span class="owner-tag">${menus.length} menu</span></div><div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>Menu</th><th>Jumlah bahan</th><th>Bisa dibuat</th><th>Bahan pembatas</th><th>Stok menu</th><th>Aksi</th></tr></thead><tbody>${baris||'<tr><td colspan="6">Belum ada menu.</td></tr>'}</tbody></table></div></section>`;
}
function tabRamalan(){
 const h=hitungRamalan(),kurang=h.bahan.filter(b=>b.kurang>0);
 const hasil=h.bahan.length
  ?`<div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>Bahan</th><th>Dibutuhkan</th><th>Stok</th><th>Selisih</th><th>Status</th></tr></thead><tbody>${h.bahan.map(b=>`<tr><td><b>${esc(b.nama)}</b></td><td>${angka(b.butuh)} ${esc(b.satuan)}</td><td>${angka(b.stok)} ${esc(b.satuan)}</td><td>${b.kurang?'-'+angka(b.kurang):'+'+angka(bulat(b.stok-b.butuh))} ${esc(b.satuan)}</td><td><span class="manajemen-status ${b.kurang?'rendah':'aman'}">${b.kurang?'Kurang':'Cukup'}</span></td></tr>`).join('')}</tbody></table></div>`
  :kosong('Belum ada kebutuhan bahan.','Buat resep di tab Resep menu dan isi ramalan di atas.');
 return `<section class="owner-panel"><h2>Ramalan penjualan</h2><p class="manajemen-desc">Ramalan otomatis = rata-rata penjualan harian (data maksimal 28 hari terakhir, saat ini ${h.hariData} hari) dikali jumlah hari. Isi kolom manual untuk menggantinya, kosongkan untuk kembali memakai otomatis.</p>
 <form id="f-ramalan" class="manajemen-form"><label>Ramalan untuk berapa hari<input name="hari" type="number" min="1" max="366" step="1" value="${h.hari}" required style="max-width:160px"></label>
 <div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>Menu</th><th>Rata-rata/hari</th><th>Otomatis</th><th>Manual (porsi)</th><th>Dipakai</th></tr></thead><tbody>${h.menus.map(m=>`<tr><td><b>${esc(m.nama)}</b>${m.ada?'':' <small class="manajemen-waktu">belum ada resep</small>'}</td><td>${angka(Math.round(m.avg*10)/10)}</td><td>${angka(m.otomatis)}</td><td><input name="m_${m.id}" type="number" min="0" step="1" inputmode="numeric" value="${m.manual??''}" style="width:110px;padding:6px 8px" placeholder="otomatis"></td><td><b>${angka(m.pakai)}</b> porsi</td></tr>`).join('')||'<tr><td colspan="5">Belum ada menu.</td></tr>'}</tbody></table></div>
 <button class="utama">Simpan ramalan</button></form></section>
 <section class="owner-panel manajemen-riwayat"><div class="owner-panel-kepala"><div><h2>Kebutuhan bahan baku</h2><p>Untuk ramalan ${h.hari} hari ke depan, dibanding stok sekarang</p></div>${kurang.length?`<button type="button" id="ajuan-ramalan" class="utama">Ajukan yang kurang (${kurang.length})</button>`:''}</div>${hasil}</section>
 ${h.tanpa.length?`<div class="owner-catatan"><b>Resep belum lengkap</b><p>Menu berikut punya ramalan tetapi belum punya resep, jadi kebutuhan bahannya belum ikut terhitung: ${h.tanpa.map(esc).join(', ')}.</p></div>`:''}`;
}
function inventori(){
 siapkan();
 const c=KAT[kat],it=items(kat),rendah=it.filter(i=>i.stok<=i.stok_min).length;
 const tunggu=q("SELECT COUNT(*) n FROM inv_pengajuan WHERE jenis=? AND status='DIAJUKAN'",[c.kode])[0].n;
 const total=kat==='menu'?`Total stok ${angka(it.reduce((a,m)=>a+Number(m.stok||0),0))}`:'Item terdaftar';
 const isi=sub==='stok'?tabStok(kat,it):sub==='opname'||sub==='terima'?tabStokForm(kat,it,sub):sub==='resep'&&kat==='bahan'?tabResep(it):sub==='ramalan'&&kat==='bahan'?tabRamalan():tabAjuan(kat,it);
 return `${kepala('Inventori','Pantau persediaan Menu, Barang, dan Bahan Baku. Catat stock opname, penerimaan, dan pengajuan.')}
 ${pilih(Object.entries(KAT).map(([v,x])=>[v,x.nama]),kat,'data-kat')}
 <div class="owner-metrik"><article class="owner-metrik-kartu"><span>Jumlah ${c.nama.toLowerCase()}</span><strong>${angka(it.length)}</strong><small>${total}</small></article><article class="owner-metrik-kartu"><span>Stok rendah</span><strong>${angka(rendah)}</strong><small>${kat==='menu'?'Stok 10 atau kurang':'Stok di bawah atau sama dengan minimum'}</small></article><article class="owner-metrik-kartu"><span>Pengajuan menunggu</span><strong>${angka(tunggu)}</strong><small>Berstatus Diajukan</small></article></div>
 <section class="owner-panel"><div class="owner-panel-kepala"><div><h2>${c.nama}</h2><p>Impor dan ekspor data ${c.nama.toLowerCase()} dalam Excel (.xlsx)</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" id="inv-ekspor">Ekspor Excel</button><button type="button" id="inv-impor" class="utama">Impor Excel</button><input type="file" id="inv-file" accept=".xlsx" hidden></div></div>
 ${pilih(subKat(kat),sub,'data-sub')}</section>
 ${isi}
 <div class="owner-catatan"><b>Catatan</b><p>${kat==='menu'?'Perubahan stok menu langsung memengaruhi stok yang tersedia di Kasir. ':''}Setiap perubahan stok dicatat pada riwayat. Impor Excel memakai sheet "stok" dari file hasil ekspor; kolom dan nama sheet jangan diubah.</p></div>`;
}

// ===== Ekspor / impor Excel per kategori =====
async function ekspor(k){
 const it=items(k),menu=k==='menu';
 const kolStok=menu?['nama_menu','kategori','stok']:['nama','satuan','stok','stok_min'];
 const barisStok=it.map(i=>menu?{nama_menu:i.nama,kategori:i.kategori||'',stok:i.stok}:{nama:i.nama,satuan:i.satuan,stok:i.stok,stok_min:i.stok_min});
 const kolLog=['waktu','item','jumlah','stok_sebelum','stok_sesudah','catatan'];
 const barisLog=aksi=>logs(k,aksi,100000).map(x=>({waktu:x.dibuat,item:x.nama,jumlah:x.jumlah,stok_sebelum:x.stok_sebelum,stok_sesudah:x.stok_sesudah,catatan:x.catatan||''}));
 const kolAjuan=['waktu','item','jumlah','satuan','alasan','status','diputuskan'];
 const barisAjuan=ajuanList(k,100000).map(x=>({waktu:x.dibuat,item:x.nama,jumlah:x.jumlah,satuan:x.satuan,alasan:x.alasan||'',status:x.status,diputuskan:x.diputuskan||''}));
 const tabel={
  stok:{kolom:kolStok,baris:barisStok},
  opname:{kolom:kolLog,baris:barisLog('OPNAME')},
  penerimaan:{kolom:kolLog,baris:barisLog('TERIMA')},
  pengajuan:{kolom:kolAjuan,baris:barisAjuan}};
 if(k==='bahan'){
  const h=hitungRamalan();
  tabel.resep={kolom:['menu','bahan','jumlah_per_porsi','satuan'],baris:q('SELECT m.nama_menu menu,i.nama bahan,r.jumlah jumlah_per_porsi,i.satuan satuan FROM inv_resep r JOIN menu m ON m.menu_id=r.menu_id JOIN inv_item i ON i.item_id=r.bahan_id ORDER BY m.nama_menu,i.nama')};
  tabel.ramalan={kolom:['menu','hari','otomatis','manual','dipakai'],baris:h.menus.map(m=>({menu:m.nama,hari:h.hari,otomatis:m.otomatis,manual:m.manual??'',dipakai:m.pakai}))};
 }
 await unduhExcel(`inventori-${k}-${tanggalTag()}.xlsx`,KAT[k].jenis,tabel);
}
// Sheet "stok" menjadi acuan. Menu: nama harus cocok dengan master, stok disetel lewat opname. Barang/Bahan Baku: nama baru ditambahkan,
// nama yang sudah ada diperbarui (satuan, minimum, stok lewat opname). Semua baris diperiksa dulu; satu baris salah membatalkan seluruh impor.
async function impor(k,file){
 const {sheets}=await bacaExcel(file,KAT[k].jenis);
 const rows=sheets.stok;if(!rows)throw Error('Sheet "stok" tidak ditemukan di file ini.');
 const menu=k==='menu',kn=menu?'nama_menu':'nama',it=items(k),peta=new Map(it.map(i=>[i.nama.trim().toLowerCase(),i]));
 const baru=[],ubah=[],salah=[],lihat=new Set();
 rows.forEach((r,n)=>{
  const no=n+2,nama=String(r[kn]??'').trim();
  if(!nama&&Object.values(r).every(v=>String(v).trim()===''))return;
  if(!nama)return salah.push(`Baris ${no}: nama kosong`);
  if(nama.length>80)return salah.push(`Baris ${no}: nama terlalu panjang`);
  const kunci=nama.toLowerCase();if(lihat.has(kunci))return salah.push(`Baris ${no}: "${nama}" muncul lebih dari sekali`);lihat.add(kunci);
  const stok=hitung(k,r.stok);if(stok===null||stok<0||stok>MAKS)return salah.push(`Baris ${no}: stok "${nama}" tidak valid`);
  const ada=peta.get(kunci);
  if(menu){
   if(!ada)return salah.push(`Baris ${no}: menu "${nama}" tidak ada di master menu`);
   if(ada.stok!==stok)ubah.push({item:ada,stok});
   return;
  }
  const satuan=String(r.satuan??'').trim()||ada?.satuan||KAT[k].satuan;
  if(satuan.length>20)return salah.push(`Baris ${no}: satuan "${nama}" terlalu panjang`);
  const min=String(r.stok_min??'').trim()===''?(ada?ada.stok_min:0):hitung(k,r.stok_min);
  if(min===null||min<0||min>MAKS)return salah.push(`Baris ${no}: stok minimum "${nama}" tidak valid`);
  if(!ada)baru.push({nama,satuan,stok,min});
  else if(ada.stok!==stok||ada.satuan!==satuan||ada.stok_min!==min)ubah.push({item:ada,stok,satuan,min});
 });
 if(salah.length)throw Error('Impor dibatalkan. Perbaiki dulu:\n'+salah.slice(0,8).join('\n')+(salah.length>8?`\n...dan ${salah.length-8} baris lain`:''));
 if(!baru.length&&!ubah.length)return alert('Tidak ada perubahan. Data di file sudah sama dengan data di perangkat ini.');
 if(!confirm(`Impor ${KAT[k].nama}:\n- ${baru.length} item baru\n- ${ubah.length} item diperbarui\n\nStok yang berbeda akan dicatat sebagai stock opname (catatan "Impor Excel"). Lanjutkan?`))return;
 await tx(()=>{
  for(const b of baru){
   run('INSERT INTO inv_item(jenis,nama,satuan,stok,stok_min) VALUES(?,?,?,0,?)',[KAT[k].kode,b.nama,b.satuan,b.min]);
   const id=q('SELECT last_insert_rowid() id')[0].id;
   if(b.stok>0)setStok(k,{id,nama:b.nama,stok:0},b.stok,'OPNAME','Stok awal (impor Excel)');
  }
  for(const u of ubah){
   if(!menu)run('UPDATE inv_item SET satuan=?,stok_min=? WHERE item_id=?',[u.satuan,u.min,u.item.id]);
   if(u.item.stok!==u.stok)setStok(k,u.item,u.stok,'OPNAME','Impor Excel');
  }
 });
 alert(`Impor selesai. ${baru.length} item baru, ${ubah.length} item diperbarui.`);
}

function pasang(el,render){
 const k=kat;
 el.querySelectorAll('[data-kat]').forEach(b=>b.onclick=()=>{kat=b.dataset.kat;sub='stok';edit=null;rsp=null;render()});
 el.querySelectorAll('[data-sub]').forEach(b=>b.onclick=()=>{sub=b.dataset.sub;edit=null;rsp=null;render()});
 const bEks=el.querySelector('#inv-ekspor');if(bEks)bEks.onclick=()=>coba(()=>ekspor(k));
 const bImp=el.querySelector('#inv-impor'),file=el.querySelector('#inv-file');
 if(bImp&&file){bImp.onclick=()=>file.click();file.onchange=()=>coba(async()=>{try{const f=file.files[0];if(!f)return;await impor(k,f);render()}finally{file.value=''}})}
 const opname=el.querySelector('#f-opname');if(opname)opname.onsubmit=e=>{e.preventDefault();const f=e.currentTarget,item=items(k).find(x=>x.id===+f.pilih.value),baru=hitung(k,f.jumlah.value);
  if(!item||baru===null||baru<0||baru>MAKS)return alert('Jumlah stok tidak valid.');
  coba(async()=>{await tx(()=>setStok(k,item,baru,'OPNAME',f.catatan.value.trim()));render()})};
 const terima=el.querySelector('#f-terima');if(terima)terima.onsubmit=e=>{e.preventDefault();const f=e.currentTarget,item=items(k).find(x=>x.id===+f.pilih.value),jml=hitung(k,f.jumlah.value);
  if(!item||jml===null||jml<=0||item.stok+jml>MAKS)return alert('Jumlah penerimaan tidak valid.');
  coba(async()=>{await tx(()=>setStok(k,item,bulat(item.stok+jml),'TERIMA',f.catatan.value.trim()));render()})};
 const tambah=el.querySelector('#f-item');if(tambah)tambah.onsubmit=e=>{e.preventDefault();const f=e.currentTarget,nama=f.nama.value.trim(),satuan=f.satuan.value.trim(),stok=hitung(k,f.stok.value),min=hitung(k,f.min.value);
  if(!nama||!satuan)return alert('Nama dan satuan wajib diisi.');
  if(stok===null||stok<0||stok>MAKS||min===null||min<0||min>MAKS)return alert('Stok awal atau stok minimum tidak valid.');
  if(items(k).some(x=>x.nama.trim().toLowerCase()===nama.toLowerCase()))return alert(`"${nama}" sudah ada di daftar.`);
  coba(async()=>{await tx(()=>{run('INSERT INTO inv_item(jenis,nama,satuan,stok,stok_min) VALUES(?,?,?,0,?)',[KAT[k].kode,nama,satuan,min]);const id=q('SELECT last_insert_rowid() id')[0].id;if(stok>0)setStok(k,{id,nama,stok:0},stok,'OPNAME','Stok awal')});render()})};
 el.querySelectorAll('[data-ubah]').forEach(b=>b.onclick=()=>{edit=+b.dataset.ubah;render()});
 const batal=el.querySelector('#f-ubah-batal');if(batal)batal.onclick=()=>{edit=null;render()};
 const ubah=el.querySelector('#f-ubah');if(ubah)ubah.onsubmit=e=>{e.preventDefault();const f=e.currentTarget,id=edit,nama=f.nama.value.trim(),satuan=f.satuan.value.trim(),min=hitung(k,f.min.value),item=items(k).find(x=>x.id===id);
  if(!item)return alert('Item tidak ditemukan.');
  if(!nama||!satuan)return alert('Nama dan satuan wajib diisi.');
  if(min===null||min<0||min>MAKS)return alert('Stok minimum tidak valid.');
  if(items(k).some(x=>x.id!==id&&x.nama.trim().toLowerCase()===nama.toLowerCase()))return alert(`"${nama}" sudah dipakai item lain.`);
  coba(async()=>{await tx(()=>{run('UPDATE inv_item SET nama=?,satuan=?,stok_min=? WHERE item_id=?',[nama,satuan,min,id]);if(nama!==item.nama)run('UPDATE inv_log SET nama=? WHERE jenis=? AND item_id=?',[nama,KAT[k].kode,id])});edit=null;render()})};
 el.querySelectorAll('[data-hapus]').forEach(b=>b.onclick=()=>{const id=+b.dataset.hapus,item=items(k).find(x=>x.id===id);if(!item)return;
  if(!confirm(`Hapus "${item.nama}" dari daftar ${KAT[k].nama.toLowerCase()}?\n\nStok saat ini: ${angka(item.stok)} ${item.satuan}. Riwayat opname dan penerimaan tetap tersimpan.${k==='bahan'&&q('SELECT 1 FROM inv_resep WHERE bahan_id=?',[id]).length?'\nBahan ini juga akan dihapus dari resep menu.':''}`))return;
  coba(async()=>{await tx(()=>{if(k==='bahan')run('DELETE FROM inv_resep WHERE bahan_id=?',[id]);run('DELETE FROM inv_item WHERE item_id=?',[id])});if(edit===id)edit=null;render()})});
  el.querySelectorAll('[data-atur]').forEach(b=>b.onclick=()=>{rsp=+b.dataset.atur;render()});  
 const tutup=el.querySelector('#resep-tutup');if(tutup)tutup.onclick=()=>{rsp=null;render()};
 const fResep=el.querySelector('#f-resep');if(fResep)fResep.onsubmit=e=>{e.preventDefault();const f=e.currentTarget,bahan=items('bahan').find(x=>x.id===+f.pilih.value),jml=hitung('bahan',f.jumlah.value);
  if(!rsp||!q('SELECT 1 FROM menu WHERE menu_id=?',[rsp]).length)return alert('Menu tidak ditemukan.');
  if(!bahan)return alert('Bahan baku tidak ditemukan.');
  if(jml===null||jml<=0||jml>MAKS)return alert('Jumlah per porsi tidak valid.');
  const m=rsp;coba(async()=>{await tx(()=>run('INSERT INTO inv_resep(menu_id,bahan_id,jumlah) VALUES(?,?,?) ON CONFLICT(menu_id,bahan_id) DO UPDATE SET jumlah=excluded.jumlah',[m,bahan.id,jml]));render()})};
 el.querySelectorAll('[data-rhapus]').forEach(b=>b.onclick=()=>{const id=+b.dataset.rhapus;coba(async()=>{await tx(()=>run('DELETE FROM inv_resep WHERE resep_id=?',[id]));render()})});
 const hit=el.querySelector('#hit-porsi'),hitHasil=el.querySelector('#hit-hasil');
 if(hit&&hitHasil)hit.oninput=()=>{const n=Math.floor(Number(String(hit.value).replace(',','.')));const r=rsp?resepRows(rsp):[];
  if(!r.length||!Number.isFinite(n)||n<=0){hitHasil.innerHTML='';return}
  hitHasil.innerHTML=tabelButuh(r,n)};
 const fRam=el.querySelector('#f-ramalan');if(fRam)fRam.onsubmit=e=>{e.preventDefault();const f=e.currentTarget,hari=Math.floor(Number(f.hari.value));
  if(!Number.isFinite(hari)||hari<1||hari>366)return alert('Jumlah hari harus antara 1 dan 366.');
  const baris=[];for(const m of q('SELECT menu_id id FROM menu')){const v=String(f['m_'+m.id]?.value??'').trim().replace(',','.');
   if(v==='')baris.push([m.id,null]);else{const n=Number(v);if(!Number.isInteger(n)||n<0||n>MAKS)return alert('Ramalan manual harus bilangan bulat 0 atau lebih.');baris.push([m.id,n])}}
  coba(async()=>{await tx(()=>{run("INSERT OR REPLACE INTO pengaturan(kunci,nilai) VALUES('ramalan_hari',?)",[String(hari)]);
   for(const [id,n] of baris){if(n===null)run('DELETE FROM inv_ramalan WHERE menu_id=?',[id]);else run("INSERT OR REPLACE INTO inv_ramalan(menu_id,porsi,diubah) VALUES(?,?,datetime('now','localtime'))",[id,n])}});render()})};
 const ajRam=el.querySelector('#ajuan-ramalan');if(ajRam)ajRam.onclick=()=>coba(async()=>{
  const h=hitungRamalan(),kurang=h.bahan.filter(b=>b.kurang>0);
  if(!kurang.length)return alert('Tidak ada bahan yang kurang.');
  const buka=new Set(ajuanList('bahan',100000).filter(x=>x.status==='DIAJUKAN').map(x=>x.nama.trim().toLowerCase()));
  const baru=kurang.filter(b=>!buka.has(b.nama.trim().toLowerCase())),lewat=kurang.length-baru.length;
  if(!baru.length)return alert('Semua bahan yang kurang sudah punya pengajuan berstatus Diajukan.');
  if(!confirm(`Buat ${baru.length} pengajuan bahan baku untuk kekurangan ramalan ${h.hari} hari?${lewat?`\n(${lewat} bahan dilewati karena sudah punya pengajuan Diajukan.)`:''}`))return;
  await tx(()=>baru.forEach(b=>run('INSERT INTO inv_pengajuan(jenis,nama,jumlah,satuan,alasan) VALUES(?,?,?,?,?)',['BAHAN',b.nama,b.kurang,b.satuan,`Ramalan ${h.hari} hari`])));
  sub='ajuan';render();
 });
 const ajuan=el.querySelector('#f-ajuan');if(ajuan)ajuan.onsubmit=e=>{e.preventDefault();const f=e.currentTarget,nama=f.nama.value.trim(),jml=hitung(k,f.jumlah.value),ada=items(k).find(x=>x.nama.trim().toLowerCase()===nama.toLowerCase()),satuan=f.satuan.value.trim()||ada?.satuan||KAT[k].satuan;
  if(!nama)return alert('Nama item wajib diisi.');
  if(jml===null||jml<=0||jml>MAKS)return alert('Jumlah pengajuan tidak valid.');
  coba(async()=>{await tx(()=>run('INSERT INTO inv_pengajuan(jenis,nama,jumlah,satuan,alasan) VALUES(?,?,?,?,?)',[KAT[k].kode,nama,jml,satuan,f.alasan.value.trim()]));render()})};
 const kirim=el.querySelector('#ajuan-kirim');if(kirim)kirim.onclick=()=>coba(async()=>{
  const ids=[...el.querySelectorAll('[data-kirim]')].filter(x=>x.checked).map(x=>+x.dataset.kirim).filter(Number.isInteger);
  const d=ids.length?q(`SELECT * FROM inv_pengajuan WHERE jenis=? AND status='DIAJUKAN' AND pengajuan_id IN (${ids.map(()=>'?').join(',')}) ORDER BY pengajuan_id`,[KAT[k].kode,...ids]):[];
  if(!d.length)return alert('Centang dulu pengajuan berstatus Diajukan yang mau dikirim ke Owner.');
  await unduhExcel(`pengajuan-${k}-${tanggalTag()}.xlsx`,'inventori-pengajuan',{pengajuan:{
   kolom:['pengajuan_id','kategori','nama','jumlah','satuan','alasan','waktu'],
   baris:d.map(x=>({pengajuan_id:x.pengajuan_id,kategori:x.jenis,nama:x.nama,jumlah:x.jumlah,satuan:x.satuan,alasan:x.alasan||'',waktu:x.dibuat}))}});
  await tx(()=>d.forEach(x=>run("UPDATE inv_pengajuan SET terkirim=datetime('now','localtime') WHERE pengajuan_id=?",[x.pengajuan_id])));
  render();
 });
 el.querySelectorAll('[data-st]').forEach(b=>b.onclick=()=>{const st=b.dataset.st,id=+b.dataset.id;
  if(!['DISETUJUI','DITOLAK','DIBATALKAN'].includes(st))return;
  coba(async()=>{await tx(()=>run("UPDATE inv_pengajuan SET status=?,diputuskan=datetime('now','localtime') WHERE pengajuan_id=? AND status='DIAJUKAN'",[st,id]));render()})});
 el.querySelectorAll('[data-ke-terima]').forEach(b=>b.onclick=()=>{sub='terima';render()});
}

const SUB_STAF=[
 ['gaji','Penggajian & koreksi'],
 ['kinerja','Kinerja & disiplin'],
 ['ajuan','Pengajuan & persetujuan']
];
// ===== Penggajian & koreksi: satu kartu, semua diisi manual =====
// Tabel baru (aditif): gaji_skema, gaji_komponen, gaji_rekap, gaji_koreksi. Dibuat otomatis dari definisi GAJI di bawah.
// Kolom: [nama_kolom, label, tipe(text|select|rp|int), opsi{wajib,nol,max,opsi,list,ph}]. rp = rupiah bulat >= 0, int = bulat boleh minus.
const GAJI=[
 {key:'skema',tabel:'gaji_skema',pk:'skema_id',judul:'Skema upah',desk:'Aturan upah pokok. Nominal diisi manual.',
  kol:[['nama','Nama skema','text',{wajib:1,max:60,ph:'Contoh: Barista full time'}],['jenis','Jenis upah','select',{wajib:1,opsi:['Bulanan','Harian','Per jam']}],['nominal','Nominal (Rp)','rp',{wajib:1}],['keterangan','Keterangan (opsional)','text',{max:200}]]},
 {key:'komponen',tabel:'gaji_komponen',pk:'komponen_id',judul:'Tunjangan & potongan',desk:'Komponen yang menambah (tunjangan) atau mengurangi (potongan) gaji.',
  kol:[['nama','Nama komponen','text',{wajib:1,max:60,ph:'Contoh: Uang makan'}],['jenis','Jenis','select',{wajib:1,opsi:['Tunjangan','Potongan']}],['nominal','Nominal (Rp)','rp',{wajib:1}],['keterangan','Keterangan (opsional)','text',{max:200}]]},
 {key:'rekap',tabel:'gaji_rekap',pk:'rekap_id',judul:'Rekap periode gaji',desk:'Catat gaji per staf per periode. Total diterima = gaji pokok + tunjangan - potongan.',
  kol:[['nama_staf','Nama staf','text',{wajib:1,max:60,list:'dl-staf'}],['periode','Periode','text',{wajib:1,max:40,ph:'Contoh: Desember 2026'}],['skema','Skema upah (opsional)','text',{max:60,list:'dl-skema'}],['pokok','Gaji pokok (Rp)','rp',{wajib:1}],['tunjangan','Total tunjangan (Rp)','rp',{nol:1}],['potongan','Total potongan (Rp)','rp',{nol:1}]],
  total:['Diterima',r=>r.pokok+r.tunjangan-r.potongan]},
 {key:'koreksi',tabel:'gaji_koreksi',pk:'koreksi_id',judul:'Koreksi payroll/komisi',desk:'Perbaikan gaji atau komisi. Jumlah boleh minus untuk pengurangan.',
  kol:[['nama_staf','Nama staf','text',{wajib:1,max:60,list:'dl-staf'}],['periode','Periode','text',{wajib:1,max:40,ph:'Contoh: Desember 2026'}],['jenis','Jenis','select',{wajib:1,opsi:['Koreksi','Komisi']}],['jumlah','Jumlah (Rp, boleh minus)','int',{wajib:1}],['alasan','Alasan (opsional)','text',{max:200}]]}
];
const AJUAN=[
 {key:'ajuan',tabel:'staf_pengajuan',pk:'pengajuan_id',judul:'Pengajuan & persetujuan',sembunyi:1,statusKol:'status',
  desk:'Pengajuan izin, sakit, cuti, atau lainnya. Status persetujuan dan potongan gaji diisi manual (tombol Setujui/Tolak di tabel mengubah status dengan cepat).',
  kol:[['nama_staf','Nama staf','text',{wajib:1,max:60,list:'dl-staf'}],['jenis','Jenis pengajuan','select',{wajib:1,opsi:['Izin','Sakit','Cuti','Lainnya']}],['mulai','Tanggal mulai','date',{wajib:1}],['selesai','Tanggal selesai','date',{wajib:1}],['alasan','Alasan (opsional)','text',{max:200}],['status','Status persetujuan','select',{wajib:1,opsi:['Diajukan','Disetujui','Ditolak']}],['potongan','Potongan gaji (Rp)','rp',{nol:1}]],
  cek:d=>{if(d.selesai<d.mulai)throw Error('Tanggal selesai tidak boleh sebelum tanggal mulai.')}}
];
let ubahG={};
const RP_MAKS=1e12;
const sqlTipe=t=>t==='rp'||t==='int'?'INTEGER':'TEXT';
const siapGaji=()=>{siapKinerja();
 for(const g of [...GAJI,...AJUAN])run(`CREATE TABLE IF NOT EXISTS ${g.tabel}(${g.pk} INTEGER PRIMARY KEY,${g.kol.map(([k,,t,o])=>`${k} ${sqlTipe(t)}${o.wajib||o.nol?' NOT NULL':''}${t==='rp'?` CHECK(${k}>=0)`:''}`).join(',')},dibuat TEXT NOT NULL DEFAULT(datetime('now','localtime')))`)};
const urut=(a,b)=>a.localeCompare(b,'id');
function kartuCrud(daftar,judulKartu,tag,sub){
 siapGaji();
 const nama=[...new Set(['staf_pelanggaran','staf_evaluasi','gaji_rekap','gaji_koreksi','staf_pengajuan'].flatMap(t=>q(`SELECT nama_staf n FROM ${t}`)).map(x=>x.n))].sort(urut);
 const skema=q('SELECT DISTINCT nama n FROM gaji_skema ORDER BY nama').map(x=>x.n);
 const bagian=daftar.map((g,i)=>{
  const D=q(`SELECT * FROM ${g.tabel} ORDER BY ${g.pk} DESC`),u=D.find(x=>x[g.pk]===ubahG[g.key])||null;if(!u)delete ubahG[g.key];
  const isi=k=>{const v=u?u[k]:null;return v===null||v===undefined?'':v};
  const field=([k,l,t,o])=>{
   if(t==='select')return `<label>${esc(l)}<select name="${k}">${o.opsi.map(x=>`<option${isi(k)===x?' selected':''}>${esc(x)}</option>`).join('')}</select></label>`;
   if(t==='date')return `<label>${esc(l)}<input name="${k}" type="date" required value="${esc(isi(k)||hariIni())}"></label>`;
   if(t==='text')return `<label>${esc(l)}<input name="${k}" maxlength="${o.max||80}"${o.wajib?' required':''}${o.list?` list="${o.list}"`:''} autocomplete="off" placeholder="${esc(o.ph||'')}" value="${esc(isi(k))}"></label>`;
   return `<label>${esc(l)}<input name="${k}" type="number"${t==='rp'?' min="0"':''} step="1" inputmode="numeric"${o.wajib?' required':''} placeholder="0" value="${esc(isi(k))}"></label>`};
  const sel2=(r,c)=>{const v=r[c[0]];if(c[2]==='date')return `<td>${tglPendek(v)}</td>`;return c[2]==='rp'||c[2]==='int'?`<td class="angka">${rp(v)}</td>`:`<td>${esc(v||'-')}</td>`};
  const kepala=g.kol.map(c=>`<th${c[2]==='rp'||c[2]==='int'?' class="angka"':''}>${esc(c[1].replace(/ \(.*\)$/,''))}</th>`).join('')+(g.total?`<th class="angka">${esc(g.total[0])}</th>`:'')+'<th>Aksi</th>';
  const baris=D.map(r=>`<tr>${g.kol.map(c=>sel2(r,c)).join('')}${g.total?`<td class="angka"><b>${rp(g.total[1](r))}</b></td>`:''}<td>${g.statusKol?['Disetujui','Ditolak'].filter(x=>x!==r[g.statusKol]).map(x=>`<button type="button" data-g-st="${g.key}" data-st="${x}" data-id="${r[g.pk]}">${x==='Disetujui'?'Setujui':'Tolak'}</button> `).join(''):''}<button type="button" data-g-ubah="${g.key}" data-id="${r[g.pk]}">Ubah</button> <button type="button" data-g-hapus="${g.key}" data-id="${r[g.pk]}">Hapus</button></td></tr>`).join('')||`<tr><td colspan="${g.kol.length+(g.total?1:0)+1}">Belum ada data.</td></tr>`;
  return `<div${i?' style="margin-top:22px;padding-top:18px;border-top:1px solid #e7ede8"':''}>${g.sembunyi?'':`<h3>${esc(g.judul)}</h3>`}<p class="manajemen-desc">${esc(g.desk)}</p>
  <form id="fg-${g.key}" class="manajemen-form"><div class="manajemen-form-grid">${g.kol.map(field).join('')}</div><div><button class="utama">${u?'Simpan perubahan':'Simpan'}</button>${u?` <button type="button" data-g-batal="${g.key}">Batal ubah</button>`:''}</div></form>
  <div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr>${kepala}</tr></thead><tbody>${baris}</tbody></table></div></div>`}).join('');
 return `<datalist id="dl-staf">${nama.map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist><datalist id="dl-skema">${skema.map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist>
 <section class="owner-panel"><div class="owner-panel-kepala"><div><h2>${esc(judulKartu)}</h2><p>${esc(sub)}</p></div><span class="owner-tag">${esc(tag)}</span></div>${bagian}</section>`;
}
const gaji=()=>kartuCrud(GAJI,'Penggajian & koreksi','Payroll','Semua data diisi manual.');
const ajuan=()=>kartuCrud(AJUAN,'Pengajuan & persetujuan','Alur kerja','Semua data diisi manual.');
function pasangGaji(el,render){
 for(const g of [...GAJI,...AJUAN]){
  const f=el.querySelector('#fg-'+g.key);if(!f)continue;
  f.onsubmit=e=>{e.preventDefault();const v=[];
   try{for(const [k,l,t,o] of g.kol){const r=String(f.elements[k].value??'').trim();
    if(t==='text'||t==='select'){if(o.wajib&&!r)throw Error(`${l} wajib diisi.`);if(t==='select'&&!o.opsi.includes(r))throw Error(`${l} tidak valid.`);v.push(r||null)}
    else if(t==='date'){if(!/^\d{4}-\d\d-\d\d$/.test(r))throw Error(`${l} wajib diisi.`);v.push(r)}
    else{const n=r===''?(o.nol?0:NaN):Number(r);
     if(!Number.isInteger(n)||Math.abs(n)>RP_MAKS||(t==='rp'&&n<0))throw Error(`${l} harus bilangan bulat${t==='rp'?' 0 atau lebih':''}.`);v.push(n)}}}
   catch(x){return alert(x.message)}
   const id=ubahG[g.key],ks=g.kol.map(c=>c[0]);
   try{g.cek?.(Object.fromEntries(ks.map((k,i)=>[k,v[i]])))}catch(x){return alert(x.message)}
   coba(async()=>{await tx(()=>{siapGaji();
    if(id)run(`UPDATE ${g.tabel} SET ${ks.map(k=>k+'=?').join(',')} WHERE ${g.pk}=?`,[...v,id]);
    else run(`INSERT INTO ${g.tabel}(${ks.join(',')}) VALUES(${ks.map(()=>'?').join(',')})`,v)});delete ubahG[g.key];render()})};
 }
 const g=k=>[...GAJI,...AJUAN].find(x=>x.key===k);
 el.querySelectorAll('[data-g-st]').forEach(b=>b.onclick=()=>{const t=g(b.dataset.gSt),st=b.dataset.st,id=+b.dataset.id;if(!t||!t.statusKol)return;
  if(!t.kol.find(c=>c[0]===t.statusKol)[3].opsi.includes(st))return;
  coba(async()=>{await tx(()=>run(`UPDATE ${t.tabel} SET ${t.statusKol}=? WHERE ${t.pk}=?`,[st,id]));render()})});
 el.querySelectorAll('[data-g-batal]').forEach(b=>b.onclick=()=>{delete ubahG[b.dataset.gBatal];render()});
 el.querySelectorAll('[data-g-ubah]').forEach(b=>b.onclick=()=>{ubahG[b.dataset.gUbah]=+b.dataset.id;render();scrollTo(0,0)});
 el.querySelectorAll('[data-g-hapus]').forEach(b=>b.onclick=()=>{const t=g(b.dataset.gHapus),id=+b.dataset.id;if(!t||!confirm('Hapus data ini?'))return;
  coba(async()=>{await tx(()=>run(`DELETE FROM ${t.tabel} WHERE ${t.pk}=?`,[id]));if(ubahG[t.key]===id)delete ubahG[t.key];render()})});
}
// ===== Kinerja & disiplin: riwayat pelanggaran dan penilaian, semua diisi manual =====
// Tabel baru (aditif): staf_pelanggaran, staf_evaluasi. Belum ada tabel karyawan, jadi nama staf diketik sendiri.
let ubahP=null,ubahE=null;
const siapKinerja=()=>{
 run(`CREATE TABLE IF NOT EXISTS staf_pelanggaran(
  pelanggaran_id INTEGER PRIMARY KEY,nama_staf TEXT NOT NULL,tanggal TEXT NOT NULL,jenis TEXT NOT NULL,keterangan TEXT,
  dibuat TEXT NOT NULL DEFAULT(datetime('now','localtime')))`);
 run(`CREATE TABLE IF NOT EXISTS staf_evaluasi(
  evaluasi_id INTEGER PRIMARY KEY,nama_staf TEXT NOT NULL,periode TEXT NOT NULL,nilai INTEGER NOT NULL CHECK(nilai>=0 AND nilai<=100),catatan TEXT,
  dibuat TEXT NOT NULL DEFAULT(datetime('now','localtime')))`);
};
const hariIni=()=>new Date().toLocaleDateString('sv');
const tglPendek=s=>s?new Date(s+'T12:00:00').toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'}):'-';
function kinerja(){
 siapKinerja();
 const P=q('SELECT * FROM staf_pelanggaran ORDER BY tanggal DESC,pelanggaran_id DESC'),E=q('SELECT * FROM staf_evaluasi ORDER BY evaluasi_id DESC');
 const p=P.find(x=>x.pelanggaran_id===ubahP)||null,ev=E.find(x=>x.evaluasi_id===ubahE)||null;
 if(!p)ubahP=null;if(!ev)ubahE=null;
 const nama=[...new Set([...P,...E].map(x=>x.nama_staf))].sort((a,b)=>a.localeCompare(b,'id')),jenis=[...new Set(P.map(x=>x.jenis))].sort((a,b)=>a.localeCompare(b,'id'));
 return `<datalist id="dl-staf">${nama.map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist><datalist id="dl-jenis">${jenis.map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist>
 <section class="owner-panel"><div class="owner-panel-kepala"><div><h2>Riwayat pelanggaran</h2><p>Jenis pelanggaran ditulis sendiri. Jenis yang pernah dipakai muncul sebagai saran.</p></div><span class="owner-tag">Disiplin</span></div>
 <form id="f-pel" class="manajemen-form"><div class="manajemen-form-grid">
  <label>Nama staf<input name="nama" list="dl-staf" maxlength="60" required autocomplete="off" value="${esc(p?.nama_staf||'')}"></label>
  <label>Tanggal<input name="tanggal" type="date" required value="${esc(p?.tanggal||hariIni())}"></label>
  <label>Jenis pelanggaran<input name="jenis" list="dl-jenis" maxlength="80" required autocomplete="off" placeholder="Contoh: Terlambat" value="${esc(p?.jenis||'')}"></label>
  <label>Keterangan (opsional)<input name="ket" maxlength="200" value="${esc(p?.keterangan||'')}"></label></div>
  <div><button class="utama">${p?'Simpan perubahan':'Simpan pelanggaran'}</button>${p?' <button type="button" id="batal-pel">Batal ubah</button>':''}</div></form>
 <div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>Tanggal</th><th>Nama staf</th><th>Jenis</th><th>Keterangan</th><th>Aksi</th></tr></thead><tbody>${P.map(x=>`<tr><td>${tglPendek(x.tanggal)}</td><td><b>${esc(x.nama_staf)}</b></td><td>${esc(x.jenis)}</td><td>${esc(x.keterangan||'-')}</td><td><button type="button" data-ubah-pel="${x.pelanggaran_id}">Ubah</button> <button type="button" data-hapus-pel="${x.pelanggaran_id}">Hapus</button></td></tr>`).join('')||'<tr><td colspan="5">Belum ada pelanggaran tercatat.</td></tr>'}</tbody></table></div></section>
 <section class="owner-panel"><div class="owner-panel-kepala"><div><h2>Penilaian & evaluasi</h2><p>Nilai 0 sampai 100 per periode, diisi manual.</p></div><span class="owner-tag">Kinerja</span></div>
 <form id="f-eval" class="manajemen-form"><div class="manajemen-form-grid">
  <label>Nama staf<input name="nama" list="dl-staf" maxlength="60" required autocomplete="off" value="${esc(ev?.nama_staf||'')}"></label>
  <label>Periode<input name="periode" maxlength="40" required autocomplete="off" placeholder="Contoh: Desember 2026" value="${esc(ev?.periode||'')}"></label>
  <label>Nilai (0-100)<input name="nilai" type="number" min="0" max="100" step="1" inputmode="numeric" required value="${esc(ev?.nilai??'')}"></label>
  <label>Catatan evaluasi (opsional)<input name="catatan" maxlength="200" value="${esc(ev?.catatan||'')}"></label></div>
  <div><button class="utama">${ev?'Simpan perubahan':'Simpan penilaian'}</button>${ev?' <button type="button" id="batal-eval">Batal ubah</button>':''}</div></form>
 <div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>Periode</th><th>Nama staf</th><th>Nilai</th><th>Catatan</th><th>Aksi</th></tr></thead><tbody>${E.map(x=>`<tr><td>${esc(x.periode)}</td><td><b>${esc(x.nama_staf)}</b></td><td><span class="manajemen-status ${x.nilai>=75?'aman':'rendah'}">${x.nilai}</span></td><td>${esc(x.catatan||'-')}</td><td><button type="button" data-ubah-eval="${x.evaluasi_id}">Ubah</button> <button type="button" data-hapus-eval="${x.evaluasi_id}">Hapus</button></td></tr>`).join('')||'<tr><td colspan="5">Belum ada penilaian tercatat.</td></tr>'}</tbody></table></div></section>`;
}
function pasangKinerja(el,render){
 const f1=el.querySelector('#f-pel'),f2=el.querySelector('#f-eval');if(!f1||!f2)return;
 f1.onsubmit=e=>{e.preventDefault();const f=e.currentTarget,n=f.nama.value.trim(),t=f.tanggal.value,j=f.jenis.value.trim(),k=f.ket.value.trim();
  if(!n||!t||!j)return alert('Nama staf, tanggal, dan jenis pelanggaran wajib diisi.');
  coba(async()=>{await tx(()=>{siapKinerja();
   if(ubahP)run('UPDATE staf_pelanggaran SET nama_staf=?,tanggal=?,jenis=?,keterangan=? WHERE pelanggaran_id=?',[n,t,j,k||null,ubahP]);
   else run('INSERT INTO staf_pelanggaran(nama_staf,tanggal,jenis,keterangan) VALUES(?,?,?,?)',[n,t,j,k||null])});ubahP=null;render()})};
 f2.onsubmit=e=>{e.preventDefault();const f=e.currentTarget,n=f.nama.value.trim(),pr=f.periode.value.trim(),v=Number(f.nilai.value),c=f.catatan.value.trim();
  if(!n||!pr)return alert('Nama staf dan periode wajib diisi.');
  if(!Number.isInteger(v)||v<0||v>100)return alert('Nilai harus bilangan bulat 0 sampai 100.');
  coba(async()=>{await tx(()=>{siapKinerja();
   if(ubahE)run('UPDATE staf_evaluasi SET nama_staf=?,periode=?,nilai=?,catatan=? WHERE evaluasi_id=?',[n,pr,v,c||null,ubahE]);
   else run('INSERT INTO staf_evaluasi(nama_staf,periode,nilai,catatan) VALUES(?,?,?,?)',[n,pr,v,c||null])});ubahE=null;render()})};
 const b1=el.querySelector('#batal-pel');if(b1)b1.onclick=()=>{ubahP=null;render()};
 const b2=el.querySelector('#batal-eval');if(b2)b2.onclick=()=>{ubahE=null;render()};
 el.querySelectorAll('[data-ubah-pel]').forEach(b=>b.onclick=()=>{ubahP=+b.dataset.ubahPel;render();scrollTo(0,0)});
 el.querySelectorAll('[data-ubah-eval]').forEach(b=>b.onclick=()=>{ubahE=+b.dataset.ubahEval;render();scrollTo(0,0)});
 el.querySelectorAll('[data-hapus-pel]').forEach(b=>b.onclick=()=>{if(confirm('Hapus catatan pelanggaran ini?'))coba(async()=>{const id=+b.dataset.hapusPel;await tx(()=>run('DELETE FROM staf_pelanggaran WHERE pelanggaran_id=?',[id]));if(ubahP===id)ubahP=null;render()})});
 el.querySelectorAll('[data-hapus-eval]').forEach(b=>b.onclick=()=>{if(confirm('Hapus penilaian ini?'))coba(async()=>{const id=+b.dataset.hapusEval;await tx(()=>run('DELETE FROM staf_evaluasi WHERE evaluasi_id=?',[id]));if(ubahE===id)ubahE=null;render()})});
}
function staf(){
 const tab=`<div class="filt" role="tablist" aria-label="Fitur Staf">${SUB_STAF.map(([k,t])=>`<button type="button" role="tab" aria-selected="${k===subStaf}" class="${k===subStaf?'on':''}" data-substaf="${k}">${esc(t)}</button>`).join('')}</div>`;
 const kop=kepala('Staf','Ruang pengelolaan karyawan, penggajian, dan kedisiplinan.');
 return `${kop}${tab}${subStaf==='kinerja'?kinerja():subStaf==='ajuan'?ajuan():gaji()}`;
}
function pengawasan(){
 const ringkas=q(`SELECT COUNT(*) total,SUM(CASE WHEN status='LUNAS' THEN 1 ELSE 0 END) lunas,SUM(CASE WHEN status<>'LUNAS' THEN 1 ELSE 0 END) nonlunas FROM transaksi`)[0];
 const data=q(`SELECT t.transaksi_id,t.waktu_transaksi,t.total_harga,t.status,t.alasan_void,t.waktu_void,m.meja_id FROM transaksi t LEFT JOIN meja m ON m.meja_id=t.meja_id ORDER BY t.transaksi_id DESC LIMIT 30`);
 return `${kepala('Pengawasan Kasir','Tinjau aktivitas transaksi dan pembatalan dari seluruh kasir.')}
 <div class="owner-metrik"><article class="owner-metrik-kartu"><span>Total transaksi</span><strong>${angka(ringkas.total)}</strong><small>Seluruh transaksi tercatat</small></article><article class="owner-metrik-kartu"><span>Transaksi lunas</span><strong>${angka(ringkas.lunas)}</strong><small>Berstatus LUNAS</small></article><article class="owner-metrik-kartu"><span>Void / lainnya</span><strong>${angka(ringkas.nonlunas)}</strong><small>Transaksi selain LUNAS</small></article></div>
 <section class="owner-panel"><div class="owner-panel-kepala"><div><h2>Riwayat transaksi</h2><p>30 transaksi terbaru untuk pemeriksaan</p></div><span class="owner-tag">Pemantauan</span></div>
 <div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>ID</th><th>Waktu</th><th>Meja</th><th>Total</th><th>Status</th><th>Catatan void</th></tr></thead><tbody>${data.map(t=>`<tr><td>#${t.transaksi_id}</td><td>${tanggal(t.waktu_transaksi)}</td><td>${t.meja_id?'Meja '+t.meja_id:'-'} </td><td>${rp(t.total_harga)}</td><td><span class="manajemen-status ${t.status==='LUNAS'?'aman':'rendah'}">${esc(t.status)}</span></td><td>${esc(t.alasan_void||'-')}${t.waktu_void?`<small class="manajemen-waktu">${tanggal(t.waktu_void)}</small>`:''}</td></tr>`).join('')||'<tr><td colspan="6">Belum ada transaksi.</td></tr>'}</tbody></table></div></section>
 <div class="owner-catatan"><b>Batas akses</b><p>Halaman ini bersifat pemantauan. Database saat ini belum memiliki alur persetujuan diskon atau pembatalan oleh Manajemen, dan transaksi tidak dapat diubah dari halaman ini. Pembatalan yang sudah tercatat ditampilkan melalui status dan alasan void.</p></div>`;
}
export default function view(el){
 const render=()=>{
  const isi=bagian==='inventori'?inventori():bagian==='staf'?staf():pengawasan();
  el.innerHTML=`<section class="owner-wrap manajemen-wrap"><div class="owner-nav" role="tablist" aria-label="Menu Manajemen">
   <button type="button" role="tab" aria-selected="${bagian==='inventori'}" class="${bagian==='inventori'?'on':''}" data-bagian="inventori"><span>01</span>Inventori</button>
   <button type="button" role="tab" aria-selected="${bagian==='staf'}" class="${bagian==='staf'?'on':''}" data-bagian="staf"><span>02</span>Staf</button>
   <button type="button" role="tab" aria-selected="${bagian==='pengawasan'}" class="${bagian==='pengawasan'?'on':''}" data-bagian="pengawasan"><span>03</span>Pengawasan Kasir</button>
  </div><div class="owner-konten">${isi}</div></section>`;
  el.querySelectorAll('[data-bagian]').forEach(b=>b.onclick=()=>{bagian=b.dataset.bagian;render()});
  el.querySelectorAll('[data-substaf]').forEach(b=>b.onclick=()=>{subStaf=b.dataset.substaf;render()});
  panelImporMaster(el.querySelector('.owner-konten'));
  if(bagian==='inventori')pasang(el,render);
  if(bagian==='staf'&&subStaf==='kinerja')pasangKinerja(el,render);
  if(bagian==='staf'&&(subStaf==='gaji'||subStaf==='ajuan'))pasangGaji(el,render);
 };
 render();
}
