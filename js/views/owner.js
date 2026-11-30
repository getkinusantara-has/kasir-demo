import {q,run,tx} from '../db.js';
import {bacaExcel} from '../xlsx-kit.js';
import {rp,esc,coba} from '../app.js';
import dataCenter from '../data-center.js';
import pengguna from './pengguna.js';
import penjualan from './penjualan.js';

let bagian='strategi';

const angka=(v)=>Number(v||0).toLocaleString('id-ID');
const tanggal=(d)=>d.toLocaleDateString('id-ID',{day:'2-digit',month:'short'});

function strategi(){
 const ringkas=q(`SELECT COUNT(*) transaksi,COALESCE(SUM(total_harga),0) penjualan
  FROM transaksi WHERE status='LUNAS' AND date(waktu_transaksi)>=date('now','localtime','start of month')`)[0];
 const menu=q(`SELECT d.nama_menu,SUM(d.qty) jumlah FROM detail_transaksi d
  JOIN transaksi t ON t.transaksi_id=d.transaksi_id
  WHERE t.status='LUNAS' AND date(t.waktu_transaksi)>=date('now','localtime','start of month')
  GROUP BY d.menu_id,d.nama_menu ORDER BY jumlah DESC LIMIT 1`)[0];
 const harian=q(`SELECT date(waktu_transaksi) tanggal,COALESCE(SUM(total_harga),0) penjualan
  FROM transaksi WHERE status='LUNAS' AND date(waktu_transaksi)>=date('now','localtime','-6 days')
  GROUP BY date(waktu_transaksi) ORDER BY tanggal`);
 const max=Math.max(1,...harian.map(x=>x.penjualan));
 const map=new Map(harian.map(x=>[x.tanggal,x.penjualan]));
 const bars=Array.from({length:7},(_,i)=>{const d=new Date();d.setDate(d.getDate()-6+i);const key=d.toLocaleDateString('sv');return{label:tanggal(d),nilai:map.get(key)||0}});
 return `<div class="owner-kepala"><div><span class="owner-eyebrow">OWNER / STRATEGI BISNIS</span><h1>Strategi Bisnis</h1><p>Pantau gambaran penjualan dan performa usaha dari data transaksi.</p></div><span class="owner-periode">Bulan ini</span></div>
 <div class="owner-metrik">
  <article class="owner-metrik-kartu"><span>Total penjualan</span><strong>${rp(ringkas.penjualan)}</strong><small>Akumulasi transaksi lunas bulan ini</small></article>
  <article class="owner-metrik-kartu"><span>Transaksi lunas</span><strong>${angka(ringkas.transaksi)}</strong><small>Jumlah transaksi bulan ini</small></article>
  <article class="owner-metrik-kartu"><span>Menu terlaris</span><strong class="owner-menu-terlaris">${menu?esc(menu.nama_menu):'Belum ada data'}</strong><small>${menu?`${angka(menu.jumlah)} item terjual bulan ini`:'Belum ada penjualan bulan ini'}</small></article>
 </div>
 <section class="owner-panel"><div class="owner-panel-kepala"><div><h2>Tren penjualan</h2><p>Penjualan harian selama 7 hari terakhir</p></div><span class="owner-tag">7 hari</span></div>
  <div class="owner-grafik">${bars.map(b=>`<div class="owner-kolom"><strong>${b.nilai?rp(b.nilai):'–'}</strong><div class="owner-batang-latar"><i style="height:${b.nilai?Math.max(4,b.nilai/max*100):0}%"></i></div><small>${b.label}</small></div>`).join('')}</div>
 </section>
 <div class="owner-catatan"><b>Catatan data</b><p>Angka di atas berasal dari transaksi berstatus LUNAS. Laba bersih belum dapat dihitung karena aplikasi belum menyimpan harga modal dan biaya operasional. Performa per cabang juga belum tersedia karena database saat ini belum memiliki data cabang.</p></div>`;
}

