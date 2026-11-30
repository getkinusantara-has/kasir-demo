// Owner → Penjualan: total penjualan harian, mingguan, bulanan. Dasar hitung: transaksi berstatus LUNAS.
import {q} from '../db.js';
import {rp,esc} from '../app.js';
const angka=n=>Number(n||0).toLocaleString('id-ID');
const hariIni=()=>new Date().toLocaleDateString('sv');
const tambah=(t,n)=>{const d=new Date(t+'T12:00:00');d.setDate(d.getDate()+n);return d.toLocaleDateString('sv')};
const senin=t=>{const d=new Date(t+'T12:00:00');d.setDate(d.getDate()-((d.getDay()+6)%7));return d.toLocaleDateString('sv')};
const bulanLalu=b=>{const [y,m]=b.split('-').map(Number),d=new Date(y,m-2,1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`};
const jumlahHari=b=>{const [y,m]=b.split('-').map(Number);return new Date(y,m,0).getDate()};
const namaHari=t=>new Date(t+'T12:00:00').toLocaleDateString('id-ID',{weekday:'long'});
const tglPendek=t=>new Date(t+'T12:00:00').toLocaleDateString('id-ID',{day:'numeric',month:'short'});
const tglPanjang=t=>new Date(t+'T12:00:00').toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const namaBulan=b=>{const [y,m]=b.split('-').map(Number);return new Date(y,m-1,1).toLocaleDateString('id-ID',{month:'long',year:'numeric'})};
let mode='harian',tgl=hariIni(),pekan=hariIni(),bln=hariIni().slice(0,7);
// Syarat waktu per mode. wt = nama kolom waktu (alias tabel bisa berbeda).
const syarat=(m,wt)=>m==='harian'?`date(${wt})=?`:m==='mingguan'?`date(${wt}) BETWEEN ? AND ?`:`strftime('%Y-%m',${wt})=?`;
const param=(m,ref)=>m==='harian'?[ref]:m==='mingguan'?[senin(ref),tambah(senin(ref),6)]:[ref];
function hitung(m,p){
 const L=`status='LUNAS' AND ${syarat(m,'waktu_transaksi')}`,J=`t.status='LUNAS' AND ${syarat(m,'t.waktu_transaksi')}`;
 const r=q(`SELECT COUNT(*) n,COALESCE(SUM(total_harga),0) t,COALESCE(SUM(dp_dipakai),0) dp FROM transaksi WHERE ${L}`,p)[0];
 const item=q(`SELECT COALESCE(SUM(d.qty),0) j FROM detail_transaksi d JOIN transaksi t ON t.transaksi_id=d.transaksi_id WHERE ${J}`,p)[0].j;
 const v=q(`SELECT COUNT(*) n,COALESCE(SUM(total_harga),0) t FROM transaksi WHERE status='VOID' AND ${syarat(m,'waktu_transaksi')}`,p)[0];
 const metode=q(`SELECT metode_pembayaran m,COUNT(*) n,SUM(total_harga-dp_dipakai) t FROM transaksi WHERE ${L} GROUP BY 1 ORDER BY t DESC`,p);
 const menu=q(`SELECT d.nama_menu nama,SUM(d.qty) j,SUM(d.qty*d.harga_satuan) t FROM detail_transaksi d JOIN transaksi t ON t.transaksi_id=d.transaksi_id WHERE ${J} GROUP BY d.menu_id,d.nama_menu ORDER BY j DESC,t DESC`,p);
 return{r,item,v,metode,menu}}
const banding=(sekarang,lalu,label)=>{
 if(!lalu)return sekarang?`Belum ada penjualan ${label}`:`Belum ada penjualan`;
 const pct=Math.round((sekarang-lalu)/lalu*100);return `${pct>0?'+':''}${pct}% dibanding ${label}`};
const tabel=(kepala,baris,kosong,foot)=>`<div class="manajemen-tabel-wrap"><table class="manajemen-tabel"><thead><tr>${kepala.map(k=>`<th${k[1]?` class="${k[1]}"`:''}>${k[0]}</th>`).join('')}</tr></thead><tbody>${baris||`<tr><td colspan="${kepala.length}">${kosong}</td></tr>`}</tbody>${foot?`<tfoot>${foot}</tfoot>`:''}</table></div>`;
const kananCls='angka';
export default function view(el){
 const render=()=>{
  const ref=mode==='harian'?tgl:mode==='mingguan'?pekan:bln;
  const p=param(mode,ref),d=hitung(mode,p);
  const lalu=mode==='harian'?hitung(mode,[tambah(tgl,-1)]):mode==='mingguan'?hitung(mode,[tambah(p[0],-7),tambah(p[1],-7)]):hitung(mode,[bulanLalu(bln)]);
  const label=mode==='harian'?'kemarin':mode==='mingguan'?'minggu lalu':'bulan lalu';
  const judul=mode==='harian'?tglPanjang(tgl):mode==='mingguan'?`${tglPanjang(p[0])} – ${tglPanjang(p[1])}`:namaBulan(bln);
  const rata=d.r.n?Math.round(d.r.t/d.r.n):0;
  // Rincian waktu
  let bagianWaktu='',kolomWaktu;
  if(mode==='harian'){
   const per=q(`SELECT strftime('%H',waktu_transaksi) k,COUNT(*) n,SUM(total_harga) t FROM transaksi WHERE status='LUNAS' AND ${syarat(mode,'waktu_transaksi')} GROUP BY 1 ORDER BY 1`,p);
   bagianWaktu=`<section class="owner-panel"><h2>Penjualan per jam</h2>${tabel([['Jam'],['Transaksi',kananCls],['Penjualan',kananCls]],per.map(x=>`<tr><td>${x.k}.00–${x.k}.59</td><td class="${kananCls}">${angka(x.n)}</td><td class="${kananCls}">${rp(x.t)}</td></tr>`).join(''),'Belum ada transaksi pada hari ini.')}</section>`;
   const tr=q(`SELECT transaksi_id,substr(waktu_transaksi,12,5) jam,meja_id,metode_pembayaran,total_harga,status FROM transaksi WHERE ${syarat(mode,'waktu_transaksi')} ORDER BY transaksi_id DESC LIMIT 200`,p);
   kolomWaktu=`<section class="owner-panel"><h2>Daftar transaksi</h2><p class="pj-p">Semua status, terbaru di atas (maksimal 200).</p>${tabel([['ID'],['Jam'],['Meja'],['Metode'],['Total',kananCls],['Status']],tr.map(t=>`<tr><td>#${t.transaksi_id}</td><td>${esc(t.jam)}</td><td>${t.meja_id?'Meja '+t.meja_id:'Bawa pulang'}</td><td>${esc(t.metode_pembayaran)}</td><td class="${kananCls}">${rp(t.total_harga)}</td><td><span class="manajemen-status ${t.status==='LUNAS'?'aman':'rendah'}">${esc(t.status)}</span></td></tr>`).join(''),'Belum ada transaksi.')}</section>`;
  }else{
   const awal=mode==='mingguan'?p[0]:bln+'-01',n=mode==='mingguan'?7:jumlahHari(bln);
   const peta=new Map(q(`SELECT date(waktu_transaksi) k,COUNT(*) n,SUM(total_harga) t FROM transaksi WHERE status='LUNAS' AND ${syarat(mode,'waktu_transaksi')} GROUP BY 1`,p).map(x=>[x.k,x]));
   const hari=Array.from({length:n},(_,i)=>{const k=tambah(awal,i),x=peta.get(k);return{k,n:x?x.n:0,t:x?x.t:0}});
   const maks=Math.max(1,...hari.map(x=>x.t));
   const grafik=mode==='mingguan'?`<div class="owner-grafik">${hari.map(x=>`<div class="owner-kolom"><strong>${x.t?rp(x.t):'–'}</strong><div class="owner-batang-latar"><i style="height:${x.t?Math.max(4,x.t/maks*100):0}%"></i></div><small>${namaHari(x.k).slice(0,3)} ${tglPendek(x.k)}</small></div>`).join('')}</div>`:'';
   const terbaik=hari.filter(x=>x.t).sort((a,b)=>b.t-a.t)[0];
   bagianWaktu=`<section class="owner-panel"><div class="owner-panel-kepala"><div><h2>Penjualan per hari</h2><p>${terbaik?`Hari tertinggi: ${namaHari(terbaik.k)}, ${tglPendek(terbaik.k)} (${rp(terbaik.t)})`:'Belum ada penjualan pada periode ini'}</p></div></div>${grafik}${tabel([['Tanggal'],['Hari'],['Transaksi',kananCls],['Penjualan',kananCls]],hari.map(x=>`<tr><td>${tglPendek(x.k)}</td><td>${namaHari(x.k)}</td><td class="${kananCls}">${angka(x.n)}</td><td class="${kananCls}">${x.t?rp(x.t):'–'}</td></tr>`).join(''),'',`<tr><th colspan="2">Total</th><th class="${kananCls}">${angka(d.r.n)}</th><th class="${kananCls}">${rp(d.r.t)}</th></tr>`)}</section>`;
   kolomWaktu='';
  }
  const bayar=tabel([['Metode'],['Transaksi',kananCls],['Diterima',kananCls]],d.metode.map(x=>`<tr><td>${esc(x.m)}</td><td class="${kananCls}">${angka(x.n)}</td><td class="${kananCls}">${rp(x.t)}</td></tr>`).join('')+(d.r.dp?`<tr><td>Dibayar dengan DP</td><td class="${kananCls}">–</td><td class="${kananCls}">${rp(d.r.dp)}</td></tr>`:''),'Belum ada pembayaran.');
  const menu=tabel([['#'],['Menu'],['Terjual',kananCls],['Nilai',kananCls]],d.menu.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.nama)}</td><td class="${kananCls}">${angka(x.j)}</td><td class="${kananCls}">${rp(x.t)}</td></tr>`).join(''),'Belum ada menu terjual.');
  const kontrol=mode==='harian'?`<label class="pj-kontrol">Tanggal<input type="date" id="pj-ref" value="${tgl}"></label>`:mode==='mingguan'?`<label class="pj-kontrol">Tanggal dalam minggu<input type="date" id="pj-ref" value="${pekan}"></label>`:`<label class="pj-kontrol">Bulan<input type="month" id="pj-ref" value="${bln}"></label>`;
  el.innerHTML=`<div class="owner-kepala"><div><span class="owner-eyebrow">OWNER / PENJUALAN</span><h1>Total Penjualan</h1><p>${esc(judul)}</p></div><span class="owner-tag">${mode==='harian'?'Harian':mode==='mingguan'?'Mingguan':'Bulanan'}</span></div>
  <div class="pj-bar"><div class="filt" role="tablist" aria-label="Periode penjualan">${[['harian','Harian'],['mingguan','Mingguan'],['bulanan','Bulanan']].map(([k,t])=>`<button type="button" role="tab" aria-selected="${k===mode}" data-mode="${k}" class="${k===mode?'on':''}">${t}</button>`).join('')}</div>
   <div class="pj-nav"><button type="button" id="pj-lalu" aria-label="Periode sebelumnya">‹</button>${kontrol}<button type="button" id="pj-depan" aria-label="Periode berikutnya">›</button><button type="button" id="pj-ini">Hari ini</button></div></div>
  <div class="owner-metrik empat">
   <article class="owner-metrik-kartu"><span>Total penjualan</span><strong>${rp(d.r.t)}</strong><small>${esc(banding(d.r.t,lalu.r.t,label))}</small></article>
   <article class="owner-metrik-kartu"><span>Transaksi lunas</span><strong>${angka(d.r.n)}</strong><small>${esc(banding(d.r.n,lalu.r.n,label))}</small></article>
   <article class="owner-metrik-kartu"><span>Rata-rata per transaksi</span><strong>${rp(rata)}</strong><small>Total dibagi jumlah transaksi</small></article>
   <article class="owner-metrik-kartu"><span>Item terjual</span><strong>${angka(d.item)}</strong><small>${d.v.n?`${angka(d.v.n)} transaksi void (${rp(d.v.t)}) tidak dihitung`:'Tidak ada transaksi void'}</small></article>
  </div>
  ${bagianWaktu}
  <div class="owner-subgrid"><section class="owner-panel owner-subpanel"><h2>Metode pembayaran</h2><p>Jumlah yang benar-benar diterima, DP dipisahkan.</p>${bayar}</section>
  <section class="owner-panel owner-subpanel"><h2>Menu terjual</h2><p>Diurutkan dari yang paling banyak terjual.</p>${menu}</section></div>
  ${kolomWaktu}
  <div class="owner-catatan"><b>Catatan data</b><p>Angka berasal dari transaksi berstatus LUNAS di perangkat ini. Data kasir lain masuk setelah diimpor lewat Pusat Data. Minggu dihitung Senin sampai Minggu.</p></div>`;
  el.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;render()});
  const geser=n=>{if(mode==='harian')tgl=tambah(tgl,n);else if(mode==='mingguan')pekan=tambah(pekan,7*n);else{const [y,m]=bln.split('-').map(Number),x=new Date(y,m-1+n,1);bln=`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}`}render()};
  const inRef=el.querySelector('#pj-ref');
  if(inRef)inRef.onchange=e=>{const v=e.target.value;if(!v)return;if(mode==='harian')tgl=v;else if(mode==='mingguan')pekan=v;else bln=v;render()};
  const a=el.querySelector('#pj-lalu'),b=el.querySelector('#pj-depan'),c=el.querySelector('#pj-ini');
  if(a)a.onclick=()=>geser(-1);if(b)b.onclick=()=>geser(1);
  if(c){c.textContent=mode==='harian'?'Hari ini':mode==='mingguan'?'Minggu ini':'Bulan ini';c.onclick=()=>{tgl=pekan=hariIni();bln=hariIni().slice(0,7);render()}}
 };
 render();
}
