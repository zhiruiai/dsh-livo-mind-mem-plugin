// Local cross-encoder endpoint shared by the plugin and the matched Mem0 arm.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-node';

const dir = process.argv[2];
if (!dir) throw Error('Usage: node bench/reranker.mjs MODEL_DIRECTORY [PORT]');
const json = async name => JSON.parse(await readFile(join(dir,name),'utf8'));
const tokenizer = new Tokenizer(await json('tokenizer.json'),await json('tokenizer_config.json'));
const model = await ort.InferenceSession.create(join(dir,'model_quantized.onnx'),{
  executionProviders:['cpu'],intraOpNumThreads:3,interOpNumThreads:1,
});
async function score(query,documents) {
  const scores = [];
  const pairs = documents.map(text => {
    const ids = tokenizer.encode(query,{text_pair:text,add_special_tokens:true}).ids;
    return ids.length > 512 ? [...ids.slice(0,511),ids.at(-1)] : ids;
  });
  for (let start=0;start<pairs.length;start+=4) {
    const batch = pairs.slice(start,start+4), width = Math.max(...batch.map(p => p.length));
    const shape = [batch.length,width], size = batch.length*width;
    const ids = new BigInt64Array(size).fill(1n), mask = new BigInt64Array(size);
    batch.forEach((p,i) => {ids.set(p.map(BigInt),i*width);mask.fill(1n,i*width,i*width+p.length);});
    const tensor = arr => new ort.Tensor('int64',arr,shape);
    const feeds = {input_ids:tensor(ids),attention_mask:tensor(mask)};
    if (model.inputNames.includes('token_type_ids')) feeds.token_type_ids = tensor(new BigInt64Array(size));
    const outputs = await model.run(feeds);
    const logits = outputs[model.outputNames[0]].data;
    if (logits.length !== batch.length) throw Error('Expected one logit per query/document pair');
    for (const logit of logits) scores.push({index:scores.length,relevance_score:1/(1+Math.exp(-logit))});
  }
  return scores.sort((a,b) => b.relevance_score-a.relevance_score);
}
createServer(async (req,res) => {
  if (req.method === 'GET' && req.url === '/health') return res.end('ready');
  if (req.url !== '/v1/rerank' || req.method !== 'POST') {res.writeHead(404).end();return;}
  try {
    const chunks = [];
    let size = 0;
    for await (const c of req) {size+=c.length;if (size>180000) throw Error('Request too large');chunks.push(c);}
    const {query,documents,top_n,model:name} = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof query !== 'string' || !query.trim() || query.length>2000 || name!=='bge-reranker-base' ||
      !Array.isArray(documents) || !documents.length || documents.length>12 ||
      documents.some(s=>typeof s!=='string' || !s || s.length>2000)) throw Error('Invalid texts');
    const results = await score(query,documents);
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({results:results.slice(0,top_n??results.length)}));
  } catch (e) {res.writeHead(400,{'content-type':'application/json'}).end(JSON.stringify({error:e.message}));}
}).listen(Number(process.argv[3]??19874),'127.0.0.1',()=>console.log('Local BGE reranker ready'));
