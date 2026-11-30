import {q,run,tx} from '../db.js';import {infoMeja} from '../booking.js';import {coba,esc} from '../app.js';
const TIPE=['Reguler','Indoor','Outdoor','VIP','Bar'];
let modeHapus=false,pilih=null;
export default function view(el){
 const daftar=q('SELECT * FROM meja WHERE aktif=1 ORDER BY meja_id'),info=infoMeja();
 const m=daftar.find(x=>x.meja_id===pilih);if(!m)pilih=null;
 el.innerHTML=`<div class="baris"><span>${modeHapus?'Mode hapus: ketuk meja yang mau dihapus.':'Ketuk meja untuk mengubah status. Hijau kosong, kuning ada booking, merah terisi.'}</span><button id="mode">${modeHapus?'Selesai':'Hapus meja'}</button></div>
 <div class="grid">${daftar.map(x=>{const t=x.status_okupansi==='TERISI',ib=t?null:info.get(x.meja_id),bk=ib&&ib.status==='MENUNGGU'?ib:null;
  return `<button class="mj ${t?'terisi':bk?'jb':'kosong'}${modeHapus&&x.meja_id===pilih?' pilih':''}" data-id="${x.meja_id}" data-s="${x.status_okupansi}">${bk?`Meja ${x.meja_id} · ${x.kapasitas} kursi · ${esc(x.tipe||'Reguler')}<br><b>BOOKING ${bk.jam.replace(':','.')} · ${esc(bk.nama)}</b>`:`Meja ${x.meja_id}<br><small>${x.kapasitas} kursi · ${esc(x.tipe||'Reguler')}</small><br><b>${x.status_okupansi}</b>`}</button>`}).join('')||'<p>Belum ada meja.</p>'}</div>
 ${modeHapus&&m?`<div class="nota"><b>Hapus Meja ${m.meja_id}?</b><button class="utama" id="ya">Ya, hapus</button><button id="batal">Batal</button></div>`:''}
 <h3>Tambah meja</h3><form id="baru"><input name="k" type="number" min="1" step="1" inputmode="numeric" placeholder="Jumlah kursi" required><select name="tipe"><option>Reguler</option><option>Indoor</option><option>Outdoor</option><option>VIP</option><option>Bar</option></select><button class="utama">Tambah meja</button></form>
 <h3>Ubah jenis meja</h3><form id="jenis"><select name="id" aria-label="Pilih meja">${daftar.map(x=>`<option value="${x.meja_id}">Meja ${x.meja_id} · ${x.kapasitas} kursi · ${esc(x.tipe||'Reguler')}</option>`).join('')}</select><select name="tipe" aria-label="Jenis meja baru">${TIPE.map(t=>`<option>${t}</option>`).join('')}</select><button class="utama" ${daftar.length?'':'disabled'}>Simpan jenis</button></form>`;
 el.querySelector('#mode').onclick=()=>{modeHapus=!modeHapus;pilih=null;view(el)};
 el.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>{
  if(modeHapus){pilih=+b.dataset.id;view(el);return}
  coba(async()=>{const baru=b.dataset.s==='TERISI'?'KOSONG':'TERISI';
   await tx(()=>run('UPDATE meja SET status_okupansi=? WHERE meja_id=?',[baru,+b.dataset.id]));view(el)})});
 if(m&&modeHapus){
  el.querySelector('#batal').onclick=()=>{pilih=null;view(el)};
  el.querySelector('#ya').onclick=()=>coba(async()=>{
   if(m.status_okupansi==='TERISI')throw Error('Kosongkan meja dulu sebelum dihapus');
   await tx(()=>run('UPDATE meja SET aktif=0 WHERE meja_id=?',[m.meja_id]));pilih=null;view(el)})}
 el.querySelector('#jenis').onsubmit=e=>{e.preventDefault();const f=e.target.elements,id=+f.id.value,tipe=f.tipe.value;
  coba(async()=>{if(!TIPE.includes(tipe))throw Error('Jenis meja tidak valid');await tx(()=>run('UPDATE meja SET tipe=? WHERE meja_id=?',[tipe,id]));view(el)})};
 el.querySelector('#baru').onsubmit=e=>{e.preventDefault();const n=Math.floor(+e.target.elements.k.value);
  coba(async()=>{if(!(n>0))throw Error('Isi jumlah kursi dengan angka lebih dari 0');await tx(()=>run('INSERT INTO meja(kapasitas,tipe)VALUES(?,?)',[n,e.target.elements.tipe.value]));view(el)})}}