// Pengajuan dari Manajemen: Owner hanya menerima dan meninjau. Impor ganda dari perangkat + ID yang sama dilewati.
const KODE_AJUAN={MENU:'Menu',BARANG:'Barang',BAHAN:'Bahan Baku'};
const waktuAjuan=s=>s?new Date(String(s).replace(' ','T')).toLocaleString('id-ID',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'-';
function siapkanAjuan(){
 run(`CREATE TABLE IF NOT EXISTS owner_pengajuan(
  op_id INTEGER PRIMARY KEY,source_device TEXT NOT NULL,source_id INTEGER NOT NULL,jenis TEXT NOT NULL CHECK(jenis IN('MENU','BARANG','BAHAN')),
  nama TEXT NOT NULL,jumlah REAL NOT NULL CHECK(jumlah>0),satuan TEXT NOT NULL,alasan TEXT,waktu_sumber TEXT,
  diterima TEXT NOT NULL DEFAULT(datetime('now','localtime')),UNIQUE(source_device,source_id,jenis))`);
}
async function imporAjuan(file){
 const {info,sheets}=await bacaExcel(file,'inventori-pengajuan');
 const rows=sheets.pengajuan;if(!rows)throw Error('Sheet "pengajuan" tidak ditemukan di file ini.');
 const dev=String(info.perangkat||'').trim();if(!dev)throw Error('File tidak memuat ID perangkat sumber.');
 siapkanAjuan();
 const baru=[],salah=[];let lewat=0;
 rows.forEach((r,n)=>{
  const no=n+2,id=Number(r.pengajuan_id),jenis=String(r.kategori||'').trim().toUpperCase(),nama=String(r.nama??'').trim(),jml=Number(String(r.jumlah).replace(',','.')),satuan=String(r.satuan??'').trim();
  if(Object.values(r).every(v=>String(v).trim()===''))return;
  if(!Number.isSafeInteger(id)||id<1)return salah.push(`Baris ${no}: ID pengajuan tidak valid`);
  if(!KODE_AJUAN[jenis])return salah.push(`Baris ${no}: kategori "${r.kategori}" tidak dikenal`);
  if(!nama||nama.length>80)return salah.push(`Baris ${no}: nama kosong atau terlalu panjang`);
  if(!Number.isFinite(jml)||jml<=0||jml>2147483647)return salah.push(`Baris ${no}: jumlah "${nama}" tidak valid`);
  if(!satuan||satuan.length>20)return salah.push(`Baris ${no}: satuan "${nama}" tidak valid`);
  if(q('SELECT 1 FROM owner_pengajuan WHERE source_device=? AND source_id=? AND jenis=?',[dev,id,jenis]).length)return lewat++;
  baru.push({id,jenis,nama,jml:Math.round(jml*1000)/1000,satuan,alasan:String(r.alasan??'').trim().slice(0,160),waktu:String(r.waktu??'')});
 });
 if(salah.length)throw Error('Impor dibatalkan. Perbaiki dulu:\n'+salah.slice(0,8).join('\n')+(salah.length>8?`\n...dan ${salah.length-8} baris lain`:''));
 if(baru.length)await tx(()=>{for(const b of baru)run('INSERT INTO owner_pengajuan(source_device,source_id,jenis,nama,jumlah,satuan,alasan,waktu_sumber) VALUES(?,?,?,?,?,?,?,?)',[dev,b.id,b.jenis,b.nama,b.jml,b.satuan,b.alasan,b.waktu])});
 return {baru:baru.length,lewat};
}
function pasangAjuan(el,render){
 const file=el?.querySelector('#owner-ajuan-file');if(!file)return;
 file.onchange=()=>coba(async()=>{try{const f=file.files[0];if(!f)return;const r=await imporAjuan(f);alert(`Pengajuan diterima. ${r.baru} baru, ${r.lewat} sudah pernah masuk (dilewati).`);render()}finally{file.value=''}});
}

function pengelolaan(){
 const menu=q('SELECT COUNT(*) jumlah,COALESCE(SUM(status_aktif),0) aktif FROM menu')[0];
 const meja=q('SELECT COUNT(*) jumlah,COALESCE(SUM(aktif),0) aktif FROM meja')[0];
 const kategori=q("SELECT COUNT(DISTINCT COALESCE(NULLIF(trim(kategori),''),'Lainnya')) jumlah FROM menu")[0].jumlah;
 siapkanAjuan();const ajuan=q('SELECT * FROM owner_pengajuan ORDER BY op_id DESC LIMIT 30'),jml=q("SELECT COUNT(*) total,COALESCE(SUM(jenis='MENU'),0) MENU,COALESCE(SUM(jenis='BARANG'),0) BARANG,COALESCE(SUM(jenis='BAHAN'),0) BAHAN FROM owner_pengajuan")[0];
 return `<div class="owner-kepala"><div><span class="owner-eyebrow">OWNER / PENGELOLAAN USAHA</span><h1>Pengelolaan Usaha</h1><p>Kelola data utama usaha dan tinjau pengajuan pembelian.</p></div></div>
 <div class="owner-subgrid">
  <section class="owner-panel owner-subpanel"><div class="owner-icon">▦</div><span class="owner-tag">Master data</span><h2>Data utama usaha</h2><p>Ringkasan data yang saat ini sudah tersedia di aplikasi.</p>
   <div class="owner-data-list"><div><span>Menu terdaftar</span><b>${angka(menu.jumlah)}</b></div><div><span>Menu aktif</span><b>${angka(menu.aktif)}</b></div><div><span>Kategori menu</span><b>${angka(kategori)}</b></div><div><span>Meja terdaftar</span><b>${angka(meja.jumlah)}</b></div><div><span>Meja aktif</span><b>${angka(meja.aktif)}</b></div></div>
   <small class="owner-keterangan">Pengaturan dan perubahan master data belum diaktifkan pada halaman Owner.</small>
  </section>
  <section class="owner-panel owner-subpanel"><div class="owner-icon">▤</div><span class="owner-tag owner-tag-amber">Persetujuan pembelian</span><h2>Pengajuan pembelian</h2><p>Terima pengajuan dari Manajemen. Manajemen hanya mengirim pengajuan yang perlu diketahui Owner.</p>
   <div class="owner-data-list"><div><span>Total diterima</span><b>${angka(jml.total)}</b></div><div><span>Menu</span><b>${angka(jml.MENU)}</b></div><div><span>Barang</span><b>${angka(jml.BARANG)}</b></div><div><span>Bahan Baku</span><b>${angka(jml.BAHAN)}</b></div></div>
   <label class="dc-file">Terima pengajuan dari Manajemen (.xlsx)<input id="owner-ajuan-file" type="file" accept=".xlsx"></label>
   <small class="owner-keterangan">File berasal dari Manajemen → Inventori → Pengajuan → Kirim ke Owner. Pengajuan yang sama tidak akan masuk dua kali.</small>
  </section>
 </div>
 <section class="owner-panel"><div class="owner-panel-kepala"><div><h2>Daftar pengajuan diterima</h2><p>30 pengajuan terbaru dari Manajemen</p></div><span class="owner-tag">${angka(jml.total)} pengajuan</span></div>
  ${ajuan.length?`<div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr><th>Diterima</th><th>Kategori</th><th>Item</th><th>Jumlah</th><th>Alasan</th></tr></thead><tbody>${ajuan.map(x=>`<tr><td>${waktuAjuan(x.diterima)}</td><td>${KODE_AJUAN[x.jenis]}</td><td><b>${esc(x.nama)}</b></td><td>${angka(x.jumlah)} ${esc(x.satuan)}</td><td>${esc(x.alasan||'-')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="owner-kosong"><b>Belum ada pengajuan</b><span>Pengajuan akan muncul di sini setelah file dari Manajemen diimpor.</span></div>'}
 </section>
 <div class="owner-catatan"><b>Ruang lingkup saat ini</b><p>Halaman ini baru menampilkan ringkasan master data yang sudah ada dan area persetujuan pembelian. Fitur tambah, ubah, hapus, serta alur persetujuan belum mengubah database.</p></div>`;
}

export default function view(el){
 const render=()=>{
  el.innerHTML=`<section class="owner-wrap">
   <div class="owner-nav" role="tablist" aria-label="Menu Owner">
    <button type="button" role="tab" aria-selected="${bagian==='strategi'}" class="${bagian==='strategi'?'on':''}" data-bagian="strategi"><span>01</span>Strategi Bisnis</button>
    <button type="button" role="tab" aria-selected="${bagian==='penjualan'}" class="${bagian==='penjualan'?'on':''}" data-bagian="penjualan"><span>02</span>Penjualan</button>
    <button type="button" role="tab" aria-selected="${bagian==='pengelolaan'}" class="${bagian==='pengelolaan'?'on':''}" data-bagian="pengelolaan"><span>03</span>Pengelolaan Usaha</button>
   <button type="button" role="tab" aria-selected="${bagian==='pusatdata'}" class="${bagian==='pusatdata'?'on':''}" data-bagian="pusatdata"><span>04</span>Pusat Data</button>
   <button type="button" role="tab" aria-selected="${bagian==='pengguna'}" class="${bagian==='pengguna'?'on':''}" data-bagian="pengguna"><span>05</span>Pengguna</button>
   </div>
   <div class="owner-konten" id="owner-konten">${bagian==='strategi'?strategi():bagian==='pengelolaan'?pengelolaan():''}</div>
  </section>`;
  el.querySelectorAll('[data-bagian]').forEach(b=>b.onclick=()=>{bagian=b.dataset.bagian;render()});
  if(bagian==='pengelolaan')pasangAjuan(el.querySelector('#owner-konten'),render);
  if(bagian==='pusatdata')dataCenter(el.querySelector('#owner-konten'));
  if(bagian==='pengguna')pengguna(el.querySelector('#owner-konten'));
  if(bagian==='penjualan')penjualan(el.querySelector('#owner-konten'));
 };
 render();
}
