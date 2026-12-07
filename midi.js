'use strict';
// SMF 0/1, PPQ, 4/4, one note track/channel. Reject unsupported input without replacing the session.
function parse(buf){
 const a=new Uint8Array(buf).slice(); let p=0,limit=a.length;
 const need=n=>{if(n<0||p+n>limit)throw Error('MIDI境界または長さが不正です')};
 const u=n=>{need(n);let v=0;while(n--)v=v*256+a[p++];return v};
 const str=n=>{need(n);return String.fromCharCode(...a.slice(p,p+=n))};
 const vl=()=>{let v=0;for(let i=0;i<4;i++){let b=u(1);v=v*128+(b&127);if(!(b&128))return v}throw Error('可変長数が不正です')};
 const data=n=>{need(n);return Array.from(a.slice(p,p+=n))};
 if(str(4)!=='MThd'||u(4)!==6)throw Error('SMF形式ではありません');
 let fmt=u(2),nt=u(2),ppq=u(2);
 if(fmt>1||!nt||nt>64||(fmt===0&&nt!==1)||!ppq||ppq>=32768)throw Error('未対応のMIDI形式です');
 let tracks=[],allNotes=[],tempos=[],sigs=[];
 for(let ti=0;ti<nt;ti++){
  limit=a.length;if(str(4)!=='MTrk')throw Error('トラック形式が不正です');let size=u(4),end=p+size;need(size);limit=end;
  let tick=0,running=0,events=[],active=new Map(),ended=false;
  while(p<end){
   if(ended)throw Error('終端イベントの後にデータがあります');
   tick+=vl();need(1);let st=a[p];if(st&128){p++;running=st<240?st:0}else{if(!running)throw Error('ランニングステータスが不正です');st=running}
   let ev={tick,st,order:events.length},d;
   if(st===255){ev.type=u(1);d=data(vl());if(ev.type===47){if(d.length)throw Error('終端イベントが不正です');ended=true}if(ev.type===81){if(d.length!==3)throw Error('テンポが不正です');let us=d[0]*65536+d[1]*256+d[2];if(!us)throw Error('テンポが不正です');tempos.push({tick,us})}if(ev.type===88){if(d.length!==4)throw Error('拍子が不正です');sigs.push({n:d[0],d:2**d[1]})}}
   else if(st===240||st===247)d=data(vl());
   else if(st>=128&&st<240){let kind=st&240,ch=st&15;d=data(kind===192||kind===208?1:2);if(d.some(x=>x>127))throw Error('MIDIデータが不正です');let key=ch+':'+d[0];
    if(kind===144&&d[1]>0){if(active.has(key))throw Error('同音重複は未対応です');let n={start:tick,pitch:d[0],vel:d[1],ch,track:ti,onIndex:events.length};active.set(key,n);ev.note=true}
    else if(kind===128||kind===144){let n=active.get(key);if(!n||tick<=n.start)throw Error('発音・消音の対応が不正です');Object.assign(n,{dur:tick-n.start,offVel:d[1],offStatus:st,offIndex:events.length});allNotes.push(n);active.delete(key);ev.note=true}
   }else throw Error('未対応のイベントです');
   ev.data=d;events.push(ev);
  }
  if(!ended||active.size)throw Error('終端または消音がありません');tracks.push({events,endTick:tick});
 }
 if(p!==a.length)throw Error('末尾に未対応データがあります');
 if(!allNotes.length||allNotes.length>2000||new Set(allNotes.map(n=>n.track+':'+n.ch)).size!==1)throw Error('単一の音符トラック・チャンネル、最大2000音に対応します');
 if(sigs.some(s=>s.n!==4||s.d!==4)||allNotes.some(n=>n.start+n.dur>ppq*4*128))throw Error('4/4、128小節まで対応します');
 allNotes.sort((a,b)=>a.start-b.start||a.pitch-b.pitch);allNotes.forEach((n,i)=>n.id=String(i+1));
 return {fmt,ppq,tracks,notes:allNotes,tempos:tempos.sort((a,b)=>a.tick-b.tick),track:allNotes[0].track,raw:Array.from(a)};
}
function bytes(m,ns){
 if(JSON.stringify(m.notes)===JSON.stringify(ns))return new Uint8Array(m.raw);
 const big=(v,n)=>Array.from({length:n},(_,i)=>Math.floor(v/256**(n-i-1))&255);
 const vl=v=>{if(!Number.isInteger(v)||v<0||v>0xfffffff)throw Error('時間範囲が不正です');let b=[v&127];while(v=Math.floor(v/128))b.unshift((v&127)|128);return b};
 const ascii=s=>Array.from(s,c=>c.charCodeAt(0));let out=[...ascii('MThd'),...big(6,4),...big(m.fmt,2),...big(m.tracks.length,2),...big(m.ppq,2)];
 m.tracks.forEach((tr,ti)=>{
  let ev=tr.events.filter(e=>!e.note&&!(e.st===255&&e.type===47)).map(e=>({...e,priority:1}));
  if(ti===m.track)for(let n of ns){
   let orig=m.notes.find(x=>x.id===n.id),on=orig?tr.events[orig.onIndex]:null,off=orig?tr.events[orig.offIndex]:null;
   ev.push({tick:n.start,st:on?.st??(144|n.ch),data:[n.pitch,n.vel],order:on?.order??1e6,priority:on&&on.tick===n.start?1:2});
   ev.push({tick:n.start+n.dur,st:off?.st??n.offStatus??(128|n.ch),data:[n.pitch,n.offVel??0],order:off?.order??1e6,priority:off&&off.tick===n.start+n.dur?1:0});
  }
  ev.sort((a,b)=>a.tick-b.tick||a.priority-b.priority||a.order-b.order);
  // Only move a conflicting note-off before its same-tick/key note-on.
  // The relative order of all other events remains the stable order above.
  for(let i=0;i<ev.length;i++){
   const on=ev[i];if(on.st>=240||(on.st&240)!==144||!on.data[1])continue;
   for(let j=i+1;j<ev.length&&ev[j].tick===on.tick;j++){
    const off=ev[j],kind=off.st&240;
    if(off.st<240&&(kind===128||(kind===144&&!off.data[1]))&&(off.st&15)===(on.st&15)&&off.data[0]===on.data[0]){
     ev.splice(i,0,ev.splice(j,1)[0]);i++;break;
    }
   }
  }
  let arr=[],last=0;for(let e of ev){arr.push(...vl(e.tick-last),e.st);if(e.st===255)arr.push(e.type,...vl(e.data.length));else if(e.st===240||e.st===247)arr.push(...vl(e.data.length));for(const x of e.data)arr.push(x);last=e.tick}
  arr.push(...vl(Math.max(last,tr.endTick)-last),255,47,0);out.push(...ascii('MTrk'),...big(arr.length,4));for(let x of arr)out.push(x);
 });return new Uint8Array(out);
}
if(typeof module!=='undefined')module.exports={parse,bytes};
