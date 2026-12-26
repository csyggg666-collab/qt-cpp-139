// binji/wasm-clang (see LICENSE and LICENSE.llvm). Only in-memory WASI.
importScripts('shared.js')
async function readBuffer(name){
 const url=new URL(name+'.bin',self.location.href).href
 const cache=await self.caches?.open('qt-cpp-139-clang-v1').catch(()=>null)
 const cached=await cache?.match(url).catch(()=>null)
 if(cached)return new Response(cached.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
 for(let attempt=0;attempt<3;attempt++){
 try{
 const r=await fetch(url)
 
 if(!r.ok)throw Error('compiler download')
 const data=await r.arrayBuffer()
 const result=await new Response(new Response(data).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
 if(cache)await cache.put(url,new Response(data)).catch(()=>{})
 return result
 }catch(e){if(attempt===2)throw e;await sleep(2000)}
 }
}
const compileStreaming=async name=>WebAssembly.compile(await readBuffer(name))
const near=(a,b)=>Math.abs(a-b)<Math.max(.011,.003*Math.abs(b))
function matches(id,out,src,input){
 const nums=(out.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi)||[]).map(Number)
 const found=x=>nums.some(n=>near(n,x))
 const args=[...src.slice(src.lastIndexOf('main(')).matchAll(/[(\{]\s*(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)\s*[)}]/g)].map(m=>[+m[1],+m[2]])
 switch(id){
 case '8-3-1':{
   const dates=[...src.slice(src.lastIndexOf('main(')).matchAll(/[({]\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*[)}]/g)]
   if(dates.length<2)return false
   const [a,b]=dates.map(([,y,m,d])=>[365*y+[0,31,59,90,120,151,181,212,243,273,304,334][m-1]+Number(d),Date.UTC(y,m-1,d)/86400000])
   return a.some((n,i)=>found(Math.abs(n-b[i])))
 }
 case '8-3-2':{
   if(args.length<6)return false
   const area=([x,y],[u,v],[m,n])=>Math.abs((u-x)*(n-y)-(v-y)*(m-x))/2
   const a=area(...args),b=area(...args.slice(3))
   return found(a+b)&&found(a-b)
 }
 case '8-3-3':return input.split(' ').every(x=>found(+x))&&found(input[0]==='0'?6:8)
 case '1-3-1':case '2-3-1':
   return (id==='1-3-1'?[input.split(' ').map(Number)]:args).some(([r,h])=>found(2*Math.PI*r*(r+h))&&found(Math.PI*r*r*h))
 case '2-3-2':
   return nums.some((x,i)=>i>=4&&near(x,Math.hypot(nums[i-4]-nums[i-2],nums[i-3]-nums[i-1])))
 case '3-3-1':return [...src.matchAll(/[(\{]\s*(\d+)\s*,\s*"([^"]+)"/g)].some(m=>found(+m[1])&&out.includes(m[2]))
 case '3-3-2':return args.some(([r,a])=>found(Math.PI*r*r-a*a)||found(Math.PI*a*a-r*r))
 case '4-3-1':{
   const books=[...src.matchAll(/"([^"]+)"\s*,\s*(\d+\.?\d*)/g)]
   return books.length&&found(books.length)&&books.every(m=>out.includes(m[1])&&found(+m[2]))
 }
 case '5-3-1':return found(97)&&found(13.25)&&found(-3)
 case '5-3-2':return found(5)&&found(2.5)&&out.includes('Q')
 case '5-3-4':return args.some(([a,b])=>found(a*b))&&[...src.matchAll(/Circle\s+\w+\s*[(\{](\d+\.?\d*)/g)].some(m=>found(Math.PI*m[1]*m[1]))
 }
 return false
}
onmessage=async({data:{id,src,qt}})=>{
 let log='',stage='加载'
 const hostWrite=s=>{log+=s;if(log.length>32000)throw Error('output limit')}
 const api=new API({readBuffer,compileStreaming,hostWrite})
 api.hostLog=()=>{}
 api.hostLogAsync=(_,p)=>p
 api.clangCommonArgs.push('-std=c++17')
 try{
   await Promise.all([api.ready,api.getModule('clang'),api.getModule('lld')])
   let code=src.replace(/\bthrow\s+[^;]+;/g,"__builtin_trap();")
   if(qt){
     const r=await fetch(/^[78]-/.test(id)?'files.txt':'widgets.txt')
     if(!r.ok)throw Error()
     if(id==='4-3-3')src=src.replace(/(\w+)\.toUpper\(\)/g,'std::toupper($1)')
     code='#define CASE '+id.replaceAll('-','')+'\n'+await r.text()+'\n'+src.replace(/^\s*#\s*include\s*[<"]Q.*$/gm,'')
   }
   if(id==='7-3-1'){
     // WASI file streams are limited. Exercise the same read/write loop in memory.
     code='#include <sstream>\n#include <iostream>\n'+
       'struct InputFile:std::istringstream{InputFile():std::istringstream("hello a"){} template<class... T> InputFile(T...):InputFile(){} template<class... T> void open(T...){} void close(){} bool is_open(){return true;}};\n'+
       'struct OutputFile:std::ostringstream{template<class... T> OutputFile(T...){} template<class... T> void open(T...){} void close(){} bool is_open(){return true;} ~OutputFile(){std::cout<<"\\nfile="<<str();}};\n'+
       code.replace(/\b(?:std::)?ifstream\b/g,'InputFile').replace(/\b(?:std::)?ofstream\b/g,'OutputFile')
   }
   if(id==='5-3-1'){
     const name=src.match(/template\s*<[^>]+>\s*[\w:&\s]+?\s+(\w+)\s*\(/)?.[1]
     if(name)code='#include <iostream>\n'+code.replace(/\bmain\s*\(/,'original_main(')+'\nint main(){ std::cout<<'+name+'(97,3)<<" "<<'+name+'(1.25,13.25)<<" "<<'+name+'(-3,-7);}'
   }
   stage='编译'
   postMessage({stage})
   await api.compile({input:'main.cc',obj:'main.o',contents:new TextEncoder().encode(code)})
   await api.link('main.o','main.wasm')
   const mod=await WebAssembly.compile(api.memfs.getFileContents('main.wasm'))
   stage='运行'
   postMessage({stage})
   const inputs=id==='8-3-3'?['0 0 3 0 0 4','1 1 5 1 1 5']:id==='1-3-1'?['2 3','1 5','3.5 2']:['']
   const results=[]
   for(const input of inputs){
     api.memfs.setStdinStr(input+'\n')
     log=''
     await api.run(mod,'main.wasm')
     const out=new TextDecoder().decode(Uint8Array.from(log,c=>c.charCodeAt(0))).trim()
     results.push({ok:qt?out.includes('QT_PASS'):id==='7-3-1'?/\b7\b/.test(out)&&out.endsWith('file=hheelllloo  aa'):!!matches(id,out,src,input),output:(input?input+' → ':'')+out.slice(0,100)})
   }
   const n=results.filter(x=>x.ok).length
   postMessage({fraction:n/results.length,run:(src.includes("throw ")?"异常分支改为终止 · ":"")+(qt?'Qt 模拟交互':id==='7-3-1'?'C++ 内存流模拟':'C++ 运行')+'通过 '+n+'/'+results.length+(qt?'（未运行原生 Qt）':' · '+results.map(x=>x.output).join(' / '))})
 }catch(e){
   const err=log.replace(/\x1b\[[\d;]*m/g,'').split('\n').filter(x=>x.includes('error:')).join(' ').slice(0,150)
   postMessage({fallback:stage==='加载'||qt&&stage==='编译',fraction:0,run:stage+'未完成 '+err})
 }
}




