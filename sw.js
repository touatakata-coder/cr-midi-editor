'use strict';
const RELEASE='w02-20261204-a';
const PREFIX='cr-midi-w01-';
// Scope-specific names prevent collisions with another installation on the same origin.
const CACHE=PREFIX+encodeURIComponent(self.registration.scope)+'-'+RELEASE;
const ASSETS=['./','./index.html','./style.css','./midi.js','./app.js','./lifecycle.js','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/maskable-512.png'];
self.addEventListener('install',e=>e.waitUntil((async()=>{try{const c=await caches.open(CACHE);await c.addAll(ASSETS)}catch(err){await caches.delete(CACHE);throw err}})()));
self.addEventListener('message',e=>{if(e.data?.type==='ACTIVATE')self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil((async()=>{await self.clients.claim();const prefix=PREFIX+encodeURIComponent(self.registration.scope)+'-';const keys=(await caches.keys()).filter(k=>k.startsWith(prefix));const old=keys.filter(k=>k!==CACHE);for(const k of old.slice(0,-1))await caches.delete(k)})()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin||!u.href.startsWith(self.registration.scope))return;e.respondWith((async()=>{const c=await caches.open(CACHE);const key=e.request.mode==='navigate'?new URL('./index.html',self.registration.scope).href:e.request;const hit=await c.match(key);return hit||fetch(e.request)})())});
