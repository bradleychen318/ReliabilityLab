const encoder=new TextEncoder(), decoder=new TextDecoder();
const crcTable=Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++) n=(n>>>1)^(n&1?0xedb88320:0);
  return n>>>0;
});
function crc32(bytes) {
  let crc=-1;
  for(const byte of bytes) crc=(crc>>>8)^crcTable[(crc^byte)&255];
  return (crc^-1)>>>0;
}
function header(size) {
  const data=new Uint8Array(size), view=new DataView(data.buffer);
  return {data, word:(i,n)=>view.setUint16(i,n,true), dword:(i,n)=>view.setUint32(i,n,true)};
}
export function zipBlob(entries,type) {
  const files=[], directory=[];
  let position=0, length=0;
  for (const [path,contents] of Object.entries(entries)) {
    const name=encoder.encode(path), data=typeof contents==='string'?encoder.encode(contents):contents;
    const crc=crc32(data), local=header(30), central=header(46);
    local.dword(0,0x04034b50); local.word(4,20); local.word(6,0x800); local.word(12,0x21);
    local.dword(14,crc); local.dword(18,data.length); local.dword(22,data.length); local.word(26,name.length);
    central.dword(0,0x02014b50); central.word(4,20); central.data.set(local.data.subarray(4,28),6);
    central.dword(42,position);
    files.push(local.data,name,data); directory.push(central.data,name);
    position+=local.data.length+name.length+data.length; length+=central.data.length+name.length;
  }
  const end=header(22), count=directory.length/2;
  end.dword(0,0x06054b50); end.word(8,count); end.word(10,count);
  end.dword(12,length); end.dword(16,position);
  return new Blob([...files,...directory,end.data],{type});
}

export function openZip(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true);
  const corrupt=()=>new Error('无法读取工作簿，请检查 .xlsx 文件。');
  let end=bytes.length-22, position, total=0;
  const directory=new Map();
  try {
    while(end>=Math.max(0,bytes.length-65557) && !(u32(end)===0x06054b50 && end+22+u16(end+20)===bytes.length)) end--;
    if(end<Math.max(0,bytes.length-65557)||u16(end+4)||u16(end+6)||u16(end+10)>4000) throw corrupt();
    position=u32(end+16);
    for(let i=0;i<u16(end+10);i++) {
      if(position+46>end||u32(position)!==0x02014b50) throw corrupt();
      const flags=u16(position+8), method=u16(position+10), crc=u32(position+16);
      const compressed=u32(position+20), size=u32(position+24), nameLength=u16(position+28);
      const name=decoder.decode(bytes.subarray(position+46,position+46+nameLength));
      const offset=u32(position+42);
      total+=size;
      if(total>80000000) throw new Error('工作簿解压后过大。');
      if((flags&1)||!name||directory.has(name)||offset+30>bytes.length) throw corrupt();
      directory.set(name,{offset,compressed,size,method,crc});
      position+=46+nameLength+u16(position+30)+u16(position+32);
    }
  } catch(error) {
    if(error instanceof RangeError) throw corrupt();
    throw error;
  }
  return {
    has:(name)=>directory.has(name),
    async text(name) {
      const entry=directory.get(name);
      if(!entry||u32(entry.offset)!==0x04034b50) throw corrupt();
      const start=entry.offset+30+u16(entry.offset+26)+u16(entry.offset+28);
      if(start+entry.compressed>bytes.length) throw corrupt();
      let data=bytes.subarray(start,start+entry.compressed);
      if(entry.method===8) {
        if(typeof DecompressionStream==='undefined') throw new Error('本浏览器不支持解压 Excel，请使用新版 Chrome 或 Edge，或改用 CSV。');
        const dest=new Uint8Array(entry.size);
        const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        let cursor=0;
        try {
          for(;;) {
            const {done,value}=await reader.read();
            if(done) break;
            if(cursor+value.length>dest.length) {await reader.cancel();throw corrupt();}
            dest.set(value,cursor);cursor+=value.length;
          }
        } catch {throw corrupt();}
        if(cursor!==dest.length) throw corrupt();
        data=dest;
      } else if(entry.method!==0) throw corrupt();
      if(data.length!==entry.size||crc32(data)!==entry.crc) throw corrupt();
      return decoder.decode(data);
    },
  };
}
