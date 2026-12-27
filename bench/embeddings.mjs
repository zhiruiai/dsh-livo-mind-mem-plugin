// Loopback-only, OpenAI-compatible BGE endpoint for the reproducible benchmark.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-node';

const dir=process.argv[2];
if(!dir) throw new Error('Usage: node bench/embeddings.mjs MODEL_DIR [PORT] [--stable]');
const tokenizer=new Tokenizer(JSON.parse(await readFile(join(dir,'tokenizer.json'),'utf8')),{});
const session=await ort.InferenceSession.create(join(dir,'bge.onnx'),{
  executionProviders:['cpu'],intraOpNumThreads:2,
});

// Quantized ONNX activations can depend on the other strings in a batch.
// Keep HTTP batching, but give each input an independent inference when
// comparing cold/warm caches or different question orders.
const stable = process.argv.includes('--stable');
async function embeddings(input) {
  const texts=typeof input==='string'?[input]:input;
  if(!Array.isArray(texts)||texts.length===0||texts.length>128||texts.some(t=>typeof t!=='string')) {
    throw new Error('Expected 1–128 strings');
  }
  if(stable && texts.length>1){
    const data=[];
    for(const text of texts) {
      const [row]=await embeddings(text);
      data.push({...row,index:data.length});
    }
    return data;
  }
  const ids=texts.map(t=>{
    const ids=tokenizer.encode(t,{add_special_tokens:true}).ids;
    return ids.length<=512?ids:[...ids.slice(0,511),ids.at(-1)];
  });
  const width=Math.max(...ids.map(v=>v.length));
  const dims=[ids.length,width];
  const tokens=new BigInt64Array(ids.length*width),mask=new BigInt64Array(tokens.length);
  for(const [row,list] of ids.entries()){
    tokens.set(list.map(BigInt),row*width);
    mask.fill(1n,row*width,row*width+list.length);
  }
  const tensor=values=>new ort.Tensor('int64',values,dims);
  const result=await session.run({input_ids:tensor(tokens),attention_mask:tensor(mask),token_type_ids:tensor(new BigInt64Array(tokens.length))});
  const hidden=result.last_hidden_state;
  const size=hidden.dims[2];
  return ids.map((_,index)=>{
    const start=index*width*size;
    const cls=hidden.data.subarray(start,start+size);
    const norm=Math.hypot(...cls);
    return {object:'embedding',index,embedding:Array.from(cls,x=>x/norm)};
  });
}
const server=createServer(async(req,res)=>{
  if(req.method!=='POST'||req.url!=='/v1/embeddings'){res.writeHead(404).end();return;}
  try{
    let bytes=0;
    const chunks=[];
    for await(const chunk of req){
      bytes+=chunk.length;
      if(bytes>1_000_000) throw new Error('Request too large');
      chunks.push(chunk);
    }
    const {model,input}=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const data=await embeddings(input);
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({object:'list',model,data}));
  }catch{
    res.writeHead(400,{'content-type':'application/json'}).end(JSON.stringify({error:'Invalid embedding request'}));
  }
});
server.listen(Number(process.argv.slice(3).find(v=>v!=='--stable')??19872),'127.0.0.1',()=>console.log('BGE ready on',server.address().port));
