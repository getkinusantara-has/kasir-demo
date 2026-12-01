// Masa percobaan 14 hari + lisensi bertanda tangan (dicek offline dengan kunci publik).
// Data trial disimpan terpisah dari database kasir (localStorage + IndexedDB 'kasir-lic'), jadi impor/pulihkan backup tidak mereset trial.
// Batasan: tanpa server, trial bisa direset dengan menghapus data browser. Ini pagar untuk pengguna jujur, bukan DRM.
import {PUB} from './license-pub.js';
import {deviceId} from './xlsx-kit.js';
import {ekspor} from './db.js';
const HARI=14,MS=864e5,KL='kasir_lic_v1',WA='6289637464523',TOLERANSI=10*60*1000;
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`);
const $=s=>document.querySelector(s);
const idb=(mode,fn)=>new Promise((ok,no)=>{const o=indexedDB.open('kasir-lic',1);
 o.onupgradeneeded=()=>o.result.createObjectStore('f');o.onerror=()=>no(o.error);
 o.onsuccess=()=>{const t=o.result.transaction('f',mode),r=fn(t.objectStore('f'));
 t.oncomplete=()=>{o.result.close();ok(r.result)};t.onabort=()=>no(t.error)}});
const bacaLS=()=>{try{return JSON.parse(localStorage.getItem(KL))}catch{return null}};
const bacaIDB=async()=>{try{return await idb('readonly',s=>s.get('s'))}catch{return null}};
let S={mulai:0,terakhir:0,lisensi:null};
async function simpanS(){try{localStorage.setItem(KL,JSON.stringify(S))}catch{}try{await idb('readwrite',s=>s.put(S,'s'))}catch{}}
async function muat(){
 const a=bacaLS()||{},b=await bacaIDB()||{},ada=[a.mulai,b.mulai].filter(x=>x>0);
 S={mulai:ada.length?Math.min(...ada):Date.now(),terakhir:Math.max(a.terakhir||0,b.terakhir||0),lisensi:b.lisensi||a.lisensi||null};
 await simpanS()}
// Waktu efektif tidak pernah mundur: memundurkan jam perangkat tidak memperpanjang trial.
const sekarang=()=>Math.max(Date.now(),S.terakhir);
const b64u=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
export async function periksaKode(kode){
 const p=String(kode||'').replace(/\s+/g,'').split('.');
 if(p.length!==3||p[0]!=='KIN1')throw Error('Format kode lisensi tidak dikenali');
 if(!globalThis.crypto?.subtle)throw Error('Browser ini tidak mendukung verifikasi lisensi. Buka aplikasi lewat alamat HTTPS.');
 let ok=false,d;
 try{const k=await crypto.subtle.importKey('jwk',PUB,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  ok=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},k,b64u(p[2]),new TextEncoder().encode(p[0]+'.'+p[1]));
  d=JSON.parse(new TextDecoder().decode(b64u(p[1])))}catch{ok=false}
 if(!ok||!d)throw Error('Kode lisensi tidak valid. Periksa apakah tersalin lengkap.');
 if(d.dev&&d.dev!==deviceId())throw Error('Kode lisensi ini untuk perangkat lain.');
 return d}
const akhirHari=t=>new Date(t+'T23:59:59').getTime();
export async function status(){
 const n=Date.now();if(n>S.terakhir){S.terakhir=n;await simpanS()}
 const now=sekarang();
 if(S.lisensi){
  let d=null;try{d=await periksaKode(S.lisensi)}catch{}
  if(d){
   if(!d.exp)return{jenis:'lisensi',sisa:Infinity,nama:d.nama};
   const sisa=Math.ceil((akhirHari(d.exp)-now)/MS);
   if(sisa>0)return{jenis:'lisensi',sisa,nama:d.nama,exp:d.exp};
   return{jenis:'habis',lisensiHabis:true,nama:d.nama,exp:d.exp}}}
 const sisa=Math.ceil((S.mulai+HARI*MS-now)/MS);
 return sisa>0?{jenis:'trial',sisa}:{jenis:'habis'}}
// --- Tampilan ---
function pasangChip(st){
 let c=$('#lic-chip');
 const tampil=(st.jenis==='trial')||(st.jenis==='lisensi'&&st.sisa<=7);
 if(!tampil){c?.remove();return}
 if(!c){c=document.createElement('button');c.id='lic-chip';c.type='button';c.onclick=async()=>{layarAktivasi(false,await status())};($('header')||document.body).after(c)}
 c.className='trial-chip'+(st.sisa<=3?' warn':'');
 c.textContent=`${st.jenis==='trial'?'Masa percobaan':'Lisensi'}: sisa ${st.sisa} hari · ketuk untuk aktifkan`}
function unduhCadangan(){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([ekspor()]));
 a.download=`kasir-${new Date().toLocaleDateString('sv')}.sqlite`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)}
function layarAktivasi(blokir,st){
 if($('#lic-layar'))return new Promise(()=>{});
 return new Promise(selesai=>{
  const l=document.createElement('div');l.id='lic-layar';l.setAttribute('role','dialog');l.setAttribute('aria-modal','true');
  const judul=blokir?(st.lisensiHabis?'Lisensi berakhir':`Masa percobaan ${HARI} hari berakhir`)
   :st.jenis==='trial'?`Masa percobaan: sisa ${st.sisa} hari`:`Lisensi: sisa ${st.sisa} hari`;
  const isi=blokir?'Data kasir Anda tetap aman di perangkat ini. Masukkan kode lisensi untuk lanjut memakai aplikasi.'
   :'Masukkan kode lisensi untuk mengaktifkan atau memperpanjang. Sisa masa berlaku tidak hilang.';
  const wa=`https://wa.me/${WA}?text=${encodeURIComponent('Halo KIN, saya ingin aktivasi Kasir Kafe.\nKode perangkat: '+deviceId())}`;
  l.innerHTML=`<div class="kp-kotak"><h2>${esc(judul)}</h2><p>${esc(isi)}</p>
   <div class="lic-dev"><small>Kode perangkat</small><code>${esc(deviceId())}</code></div>
   <form id="lic-f"><label>Kode lisensi<textarea id="lic-in" rows="3" spellcheck="false" autocomplete="off" placeholder="KIN1.…" required></textarea></label>
   <div class="kp-err" id="lic-err" role="alert"></div><button class="utama" id="lic-ok">Aktifkan</button></form>
   <div class="kp-tautan"><a class="kp-link" href="${wa}" target="_blank" rel="noopener">Minta kode lewat WhatsApp</a>
   ${blokir?'<button type="button" class="kp-link" id="lic-bk">Unduh cadangan data (.sqlite)</button>':'<button type="button" class="kp-link" id="lic-x">Nanti saja</button>'}</div></div>`;
  document.body.append(l);
  const tutup=()=>{l.remove();document.removeEventListener('keydown',esc_);selesai()};
  const esc_=e=>{if(e.key==='Escape'&&!blokir)tutup()};document.addEventListener('keydown',esc_);
  $('#lic-bk')?.addEventListener('click',unduhCadangan);$('#lic-x')?.addEventListener('click',tutup);
  $('#lic-f').onsubmit=async e=>{e.preventDefault();const b=$('#lic-ok'),er=$('#lic-err');b.disabled=true;er.textContent='';const lama=S.lisensi;
   try{const kode=$('#lic-in').value.replace(/\s+/g,'');await periksaKode(kode);S.lisensi=kode;await simpanS();
    const s=await status();
    if(s.jenis==='habis')throw Error('Kode lisensi ini sudah kedaluwarsa. Minta kode yang baru.');
    pasangChip(s);tutup()}
   catch(x){er.textContent=x.message;S.lisensi=lama;await simpanS()}finally{b.disabled=false}};
  $('#lic-in').focus()})}
export async function gerbangLisensi(){
 await muat();let st=await status();pasangChip(st);
 if(st.jenis==='habis')await layarAktivasi(true,st);
 setInterval(async()=>{const s=await status();pasangChip(s);if(s.jenis==='habis')layarAktivasi(true,s)},60000)}
