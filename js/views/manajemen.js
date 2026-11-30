import {panelImporMaster} from '../data-center.js';
import {q,run,tx} from '../db.js';
import {rp,esc,coba} from '../app.js';
import {unduhExcel,bacaExcel,tanggalTag} from '../xlsx-kit.js';

let bagian='inventori',kat='menu',sub='stok',edit=null;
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
function inventori(){
 siapkan();
 const c=KAT[kat],it=items(kat),rendah=it.filter(i=>i.stok<=i.stok_min).length;
 const tunggu=q("SELECT COUNT(*) n FROM inv_pengajuan WHERE jenis=? AND status='DIAJUKAN'",[c.kode])[0].n;
 const total=kat==='menu'?`Total stok ${angka(it.reduce((a,m)=>a+Number(m.stok||0),0))}`:'Item terdaftar';
 const isi=sub==='stok'?tabStok(kat,it):sub==='opname'||sub==='terima'?tabStokForm(kat,it,sub):tabAjuan(kat,it);
 return `${kepala('Inventori','Pantau persediaan Menu, Barang, dan Bahan Baku. Catat stock opname, penerimaan, dan pengajuan.')}
 ${pilih(Object.entries(KAT).map(([v,x])=>[v,x.nama]),kat,'data-kat')}
 <div class="owner-metrik"><article class="owner-metrik-kartu"><span>Jumlah ${c.nama.toLowerCase()}</span><strong>${angka(it.length)}</strong><small>${total}</small></article><article class="owner-metrik-kartu"><span>Stok rendah</span><strong>${angka(rendah)}</strong><small>${kat==='menu'?'Stok 10 atau kurang':'Stok di bawah atau sama dengan minimum'}</small></article><article class="owner-metrik-kartu"><span>Pengajuan menunggu</span><strong>${angka(tunggu)}</strong><small>Berstatus Diajukan</small></article></div>
 <section class="owner-panel"><div class="owner-panel-kepala"><div><h2>${c.nama}</h2><p>Impor dan ekspor data ${c.nama.toLowerCase()} dalam Excel (.xlsx)</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" id="inv-ekspor">Ekspor Excel</button><button type="button" id="inv-impor" class="utama">Impor Excel</button><input type="file" id="inv-file" accept=".xlsx" hidden></div></div>
 ${pilih(SUB,sub,'data-sub')}</section>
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
 await unduhExcel(`inventori-${k}-${tanggalTag()}.xlsx`,KAT[k].jenis,{
  stok:{kolom:kolStok,baris:barisStok},
  opname:{kolom:kolLog,baris:barisLog('OPNAME')},
  penerimaan:{kolom:kolLog,baris:barisLog('TERIMA')},
  pengajuan:{kolom:kolAjuan,baris:barisAjuan}});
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
 el.querySelectorAll('[data-kat]').forEach(b=>b.onclick=()=>{kat=b.dataset.kat;sub='stok';edit=null;render()});
 el.querySelectorAll('[data-sub]').forEach(b=>b.onclick=()=>{sub=b.dataset.sub;edit=null;render()});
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
  if(!confirm(`Hapus "${item.nama}" dari daftar ${KAT[k].nama.toLowerCase()}?\n\nStok saat ini: ${angka(item.stok)} ${item.satuan}. Riwayat opname dan penerimaan tetap tersimpan.`))return;
  coba(async()=>{await tx(()=>run('DELETE FROM inv_item WHERE item_id=?',[id]));if(edit===id)edit=null;render()})});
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

function staf(){
 return `${kepala('Staf','Ruang pengelolaan jadwal kerja dan kehadiran karyawan.')}
 <div class="owner-subgrid"><section class="owner-panel owner-subpanel"><div class="owner-icon">♙</div><span class="owner-tag">Data karyawan</span><h2>Daftar staf</h2><p>Data identitas dan status karyawan.</p><div class="manajemen-kosong"><b>Data staf belum tersedia</b><span>Database versi ini belum memiliki tabel karyawan. Belum ada data yang bisa ditampilkan atau diubah.</span></div></section>
 <section class="owner-panel owner-subpanel"><div class="owner-icon">◷</div><span class="owner-tag">Kehadiran</span><h2>Jadwal & absensi</h2><p>Pengaturan shift dan pencatatan kehadiran.</p><div class="manajemen-kosong"><b>Modul belum diaktifkan</b><span>Jadwal, shift, dan absensi membutuhkan struktur data staf terlebih dahulu.</span></div></section></div>
 <div class="owner-catatan"><b>Pengembangan berikutnya</b><p>Modul Staf belum menyimpan data. Fitur ini sengaja tidak dibuat seolah-olah aktif sebelum struktur data karyawan, jadwal, dan absensi disepakati.</p></div>`;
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
  panelImporMaster(el.querySelector('.owner-konten'));
  if(bagian==='inventori')pasang(el,render);
 };
 render();
}
