#!/usr/bin/env node
// Alat penerbit lisensi (jalankan di komputer Anda, BUKAN di server/GitHub).
//   node tools/lisensi.mjs init                        buat pasangan kunci (sekali saja)
//   node tools/lisensi.mjs buat "Kafe Senja" --hari 30 terbitkan lisensi 30 hari
//   node tools/lisensi.mjs buat "Kafe Senja" --selamanya
//   tambahan: --dev DEV-xxxx  (kunci lisensi ke satu perangkat)
// Kunci privat disimpan di ~/.kin-lisensi/private.jwk (atau path di env KIN_KEY). JANGAN dimasukkan ke repo.
import {webcrypto as c} from 'node:crypto';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {fileURLToPath} from 'node:url';
const KEY=process.env.KIN_KEY||path.join(os.homedir(),'.kin-lisensi','private.jwk');
const PUBFILE=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','js','license-pub.js');
const A={name:'ECDSA',namedCurve:'P-256'},b64u=b=>Buffer.from(b).toString('base64url');
const [,,cmd,...rest]=process.argv;
const flag=n=>{const i=rest.indexOf(n);return i<0?null:(rest[i+1]??true)};
const tgl=d=>d.toLocaleDateString('sv');
if(cmd==='init'){
 if(fs.existsSync(KEY)&&!rest.includes('--paksa')){console.error(`Kunci sudah ada di ${KEY}. Memakai --paksa akan membuat SEMUA lisensi lama tidak berlaku.`);process.exit(1)}
 const k=await c.subtle.generateKey(A,true,['sign','verify']);
 fs.mkdirSync(path.dirname(KEY),{recursive:true});
 fs.writeFileSync(KEY,JSON.stringify(await c.subtle.exportKey('jwk',k.privateKey)),{mode:0o600});
 const pub=await c.subtle.exportKey('jwk',k.publicKey);delete pub.key_ops;delete pub.ext;
 fs.writeFileSync(PUBFILE,`// Kunci publik (aman dipublikasikan). Dibuat oleh tools/lisensi.mjs init.\nexport const PUB=${JSON.stringify(pub)};\n`);
 console.log(`Kunci privat: ${KEY}\nKunci publik ditulis ke js/license-pub.js — deploy ulang aplikasi setelah ini.`);
}else if(cmd==='buat'){
 const nama=rest[0];if(!nama||nama.startsWith('--')){console.error('Pakai: node tools/lisensi.mjs buat "Nama Usaha" [--hari 30 | --selamanya] [--dev DEV-xxxx]');process.exit(1)}
 const hari=flag('--selamanya')?null:Number(flag('--hari')||30);
 if(hari!==null&&!(hari>0))throw Error('--hari harus angka > 0');
 const now=new Date(),exp=hari===null?null:tgl(new Date(now.getTime()+hari*864e5));
 const d={v:1,nama,terbit:tgl(now),exp};const dev=flag('--dev');if(typeof dev==='string')d.dev=dev;
 const priv=await c.subtle.importKey('jwk',JSON.parse(fs.readFileSync(KEY,'utf8')),A,false,['sign']);
 const isi='KIN1.'+b64u(JSON.stringify(d));
 const sig=await c.subtle.sign({name:'ECDSA',hash:'SHA-256'},priv,Buffer.from(isi));
 console.log(`\nUsaha : ${nama}\nBerlaku: ${exp?'sampai '+exp:'selamanya'}${d.dev?'\nPerangkat: '+d.dev:''}\n\nKode lisensi (kirim ke pelanggan):\n${isi}.${b64u(sig)}\n`);
}else{console.error('Perintah: init | buat');process.exit(1)}
